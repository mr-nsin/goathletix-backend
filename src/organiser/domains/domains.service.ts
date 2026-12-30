import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { verificationOn } from '../competitions/verification';
import { storedPage } from '../public-page/public-page.logic';
import { randomBytes } from 'crypto';
import { SlidingWindowLimiter } from '../../common/throttle/sliding-window';
import { SupabaseService } from '../../supabase.service';
import {
  assertEvent,
  failWith,
  isMissing,
  notSetUp,
  typed,
} from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import {
  DNS_RESOLVER,
  txtName,
  verifyDns,
  type DnsResolver,
} from './dns-verify';
import {
  DOMAIN_HOSTING,
  MANUAL_NOTE,
  type DomainHosting,
} from './domain-hosting';
import type { CreateDomainDto } from './dto';
import { parsePlatformHosts, validateHostname } from './hostname';
import { publishedLandingOrNull } from '../event-config/landing';

export interface PublicEventRow {
  id: string;
  event_name: string;
  city: string | null;
  start_date: string;
  end_date: string | null;
}

const COLUMNS =
  'id, organizer_id, event_id, hostname, verification_token, status, last_error, verified_at, last_checked_at, created_at';
/** Someone else's claim that never passed DNS proof stops blocking the name after this long. */
export const CLAIM_TTL_MS = 72 * 60 * 60 * 1000;
export const MAX_DOMAINS_PER_ORGANISER = 10;
export const CHECK_GAP_MS = 30_000;
export const LIVE_STATUSES = ['verified', 'active'];
/** How often the schedule looks again (GA-076). A live domain that just failed once is looked at again sooner. */
export const RECHECK_LIVE_MS = 24 * 60 * 60 * 1000;
export const RECHECK_UNPROVEN_MS = 6 * 60 * 60 * 1000;
export const RECHECK_STRUCK_MS = 60 * 60 * 1000;
/** A claim never proven is left alone after this long. */
export const RECHECK_GIVE_UP_MS = 14 * 24 * 60 * 60 * 1000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface DomainRow {
  id: string;
  organizer_id: string;
  event_id: string | null;
  hostname: string;
  verification_token: string;
  status: 'pending' | 'verifying' | 'verified' | 'active' | 'failed';
  last_error: string | null;
  verified_at: string | null;
  last_checked_at: string | null;
  created_at: string;
}

/** The CNAME or address organisers point at (env CUSTOM_DOMAIN_TARGET). null: not configured. */
export function routingTarget(env: NodeJS.ProcessEnv = process.env) {
  const value = (env.CUSTOM_DOMAIN_TARGET ?? '')
    .trim()
    .toLowerCase()
    .replace(/\.$/, '');
  return value || null;
}

export function ownHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  const target = routingTarget(env);
  return [
    ...parsePlatformHosts(env.PLATFORM_HOSTS),
    ...(target ? [target] : []),
  ];
}

const tooMany = (seconds: number) =>
  new HttpException(
    `Please wait ${seconds} seconds before checking again.`,
    HttpStatus.TOO_MANY_REQUESTS,
  );

@Injectable()
export class DomainsService {
  private readonly logger = new Logger(DomainsService.name);
  /** At most 10 DNS checks a minute per organiser, whatever the domain. */
  private readonly checks = new SlidingWindowLimiter(10, 60_000);
  /** Live domains whose last scheduled check found the records wrong. In memory: a restart is lenient, not strict. */
  private readonly strikes = new Set<string>();

  constructor(
    private readonly supabase: SupabaseService,
    @Inject(DNS_RESOLVER) private readonly dns: DnsResolver,
    @Inject(DOMAIN_HOSTING) private readonly hosting: DomainHosting,
  ) {}

  private present(row: DomainRow) {
    const target = routingTarget();
    const { organizer_id: _org, verification_token, ...rest } = row;
    void _org;
    return {
      ...rest,
      records: {
        txt: { name: txtName(row.hostname), value: verification_token },
        target,
      },
    };
  }

  private meta(setupNeeded: boolean) {
    return {
      setup_needed: setupNeeded,
      target: routingTarget(),
      hosting: {
        provider: this.hosting.provider,
        note: this.hosting.provider === 'manual' ? MANUAL_NOTE : '',
      },
    };
  }

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .range(0, 49);
    if (error) {
      if (isMissing(error)) return { domains: [], ...this.meta(true) };
      failWith(this.logger, 'load your domains', error);
    }
    return {
      domains: typed<DomainRow[]>(data ?? []).map((r) => this.present(r)),
      ...this.meta(false),
    };
  }

  async add(organizerId: string, userId: string, dto: CreateDomainDto) {
    // Ownership of the event first: nothing else is read for an event of another organiser.
    if (dto.eventId)
      await assertEvent(this.supabase, this.logger, organizerId, dto.eventId);

    const checked = validateHostname(dto.hostname, ownHosts());
    if (!checked.ok) throw new BadRequestException(checked.reason);
    const { hostname } = checked;

    const mine = await this.supabase.client
      .from('organiser_domains')
      .select('id')
      .eq('organizer_id', organizerId)
      .range(0, MAX_DOMAINS_PER_ORGANISER);
    if (mine.error) failWith(this.logger, 'load your domains', mine.error);
    if ((mine.data ?? []).length >= MAX_DOMAINS_PER_ORGANISER)
      throw new ConflictException(
        `You can connect up to ${MAX_DOMAINS_PER_ORGANISER} domains. Remove one first.`,
      );

    await this.releaseStaleClaim(organizerId, hostname);

    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .insert({
        organizer_id: organizerId,
        event_id: dto.eventId ?? null,
        hostname,
        verification_token: `ga-verify-${randomBytes(20).toString('hex')}`,
        status: 'pending',
      })
      .select(COLUMNS)
      .single();
    if (error) {
      if (error.code === '23505') throw this.taken();
      failWith(this.logger, 'add the domain', error);
    }
    const row = typed<DomainRow>(data);
    await writeAudit(this.supabase, {
      organizerId,
      eventId: row.event_id,
      actorUserId: userId,
      action: 'domain.add',
      entityType: 'domain',
      entityId: row.id,
      summary: `Added domain ${hostname}`,
    });
    return this.present(row);
  }

  private taken() {
    return new ConflictException(
      'This domain is already connected or waiting to be verified. Contact support if it is yours.',
    );
  }

  /** A name has one owner. An old claim by someone else that never passed DNS proof is released. */
  private async releaseStaleClaim(organizerId: string, hostname: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .select('id, organizer_id, status, verified_at, created_at')
      .eq('hostname', hostname)
      .maybeSingle<
        Pick<
          DomainRow,
          'id' | 'organizer_id' | 'status' | 'verified_at' | 'created_at'
        >
      >();
    if (error) failWith(this.logger, 'check the domain', error);
    if (!data) return;
    if (data.organizer_id === organizerId)
      throw new ConflictException('You have already added this domain.');
    const unverified =
      !data.verified_at && !LIVE_STATUSES.includes(data.status);
    if (!unverified || Date.now() - Date.parse(data.created_at) < CLAIM_TTL_MS)
      throw this.taken();
    // Conditions repeated so a claim verified in the meantime survives.
    const removed = await this.supabase.client
      .from('organiser_domains')
      .delete()
      .eq('id', data.id)
      .eq('organizer_id', data.organizer_id)
      .is('verified_at', null);
    if (removed.error)
      failWith(this.logger, 'release an expired claim', removed.error);
  }

  private async own(organizerId: string, domainId: string): Promise<DomainRow> {
    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .select(COLUMNS)
      .eq('id', domainId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'load the domain', error);
    if (!data) throw new NotFoundException('Domain not found');
    return typed<DomainRow>(data);
  }

  async check(organizerId: string, userId: string, domainId: string) {
    const row = await this.own(organizerId, domainId);
    const since = row.last_checked_at
      ? Date.now() - Date.parse(row.last_checked_at)
      : Infinity;
    if (since < CHECK_GAP_MS)
      throw tooMany(Math.ceil((CHECK_GAP_MS - since) / 1000));
    const slot = this.checks.hit(organizerId);
    if (!slot.allowed) throw tooMany(slot.retryAfterSeconds);

    const next = await this.verify(row, false);
    await writeAudit(this.supabase, {
      organizerId,
      eventId: next.event_id,
      actorUserId: userId,
      action: 'domain.check',
      entityType: 'domain',
      entityId: next.id,
      summary: `Checked DNS for ${next.hostname}: ${next.status}`,
      changes: { from: row.status, to: next.status },
    });
    return this.present(next);
  }

  /**
   * One DNS check and its result saved. A scheduled check gives a live domain the benefit of the doubt once:
   * it goes offline only when two checks in a row find the records wrong.
   */
  private async verify(row: DomainRow, scheduled: boolean): Promise<DomainRow> {
    const outcome = await verifyDns(
      this.dns,
      row.hostname,
      row.verification_token,
      routingTarget(),
    );
    const now = new Date().toISOString();
    const wasLive = LIVE_STATUSES.includes(row.status);
    const change: Partial<DomainRow> & { updated_at: string } = {
      last_checked_at: now,
      updated_at: now,
    };
    const lapsed =
      outcome.state !== 'verified' &&
      !(outcome.state === 'waiting' && outcome.transient);
    if (outcome.state === 'verified') {
      const host = await this.hosting.attach(row.hostname);
      change.status = host.state === 'attached' ? 'active' : 'verified';
      change.verified_at = row.verified_at ?? now;
      change.last_error = null;
      this.strikes.delete(row.id);
    } else if (outcome.state === 'waiting' && outcome.transient && wasLive) {
      // A resolver hiccup must not take a working domain offline.
      change.last_error = outcome.reason;
    } else if (scheduled && wasLive && lapsed && !this.strikes.has(row.id)) {
      this.strikes.add(row.id);
      change.last_error = outcome.reason;
    } else {
      // Records gone or wrong: the proof has lapsed and the domain stops resolving.
      change.status = outcome.state === 'failed' ? 'failed' : 'verifying';
      change.verified_at = null;
      change.last_error = outcome.reason;
      this.strikes.delete(row.id);
    }

    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .update(change)
      .eq('id', row.id)
      .eq('organizer_id', row.organizer_id)
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'save the check', error);
    return typed<DomainRow>(data);
  }

  /** Re-checks the domains that are due, oldest first. Returns how many were checked. */
  async recheckDue(limit = 20, now = Date.now()): Promise<number> {
    // Without the address domains must point at, every check would fail: leave them all as they are.
    if (!routingTarget()) return 0;
    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .select(COLUMNS)
      .in('status', [...LIVE_STATUSES, 'pending', 'verifying'])
      .order('last_checked_at', { ascending: true, nullsFirst: true })
      .range(0, 499);
    if (error) {
      if (!isMissing(error))
        this.logger.warn(`scheduled check: ${error.code ?? 'error'}`);
      return 0;
    }
    const due = typed<DomainRow[]>(data ?? [])
      .filter((row) => {
        const live = LIVE_STATUSES.includes(row.status);
        if (!live && now - Date.parse(row.created_at) > RECHECK_GIVE_UP_MS)
          return false;
        const gap = !live
          ? RECHECK_UNPROVEN_MS
          : this.strikes.has(row.id)
            ? RECHECK_STRUCK_MS
            : RECHECK_LIVE_MS;
        return (
          !row.last_checked_at || now - Date.parse(row.last_checked_at) >= gap
        );
      })
      .slice(0, limit);
    let done = 0;
    for (const row of due) {
      try {
        const next = await this.verify(row, true);
        done += 1;
        if (next.status === row.status) continue;
        await writeAudit(this.supabase, {
          organizerId: row.organizer_id,
          eventId: row.event_id,
          actorUserId: null,
          action: 'domain.recheck',
          entityType: 'domain',
          entityId: row.id,
          summary: `Scheduled DNS check of ${row.hostname}: ${next.status}`,
          changes: { from: row.status, to: next.status },
        });
      } catch (e) {
        this.logger.warn(
          `scheduled check of one domain failed: ${e instanceof Error ? e.message : 'unknown error'}`,
        );
      }
    }
    return done;
  }

  async remove(organizerId: string, userId: string, domainId: string) {
    const row = await this.own(organizerId, domainId);
    await this.hosting.detach(row.hostname);
    const { error } = await this.supabase.client
      .from('organiser_domains')
      .delete()
      .eq('id', row.id)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'remove the domain', error);
    await writeAudit(this.supabase, {
      organizerId,
      eventId: row.event_id,
      actorUserId: userId,
      action: 'domain.remove',
      entityType: 'domain',
      entityId: row.id,
      summary: `Removed domain ${row.hostname}`,
    });
    return { removed: true };
  }

  /**
   * Public lookup for the site's proxy. Only verified or active names answer. With `event`, also checks
   * that the event may be shown on this host, so one organiser's domain never shows another's event.
   */
  async resolve(host: string, event?: string) {
    const gone = () => new NotFoundException('Not found');
    const checked = validateHostname(host.replace(/:\d+$/, ''));
    if (!checked.ok) throw gone();
    const { data, error } = await this.supabase.client
      .from('organiser_domains')
      .select('organizer_id, event_id, status, organizer:organizers(slug)')
      .eq('hostname', checked.hostname)
      .in('status', LIVE_STATUSES)
      .maybeSingle();
    if (error) {
      if (isMissing(error)) throw gone();
      failWith(this.logger, 'resolve the domain', error);
    }
    if (!data) throw gone();
    const row = typed<{
      organizer_id: string;
      event_id: string | null;
      organizer: { slug: string | null } | null;
    }>(data);

    if (event) {
      if (row.event_id) {
        if (row.event_id !== event) throw gone();
      } else {
        if (!UUID_RE.test(event)) throw gone();
        await assertEvent(this.supabase, this.logger, row.organizer_id, event);
      }
    }
    return {
      organizerId: row.organizer_id,
      slug: row.organizer?.slug ?? null,
      eventId: row.event_id,
    };
  }

  /** Organisers whose public page has at least one public published event, for the sitemap. */
  async organiserSlugs() {
    const slugs = new Set<string>();
    const size = 1000;
    for (let page = 0; page < 20; page += 1) {
      const { data, error } = await this.supabase.client
        .from('events')
        .select('organizer:organizers!inner(slug)')
        .eq('visibility', 'public')
        .eq('publication_status', 'published')
        .is('deleted_at', null)
        .order('id', { ascending: true })
        .range(page * size, page * size + size - 1);
      if (error) {
        if (isMissing(error)) break;
        failWith(this.logger, 'list the organisers', error);
      }
      const rows = typed<{ organizer: { slug: string | null } | null }[]>(
        data ?? [],
      );
      for (const row of rows)
        if (row.organizer?.slug) slugs.add(row.organizer.slug);
      if (rows.length < size) break;
    }
    return { slugs: [...slugs].sort() };
  }

  /** The minimal organiser page shown at the root of an organiser domain: name, logo, upcoming published events. */
  async organiserPage(slug: string) {
    if (!/^[a-z0-9][a-z0-9-]{0,99}$/i.test(slug))
      throw new NotFoundException('Organiser not found');
    const org = await this.supabase.client
      .from('organizers')
      .select('id, name, logo_url, slug')
      .eq('slug', slug.toLowerCase())
      .maybeSingle<{
        id: string;
        name: string;
        logo_url: string | null;
        slug: string;
      }>();
    if (org.error) failWith(this.logger, 'load the organiser', org.error);
    if (!org.data) throw new NotFoundException('Organiser not found');
    // Today in India, as a calendar date: splits upcoming from past.
    const today = new Date(Date.now() + 5.5 * 3_600_000)
      .toISOString()
      .slice(0, 10);
    const events = await this.supabase.client
      .from('events')
      .select('id, event_name, city, start_date, end_date')
      .eq('organizer_id', org.data.id)
      // Private and unlisted events are never listed; drafts and deleted ones neither.
      .eq('visibility', 'public')
      .eq('publication_status', 'published')
      .is('deleted_at', null)
      .order('start_date', { ascending: false })
      .range(0, 199);
    if (events.error && !isMissing(events.error))
      failWith(this.logger, 'load the events', events.error);
    if (events.error) throw notSetUp();
    const rows = typed<PublicEventRow[]>(events.data ?? []);
    const upcoming = (e: PublicEventRow) =>
      (e.end_date ?? e.start_date).slice(0, 10) >= today;
    const look = await this.organiserLook(org.data.id);
    const profile = await this.organiserProfile(org.data.id);
    const page = await this.publishedPage(org.data.id);
    const past = rows.filter((e) => !upcoming(e)).slice(0, 48);
    return {
      ...profile,
      page,
      resultEvents: page ? await this.withResults(past) : [],
      name: org.data.name,
      slug: org.data.slug,
      logoUrl: org.data.logo_url,
      faviconUrl: await this.favicon(org.data.id),
      bio: look.bio,
      brandColor: look.brandColor,
      theme: look.theme,
      events: rows.filter(upcoming).reverse().slice(0, 100),
      past,
    };
  }

  /** The organiser's published page design. Without the table (SQL not applied) the standard page shows. */
  private async publishedPage(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_pages')
      .select('published')
      .eq('organizer_id', organizerId)
      .maybeSingle<{ published: unknown }>();
    return error ? null : storedPage(data?.published);
  }

  /** Past events that have finish results anyone may see. */
  private async withResults(events: PublicEventRow[]) {
    const out: { id: string; event_name: string }[] = [];
    for (const e of events.slice(0, 12)) {
      let only: boolean;
      try {
        only = await verificationOn(this.supabase.client, e.id);
      } catch {
        break;
      }
      let q = this.supabase.client
        .from('events_results')
        .select('id')
        .eq('event_id', e.id);
      if (only) q = q.not('verified_at', 'is', null);
      const { data, error } = await q.limit(1);
      if (error) break;
      if (data?.length) out.push({ id: e.id, event_name: e.event_name });
    }
    return out;
  }

  /** The browser-tab icon. Without the column (SQL not applied) there is none. */
  private async favicon(organizerId: string): Promise<string | null> {
    const { data, error } = await this.supabase.client
      .from('organizers')
      .select('favicon_url')
      .eq('id', organizerId)
      .maybeSingle<{ favicon_url: string | null }>();
    const url = error ? null : data?.favicon_url;
    return url && /^https:\/\//i.test(url) ? url : null;
  }

  /**
   * What the organiser chose to publish: website, social links, tagline, public contact and gallery. Columns may be
   * missing (pending SQL), so the widest set that exists is read. Only http(s) addresses ever leave here.
   */
  private async organiserProfile(organizerId: string) {
    const links = [
      'website_url',
      'instagram_url',
      'facebook_url',
      'youtube_url',
      'x_url',
      'linkedin_url',
      'strava_url',
      'whatsapp_url',
    ];
    let row: Record<string, unknown> = {};
    for (const columns of [
      [...links, 'tagline', 'public_email', 'public_phone', 'gallery_urls'],
      links,
      ['website_url', 'instagram_url'],
    ]) {
      const { data, error } = await this.supabase.client
        .from('organizers')
        .select(columns.join(', '))
        .eq('id', organizerId)
        .maybeSingle();
      if (error) continue;
      row = (data ?? {}) as unknown as Record<string, unknown>;
      break;
    }
    const url = (v: unknown) =>
      typeof v === 'string' && /^https?:\/\/[^\s"<>]+$/i.test(v) ? v : null;
    const text = (v: unknown, max: number) =>
      typeof v === 'string' ? v.trim().slice(0, max) || null : null;
    return {
      links: Object.fromEntries(
        links.flatMap((column) => {
          const value = url(row[column]);
          return value ? [[column.replace(/_url$/, ''), value]] : [];
        }),
      ),
      tagline: text(row.tagline, 140),
      contact: {
        email: text(row.public_email, 160),
        phone: text(row.public_phone, 20),
      },
      gallery: (Array.isArray(row.gallery_urls) ? row.gallery_urls : [])
        .map(url)
        .filter((v): v is string => v !== null)
        .slice(0, 8),
    };
  }

  /** Bio, brand colour and published default style. Each column may still be missing, so each is read on its own. */
  private async organiserLook(organizerId: string) {
    const column = async (name: string): Promise<unknown> => {
      const { data, error } = await this.supabase.client
        .from('organizers')
        .select(name)
        .eq('id', organizerId)
        .maybeSingle();
      if (error) return null;
      return (
        (data as unknown as Record<string, unknown> | null)?.[name] ?? null
      );
    };
    const [bio, colour, defaults] = await Promise.all([
      column('description'),
      column('brand_color'),
      column('landing_defaults'),
    ]);
    return {
      bio: typeof bio === 'string' ? bio.trim().slice(0, 1000) || null : null,
      brandColor:
        typeof colour === 'string' && /^#[0-9a-f]{6}$/i.test(colour)
          ? colour
          : null,
      theme: publishedLandingOrNull(defaults),
    };
  }
}
