import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { MailService } from '../../common/mail/mail.service';
import { siteUrl } from '../../common/mail/templates';
import { SupabaseService } from '../../supabase.service';
import {
  createUnsubscribeToken,
  normaliseRecipient,
} from './unsubscribe-token';

const BATCH = 200;
const EVERY_MS = 60_000;
/** A send that has not moved for this long is taken up again (the server restarted mid-way). */
const STUCK_MS = 30 * 60_000;

interface Broadcast {
  id: string;
  organizer_id: string;
}

interface QueuedRow {
  id: string;
  recipient: string;
  subject: string | null;
  body: string;
}

/**
 * Sends the email broadcasts that are due. With no SMTP settings or no UNSUBSCRIBE_SECRET nothing is sent and the
 * rows stay queued: every broadcast must carry a working unsubscribe link.
 */
@Injectable()
export class BroadcastDelivery implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(BroadcastDelivery.name);
  private timer: NodeJS.Timeout | undefined;
  private running = false;

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  onModuleInit() {
    if (!this.ready()) {
      this.logger.log('broadcast email not switched on');
      return;
    }
    this.timer = setInterval(() => void this.deliverDue(), EVERY_MS);
    this.timer.unref();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  ready(): boolean {
    return this.mail.configured() && Boolean(process.env.UNSUBSCRIBE_SECRET);
  }

  async deliverDue(): Promise<number> {
    if (this.running || !this.ready()) return 0;
    this.running = true;
    let sent = 0;
    try {
      const due = await this.supabase.client
        .from('organizer_broadcasts')
        .select('id')
        .eq('channel', 'email')
        .eq('status', 'scheduled')
        .lte('scheduled_at', new Date().toISOString())
        .limit(20);
      const stuck = await this.supabase.client
        .from('organizer_broadcasts')
        .select('id')
        .eq('channel', 'email')
        .eq('status', 'sending')
        .lt('updated_at', new Date(Date.now() - STUCK_MS).toISOString())
        .limit(5);
      for (const [list, from] of [
        [due, 'scheduled'],
        [stuck, 'sending'],
      ] as const) {
        if (list.error) throw new Error(list.error.message);
        for (const b of (list.data ?? []) as { id: string }[])
          sent += await this.deliver(b.id, from);
      }
    } catch (err) {
      this.logger.error(`broadcast delivery: ${String(err)}`);
    } finally {
      this.running = false;
    }
    return sent;
  }

  /** Claims one broadcast (so two processes cannot send it) and sends its queued rows. Never throws. */
  async deliver(id: string, from: 'scheduled' | 'sending' = 'scheduled') {
    if (!this.ready()) return 0;
    let sent = 0;
    try {
      let claim = this.supabase.client
        .from('organizer_broadcasts')
        .update({ status: 'sending', updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('channel', 'email')
        .eq('status', from);
      if (from === 'sending')
        claim = claim.lt(
          'updated_at',
          new Date(Date.now() - STUCK_MS).toISOString(),
        );
      const claimed = await claim.select('id, organizer_id');
      if (claimed.error) throw new Error(claimed.error.message);
      const broadcast = (claimed.data ?? [])[0] as Broadcast | undefined;
      if (!broadcast) return 0;
      for (;;) {
        const page = await this.supabase.client
          .from('notification_log')
          .select('id, recipient, subject, body')
          .eq('broadcast_id', id)
          .eq('status', 'queued')
          .limit(BATCH);
        if (page.error) throw new Error(page.error.message);
        const rows = (page.data ?? []) as QueuedRow[];
        if (rows.length === 0) break;
        const out = await this.optedOut(broadcast.organizer_id, rows);
        for (const row of rows) {
          const skip = out.has(normaliseRecipient('email', row.recipient));
          const result = skip
            ? ({ status: 'skipped', error: 'opted_out' } as const)
            : await this.send(broadcast.organizer_id, row);
          if (result.status === 'sent') sent += 1;
          const saved = await this.supabase.client
            .from('notification_log')
            .update({
              status: result.status,
              error: result.error ?? null,
              provider: result.status === 'sent' ? 'smtp' : null,
              attempts: skip ? 0 : 1,
              sent_at:
                result.status === 'sent' ? new Date().toISOString() : null,
            })
            .eq('id', row.id);
          // A row that cannot be marked would be sent again and again: stop here.
          if (saved.error) throw new Error(saved.error.message);
        }
        await this.supabase.client
          .from('organizer_broadcasts')
          .update({ updated_at: new Date().toISOString() })
          .eq('id', id);
      }
      await this.supabase.client
        .from('organizer_broadcasts')
        .update({ status: 'sent', sent_at: new Date().toISOString() })
        .eq('id', id);
    } catch (err) {
      this.logger.error(`broadcast ${id}: ${String(err)}`);
    }
    return sent;
  }

  private send(organizerId: string, row: QueuedRow) {
    const token = createUnsubscribeToken(
      process.env.UNSUBSCRIBE_SECRET as string,
      {
        o: organizerId,
        c: 'email',
        r: normaliseRecipient('email', row.recipient),
      },
    );
    const api = process.env.API_URL?.trim().replace(/\/+$/, '');
    return this.mail.send({
      to: row.recipient,
      subject: row.subject || 'A message from your event organiser',
      text: row.body,
      unsubscribeUrl: `${siteUrl()}/unsubscribe/${token}`,
      ...(api ? { unsubscribePostUrl: `${api}/unsubscribe/${token}` } : {}),
    });
  }

  private async optedOut(organizerId: string, rows: QueuedRow[]) {
    const { data, error } = await this.supabase.client
      .from('message_opt_outs')
      .select('recipient_norm')
      .eq('organizer_id', organizerId)
      .eq('channel', 'email')
      .in(
        'recipient_norm',
        rows.map((r) => normaliseRecipient('email', r.recipient)),
      );
    if (error) throw new Error(error.message);
    return new Set(
      ((data ?? []) as { recipient_norm: string }[]).map(
        (r) => r.recipient_norm,
      ),
    );
  }
}
