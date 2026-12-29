/** Pure rules for what a cancelled entry gets back. No database here, so each rule has a test. */

export interface CancellationRule {
  days_before: number;
  refund_pct: number;
}

/** Saved rules, cleaned and ordered from the earliest deadline to the latest. */
export function cleanRules(raw: unknown): CancellationRule[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (r): r is CancellationRule =>
        !!r &&
        Number.isInteger((r as CancellationRule).days_before) &&
        Number.isFinite((r as CancellationRule).refund_pct),
    )
    .map((r) => ({
      days_before: r.days_before,
      refund_pct: Math.min(100, Math.max(0, r.refund_pct)),
    }))
    .sort((a, b) => b.days_before - a.days_before);
}

/** Whole days from `today` to the event's first day (both YYYY-MM-DD). */
export function daysBefore(today: string, eventDay: string): number {
  return Math.round(
    (Date.parse(`${eventDay}T00:00:00Z`) - Date.parse(`${today}T00:00:00Z`)) /
      86_400_000,
  );
}

/** The rule that applies `days` before the event: the earliest deadline still met. */
export function ruleFor(
  rules: CancellationRule[],
  days: number,
): CancellationRule | null {
  return cleanRules(rules).find((r) => days >= r.days_before) ?? null;
}

export function suggestedRefund(
  rules: CancellationRule[],
  days: number,
  paidInr: number,
): { pct: number; amountInr: number } | null {
  if (cleanRules(rules).length === 0) return null;
  const pct = ruleFor(rules, days)?.refund_pct ?? 0;
  return { pct, amountInr: Math.round((paidInr * pct) / 100) };
}

export interface PaidLine {
  id: string;
  price_inr: number;
  discount_inr: number;
  addons_inr: number;
}

/**
 * What one entry cost its buyer: ticket after discount, its add-ons, and its share of GST. The platform fee and the
 * organiser's per-order fees are not part of it.
 */
export function entryPaid(
  ticketId: string,
  lines: PaidLine[],
  orderTaxInr: number,
): number {
  const base = (l: PaidLine) =>
    Math.max(l.price_inr - l.discount_inr, 0) + l.addons_inr;
  const line = lines.find((l) => l.id === ticketId);
  if (!line) return 0;
  const sum = lines.reduce((n, l) => n + base(l), 0);
  const tax = sum > 0 ? Math.round((orderTaxInr * base(line)) / sum) : 0;
  return base(line) + tax;
}
