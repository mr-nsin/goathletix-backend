import { ConfirmationStylesController } from './confirmation-styles.controller';
import {
  BUILT_IN_CONFIRMATION_STYLES,
  CONFIRMATION_TEMPLATES,
  loadConfirmationStyles,
  normaliseConfirmationTemplate,
} from '../organiser/event-config/confirmation-template';
import { SupabaseService } from '../supabase.service';

const clientOf = (result: object | (() => never)) => ({
  from: () => {
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = () => b;
    b.order = () =>
      typeof result === 'function'
        ? (result as () => never)()
        : Promise.resolve(result);
    return b;
  },
});

describe('confirmation styles catalogue', () => {
  it('has seven built-in styles in sort order and classic is the default', () => {
    expect(BUILT_IN_CONFIRMATION_STYLES.map((s) => s.key)).toEqual([
      ...CONFIRMATION_TEMPLATES,
    ]);
    const sorts = BUILT_IN_CONFIRMATION_STYLES.map((s) => s.sort);
    expect([...sorts].sort((a, b) => a - b)).toEqual(sorts);
    expect(normaliseConfirmationTemplate('wallet')).toBe('wallet');
    expect(normaliseConfirmationTemplate('neon')).toBe('classic');
  });

  it('serves the database rows when the table exists', async () => {
    const rows = [
      {
        key: 'classic',
        name: 'Classic',
        description: 'd',
        sort: 1,
        config: { a: 1 },
      },
    ];
    const r = await loadConfirmationStyles(
      clientOf({ data: rows, error: null }),
    );
    expect(r.fromDatabase).toBe(true);
    expect(r.styles).toEqual(rows);
  });

  it('falls back to the built-in list for a missing table, an error, an empty table or a throw', async () => {
    for (const c of [
      clientOf({
        data: null,
        error: { message: 'relation "confirmation_styles" does not exist' },
      }),
      clientOf({ data: [], error: null }),
      clientOf(() => {
        throw new Error('boom');
      }),
    ]) {
      const r = await loadConfirmationStyles(c);
      expect(r).toEqual({
        styles: BUILT_IN_CONFIRMATION_STYLES,
        fromDatabase: false,
      });
    }
  });

  it('GET /confirmation-styles answers { data }', async () => {
    const c = new ConfirmationStylesController({
      client: clientOf({ data: null, error: { message: 'missing' } }),
    } as unknown as SupabaseService);
    expect((await c.list()).data).toHaveLength(7);
  });
});
