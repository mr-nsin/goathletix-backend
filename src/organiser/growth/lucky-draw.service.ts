import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { toCsv } from '../participants-admin/participants-admin.logic';
import { writeAudit } from '../verification/audit-log';
import type { DrawListQueryDto, RedrawDto, RunDrawDto } from './growth.dto';
import {
  ID_CHUNK,
  SETUP_MESSAGE,
  assertEvent,
  failWith,
  isMissing,
  isMissingColumn,
  pageAll,
  typed,
} from './growth.shared';
import {
  dedupeCandidates,
  drawCode,
  excludeWinners,
  pickWinners,
  type DrawCandidate,
  type PastWinner,
} from './growth.logic';

const DRAW_COLUMNS =
  'id, event_id, prize_label, requested_count, ticket_type_id, checked_in_only, pool_size, draw_code, created_at';
const WINNER_COLUMNS =
  'id, draw_id, ticket_id, participant_id, position, status, name, ticket_number, bib_number, replaces_winner_id, redraw_reason, created_at';
const ELIGIBLE = ['confirmed', 'checked_in'];
const MAX_DRAWS = 50;

export interface DrawRow {
  id: string;
  event_id: string;
  prize_label: string;
  requested_count: number;
  ticket_type_id: string | null;
  checked_in_only: boolean;
  pool_size: number;
  draw_code: string;
  created_at: string;
  /** Stored by pending migration 20261223000003; false for older draws and while the column is missing. */
  exclude_previous_winners?: boolean;
}
export interface WinnerRow {
  id: string;
  draw_id: string;
  ticket_id: string;
  participant_id: string | null;
  position: number;
  status: 'won' | 'redrawn';
  name: string;
  ticket_number: string | null;
  bib_number: string | null;
  replaces_winner_id: string | null;
  redraw_reason: string | null;
  created_at: string;
}
interface TicketRow {
  id: string;
  ticket_number: string | null;
  bib_number: string | null;
  participant_id: string | null;
  participants: { full_name: string | null; email?: string | null } | null;
}

/**
 * Lucky draw among confirmed or checked-in people of one event. The winners are picked on the server with crypto.randomInt (never
 * Math.random). Each draw and winner is stored, a redraw keeps the replaced winner on the record, and both are audited.
 */
@Injectable()
export class LuckyDrawService {
  private readonly logger = new Logger(LuckyDrawService.name);

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string, query: DrawListQueryDto) {
    if (query.eventId)
      await assertEvent(this.supabase, this.logger, organizerId, query.eventId);
    let q = this.supabase.client
      .from('organiser_draws')
      .select(DRAW_COLUMNS)
      .eq('organizer_id', organizerId);
    if (query.eventId) q = q.eq('event_id', query.eventId);
    const { data, error } = await q
      .order('created_at', { ascending: false })
      .range(0, MAX_DRAWS - 1);
    if (error) {
      if (isMissing(error))
        return { draws: [], setup_needed: true, message: SETUP_MESSAGE };
      failWith(this.logger, 'load the draws', error);
    }
    const draws = (data ?? []) as unknown as DrawRow[];
    const flags = await this.excludeFlags(
      organizerId,
      draws.map((d) => d.id),
    );
    for (const d of draws) d.exclude_previous_winners = flags.has(d.id);
    const winners = await this.winnersOf(
      organizerId,
      draws.map((d) => d.id),
    );
    return {
      draws: draws.map((d) => ({
        ...d,
        winners: winners.filter((w) => w.draw_id === d.id),
      })),
      setup_needed: false,
      message: null,
    };
  }

  async run(organizerId: string, userId: string, dto: RunDrawDto) {
    const event = await assertEvent(
      this.supabase,
      this.logger,
      organizerId,
      dto.eventId,
    );
    const filter = {
      ticketTypeId: dto.ticketTypeId ?? null,
      checkedInOnly: dto.checkedInOnly === true,
    };
    let pool = await this.pool(dto.eventId, filter);
    const excluding = dto.excludePreviousWinners === true;
    if (excluding)
      pool = excludeWinners(
        pool,
        await this.previousWinners(organizerId, dto.eventId),
      );
    if (pool.length === 0)
      throw new UnprocessableEntityException(
        excluding
          ? 'Everyone eligible has already won an earlier draw for this event.'
          : filter.checkedInOnly
            ? 'Nobody has been checked in yet, so there is no one to draw.'
            : 'There are no confirmed participants to draw from.',
      );
    if (dto.count > pool.length)
      throw new UnprocessableEntityException(
        `You asked for ${dto.count} winners but only ${pool.length} ${pool.length === 1 ? 'person is' : 'people are'} eligible.`,
      );

    const picked = pickWinners(pool, dto.count);
    const drawRow = {
      organizer_id: organizerId,
      event_id: dto.eventId,
      prize_label: dto.prizeLabel?.trim() || 'Lucky draw',
      requested_count: dto.count,
      ticket_type_id: filter.ticketTypeId,
      checked_in_only: filter.checkedInOnly,
      pool_size: pool.length,
      draw_code: drawCode(),
      created_by: userId,
    };
    const insertDraw = (row: Record<string, unknown>) =>
      this.supabase.client
        .from('organiser_draws')
        .insert(row)
        .select(DRAW_COLUMNS)
        .single();
    let { data, error } = await insertDraw({
      ...drawRow,
      exclude_previous_winners: excluding,
    });
    // The column arrives with pending migration 20261223000003; until then the draw is saved without it.
    if (isMissingColumn(error)) ({ data, error } = await insertDraw(drawRow));
    if (error) failWith(this.logger, 'save the draw', error);
    const draw = typed<DrawRow>(data);
    draw.exclude_previous_winners = excluding;

    const { data: won, error: winError } = await this.supabase.client
      .from('organiser_draw_winners')
      .insert(
        picked.map((c, i) => ({
          draw_id: draw.id,
          organizer_id: organizerId,
          event_id: dto.eventId,
          ticket_id: c.ticket_id,
          participant_id: c.participant_id,
          position: i + 1,
          status: 'won',
          name: c.name,
          ticket_number: c.ticket_number,
          bib_number: c.bib_number,
        })),
      )
      .select(WINNER_COLUMNS);
    if (winError) {
      // Do not leave a draw with no winners on the record.
      await this.supabase.client
        .from('organiser_draws')
        .delete()
        .eq('id', draw.id)
        .eq('organizer_id', organizerId);
      failWith(this.logger, 'save the winners', winError);
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId: dto.eventId,
      actorUserId: userId,
      action: 'draw.run',
      entityType: 'draw',
      entityId: draw.id,
      summary: `Lucky draw "${draw.prize_label}" for ${event.event_name ?? 'an event'}: ${picked.length} of ${pool.length}`,
      changes: {
        winners: picked.length,
        pool: pool.length,
        checked_in_only: filter.checkedInOnly,
        exclude_previous_winners: excluding,
        draw_code: draw.draw_code,
      },
    });
    return {
      ...draw,
      winners: ((won ?? []) as unknown as WinnerRow[]).sort(
        (a, b) => a.position - b.position,
      ),
    };
  }

  /** Replaces one winner with a new random pick. The replaced winner stays on the record as "redrawn". */
  async redraw(
    organizerId: string,
    userId: string,
    drawId: string,
    winnerId: string,
    dto: RedrawDto,
  ) {
    const draw = await this.getDraw(organizerId, drawId);
    const { data: winner, error } = await this.supabase.client
      .from('organiser_draw_winners')
      .select(WINNER_COLUMNS)
      .eq('id', winnerId)
      .eq('draw_id', drawId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'look up the winner', error);
    if (!winner) throw new NotFoundException('Winner not found');
    const old = typed<WinnerRow>(winner);
    if (old.status !== 'won')
      throw new ConflictException('That winner was already redrawn.');

    const taken = new Set(
      (await this.winnersOf(organizerId, [drawId])).map(
        (w) => w.participant_id ?? w.ticket_id,
      ),
    );
    let pool = (
      await this.pool(draw.event_id, {
        ticketTypeId: draw.ticket_type_id,
        checkedInOnly: draw.checked_in_only,
      })
    ).filter((c) => !taken.has(c.participant_id ?? c.ticket_id));
    // The draw remembers whether it skipped earlier winners, and a redraw keeps that promise.
    const excluding = (await this.excludeFlags(organizerId, [drawId])).has(
      drawId,
    );
    if (excluding)
      pool = excludeWinners(
        pool,
        await this.previousWinners(organizerId, draw.event_id),
      );
    if (pool.length === 0)
      throw new UnprocessableEntityException(
        'There is nobody left to draw from. Everyone eligible has already won or been redrawn.',
      );

    // Claim the old winner first so two quick clicks cannot replace the same person twice.
    const { data: claimed, error: claimError } = await this.supabase.client
      .from('organiser_draw_winners')
      .update({
        status: 'redrawn',
        redraw_reason: dto.reason?.trim() || null,
        redrawn_by: userId,
        redrawn_at: new Date().toISOString(),
      })
      .eq('id', winnerId)
      .eq('organizer_id', organizerId)
      .eq('status', 'won')
      .select('id');
    if (claimError) failWith(this.logger, 'redraw the winner', claimError);
    if (!claimed || claimed.length === 0)
      throw new ConflictException('That winner was already redrawn.');

    const [pick] = pickWinners(pool, 1);
    const { data: created, error: insertError } = await this.supabase.client
      .from('organiser_draw_winners')
      .insert({
        draw_id: drawId,
        organizer_id: organizerId,
        event_id: draw.event_id,
        ticket_id: pick.ticket_id,
        participant_id: pick.participant_id,
        position: old.position,
        status: 'won',
        name: pick.name,
        ticket_number: pick.ticket_number,
        bib_number: pick.bib_number,
        replaces_winner_id: old.id,
      })
      .select(WINNER_COLUMNS)
      .single();
    if (insertError) {
      await this.supabase.client
        .from('organiser_draw_winners')
        .update({ status: 'won', redraw_reason: null })
        .eq('id', winnerId)
        .eq('organizer_id', organizerId);
      failWith(this.logger, 'redraw the winner', insertError);
    }
    await writeAudit(this.supabase, {
      organizerId,
      eventId: draw.event_id,
      actorUserId: userId,
      action: 'draw.redraw',
      entityType: 'draw',
      entityId: drawId,
      summary: `Redrew winner ${old.position} of "${draw.prize_label}"`,
      changes: {
        position: old.position,
        reason: dto.reason?.trim() || null,
        exclude_previous_winners: excluding,
        draw_code: draw.draw_code,
      },
    });
    return typed<WinnerRow>(created);
  }

  /** Winners of one draw with the contact details the organiser already holds. The replaced winners are included and marked. */
  async winnersCsv(
    organizerId: string,
    userId: string,
    drawId: string,
  ): Promise<string> {
    const draw = await this.getDraw(organizerId, drawId);
    const winners = await this.winnersOf(organizerId, [drawId]);
    const contacts = new Map<string, { email: string; phone: string }>();
    const ids = [
      ...new Set(winners.map((w) => w.participant_id).filter(Boolean)),
    ] as string[];
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const { data, error } = await this.supabase.client
        .from('participants')
        .select('id, email, phone')
        .eq('event_id', draw.event_id)
        .in('id', ids.slice(i, i + ID_CHUNK));
      if (error) failWith(this.logger, 'load winner contacts', error);
      for (const p of (data ?? []) as unknown as Array<{
        id: string;
        email: string | null;
        phone: string | null;
      }>)
        contacts.set(p.id, { email: p.email ?? '', phone: p.phone ?? '' });
    }
    const csv = toCsv(
      [
        'Prize',
        'Position',
        'Status',
        'Name',
        'Ticket number',
        'Bib',
        'Email',
        'Phone',
        'Reason for redraw',
        'Draw code',
        'Drawn at',
      ],
      winners.map((w) => {
        const c = w.participant_id ? contacts.get(w.participant_id) : undefined;
        return [
          draw.prize_label,
          w.position,
          w.status === 'won' ? 'Winner' : 'Redrawn (replaced)',
          w.name,
          w.ticket_number,
          w.bib_number,
          c?.email ?? '',
          c?.phone ?? '',
          w.redraw_reason ?? '',
          draw.draw_code,
          w.created_at,
        ];
      }),
    );
    await writeAudit(this.supabase, {
      organizerId,
      eventId: draw.event_id,
      actorUserId: userId,
      action: 'draw.export',
      entityType: 'draw',
      entityId: drawId,
      summary: `Exported winners of "${draw.prize_label}"`,
      changes: { rows: winners.length },
    });
    return csv;
  }

  private async getDraw(organizerId: string, drawId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_draws')
      .select(DRAW_COLUMNS)
      .eq('id', drawId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) failWith(this.logger, 'look up the draw', error);
    if (!data) throw new NotFoundException('Draw not found');
    return typed<DrawRow>(data);
  }

  /** Ids of the draws that skipped earlier winners. Empty while the column is not yet migrated. */
  private async excludeFlags(
    organizerId: string,
    drawIds: string[],
  ): Promise<Set<string>> {
    const out = new Set<string>();
    for (let i = 0; i < drawIds.length; i += ID_CHUNK) {
      const { data, error } = await this.supabase.client
        .from('organiser_draws')
        .select('id, exclude_previous_winners')
        .eq('organizer_id', organizerId)
        .in('id', drawIds.slice(i, i + ID_CHUNK));
      if (error) {
        if (isMissingColumn(error)) return out;
        failWith(this.logger, 'load the draw settings', error);
      }
      for (const r of (data ?? []) as unknown as Array<{
        id: string;
        exclude_previous_winners: boolean | null;
      }>)
        if (r.exclude_previous_winners) out.add(r.id);
    }
    return out;
  }

  private async winnersOf(organizerId: string, drawIds: string[]) {
    const out: WinnerRow[] = [];
    for (let i = 0; i < drawIds.length; i += ID_CHUNK) {
      const { rows } = await pageAll<WinnerRow>(
        this.logger,
        'load the winners',
        (from, to) =>
          this.supabase.client
            .from('organiser_draw_winners')
            .select(WINNER_COLUMNS)
            .eq('organizer_id', organizerId)
            .in('draw_id', drawIds.slice(i, i + ID_CHUNK))
            .order('position', { ascending: true })
            .order('created_at', { ascending: true })
            .range(from, to),
      );
      out.push(...rows);
    }
    return out;
  }

  /** People who won, and were not redrawn, in any draw for this event. Their emails come from the participants the organiser already holds. */
  private async previousWinners(
    organizerId: string,
    eventId: string,
  ): Promise<PastWinner[]> {
    const { rows } = await pageAll<WinnerRow>(
      this.logger,
      'load earlier winners',
      (from, to) =>
        this.supabase.client
          .from('organiser_draw_winners')
          .select(WINNER_COLUMNS)
          .eq('organizer_id', organizerId)
          .eq('event_id', eventId)
          .eq('status', 'won')
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to),
    );
    const ids = [
      ...new Set(rows.map((w) => w.participant_id).filter(Boolean)),
    ] as string[];
    const emails = new Map<string, string | null>();
    for (let i = 0; i < ids.length; i += ID_CHUNK) {
      const { data, error } = await this.supabase.client
        .from('participants')
        .select('id, email')
        .eq('event_id', eventId)
        .in('id', ids.slice(i, i + ID_CHUNK));
      if (error) failWith(this.logger, 'load earlier winners', error);
      for (const p of (data ?? []) as unknown as Array<{
        id: string;
        email: string | null;
      }>)
        emails.set(p.id, p.email);
    }
    return rows.map((w) => ({
      ticket_id: w.ticket_id,
      participant_id: w.participant_id,
      email: w.participant_id ? (emails.get(w.participant_id) ?? null) : null,
    }));
  }

  /** Everyone who can win: confirmed or checked-in, one entry per person. */
  private async pool(
    eventId: string,
    filter: { ticketTypeId: string | null; checkedInOnly: boolean },
  ): Promise<DrawCandidate[]> {
    const { rows, truncated } = await pageAll<TicketRow>(
      this.logger,
      'load the participants',
      (from, to) => {
        let q = this.supabase.client
          .from('tickets')
          .select(
            'id, ticket_number, bib_number, participant_id, participants(full_name, email)',
          )
          .eq('event_id', eventId)
          .in('status', filter.checkedInOnly ? ['checked_in'] : ELIGIBLE);
        if (filter.ticketTypeId) q = q.eq('category_id', filter.ticketTypeId);
        return q
          .order('created_at', { ascending: true })
          .order('id', { ascending: true })
          .range(from, to);
      },
    );
    if (truncated)
      throw new UnprocessableEntityException(
        'This event has too many people to draw from in one go. Filter by ticket type.',
      );
    return dedupeCandidates(
      rows.map((t) => ({
        ticket_id: t.id,
        participant_id: t.participant_id,
        name: t.participants?.full_name?.trim() || 'Participant',
        ticket_number: t.ticket_number,
        bib_number: t.bib_number,
        email: t.participants?.email ?? null,
      })),
    );
  }
}
