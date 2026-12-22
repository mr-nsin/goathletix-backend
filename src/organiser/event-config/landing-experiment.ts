/** Totals of the landing page A/B test (GA-074 phase 4). Daily counters only: nothing about a person. */
export interface VariantTotals {
  views: number;
  registerClicks: number;
}
export interface ExperimentTotals {
  a: VariantTotals;
  b: VariantTotals;
}
export type ExperimentResults = { ready: boolean } & ExperimentTotals;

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
