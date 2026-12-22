/** Post-booking feedback: validation limits and the summary an organiser sees. Pure, no I/O. */
export const FEEDBACK_COMMENT_MAX = 300;
/** A rating is accepted only this long after the ticket was made, so an old ticket id cannot be used to rewrite history. */
export const FEEDBACK_WINDOW_DAYS = 7;

export const FEEDBACK_MAX_TAGS = 5;
export const FEEDBACK_MIN_SCORE = 5;
/** The only tags accepted, so a free-text tag can never reach the table or an organiser's screen. Same list as the SQL CHECK. */
export const FEEDBACK_TAGS = [
  'easy_to_find',
  'simple_checkout',
  'clear_information',
  'fast',
  'good_price',
  'payment_issue',
  'confusing',
  'slow',
  'missing_information',
  'other',
] as const;
export type FeedbackTag = (typeof FEEDBACK_TAGS)[number];

export interface FeedbackRow {
  rating: number;
  comment: string | null;
  created_at: string;
  tags?: string[] | null;
}

/** Known tags only, de-duplicated, at most five. Anything else is dropped. */
export function cleanTags(value: unknown): FeedbackTag[] {
  if (!Array.isArray(value)) return [];
  const out: FeedbackTag[] = [];
  for (const t of value) {
    if (
      typeof t === 'string' &&
      (FEEDBACK_TAGS as readonly string[]).includes(t) &&
      !out.includes(t as FeedbackTag)
    ) {
      out.push(t as FeedbackTag);
    }
  }
  return out.slice(0, FEEDBACK_MAX_TAGS);
}

export function withinFeedbackWindow(
  ticketCreatedAt: string,
  now: Date = new Date(),
): boolean {
  const made = Date.parse(ticketCreatedAt);
  if (Number.isNaN(made)) return false;
  return now.getTime() - made <= FEEDBACK_WINDOW_DAYS * 86_400_000;
}

/** Plain text only: control characters are dropped, ends trimmed, empty becomes null. It is never rendered as HTML. */
export function cleanComment(value: string | undefined | null): string | null {
  if (typeof value !== 'string') return null;
  let text = '';
  for (const ch of value) {
    const c = ch.charCodeAt(0);
    // keep tab (9), newline (10) and carriage return (13); drop the other control characters
    if (c >= 32 && c !== 127) text += ch;
    else if (c === 9 || c === 10 || c === 13) text += ch;
  }
  text = text.trim();
  return text ? text.slice(0, FEEDBACK_COMMENT_MAX) : null;
}

/**
 * Count, average (one decimal), a 1..10 distribution, the promoter / passive / detractor split and a score
 * (promoters% minus detractors%, null under 5 answers), the most used tags and the latest rows.
 * With no rows: count 0 and average null, never an invented number. No email, name or ticket id is ever included.
 */
export function summariseFeedback(rows: FeedbackRow[]) {
  const distribution = new Array<number>(10).fill(0);
  const tagCounts = new Map<string, number>();
  let sum = 0;
  let count = 0;
  for (const r of rows) {
    const n = Number(r.rating);
    if (!Number.isInteger(n) || n < 1 || n > 10) continue;
    distribution[n - 1] += 1;
    sum += n;
    count += 1;
    for (const t of cleanTags(r.tags))
      tagCounts.set(t, (tagCounts.get(t) ?? 0) + 1);
  }
  const promoters = distribution[8] + distribution[9];
  const passives = distribution[6] + distribution[7];
  const detractors = distribution.slice(0, 6).reduce((a, b) => a + b, 0);
  const score =
    count >= FEEDBACK_MIN_SCORE
      ? Math.round(((promoters - detractors) / count) * 100)
      : null;
  const top_tags = [...tagCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 5)
    .map(([tag, c]) => ({ tag, count: c }));
  const recent = rows
    .filter(
      (r) =>
        Number.isInteger(Number(r.rating)) &&
        Number(r.rating) >= 1 &&
        Number(r.rating) <= 10 &&
        ((typeof r.comment === 'string' && r.comment.trim() !== '') ||
          cleanTags(r.tags).length > 0),
    )
    .slice(0, 10)
    .map((r) => ({
      rating: Number(r.rating),
      tags: cleanTags(r.tags),
      comment:
        typeof r.comment === 'string' && r.comment.trim() ? r.comment : null,
      created_at: r.created_at,
    }));
  return {
    count,
    average: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
    distribution,
    promoters,
    passives,
    detractors,
    score,
    top_tags,
    recent,
  };
}
