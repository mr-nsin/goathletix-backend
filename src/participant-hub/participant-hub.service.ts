import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import {
  createHash,
  randomBytes,
  randomInt,
  scryptSync,
  timingSafeEqual,
} from 'crypto';
import { MailService } from '../common/mail/mail.service';
import { siteUrl } from '../common/mail/templates';
import { SupabaseService } from '../supabase.service';

export const CODE_TTL_MS = 10 * 60_000;
export const SESSION_TTL_MS = 30 * 60_000;
export const MAX_ATTEMPTS = 5;
export const MAX_CODES_PER_HOUR = 5;
export const RESEND_AFTER_MS = 60_000;

const WRONG = 'That code is wrong or has expired. Ask for a new one.';
const OFF = 'Signing in by email code is not switched on yet';

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
const hashCode = (code: string, salt: string) =>
  scryptSync(code, salt, 32).toString('hex');
/** ilike with no wildcards: the address is matched whole, ignoring case. */
const exact = (value: string) => value.replace(/[\\%_]/g, '\\$&');

interface CodeRow {
  id: string;
  salt: string;
  code_hash: string;
  attempts: number;
  expires_at: string;
}

interface EntryRow {
  id: string;
  ticket_number: string | null;
  status: string;
  attendee_name: string | null;
  bib_number: string | null;
  qr_token: string;
  event: {
    id: string;
    event_name: string | null;
    start_date?: string | null;
    event_date?: string | null;
    city?: string | null;
    status?: string | null;
  } | null;
  category: { label: string } | null;
}

/**
 * A participant without an account proves an email address with a one-time code and then sees every entry made with
 * that address. The answer to "send me a code" never depends on whether the address is known: the lookup and the
 * mail run after the response. Codes and session tokens are stored hashed; addresses are never logged.
 */
@Injectable()
export class ParticipantSelfService {
  private readonly logger = new Logger(ParticipantSelfService.name);

  /** The work that runs after the response, kept so tests can wait for it. */
  pending: Promise<void> = Promise.resolve();
  /** Replaced in tests. */
  now = () => Date.now();

  constructor(
    private readonly supabase: SupabaseService,
    private readonly mail: MailService,
  ) {}

  async requestCode(email: string) {
    if (!this.mail.configured()) throw new ServiceUnavailableException(OFF);
    const ready = await this.supabase.client
      .from('participant_codes')
      .select('id')
      .limit(1);
    if (ready.error) throw new ServiceUnavailableException(OFF);
    this.pending = this.issue(email).catch((e: unknown) => {
      this.logger.error(
        `code not issued: ${e instanceof Error ? e.message : 'error'}`,
      );
    });
    return { sent: true };
  }

  async verify(email: string, code: string) {
    const { data, error } = await this.supabase.client
      .from('participant_codes')
      .select('id, salt, code_hash, attempts, expires_at')
      .eq('email_hash', sha256(email))
      .is('consumed_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle<CodeRow>();
    if (error) this.fail('code lookup', error);
    if (
      !data ||
      data.attempts >= MAX_ATTEMPTS ||
      new Date(data.expires_at).getTime() <= this.now()
    )
      throw new BadRequestException(WRONG);
    // Count the try before comparing, only if nobody else counted it meanwhile.
    const counted = await this.supabase.client
      .from('participant_codes')
      .update({ attempts: data.attempts + 1 })
      .eq('id', data.id)
      .eq('attempts', data.attempts)
      .select('id');
    if (counted.error) this.fail('code attempt', counted.error);
    if (!counted.data?.length) throw new BadRequestException(WRONG);
    const given = Buffer.from(hashCode(code, data.salt));
    const stored = Buffer.from(data.code_hash);
    if (given.length !== stored.length || !timingSafeEqual(given, stored))
      throw new BadRequestException(WRONG);
    const used = await this.supabase.client
      .from('participant_codes')
      .update({ consumed_at: new Date(this.now()).toISOString() })
      .eq('id', data.id)
      .is('consumed_at', null)
      .select('id');
    if (used.error) this.fail('code use', used.error);
    if (!used.data?.length) throw new BadRequestException(WRONG);

    const token = randomBytes(32).toString('hex');
    const session = await this.supabase.client
      .from('participant_sessions')
      .insert({
        token_hash: sha256(token),
        email,
        expires_at: new Date(this.now() + SESSION_TTL_MS).toISOString(),
      });
    if (session.error) this.fail('session', session.error);
    return { token, expiresInSeconds: SESSION_TTL_MS / 1000 };
  }

  async entries(authorization: string | undefined) {
    const email = await this.sessionEmail(authorization);
    const [mine, bought] = await Promise.all([
      this.supabase.client
        .from('participants')
        .select('id')
        .ilike('email', exact(email))
        .limit(200),
      this.supabase.client
        .from('orders')
        .select('id')
        .ilike('buyer_email', exact(email))
        .limit(200),
    ]);
    if (mine.error) this.fail('participants', mine.error);
    if (bought.error) this.fail('orders', bought.error);
    const rows = new Map<string, EntryRow>();
    await this.tickets('participant_id', ids(mine.data), rows);
    await this.tickets('order_id', ids(bought.data), rows);

    const certificates = new Map<string, string[]>();
    if (rows.size) {
      const { data, error } = await this.supabase.client
        .from('certificate_issues')
        .select('ticket_id, verification_code')
        .in('ticket_id', [...rows.keys()])
        .eq('status', 'issued');
      if (error) this.logger.warn(`certificates -> ${error.code ?? 'error'}`);
      for (const c of (data ?? []) as {
        ticket_id: string;
        verification_code: string;
      }[])
        certificates.set(c.ticket_id, [
          ...(certificates.get(c.ticket_id) ?? []),
          c.verification_code,
        ]);
    }

    const entries = [...rows.values()]
      .map((t) => ({
        ticketNumber: t.ticket_number,
        status: t.status,
        name: t.attendee_name,
        bib: t.bib_number,
        ticketType: t.category?.label ?? null,
        ticketToken: t.qr_token,
        certificates: certificates.get(t.id) ?? [],
        event: {
          id: t.event?.id ?? null,
          name: t.event?.event_name ?? 'Event',
          date: t.event?.start_date ?? t.event?.event_date ?? null,
          city: t.event?.city ?? null,
          status: t.event?.status ?? null,
        },
      }))
      .sort((a, b) =>
        String(b.event.date ?? '').localeCompare(String(a.event.date ?? '')),
      );
    return { email, entries };
  }

  async signOut(authorization: string | undefined) {
    const token = bearer(authorization);
    if (token) {
      const { error } = await this.supabase.client
        .from('participant_sessions')
        .delete()
        .eq('token_hash', sha256(token));
      if (error) this.fail('sign out', error);
    }
    return { signedOut: true };
  }

  private async tickets(
    column: 'participant_id' | 'order_id',
    values: string[],
    into: Map<string, EntryRow>,
  ) {
    if (!values.length) return;
    const { data, error } = await this.supabase.client
      .from('tickets')
      .select(
        'id, ticket_number, status, attendee_name, bib_number, qr_token, event:events(*), category:event_categories(label)',
      )
      .in(column, values)
      .limit(200);
    if (error) this.fail('tickets', error);
    for (const t of (data ?? []) as unknown as EntryRow[]) into.set(t.id, t);
  }

  private async sessionEmail(authorization: string | undefined) {
    const token = bearer(authorization);
    if (!token) throw new UnauthorizedException('Sign in with a code first');
    const { data, error } = await this.supabase.client
      .from('participant_sessions')
      .select('email, expires_at')
      .eq('token_hash', sha256(token))
      .maybeSingle<{ email: string; expires_at: string }>();
    if (error) this.fail('session lookup', error);
    if (!data || new Date(data.expires_at).getTime() <= this.now())
      throw new UnauthorizedException('Sign in with a code first');
    return data.email;
  }

  private async issue(email: string) {
    const emailHash = sha256(email);
    const hourAgo = new Date(this.now() - 3_600_000).toISOString();
    const recent = await this.supabase.client
      .from('participant_codes')
      .select('created_at')
      .eq('email_hash', emailHash)
      .gte('created_at', hourAgo)
      .order('created_at', { ascending: false })
      .limit(MAX_CODES_PER_HOUR);
    if (recent.error) throw new Error(recent.error.message);
    const rows = (recent.data ?? []) as { created_at: string }[];
    if (rows.length >= MAX_CODES_PER_HOUR) return;
    if (
      rows[0] &&
      this.now() - new Date(rows[0].created_at).getTime() < RESEND_AFTER_MS
    )
      return;
    if (!(await this.known(email))) return;

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    const salt = randomBytes(16).toString('hex');
    const saved = await this.supabase.client.from('participant_codes').insert({
      email_hash: emailHash,
      salt,
      code_hash: hashCode(code, salt),
      expires_at: new Date(this.now() + CODE_TTL_MS).toISOString(),
      created_at: new Date(this.now()).toISOString(),
    });
    if (saved.error) throw new Error(saved.error.message);
    await this.mail.send({
      to: email,
      subject: 'Your sign-in code',
      text: `Your code is ${code}. It works for 10 minutes, once.\n\nEnter it at ${siteUrl()}/my-entries to see your entries. If you did not ask for it, ignore this message.`,
    });
    // Old rows are of no further use.
    const dayAgo = new Date(this.now() - 86_400_000).toISOString();
    await this.supabase.client
      .from('participant_codes')
      .delete()
      .lt('expires_at', dayAgo);
    await this.supabase.client
      .from('participant_sessions')
      .delete()
      .lt('expires_at', dayAgo);
  }

  private async known(email: string) {
    const [mine, bought] = await Promise.all([
      this.supabase.client
        .from('participants')
        .select('id')
        .ilike('email', exact(email))
        .limit(1),
      this.supabase.client
        .from('orders')
        .select('id')
        .ilike('buyer_email', exact(email))
        .limit(1),
    ]);
    return Boolean(mine.data?.length || bought.data?.length);
  }

  private fail(what: string, error: { code?: string; message: string }): never {
    this.logger.error(`${what} -> ${error.code ?? ''} ${error.message}`);
    throw new InternalServerErrorException('Could not complete the request');
  }
}

const ids = (rows: unknown) =>
  ((rows ?? []) as { id: string }[]).map((r) => r.id);

function bearer(header: string | undefined): string | null {
  const m = /^Bearer ([a-f0-9]{64})$/.exec(header ?? '');
  return m ? m[1] : null;
}
