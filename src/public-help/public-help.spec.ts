import { HttpException } from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import {
  contactMatches,
  FindTicketService,
  NOT_FOUND,
  TRIES_PER_ID,
} from './find-ticket.service';
import { AskOrganiserService } from './questions.service';

type Answer = { data?: unknown; error?: { code?: string; message: string } };
function world(answers: Record<string, Answer>) {
  const calls: Array<{ table: string; op: string; args: unknown[] }> = [];
  const from = (table: string) => {
    const self: unknown = new Proxy(
      {},
      {
        get(_t, prop: string) {
          if (prop === 'then')
            return (done: (r: unknown) => unknown) =>
              Promise.resolve({
                data: null,
                error: null,
                ...answers[table],
              }).then(done);
          return (...args: unknown[]) => {
            calls.push({ table, op: prop, args });
            return self;
          };
        },
      },
    );
    return self;
  };
  return {
    supabase: { client: { from } } as unknown as SupabaseService,
    calls,
  };
}

const order = {
  id: 'o1',
  buyer_email: 'Asha@Example.com',
  buyer_phone: '+91 98765 43210',
};
const tickets = [
  {
    ticket_number: 'GA-261224-ABC123-1',
    qr_token: 'aa11',
    participants: { email: null, phone: null },
  },
  {
    ticket_number: 'GA-261224-ABC123-2',
    qr_token: 'bb22',
    participants: { email: 'ravi@example.com', phone: '9000000001' },
  },
];
const finder = () =>
  new FindTicketService(
    world({ orders: { data: order }, tickets: { data: tickets } }).supabase,
  );

async function failure(run: Promise<unknown>) {
  const e = await run.then(
    () => {
      throw new Error('should have failed');
    },
    (x: unknown) => x as HttpException,
  );
  return { status: e.getStatus(), body: e.getResponse() };
}

describe('find my ticket', () => {
  it('matches an email in any case or the last 10 digits of a mobile', () => {
    expect(contactMatches('asha@example.com', 'Asha@Example.com', null)).toBe(
      true,
    );
    expect(contactMatches('098765 43210', null, '+919876543210')).toBe(true);
    expect(contactMatches('43210', null, '+919876543210')).toBe(false);
    expect(contactMatches('', '', '')).toBe(false);
  });

  it('gives the buyer every ticket link and nothing else', async () => {
    await expect(
      finder().find('ga-261224-abc123', 'asha@example.com'),
    ).resolves.toEqual({ links: ['/t/aa11', '/t/bb22'] });
  });

  it('gives a participant only their own ticket', async () => {
    await expect(
      finder().find('GA-261224-ABC123', '9000000001'),
    ).resolves.toEqual({ links: ['/t/bb22'] });
  });

  it('answers every failure identically', async () => {
    const empty = new FindTicketService(world({}).supabase);
    const results = await Promise.all([
      failure(finder().find('GA-261224-ABC123', 'wrong@example.com')),
      failure(finder().find('GA-261224-ABC123-1', 'ravi@example.com')),
      failure(empty.find('GA-261224-ZZZ999', 'asha@example.com')),
      failure(finder().find('nonsense', 'asha@example.com')),
      failure(finder().find(undefined, { x: 1 })),
    ]);
    for (const r of results) expect(r).toEqual(results[0]);
    expect(results[0]).toMatchObject({
      status: 404,
      body: { message: NOT_FOUND },
    });
  });

  it('stops answering one booking ID after too many tries', async () => {
    const service = finder();
    await Promise.all(
      Array.from({ length: TRIES_PER_ID }, () =>
        service.find('GA-261224-ABC123', 'no@example.com').catch(() => null),
      ),
    );
    await expect(
      failure(service.find('GA-261224-ABC123', 'asha@example.com')),
    ).resolves.toMatchObject({ status: 404 });
  });
});

describe('ask the organiser', () => {
  const dto = { name: 'Asha', email: 'A@x.com', message: 'Is parking there?' };

  it('stores the question and echoes nothing', async () => {
    const w = world({ events: { data: { organizer_id: 'org' } } });
    const out = await new AskOrganiserService(w.supabase).ask('e1', dto);
    expect(out).toEqual({ received: true });
    const insert = w.calls.find((c) => c.op === 'insert');
    expect(insert?.args[0]).toMatchObject({
      organizer_id: 'org',
      email: 'a@x.com',
    });
  });

  it('keeps nothing when the hidden field is filled', async () => {
    const w = world({});
    await new AskOrganiserService(w.supabase).ask('e1', {
      ...dto,
      website: 'x',
    });
    expect(w.calls).toHaveLength(0);
  });

  it('refuses an event that is not open to the public', async () => {
    const s = new AskOrganiserService(world({}).supabase);
    await expect(failure(s.ask('e1', dto))).resolves.toMatchObject({
      status: 404,
    });
  });

  it('says it is not set up before the SQL is applied', async () => {
    const w = world({
      events: { data: { organizer_id: 'org' } },
      organiser_questions: { error: { code: 'PGRST205', message: 'none' } },
    });
    await expect(
      failure(new AskOrganiserService(w.supabase).ask('e1', dto)),
    ).resolves.toMatchObject({ status: 503 });
  });
});
