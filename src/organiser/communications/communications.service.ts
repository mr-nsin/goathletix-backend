import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { BroadcastDelivery } from './broadcast-delivery.service';
import { cast, writeAudit } from '../waivers/audit-log';
import {
  BROADCAST_CHANNELS,
  BroadcastDto,
  BroadcastsQueryDto,
  MessagesQueryDto,
  MessagesSummaryQueryDto,
  NotificationLogQueryDto,
} from './dto/communications.dto';
import { isMissing } from '../growth/growth.shared';
import {
  createUnsubscribeToken,
  normaliseRecipient,
  readUnsubscribeToken,
} from './unsubscribe-token';

const MAX_AUDIENCE = 5000;
const CHUNK = 500;
const BROADCAST_COLUMNS =
  'id, event_id, channel, audience, segment, subject, body, status, scheduled_at, sent_at, recipient_count, skipped_count, cancelled_at, error, created_at, updated_at';
const LOG_COLUMNS =
  'id, event_id, broadcast_id, ticket_id, channel, kind, recipient, subject, status, error, provider, attempts, sent_at, delivered_at, created_at';
const MESSAGE_COLUMNS =
  'id, event_id, broadcast_id, ticket_id, participant_id, channel, kind, subject, body, status, error, sent_at, created_at';
const SUMMARY_ROWS = 10000;
const MAX_SCHEDULE_AHEAD_MS = 366 * 24 * 60 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;

interface DbError {
  code?: string;
  message: string;
}

interface TicketRow {
  id: string;
  participant_id: string;
  attendee_name: string | null;
  attendee_email: string | null;
  attendee_phone: string | null;
  participants: {
    full_name: string | null;
    email: string | null;
    phone: string | null;
    user_id: string | null;
  } | null;
}

interface Audience {
  deliverable: {
    ticket: TicketRow;
    address: string;
    norm: string;
    name: string;
  }[];
  skipped: { ticket: TicketRow; address: string; reason: string }[];
}

/** `a***@example.com` or `*******123`. Enough to recognise a row, not enough to contact the person. */
export function maskRecipient(value: string): string {
  const at = value.indexOf('@');
  if (at > 0) return `${value[0]}***${value.slice(at)}`;
  if (value.length <= 3) return '***';
  return '*'.repeat(value.length - 3) + value.slice(-3);
}

/** Merge fields offered by the Communicate screen. Unknown fields are left as written. */
export function mergeMessage(
  text: string,
  fields: { name: string; event: string },
): string {
  const first = fields.name.trim().split(/\s+/)[0] ?? '';
  return text
    .replace(/\{first_name\}/g, first)
    .replace(/\{name\}/g, fields.name)
    .replace(/\{event\}/g, fields.event);
}

/**
 * Records broadcasts and their per-recipient notification_log rows (queued or skipped). Email rows are sent by
 * BroadcastDelivery when SMTP is configured; there is no SMS or WhatsApp provider.
 * Every query is scoped by organizer_id (service key bypasses RLS).
 */
@Injectable()
export class CommunicationsService {
  private readonly logger = new Logger(CommunicationsService.name);

  constructor(
    private readonly supabase: SupabaseService,
    @Optional() private readonly delivery?: BroadcastDelivery,
  ) {}

  async preview(organizerId: string, eventId: string, dto: BroadcastDto) {
    const event = await this.requireEvent(organizerId, eventId);
    await this.assertChannelOn(eventId, dto.channel);
    const audience = await this.resolve(organizerId, eventId, dto);
    const reasons: Record<string, number> = {};
    for (const s of audience.skipped) {
      reasons[s.reason] = (reasons[s.reason] ?? 0) + 1;
    }
    return {
      channel: dto.channel,
      audience: dto.audience,
      /** False: the broadcast is recorded and waits; nothing leaves the platform. */
      will_send: dto.channel === 'email' && (this.delivery?.ready() ?? false),
      recipient_count: audience.deliverable.length,
      skipped_count: audience.skipped.length,
      skipped_reasons: reasons,
      sample: audience.deliverable.slice(0, 3).map((r) => ({
        recipient: maskRecipient(r.address),
        body: mergeMessage(dto.body, {
          name: r.name,
          event: event.event_name,
        }).slice(0, 4000),
      })),
    };
  }

  async create(
    organizerId: string,
    userId: string,
    eventId: string,
    dto: BroadcastDto,
  ) {
    const event = await this.requireEvent(organizerId, eventId);
    const scheduledAt = this.scheduleFor(dto.scheduledAt);
    await this.assertChannelOn(eventId, dto.channel);
    const audience = await this.resolve(organizerId, eventId, dto);
    if (audience.deliverable.length === 0) {
      throw new BadRequestException('No one in this audience can be reached');
    }

    const { data, error } = await this.supabase.client
      .from('organizer_broadcasts')
      .insert({
        organizer_id: organizerId,
        event_id: eventId,
        channel: dto.channel,
        audience: dto.audience,
        segment: this.segmentJson(dto),
        subject: dto.subject ?? null,
        body: dto.body,
        status: 'scheduled',
        scheduled_at: scheduledAt,
        recipient_count: audience.deliverable.length,
        skipped_count: audience.skipped.length,
        created_by: userId,
      })
      .select('id')
      .single();
    if (error) this.fail('create', error);
    const { id } = cast<{ id: string }>(data);

    const base = {
      organizer_id: organizerId,
      event_id: eventId,
      broadcast_id: id,
      channel: dto.channel,
      kind: 'announcement',
      subject: dto.subject ?? null,
    };
    const rows = [
      ...audience.deliverable.map((r) => ({
        ...base,
        ticket_id: r.ticket.id,
        participant_id: r.ticket.participant_id,
        recipient: r.address,
        body: mergeMessage(dto.body, {
          name: r.name,
          event: event.event_name,
        }).slice(0, 4000),
        status: 'queued',
      })),
      ...audience.skipped.map((r) => ({
        ...base,
        ticket_id: r.ticket.id,
        participant_id: r.ticket.participant_id,
        recipient: r.address,
        body: dto.body,
        status: 'skipped',
        error: r.reason,
      })),
    ];
    for (let i = 0; i < rows.length; i += CHUNK) {
      const res = await this.supabase.client
        .from('notification_log')
        .insert(rows.slice(i, i + CHUNK));
      if (res.error) {
        await this.supabase.client
          .from('organizer_broadcasts')
          .update({
            status: 'cancelled',
            cancelled_at: new Date().toISOString(),
          })
          .eq('id', id)
          .eq('organizer_id', organizerId);
        this.fail('create log', res.error);
      }
    }
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'broadcast.create',
      entityType: 'broadcast',
      entityId: id,
      summary: `Broadcast recorded on ${dto.channel}`,
      changes: {
        channel: dto.channel,
        audience: dto.audience,
        recipients: audience.deliverable.length,
        skipped: audience.skipped.length,
      },
    });
    // Due now: send without making the organiser wait. Later ones are picked up by the delivery timer.
    if (dto.channel === 'email' && Date.parse(scheduledAt) <= Date.now())
      void this.delivery?.deliver(id);
    return this.get(organizerId, id);
  }

  async list(organizerId: string, query: BroadcastsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    if (query.eventId) await this.requireEvent(organizerId, query.eventId);
    let q = this.supabase.client
      .from('organizer_broadcasts')
      .select(BROADCAST_COLUMNS, { count: 'exact' })
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    const { data, error, count } = await q
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('list', error);
    return this.envelope(data ?? [], count ?? 0, page, limit);
  }

  async get(organizerId: string, broadcastId: string) {
    const { data, error } = await this.supabase.client
      .from('organizer_broadcasts')
      .select(BROADCAST_COLUMNS)
      .eq('id', broadcastId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('get', error);
    if (!data) throw new NotFoundException('Broadcast not found');
    return data as unknown as { id: string; status: string; event_id: string };
  }

  /** Only while it is still scheduled. Its queued log rows are marked skipped so nothing is picked up later. */
  async cancel(organizerId: string, userId: string, broadcastId: string) {
    const current = await this.get(organizerId, broadcastId);
    if (current.status !== 'scheduled') {
      throw new ConflictException(
        'Only a scheduled broadcast can be cancelled',
      );
    }
    const { data, error } = await this.supabase.client
      .from('organizer_broadcasts')
      .update({ status: 'cancelled', cancelled_at: new Date().toISOString() })
      .eq('id', broadcastId)
      .eq('organizer_id', organizerId)
      .eq('status', 'scheduled')
      .select('id')
      .maybeSingle();
    if (error) this.fail('cancel', error);
    if (!data) {
      throw new ConflictException(
        'Only a scheduled broadcast can be cancelled',
      );
    }
    const logs = await this.supabase.client
      .from('notification_log')
      .update({ status: 'skipped', error: 'broadcast cancelled' })
      .eq('broadcast_id', broadcastId)
      .eq('organizer_id', organizerId)
      .eq('status', 'queued');
    if (logs.error) this.fail('cancel log', logs.error);
    await writeAudit(this.supabase, this.logger, {
      organizerId,
      eventId: current.event_id,
      actorUserId: userId,
      action: 'broadcast.cancel',
      entityType: 'broadcast',
      entityId: broadcastId,
      summary: 'Broadcast cancelled',
    });
    return this.get(organizerId, broadcastId);
  }

  async log(
    organizerId: string,
    userId: string,
    query: NotificationLogQueryDto,
  ) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    if (query.eventId) await this.requireEvent(organizerId, query.eventId);
    let q = this.supabase.client
      .from('notification_log')
      .select(LOG_COLUMNS, { count: 'exact' })
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    if (query.broadcastId) q = q.eq('broadcast_id', query.broadcastId);
    if (query.channel) q = q.eq('channel', query.channel);
    if (query.status) q = q.eq('status', query.status);
    if (query.from) q = q.gte('created_at', query.from);
    if (query.to) q = q.lte('created_at', query.to);
    const { data, error, count } = await q
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) this.fail('log', error);
    const rows = (data ?? []) as unknown as { recipient: string }[];
    if (query.reveal === true) {
      await writeAudit(this.supabase, this.logger, {
        organizerId,
        eventId: query.eventId ?? null,
        actorUserId: userId,
        action: 'notification_log.reveal',
        entityType: 'notification_log',
        summary: 'Unmasked recipients viewed',
        changes: { rows: rows.length },
      });
    }
    const out = rows.map((row) =>
      query.reveal === true
        ? row
        : { ...row, recipient: maskRecipient(row.recipient) },
    );
    return this.envelope(out, count ?? 0, page, limit);
  }

  /**
   * What the platform has recorded for each person at one event, newest first. Reads notification_log (one row per
   * message per recipient). The recipient address is not returned and the body is cut to a 200-character preview.
   * Nothing is sent by this platform yet: `queued` means recorded and waiting for a provider that is not connected.
   */
  async messages(
    organizerId: string,
    eventId: string,
    query: MessagesQueryDto,
  ) {
    await this.requireEvent(organizerId, eventId);
    const page = query.page ?? 1;
    const limit = query.limit ?? 50;
    let q = this.supabase.client
      .from('notification_log')
      .select(MESSAGE_COLUMNS, { count: 'exact' })
      .eq('organizer_id', organizerId)
      .eq('event_id', eventId);
    if (query.ticketId) q = q.eq('ticket_id', query.ticketId);
    if (query.channel) q = q.eq('channel', query.channel);
    if (query.status === 'skipped_unsubscribed') {
      q = q.eq('status', 'skipped').eq('error', 'opted_out');
    } else if (query.status) {
      q = q.eq('status', query.status);
    }
    const { data, error, count } = await q
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);
    if (error) {
      if (isMissing(error)) {
        return {
          ...this.envelope([], 0, page, limit),
          setup_needed: true,
        };
      }
      this.fail('messages', error);
    }
    const rows = (data ?? []) as unknown as {
      body: string | null;
      recipient?: string;
      status: string;
      error: string | null;
      [key: string]: unknown;
    }[];
    const out = rows.map(({ body, error: reason, ...rest }) => {
      const row = { ...rest };
      delete row.recipient; // the address is personal data: the select never asks for it, and it is dropped here too
      return {
        ...row,
        template_key: row.kind,
        body_preview: (body ?? '').slice(0, 200),
        status: row.status,
        display_status:
          row.status === 'skipped' && reason === 'opted_out'
            ? 'skipped_unsubscribed'
            : row.status,
        skip_reason: row.status === 'skipped' ? reason : null,
      };
    });
    return {
      ...this.envelope(out, count ?? 0, page, limit),
      setup_needed: false,
    };
  }

  /** Counts by status and by channel, for one event or the whole organiser. Capped at the newest 10,000 rows. */
  async messagesSummary(organizerId: string, query: MessagesSummaryQueryDto) {
    if (query.eventId) await this.requireEvent(organizerId, query.eventId);
    let q = this.supabase.client
      .from('notification_log')
      .select('status, channel, error')
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    const { data, error } = await q
      .order('created_at', { ascending: false })
      .range(0, SUMMARY_ROWS - 1);
    if (error) {
      if (isMissing(error)) {
        return {
          total: 0,
          by_status: {},
          by_channel: {},
          truncated: false,
          setup_needed: true,
        };
      }
      this.fail('messages summary', error);
    }
    const rows = (data ?? []) as unknown as {
      status: string;
      channel: string;
      error: string | null;
    }[];
    const byStatus: Record<string, number> = {};
    const byChannel: Record<string, number> = {};
    for (const r of rows) {
      const key =
        r.status === 'skipped' && r.error === 'opted_out'
          ? 'skipped_unsubscribed'
          : r.status;
      byStatus[key] = (byStatus[key] ?? 0) + 1;
      byChannel[r.channel] = (byChannel[r.channel] ?? 0) + 1;
    }
    return {
      total: rows.length,
      by_status: byStatus,
      by_channel: byChannel,
      truncated: rows.length >= SUMMARY_ROWS,
      setup_needed: false,
    };
  }

  /** Read-only check for the GET of an unsubscribe link: says whether it is valid and for which channel. Changes nothing. */
  previewUnsubscribe(token: string) {
    const secret = process.env.UNSUBSCRIBE_SECRET;
    if (!secret) {
      this.logger.error('UNSUBSCRIBE_SECRET is not configured');
      throw new InternalServerErrorException('Could not complete the request');
    }
    const payload = readUnsubscribeToken(secret, token);
    if (
      !payload ||
      !(BROADCAST_CHANNELS as readonly string[]).includes(payload.c)
    ) {
      throw new NotFoundException('Link not valid');
    }
    return { valid: true, unsubscribed: false, channel: payload.c };
  }

  /** Public unsubscribe link, called by POST only. Writes one message_opt_outs row scoped to the organiser that sent the message. */
  async unsubscribe(token: string) {
    const secret = process.env.UNSUBSCRIBE_SECRET;
    if (!secret) {
      this.logger.error('UNSUBSCRIBE_SECRET is not configured');
      throw new InternalServerErrorException('Could not complete the request');
    }
    const payload = readUnsubscribeToken(secret, token);
    if (
      !payload ||
      !(BROADCAST_CHANNELS as readonly string[]).includes(payload.c)
    ) {
      throw new NotFoundException('Link not valid');
    }
    const { error } = await this.supabase.client
      .from('message_opt_outs')
      .insert({
        organizer_id: payload.o,
        channel: payload.c,
        recipient_norm: payload.r,
        reason: 'unsubscribe_link',
      });
    // Already opted out is a success for the person clicking.
    if (error && error.code !== '23505') {
      if (error.code === '23503' || error.code === '23514') {
        throw new NotFoundException('Link not valid');
      }
      this.fail('unsubscribe', error);
    }
    return { unsubscribed: true, channel: payload.c };
  }

  /** For the future delivery worker: the link to put at the foot of a message. */
  unsubscribeToken(organizerId: string, channel: string, recipient: string) {
    const secret = process.env.UNSUBSCRIBE_SECRET;
    if (!secret) throw new Error('UNSUBSCRIBE_SECRET is not configured');
    return createUnsubscribeToken(secret, {
      o: organizerId,
      c: channel,
      r: normaliseRecipient(channel, recipient),
    });
  }

  private async resolve(
    organizerId: string,
    eventId: string,
    dto: BroadcastDto,
  ): Promise<Audience> {
    const segment = dto.segment ?? {};
    if (
      dto.audience === 'checked_in' &&
      segment.status &&
      segment.status !== 'checked_in'
    ) {
      throw new BadRequestException(
        'The status filter conflicts with the checked-in audience',
      );
    }
    const statuses =
      dto.audience === 'checked_in'
        ? ['checked_in']
        : segment.status
          ? [segment.status]
          : ['confirmed', 'checked_in'];
    let q = this.supabase.client
      .from('tickets')
      .select(
        'id, participant_id, attendee_name, attendee_email, attendee_phone, participants(full_name, email, phone, user_id)',
      )
      .eq('event_id', eventId)
      .in('status', statuses);
    if (segment.ticketCategoryId) {
      q = q.eq('category_id', segment.ticketCategoryId);
    }
    if (segment.divisionId) q = q.eq('division_id', segment.divisionId);
    const { data, error } = await q.range(0, MAX_AUDIENCE - 1);
    if (error) this.fail('audience', error);
    const tickets = (data ?? []) as unknown as TicketRow[];

    const optOuts = await this.optOuts(organizerId, dto.channel);
    const seen = new Set<string>();
    const result: Audience = { deliverable: [], skipped: [] };
    for (const ticket of tickets) {
      const name = ticket.participants?.full_name ?? ticket.attendee_name ?? '';
      const address = this.addressFor(ticket, dto.channel);
      if (!address) {
        result.skipped.push({ ticket, address: 'n/a', reason: 'no_address' });
        continue;
      }
      const norm = normaliseRecipient(dto.channel, address);
      if (optOuts.has(norm)) {
        result.skipped.push({ ticket, address, reason: 'opted_out' });
        continue;
      }
      if (seen.has(norm)) continue; // one message per address, even for a family booking
      seen.add(norm);
      result.deliverable.push({ ticket, address, norm, name });
    }
    return result;
  }

  private addressFor(ticket: TicketRow, channel: string): string | null {
    const p = ticket.participants;
    if (channel === 'email') return (p?.email ?? ticket.attendee_email) || null;
    if (channel === 'in_app') return p?.user_id ?? null;
    const phone = (p?.phone ?? ticket.attendee_phone) || null;
    return phone && normaliseRecipient(channel, phone).length >= 5
      ? phone
      : null;
  }

  /** This organiser's opt-outs plus platform-wide ones (organizer_id null) for the channel. */
  private async optOuts(organizerId: string, channel: string) {
    const { data, error } = await this.supabase.client
      .from('message_opt_outs')
      .select('recipient_norm')
      .eq('channel', channel)
      .or(`organizer_id.is.null,organizer_id.eq.${organizerId}`)
      .range(0, 49999);
    if (error) this.fail('opt-outs', error);
    return new Set(
      ((data ?? []) as unknown as { recipient_norm: string }[]).map(
        (r) => r.recipient_norm,
      ),
    );
  }

  /** event_settings notify flags; a missing row means the defaults (email on, SMS and WhatsApp off). */
  private async assertChannelOn(eventId: string, channel: string) {
    if (channel === 'in_app') return;
    const { data, error } = await this.supabase.client
      .from('event_settings')
      .select('notify_email, notify_sms, notify_whatsapp')
      .eq('event_id', eventId)
      .maybeSingle();
    if (error) this.fail('settings', error);
    const s = (data ?? {
      notify_email: true,
      notify_sms: false,
      notify_whatsapp: false,
    }) as unknown as Record<string, boolean>;
    const on =
      channel === 'email'
        ? s.notify_email
        : channel === 'sms'
          ? s.notify_sms
          : s.notify_whatsapp;
    if (!on) {
      throw new BadRequestException(
        `The ${channel} channel is switched off in this event's settings`,
      );
    }
  }

  private scheduleFor(value?: string): string {
    const now = Date.now();
    if (!value) return new Date(now).toISOString();
    const at = Date.parse(value);
    if (Number.isNaN(at) || at < now - CLOCK_SKEW_MS) {
      throw new BadRequestException('scheduledAt must be in the future');
    }
    if (at > now + MAX_SCHEDULE_AHEAD_MS) {
      throw new BadRequestException('scheduledAt is too far ahead');
    }
    return new Date(at).toISOString();
  }

  private segmentJson(dto: BroadcastDto) {
    const s = dto.segment ?? {};
    return {
      ...(s.ticketCategoryId ? { ticket_category_id: s.ticketCategoryId } : {}),
      ...(s.divisionId ? { division_id: s.divisionId } : {}),
      ...(s.status ? { status: s.status } : {}),
    };
  }

  private async requireEvent(organizerId: string, eventId: string) {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id, event_name')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('event', error);
    if (!data) throw new NotFoundException('Event not found');
    return cast<{ id: string; event_name: string }>(data);
  }

  private envelope(
    data: unknown[],
    total: number,
    page: number,
    limit: number,
  ) {
    return {
      data,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  private fail(action: string, error: DbError): never {
    if (error.code && ['23514', '22P02', '23502'].includes(error.code)) {
      throw new BadRequestException('The message details are not valid');
    }
    this.logger.error(`${action} -> ${error.code ?? ''}: ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}
