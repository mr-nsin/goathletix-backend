import { randomBytes, randomInt } from 'crypto';
import {
  CANCELLED_TICKET_STATUSES,
  COLLECTED_ORDER_STATUSES,
  istDay,
} from '../reports/reports.logic';

/**
 * Pure rules for the growth tools: tracking links, insights and the lucky draw. No database or HTTP in here, so the
 * arithmetic and the random draw are unit tested. Money is whole rupees in integers.
 */

export const LINK_KINDS = ['campaign', 'affiliate', 'referral'] as const;
export type LinkKind = (typeof LINK_KINDS)[number];
export const COMMISSION_TYPES = ['none', 'percent', 'flat'] as const;
export type CommissionType = (typeof COMMISSION_TYPES)[number];

export const CODE_PATTERN = /^[a-z0-9][a-z0-9-]{2,29}$/;
const CODE_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** A short random link code, read from the system random source (no look-alike characters). */
export function generateCode(length = 7): string {
  const bytes = randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++)
    out += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return out;
}

/** Lower-cases and trims what a visitor or organiser typed. Returns null when it is not a valid code. */
export function normaliseCode(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const code = raw.trim().toLowerCase();
  return CODE_PATTERN.test(code) ? code : null;
}

export interface CommissionTerms {
  type: CommissionType;
  value: number;
}

/**
 * What the organiser owes a link's owner. Percent is of the money collected through the link; flat is a fixed rupee amount for each
 * paid registration. This is a figure to pay outside GoAthletix: no money moves here.
 */
export function commissionDue(
  terms: CommissionTerms,
  collectedInr: number,
  paidRegistrations: number,
): number {
  if (terms.type === 'percent')
    return Math.round((Math.max(0, collectedInr) * terms.value) / 100);
  if (terms.type === 'flat')
    return Math.max(0, paidRegistrations) * terms.value;
  return 0;
}

export function commissionLabel(terms: CommissionTerms): string {
  if (terms.type === 'percent') return `${terms.value}% of money collected`;
  if (terms.type === 'flat')
    return `Rs ${terms.value} for each paid registration`;
  return 'No commission';
}

/* ------------------------------ link stats ------------------------------ */

export interface StatOrder {
  id: string;
  status: string;
  total_inr: number;
  source_code: string | null;
}
export interface StatTicket {
  order_id: string;
  status: string;
}
export interface CodeStats {
  orders: number;
  registrations: number;
  paid_registrations: number;
  collected_inr: number;
}

/** Registrations and money attributed to each code. Cancelled and refunded tickets are not counted. */
export function statsByCode(
  orders: StatOrder[],
  tickets: StatTicket[],
): Map<string, CodeStats> {
  const orderById = new Map(orders.map((o) => [o.id, o]));
  const out = new Map<string, CodeStats>();
  const bucket = (code: string) => {
    let s = out.get(code);
    if (!s) {
      s = {
        orders: 0,
        registrations: 0,
        paid_registrations: 0,
        collected_inr: 0,
      };
      out.set(code, s);
    }
    return s;
  };
  for (const o of orders) {
    if (!o.source_code) continue;
    const s = bucket(o.source_code);
    s.orders++;
    if (COLLECTED_ORDER_STATUSES.includes(o.status))
      s.collected_inr += o.total_inr;
  }
  for (const t of tickets) {
    const o = orderById.get(t.order_id);
    if (!o?.source_code || CANCELLED_TICKET_STATUSES.includes(t.status))
      continue;
    const s = bucket(o.source_code);
    s.registrations++;
    if (COLLECTED_ORDER_STATUSES.includes(o.status)) s.paid_registrations++;
  }
  return out;
}

/* -------------------------------- insights ------------------------------- */

export interface InsightTicket {
  id: string;
  order_id: string;
  event_id: string;
  category_id: string | null;
  status: string;
  created_at: string;
  participant_id?: string | null;
  participants?: { email?: string | null; city?: string | null } | null;
}
export interface InsightOrder {
  id: string;
  status: string;
  total_inr: number;
  source_code?: string | null;
}
export interface InsightLink {
  code: string;
  name: string;
  kind: string;
}
export interface InsightInput {
  /** Every ticket of every event of the organiser (used to spot repeat people). */
  tickets: InsightTicket[];
  orders: InsightOrder[];
  /** Events the report is about. */
  scopeEventIds: string[];
  labels: Record<string, string>;
  links: InsightLink[];
  from?: string;
  to?: string;
  views?: number;
  /** Answer to the "State" question per ticket id (registration_answers). Absent when the question was never asked. */
  stateByTicket?: Record<string, string>;
}

const normEmail = (v: string | null | undefined) => {
  const s = (v ?? '').trim().toLowerCase();
  return s.includes('@') ? s : null;
};
const normCity = (v: string | null | undefined) => {
  const s = (v ?? '').trim().replace(/\s+/g, ' ');
  if (!s) return null;
  return s
    .toLowerCase()
    .replace(
      /(^|[\s-])([a-z])/g,
      (_m: string, a: string, b: string) => a + b.toUpperCase(),
    );
};

export function computeInsights(input: InsightInput) {
  const scope = new Set(input.scopeEventIds);
  const orderById = new Map(input.orders.map((o) => [o.id, o]));
  const linkByCode = new Map(input.links.map((l) => [l.code, l]));
  const live = input.tickets.filter(
    (t) => !CANCELLED_TICKET_STATUSES.includes(t.status),
  );

  // Events each email has registered for, across the whole organiser.
  const eventsByEmail = new Map<string, Set<string>>();
  for (const t of live) {
    const email = normEmail(t.participants?.email);
    if (!email) continue;
    const set = eventsByEmail.get(email) ?? new Set<string>();
    set.add(t.event_id);
    eventsByEmail.set(email, set);
  }

  const inScope = live.filter((t) => {
    if (!scope.has(t.event_id)) return false;
    const day = istDay(t.created_at);
    if (!day) return false;
    if (input.from && day < input.from) return false;
    if (input.to && day > input.to) return false;
    return true;
  });

  const perDay = new Map<string, number>();
  const mix = new Map<string, number>();
  const cities = new Map<string, number>();
  const sources = new Map<
    string,
    { label: string; kind: string; registrations: number; collected: number }
  >();
  const seenOrders = new Set<string>();
  const people = new Set<string>();
  const returning = new Set<string>();
  const states = new Map<string, number>();
  let withCity = 0;
  let withState = 0;
  let collected = 0;

  for (const t of inScope) {
    const day = istDay(t.created_at) as string;
    perDay.set(day, (perDay.get(day) ?? 0) + 1);
    const label = (t.category_id && input.labels[t.category_id]) || 'Other';
    mix.set(label, (mix.get(label) ?? 0) + 1);
    const city = normCity(t.participants?.city);
    if (city) {
      cities.set(city, (cities.get(city) ?? 0) + 1);
      withCity++;
    }
    const state = normCity(input.stateByTicket?.[t.id]);
    if (state) {
      states.set(state, (states.get(state) ?? 0) + 1);
      withState++;
    }
    const email = normEmail(t.participants?.email);
    if (email) {
      people.add(email);
      if ((eventsByEmail.get(email)?.size ?? 0) > 1) returning.add(email);
    }
    const order = orderById.get(t.order_id);
    const code = order?.source_code ?? null;
    const link = code ? linkByCode.get(code) : undefined;
    const key = code ? code : 'direct';
    let s = sources.get(key);
    if (!s) {
      s = {
        label: !code ? 'Direct' : (link?.name ?? code),
        kind: !code ? 'direct' : (link?.kind ?? 'campaign'),
        registrations: 0,
        collected: 0,
      };
      sources.set(key, s);
    }
    s.registrations++;
    if (order && !seenOrders.has(order.id)) {
      seenOrders.add(order.id);
      if (COLLECTED_ORDER_STATUSES.includes(order.status)) {
        s.collected += order.total_inr;
        collected += order.total_inr;
      }
    }
  }

  const total = inScope.length;
  const share = (n: number) =>
    total ? Math.round((n * 1000) / total) / 10 : 0;
  const topCities = [...cities.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([city, count]) => ({ city, count, share: share(count) }));
  const topStates = [...states.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([state, count]) => ({ state, count, share: share(count) }));
  const views = input.views && input.views > 0 ? input.views : null;

  return {
    registrations: total,
    orders: seenOrders.size,
    collected_inr: collected,
    registrations_per_day: [...perDay.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([day, count]) => ({ day, count })),
    ticket_mix: [...mix.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([label, count]) => ({ label, count, share: share(count) })),
    people: {
      with_email: people.size,
      returning: returning.size,
      new: people.size - returning.size,
      returning_rate: people.size
        ? Math.round((returning.size * 1000) / people.size) / 10
        : 0,
    },
    cities: {
      top: topCities,
      with_city: withCity,
      without_city: total - withCity,
    },
    states: {
      top: topStates,
      with_state: withState,
      without_state: total - withState,
      distinct: states.size,
    },
    sources: [...sources.entries()]
      .sort((a, b) => b[1].registrations - a[1].registrations)
      .map(([code, s]) => ({
        code: code === 'direct' ? null : code,
        label: s.label,
        kind: s.kind,
        registrations: s.registrations,
        collected_inr: s.collected,
        share: share(s.registrations),
      })),
    // Page views are an all-time counter on the event, so a rate is only honest when no period narrows the registrations.
    views:
      views === null
        ? null
        : {
            total: views,
            conversion_rate:
              input.from || input.to
                ? null
                : Math.round((total * 1000) / views) / 10,
          },
  };
}

/* ------------------------------ lucky draw ------------------------------ */

export interface DrawCandidate {
  ticket_id: string;
  participant_id: string | null;
  name: string;
  ticket_number: string | null;
  bib_number: string | null;
  /** Used only to recognise earlier winners; never stored on a draw. */
  email?: string | null;
}

export interface PastWinner {
  ticket_id: string;
  participant_id: string | null;
  email: string | null;
}

const lowerEmail = (e: string | null | undefined) =>
  e?.trim().toLowerCase() || '';

/**
 * Removes people who already won an earlier draw. A person is the same when the email matches (case-insensitive); when either side has
 * no email, the participant id decides, and a ticket id is the last resort.
 */
export function excludeWinners(
  pool: readonly DrawCandidate[],
  winners: readonly PastWinner[],
): DrawCandidate[] {
  const emails = new Set<string>();
  const people = new Set<string>();
  const tickets = new Set<string>();
  for (const w of winners) {
    const e = lowerEmail(w.email);
    if (e) emails.add(e);
    if (w.participant_id) people.add(w.participant_id);
    tickets.add(w.ticket_id);
  }
  return pool.filter((c) => {
    const e = lowerEmail(c.email);
    if (e && emails.has(e)) return false;
    if (c.participant_id && people.has(c.participant_id)) return false;
    return !tickets.has(c.ticket_id);
  });
}

/** One entry per person: when a participant holds several tickets, the first one stands for them. */
export function dedupeCandidates(list: DrawCandidate[]): DrawCandidate[] {
  const seen = new Set<string>();
  const out: DrawCandidate[] = [];
  for (const c of list) {
    const key = c.participant_id ?? c.ticket_id;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

/** Picks `count` distinct entries with a partial Fisher-Yates shuffle driven by crypto.randomInt. Never uses Math.random. */
export function pickWinners<T>(
  pool: readonly T[],
  count: number,
  rand: (maxExclusive: number) => number = (n) => randomInt(n),
): T[] {
  const items = pool.slice();
  const n = Math.min(Math.max(0, Math.trunc(count)), items.length);
  for (let i = 0; i < n; i++) {
    const j = i + rand(items.length - i);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items.slice(0, n);
}

export const drawCode = () => randomBytes(5).toString('hex').toUpperCase();
