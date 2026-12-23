import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type { OrganiserProfileDto } from './dto/profile.dto';
import { cleanHttpsUrl } from './workspace.logic';

const COLUMNS = 'name, contact_email, contact_phone, website_url';

interface ProfileRow {
  name: string;
  contact_email: string | null;
  contact_phone: string | null;
  website_url: string | null;
}

/**
 * Brand name, contact details and website on the organizers row. A rename changes the display name only: the slug, is_verified and
 * the KYC records are never written here, and both the old and the new name go to the audit log.
 */
@Injectable()
export class ProfileService {
  private readonly logger = new Logger(ProfileService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async get(organizerId: string) {
    const row = await this.read(organizerId);
    return {
      name: row.name,
      contactEmail: row.contact_email,
      contactPhone: row.contact_phone,
      websiteUrl: row.website_url,
    };
  }

  async save(organizerId: string, userId: string, dto: OrganiserProfileDto) {
    const row: Partial<ProfileRow> = {};
    if (dto.name !== undefined) row.name = dto.name.trim();
    if (dto.contactEmail !== undefined)
      row.contact_email = dto.contactEmail.trim() || null;
    if (dto.contactPhone !== undefined)
      row.contact_phone = dto.contactPhone.trim() || null;
    if (dto.websiteUrl !== undefined) {
      const raw = dto.websiteUrl.trim();
      const clean = raw ? cleanHttpsUrl(raw) : null;
      if (raw && !clean)
        throw new BadRequestException(
          'The website must be a full https:// address',
        );
      row.website_url = clean;
    }
    if (Object.keys(row).length === 0)
      throw new BadRequestException('Nothing to change');

    const before = await this.read(organizerId);
    const { data, error } = await this.supabase.client
      .from('organizers')
      .update(row)
      .eq('id', organizerId)
      .select('id');
    if (error) {
      if (error.code === '23505')
        throw new ConflictException('Another organiser already uses that name');
      this.fail('save', error.message);
    }
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Organiser not found');

    const fields = (Object.keys(row) as Array<keyof ProfileRow>).filter(
      (k) => row[k] !== before[k],
    );
    if (fields.length > 0) {
      const renamed = fields.includes('name');
      // Field names only for contact details; the name is public, so old and new are kept.
      await writeAudit(this.supabase, {
        organizerId,
        actorUserId: userId,
        action: 'organizer.profile',
        entityType: 'organizer',
        entityId: organizerId,
        summary: renamed
          ? `Renamed from ${before.name} to ${row.name}`
          : 'Changed contact details or website',
        changes: {
          fields,
          ...(renamed ? { name: { from: before.name, to: row.name } } : {}),
        },
      });
    }
    return this.get(organizerId);
  }

  private async read(organizerId: string): Promise<ProfileRow> {
    const { data, error } = await this.supabase.client
      .from('organizers')
      .select(COLUMNS)
      .eq('id', organizerId)
      .maybeSingle<ProfileRow>();
    if (error) this.fail('read', error.message);
    if (!data) throw new NotFoundException('Organiser not found');
    return data;
  }

  private fail(action: string, message: string): never {
    this.logger.error(`profile ${action} -> ${message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
