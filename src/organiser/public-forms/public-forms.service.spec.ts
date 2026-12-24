import { BadRequestException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { FormReplyDto } from './public-forms.dto';
import {
  makeSlug,
  PublicFormsService,
  replyProblem,
} from './public-forms.service';

const ORG_A = '11111111-1111-1111-1111-111111111111';
const EVENT_OF_B = '22222222-2222-2222-2222-222222222222';
const FORM_OF_B = '33333333-3333-3333-3333-333333333333';

type Result = { data?: unknown; error?: { code?: string; message: string } };

function fake(tables: Record<string, Result> = {}) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const result = tables[table] ?? { data: null };
    const answer = { data: result.data ?? null, error: result.error ?? null };
    const builder: unknown = new Proxy(
      {},
      {
        get(_t, method: string) {
          if (method === 'then')
            return (resolve: (v: unknown) => void) => resolve(answer);
          return (...args: unknown[]) => {
            calls.push({ table, method, args });
            return builder;
          };
        },
      },
    );
    return builder;
  };
  const svc = new PublicFormsService({
    client: { from },
  } as unknown as SupabaseService);
  return { svc, calls };
}

const open = (kind: string) => ({
  data: {
    id: FORM_OF_B,
    organizer_id: ORG_A,
    event_id: null,
    kind,
    slug: 'club-volunteer-abc123',
    is_enabled: true,
    intro: null,
  },
});

describe('public forms tenant isolation', () => {
  it('PublicFormsController.save refuses an event owned by someone else', async () => {
    const { svc, calls } = fake();
    await expect(
      svc.save(ORG_A, 'u', {
        kind: 'volunteer',
        eventId: EVENT_OF_B,
        isEnabled: true,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.every((c) => c.table === 'events')).toBe(true);
  });

  it.each([
    [
      'PublicFormsController.replies',
      (s: PublicFormsService) => s.replies(ORG_A, FORM_OF_B),
    ],
    [
      'PublicFormsController.exportReplies',
      (s: PublicFormsService) => s.exportReplies(ORG_A, 'u', FORM_OF_B),
    ],
  ])('%s refuses a form owned by someone else', async (_n, run) => {
    const { svc, calls } = fake();
    await expect(run(svc)).rejects.toBeInstanceOf(NotFoundException);
    expect(calls.some((c) => c.table === 'organiser_form_replies')).toBe(false);
  });
});

describe('public form replies', () => {
  it('asks for the fields each kind needs', () => {
    expect(replyProblem('volunteer', { name: 'A' })).toBe('Enter your email');
    expect(replyProblem('volunteer', { name: 'A', email: 'a@b.co' })).toMatch(
      /agree/,
    );
    expect(
      replyProblem('sponsor', { name: 'A', email: 'a@b.co', consent: true }),
    ).toBe('Enter your company name');
    expect(replyProblem('feedback', {})).toMatch(/rating/);
    expect(replyProblem('feedback', { rating: 8 })).toBeNull();
  });

  it('stores a reply and returns nothing the person typed', async () => {
    const { svc, calls } = fake({ organiser_public_forms: open('volunteer') });
    await expect(
      svc.reply('club-volunteer-abc123', {
        name: 'Asha',
        email: 'asha@example.com',
        consent: true,
      }),
    ).resolves.toEqual({ received: true });
    expect(calls.find((c) => c.method === 'insert')?.args[0]).toMatchObject({
      organizer_id: ORG_A,
      name: 'Asha',
      rating: null,
    });
  });

  it('refuses an incomplete reply, a closed form and a malformed address', async () => {
    const { svc } = fake({ organiser_public_forms: open('sponsor') });
    await expect(svc.reply('a-b', { name: 'x' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(fake().svc.publicForm('a-b')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(svc.publicForm('Bad Slug!')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('says setup needed before the SQL is applied', async () => {
    const missing = {
      organiser_public_forms: {
        error: { code: 'PGRST205', message: 'no table' },
      },
    };
    await expect(fake(missing).svc.list(ORG_A)).resolves.toEqual({
      setup_needed: true,
      data: [],
    });
    await expect(fake(missing).svc.publicForm('a-b')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('validates the reply body', async () => {
    const errors = await validate(
      plainToInstance(FormReplyDto, {
        email: 'nope',
        rating: 11,
        phone: 'abc',
      }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      'email',
      'phone',
      'rating',
    ]);
  });

  it('makes a readable slug with a random tail', () => {
    expect(makeSlug('City Sports Club!', 'sponsor')).toMatch(
      /^city-sports-club-sponsor-[0-9a-f]{6}$/,
    );
    expect(makeSlug('', 'feedback')).toMatch(/^feedback-[0-9a-f]{6}$/);
  });
});
