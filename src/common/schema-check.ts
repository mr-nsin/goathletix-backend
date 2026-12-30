import type { SupabaseService } from '../supabase.service';
import { logger } from './log';

/**
 * Schema version check (GA-071 WP12). The code relies on tables, columns and functions that arrive
 * through hand-applied SQL (supabase/pending). A production boot against a database that lacks them
 * would answer 500s at the first registration or check-in, so the health module checks them at start.
 */

export interface ExpectedSchema {
  /** Table name -> columns the code reads or writes. An empty list checks only the table. */
  tables: Record<string, string[]>;
  /** Postgres functions called through rpc(). */
  functions: string[];
}

/** What the code needs, taken from supabase/migrations and supabase/pending. Add to it with each new SQL file. */
export const REQUIRED_SCHEMA: ExpectedSchema = {
  tables: {
    event_day_marks: ['id', 'event_id', 'ticket_id', 'item', 'state'],
    event_day_log: ['id', 'event_id', 'ticket_id', 'client_mark_id', 'verdict'],
    organizer_invitations: ['id', 'organizer_id', 'token_hash', 'role'],
    organizer_members: ['organizer_id', 'user_id', 'role', 'event_ids'],
    organizer_audit_log: ['id', 'organizer_id', 'action'],
    events: ['id', 'schedule_items', 'cancel_reason', 'cancelled_at'],
    event_form_fields: ['id', 'event_id', 'show_if'],
    event_settings: [
      'event_id',
      'event_day_stations',
      'locked_fields',
      'require_id_proof',
      'sales_end_at',
    ],
    event_categories: ['id', 'is_active'],
    event_survey_invites: ['id', 'ticket_id', 'token', 'answers'],
    organiser_public_forms: ['id', 'organizer_id', 'slug', 'is_enabled'],
    organiser_form_replies: ['id', 'form_id', 'organizer_id'],
    organiser_questions: ['id', 'organizer_id', 'event_id', 'status'],
    event_updates: ['id', 'organizer_id', 'event_id', 'title', 'body'],
    event_reminders: ['event_id', 'organizer_id', 'enabled', 'days'],
    event_reminder_sends: ['claim_key', 'event_id', 'status', 'attempts'],
    privacy_requests: ['id', 'user_id', 'status'],
    ticket_addons: ['id', 'order_id', 'ticket_id', 'amount_inr'],
    participants: ['id', 'photo_path', 'id_proof_path'],
    // Organiser additions (pending 20270104000001 to 20270104000007).
    participant_codes: ['id'],
    participant_sessions: ['id'],
    participant_import_batches: ['id', 'organizer_id', 'event_id'],
    tickets: ['id', 'import_batch_id'],
    event_fee_items: ['id', 'bundle_items'],
    event_traffic_counts: ['event_id', 'day', 'views'],
    payments: ['id', 'order_id', 'provider_order_id', 'status'],
    refunds: ['id', 'payment_id', 'provider_refund_id', 'status'],
    organizers: [
      'id',
      'tagline',
      'public_email',
      'public_phone',
      'gallery_urls',
      'favicon_url',
    ],
    // GA-078 seller launch (pending 20270101000001).
    product_reviews: ['id', 'seller_reply', 'seller_replied_at'],
    product_questions: ['id', 'seller_id', 'product_id', 'status'],
    seller_invitations: ['id', 'seller_id', 'token_hash', 'role'],
    seller_help_requests: ['id', 'seller_id', 'status', 'reply'],
    // GA-078 seller KYC (pending 20270103000001).
    seller_private: ['seller_id', 'kyc_status', 'pan_last4'],
    seller_bank_accounts: ['seller_id', 'ifsc', 'account_last4'],
  },
  functions: [
    'confirm_order_tickets',
    'release_expired_reservations',
    'mark_event_day',
    'cancel_registration',
    'set_seller_pan',
    'record_event_traffic',
  ],
};

/**
 * SQL that has features behind it but that the code works without (they stay off). Reported at boot, never a reason
 * to stop it. Move an entry to REQUIRED_SCHEMA once it has been applied everywhere.
 */
export const OPTIONAL_SCHEMA: ExpectedSchema = {
  tables: {
    order_extras: ['order_id', 'event_id', 'ticket_id', 'status'],
    organiser_pages: ['organizer_id', 'published', 'draft'],
    events_results: ['verified_at', 'verified_by'],
    event_settings: ['verify_winners'],
  },
  functions: [],
};

export interface SchemaCheckResult {
  /** Items that are certainly absent, e.g. "table organizer_invitations" or "column events.schedule_items". */
  missing: string[];
  /** Items that could not be checked (network error, schema listing not readable). Never counted as missing. */
  unverified: string[];
  method: 'openapi' | 'select' | 'none';
}

export interface SchemaCheckOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

interface OpenApiDoc {
  definitions?: Record<string, { properties?: Record<string, unknown> }>;
  components?: {
    schemas?: Record<string, { properties?: Record<string, unknown> }>;
  };
  paths?: Record<string, unknown>;
}

const MISSING_TABLE_CODES = new Set(['42P01', 'PGRST205', 'PGRST200']);
const MISSING_COLUMN_CODES = new Set(['42703', 'PGRST204']);

function emptyResult(): SchemaCheckResult {
  return { missing: [], unverified: [], method: 'none' };
}

async function viaOpenApi(
  supabase: SupabaseService,
  expected: ExpectedSchema,
  opts: SchemaCheckOptions,
): Promise<SchemaCheckResult | null> {
  const rest = (
    supabase.client as unknown as {
      rest?: { url?: string; headers?: Headers | Record<string, string> };
    }
  ).rest;
  if (!rest?.url) return null;
  const headers: Record<string, string> = {
    Accept: 'application/openapi+json',
  };
  if (rest.headers instanceof Headers)
    rest.headers.forEach((v, k) => (headers[k] = v));
  else Object.assign(headers, rest.headers ?? {});
  headers.Accept = 'application/openapi+json';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000);
  let doc: OpenApiDoc;
  try {
    const response = await (opts.fetchImpl ?? fetch)(
      rest.url.replace(/\/?$/, '/'),
      { headers, signal: controller.signal },
    );
    if (!response.ok) return null;
    doc = (await response.json()) as OpenApiDoc;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
  const defs = doc.definitions ?? doc.components?.schemas;
  if (!defs || Object.keys(defs).length === 0) return null;

  const result: SchemaCheckResult = { ...emptyResult(), method: 'openapi' };
  for (const [table, columns] of Object.entries(expected.tables)) {
    const def = defs[table];
    if (!def) {
      result.missing.push(`table ${table}`);
      continue;
    }
    const have = def.properties ?? {};
    for (const column of columns)
      if (!(column in have)) result.missing.push(`column ${table}.${column}`);
  }
  const paths = doc.paths ?? {};
  for (const fn of expected.functions)
    if (!(`/rpc/${fn}` in paths)) result.missing.push(`function ${fn}`);
  return result;
}

async function probe(
  supabase: SupabaseService,
  table: string,
  columns: string,
): Promise<{ code?: string; failed: boolean }> {
  try {
    const { error } = await supabase.client
      .from(table)
      .select(columns)
      .limit(0);
    return error
      ? { code: (error as { code?: string }).code, failed: true }
      : { failed: false };
  } catch {
    return { failed: true };
  }
}

async function viaSelect(
  supabase: SupabaseService,
  expected: ExpectedSchema,
): Promise<SchemaCheckResult> {
  const result: SchemaCheckResult = { ...emptyResult(), method: 'select' };
  for (const [table, columns] of Object.entries(expected.tables)) {
    const whole = await probe(supabase, table, columns.join(',') || '*');
    if (!whole.failed) continue;
    if (whole.code && MISSING_TABLE_CODES.has(whole.code)) {
      result.missing.push(`table ${table}`);
      continue;
    }
    if (whole.code && MISSING_COLUMN_CODES.has(whole.code)) {
      for (const column of columns) {
        const one = await probe(supabase, table, column);
        if (one.failed && one.code && MISSING_COLUMN_CODES.has(one.code))
          result.missing.push(`column ${table}.${column}`);
      }
      continue;
    }
    result.unverified.push(`table ${table}`);
  }
  // A function cannot be probed without running it, so it is reported as unverified here.
  for (const fn of expected.functions) result.unverified.push(`function ${fn}`);
  return result;
}

/**
 * Checks the database has what the code needs. Reads the PostgREST OpenAPI listing when it can (it
 * names tables, columns and functions in one request, running nothing); otherwise probes with
 * `select ... limit 0`. Functions are only verifiable through the listing.
 */
export async function checkSchema(
  supabase: SupabaseService,
  expected: ExpectedSchema = REQUIRED_SCHEMA,
  opts: SchemaCheckOptions = {},
): Promise<SchemaCheckResult> {
  const listed = await viaOpenApi(supabase, expected, opts);
  if (listed) return listed;
  return viaSelect(supabase, expected);
}

export function schemaMissingMessage(missing: string[]): string {
  return (
    `Database schema is behind the code. Missing: ${missing.join(', ')}. ` +
    'Apply the SQL in supabase/pending from the Supabase SQL editor, or set SCHEMA_CHECK=off to skip this check.'
  );
}

/** One warning naming what is not applied yet. Never throws. */
export async function reportOptional(
  supabase: SupabaseService,
  opts: SchemaCheckOptions = {},
  expected: ExpectedSchema = OPTIONAL_SCHEMA,
): Promise<void> {
  try {
    const { missing } = await checkSchema(supabase, expected, opts);
    if (missing.length > 0)
      logger.warn('optional features are off: SQL not applied', {
        missing,
        hint: 'apply supabase/pending SQL to switch them on',
      });
  } catch {
    // A report only.
  }
}

/**
 * Boot hook. SCHEMA_CHECK=off skips it. In production a missing item stops the boot with a message
 * naming each one; elsewhere it logs one warning line. Items that could not be checked never stop a boot.
 */
export async function enforceSchema(
  supabase: SupabaseService,
  env: NodeJS.ProcessEnv = process.env,
  expected: ExpectedSchema = REQUIRED_SCHEMA,
  opts: SchemaCheckOptions = {},
): Promise<SchemaCheckResult | null> {
  if ((env.SCHEMA_CHECK ?? '').trim().toLowerCase() === 'off') {
    logger.info('schema check skipped', { setting: 'SCHEMA_CHECK=off' });
    return null;
  }
  // Not awaited: it must neither delay nor stop a boot.
  if (expected === REQUIRED_SCHEMA) void reportOptional(supabase, opts);
  let timer: NodeJS.Timeout | undefined;
  const result = await Promise.race([
    checkSchema(supabase, expected, opts),
    new Promise<SchemaCheckResult>((resolve) => {
      timer = setTimeout(
        () =>
          resolve({
            missing: [],
            unverified: ['schema check timed out'],
            method: 'none',
          }),
        opts.timeoutMs ? opts.timeoutMs * 4 : 30000,
      );
    }),
  ]).finally(() => timer && clearTimeout(timer));
  if (result.missing.length > 0) {
    if (env.NODE_ENV === 'production')
      throw new Error(schemaMissingMessage(result.missing));
    logger.warn('database schema is behind the code', {
      missing: result.missing,
      hint: 'apply supabase/pending SQL; this stops the boot in production',
    });
  } else if (result.unverified.length > 0 && result.method === 'none') {
    logger.warn('schema check could not run', {
      unverified: result.unverified,
    });
  } else {
    logger.info('schema check passed', {
      method: result.method,
      unverified: result.unverified.length,
    });
  }
  return result;
}
