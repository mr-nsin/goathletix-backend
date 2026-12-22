import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SupabaseService } from '../supabase.service';
import { BookingFeedbackService } from './booking-feedback.service';
import { BookingFeedbackDto } from './dto/booking-feedback.dto';
import {
  cleanComment,
  cleanTags,
  summariseFeedback,
  withinFeedbackWindow,
} from './booking-feedback.logic';

const TICKET = '44444444-4444-4444-8444-444444444444';
const NOW = new Date('2026-12-22T12:00:00Z');

function build(ticket: unknown, upsertResult: unknown = { error: null }) {
  const upserts: unknown[] = [];
  const client = {
    from(table: string) {
      if (table === 'tickets') {
        const b: Record<string, unknown> = {};
        b.select = () => b;
        b.eq = () => b;
        b.maybeSingle = () => Promise.resolve(ticket);
        return b;
      }
      return {
        upsert: (row: unknown, opts: unknown) => {
          upserts.push([row, opts]);
          return Promise.resolve(upsertResult);
        },
      };
    },
  };
  return {
    svc: new BookingFeedbackService({ client } as unknown as SupabaseService),
    upserts,
  };
}
const recent = () => new Date(Date.now() - 3600_000).toISOString();
const dto = (extra: object = {}) =>
  plainToInstance(BookingFeedbackDto, {
    ticketId: TICKET,
    rating: 4,
    ...extra,
  });

describe('booking feedback logic', () => {
  it('accepts a ticket up to 7 days old and no older', () => {
    expect(withinFeedbackWindow('2026-12-16T12:00:01Z', NOW)).toBe(true);
    expect(withinFeedbackWindow('2026-12-15T11:59:00Z', NOW)).toBe(false);
    expect(withinFeedbackWindow('nonsense', NOW)).toBe(false);
  });

  it('keeps comments as plain text, trimmed and capped at 300', () => {
    expect(cleanComment('  great\u0000 day ')).toBe('great day');
    expect(cleanComment('   ')).toBeNull();
    expect(cleanComment(undefined)).toBeNull();
    expect(cleanComment('<b>x</b>')).toBe('<b>x</b>'); // stored as is; the UI renders text, never HTML
    expect(cleanComment('a'.repeat(400))).toHaveLength(300);
  });

  it('keeps only known tags, unique, at most five', () => {
    expect(cleanTags(['fast', 'fast', 'nope', 'slow'])).toEqual([
      'fast',
      'slow',
    ]);
    expect(cleanTags('fast')).toEqual([]);
    expect(
      cleanTags([
        'easy_to_find',
        'simple_checkout',
        'clear_information',
        'fast',
        'good_price',
        'slow',
      ]),
    ).toHaveLength(5);
  });

  it('summarises honestly: no rows means no average and no score', () => {
    expect(summariseFeedback([])).toEqual({
      count: 0,
      average: null,
      distribution: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      promoters: 0,
      passives: 0,
      detractors: 0,
      score: null,
      top_tags: [],
      recent: [],
    });
  });

  it('splits promoters 9-10, passives 7-8, detractors 1-6 and scores from five answers', () => {
    const row = (
      rating: number,
      tags: string[] = [],
      comment: string | null = null,
    ) => ({
      rating,
      tags,
      comment,
      created_at: 'x',
    });
    const few = summariseFeedback([row(10), row(3), row(8), row(9)]);
    expect(few.count).toBe(4);
    expect(few.score).toBeNull();
    const s = summariseFeedback([
      row(10, ['fast', 'good_price'], 'great'),
      row(9, ['fast']),
      row(8),
      row(6, ['slow'], 'meh'),
      row(1, ['slow', 'payment_issue']),
      row(11), // out of range: ignored
    ]);
    expect(s.count).toBe(5);
    expect(s.average).toBe(6.8);
    expect(s.distribution).toEqual([1, 0, 0, 0, 0, 1, 0, 1, 1, 1]);
    expect([s.promoters, s.passives, s.detractors]).toEqual([2, 1, 2]);
    expect(s.score).toBe(0);
    expect(s.top_tags[0]).toEqual({ tag: 'fast', count: 2 });
    expect(s.recent.map((r) => r.rating)).toEqual(
      [10, 9, 6, 1].filter((n) => [10, 9, 6, 1].includes(n)),
    );
    expect(s.recent[0]).toEqual({
      rating: 10,
      tags: ['fast', 'good_price'],
      comment: 'great',
      created_at: 'x',
    });
  });
});

describe('BookingFeedbackDto', () => {
  const bad = async (d: object) =>
    (await validate(d, { whitelist: true })).length;
  it('needs a uuid, a rating of 1 to 10, known tags and a comment of at most 300', async () => {
    expect(await bad(dto())).toBe(0);
    expect(await bad(dto({ rating: 0 }))).toBeGreaterThan(0);
    expect(await bad(dto({ rating: 11 }))).toBeGreaterThan(0);
    expect(await bad(dto({ rating: 10 }))).toBe(0);
    expect(await bad(dto({ rating: 5.5 }))).toBeGreaterThan(0);
    expect(await bad(dto({ tags: ['fast', 'slow'] }))).toBe(0);
    expect(await bad(dto({ tags: ['<script>'] }))).toBeGreaterThan(0);
    expect(await bad(dto({ tags: ['fast', 'fast'] }))).toBeGreaterThan(0);
    expect(
      await bad(
        dto({
          tags: [
            'fast',
            'slow',
            'other',
            'good_price',
            'easy_to_find',
            'confusing',
          ],
        }),
      ),
    ).toBeGreaterThan(0);
    expect(await bad(dto({ ticketId: 'x' }))).toBeGreaterThan(0);
    expect(await bad(dto({ comment: 'a'.repeat(301) }))).toBeGreaterThan(0);
    expect(await bad(dto({ comment: 'a'.repeat(300) }))).toBe(0);
  });
});

describe('BookingFeedbackService', () => {
  const ticket = (created_at = recent()) => ({
    data: { id: TICKET, event_id: 'e1', buyer_id: 'u1', created_at },
    error: null,
  });

  it('upserts one row per ticket', async () => {
    const { svc, upserts } = build(ticket());
    await expect(
      svc.submit(dto({ comment: ' ok ', tags: ['fast', 'bogus'] })),
    ).resolves.toEqual({
      saved: true,
    });
    expect(upserts[0]).toEqual([
      {
        ticket_id: TICKET,
        event_id: 'e1',
        user_id: 'u1',
        rating: 4,
        comment: 'ok',
        tags: ['fast'],
      },
      { onConflict: 'ticket_id' },
    ]);
  });

  it('still saves rating and comment when the tags column is not there yet', async () => {
    const calls: Record<string, unknown>[] = [];
    const client = {
      from(table: string) {
        if (table === 'tickets') {
          const b: Record<string, unknown> = {};
          b.select = () => b;
          b.eq = () => b;
          b.maybeSingle = () => Promise.resolve(ticket());
          return b;
        }
        return {
          upsert: (row: Record<string, unknown>) => {
            calls.push(row);
            return Promise.resolve(
              'tags' in row
                ? { error: { message: 'column "tags" does not exist' } }
                : { error: null },
            );
          },
        };
      },
    };
    const svc = new BookingFeedbackService({
      client,
    } as unknown as SupabaseService);
    await expect(svc.submit(dto({ tags: ['fast'] }))).resolves.toEqual({
      saved: true,
    });
    expect(calls).toHaveLength(2);
    expect('tags' in calls[1]).toBe(false);
  });

  it('answers 404 for an unknown ticket and for one older than 7 days', async () => {
    await expect(
      build({ data: null, error: null }).svc.submit(dto()),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      build(ticket('2020-01-01T00:00:00Z')).svc.submit(dto()),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('answers saved:false, not an error, when the table is missing or the database fails', async () => {
    const { svc } = build(ticket(), {
      error: { code: '42P01', message: 'relation does not exist' },
    });
    await expect(svc.submit(dto())).resolves.toEqual({ saved: false });
    const lookup = build({ data: null, error: { message: 'boom' } });
    await expect(lookup.svc.submit(dto())).resolves.toEqual({ saved: false });
  });
});
