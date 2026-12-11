/** Pure rules for the organiser's participant figures. Days are counted in Indian time. */

export const PAID_STATUSES = ['confirmed', 'checked_in', 'no_show'];
export const PENDING_STATUSES = ['reserved'];

export interface InsightTicket {
  status: string;
  price_inr: number;
  discount_inr: number;
  created_at: string;
  attendee_gender: string | null;
  attendee_birth_year: number | null;
}

export interface Slice {
  label: string;
  value: number;
}

export interface Period {
  registrations: number;
  revenueInr: number;
}

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const AGE_BANDS: [label: string, upTo: number][] = [
  ['Under 18', 17],
  ['18-29', 29],
  ['30-39', 39],
  ['40-49', 49],
  ['50+', Infinity],
];

const istDay = (time: number) =>
  new Date(time + IST_OFFSET_MS).toISOString().slice(0, 10);

const netInr = (t: InsightTicket) => Math.max(t.price_inr - t.discount_inr, 0);

const add = (period: Period, ticket: InsightTicket): Period => ({
  registrations: period.registrations + 1,
  revenueInr:
    period.revenueInr +
    (PAID_STATUSES.includes(ticket.status) ? netInr(ticket) : 0),
});

const EMPTY: Period = { registrations: 0, revenueInr: 0 };

function tally(values: string[]): Slice[] {
  const counts = new Map<string, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].map(([label, value]) => ({ label, value }));
}

export function summarise(tickets: InsightTicket[], days: number, now: Date) {
  const live = tickets.filter(
    (t) =>
      PAID_STATUSES.includes(t.status) || PENDING_STATUSES.includes(t.status),
  );
  const paid = live.filter((t) => PAID_STATUSES.includes(t.status));

  const dayKeys = Array.from({ length: days }, (_, i) =>
    istDay(now.getTime() - (days - 1 - i) * DAY_MS),
  );
  const previousKeys = new Set(
    Array.from({ length: days }, (_, i) =>
      istDay(now.getTime() - (2 * days - 1 - i) * DAY_MS),
    ),
  );
  const byDay = new Map<string, Period>(dayKeys.map((d) => [d, EMPTY]));
  let previous = EMPTY;
  for (const ticket of live) {
    const day = istDay(Date.parse(ticket.created_at));
    const period = byDay.get(day);
    if (period) byDay.set(day, add(period, ticket));
    else if (previousKeys.has(day)) previous = add(previous, ticket);
  }
  const series = dayKeys.map((day) => ({ day, ...(byDay.get(day) ?? EMPTY) }));
  const current = series.reduce<Period>(
    (sum, d) => ({
      registrations: sum.registrations + d.registrations,
      revenueInr: sum.revenueInr + d.revenueInr,
    }),
    EMPTY,
  );
  const year = Number(istDay(now.getTime()).slice(0, 4));

  return {
    totals: {
      registrations: live.length,
      paid: paid.length,
      pending: live.length - paid.length,
      checkedIn: live.filter((t) => t.status === 'checked_in').length,
      cancelled: tickets.length - live.length,
      revenueInr: paid.reduce((sum, t) => sum + netInr(t), 0),
    },
    current,
    previous,
    today: byDay.get(istDay(now.getTime())) ?? EMPTY,
    series,
    gender: tally(
      live.map((t) => (t.attendee_gender ?? 'not_given').replace(/_/g, ' ')),
    ),
    age: AGE_BANDS.map(([label, upTo], i) => {
      const from = i === 0 ? 0 : AGE_BANDS[i - 1][1] + 1;
      const value = live.filter((t) => {
        if (!t.attendee_birth_year) return false;
        const age = year - t.attendee_birth_year;
        return age >= from && age <= upTo;
      }).length;
      return { label, value };
    }),
  };
}
