import { Injectable, Logger } from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import {
  assertEvent,
  failWith,
  isMissing,
  typed,
} from '../growth/growth.shared';
import type { BibLinksDto, GalleriesDto } from './race-photos.dto';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** BIBs are matched without regard to case. */
export const cleanBib = (bib: string) => bib.trim().toUpperCase();

export interface LinkRow {
  url: string;
  label: string | null;
}

/** Race photo links. Links only: nothing is uploaded or fetched. */
@Injectable()
export class RacePhotosService {
  private readonly logger = new Logger(RacePhotosService.name);

  constructor(private readonly supabase: SupabaseService) {}

  private galleriesOf(eventId: string) {
    return this.supabase.client
      .from('event_photo_links')
      .select('url, label')
      .eq('event_id', eventId)
      .eq('bib', '')
      .order('created_at', { ascending: true });
  }

  private bibCount(eventId: string) {
    return this.supabase.client
      .from('event_photo_links')
      .select('id', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .neq('bib', '');
  }

  async get(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const galleries = await this.galleriesOf(eventId).eq(
      'organizer_id',
      organizerId,
    );
    if (galleries.error) {
      if (isMissing(galleries.error))
        return { galleries: [], bib_links: 0, setup_needed: true };
      failWith(this.logger, 'load the photo links', galleries.error);
    }
    const count = await this.bibCount(eventId).eq('organizer_id', organizerId);
    if (count.error)
      failWith(this.logger, 'count the photo links', count.error);
    return {
      galleries: typed<LinkRow[]>(galleries.data ?? []),
      bib_links: count.count ?? 0,
      setup_needed: false,
    };
  }

  async saveGalleries(organizerId: string, eventId: string, dto: GalleriesDto) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const cleared = await this.supabase.client
      .from('event_photo_links')
      .delete()
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .eq('bib', '');
    if (cleared.error)
      failWith(this.logger, 'save the gallery links', cleared.error);
    const rows = [
      ...new Map(dto.galleries.map((g) => [g.url, g])).values(),
    ].map((g) => ({
      organizer_id: organizerId,
      event_id: eventId,
      bib: '',
      url: g.url,
      label: g.label?.trim() || null,
    }));
    if (rows.length) {
      const { error } = await this.supabase.client
        .from('event_photo_links')
        .insert(rows);
      if (error) failWith(this.logger, 'save the gallery links', error);
    }
    return { saved: rows.length };
  }

  async addBibLinks(organizerId: string, eventId: string, dto: BibLinksDto) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const rows = [
      ...new Map(
        dto.links.map((l) => [
          `${cleanBib(l.bib)} ${l.url}`,
          {
            organizer_id: organizerId,
            event_id: eventId,
            bib: cleanBib(l.bib),
            url: l.url,
          },
        ]),
      ).values(),
    ];
    const { error } = await this.supabase.client
      .from('event_photo_links')
      .upsert(rows, { onConflict: 'event_id,bib,url', ignoreDuplicates: true });
    if (error) failWith(this.logger, 'save the BIB links', error);
    return { saved: rows.length };
  }

  async clearBibLinks(organizerId: string, eventId: string) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { error } = await this.supabase.client
      .from('event_photo_links')
      .delete()
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId)
      .neq('bib', '');
    if (error) failWith(this.logger, 'remove the BIB links', error);
    return { cleared: true };
  }

  /** Galleries of a published public event, and the links for one BIB when asked. Never lists every BIB. */
  async publicPhotos(eventId: string, bib?: string) {
    const none = {
      galleries: [] as LinkRow[],
      has_bib_links: false,
      bib_links: [] as LinkRow[],
    };
    if (!UUID_RE.test(eventId)) return none;
    const event = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .is('deleted_at', null)
      .maybeSingle();
    if (event.error || !event.data) return none;
    const [galleries, count] = await Promise.all([
      this.galleriesOf(eventId),
      this.bibCount(eventId),
    ]);
    if (galleries.error || count.error) return none;
    let found: LinkRow[] = [];
    const wanted = cleanBib(typeof bib === 'string' ? bib : '');
    if (/^[A-Z0-9-]{1,20}$/.test(wanted)) {
      const res = await this.supabase.client
        .from('event_photo_links')
        .select('url, label')
        .eq('event_id', eventId)
        .eq('bib', wanted)
        .range(0, 99);
      found = typed<LinkRow[]>(res.data ?? []);
    }
    return {
      galleries: typed<LinkRow[]>(galleries.data ?? []),
      has_bib_links: (count.count ?? 0) > 0,
      bib_links: found,
    };
  }
}
