/** Post-booking feedback: validation limits and the summary an organiser sees. Pure, no I/O. */
export const FEEDBACK_COMMENT_MAX = 300;
/** A rating is accepted only this long after the ticket was made, so an old ticket id cannot be used to rewrite history. */
export const FEEDBACK_WINDOW_DAYS = 7;

export interface FeedbackRow {
  rating: number;
  comment: string | null;
  created_at: string;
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

/** Count, average (one decimal) and a 1..5 distribution. With no rows: count 0 and average null, never an invented number. */
export function summariseFeedback(rows: FeedbackRow[]) {
  const distribution = [0, 0, 0, 0, 0];
  let sum = 0;
  let count = 0;
  for (const r of rows) {
    const n = Number(r.rating);
    if (!Number.isInteger(n) || n < 1 || n > 5) continue;
    distribution[n - 1] += 1;
    sum += n;
    count += 1;
  }
  const recent = rows
    .filter((r) => typeof r.comment === 'string' && r.comment.trim() !== '')
    .slice(0, 10)
    .map((r) => ({
      rating: r.rating,
      comment: r.comment as string,
      created_at: r.created_at,
    }));
  return {
    count,
    average: count > 0 ? Math.round((sum / count) * 10) / 10 : null,
    distribution,
    recent,
  };
}
