import type { SupabaseService } from '../supabase.service';
import {
  summariseStats,
  type StatsTicket,
} from './organiser-participants.logic';
import { OrganiserParticipantsService } from './organiser-participants.service';

const ticket = (over: Partial<StatsTicket> = {}): StatsTicket => ({
  status: 'confirmed',
  price_inr: 500,
  discount_inr: 0,
  bib_number: null,
  created_at: '2026-12-10T10:00:00Z',
  event_categories: { label: '10 km' },
  ...over,
});

describe('summariseStats', () => {
  it('answers zeros and a null average for no entries', () => {
    const s = summariseStats([]);
    expect(s).toMatchObject({
      total: 0,
      paid: 0,
      unpaid: 0,
      checked_in: 0,
      cancelled: 0,
      no_bib: 0,
      paid_value_inr: 0,
      avg_ticket_inr: null,
      per_day: [],
      by_ticket_type: [],
    });
  });

  it('counts each view the way the list filters do', () => {
    const s = summariseStats([
      ticket({ bib_number: '7' }),
      ticket({ status: 'checked_in', discount_inr: 100 }),
      ticket({ status: 'reserved' }),
      ticket({ status: 'cancelled' }),
      ticket({ status: 'refunded' }),
    ]);
    expect(s.total).toBe(5);
    expect(s.paid).toBe(2);
    expect(s.unpaid).toBe(1);
    expect(s.checked_in).toBe(1);
    expect(s.cancelled).toBe(2);
    expect(s.no_bib).toBe(1);
    expect(s.paid_value_inr).toBe(900);
    expect(s.avg_ticket_inr).toBe(450);
  });

  it('groups by Indian calendar day and leaves cancelled entries out of the charts', () => {
    // 20:00 UTC on the 10th is 01:30 IST on the 11th.
    const s = summariseStats([
      ticket({ created_at: '2026-12-10T20:00:00Z' }),
      ticket({ created_at: '2026-12-11T02:00:00Z' }),
      ticket({ created_at: '2026-12-10T02:00:00Z' }),
      ticket({
        status: 'cancelled',
        created_at: '2026-12-12T02:00:00Z',
        event_categories: { label: '5 km' },
      }),
    ]);
    expect(s.per_day).toEqual([
      { day: '2026-12-10', count: 1 },
      { day: '2026-12-11', count: 2 },
    ]);
    expect(s.by_ticket_type).toEqual([{ label: '10 km', count: 3 }]);
  });

  it('keeps only the last 30 days that have data', () => {
    const rows = Array.from({ length: 40 }, (_, i) =>
      ticket({
        created_at: `2026-${i < 20 ? '10' : '11'}-${String((i % 20) + 1).padStart(2, '0')}T06:00:00Z`,
      }),
    );
    const s = summariseStats(rows);
    expect(s.per_day).toHaveLength(30);
    expect(s.per_day[29].day).toBe('2026-11-20');
  });

  it('survives an unreadable date and a missing ticket type', () => {
    const s = summariseStats([
      ticket({ created_at: 'nonsense', event_categories: null }),
    ]);
    expect(s.per_day).toEqual([]);
    expect(s.by_ticket_type).toEqual([{ label: 'Ticket', count: 1 }]);
  });
});

describe('OrganiserParticipantsService.stats', () => {
  it('reads every page, scoped to the organiser and the chosen event', async () => {
    const ops: Array<[string, unknown[]]> = [];
    const pages = [
      Array.from({ length: 1000 }, () => ticket()),
      [ticket({ status: 'reserved' })],
    ];
    let call = 0;
    const query: Record<string, unknown> = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then')
            return (done: (r: unknown) => unknown) =>
              Promise.resolve({ data: pages[call++], error: null }).then(done);
          return (...args: unknown[]) => {
            ops.push([prop, args]);
            return query;
          };
        },
      },
    );
    const supabase = {
      client: { from: () => query },
    } as unknown as SupabaseService;

    const s = await new OrganiserParticipantsService(supabase).stats('org-1', {
      eventId: 'evt-1',
    });
    expect(s.total).toBe(1001);
    expect(s.unpaid).toBe(1);
    expect(ops).toContainEqual(['eq', ['events.organizer_id', 'org-1']]);
    expect(ops).toContainEqual(['eq', ['event_id', 'evt-1']]);
    expect(ops).toContainEqual(['range', [1000, 1999]]);
  });
});
