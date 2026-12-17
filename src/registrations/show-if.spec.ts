import { visibleKeys, type RuleItem } from './show-if';

const q = (key: string, rule?: RuleItem['rule']): RuleItem => ({ key, rule });
const shownOf = (items: RuleItem[], a: Record<string, unknown> = {}) => [
  ...visibleKeys(items, a),
];

describe('visibleKeys', () => {
  it('shows every question without a rule', () => {
    expect(shownOf([q('a'), q('b')])).toEqual(['a', 'b']);
  });
  it('is: shown only when the earlier answer matches, case and whitespace ignored', () => {
    const items = [q('a'), q('b', { key: 'a', op: 'is', value: ' Yes ' })];
    expect(shownOf(items, { a: 'yes' })).toEqual(['a', 'b']);
    expect(shownOf(items, { a: '  YES  ' })).toEqual(['a', 'b']);
    expect(shownOf(items, { a: 'no' })).toEqual(['a']);
    expect(shownOf(items, {})).toEqual(['a']);
  });
  it('isnot: shown unless the answer matches; an unanswered target counts as not matching', () => {
    const items = [q('a'), q('b', { key: 'a', op: 'isnot', value: 'veg' })];
    expect(shownOf(items, { a: 'Veg' })).toEqual(['a']);
    expect(shownOf(items, { a: 'non-veg' })).toEqual(['a', 'b']);
    expect(shownOf(items, {})).toEqual(['a', 'b']);
  });
  it('reads checkbox answers as yes / no and lists as any-match', () => {
    const cb = [q('a'), q('b', { key: 'a', op: 'is', value: 'yes' })];
    expect(shownOf(cb, { a: true })).toEqual(['a', 'b']);
    expect(shownOf(cb, { a: false })).toEqual(['a']);
    const ms = [q('a'), q('b', { key: 'a', op: 'is', value: 'tea' })];
    expect(shownOf(ms, { a: ['Coffee', ' TEA '] })).toEqual(['a', 'b']);
    expect(shownOf(ms, { a: ['Coffee'] })).toEqual(['a']);
  });
  it('ignores a rule pointing at a missing question', () => {
    expect(shownOf([q('b', { key: 'zzz', op: 'is', value: 'x' })])).toEqual([
      'b',
    ]);
  });
  it('ignores a rule pointing at itself or a later question (so cycles cannot hide anything)', () => {
    const self = [q('a', { key: 'a', op: 'is', value: 'x' })];
    expect(shownOf(self)).toEqual(['a']);
    const cycle = [
      q('a', { key: 'b', op: 'is', value: 'x' }),
      q('b', { key: 'a', op: 'is', value: 'x' }),
    ];
    // a points forward: ignored, so shown; b points back at a, which is shown but unanswered
    expect(shownOf(cycle)).toEqual(['a']);
    expect(shownOf(cycle, { a: 'x' })).toEqual(['a', 'b']);
  });
  it('treats the answer of a hidden question as unanswered', () => {
    const items = [
      q('a'),
      q('b', { key: 'a', op: 'is', value: 'yes' }),
      q('c', { key: 'b', op: 'isnot', value: 'x' }),
    ];
    // a=no hides b; c depends on b which is hidden: b's stale answer "x" is not seen, so c (isnot x) shows
    expect(shownOf(items, { a: 'no', b: 'x' })).toEqual(['a', 'c']);
    expect(shownOf(items, { a: 'yes', b: 'x' })).toEqual(['a', 'b']);
  });
});
