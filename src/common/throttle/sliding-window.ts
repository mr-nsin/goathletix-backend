export interface LimitResult {
  allowed: boolean;
  /** Whole seconds until a slot frees up; 0 when allowed. */
  retryAfterSeconds: number;
}

/**
 * In-memory sliding window: at most `limit` hits per `windowMs` per key. Memory is bounded: expired
 * hits are dropped on each call and idle keys are swept every `sweepEvery` calls.
 */
export class SlidingWindowLimiter {
  private readonly hits = new Map<string, number[]>();
  private calls = 0;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
    private readonly sweepEvery = 1000,
    private readonly maxKeys = 50_000,
  ) {}

  hit(key: string): LimitResult {
    const t = this.now();
    const cutoff = t - this.windowMs;
    const list = (this.hits.get(key) ?? []).filter((x) => x > cutoff);
    let result: LimitResult;
    if (list.length >= this.limit) {
      const wait = Math.ceil((list[0] + this.windowMs - t) / 1000);
      result = { allowed: false, retryAfterSeconds: Math.max(1, wait) };
    } else {
      list.push(t);
      result = { allowed: true, retryAfterSeconds: 0 };
    }
    this.hits.set(key, list);
    if (++this.calls % this.sweepEvery === 0 || this.hits.size > this.maxKeys) {
      this.sweep(cutoff);
    }
    return result;
  }

  size(): number {
    return this.hits.size;
  }

  private sweep(cutoff: number): void {
    for (const [key, list] of this.hits) {
      if (list.length === 0 || list[list.length - 1] <= cutoff) {
        this.hits.delete(key);
      }
    }
  }
}
