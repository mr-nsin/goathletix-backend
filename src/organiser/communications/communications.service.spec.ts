import {
  BadRequestException,
  ConflictException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import {
  CommunicationsService,
  maskRecipient,
  mergeMessage,
} from './communications.service';
import {
  BroadcastDto,
  NotificationLogQueryDto,
} from './dto/communications.dto';

type Result = { data: unknown; error: unknown; count?: number };
type Call = { table: string; method: string; args: unknown[] };

function supabaseWith(...results: Result[]) {
  const calls: Call[] = [];
  const from = (table: string) => {
    const result = results.shift() ?? { data: null, error: null };
    const builder: Record<string, unknown> = {
      then: (done: (r: Result) => unknown) =>
        Promise.resolve(result).then(done),
    };
    for (const method of [
      'select',
      'insert',
      'update',
      'eq',
      'in',
      'or',
      'gte',
      'lte',
      'range',
      'order',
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
  const supabase = { client: { from } } as unknown as SupabaseService;
  const argsOf = (table: string, method: string) =>
    calls
      .filter((c) => c.table === table && c.method === method)
      .map((c) => c.args);
  return { supabase, argsOf };
}

const ok = (data: unknown, count?: number): Result => ({
  data,
  error: null,
  count,
});
const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const EVENT = '44444444-4444-4444-8444-444444444444';
const BROADCAST = '66666666-6666-4666-8666-666666666666';

const ticket = (id: string, email: string | null, name = 'Asha Rao') => ({
  id,
  participant_id: `p-${id}`,
  attendee_name: name,
  attendee_email: null,
  attendee_phone: null,
  participants: { full_name: name, email, phone: null, user_id: null },
});

const dto = (over: Partial<BroadcastDto> = {}): BroadcastDto => ({
  channel: 'email',
  audience: 'registrants',
  body: 'Hi {first_name}, see you at {event}.',
  ...over,
});

describe('communications DTOs', () => {
  it('rejects an unknown channel, a body over 4000 and a bad date', async () => {
    const bad = plainToInstance(BroadcastDto, {
      channel: 'fax',
      audience: 'registrants',
      body: 'x'.repeat(4001),
      scheduledAt: 'tomorrow',
    });
    const props = (await validate(bad)).map((e) => e.property).sort();
    expect(props).toEqual(['body', 'channel', 'scheduledAt']);
  });

  it('accepts sms', async () => {
    const good = plainToInstance(BroadcastDto, {
      channel: 'sms',
      audience: 'checked_in',
      body: 'Hello',
    });
    expect(await validate(good)).toHaveLength(0);
  });

  it('turns reveal=true into a boolean and rejects a bad status', async () => {
    const q = plainToInstance(NotificationLogQueryDto, {
      reveal: 'true',
      status: 'weird',
    });
    expect(q.reveal).toBe(true);
    expect((await validate(q)).map((e) => e.property)).toEqual(['status']);
  });
});

describe('helpers', () => {
  it('masks emails and phone numbers', () => {
    expect(maskRecipient('asha@example.com')).toBe('a***@example.com');
    expect(maskRecipient('9876543210')).toBe('*******210');
  });

  it('merges fields', () => {
    expect(
      mergeMessage('Hi {first_name} at {event}', {
        name: 'Asha Rao',
        event: 'X',
      }),
    ).toBe('Hi Asha at X');
  });
});

describe('CommunicationsService', () => {
  it("404s on preview for another organiser's event", async () => {
    const { supabase, argsOf } = supabaseWith(ok(null));
    const service = new CommunicationsService(supabase);
    await expect(service.preview(ORG, EVENT, dto())).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(argsOf('tickets', 'select')).toEqual([]);
  });

  it('refuses a channel that event settings switched off', async () => {
    const { supabase } = supabaseWith(
      ok({ id: EVENT, event_name: 'City 10K' }),
      ok({ notify_email: true, notify_sms: false, notify_whatsapp: false }),
    );
    const service = new CommunicationsService(supabase);
    await expect(
      service.create(ORG, USER, EVENT, dto({ channel: 'sms' })),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects a scheduledAt in the past', async () => {
    const { supabase } = supabaseWith(ok({ id: EVENT, event_name: 'X' }));
    const service = new CommunicationsService(supabase);
    await expect(
      service.create(
        ORG,
        USER,
        EVENT,
        dto({ scheduledAt: '2020-01-01T00:00:00Z' }),
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('previews with masked samples, counting opt-outs and missing addresses', async () => {
    const { supabase } = supabaseWith(
      ok({ id: EVENT, event_name: 'City 10K' }),
      ok(null),
      ok([
        ticket('t1', 'asha@example.com'),
        ticket('t2', 'blocked@example.com'),
        ticket('t3', null),
      ]),
      ok([{ recipient_norm: 'blocked@example.com' }]),
    );
    const service = new CommunicationsService(supabase);
    const preview = await service.preview(ORG, EVENT, dto());
    expect(preview).toMatchObject({
      recipient_count: 1,
      skipped_count: 2,
      skipped_reasons: { no_address: 1, opted_out: 1 },
    });
    expect(preview.sample[0].recipient).toBe('a***@example.com');
    expect(preview.sample[0].body).toBe('Hi Asha, see you at City 10K.');
  });

  it('records a scheduled broadcast and queued/skipped log rows without sending', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: EVENT, event_name: 'City 10K' }),
      ok(null),
      ok([ticket('t1', 'asha@example.com'), ticket('t2', null)]),
      ok([]),
      ok({ id: BROADCAST }),
      ok(null),
      ok(null),
      ok({ id: BROADCAST, status: 'scheduled', event_id: EVENT }),
    );
    const service = new CommunicationsService(supabase);
    const result = await service.create(ORG, USER, EVENT, dto());
    expect(result.status).toBe('scheduled');
    const [broadcast] = argsOf('organizer_broadcasts', 'insert')[0] as [
      Record<string, unknown>,
    ];
    expect(broadcast).toMatchObject({
      organizer_id: ORG,
      status: 'scheduled',
      recipient_count: 1,
      skipped_count: 1,
    });
    const [rows] = argsOf('notification_log', 'insert')[0] as [
      { status: string; recipient: string }[],
    ];
    expect(rows.map((r) => r.status)).toEqual(['queued', 'skipped']);
    const [audit] = argsOf('organizer_audit_log', 'insert')[0] as [
      Record<string, unknown>,
    ];
    expect(JSON.stringify(audit)).not.toContain('asha@example.com');
  });

  it('404s on get and cancel for a broadcast of another organiser', async () => {
    const { supabase } = supabaseWith(ok(null), ok(null));
    const service = new CommunicationsService(supabase);
    await expect(service.get(ORG, BROADCAST)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.cancel(ORG, USER, BROADCAST)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('only cancels a scheduled broadcast', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: BROADCAST, status: 'sent', event_id: EVENT }),
    );
    const service = new CommunicationsService(supabase);
    await expect(service.cancel(ORG, USER, BROADCAST)).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(argsOf('organizer_broadcasts', 'update')).toEqual([]);
  });

  it('cancels a scheduled broadcast and releases its queued rows', async () => {
    const row = { id: BROADCAST, status: 'scheduled', event_id: EVENT };
    const { supabase, argsOf } = supabaseWith(
      ok(row),
      ok({ id: BROADCAST }),
      ok(null),
      ok(null),
      ok({ ...row, status: 'cancelled' }),
    );
    const service = new CommunicationsService(supabase);
    const result = await service.cancel(ORG, USER, BROADCAST);
    expect(result.status).toBe('cancelled');
    expect(argsOf('notification_log', 'update')[0][0]).toMatchObject({
      status: 'skipped',
    });
  });

  it('masks recipients in the log unless revealed', async () => {
    const { supabase } = supabaseWith(
      ok([{ id: 'l1', recipient: 'asha@example.com' }], 1),
    );
    const service = new CommunicationsService(supabase);
    const out = await service.log(ORG, USER, {});
    expect(out.data).toEqual([{ id: 'l1', recipient: 'a***@example.com' }]);
    expect(out.meta).toEqual({ total: 1, page: 1, limit: 50, totalPages: 1 });
  });

  describe('message log', () => {
    it('lists a persons messages without the address and flags unsubscribed skips', async () => {
      const { supabase, argsOf } = supabaseWith(
        ok({ id: EVENT, event_name: 'Run' }),
        ok(
          [
            {
              id: 'm1',
              kind: 'announcement',
              channel: 'email',
              status: 'skipped',
              error: 'opted_out',
              recipient: 'asha@example.com',
              body: 'x'.repeat(500),
            },
          ],
          1,
        ),
      );
      const out = await new CommunicationsService(supabase).messages(
        ORG,
        EVENT,
        { ticketId: 'tt', status: 'skipped_unsubscribed' },
      );
      expect(argsOf('notification_log', 'eq')).toEqual(
        expect.arrayContaining([
          ['organizer_id', ORG],
          ['event_id', EVENT],
          ['ticket_id', 'tt'],
          ['error', 'opted_out'],
        ]),
      );
      const row = out.data[0] as Record<string, unknown>;
      expect(row.display_status).toBe('skipped_unsubscribed');
      expect((row.body_preview as string).length).toBe(200);
      expect(row).not.toHaveProperty('recipient');
      expect(row).not.toHaveProperty('body');
      expect(out.setup_needed).toBe(false);
    });

    it('answers setup_needed when the log table is missing', async () => {
      const { supabase } = supabaseWith(ok({ id: EVENT, event_name: 'Run' }), {
        data: null,
        error: { code: '42P01', message: 'missing' },
      });
      const out = await new CommunicationsService(supabase).messages(
        ORG,
        EVENT,
        {},
      );
      expect(out).toMatchObject({ data: [], setup_needed: true });
    });

    it('404s for an event of another organiser', async () => {
      const { supabase } = supabaseWith(ok(null));
      await expect(
        new CommunicationsService(supabase).messages(ORG, EVENT, {}),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('summarises counts by status and channel', async () => {
      const { supabase } = supabaseWith(
        ok([
          { status: 'queued', channel: 'email', error: null },
          { status: 'queued', channel: 'whatsapp', error: null },
          { status: 'skipped', channel: 'email', error: 'opted_out' },
          { status: 'skipped', channel: 'email', error: 'no_address' },
        ]),
      );
      const out = await new CommunicationsService(supabase).messagesSummary(
        ORG,
        {},
      );
      expect(out.total).toBe(4);
      expect(out.by_status).toEqual({
        queued: 2,
        skipped_unsubscribed: 1,
        skipped: 1,
      });
      expect(out.by_channel).toEqual({ email: 3, whatsapp: 1 });
    });
  });

  describe('unsubscribe', () => {
    const saved = process.env.UNSUBSCRIBE_SECRET;
    afterEach(() => {
      if (saved === undefined) delete process.env.UNSUBSCRIBE_SECRET;
      else process.env.UNSUBSCRIBE_SECRET = saved;
    });

    it('fails when the secret is not configured', async () => {
      delete process.env.UNSUBSCRIBE_SECRET;
      const { supabase } = supabaseWith();
      const service = new CommunicationsService(supabase);
      await expect(service.unsubscribe('a.b')).rejects.toBeInstanceOf(
        InternalServerErrorException,
      );
    });

    it('rejects a forged token', async () => {
      process.env.UNSUBSCRIBE_SECRET = 'test-secret';
      const { supabase, argsOf } = supabaseWith();
      const service = new CommunicationsService(supabase);
      await expect(service.unsubscribe('abc.def')).rejects.toBeInstanceOf(
        NotFoundException,
      );
      expect(argsOf('message_opt_outs', 'insert')).toEqual([]);
    });

    it('records an opt-out for a signed token', async () => {
      process.env.UNSUBSCRIBE_SECRET = 'test-secret';
      const { supabase, argsOf } = supabaseWith(ok(null));
      const service = new CommunicationsService(supabase);
      const token = service.unsubscribeToken(ORG, 'email', 'Asha@Example.com');
      expect(await service.unsubscribe(token)).toEqual({
        unsubscribed: true,
        channel: 'email',
      });
      expect(argsOf('message_opt_outs', 'insert')[0][0]).toMatchObject({
        organizer_id: ORG,
        channel: 'email',
        recipient_norm: 'asha@example.com',
      });
    });
  });
});
