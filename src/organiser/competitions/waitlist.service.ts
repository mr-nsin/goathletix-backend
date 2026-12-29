import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { assertEvent, failWith, isMissing } from '../growth/growth.shared';
import { writeAudit } from '../verification/audit-log';
import { JoinWaitlistDto, ListWaitlistQueryDto } from './competitions.dto';
import { inviteExpiry, newInviteToken } from './competitions.logic';

const WAITLIST_COLUMNS =
  'id, event_id, attendee_name, email, phone, ticket_type_id, requested_at, status, promoted_at';

interface WaitlistRow {
  id: string;
  event_id: string;
  attendee_name: string;
  email: string;
  phone: string | null;
  ticket_type_id: string;
  requested_at: string;
  status: 'waiting' | 'promoted' | 'cancelled' | 'expired';
  promoted_at: string | null;
}

/**
 * Waitlist seats per event. Participants join from the public event page; organisers list, promote
 * and cancel entries. When a confirmed ticket is cancelled the service tries to auto-promote the
 * oldest waiting entry for the same ticket type (best-effort; failures are logged, never thrown).
 */
@Injectable()
export class WaitlistService {
  private readonly logger = new Logger(WaitlistService.name);

  constructor(private readonly supabase: SupabaseService) {}

  // --- Public (participant) side ---------------------------------------

  async join(eventId: string, dto: JoinWaitlistDto) {
    const category = await this.ticketCategory(dto.ticketTypeId);
    if (!category || category.event_id !== eventId)
      throw new NotFoundException('Ticket type not found');
    const event = await this.supabase.client
      .from('events')
      .select('waitlist_enabled')
      .eq('id', eventId)
      .maybeSingle<{ waitlist_enabled: boolean | null }>();
    if (event.error && !isMissing(event.error))
      failWith(this.logger, 'check the waitlist', event.error);
    if (event.data?.waitlist_enabled === false)
      throw new BadRequestException('This event has no waitlist');
    const email = dto.email.trim().toLowerCase();
    const existing = await this.supabase.client
      .from('events_waitlist')
      .select('id, status')
      .eq('event_id', eventId)
      .eq('ticket_type_id', dto.ticketTypeId)
      .ilike('email', email)
      .limit(1);
    if (existing.error) {
      if (isMissing(existing.error))
        throw new BadRequestException('Waitlist is not set up yet');
      failWith(this.logger, 'check the waitlist', existing.error);
    }
    const already = (
      (existing.data ?? []) as Array<{
        id: string;
        status: string;
      }>
    ).find((r) => r.status === 'waiting');
    if (already) return { id: already.id, status: 'waiting', existing: true };
    const { data, error } = await this.supabase.client
      .from('events_waitlist')
      .insert({
        event_id: eventId,
        attendee_name: dto.name.trim(),
        email,
        phone: dto.phone ?? null,
        ticket_type_id: dto.ticketTypeId,
      })
      .select('id, status')
      .single();
    if (error) failWith(this.logger, 'add to the waitlist', error);
    return { ...data, existing: false };
  }

  // --- Organiser side --------------------------------------------------

  async list(
    organizerId: string,
    eventId: string,
    query: ListWaitlistQueryDto,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    let q = this.supabase.client
      .from('events_waitlist')
      .select(WAITLIST_COLUMNS)
      .eq('event_id', eventId);
    if (query.status) q = q.eq('status', query.status);
    if (query.ticketTypeId) q = q.eq('ticket_type_id', query.ticketTypeId);
    const { data, error } = await q
      .order('requested_at', { ascending: true })
      .limit(1000);
    if (error) {
      if (isMissing(error)) return { data: [], setup_needed: true };
      failWith(this.logger, 'load the waitlist', error);
    }
    return { data: data ?? [], setup_needed: false };
  }

  async promote(
    organizerId: string,
    userId: string,
    eventId: string,
    entryId: string,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const row = await this.getWaiting(eventId, entryId);
    const token = newInviteToken();
    const expiresAt = inviteExpiry();
    const invite = await this.supabase.client
      .from('events_waitlist_invites')
      .insert({
        waitlist_id: entryId,
        event_id: eventId,
        token,
        expires_at: expiresAt,
      })
      .select('token, expires_at')
      .single();
    if (invite.error) failWith(this.logger, 'issue the invite', invite.error);
    const { error: updateError } = await this.supabase.client
      .from('events_waitlist')
      .update({
        status: 'promoted',
        promoted_at: new Date().toISOString(),
      })
      .eq('id', entryId)
      .eq('event_id', eventId);
    if (updateError) failWith(this.logger, 'promote the entry', updateError);
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'waitlist.promote',
      entityType: 'waitlist',
      entityId: entryId,
      summary: `Invited ${row.attendee_name}`,
    });
    return {
      id: entryId,
      status: 'promoted',
      token,
      expires_at: expiresAt,
      invite_path: `/events/${eventId}/waitlist/accept?token=${token}`,
    };
  }

  async cancel(
    organizerId: string,
    userId: string,
    eventId: string,
    entryId: string,
  ) {
    await assertEvent(this.supabase, this.logger, organizerId, eventId);
    const { data, error } = await this.supabase.client
      .from('events_waitlist')
      .update({ status: 'cancelled' })
      .eq('id', entryId)
      .eq('event_id', eventId)
      .select('id');
    if (error) failWith(this.logger, 'cancel the entry', error);
    if (((data ?? []) as unknown[]).length === 0)
      throw new NotFoundException('Waitlist entry not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId,
      actorUserId: userId,
      action: 'waitlist.cancel',
      entityType: 'waitlist',
      entityId: entryId,
    });
    return { id: entryId, status: 'cancelled' };
  }

  /**
   * Called after a confirmed ticket is cancelled. Picks the oldest waiting entry for the same ticket
   * type and promotes it. Best-effort: any failure here is logged, never thrown. Audits 'waitlist.auto_promote'.
   */
  async autoPromoteAfterCancel(
    organizerId: string | null,
    eventId: string,
    ticketTypeId: string,
  ): Promise<void> {
    try {
      const { data, error } = await this.supabase.client
        .from('events_waitlist')
        .select('id, attendee_name')
        .eq('event_id', eventId)
        .eq('ticket_type_id', ticketTypeId)
        .eq('status', 'waiting')
        .order('requested_at', { ascending: true })
        .limit(1)
        .returns<Array<{ id: string; attendee_name: string }>>();
      if (error || !data || data.length === 0) return;
      const entry = data[0];
      const token = newInviteToken();
      await this.supabase.client.from('events_waitlist_invites').insert({
        waitlist_id: entry.id,
        event_id: eventId,
        token,
        expires_at: inviteExpiry(),
      });
      await this.supabase.client
        .from('events_waitlist')
        .update({
          status: 'promoted',
          promoted_at: new Date().toISOString(),
        })
        .eq('id', entry.id);
      if (organizerId) {
        await writeAudit(this.supabase, {
          organizerId,
          eventId,
          actorUserId: 'system',
          action: 'waitlist.auto_promote',
          entityType: 'waitlist',
          entityId: entry.id,
          summary: `Auto-promoted ${entry.attendee_name}`,
        });
      }
    } catch (err) {
      this.logger.warn(
        `waitlist auto-promote failed for event=${eventId}: ${String(err)}`,
      );
    }
  }

  private async ticketCategory(id: string) {
    const { data, error } = await this.supabase.client
      .from('event_categories')
      .select('id, event_id')
      .eq('id', id)
      .maybeSingle<{ id: string; event_id: string }>();
    if (error) {
      if (isMissing(error)) return null;
      failWith(this.logger, 'look up the ticket type', error);
    }
    return data;
  }

  private async getWaiting(
    eventId: string,
    entryId: string,
  ): Promise<WaitlistRow> {
    const { data, error } = await this.supabase.client
      .from('events_waitlist')
      .select(WAITLIST_COLUMNS)
      .eq('id', entryId)
      .eq('event_id', eventId)
      .maybeSingle<WaitlistRow>();
    if (error) failWith(this.logger, 'load the entry', error);
    if (!data) throw new NotFoundException('Waitlist entry not found');
    if (data.status !== 'waiting')
      throw new ConflictException('Entry is no longer waiting');
    return data;
  }
}
