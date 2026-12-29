import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { RegistrationsAdminService } from './registrations-admin.service';

type Result = { data: unknown; error: unknown };
const ok = (data: unknown): Result => ({ data, error: null });
const EV = '22222222-2222-4222-8222-222222222222';

function mock(ticket: unknown, settings: unknown, online: unknown = []) {
  const results: Record<string, Result[]> = {
    tickets: [ok(ticket), ok({ order_id: 'ord' })],
    event_settings: [ok(settings)],
    payments: [ok(online)],
  };
  const inserts: unknown[] = [];
  const rpcs: string[] = [];
  const from = (table: string) => {
    const r = results[table]?.shift() ?? ok(null);
    const b: Record<string, unknown> = {
      then: (d: (x: Result) => unknown) => Promise.resolve(r).then(d),
    };
    for (const m of ['select', 'eq', 'in', 'limit', 'maybeSingle', 'insert'])
      b[m] = (...a: unknown[]) => {
        if (m === 'insert') inserts.push({ table, row: a[0] });
        return b;
      };
    return b;
  };
  const rpc = (name: string) => {
    rpcs.push(name);
    return Promise.resolve(ok(1));
  };
  return {
    service: new RegistrationsAdminService({
      client: { from, rpc },
    } as unknown as SupabaseService),
    inserts,
    rpcs,
  };
}
const ticket = (status: string, event_id = EV) => ({
  id: 't1',
  event_id,
  status,
  price_inr: 500,
  discount_inr: 0,
});

describe('mark paid', () => {
  it('confirms a pending ticket and writes an audit row', async () => {
    const m = mock(ticket('reserved'), null);
    await expect(m.service.markPaid('org', EV, 't1', 'user')).resolves.toEqual({
      ticketId: 't1',
      status: 'confirmed',
    });
    expect(m.rpcs).toContain('confirm_order_tickets');
    const audit = m.inserts.find(
      (x) => (x as { table: string }).table === 'organizer_audit_log',
    ) as { row: { action: string; entity_id: string } } | undefined;
    expect(audit?.row.action).toBe('registration.mark_paid');
    expect(audit?.row.entity_id).toBe('t1');
  });
  it('is refused (403) when offline payment is switched off', async () => {
    const m = mock(ticket('reserved'), { allow_offline_registration: false });
    await expect(
      m.service.markPaid('org', EV, 't1', 'user'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(m.rpcs).toHaveLength(0);
  });
  it('refuses an already paid or cancelled entry (409)', async () => {
    for (const s of ['confirmed', 'cancelled']) {
      await expect(
        mock(ticket(s), null).service.markPaid('org', EV, 't1', 'user'),
      ).rejects.toBeInstanceOf(ConflictException);
    }
  });
  it('refuses a booking that was already paid online (409)', async () => {
    const m = mock(ticket('reserved'), null, [{ id: 'p1' }]);
    await expect(
      m.service.markPaid('org', EV, 't1', 'user'),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(m.rpcs).toHaveLength(0);
  });
  it('treats another event as not found', async () => {
    await expect(
      mock(ticket('reserved', 'other'), null).service.markPaid(
        'org',
        EV,
        't1',
        'user',
      ),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
