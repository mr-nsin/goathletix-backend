import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomUUID } from 'crypto';
import { failWith } from '../organiser/growth/growth.shared';
import { parseGuestToken } from '../organiser/registrations-admin/guest-tickets.service';
import { FIELD_LOCKED, lockedFields } from '../registrations/changes-window';
import { SupabaseService } from '../supabase.service';
import { writeAudit } from '../organiser/verification/audit-log';
import { requiresIdProof } from './id-proof';
import {
  MAX_IMAGE_BYTES,
  sniffDocument,
  sniffImage,
  type ImageType,
} from './image';

export const PUBLIC_BUCKET = 'event-media';
export const PRIVATE_BUCKET = 'participant-photos';
export const UPLOAD_KINDS = ['event-photo', 'logo', 'gallery'] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];

const OFF = 'Image upload is not switched on yet';
export const DOCUMENT_BUCKET = 'participant-documents';
const DOCUMENT_LINK_SECONDS = 2 * 60;
const LINK_SECONDS = 10 * 60;

export interface UploadedImage {
  buffer: Buffer;
  size: number;
}

/**
 * Images in Supabase Storage (buckets and policies: supabase/pending/20261231000002). Only this server writes,
 * with the service key, after proving who owns what the image is for.
 */
@Injectable()
export class UploadsService {
  private readonly logger = new Logger(UploadsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  /** A public image of this organiser. The path starts with the organiser id the guard already checked. */
  async organiserImage(
    organizerId: string,
    kind: string,
    file: UploadedImage | undefined,
  ) {
    if (!(UPLOAD_KINDS as readonly string[]).includes(kind))
      throw new BadRequestException('Unknown image kind');
    const type = this.check(file);
    const path = `${organizerId}/${kind}/${randomUUID()}.${type.ext}`;
    await this.put(PUBLIC_BUCKET, path, file as UploadedImage, type, false);
    const { data } = this.supabase.client.storage
      .from(PUBLIC_BUCKET)
      .getPublicUrl(path);
    return { url: data.publicUrl };
  }

  /** The participant's own photo, through their private ticket link. Stored privately, one per ticket. */
  async participantPhoto(rawToken: string, file: UploadedImage | undefined) {
    const ticket = await this.ticketByToken(rawToken);
    const type = this.check(file);
    if (
      (await lockedFields(this.supabase.client, ticket.event_id)).includes(
        'photo',
      )
    )
      throw new ConflictException(FIELD_LOCKED);
    const path = `${ticket.event_id}/${ticket.id}.${type.ext}`;
    // Prove the column is there before storing a file nothing would point to.
    const ready = await this.supabase.client
      .from('participants')
      .select('photo_path')
      .eq('id', ticket.participant_id)
      .limit(1);
    if (ready.error) throw new ServiceUnavailableException(OFF);
    await this.put(PRIVATE_BUCKET, path, file as UploadedImage, type, true);
    const saved = await this.supabase.client
      .from('participants')
      .update({ photo_path: path })
      .eq('id', ticket.participant_id);
    if (saved.error) failWith(this.logger, 'save the photo', saved.error);
    return { url: await this.signed(path) };
  }

  async participantPhotoByToken(rawToken: string) {
    const ticket = await this.ticketByToken(rawToken);
    return { url: await this.photoOf(ticket.participant_id) };
  }

  async participantPhotoForOrganiser(
    organizerId: string,
    eventId: string,
    ticketId: string,
  ) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('participant_id, events!inner(organizer_id)')
      .eq('id', ticketId)
      .eq('event_id', eventId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle<{ participant_id: string }>();
    if (error) failWith(this.logger, 'load the entry', error);
    if (!data) throw new NotFoundException('Entry not found');
    return { url: await this.photoOf(data.participant_id) };
  }

  /**
   * An ID document picked during checkout, before the booking exists. The answer is only a file name: it means
   * nothing without the event, cannot be read back by the public, and the booking links it to the person.
   */
  async idProof(eventId: string, file: UploadedImage | undefined) {
    const ev = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('publication_status', 'published')
      .maybeSingle();
    if (ev.error) failWith(this.logger, 'load the event', ev.error);
    if (!ev.data) throw new NotFoundException('Event not found');
    if (!(await requiresIdProof(this.supabase.client, eventId)))
      throw new BadRequestException('This event does not ask for an ID proof');
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose a file to upload');
    if (file.buffer.length > MAX_IMAGE_BYTES)
      throw new BadRequestException('The file must be 5 MB or smaller');
    const type = sniffDocument(file.buffer);
    if (!type)
      throw new BadRequestException('Upload a JPG, PNG, WebP or PDF file');
    const ref = `${randomUUID()}.${type.ext}`;
    await this.put(DOCUMENT_BUCKET, `${eventId}/${ref}`, file, type, false);
    return { ref };
  }

  async idProofForOrganiser(
    organizerId: string,
    eventId: string,
    ticketId: string,
    userId: string,
  ) {
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('participant_id, events!inner(organizer_id)')
      .eq('id', ticketId)
      .eq('event_id', eventId)
      .eq('events.organizer_id', organizerId)
      .maybeSingle<{ participant_id: string }>();
    if (error) failWith(this.logger, 'load the entry', error);
    if (!data) throw new NotFoundException('Entry not found');
    const p = await this.supabase.client
      .from('participants')
      .select('id_proof_path')
      .eq('id', data.participant_id)
      .maybeSingle<{ id_proof_path: string | null }>();
    const path = p.error ? null : p.data?.id_proof_path;
    if (!path) return { url: null };
    const link = await this.supabase.client.storage
      .from(DOCUMENT_BUCKET)
      .createSignedUrl(path, DOCUMENT_LINK_SECONDS);
    if (link.error) return { url: null };
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'participant.id_proof_view',
      entityType: 'ticket',
      entityId: ticketId,
      summary: 'Opened an ID proof',
      changes: {},
    });
    return { url: link.data.signedUrl };
  }

  private async photoOf(participantId: string) {
    const { data, error } = await this.supabase.client
      .from('participants')
      .select('photo_path')
      .eq('id', participantId)
      .maybeSingle<{ photo_path: string | null }>();
    if (error || !data?.photo_path) return null;
    return this.signed(data.photo_path);
  }

  private async signed(path: string) {
    const { data, error } = await this.supabase.client.storage
      .from(PRIVATE_BUCKET)
      .createSignedUrl(path, LINK_SECONDS);
    return error ? null : data.signedUrl;
  }

  private async ticketByToken(rawToken: string) {
    const token = parseGuestToken(rawToken);
    if (!token) throw new NotFoundException('Ticket not found');
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select('id, event_id, participant_id, status')
      .eq('qr_token', token)
      .maybeSingle<{
        id: string;
        event_id: string;
        participant_id: string;
        status: string;
      }>();
    if (error) failWith(this.logger, 'look up the ticket', error);
    if (!data || data.status === 'cancelled' || data.status === 'refunded')
      throw new NotFoundException('Ticket not found');
    return data;
  }

  private check(file: UploadedImage | undefined): ImageType {
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose an image to upload');
    if (file.buffer.length > MAX_IMAGE_BYTES)
      throw new BadRequestException('The image must be 5 MB or smaller');
    const type = sniffImage(file.buffer);
    if (!type) throw new BadRequestException('Upload a JPG, PNG or WebP image');
    return type;
  }

  private async put(
    bucket: string,
    path: string,
    file: UploadedImage,
    type: { mime: string },
    upsert: boolean,
  ) {
    const { error } = await this.supabase.client.storage
      .from(bucket)
      .upload(path, file.buffer, { contentType: type.mime, upsert });
    if (!error) return;
    if (/bucket not found|not_found|does not exist/i.test(error.message))
      throw new ServiceUnavailableException(OFF);
    this.logger.error(`upload to ${bucket}: ${error.message}`);
    throw new InternalServerErrorException('Could not upload the image');
  }
}
