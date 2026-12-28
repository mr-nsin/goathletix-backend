import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { randomBytes, randomUUID } from 'crypto';
import { SlidingWindowLimiter } from '../../common/throttle/sliding-window';
import { SupabaseService } from '../../supabase.service';
import { failWith, isMissing, typed } from '../growth/growth.shared';
import { checkTarget, UnsafeAddress } from './address-guard';
import { canSealSecrets, openSecret, sealSecret } from './secret-box';
import { sendWebhook, type SendResult } from './send';
import type { CreateWebhookDto, UpdateWebhookDto } from './webhooks.dto';

export const MAX_WEBHOOKS = 5;
export const MAX_ATTEMPTS = 3;
const RETRY_MS = [60_000, 10 * 60_000];
const STUCK_MS = 5 * 60_000;
const BATCH = 20;

const COLUMNS = 'id, url, events, is_active, created_at';

interface DueRow {
  id: string;
  webhook_id: string;
  organizer_id: string;
  event_type: string;
  payload: Record<string, unknown>;
  attempts: number;
  created_at: string;
}

/** Organiser webhooks. The signing secret leaves the server once, in the answer to create. */
@Injectable()
export class WebhooksService {
  private readonly logger = new Logger(WebhooksService.name);
  private readonly tests = new SlidingWindowLimiter(5, 60_000);
  /** Replaced in specs: no test touches the network. */
  send: typeof sendWebhook = sendWebhook;
  check: typeof checkTarget = checkTarget;

  constructor(private readonly supabase: SupabaseService) {}

  async list(organizerId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_webhooks')
      .select(COLUMNS)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: true });
    if (error) {
      if (isMissing(error)) return { webhooks: [], setup_needed: true };
      failWith(this.logger, 'load the webhooks', error);
    }
    return { webhooks: data ?? [], setup_needed: false };
  }

  private async assertSafe(url: string) {
    try {
      await this.check(url);
    } catch (e) {
      if (e instanceof UnsafeAddress) throw new BadRequestException(e.message);
      throw e;
    }
  }

  private signingSecret(stored: string): string | null {
    try {
      return openSecret(stored);
    } catch {
      this.logger.error(
        'A webhook secret cannot be read: check WEBHOOK_SECRET_KEY',
      );
      return null;
    }
  }

  async create(organizerId: string, dto: CreateWebhookDto) {
    // Never store a signing secret in the clear.
    if (!canSealSecrets())
      throw new ServiceUnavailableException(
        'Webhooks are not set up on this server yet. Ask the GoAthletix team to set WEBHOOK_SECRET_KEY',
      );
    await this.assertSafe(dto.url);
    const have = await this.list(organizerId);
    if (have.webhooks.length >= MAX_WEBHOOKS)
      throw new BadRequestException(
        `You can have up to ${MAX_WEBHOOKS} webhooks`,
      );
    const secret = `whsec_${randomBytes(32).toString('hex')}`;
    const { data, error } = await this.supabase.client
      .from('organiser_webhooks')
      .insert({
        organizer_id: organizerId,
        url: dto.url,
        events: dto.events,
        secret: sealSecret(secret),
      })
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'save the webhook', error);
    return { webhook: data as unknown, secret };
  }

  private async own(organizerId: string, webhookId: string) {
    const { data, error } = await this.supabase.client
      .from('organiser_webhooks')
      .select('id, url, secret, is_active')
      .eq('id', webhookId)
      .eq('organizer_id', organizerId)
      .maybeSingle<{
        id: string;
        url: string;
        secret: string;
        is_active: boolean;
      }>();
    if (error) failWith(this.logger, 'look up the webhook', error);
    if (!data) throw new NotFoundException('Webhook not found');
    return data;
  }

  async update(organizerId: string, webhookId: string, dto: UpdateWebhookDto) {
    await this.own(organizerId, webhookId);
    if (dto.url !== undefined) await this.assertSafe(dto.url);
    const change: Record<string, unknown> = {};
    if (dto.url !== undefined) change.url = dto.url;
    if (dto.events !== undefined) change.events = dto.events;
    if (dto.is_active !== undefined) change.is_active = dto.is_active;
    if (Object.keys(change).length === 0)
      throw new BadRequestException('Nothing to change');
    const { data, error } = await this.supabase.client
      .from('organiser_webhooks')
      .update(change)
      .eq('id', webhookId)
      .eq('organizer_id', organizerId)
      .select(COLUMNS)
      .single();
    if (error) failWith(this.logger, 'save the webhook', error);
    return data as unknown;
  }

  async remove(organizerId: string, webhookId: string) {
    await this.own(organizerId, webhookId);
    const { error } = await this.supabase.client
      .from('organiser_webhooks')
      .delete()
      .eq('id', webhookId)
      .eq('organizer_id', organizerId);
    if (error) failWith(this.logger, 'remove the webhook', error);
    return { id: webhookId };
  }

  async deliveries(organizerId: string, webhookId: string) {
    await this.own(organizerId, webhookId);
    const { data, error } = await this.supabase.client
      .from('organiser_webhook_deliveries')
      .select(
        'id, event_type, status, attempts, response_status, error, created_at, delivered_at',
      )
      .eq('webhook_id', webhookId)
      .eq('organizer_id', organizerId)
      .order('created_at', { ascending: false })
      .range(0, 49);
    if (error) failWith(this.logger, 'load the deliveries', error);
    return { deliveries: data ?? [] };
  }

  /** Sends a `ping` now and records it in the log. */
  async test(organizerId: string, webhookId: string): Promise<SendResult> {
    const hook = await this.own(organizerId, webhookId);
    if (!this.tests.hit(organizerId).allowed)
      throw new HttpException(
        'Too many test sends. Wait a minute',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    const id = randomUUID();
    const createdAt = new Date().toISOString();
    const payload = { message: 'Test from GoAthletix' };
    const secret = this.signingSecret(hook.secret);
    if (!secret)
      throw new ServiceUnavailableException(
        'The signing secret cannot be read on this server',
      );
    const result = await this.send({
      url: hook.url,
      secret,
      deliveryId: id,
      eventType: 'ping',
      body: JSON.stringify({
        id,
        type: 'ping',
        created_at: createdAt,
        data: payload,
      }),
    });
    const { error } = await this.supabase.client
      .from('organiser_webhook_deliveries')
      .insert({
        id,
        webhook_id: webhookId,
        organizer_id: organizerId,
        event_type: 'ping',
        payload,
        status: result.ok ? 'delivered' : 'failed',
        attempts: 1,
        response_status: result.status,
        error: result.error,
        delivered_at: result.ok ? createdAt : null,
      });
    if (error) this.logger.warn(`test delivery not logged: ${error.message}`);
    return result;
  }

  /**
   * One round of the queue (filled by a database trigger). Each row is claimed with a conditional update, so two
   * servers never send the same attempt. Returns the number sent. Quiet while the tables do not exist.
   */
  async dispatch(now = Date.now()): Promise<number> {
    const client = this.supabase.client;
    const iso = new Date(now).toISOString();
    const freed = await client
      .from('organiser_webhook_deliveries')
      .update({ status: 'pending' })
      .eq('status', 'sending')
      .lt('claimed_at', new Date(now - STUCK_MS).toISOString());
    if (freed.error) {
      if (isMissing(freed.error)) return 0;
      throw new Error(freed.error.message);
    }
    const due = await client
      .from('organiser_webhook_deliveries')
      .select(
        'id, webhook_id, organizer_id, event_type, payload, attempts, created_at',
      )
      .eq('status', 'pending')
      .lte('next_attempt_at', iso)
      .order('next_attempt_at', { ascending: true })
      .limit(BATCH);
    if (due.error) throw new Error(due.error.message);
    let sent = 0;
    for (const row of typed<DueRow[]>(due.data ?? [])) {
      const claim = await client
        .from('organiser_webhook_deliveries')
        .update({
          status: 'sending',
          claimed_at: iso,
          attempts: row.attempts + 1,
        })
        .eq('id', row.id)
        .eq('status', 'pending')
        .select('id');
      if (claim.error || !(claim.data as unknown[] | null)?.length) continue;
      await this.deliver(row, now);
      sent++;
    }
    return sent;
  }

  private async deliver(row: DueRow, now: number) {
    const client = this.supabase.client;
    const hook = await client
      .from('organiser_webhooks')
      .select('url, secret, is_active')
      .eq('id', row.webhook_id)
      .eq('organizer_id', row.organizer_id)
      .maybeSingle<{ url: string; secret: string; is_active: boolean }>();
    if (hook.error) return; // freed again after STUCK_MS
    const attempt = row.attempts + 1;
    let result: SendResult = {
      ok: false,
      status: null,
      error: 'Webhook is switched off',
    };
    let again = false;
    const secret = hook.data?.is_active
      ? this.signingSecret(hook.data.secret)
      : null;
    if (hook.data?.is_active && !secret) {
      result.error = 'The signing secret cannot be read';
      again = attempt < MAX_ATTEMPTS;
    } else if (hook.data?.is_active && secret) {
      result = await this.send({
        url: hook.data.url,
        secret,
        deliveryId: row.id,
        eventType: row.event_type,
        body: JSON.stringify({
          id: row.id,
          type: row.event_type,
          created_at: row.created_at,
          data: row.payload,
        }),
      });
      again = !result.ok && attempt < MAX_ATTEMPTS;
    }
    const { error } = await client
      .from('organiser_webhook_deliveries')
      .update({
        status: result.ok ? 'delivered' : again ? 'pending' : 'failed',
        response_status: result.status,
        error: result.error,
        delivered_at: result.ok ? new Date(now).toISOString() : null,
        ...(again
          ? {
              next_attempt_at: new Date(
                now + RETRY_MS[attempt - 1],
              ).toISOString(),
            }
          : {}),
      })
      .eq('id', row.id)
      .eq('organizer_id', row.organizer_id);
    if (error)
      this.logger.warn(`delivery ${row.id} not recorded: ${error.message}`);
  }
}
