import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { HolderTicketsService, categoryFull } from './holder-tickets.service';
import { RegistrationsAdminService } from './registrations-admin.service';

type Result = { data: unknown; error: unknown };
const ok = (data: unknown): Result => ({ data, error: null });

/** A supabase double: each from(table) call takes the next canned result for that table. */
function db(script: Record<string, Result[]>) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const result = script[table]?.shift() ?? ok(null);
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    const proxy: unknown = new Proxy(builder, {
      get(t, prop: string) {
        if (prop in t) return t[prop];
        return (...args: unknown[]) => {
          calls.push({ table, method: prop, args });
          return proxy;
        };
      },
    });
    return proxy;
  };
  return {
    supabase: {
      client: { from, rpc: jest.fn() },
    } as unknown as SupabaseService,
    calls,
  };
}

const ORG = '11111111-1111-4111-8111-111111111111';
const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TICKET = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const FROM = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const TO = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const USER = '22222222-2222-4222-8222-222222222222';

const ticket = (over: Record<string, unknown> = {}) => ({
  id: TICKET,
  event_id: EVT,
  category_id: FROM,
  status: 'confirmed',
  price_inr: 500,
  discount_inr: 0,
  ...over,
});
const type = (
  id: string,
  label: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  label,
  price_inr: 800,
  capacity: 10,
  slots_taken: 2,
  is_sold_out: false,
  ...over,
});

describe('RegistrationsAdminService.moveTicketType', () => {
  it('moves the entry, keeps the price, and audits the price difference', async () => {
    const { supabase, calls } = db({
      tickets: [ok(ticket()), ok(null)],
      event_categories: [
        ok([type(FROM, '5K', { price_inr: 500 }), type(TO, '10K')]),
      ],
      organizer_audit_log: [ok(null)],
    });
    const res = await new RegistrationsAdminService(supabase).moveTicketType(
      ORG,
      EVT,
      TICKET,
      USER,
      { toCategoryId: TO, note: 'Asked at the desk' },
    );
    expect(res).toMatchObject({ toCategoryId: TO, priceDifferenceInr: 300 });
    const update = calls.find((c) => c.method === 'update');
    expect(update?.args[0]).toEqual({ category_id: TO, wave_id: null });
    const audit = calls.find((c) => c.method === 'insert');
    const row = audit?.args[0] as Record<string, unknown>;
    expect(row.action).toBe('registration.move_ticket_type');
    expect(String(row.summary)).toContain(
      'participant owes the organiser Rs 300',
    );
    expect((row.changes as Record<string, unknown>).priceDifferenceInr).toBe(
      300,
    );
  });

  it('refuses a ticket from another event with 404', async () => {
    const { supabase } = db({ tickets: [ok(ticket({ event_id: TO }))] });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: TO },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('refuses a cancelled ticket with 409', async () => {
    const { supabase } = db({ tickets: [ok(ticket({ status: 'cancelled' }))] });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: TO },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses the same ticket type with 400', async () => {
    const { supabase } = db({ tickets: [ok(ticket())] });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: FROM },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a ticket type of another event with 400', async () => {
    const { supabase } = db({
      tickets: [ok(ticket())],
      event_categories: [ok([type(FROM, '5K')])],
    });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: TO },
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses a full ticket type with 409 and writes nothing', async () => {
    const { supabase, calls } = db({
      tickets: [ok(ticket())],
      event_categories: [
        ok([
          type(FROM, '5K'),
          type(TO, '10K', { capacity: 2, slots_taken: 2 }),
        ]),
      ],
    });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: TO },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(calls.some((c) => c.method === 'update')).toBe(false);
  });

  it('maps a database sold-out refusal to 409', async () => {
    const { supabase } = db({
      tickets: [
        ok(ticket()),
        { data: null, error: { message: 'Ticket type x is sold out' } },
      ],
      event_categories: [ok([type(FROM, '5K'), type(TO, '10K')])],
    });
    await expect(
      new RegistrationsAdminService(supabase).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        { toCategoryId: TO },
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('RegistrationsAdminService change requests', () => {
  it('adds the target ticket type name and price to change requests', async () => {
    const { supabase } = db({
      events: [ok({ id: EVT })],
      registration_change_requests: [
        ok([
          { id: 'r1', to_category_id: TO },
          { id: 'r2', to_category_id: null },
        ]),
      ],
      event_categories: [ok([{ id: TO, label: '10K', price_inr: 800 }])],
    });
    const res = await new RegistrationsAdminService(
      supabase,
    ).listChangeRequests(ORG, EVT, {});
    expect(res.data[0].to_ticket_type).toEqual({
      label: '10K',
      price_inr: 800,
    });
    expect(res.data[1].to_ticket_type).toBeNull();
  });

  it('refuses a ticket type request when the organiser closed changes', async () => {
    const { supabase } = db({
      tickets: [
        ok({
          id: TICKET,
          event_id: EVT,
          order_id: 'o',
          participant_id: 'p',
          status: 'confirmed',
        }),
      ],
      event_settings: [
        ok({ participants_can_edit: false, edit_locked_at: null }),
      ],
    });
    await expect(
      new RegistrationsAdminService(supabase).requestChange(USER, TICKET, {
        kind: 'ticket_type',
        toValue: '10K',
        toCategoryId: TO,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('refuses a request for a full ticket type', async () => {
    const { supabase } = db({
      tickets: [
        ok({
          id: TICKET,
          event_id: EVT,
          order_id: 'o',
          participant_id: 'p',
          status: 'confirmed',
        }),
      ],
      event_settings: [ok(null)],
      event_categories: [
        ok({ id: TO }),
        ok({ capacity: 5, slots_taken: 5, is_sold_out: false }),
      ],
    });
    await expect(
      new RegistrationsAdminService(supabase).requestChange(USER, TICKET, {
        kind: 'ticket_type',
        toValue: '10K',
        toCategoryId: TO,
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });
});

describe('HolderTicketsService', () => {
  const row = {
    id: TICKET,
    event_id: EVT,
    order_id: 'o',
    category_id: FROM,
    status: 'confirmed',
    price_inr: 500,
    discount_inr: 0,
    fee_inr: 0,
    qr_token: 'abc123',
    bib_number: null,
    attendee_name: 'Asha',
    checked_in_at: null,
    created_at: '2026-12-01T00:00:00Z',
    event: {
      id: EVT,
      event_name: 'City Games',
      event_date: '2027-02-01',
      status: 'postponed',
      original_start_date: '2027-01-10',
    },
    category: { id: FROM, label: '5K', price_inr: 500 },
  };

  it('lists my tickets with a QR payload, scoped to me', async () => {
    const { supabase, calls } = db({ tickets: [ok([row])] });
    const res = await new HolderTicketsService(supabase).list(USER);
    expect(res.data[0]).toMatchObject({
      id: TICKET,
      qr_payload: 'GA1.abc123',
      event: {
        name: 'City Games',
        date: '2027-02-01',
        original_date: '2027-01-10',
        status: 'postponed',
      },
    });
    expect(String(calls.find((c) => c.method === 'or')?.args[0])).toContain(
      USER,
    );
  });

  it('hides the QR payload on a cancelled ticket', async () => {
    const { supabase } = db({
      tickets: [ok([{ ...row, status: 'cancelled' }])],
    });
    const res = await new HolderTicketsService(supabase).list(USER);
    expect(res.data[0].qr_payload).toBeNull();
  });

  it('returns 404 for someone else’s ticket', async () => {
    const { supabase } = db({ tickets: [ok(null)] });
    await expect(
      new HolderTicketsService(supabase).detail(USER, TICKET),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('returns ticket types with price difference and full state, the policy, and requests', async () => {
    const { supabase } = db({
      tickets: [ok(row)],
      event_categories: [
        ok([
          type(FROM, '5K', { price_inr: 500 }),
          type(TO, '10K', { capacity: 1, slots_taken: 1 }),
        ]),
        ok([{ id: TO, label: '10K', price_inr: 800 }]),
      ],
      event_settings: [
        ok({
          participants_can_edit: true,
          edit_locked_at: '2020-01-01T00:00:00Z',
          allow_cancellation: true,
        }),
      ],
      registration_change_requests: [
        ok([
          {
            id: 'r1',
            kind: 'ticket_type',
            to_category_id: TO,
            status: 'rejected',
            decision_note: 'Sorry',
            created_at: '2026-12-02T00:00:00Z',
          },
        ]),
      ],
      registration_cancellations: [ok([])],
    });
    const res = await new HolderTicketsService(supabase).detail(USER, TICKET);
    expect(res.ticket_types).toEqual([
      expect.objectContaining({
        id: FROM,
        current: true,
        full: false,
        price_difference_inr: 0,
      }),
      expect.objectContaining({
        id: TO,
        current: false,
        full: true,
        price_difference_inr: 300,
      }),
    ]);
    expect(res.policy).toMatchObject({
      can_request_changes: false,
      allow_cancellation: true,
      event_disrupted: true,
    });
    expect(res.requests[0]).toMatchObject({
      type: 'change',
      status: 'rejected',
      decision_note: 'Sorry',
      to_ticket_type: { label: '10K' },
    });
  });

  const extras = {
    event_categories: [ok([])],
    event_settings: [ok(null)],
    registration_change_requests: [ok([])],
    registration_cancellations: [ok([])],
  };
  const design = { accent: '#112233', theme: 'dark', fields: ['name'] };
  const issue = {
    id: 'i1',
    verification_code: 'abc123',
    issued_at: '2027-02-02T00:00:00Z',
    position: 1,
    result_text: '42:10',
    template: { kind: 'finisher', title: 'Finisher' },
  };

  it('returns my issued certificates and the saved ticket design', async () => {
    const { supabase, calls } = db({
      ...structuredClone(extras),
      tickets: [ok(row)],
      certificate_issues: [ok([issue])],
      event_ticket_designs: [ok(design)],
    });
    const res = await new HolderTicketsService(supabase).detail(USER, TICKET);
    expect(res.certificates).toEqual([issue]);
    expect(res.ticket_design).toEqual(design);
    expect(
      calls.filter((c) => c.table === 'certificate_issues').map((c) => c.args),
    ).toEqual(
      expect.arrayContaining([
        ['ticket_id', TICKET],
        ['status', 'issued'],
      ]),
    );
  });

  it('gives no certificate on a cancelled ticket, and none when the tables are missing', async () => {
    const cancelled = db({
      ...structuredClone(extras),
      tickets: [ok({ ...row, status: 'cancelled' })],
      certificate_issues: [ok([issue])],
    });
    const res = await new HolderTicketsService(cancelled.supabase).detail(
      USER,
      TICKET,
    );
    expect(res.certificates).toEqual([]);

    const missing = { data: null, error: { code: '42P01', message: 'x' } };
    const bare = db({
      ...structuredClone(extras),
      tickets: [ok(row)],
      certificate_issues: [missing],
      event_ticket_designs: [missing],
    });
    const out = await new HolderTicketsService(bare.supabase).detail(
      USER,
      TICKET,
    );
    expect(out.certificates).toEqual([]);
    expect(out.ticket_design).toBeNull();
  });

  it('categoryFull respects the sold out switch and capacity', () => {
    expect(
      categoryFull({ capacity: null, slots_taken: 9, is_sold_out: false }),
    ).toBe(false);
    expect(
      categoryFull({ capacity: 3, slots_taken: 3, is_sold_out: false }),
    ).toBe(true);
    expect(
      categoryFull({ capacity: 30, slots_taken: 3, is_sold_out: true }),
    ).toBe(true);
  });
});
