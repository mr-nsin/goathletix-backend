import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { BrandingService, brandingRow } from './branding.service';
import { RecycleBinService } from './recycle-bin.service';
import { TasksService } from './tasks.service';
import { WarRoomService } from './war-room.service';
import {
  binDaysLeft,
  checkInSlots,
  cleanColour,
  cleanHttpsUrl,
  shiftDay,
} from './workspace.logic';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TASK = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

type Op = [string, unknown[]];
interface Call {
  table: string;
  ops: Op[];
}
type Answer = {
  data?: unknown;
  error?: { code?: string; message: string } | null;
  count?: number | null;
};

/** A recording fake: every call to from(table) returns a chain that answers with `respond(call)`. */
function fakeDb(respond: (call: Call) => Answer | undefined) {
  const calls: Call[] = [];
  const client = {
    from: (table: string) => {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const answer = () => {
        const a = respond(call) ?? {};
        return {
          data: a.data ?? null,
          error: a.error ?? null,
          count: a.count ?? null,
        };
      };
      const chain: Record<string, unknown> = {
        then: (ok: (r: unknown) => unknown, bad?: (e: unknown) => unknown) =>
          Promise.resolve(answer()).then(ok, bad),
      };
      for (const name of [
        'select',
        'insert',
        'update',
        'delete',
        'eq',
        'in',
        'not',
        'order',
        'range',
        'limit',
        'is',
      ]) {
        chain[name] = (...args: unknown[]) => {
          call.ops.push([name, args]);
          return chain;
        };
      }
      chain.maybeSingle = () => {
        call.ops.push(['maybeSingle', []]);
        return Promise.resolve(answer());
      };
      chain.single = () => {
        call.ops.push(['single', []]);
        return Promise.resolve(answer());
      };
      return chain;
    },
  };
  return { supabase: { client } as unknown as SupabaseService, calls };
}

const has = (call: Call, op: string, ...args: unknown[]) =>
  call.ops.some(([n, a]) => n === op && args.every((x, i) => a[i] === x));
const wrote = (calls: Call[]) =>
  calls.filter((c) =>
    c.ops.some(([n]) => ['insert', 'update', 'delete'].includes(n)),
  );

describe('workspace logic', () => {
  it('accepts only an https address with no login in it', () => {
    expect(cleanHttpsUrl('https://example.com/logo.png')).toBe(
      'https://example.com/logo.png',
    );
    expect(cleanHttpsUrl('http://example.com/a.png')).toBeNull();
    expect(cleanHttpsUrl('javascript:alert(1)')).toBeNull();
    expect(cleanHttpsUrl('data:image/png;base64,AAAA')).toBeNull();
    expect(cleanHttpsUrl('https://user:pw@example.com/')).toBeNull();
    expect(cleanHttpsUrl('https://localhost/x')).toBeNull();
    expect(cleanHttpsUrl('example.com')).toBeNull();
  });

  it('accepts only a six digit hex colour', () => {
    expect(cleanColour(' #2C3D8F ')).toBe('#2c3d8f');
    expect(cleanColour('#fff')).toBeNull();
    expect(cleanColour('red')).toBeNull();
    expect(cleanColour('#2c3d8f; background:url(x)')).toBeNull();
  });

  it('buckets check-ins into 15 minute slots and fills the gaps', () => {
    const slots = checkInSlots([
      '2026-12-21T05:01:00.000Z',
      '2026-12-21T05:14:59.000Z',
      '2026-12-21T05:46:00.000Z',
    ]);
    expect(slots.map((s) => s.count)).toEqual([2, 0, 0, 1]);
    expect(slots[0].at).toBe('2026-12-21T05:00:00.000Z');
    expect(checkInSlots([])).toEqual([]);
  });

  it('counts the 30 day window back from the delete time', () => {
    const now = Date.parse('2026-12-21T00:00:00Z');
    expect(binDaysLeft('2026-12-20T00:00:00Z', now)).toBe(29);
    expect(binDaysLeft('2026-11-01T00:00:00Z', now)).toBe(0);
    expect(binDaysLeft(null, now)).toBeNull();
  });

  it('shifts a calendar day without a timezone', () => {
    expect(shiftDay('2027-01-10', -14)).toBe('2026-12-27');
    expect(shiftDay('nope', 1)).toBeNull();
  });
});

describe('WarRoomController.snapshot', () => {
  it('refuses an event of another organiser (404) and reads nothing else', async () => {
    const { supabase, calls } = fakeDb(() => ({ data: null }));
    await expect(
      new WarRoomService(supabase).snapshot(ORG, EVT),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls).toHaveLength(1);
    expect(has(calls[0], 'eq', 'organizer_id', ORG)).toBe(true);
    expect(wrote(calls)).toEqual([]);
  });

  it('folds counts, rate, stations and activity into one answer', async () => {
    const { supabase } = fakeDb((c) => {
      if (c.table === 'events')
        return { data: { id: EVT, event_name: 'City 10K' } };
      if (c.table === 'tickets' && c.ops.some(([n]) => n === 'range')) {
        return {
          data: [
            { checked_in_at: '2026-12-21T05:01:00Z' },
            { checked_in_at: '2026-12-21T05:20:00Z' },
          ],
        };
      }
      if (
        c.table === 'tickets' &&
        c.ops.some(
          ([n, a]) =>
            n === 'select' &&
            a[0] === 'id' &&
            (a[1] as { head?: boolean })?.head,
        )
      ) {
        const status = c.ops.find(
          ([n, a]) => n === 'eq' && a[0] === 'status',
        )?.[1][1];
        return {
          count:
            { confirmed: 6, checked_in: 2, no_show: 2, reserved: 3 }[
              String(status)
            ] ?? 0,
        };
      }
      if (c.table === 'tickets')
        return { data: [{ id: 't1', attendee_name: 'Asha' }] };
      if (c.table === 'event_day_marks')
        return {
          data: [{ item: 'checkin' }, { item: 'kit' }, { item: 'kit' }],
        };
      if (c.table === 'event_day_log')
        return {
          data: [
            {
              ticket_id: 't1',
              action: 'done',
              item: 'kit',
              at: '2026-12-21T05:30:00Z',
              by_user: 'u1',
            },
          ],
        };
      if (c.table === 'profiles')
        return { data: [{ id: 'u1', full_name: 'Ravi' }] };
      return {};
    });
    const out = await new WarRoomService(supabase).snapshot(ORG, EVT);
    expect(out).toMatchObject({
      registered: 10,
      checked_in: 2,
      not_arrived: 6,
      no_show: 2,
      pending_payment: 3,
      check_in_percent: 20,
      stations: [{ item: 'kit', done: 2 }],
      event_day_ready: true,
    });
    expect(out.slots.map((s) => s.count)).toEqual([1, 1]);
    expect(out.recent[0]).toMatchObject({
      person: 'Asha',
      by_label: 'Ravi',
      item: 'kit',
    });
  });

  it('still answers when the event-day tables are not applied', async () => {
    const { supabase } = fakeDb((c) => {
      if (c.table === 'events') return { data: { id: EVT, event_name: 'X' } };
      if (c.table === 'event_day_marks' || c.table === 'event_day_log')
        return { error: { code: '42P01', message: 'missing' } };
      return { data: [], count: 0 };
    });
    const out = await new WarRoomService(supabase).snapshot(ORG, EVT);
    expect(out.event_day_ready).toBe(false);
    expect(out.registered).toBe(0);
  });
});

describe('tasks', () => {
  it('TasksController.list refuses an event of another organiser', async () => {
    const { supabase, calls } = fakeDb((c) =>
      c.table === 'events' ? { data: null } : {},
    );
    await expect(
      new TasksService(supabase).list(ORG, { eventId: EVT }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(has(calls[0], 'eq', 'organizer_id', ORG)).toBe(true);
    expect(wrote(calls)).toEqual([]);
  });

  it('TasksController.create refuses an event of another organiser and a person who is not on the team', async () => {
    const foreign = fakeDb((c) => (c.table === 'events' ? { data: null } : {}));
    await expect(
      new TasksService(foreign.supabase).create(ORG, USER, {
        title: 'x',
        eventId: EVT,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(wrote(foreign.calls)).toEqual([]);
    const stranger = fakeDb(() => ({ data: null }));
    await expect(
      new TasksService(stranger.supabase).create(ORG, USER, {
        title: 'x',
        assigneeUserId: USER,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(has(stranger.calls[0], 'eq', 'organizer_id', ORG)).toBe(true);
    expect(wrote(stranger.calls)).toEqual([]);
  });

  it('TasksController.update only touches rows of the organiser and answers 404 for another organiser task', async () => {
    const { supabase, calls } = fakeDb(() => ({ data: [] }));
    await expect(
      new TasksService(supabase).update(ORG, TASK, { status: 'done' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    const update = calls.find((c) => has(c, 'update'));
    expect(
      update &&
        has(update, 'eq', 'organizer_id', ORG) &&
        has(update, 'eq', 'id', TASK),
    ).toBe(true);
  });

  it('TasksController.update stamps and clears the completed time', async () => {
    let patch: Record<string, unknown> = {};
    const row = {
      id: TASK,
      organizer_id: ORG,
      event_id: null,
      title: 't',
      due_date: null,
      priority: 'normal',
      status: 'done',
      assignee_user_id: null,
      created_by: null,
      created_at: 'x',
      completed_at: 'y',
    };
    const { supabase } = fakeDb((c) => {
      const u = c.ops.find(([n]) => n === 'update');
      if (u) patch = u[1][0] as Record<string, unknown>;
      return { data: [row] };
    });
    const svc = new TasksService(supabase);
    await svc.update(ORG, TASK, { status: 'done' });
    expect(typeof patch.completed_at).toBe('string');
    await svc.update(ORG, TASK, { status: 'open' });
    expect(patch.completed_at).toBeNull();
  });

  it('TasksController.remove deletes only inside the organiser and answers 404 otherwise', async () => {
    const { supabase, calls } = fakeDb(() => ({ data: [] }));
    await expect(
      new TasksService(supabase).remove(ORG, TASK),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(has(calls[0], 'eq', 'organizer_id', ORG)).toBe(true);
    expect(has(calls[0], 'eq', 'id', TASK)).toBe(true);
  });

  it('TasksController.template refuses an event of another organiser, then counts due dates back from the event date', async () => {
    const foreign = fakeDb((c) => (c.table === 'events' ? { data: null } : {}));
    await expect(
      new TasksService(foreign.supabase).addTemplate(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(wrote(foreign.calls)).toEqual([]);

    let rows: Array<Record<string, unknown>> = [];
    const ok = fakeDb((c) => {
      if (c.table === 'events')
        return {
          data: c.ops.some(([n]) => n === 'maybeSingle')
            ? { id: EVT, start_date: '2027-01-10' }
            : [],
        };
      const ins = c.ops.find(([n]) => n === 'insert');
      if (ins) {
        rows = ins[1][0] as Array<Record<string, unknown>>;
        return { data: rows };
      }
      return {};
    });
    await new TasksService(ok.supabase).addTemplate(ORG, USER, EVT);
    expect(rows.length).toBeGreaterThan(5);
    expect(
      rows.every((r) => r.organizer_id === ORG && r.event_id === EVT),
    ).toBe(true);
    expect(rows[0].due_date).toBe('2026-12-20');
    expect(rows.map((r) => String(r.title)).join(' ')).not.toMatch(
      /runner|race/i,
    );
  });

  it('says "not set up yet" (503) when the table is missing', async () => {
    const { supabase } = fakeDb(() => ({
      error: { code: '42P01', message: 'relation does not exist' },
    }));
    await expect(
      new TasksService(supabase).list(ORG, {}),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });
});

describe('recycle bin', () => {
  const archived = {
    id: EVT,
    event_name: 'Old draft',
    city: 'Pune',
    start_date: '2027-02-01',
    deleted_at: new Date(Date.now() - 2 * 86_400_000).toISOString(),
  };

  it('RecycleBinController.restore refuses an event that is not in this organiser bin', async () => {
    const { supabase, calls } = fakeDb(() => ({ data: [] }));
    await expect(
      new RecycleBinService(supabase).restore(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(has(calls[0], 'eq', 'organizer_id', ORG)).toBe(true);
    expect(has(calls[0], 'eq', 'publication_status', 'archived')).toBe(true);
    expect(wrote(calls)).toEqual([]);
  });

  it('RecycleBinController.restore refuses after 30 days and otherwise returns the event to a draft', async () => {
    const late = fakeDb(() => ({
      data: [{ ...archived, deleted_at: '2026-01-01T00:00:00Z' }],
    }));
    await expect(
      new RecycleBinService(late.supabase).restore(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(wrote(late.calls)).toEqual([]);

    let patch: Record<string, unknown> = {};
    const ok = fakeDb((c) => {
      const u = c.ops.find(([n]) => n === 'update');
      if (u) {
        patch = u[1][0] as Record<string, unknown>;
        return {};
      }
      return c.table === 'events' ? { data: [archived] } : {};
    });
    await expect(
      new RecycleBinService(ok.supabase).restore(ORG, USER, EVT),
    ).resolves.toMatchObject({ restored: true });
    expect(patch).toMatchObject({
      publication_status: 'draft',
      deleted_at: null,
    });
    const update = ok.calls.find((c) => has(c, 'update'));
    expect(update && has(update, 'eq', 'organizer_id', ORG)).toBe(true);
  });

  it('RecycleBinController.purge never erases an event with tickets or one that was ever published', async () => {
    const withTickets = fakeDb((c) => {
      if (c.table === 'tickets') return { data: [{ event_id: EVT }] };
      return { data: [archived] };
    });
    await expect(
      new RecycleBinService(withTickets.supabase).purge(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(withTickets.calls.some((c) => has(c, 'delete'))).toBe(false);

    const published = fakeDb((c) => {
      if (c.table === 'tickets') return { data: [] };
      if (c.table === 'organizer_audit_log') return { count: 1 };
      return { data: [archived] };
    });
    await expect(
      new RecycleBinService(published.supabase).purge(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(published.calls.some((c) => has(c, 'delete'))).toBe(false);

    const unreadable = fakeDb((c) => {
      if (c.table === 'tickets') return { data: [] };
      if (c.table === 'organizer_audit_log')
        return { error: { code: '42P01', message: 'x' } };
      return { data: [archived] };
    });
    await expect(
      new RecycleBinService(unreadable.supabase).purge(ORG, USER, EVT),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('RecycleBinController.purge erases a never-published draft with no tickets, scoped to the organiser', async () => {
    const { supabase, calls } = fakeDb((c) => {
      if (c.table === 'tickets') return { data: [] };
      if (c.table === 'organizer_audit_log') return { count: 0 };
      if (c.ops.some(([n]) => n === 'delete')) return { data: [{ id: EVT }] };
      return { data: [archived] };
    });
    await expect(
      new RecycleBinService(supabase).purge(ORG, USER, EVT),
    ).resolves.toEqual({ id: EVT, erased: true });
    const del = calls.find((c) => c.table === 'events' && has(c, 'delete'));
    expect(
      del &&
        has(del, 'eq', 'organizer_id', ORG) &&
        has(del, 'eq', 'publication_status', 'archived'),
    ).toBe(true);
  });

  it('lists the bin without deleted_at when that column is not applied yet', async () => {
    const { supabase } = fakeDb((c) => {
      if (c.table === 'tickets') return { data: [] };
      const select = String(c.ops.find(([n]) => n === 'select')?.[1][0]);
      if (select.includes('deleted_at'))
        return {
          error: {
            code: '42703',
            message: 'column events.deleted_at does not exist',
          },
        };
      return {
        data: [
          { id: EVT, event_name: 'Old', city: null, start_date: '2027-02-01' },
        ],
      };
    });
    const out = await new RecycleBinService(supabase).list(ORG);
    expect(out.data[0]).toMatchObject({
      id: EVT,
      days_left: null,
      can_restore: true,
    });
  });
});

describe('branding', () => {
  it('BrandingController.save refuses addresses that are not https and colours that are not hex', () => {
    expect(() => brandingRow({ logoUrl: 'http://a.com/x.png' })).toThrow(
      BadRequestException,
    );
    expect(() => brandingRow({ websiteUrl: 'javascript:alert(1)' })).toThrow(
      BadRequestException,
    );
    expect(() => brandingRow({ brandColor: 'blue' })).toThrow(
      BadRequestException,
    );
    expect(
      brandingRow({
        brandColor: '#ABCDEF',
        websiteUrl: '',
        bio: 'Hi <b>there</b>',
      }),
    ).toEqual({
      brand_color: '#abcdef',
      website_url: null,
      description: 'Hi bthere/b',
    });
  });

  it('BrandingController.save skips the accent colour when the column is not applied, and says so', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { supabase } = fakeDb((c) => {
      const u = c.ops.find(([n]) => n === 'update');
      if (u) {
        const row = u[1][0] as Record<string, unknown>;
        seen.push(row);
        if ('brand_color' in row)
          return {
            error: {
              code: '42703',
              message: 'column organizers.brand_color does not exist',
            },
          };
        return { data: [{ id: ORG }] };
      }
      const select = String(c.ops.find(([n]) => n === 'select')?.[1][0]);
      if (select.includes('brand_color'))
        return {
          error: {
            code: '42703',
            message: 'column organizers.brand_color does not exist',
          },
        };
      return { data: { id: ORG, name: 'Club' } };
    });
    const out = await new BrandingService(supabase).save(ORG, USER, {
      name: 'Club',
      brandColor: '#112233',
    });
    expect(out.skipped).toEqual(['brand_color']);
    expect(out.saved).toEqual(['name']);
    expect(seen).toHaveLength(2);
  });

  it('BrandingController.save writes only the organizer id from the route', async () => {
    const { supabase, calls } = fakeDb((c) =>
      c.ops.some(([n]) => n === 'update')
        ? { data: [{ id: ORG }] }
        : { data: { id: ORG } },
    );
    await new BrandingService(supabase).save(ORG, USER, { name: 'Club' });
    const update = calls.find(
      (c) => c.table === 'organizers' && has(c, 'update'),
    );
    expect(update && has(update, 'eq', 'id', ORG)).toBe(true);
  });
});

describe('public organiser page fields', () => {
  it('keeps https gallery links once and refuses the rest', () => {
    expect(
      brandingRow({
        tagline: ' Run <b> ',
        galleryUrls: ['https://a.com/1.jpg', ' ', 'https://a.com/1.jpg'],
      }),
    ).toEqual({ tagline: 'Run b', gallery_urls: ['https://a.com/1.jpg'] });
    expect(() => brandingRow({ galleryUrls: ['javascript:alert(1)'] })).toThrow(
      'Bad Request',
    );
    expect(() => brandingRow({ publicEmail: 'nope' })).toThrow();
    expect(brandingRow({ publicPhone: '' })).toEqual({ public_phone: null });
  });
});
