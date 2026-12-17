/**
 * "Show only if" rules for registration questions (GA-071). Pure, no database or HTTP.
 * The SAME file lives in the frontend as src/lib/showIf.ts: keep the two byte-identical below this comment so the browser and the
 * server always agree on which questions a participant had to answer. The server is the one that counts: it never trusts the client.
 *
 * A rule is {key, op: 'is' | 'isnot', value} and points at another question by its stable key. It applies only when:
 *  - the target is an EARLIER question of the same list (so cycles, self references and forward references are impossible), and
 *  - the target exists in the list.
 * Otherwise the rule is ignored and the question is shown. A question whose target is itself hidden sees that target as unanswered.
 * Comparison is case-insensitive and trimmed. A checkbox answer reads "yes" / "no"; a list answer (multiselect) matches when any item does.
 */

export type ShowIfOp = 'is' | 'isnot';
export interface ShowRule {
  key: string;
  op: ShowIfOp;
  value: string;
}
export interface RuleItem {
  key: string;
  rule?: ShowRule | null;
}

const norm = (s: string): string => s.trim().toLowerCase();

/** The answer as comparable lowercase texts: [] when it is missing or empty. */
export function answerTexts(v: unknown): string[] {
  if (v === undefined || v === null) return [];
  if (typeof v === 'boolean') return [v ? 'yes' : 'no'];
  if (typeof v === 'number') return Number.isFinite(v) ? [String(v)] : [];
  if (typeof v === 'string') return v.trim() === '' ? [] : [norm(v)];
  if (Array.isArray(v))
    return v
      .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
      .map(norm);
  return [];
}

/** Keys of the questions a participant has to answer, given the answers so far (keyed by question key). */
export function visibleKeys(
  items: RuleItem[],
  answers: Record<string, unknown>,
): Set<string> {
  const shown = new Set<string>();
  const earlier = new Set<string>();
  for (const it of items) {
    const rule = it.rule;
    let show = true;
    if (rule && rule.key !== it.key && earlier.has(rule.key)) {
      const got = shown.has(rule.key) ? answerTexts(answers[rule.key]) : [];
      const want = norm(rule.value ?? '');
      const hit = got.length === 0 ? want === '' : got.includes(want);
      show = rule.op === 'isnot' ? !hit : hit;
    }
    if (show) shown.add(it.key);
    earlier.add(it.key);
  }
  return shown;
}
