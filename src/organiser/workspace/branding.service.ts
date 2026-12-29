import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { isMissingColumn } from '../event-page/event-page.logic';
import { writeAudit } from '../verification/audit-log';
import type { BrandingDto } from './dto/workspace.dto';
import { cleanColour, cleanHttpsUrl } from './workspace.logic';

interface DbError {
  code?: string;
  message: string;
}

const BASE = [
  'name',
  'description',
  'logo_url',
  'website_url',
  'instagram_url',
];
/** Social links arrived with migration 0026. */
const SOCIAL = [
  'facebook_url',
  'youtube_url',
  'x_url',
  'linkedin_url',
  'strava_url',
  'whatsapp_url',
];
/** Arrives with supabase/pending/20261221000004_workspace_tasks_bin_branding.sql. */
const BRAND = ['brand_color'];
/** The public page fields, supabase/pending/20261229000011_organiser_public_profile.sql. */
const PUBLIC = ['tagline', 'public_email', 'public_phone', 'gallery_urls'];
/** Arrives with supabase/pending/20270104000005_organiser_favicon.sql. */
const ICON = ['favicon_url'];

/** DTO field -> column, for the address fields (all https only). */
const URL_FIELDS: Array<[keyof BrandingDto, string, string]> = [
  ['logoUrl', 'logo_url', 'The logo address'],
  ['faviconUrl', 'favicon_url', 'The icon address'],
  ['websiteUrl', 'website_url', 'The website'],
  ['instagramUrl', 'instagram_url', 'The Instagram link'],
  ['facebookUrl', 'facebook_url', 'The Facebook link'],
  ['youtubeUrl', 'youtube_url', 'The YouTube link'],
  ['xUrl', 'x_url', 'The X link'],
  ['linkedinUrl', 'linkedin_url', 'The LinkedIn link'],
  ['stravaUrl', 'strava_url', 'The Strava link'],
  ['whatsappUrl', 'whatsapp_url', 'The WhatsApp link'],
];

/** Plain text only: control characters and angle brackets are removed, so it can never carry markup. */
const plain = (value: string) =>
  value
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>]/g, '')
    .trim();

/** Builds the row to save from the request, or throws one 400 listing every field that is not acceptable. */
export function brandingRow(
  dto: BrandingDto,
): Record<string, string | string[] | null> {
  const row: Record<string, string | string[] | null> = {};
  const problems: string[] = [];
  if (dto.name !== undefined) row.name = dto.name.trim();
  if (dto.bio !== undefined) {
    const bio = plain(dto.bio);
    row.description = bio || null;
  }
  for (const [field, column, label] of URL_FIELDS) {
    const raw = dto[field];
    if (raw === undefined) continue;
    if (typeof raw !== 'string' || raw.trim() === '') {
      row[column] = null;
      continue;
    }
    const clean = cleanHttpsUrl(raw);
    if (!clean) problems.push(`${label} must be a full https:// address`);
    else row[column] = clean;
  }
  if (dto.brandColor !== undefined) {
    if (dto.brandColor.trim() === '') row.brand_color = null;
    else {
      const colour = cleanColour(dto.brandColor);
      if (!colour) problems.push('The accent colour must look like #2c3d8f');
      else row.brand_color = colour;
    }
  }
  if (dto.tagline !== undefined) row.tagline = plain(dto.tagline) || null;
  if (dto.publicEmail !== undefined) {
    const email = dto.publicEmail.trim();
    if (email && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email))
      problems.push('The public email must look like name@club.org');
    else row.public_email = email || null;
  }
  if (dto.publicPhone !== undefined) {
    const phone = dto.publicPhone.trim();
    if (phone && !/^[+0-9()\-\s]{7,20}$/.test(phone))
      problems.push('The public phone must be 7 to 20 digits');
    else row.public_phone = phone || null;
  }
  if (dto.galleryUrls !== undefined) {
    const urls: string[] = [];
    for (const raw of dto.galleryUrls) {
      if (!raw.trim()) continue;
      const clean = cleanHttpsUrl(raw);
      if (!clean)
        problems.push('Every gallery link must be a full https:// address');
      else if (!urls.includes(clean)) urls.push(clean);
    }
    row.gallery_urls = urls;
  }
  if (problems.length) throw new BadRequestException([...new Set(problems)]);
  return row;
}

/**
 * The organiser's public face: display name, short bio, website, social links, logo address and accent colour. Saved on the
 * organizers row, which the event page already reads for its "Hosted by" block. There is no file upload (file storage is not set
 * up), so the logo is an https address. Columns that the database does not have yet are skipped and reported, never a 500.
 */
@Injectable()
export class BrandingService {
  private readonly logger = new Logger(BrandingService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async get(organizerId: string) {
    const tiers = [
      [...BASE, ...SOCIAL, ...BRAND, ...PUBLIC, ...ICON],
      [...BASE, ...SOCIAL, ...BRAND, ...PUBLIC],
      [...BASE, ...SOCIAL, ...BRAND],
      [...BASE, ...SOCIAL],
      BASE,
    ];
    for (const columns of tiers) {
      const { data, error } = await this.supabase.client
        .from('organizers')
        .select(columns.join(', '))
        .eq('id', organizerId)
        .maybeSingle();
      if (error) {
        if (isMissingColumn(error)) continue;
        this.fail('read', error);
      }
      if (!data) throw new NotFoundException('Organiser not found');
      return {
        ...(data as unknown as Record<string, unknown>),
        supports: {
          social: columns.includes('facebook_url'),
          brand_color: columns.includes('brand_color'),
          public_page: columns.includes('tagline'),
          favicon: columns.includes('favicon_url'),
        },
      };
    }
    throw new InternalServerErrorException('Could not load branding');
  }

  async save(organizerId: string, userId: string, dto: BrandingDto) {
    const wanted = brandingRow(dto);
    if (Object.keys(wanted).length === 0)
      throw new BadRequestException('Nothing to change');
    const before =
      wanted.name === undefined ? null : await this.currentName(organizerId);
    const skipped: string[] = [];
    let row = { ...wanted };
    // Only the groups this save touches, newest database update first; null is the last try.
    const groups = [ICON, PUBLIC, BRAND, SOCIAL].filter((g) =>
      g.some((column) => column in wanted),
    );
    for (const drop of [...groups, null]) {
      if (Object.keys(row).length === 0) break;
      const { data, error } = await this.supabase.client
        .from('organizers')
        .update(row)
        .eq('id', organizerId)
        .select('id');
      if (!error) {
        if (((data ?? []) as unknown[]).length === 0)
          throw new NotFoundException('Organiser not found');
        await writeAudit(this.supabase, {
          organizerId,
          actorUserId: userId,
          action: 'organizer.branding',
          entityType: 'organizer',
          entityId: organizerId,
          summary: 'Changed the public branding',
          changes: {
            fields: Object.keys(row),
            ...(before !== null && before !== row.name
              ? { name: { from: before, to: row.name } }
              : {}),
          },
        });
        return {
          saved: Object.keys(row),
          skipped,
          ...(await this.get(organizerId)),
        };
      }
      if (error.code === '23505')
        throw new ConflictException('Another organiser already uses that name');
      if (!isMissingColumn(error) || !drop) this.fail('save', error);
      const next = { ...row };
      for (const column of drop) {
        if (column in next) {
          delete next[column];
          skipped.push(column);
        }
      }
      row = next;
    }
    throw new BadRequestException(
      'Those fields cannot be saved until the database update is applied',
    );
  }

  /** The name before a save, for the audit row. A failed read leaves it out rather than blocking the save. */
  private async currentName(organizerId: string): Promise<string | null> {
    const { data } = await this.supabase.client
      .from('organizers')
      .select('name')
      .eq('id', organizerId)
      .maybeSingle<{ name: string }>();
    return data?.name ?? null;
  }

  private fail(action: string, error: DbError): never {
    this.logger.error(`branding ${action} -> ${error.message}`);
    throw new InternalServerErrorException('Could not complete that request');
  }
}
