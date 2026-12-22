/** The booking-confirmation styles (event Settings > Booking confirmation). The database table confirmation_styles mirrors this list. */
export const CONFIRMATION_TEMPLATES = [
  'classic',
  'pass',
  'boarding',
  'stamp',
  'celebration',
  'minimal-tick',
  'wallet',
] as const;
export type ConfirmationTemplate = (typeof CONFIRMATION_TEMPLATES)[number];
export const DEFAULT_CONFIRMATION_TEMPLATE: ConfirmationTemplate = 'classic';

export interface ConfirmationStyle {
  key: string;
  name: string;
  description: string;
  sort: number;
  config: Record<string, unknown>;
}

/** The catalogue served when the table is missing or empty. Same rows as supabase/pending/20261224000001_confirmation_styles.sql. */
export const BUILT_IN_CONFIRMATION_STYLES: ConfirmationStyle[] = [
  {
    key: 'classic',
    name: 'Classic',
    description:
      'Animated tick and confetti, then printed tickets that slide out of a slot. The default.',
    sort: 10,
    config: { animation: 'tick-confetti-print', accent: '#37DAC3' },
  },
  {
    key: 'pass',
    name: 'Ticket pass',
    description:
      'A pass slides out of a slot, tears along its perforation and a scan line sweeps the QR code.',
    sort: 20,
    config: { animation: 'slot-slide-scan', accent: '#2C3D8F' },
  },
  {
    key: 'boarding',
    name: 'Boarding pass',
    description:
      'A split boarding-pass layout that flips open, with date and time settling like a departure board.',
    sort: 30,
    config: { animation: 'flip-departure-board', accent: '#0EA5E9' },
  },
  {
    key: 'stamp',
    name: 'Stamp',
    description:
      'A paper ticket with a CONFIRMED seal that presses in with a small shake.',
    sort: 40,
    config: { animation: 'seal-stamp', accent: '#DC2626' },
  },
  {
    key: 'celebration',
    name: 'Celebration',
    description:
      'A confetti burst, the order number counting up, and a ribbon unfurling over the event cover.',
    sort: 50,
    config: { animation: 'burst-countup-ribbon', accent: '#F59E0B' },
  },
  {
    key: 'minimal-tick',
    name: 'Minimal tick',
    description:
      'One drawn tick, then a calm summary that fades in. Nothing else moves.',
    sort: 60,
    config: { animation: 'tick-draw-calm', accent: '#16A34A' },
  },
  {
    key: 'wallet',
    name: 'Wallet',
    description:
      'Tickets stack and slide into a wallet, with a Save ticket button.',
    sort: 70,
    config: { animation: 'card-stack-wallet', accent: '#7C3AED' },
  },
];

/** Anything that is not one of the known styles (a missing column, an old row) is the classic style. */
export function normaliseConfirmationTemplate(
  value: unknown,
): ConfirmationTemplate {
  return (CONFIRMATION_TEMPLATES as readonly string[]).includes(value as string)
    ? (value as ConfirmationTemplate)
    : DEFAULT_CONFIRMATION_TEMPLATE;
}

interface StyleClient {
  from(table: string): {
    select(cols: string): {
      eq(
        col: string,
        v: boolean,
      ): {
        order(
          col: string,
          o: { ascending: boolean },
        ): PromiseLike<{ data: unknown; error: { message?: string } | null }>;
      };
    };
  };
}

/**
 * Active styles from the database, ordered by sort. A missing table, an error or an empty table all answer the built-in
 * catalogue, so the picker and the checkout never depend on the SQL having run.
 */
export async function loadConfirmationStyles(
  client: unknown,
): Promise<{ styles: ConfirmationStyle[]; fromDatabase: boolean }> {
  try {
    const { data, error } = await (client as StyleClient)
      .from('confirmation_styles')
      .select('key, name, description, sort, config')
      .eq('is_active', true)
      .order('sort', { ascending: true });
    if (!error && Array.isArray(data) && data.length > 0) {
      return {
        styles: (data as ConfirmationStyle[]).map((r) => ({
          key: r.key,
          name: r.name,
          description: r.description ?? '',
          sort: Number(r.sort) || 0,
          config: r.config && typeof r.config === 'object' ? r.config : {},
        })),
        fromDatabase: true,
      };
    }
  } catch {
    /* fall through to the built-in list */
  }
  return { styles: BUILT_IN_CONFIRMATION_STYLES, fromDatabase: false };
}
