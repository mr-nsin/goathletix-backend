import { HttpException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { HelpRequestDto } from './help.dto';
import { HelpRequestsService, MAX_OPEN } from './help.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const DTO = {
  category: 'bug' as const,
  subject: 'Broken page',
  message: 'The page does not open.',
};

function build(result: Record<string, unknown>) {
  const calls: Array<[string, unknown[]]> = [];
  const proxy: object = new Proxy(
    {
      then: (done: (r: unknown) => unknown) =>
        Promise.resolve(result).then(done),
    },
    {
      get(t, op: string, self: object) {
        if (op in t) return (t as Record<string, unknown>)[op];
        return (...args: unknown[]) => {
          calls.push([op, args]);
          return self;
        };
      },
    },
  );
  const supabase = {
    client: { from: () => proxy },
  } as unknown as SupabaseService;
  return { service: new HelpRequestsService(supabase), calls };
}

describe('HelpRequestsService', () => {
  it('lists and writes only for the organiser in the route', async () => {
    const { service, calls } = build({ data: [], error: null, count: 0 });
    await service.list(ORG);
    await service.create(ORG, USER, DTO);
    expect(calls.filter((c) => c[0] === 'eq')).toEqual([
      ['eq', ['organizer_id', ORG]],
      ['eq', ['organizer_id', ORG]],
    ]);
    expect(calls.find((c) => c[0] === 'insert')?.[1][0]).toMatchObject({
      organizer_id: ORG,
      created_by: USER,
    });
  });

  it('says setup is needed before the SQL is applied', async () => {
    const { service } = build({
      data: null,
      error: { code: 'PGRST205', message: 'missing' },
    });
    await expect(service.list(ORG)).resolves.toEqual({
      requests: [],
      setup_needed: true,
    });
    await expect(service.create(ORG, USER, DTO)).rejects.toThrow('not set up');
  });

  it('caps unresolved requests', async () => {
    const { service, calls } = build({ error: null, count: MAX_OPEN });
    await expect(service.create(ORG, USER, DTO)).rejects.toBeInstanceOf(
      HttpException,
    );
    expect(calls.some((c) => c[0] === 'insert')).toBe(false);
  });

  it('validates the body after trimming', async () => {
    const bad = plainToInstance(HelpRequestDto, {
      category: 'x',
      subject: '  a ',
      message: '         short ',
    });
    expect((await validate(bad)).map((e) => e.property).sort()).toEqual([
      'category',
      'message',
      'subject',
    ]);
    expect(await validate(plainToInstance(HelpRequestDto, DTO))).toHaveLength(
      0,
    );
  });
});
