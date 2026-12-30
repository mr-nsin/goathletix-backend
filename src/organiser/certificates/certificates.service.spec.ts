import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { CertificatesService } from './certificates.service';
import {
  CreateCertificateTemplateDto,
  IssueCertificatesDto,
} from './dto/certificate.dto';

type Result = { data: unknown; error: unknown };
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
      'delete',
      'eq',
      'in',
      'not',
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

const ok = (data: unknown): Result => ({ data, error: null });
const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const TEMPLATE = '33333333-3333-4333-8333-333333333333';
const EVENT = '44444444-4444-4444-8444-444444444444';
const T1 = '55555555-5555-4555-8555-555555555555';

const template = (over: Record<string, unknown> = {}) => ({
  id: TEMPLATE,
  kind: 'finisher',
  is_active: true,
  applies_to_all_events: true,
  ...over,
});

describe('certificate DTOs', () => {
  it('rejects a bad colour, an inline image and a short body', async () => {
    const dto = plainToInstance(CreateCertificateTemplateDto, {
      name: 'Finisher',
      kind: 'finisher',
      title: 'Certificate',
      body: 'too short',
      signatoryName: 'R. Rao',
      accent: 'red',
      logoPath: 'data:image/png;base64,AAAA',
    });
    const props = (await validate(dto)).map((e) => e.property).sort();
    expect(props).toEqual(['accent', 'body', 'logoPath']);
  });

  it('rejects an unknown kind', async () => {
    const dto = plainToInstance(CreateCertificateTemplateDto, {
      name: 'Finisher',
      kind: 'gold',
      title: 'Certificate',
      body: 'Awarded to {name} for {event}.',
      signatoryName: 'R. Rao',
    });
    expect((await validate(dto)).map((e) => e.property)).toEqual(['kind']);
  });

  it('needs a template id', async () => {
    const errors = await validate(plainToInstance(IssueCertificatesDto, {}));
    expect(errors.map((e) => e.property)).toEqual(['templateId']);
  });
});

describe('CertificatesService', () => {
  it("404s when the event is not this organiser's", async () => {
    const { supabase, argsOf } = supabaseWith(ok(null));
    const service = new CertificatesService(supabase);
    await expect(
      service.issue(ORG, USER, EVENT, {
        templateId: TEMPLATE,
        allFinishers: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(argsOf('certificate_issues', 'insert')).toEqual([]);
  });

  it("404s when the template is not this organiser's", async () => {
    const { supabase, argsOf } = supabaseWith(ok({ id: EVENT }), ok(null));
    const service = new CertificatesService(supabase);
    await expect(
      service.issue(ORG, USER, EVENT, {
        templateId: TEMPLATE,
        allFinishers: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(argsOf('certificate_templates', 'eq')).toContainEqual([
      'organizer_id',
      ORG,
    ]);
  });

  it('refuses ticketIds together with allFinishers', async () => {
    const { supabase } = supabaseWith();
    const service = new CertificatesService(supabase);
    await expect(
      service.issue(ORG, USER, EVENT, {
        templateId: TEMPLATE,
        ticketIds: [T1],
        allFinishers: true,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('issues to finishers and skips tickets that already have one', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: EVENT }),
      ok(template()),
      ok([
        { id: T1, participant_id: 'p1', status: 'checked_in' },
        { id: 'T2', participant_id: 'p2', status: 'checked_in' },
      ]),
      ok(null), // event settings: winner verification is off
      ok([{ ticket_id: 'T2' }]),
      ok([{ id: 'c1', ticket_id: T1, verification_code: 'a'.repeat(18) }]),
      ok(null),
    );
    const service = new CertificatesService(supabase);
    const result = await service.issue(ORG, USER, EVENT, {
      templateId: TEMPLATE,
      allFinishers: true,
    });
    expect(result).toMatchObject({ issued: 1, already_issued: 1 });
    const [rows] = argsOf('certificate_issues', 'insert')[0] as [
      Record<string, unknown>[],
    ];
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ ticket_id: T1, issued_by: USER });
  });

  it('refuses to certify an unverified result while verification is on', async () => {
    const { supabase, argsOf } = supabaseWith(
      ok({ id: EVENT }),
      ok(template()),
      ok([{ id: T1, participant_id: 'p1', status: 'checked_in' }]),
      ok({ verify_winners: true }),
      ok([]),
    );
    const service = new CertificatesService(supabase);
    await expect(
      service.issue(ORG, USER, EVENT, {
        templateId: TEMPLATE,
        ticketIds: [T1],
      }),
    ).rejects.toThrow('Verify the results first');
    expect(argsOf('certificate_issues', 'insert')).toEqual([]);
  });

  it('only issues finisher certificates to checked-in tickets', async () => {
    const { supabase } = supabaseWith(
      ok({ id: EVENT }),
      ok(template()),
      ok([{ id: T1, participant_id: 'p1', status: 'confirmed' }]),
    );
    const service = new CertificatesService(supabase);
    await expect(
      service.issue(ORG, USER, EVENT, {
        templateId: TEMPLATE,
        ticketIds: [T1],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('verify rejects malformed codes without querying', async () => {
    const { supabase, argsOf } = supabaseWith();
    const service = new CertificatesService(supabase);
    await expect(service.verify('abc')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(argsOf('certificate_issues', 'select')).toEqual([]);
  });

  it('verify returns name, event and date only', async () => {
    const { supabase } = supabaseWith(
      ok({
        issued_at: '2026-12-15T00:00:00Z',
        status: 'issued',
        participants: { full_name: 'Asha Rao' },
        events: { event_name: 'City 10K' },
      }),
    );
    const service = new CertificatesService(supabase);
    expect(await service.verify('a'.repeat(18))).toEqual({
      valid: true,
      name: 'Asha Rao',
      event: 'City 10K',
      issued_at: '2026-12-15T00:00:00Z',
    });
  });

  it('verify hides revoked certificates', async () => {
    const { supabase } = supabaseWith(
      ok({
        issued_at: 'x',
        status: 'revoked',
        participants: null,
        events: null,
      }),
    );
    const service = new CertificatesService(supabase);
    await expect(service.verify('b'.repeat(18))).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
