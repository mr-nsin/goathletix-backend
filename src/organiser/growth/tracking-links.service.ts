import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { writeAudit } from '../verification/audit-log';
import type {
  CreateLinkDto,
  ListLinksQueryDto,
  UpdateLinkDto,
} from './growth.dto';
import {
  ID_CHUNK,
  SETUP_MESSAGE,
  assertEvent,
  failWith,
  isMissing,
  pageAll,
  typed,
} from './growth.shared';
import {
  commissionDue,
  commissionLabel,
  generateCode,
  statsByCode,
  type CodeStats,
  type CommissionType,
  type StatOrder,
  type StatTicket,
} from './growth.logic';

const LINK_COLUMNS =
  'id, event_id, kind, name, code, contact_name, contact_email, commission_type, commission_value, note, is_active, created_at';

export interface LinkRow {
  id: string;
  event_id: string;
  kind: string;
  name: string;
  code: string;
  contact_name: string | null;
  contact_email: string | null;
  commission_type: CommissionType;
  commission_value: number;
  note: string | null;
  is_active: boolean;
  created_at: string;
}
type OrderStat = StatOrder & { event_context_id: string | null };

/**
 * Tracking links: one capability with three views (campaigns, affiliates, referrals). A link is a short code on the public event
 * page (`?ref=code`). The booking stores the code on the order, and this service reads it back as registrations and money. No
 * click is tracked and no money moves: commission is a figure the organiser pays outside GoAthletix.
 */
@Injectable()
export class TrackingLinksService {
  private readonly logger = new Logger(TrackingLinksService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, query: ListLinksQueryDto) {
    if (query.eventId)
      await assertEvent(this.supabase, this.logger, organizerId, query.eventId);
    let q = this.supabase.client
      .from('organiser_tracking_links')
      .select(LINK_COLUMNS)
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    if (query.kind) q = q.eq('kind', query.kind);
    const { data, error } = await q
      .order('created_at', { ascending: false })
      .range(0, 499);
    if (error) {
      if (isMissing(error))
        return {
          links: [],
          attribution_ready: false,
          setup_needed: true,
          message: SETUP_MESSAGE,
        };
      failWith(this.logger, 'load the links', error);
    }
    const links = (data ?? []) as unknown as LinkRow[];
    const eventIds = [...new Set(links.map((l) => l.event_id))];
    const names = await this.eventNames(organizerId, eventIds);
    const { byEvent, ready } = await this.stats(eventIds);
    const traffic = await this.linkTraffic(eventIds);
    return {
      links: links.map((l) => {
        const s = byEvent.get(l.event_id)?.get(l.code) ?? {
          orders: 0,
          registrations: 0,
          paid_registrations: 0,
          collected_inr: 0,
        };
        const terms = {
          type: l.commission_type,
          value: l.commission_value,
        };
        return {
          id: l.id,
          event_id: l.event_id,
          event_name: names.get(l.event_id) ?? null,
          kind: l.kind,
          name: l.name,
          code: l.code,
          contact_name: l.contact_name,
          contact_email: l.contact_email,
          commission: { ...terms, label: commissionLabel(terms) },
          note: l.note,
          is_active: l.is_active,
          created_at: l.created_at,
          stats: s,
          traffic: traffic
            ? (traffic.get(`${l.event_id}:${l.code}`) ?? {
                views: 0,
                checkouts: 0,
              })
            : null,
          commission_due_inr: commissionDue(
            terms,
            s.collected_inr,
            s.paid_registrations,
          ),
        };
      }),
      attribution_ready: ready,
      setup_needed: false,
      message: ready
        ? null
        : 'Registrations cannot be matched to links yet because the orders update has not been applied.',
    };
  }

  /** Views and checkout starts per link code; null when traffic counting is not available. */
  private async linkTraffic(eventIds: string[]) {
    const out = new Map<string, { views: number; checkouts: number }>();
    if (!eventIds.length) return out;
    const { data, error } = await this.supabase.client
      .from('event_traffic_counts')
      .select('event_id, ref_code, views, checkouts')
      .in('event_id', eventIds)
      .range(0, 4999);
    if (error || !Array.isArray(data)) return null;
    for (const r of data as {
      event_id: string;
      ref_code: string;
      views: number;
      checkouts: number;
    }[]) {
      if (!r.ref_code) continue;
      const k = `${r.event_id}:${r.ref_code}`;
      const t = out.get(k) ?? { views: 0, checkouts: 0 };
      t.views += r.views;
      t.checkouts += r.checkouts;
      out.set(k, t);
    }
    return out;
  }

  async create(organizerId: string, userId: string, dto: CreateLinkDto) {
    await assertEvent(this.supabase, this.logger, organizerId, dto.eventId);
    const terms = this.terms(dto.kind, dto.commissionType, dto.commissionValue);
    const base = {
      organizer_id: organizerId,
      event_id: dto.eventId,
      kind: dto.kind,
      name: dto.name.trim(),
      contact_name:
        dto.kind === 'affiliate'
          ? (dto.contactName?.trim() ?? dto.name.trim())
          : null,
      contact_email:
        dto.kind === 'affiliate' ? (dto.contactEmail?.trim() ?? null) : null,
      commission_type: terms.type,
      commission_value: terms.value,
      note: dto.note?.trim() || null,
      created_by: userId,
    };
    for (let attempt = 0; attempt < 5; attempt++) {
      const code = dto.code ?? generateCode();
      const { data, error } = await this.supabase.client
        .from('organiser_tracking_links')
        .insert({ ...base, code })
        .select(LINK_COLUMNS)
        .single();
      if (error) {
        if (error.code === '23505') {
          if (dto.code)
            throw new ConflictException(
              'That code is already used for this event. Choose another.',
            );
          continue; // a generated code collided: try another
        }
        failWith(this.logger, 'create the link', error);
      }
      const row = typed<LinkRow>(data);
      await writeAudit(this.supabase, {
        organizerId,
        eventId: dto.eventId,
        actorUserId: userId,
        action: 'tracking_link.create',
        entityType: 'tracking_link',
        entityId: row.id,
        summary: `Created ${dto.kind} link "${base.name}"`,
        changes: { kind: dto.kind, code },
      });
      return row;
    }
    throw new ConflictException('Could not make a free code. Try again.');
  }

  async update(
    organizerId: string,
    userId: string,
    linkId: string,
    dto: UpdateLinkDto,
  ) {
    const { data: found, error: findError } = await this.supabase.client
      .from('organiser_tracking_links')
      .select(LINK_COLUMNS)
      .eq('id', linkId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (findError) failWith(this.logger, 'look up the link', findError);
    if (!found) throw new NotFoundException('Link not found');
    const link = typed<LinkRow>(found);

    const patch: Record<string, unknown> = {};
    if (dto.name !== undefined) patch.name = dto.name.trim();
    if (dto.isActive !== undefined) patch.is_active = dto.isActive;
    if (dto.note !== undefined) patch.note = dto.note.trim() || null;
    if (link.kind === 'affiliate') {
      if (dto.contactName !== undefined)
        patch.contact_name = dto.contactName.trim();
      if (dto.contactEmail !== undefined)
        patch.contact_email = dto.contactEmail.trim();
    }
    if (dto.commissionType !== undefined || dto.commissionValue !== undefined) {
      const terms = this.terms(
        link.kind,
        dto.commissionType ?? link.commission_type,
        dto.commissionValue ??
          (dto.commissionType === undefined ? link.commission_value : 0),
      );
      patch.commission_type = terms.type;
      patch.commission_value = terms.value;
    }
    if (Object.keys(patch).length === 0)
      throw new BadRequestException('Nothing to change');

    const { data, error } = await this.supabase.client
      .from('organiser_tracking_links')
      .update(patch)
      .eq('id', linkId)
      .eq('organizer_id', organizerId)
      .select(LINK_COLUMNS)
      .maybeSingle();
    if (error) failWith(this.logger, 'update the link', error);
    if (!data) throw new NotFoundException('Link not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId: link.event_id,
      actorUserId: userId,
      action: 'tracking_link.update',
      entityType: 'tracking_link',
      entityId: linkId,
      summary: `Updated link "${link.name}"`,
      changes: { fields: Object.keys(patch) },
    });
    return typed<LinkRow>(data);
  }

  /** Commission only makes sense for an affiliate. A percent is at most 100. */
  private terms(
    kind: string,
    type: string | undefined,
    value: number | undefined,
  ): { type: CommissionType; value: number } {
    if (kind !== 'affiliate' || !type || type === 'none')
      return { type: 'none', value: 0 };
    const v = value ?? 0;
    if (type === 'percent' && v > 100)
      throw new BadRequestException('A percent cannot be more than 100');
    return { type: type as CommissionType, value: v };
  }

  private async eventNames(organizerId: string, ids: string[]) {
    const out = new Map<string, string | null>();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const { data, error } = await this.supabase.client
        .from('events')
        .select('id, event_name')
        .eq('organizer_id', organizerId)
        .in('id', ids.slice(i, i + ID_CHUNK));
      if (error) failWith(this.logger, 'load the events', error);
      for (const e of (data ?? []) as unknown as Array<{
        id: string;
        event_name: string | null;
      }>)
        out.set(e.id, e.event_name);
    }
    return out;
  }

  /** Per event, per code: registrations and money. A missing orders.source_code column reads as "not ready", not an error. */
  private async stats(eventIds: string[]) {
    const byEvent = new Map<string, Map<string, CodeStats>>();
    for (let i = 0; i < eventIds.length; i += ID_CHUNK) {
      const ids = eventIds.slice(i, i + ID_CHUNK);
      let orders: OrderStat[];
      try {
        ({ rows: orders } = await pageAll<OrderStat>(
          this.logger,
          'load link orders',
          (from, to) =>
            this.supabase.client
              .from('orders')
              .select('id, status, total_inr, source_code, event_context_id')
              .in('event_context_id', ids)
              .not('source_code', 'is', null)
              .order('created_at', { ascending: true })
              .order('id', { ascending: true })
              .range(from, to),
        ));
      } catch (e) {
        if (isMissingColumnError(e)) return { byEvent, ready: false };
        throw e;
      }
      const tickets: StatTicket[] = [];
      for (let j = 0; j < orders.length; j += ID_CHUNK) {
        const { rows } = await pageAll<StatTicket>(
          this.logger,
          'load link tickets',
          (from, to) =>
            this.supabase.client
              .from('tickets')
              .select('order_id, status')
              .in(
                'order_id',
                orders.slice(j, j + ID_CHUNK).map((o) => o.id),
              )
              .order('id', { ascending: true })
              .range(from, to),
        );
        tickets.push(...rows);
      }
      const grouped = new Map<string, OrderStat[]>();
      for (const o of orders) {
        if (!o.event_context_id) continue;
        const l = grouped.get(o.event_context_id) ?? [];
        l.push(o);
        grouped.set(o.event_context_id, l);
      }
      for (const [eventId, list] of grouped)
        byEvent.set(eventId, statsByCode(list, tickets));
    }
    return { byEvent, ready: true };
  }
}

/** failWith turns a missing column into the 503 "not set up" exception; here that means "attribution not ready". */
function isMissingColumnError(e: unknown): boolean {
  return (
    typeof e === 'object' &&
    e !== null &&
    'getStatus' in e &&
    (e as { getStatus: () => number }).getStatus() === 503
  );
}
