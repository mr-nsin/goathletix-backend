import { Injectable, Logger } from '@nestjs/common';
import { qrPayload } from '../../registrations/registrations.logic';
import { SupabaseService } from '../../supabase.service';
import { MailService } from './mail.service';
import {
  applicationMessage,
  bookingMessage,
  certificateMessage,
  lateRefundMessage,
  refundMessage,
  siteUrl,
  type Message,
} from './templates';

interface LogContext {
  organizerId: string | null;
  eventId: string | null;
  ticketId?: string | null;
  participantId?: string | null;
  kind: 'confirmation' | 'certificate' | 'payment' | 'system';
}

interface OrderRow {
  order_number: string;
  total_inr: number;
  buyer_name: string | null;
  buyer_email: string | null;
  event_context_id: string | null;
  events: { event_name: string; organizer_id: string | null } | null;
  tickets:
    | {
        id: string;
        ticket_number: string;
        qr_token: string;
        status: string;
        participant_id: string | null;
        participants: { full_name: string | null; email: string | null } | null;
      }[]
    | null;
}

const OPEN = ['confirmed', 'checked_in'];

/**
 * Transactional messages. Every method swallows its own errors: a message never fails the action that caused it.
 * Each attempt is recorded in notification_log ("skipped" when email is not switched on).
 */
@Injectable()
export class NotifyService {
  private readonly logger = new Logger(NotifyService.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  /** Booking confirmation: the buyer gets every ticket link; a participant with another address gets their own. */
  async bookingConfirmed(orderId: string): Promise<void> {
    await this.safely('booking', async () => {
      const order = await this.order(orderId);
      if (!order) return;
      const event = order.events?.event_name ?? 'your event';
      const open = (order.tickets ?? []).filter((t) => OPEN.includes(t.status));
      if (open.length === 0) return;
      const to = new Map<string, { name: string; tickets: typeof open }>();
      const add = (
        email: string | null | undefined,
        name: string,
        list: typeof open,
      ) => {
        const key = email?.trim().toLowerCase();
        if (key && !to.has(key)) to.set(key, { name, tickets: list });
      };
      add(order.buyer_email, order.buyer_name ?? 'there', open);
      for (const t of open)
        add(t.participants?.email, t.participants?.full_name ?? 'there', [t]);
      for (const [email, who] of to)
        await this.deliver(
          email,
          bookingMessage({
            name: who.name,
            event,
            orderNumber: order.order_number,
            totalInr: order.total_inr,
            tickets: who.tickets.map((t) => ({
              name: t.participants?.full_name ?? who.name,
              number: t.ticket_number,
              url: `${siteUrl()}/t/${t.qr_token}`,
              qr: qrPayload(t.qr_token),
            })),
          }),
          {
            organizerId: order.events?.organizer_id ?? null,
            eventId: order.event_context_id,
            ticketId: who.tickets[0].id,
            participantId: who.tickets[0].participant_id,
            kind: 'confirmation',
          },
        );
    });
  }

  /** One ticket's link again. `no_email`: neither the participant nor the buyer left an address. */
  async resendTicket(
    organizerId: string,
    ticketId: string,
  ): Promise<'sent' | 'skipped' | 'failed' | 'no_email'> {
    let outcome: 'sent' | 'skipped' | 'failed' | 'no_email' = 'failed';
    await this.safely('resend', async () => {
      const found = await this.supabase.client
        .from('tickets')
        .select('order_id')
        .eq('id', ticketId)
        .maybeSingle<{ order_id: string }>();
      if (found.error) throw new Error(found.error.message);
      const order = found.data && (await this.order(found.data.order_id));
      const t = order?.tickets?.find((x) => x.id === ticketId);
      if (!order || !t || order.events?.organizer_id !== organizerId) return;
      const to = t.participants?.email?.trim() || order.buyer_email?.trim();
      if (!to) {
        outcome = 'no_email';
        return;
      }
      const name = t.participants?.full_name ?? order.buyer_name ?? 'there';
      outcome = await this.deliver(
        to,
        bookingMessage({
          name,
          event: order.events.event_name,
          orderNumber: order.order_number,
          totalInr: order.total_inr,
          tickets: [
            {
              name,
              number: t.ticket_number,
              url: `${siteUrl()}/t/${t.qr_token}`,
              // A cancelled or unpaid entry has no pass.
              qr: OPEN.includes(t.status) ? qrPayload(t.qr_token) : undefined,
            },
          ],
        }),
        {
          organizerId,
          eventId: order.event_context_id,
          ticketId: t.id,
          participantId: t.participant_id,
          kind: 'confirmation',
        },
      );
    });
    return outcome;
  }

  async refund(
    orderId: string,
    amountInr: number,
    late = false,
  ): Promise<void> {
    await this.safely('refund', async () => {
      const order = await this.order(orderId);
      if (!order?.buyer_email) return;
      const data = {
        name: order.buyer_name ?? 'there',
        event: order.events?.event_name ?? 'your event',
        amountInr,
      };
      await this.deliver(
        order.buyer_email,
        late ? lateRefundMessage(data) : refundMessage(data),
        {
          organizerId: order.events?.organizer_id ?? null,
          eventId: order.event_context_id,
          kind: 'payment',
        },
      );
    });
  }

  async application(a: {
    organizerId: string | null;
    eventId: string;
    eventName: string;
    name: string;
    email: string;
    token: string;
    status: 'received' | 'approved' | 'rejected';
  }): Promise<void> {
    await this.safely('application', () =>
      this.deliver(
        a.email,
        applicationMessage({
          name: a.name,
          event: a.eventName,
          status: a.status,
          url: `${siteUrl()}/events/${a.eventId}/apply?k=${a.token}`,
        }),
        { organizerId: a.organizerId, eventId: a.eventId, kind: 'system' },
      ),
    );
  }

  /** `issued`: the certificates just issued for one event. */
  async certificates(
    organizerId: string,
    eventId: string,
    issued: { ticket_id: string; verification_code: string }[],
  ): Promise<void> {
    if (issued.length === 0) return;
    await this.safely('certificate', async () => {
      const codes = new Map(
        issued.map((i) => [i.ticket_id, i.verification_code]),
      );
      const ids = [...codes.keys()];
      for (let i = 0; i < ids.length; i += 200) {
        const { data, error } = await this.supabase.client
          .from('tickets')
          .select(
            'id, qr_token, participant_id, participants(full_name, email), events(event_name)',
          )
          .eq('event_id', eventId)
          .in('id', ids.slice(i, i + 200));
        if (error) throw new Error(error.message);
        for (const t of (data ?? []) as unknown as {
          id: string;
          qr_token: string;
          participant_id: string | null;
          participants: {
            full_name: string | null;
            email: string | null;
          } | null;
          events: { event_name: string } | null;
        }[]) {
          if (!t.participants?.email) continue;
          await this.deliver(
            t.participants.email,
            certificateMessage({
              name: t.participants.full_name ?? 'there',
              event: t.events?.event_name ?? 'your event',
              url: `${siteUrl()}/t/${t.qr_token}`,
              code: codes.get(t.id) ?? '',
            }),
            {
              organizerId,
              eventId,
              ticketId: t.id,
              participantId: t.participant_id,
              kind: 'certificate',
            },
          );
        }
      }
    });
  }

  private async order(orderId: string): Promise<OrderRow | null> {
    const { data, error } = await this.supabase.client
      .from('orders')
      .select(
        'order_number, total_inr, buyer_name, buyer_email, event_context_id, events(event_name, organizer_id), tickets(id, ticket_number, qr_token, status, participant_id, participants(full_name, email))',
      )
      .eq('id', orderId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as unknown as OrderRow | null;
  }

  private async deliver(to: string, message: Message, log: LogContext) {
    const result = await this.mail.send({ to, ...message });
    if (!log.organizerId) return result.status;
    const { error } = await this.supabase.client
      .from('notification_log')
      .insert({
        organizer_id: log.organizerId,
        event_id: log.eventId,
        ticket_id: log.ticketId ?? null,
        participant_id: log.participantId ?? null,
        channel: 'email',
        kind: log.kind,
        recipient: to,
        subject: message.subject.slice(0, 300),
        // The ticket and application links are private: the log keeps the wording, not the link.
        body: message.text
          .replace(/https?:\/\/\S+/g, '[private link]')
          .slice(0, 4000),
        status: result.status,
        error: result.error ?? null,
        provider: result.status === 'sent' ? 'smtp' : null,
        provider_message_id: result.messageId ?? null,
        attempts: result.status === 'skipped' ? 0 : 1,
        sent_at: result.status === 'sent' ? new Date().toISOString() : null,
      });
    if (error)
      this.logger.warn(`notification_log: ${error.code ?? error.message}`);
    return result.status;
  }

  private async safely(what: string, run: () => Promise<unknown>) {
    try {
      await run();
    } catch (err) {
      this.logger.error(`${what} message failed: ${String(err)}`);
    }
  }
}
