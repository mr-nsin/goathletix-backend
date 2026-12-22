import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { SupabaseService } from '../supabase.service';
import { BookingFeedbackService } from './booking-feedback.service';
import { BookingFeedbackDto } from './dto/booking-feedback.dto';
import {
  cleanComment,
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

  it('summarises honestly: no rows means no average', () => {
    expect(summariseFeedback([])).toEqual({
      count: 0,
      average: null,
      distribution: [0, 0, 0, 0, 0],
      recent: [],
    });
    const s = summariseFeedback([
      { rating: 5, comment: 'a', created_at: 'x' },
      { rating: 4, comment: null, created_at: 'y' },
      { rating: 9, comment: 'bad', created_at: 'z' },
    ]);
    expect(s.count).toBe(2);
    expect(s.average).toBe(4.5);
    expect(s.distribution).toEqual([0, 0, 0, 1, 1]);
    expect(s.recent).toHaveLength(2);
  });
});

describe('BookingFeedbackDto', () => {
  const bad = async (d: object) =>
    (await validate(d, { whitelist: true })).length;
  it('needs a uuid, a rating of 1 to 5 and a comment of at most 300', async () => {
    expect(await bad(dto())).toBe(0);
    expect(await bad(dto({ rating: 0 }))).toBeGreaterThan(0);
    expect(await bad(dto({ rating: 6 }))).toBeGreaterThan(0);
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
    await expect(svc.submit(dto({ comment: ' ok ' }))).resolves.toEqual({
      saved: true,
    });
    expect(upserts[0]).toEqual([
      {
        ticket_id: TICKET,
        event_id: 'e1',
        user_id: 'u1',
        rating: 4,
        comment: 'ok',
      },
      { onConflict: 'ticket_id' },
    ]);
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
