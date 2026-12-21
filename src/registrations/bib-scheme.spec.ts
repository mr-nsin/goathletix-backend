import type { Logger } from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import {
  allocate,
  assignSchemeBibs,
  formatBib,
  numberOf,
  type NumberScheme,
} from './bib-scheme';

const scheme = (over: Partial<NumberScheme> = {}): NumberScheme => ({
  enabled: true,
  prefix: 'A',
  start_number: 100,
  pad_digits: 4,
  ranges: [],
  ...over,
});

describe('formatBib and numberOf', () => {
  it('adds the prefix and zero padding, and reads the number back', () => {
    expect(formatBib(scheme(), 7)).toBe('A0007');
    expect(formatBib(scheme({ pad_digits: 0, prefix: '' }), 7)).toBe('7');
    expect(numberOf(scheme(), 'A0007')).toBe(7);
    expect(numberOf(scheme(), 'B0007')).toBeNull();
    expect(numberOf(scheme(), 'A-14')).toBeNull();
  });
});

describe('allocate', () => {
  it('numbers in order from the start and skips numbers in use', () => {
    const r = allocate(
      scheme(),
      [
        { id: 'a', division_id: null },
        { id: 'b', division_id: null },
      ],
      new Set(['A0100']),
    );
    expect(r.picks).toEqual([
      { id: 'a', bib: 'A0101' },
      { id: 'b', bib: 'A0102' },
    ]);
  });

  it('keeps division blocks apart and reports a full block', () => {
    const s = scheme({
      pad_digits: 0,
      prefix: '',
      start_number: 1,
      ranges: [{ division_id: 'd1', start: 1, end: 2 }],
    });
    const r = allocate(
      s,
      [
        { id: 'a', division_id: 'd1' },
        { id: 'b', division_id: 'd1' },
        { id: 'c', division_id: 'd1' },
        { id: 'd', division_id: null },
      ],
      new Set(),
    );
    expect(r.picks).toEqual([
      { id: 'a', bib: '1' },
      { id: 'b', bib: '2' },
      { id: 'd', bib: '3' },
    ]);
    expect(r.unplaced).toEqual(['c']);
  });
});

/** from() answers per table in order; records updates. */
function client(pages: {
  waiting: unknown[];
  taken: unknown[];
  updateErrors?: ({ code: string; message: string } | null)[];
}) {
  const updates: unknown[] = [];
  const errors = [...(pages.updateErrors ?? [])];
  const from = () => {
    let mode = 'select';
    let cols = '';
    const b: Record<string, unknown> = {};
    const chain = () => b;
    for (const m of ['eq', 'is', 'in', 'not', 'order']) b[m] = chain;
    b.select = (c: string) => {
      cols = c;
      return b;
    };
    b.update = (v: unknown) => {
      mode = 'update';
      updates.push(v);
      return b;
    };
    b.range = () =>
      Promise.resolve({
        data: cols.includes('division_id') ? pages.waiting : pages.taken,
        error: null,
      });
    b.then = (done: (r: unknown) => unknown) =>
      Promise.resolve({
        data: null,
        error: mode === 'update' ? (errors.shift() ?? null) : null,
      }).then(done);
    return b;
  };
  return { client: { from } as unknown as SupabaseService['client'], updates };
}
const logger = { warn: jest.fn(), error: jest.fn() } as unknown as Logger;

describe('assignSchemeBibs', () => {
  it('does nothing without a scheme', async () => {
    const c = client({ waiting: [], taken: [] });
    expect(
      await assignSchemeBibs(c.client, logger, 'e', undefined, null),
    ).toEqual({ assigned: 0, unplaced: 0 });
  });

  it('numbers waiting entries and moves on when a number was just taken', async () => {
    const c = client({
      waiting: [{ id: 't1', division_id: null }],
      taken: [],
      updateErrors: [{ code: '23505', message: 'dup' }, null],
    });
    const r = await assignSchemeBibs(c.client, logger, 'e', 'o', scheme());
    expect(r).toEqual({ assigned: 1, unplaced: 0 });
    expect(c.updates).toEqual([
      { bib_number: 'A0100' },
      { bib_number: 'A0101' },
    ]);
  });
});
