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
import { SupabaseService } from '../../supabase.service';
import { MAX_IMAGE_BYTES, sniffDocument } from '../../uploads/image';
import { failWith, isMissing } from '../growth/growth.shared';
import { writeAudit } from './audit-log';

export const ORGANISER_DOCUMENT_BUCKET = 'organiser-documents';
/** The values organizer_kyc_documents.doc_type accepts (migration 20261203000028). */
export const DOCUMENT_KINDS = [
  'pan',
  'id_proof',
  'bank_proof',
  'gst_certificate',
  'event_permission',
] as const;
export const MAX_DOCUMENTS = 20;
const LINK_SECONDS = 2 * 60;
const OFF = 'Document upload is not switched on yet';
const TABLE = 'organizer_kyc_documents';
const COLUMNS = 'id, doc_type, status, review_note, created_at';

export interface UploadedDocument {
  buffer: Buffer;
  size: number;
}

/**
 * Organiser verification documents: rows in organizer_kyc_documents (which the staff review already lists), files in a
 * private bucket (supabase/pending/20270111000001). The storage path is made here and never returned. Callers must already have passed OrganiserManagerGuard or PlatformStaffGuard. File names
 * are not kept: they often carry a person's name or a document number.
 */
@Injectable()
export class OrganiserDocumentsService {
  private readonly logger = new Logger(OrganiserDocumentsService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from(TABLE)
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false });
    if (error) {
      if (isMissing(error)) return { available: false, data: [] };
      failWith(this.logger, 'list the documents', error);
    }
    return { available: true, data: data ?? [] };
  }

  async upload(
    organizerId: string,
    userId: string,
    kind: string,
    file: UploadedDocument | undefined,
  ) {
    if (!(DOCUMENT_KINDS as readonly string[]).includes(kind))
      throw new BadRequestException('Unknown document kind');
    if (!file?.buffer?.length)
      throw new BadRequestException('Choose a file to upload');
    if (file.buffer.length > MAX_IMAGE_BYTES)
      throw new BadRequestException('The file must be 5 MB or smaller');
    const type = sniffDocument(file.buffer);
    if (!type)
      throw new BadRequestException('Upload a JPG, PNG, WebP or PDF file');
    // The table is checked before storing a file nothing would point to.
    const current = await this.list(organizerId);
    if (!current.available) throw new ServiceUnavailableException(OFF);
    if (current.data.length >= MAX_DOCUMENTS)
      throw new BadRequestException(
        `Remove a document first: ${MAX_DOCUMENTS} is the most`,
      );

    const path = `${organizerId}/${randomUUID()}.${type.ext}`;
    const stored = await this.bucket().upload(path, file.buffer, {
      contentType: type.mime,
      upsert: false,
    });
    if (stored.error) this.storageFail('upload', stored.error.message);
    const insert = (uploadedBy: string | null) =>
      this.supabase.client
        .from(TABLE)
        .insert({
          organizer_id: organizerId,
          doc_type: kind,
          storage_path: path,
          uploaded_by: uploadedBy,
        })
        .select(COLUMNS)
        .single();
    let { data, error } = await insert(userId);
    // uploaded_by points at profiles: an account without a profile row is recorded without a name.
    if (error?.code === '23503') ({ data, error } = await insert(null));
    if (error) {
      await this.bucket().remove([path]);
      failWith(this.logger, 'save the document', error);
    }
    await this.audit(organizerId, userId, 'verification.document_add', kind);
    return data;
  }

  /** A short-lived link. Every opening is audited. */
  async link(organizerId: string, userId: string, documentId: string) {
    const doc = await this.one(organizerId, documentId);
    const { data, error } = await this.bucket().createSignedUrl(
      doc.storage_path,
      LINK_SECONDS,
    );
    if (error || !data) this.storageFail('link', error?.message ?? 'no link');
    await this.audit(
      organizerId,
      userId,
      'verification.document_view',
      doc.doc_type,
    );
    return { url: data.signedUrl };
  }

  async remove(organizerId: string, userId: string, documentId: string) {
    const doc = await this.one(organizerId, documentId);
    await this.assertRemovable(organizerId, doc.status);
    // The file goes first: a row without a file can be removed again, a file without a row cannot be found.
    const gone = await this.bucket().remove([doc.storage_path]);
    if (gone.error) this.storageFail('remove', gone.error.message);
    const { error } = await this.supabase.client
      .from(TABLE)
      .delete()
      .eq('id', documentId)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'remove the document', error);
    await this.audit(
      organizerId,
      userId,
      'verification.document_remove',
      doc.doc_type,
    );
    return { id: documentId, deleted: true };
  }

  /** What a reviewer has accepted, or is looking at, stays. A rejected document can always go. */
  private async assertRemovable(organizerId: string, status: string) {
    if (status === 'rejected') return;
    const { data, error } = await this.supabase.client
      .from('organizer_private')
      .select('kyc_status')
      .eq('organizer_id', organizerId)
      .maybeSingle<{ kyc_status: string }>();
    if (error) failWith(this.logger, 'check the review', error);
    if (
      status === 'accepted' ||
      data?.kyc_status === 'submitted' ||
      data?.kyc_status === 'verified'
    )
      throw new ConflictException(
        'This document is part of a review and cannot be removed',
      );
  }

  private async one(organizerId: string, documentId: string) {
    const { data, error } = await this.supabase.client
      .from(TABLE)
      .select('doc_type, status, storage_path')
      .eq('id', documentId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{
        doc_type: string;
        status: string;
        storage_path: string;
      }>();
    if (error) {
      if (isMissing(error)) throw new ServiceUnavailableException(OFF);
      failWith(this.logger, 'load the document', error);
    }
    if (!data) throw new NotFoundException('Document not found');
    return data;
  }

  private bucket() {
    return this.supabase.client.storage.from(ORGANISER_DOCUMENT_BUCKET);
  }

  private audit(
    organizerId: string,
    userId: string,
    action: string,
    kind: string,
  ) {
    return writeAudit(this.supabase, {
      organizerId,
      actorUserId: userId,
      action,
      entityType: 'organizer',
      entityId: organizerId,
      summary: `Verification document (${kind.replace(/_/g, ' ')})`,
      changes: { kind },
    });
  }

  private storageFail(what: string, message: string): never {
    if (/bucket not found|not_found|does not exist/i.test(message))
      throw new ServiceUnavailableException(OFF);
    this.logger.error(`document ${what}: ${message}`);
    throw new InternalServerErrorException('Could not handle the document');
  }
}
