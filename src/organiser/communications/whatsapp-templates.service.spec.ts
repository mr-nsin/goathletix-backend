import { BadRequestException, NotFoundException } from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { WhatsappTemplatesService } from './whatsapp-templates.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const ID = '33333333-3333-4333-8333-333333333333';

function fake(result: { data?: unknown; error?: unknown }) {
  const calls: [string, unknown[]][] = [];
  const target: Record<string, unknown> = {
    then: (done: (r: unknown) => unknown) =>
      Promise.resolve({ data: null, error: null, ...result }).then(done),
  };
  const self: unknown = new Proxy(target, {
    get(t, prop: string): unknown {
      if (prop in t) return t[prop];
      return (...args: unknown[]): unknown => {
        calls.push([prop, args]);
        return self;
      };
    },
  });
  const client = { from: () => self };
  return { svc: { client } as unknown as SupabaseService, calls };
}

describe('WhatsappTemplatesService', () => {
  it('list answers setup_needed when the table is missing', async () => {
    const { svc } = fake({ error: { code: '42P01', message: 'missing' } });
    await expect(new WhatsappTemplatesService(svc).list(ORG)).resolves.toEqual({
      data: [],
      setup_needed: true,
    });
  });

  it('create rejects a placeholder outside the allow-list before touching the database', async () => {
    const { svc, calls } = fake({});
    await expect(
      new WhatsappTemplatesService(svc).create(ORG, USER, {
        name: 'Welcome',
        body: 'Hello {{first_name}}',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(calls).toEqual([]);
  });

  it('create rejects an unknown placeholder in a button label', async () => {
    const { svc } = fake({});
    await expect(
      new WhatsappTemplatesService(svc).create(ORG, USER, {
        name: 'Welcome',
        body: 'Hello {{participant_name}}',
        buttons: [{ label: '{{nope}}' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('update and remove are filtered by organizer_id and 404 when nothing matches', async () => {
    const { svc, calls } = fake({ data: null });
    const s = new WhatsappTemplatesService(svc);
    await expect(
      s.update(ORG, USER, ID, { body: 'Hi {{bib}}' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(s.remove(ORG, USER, ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    const scoped = calls.filter(
      ([n, a]) => n === 'eq' && a[0] === 'organizer_id' && a[1] === ORG,
    );
    expect(scoped.length).toBe(2);
  });
});
