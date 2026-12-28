import { InternalServerErrorException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import {
  NotificationsService,
  registrationNotes,
} from './notifications.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

type Result = {
  data: unknown;
  error: { code?: string; message: string } | null;
};

function build(answer: (table: string) => Result) {
  const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
  const from = (table: string) => {
    const proxy: object = new Proxy(
      {
        then: (done: (r: unknown) => unknown) =>
          Promise.resolve(answer(table)).then(done),
      },
      {
        get(t, op: string, self: object) {
          if (op in t) return (t as Record<string, unknown>)[op];
          return (...args: unknown[]) => {
            calls.push({ table, op, args });
            return self;
          };
        },
      },
    );
    return proxy;
  };
  const supabase = { client: { from } } as unknown as SupabaseService;
  return { service: new NotificationsService(supabase), calls };
}

const ok = (data: unknown): Result => ({ data, error: null });

describe('registrationNotes', () => {
  it('groups by event and Indian day, newest time first in the id', () => {
    const events = { event_name: 'Pune 10K' };
    const notes = registrationNotes([
      { event_id: 'e', created_at: '2026-12-01T17:00:00.000Z', events },
      { event_id: 'e', created_at: '2026-12-01T18:00:00.000Z', events },
      // 19:00 UTC is already 2 December in India.
      { event_id: 'e', created_at: '2026-12-01T19:00:00.000Z', events },
    ]);
    expect(notes.map((n) => n.title).sort()).toEqual([
      '1 new registration',
      '2 new registrations',
    ]);
    expect(notes[0].id).toBe('registration:e:2026-12-01T18:00:00.000Z');
  });
});

describe('NotificationsService', () => {
  it('scopes every source to the organiser and sorts newest first', async () => {
    const { service, calls } = build((table) => {
      if (table === 'organiser_questions')
        return ok([
          {
            id: 'q1',
            name: 'Asha',
            created_at: '2026-12-02T00:00:00Z',
            event: { event_name: 'Run' },
          },
        ]);
      if (table === 'organiser_form_replies')
        return ok([
          {
            id: 'r1',
            name: null,
            created_at: '2026-12-03T00:00:00Z',
            form: { kind: 'sponsor' },
          },
        ]);
      if (table === 'organiser_notification_reads')
        return { data: null, error: null };
      return ok([]);
    });
    const out = await service.list(ORG, USER);
    expect(out.items.map((i) => i.id)).toEqual(['form:r1', 'question:q1']);
    expect(out.items[0].title).toBe('Someone replied to your sponsor form');
    expect(out).toMatchObject({ read_before: null, stored: true });
    for (const table of new Set(calls.map((c) => c.table))) {
      const filtered = calls.some(
        (c) =>
          c.table === table &&
          c.op === 'eq' &&
          /(^|\.)organizer_id$/.test(String(c.args[0])) &&
          c.args[1] === ORG,
      );
      expect([table, filtered]).toEqual([table, true]);
    }
  });

  it('stays calm when tables are missing and reports a partial failure', async () => {
    const { service } = build((table) => {
      if (table === 'tickets') return { data: null, error: { message: 'x' } };
      return { data: null, error: { code: 'PGRST205', message: 'missing' } };
    });
    await expect(service.list(ORG, USER)).resolves.toEqual({
      items: [],
      read_before: null,
      stored: false,
      partial: true,
    });
    await expect(
      service.markRead(ORG, USER, '2026-01-01T00:00:00Z'),
    ).resolves.toEqual({
      read_before: '2026-01-01T00:00:00.000Z',
      stored: false,
    });
  });

  it('fails when every source fails, and never marks the future as read', async () => {
    const broken = build(() => ({ data: null, error: { message: 'down' } }));
    await expect(broken.service.list(ORG, USER)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
    const { service, calls } = build(() => ok(null));
    const out = await service.markRead(ORG, USER, '2999-01-01T00:00:00Z');
    expect(Date.parse(out.read_before)).toBeLessThanOrEqual(Date.now());
    expect(calls[0].args[0]).toMatchObject({
      organizer_id: ORG,
      user_id: USER,
    });
  });
});
