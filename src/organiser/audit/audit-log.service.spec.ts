import { BadRequestException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { AuditLogService, maskPersonalData } from './audit-log.service';
import { AuditLogQueryDto } from './dto/audit-query.dto';

const ORG = '11111111-1111-4111-8111-111111111111';

function build(result: { data: unknown; error: unknown; count?: number }) {
  const calls: Array<[string, unknown[]]> = [];
  const builder: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) => Promise.resolve(result).then(done),
  };
  for (const m of ['select', 'eq', 'like', 'gte', 'lte', 'order', 'range']) {
    builder[m] = (...args: unknown[]) => {
      calls.push([m, args]);
      return builder;
    };
  }
  const supabase = {
    client: { from: () => builder },
  } as unknown as SupabaseService;
  return { service: new AuditLogService(supabase), calls };
}

describe('AuditLogService', () => {
  it('pages newest first, scoped to the organiser, and masks contact details', async () => {
    const { service, calls } = build({
      data: [
        {
          id: 1,
          summary: 'mail a@b.com',
          changes: { note: 'call +91 98765 43210', n: 3 },
        },
      ],
      error: null,
      count: 120,
    });
    const out = await service.list(ORG, { page: 2, limit: 50 });
    expect(calls).toContainEqual(['eq', ['organizer_id', ORG]]);
    expect(calls).toContainEqual([
      'order',
      ['created_at', { ascending: false }],
    ]);
    expect(calls).toContainEqual(['range', [50, 99]]);
    expect(out.meta).toEqual({ total: 120, page: 2, limit: 50, totalPages: 3 });
    expect(out.data[0].summary).toBe('mail [email]');
    expect(out.data[0].changes).toEqual({ note: 'call [phone]', n: 3 });
  });

  it('applies filters', async () => {
    const { service, calls } = build({ data: [], error: null, count: 0 });
    await service.list(ORG, {
      eventId: 'e',
      actorId: 'a',
      action: 'coupon',
      from: '2026-01-01',
      to: '2026-02-01',
    });
    const names = calls.map((c) => c[0]);
    expect(names).toEqual(expect.arrayContaining(['like', 'gte', 'lte']));
    expect(calls).toContainEqual(['like', ['action', 'coupon%']]);
  });

  it('filters one record history by entityId', async () => {
    const { service, calls } = build({ data: [], error: null, count: 0 });
    await service.list(ORG, { entityId: 'ticket-1' });
    expect(calls).toContainEqual(['eq', ['organizer_id', ORG]]);
    expect(calls).toContainEqual(['eq', ['entity_id', 'ticket-1']]);
  });

  it('rejects an inverted date range and surfaces db errors as 500', async () => {
    const { service } = build({ data: null, error: { message: 'x' } });
    await expect(
      service.list(ORG, { from: '2026-02-01', to: '2026-01-01' }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.list(ORG, {})).rejects.toThrow(
      'Could not load the audit log',
    );
  });

  it('maskPersonalData recurses', () => {
    expect(maskPersonalData({ a: ['x@y.io'] })).toEqual({ a: ['[email]'] });
  });

  it('validates the query DTO (limit max 100, action shape, uuid)', async () => {
    const bad = plainToInstance(AuditLogQueryDto, {
      limit: '101',
      action: "x'; drop",
      eventId: 'nope',
    });
    const errors = await validate(bad);
    expect(errors.map((e) => e.property).sort()).toEqual([
      'action',
      'eventId',
      'limit',
    ]);
    const good = plainToInstance(AuditLogQueryDto, {
      limit: '100',
      action: 'coupon.cr',
    });
    expect(await validate(good)).toHaveLength(0);
  });
});
