/** Totals of the landing page A/B test (GA-074 phase 4). Daily counters only: nothing about a person. */
export interface VariantTotals {
  views: number;
  registerClicks: number;
}
export interface ExperimentTotals {
  a: VariantTotals;
  b: VariantTotals;
}
export type ExperimentResults = {
  ready: boolean;
  /** Set when version B changed: earlier counts are left out. */
  since?: string;
} & ExperimentTotals;
export type ExperimentBase = { since: string } & ExperimentTotals;

/** What decides whether two saves test the same thing. */
export function experimentKey(c: {
  experiment?: {
    enabled: boolean;
    variantB: { heroStyle?: string; ctaLabel?: string };
  };
}): string {
  const e = c.experiment;
  if (!e?.enabled) return '';
  return `${e.variantB.heroStyle ?? ''}|${e.variantB.ctaLabel ?? ''}`;
}

/** Reads the stored baseline, or null when there is none. */
export function readBase(landing: unknown): ExperimentBase | null {
  const raw = (landing as { experimentBase?: unknown } | null | undefined)
    ?.experimentBase as Partial<ExperimentBase> | undefined;
  if (!raw || typeof raw.since !== 'string') return null;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
  const side = (t?: VariantTotals) => ({
    views: n(t?.views),
    registerClicks: n(t?.registerClicks),
  });
  return { since: raw.since.slice(0, 10), a: side(raw.a), b: side(raw.b) };
}

export function sinceBase(
  totals: ExperimentTotals,
  base: ExperimentTotals,
): ExperimentTotals {
  const side = (t: VariantTotals, b: VariantTotals) => ({
    views: Math.max(0, t.views - b.views),
    registerClicks: Math.max(0, t.registerClicks - b.registerClicks),
  });
  return { a: side(totals.a, base.a), b: side(totals.b, base.b) };
}

export function sumExperiment(rows: unknown): ExperimentTotals {
  const out: ExperimentTotals = {
    a: { views: 0, registerClicks: 0 },
    b: { views: 0, registerClicks: 0 },
  };
  if (!Array.isArray(rows)) return out;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? v : 0);
  for (const r of rows as Array<Record<string, unknown>>) {
    if (r.variant !== 'a' && r.variant !== 'b') continue;
    out[r.variant].views += n(r.views);
    out[r.variant].registerClicks += n(r.register_clicks);
  }
  return out;
}
