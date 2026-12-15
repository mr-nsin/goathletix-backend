import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { CouponExtrasService, maskEmail } from './coupon-extras.service';
import {
  CancelTicketDto,
  DecideChangeDto,
  ValidateCouponDto,
} from './dto/registrations-admin.dto';
import { RegistrationsAdminService } from './registrations-admin.service';

type Result = { data: unknown; error: unknown; count?: number };
type Call = { table: string; method: string; args: unknown[] };

function supabaseWith(results: Result[], rpcResult: Result = ok(null)) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? ok(null);
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'eq',
      'in',
      'or',
      'order',
      'range',
      'single',
      'maybeSingle',
    ]) {
      builder[method] = (...args: unknown[]) => {
        calls.push({ table, method, args });
        return builder;
      };
    }
    return builder;
  };
  const rpc = (name: string, args: unknown) => {
    calls.push({ table: 'rpc', method: name, args: [args] });
    return Promise.resolve(rpcResult);
  };
  return {
    supabase: { client: { from, rpc } } as unknown as SupabaseService,
    calls,
  };
}

const ok = (data: unknown, count?: number): Result => ({
  data,
  error: null,
  count,
});

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const TICKET = '33333333-3333-4333-8333-333333333333';
const EVENT = '44444444-4444-4444-8444-444444444444';
const ticketRow = {
  id: TICKET,
  event_id: EVENT,
  status: 'confirmed',
  price_inr: 1000,
  discount_inr: 0,
};

describe('RegistrationsAdminService', () => {
  it('returns 404 for a ticket that is not in the organiser', async () => {
    const { supabase, calls } = supabaseWith([ok(null)]);
    await expect(
      new RegistrationsAdminService(supabase).cancel(ORG, TICKET, USER, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.some((c) => c.table === 'rpc')).toBe(false);
    expect(
      calls.find(
        (c) => c.method === 'eq' && c.args[0] === 'events.organizer_id',
      )?.args[1],
    ).toBe(ORG);
  });

  it('cancels through the RPC and writes an audit row', async () => {
    const { supabase, calls } = supabaseWith(
      [ok(ticketRow), ok(null)],
      ok('c1'),
    );
    const result = await new RegistrationsAdminService(supabase).cancel(
      ORG,
      TICKET,
      USER,
      { reason: 'injury', refundInr: 500, markRefunded: true },
    );
    expect(result).toEqual({ cancellationId: 'c1' });
    expect(
      calls.find((c) => c.method === 'cancel_registration')?.args[0],
    ).toEqual({
      p_ticket: TICKET,
      p_by: 'organizer',
      p_user: USER,
      p_reason: 'injury',
      p_refund_inr: 500,
      p_refund_note: null,
      p_mark_refunded: true,
    });
    expect(calls.some((c) => c.table === 'organizer_audit_log')).toBe(true);
  });

  it('refuses a refund larger than the amount paid', async () => {
    const { supabase } = supabaseWith([ok(ticketRow)]);
    await expect(
      new RegistrationsAdminService(supabase).cancel(ORG, TICKET, USER, {
        refundInr: 1001,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('maps a not-cancellable ticket to 409', async () => {
    const { supabase } = supabaseWith([ok(ticketRow)], {
      data: null,
      error: { message: 'TICKET_NOT_CANCELLABLE:cancelled' },
    });
    await expect(
      new RegistrationsAdminService(supabase).cancel(ORG, TICKET, USER, {}),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('returns 404 when the event is not the organiser’s', async () => {
    const { supabase } = supabaseWith([ok(null)]);
    await expect(
      new RegistrationsAdminService(supabase).listChangeRequests(
        ORG,
        EVENT,
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('lists change requests in the paged envelope', async () => {
    const { supabase } = supabaseWith([
      ok({ id: EVENT }),
      ok([{ id: 'r' }], 41),
    ]);
    const result = await new RegistrationsAdminService(
      supabase,
    ).listChangeRequests(ORG, EVENT, { status: 'pending', limit: 20 });
    expect(result.meta).toEqual({
      total: 41,
      page: 1,
      limit: 20,
      totalPages: 3,
    });
  });

  it('returns 404 when a change request belongs to another organiser', async () => {
    const { supabase, calls } = supabaseWith([ok(null)]);
    await expect(
      new RegistrationsAdminService(supabase).decide(ORG, TICKET, USER, {
        approve: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.some((c) => c.table === 'rpc')).toBe(false);
  });

  it('refuses a holder who does not own the ticket', async () => {
    const { supabase, calls } = supabaseWith([ok(null)]);
    await expect(
      new RegistrationsAdminService(supabase).requestCancellation(
        USER,
        TICKET,
        {},
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.some((c) => c.method === 'insert')).toBe(false);
  });

  it('records a holder cancellation request', async () => {
    const { supabase, calls } = supabaseWith([
      ok({
        id: TICKET,
        event_id: EVENT,
        order_id: 'o1',
        participant_id: 'p1',
        status: 'confirmed',
      }),
      ok({ id: 'req1' }),
    ]);
    const result = await new RegistrationsAdminService(
      supabase,
    ).requestCancellation(USER, TICKET, { reason: 'cannot attend' });
    expect(result).toEqual({ id: 'req1' });
    const insert = calls.find((c) => c.method === 'insert');
    expect(insert?.args[0]).toMatchObject({
      requested_by: 'participant',
      requested_by_user: USER,
      status: 'requested',
    });
  });
});

describe('CouponExtrasService', () => {
  it('returns 404 for a coupon outside the organiser', async () => {
    const { supabase } = supabaseWith([ok(null)]);
    await expect(
      new CouponExtrasService(supabase).redemptions(ORG, TICKET, {}),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('masks the buyer email in redemptions', async () => {
    const { supabase } = supabaseWith([
      ok({ id: TICKET }),
      ok(
        [
          {
            order_id: 'o1',
            amount_inr: 100,
            redeemed_at: '2026-12-01',
            orders: { order_number: 'GA-1' },
          },
        ],
        1,
      ),
      ok([{ order_id: 'o1', attendee_email: 'jane.doe@example.com' }]),
    ]);
    const result = await new CouponExtrasService(supabase).redemptions(
      ORG,
      TICKET,
      {},
    );
    expect(result.data[0].buyerEmail).toBe('j***@e***.com');
    expect(JSON.stringify(result)).not.toContain('jane');
    expect(result.meta.totalPages).toBe(1);
  });

  it('validates a code through resolve_coupon for the event', async () => {
    const { supabase, calls } = supabaseWith(
      [
        ok({
          discount_type: 'percent',
          discount_value: 10,
          usage_limit: null,
          used_count: 0,
          ends_at: null,
          is_active: true,
        }),
      ],
      ok('coupon-1'),
    );
    const result = await new CouponExtrasService(supabase).validate(
      EVENT,
      'WELCOME',
    );
    expect(result).toEqual({
      valid: true,
      discountType: 'percent',
      discountValue: 10,
    });
    expect(calls.find((c) => c.method === 'resolve_coupon')?.args[0]).toEqual({
      p_event: EVENT,
      p_code: 'WELCOME',
    });
  });

  it('answers valid:false for unknown, inactive or used-up codes', async () => {
    const unknown = supabaseWith([], ok(null));
    expect(
      await new CouponExtrasService(unknown.supabase).validate(EVENT, 'X'),
    ).toEqual({
      valid: false,
    });
    const used = supabaseWith(
      [
        ok({
          discount_type: 'flat',
          discount_value: 50,
          usage_limit: 1,
          used_count: 1,
          ends_at: null,
          is_active: true,
        }),
      ],
      ok('c'),
    );
    expect(
      await new CouponExtrasService(used.supabase).validate(EVENT, 'X'),
    ).toEqual({
      valid: false,
    });
  });
});

describe('registrations-admin DTOs', () => {
  it('rejects a negative refund and a missing approve flag', async () => {
    expect(
      await validate(plainToInstance(CancelTicketDto, { refundInr: -5 })),
    ).toHaveLength(1);
    expect(await validate(plainToInstance(DecideChangeDto, {}))).toHaveLength(
      1,
    );
  });

  it('upper-cases a coupon code', () => {
    expect(
      plainToInstance(ValidateCouponDto, { code: ' welcome10 ' }).code,
    ).toBe('WELCOME10');
  });

  it('masks emails', () => {
    expect(maskEmail('a@b.in')).toBe('a***@b***.in');
    expect(maskEmail(null)).toBeNull();
  });
});
