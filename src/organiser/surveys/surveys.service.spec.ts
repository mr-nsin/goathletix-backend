import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import type { SupabaseService } from '../../supabase.service';
import { SurveysService } from './surveys.service';

const ORG_A = '11111111-1111-1111-1111-111111111111';
const EVENT_OF_B = '22222222-2222-2222-2222-222222222222';
const EVENT = '33333333-3333-3333-3333-333333333333';
const TOKEN = 'a'.repeat(32);

type Result = { data?: unknown; error?: { code?: string; message: string } };

/** Every query on a table answers with the queued result for that table (the last one repeats). */
function fake(tables: Record<string, Result[]> = {}) {
  const calls: { table: string; method: string; args: unknown[] }[] = [];
  const from = (table: string) => {
    const queue = tables[table] ?? [{ data: null }];
    const result = queue.length > 1 ? queue.shift()! : queue[0];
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
  const svc = new SurveysService({
    client: { from },
  } as unknown as SupabaseService);
  return { svc, calls };
}

const touched = (calls: { table: string }[]) => [
  ...new Set(calls.map((c) => c.table)),
];

describe('survey tenant isolation', () => {
  const cases: [string, (s: SurveysService) => Promise<unknown>][] = [
    ['SurveysController.preAnswers', (s) => s.preAnswers(ORG_A, EVENT_OF_B)],
    [
      'SurveysController.postResponses',
      (s) => s.postResponses(ORG_A, EVENT_OF_B),
    ],
    [
      'SurveysController.exportPre',
      (s) => s.exportAnswers(ORG_A, EVENT_OF_B, 'u', 'pre'),
    ],
    [
      'SurveysController.exportPost',
      (s) => s.exportAnswers(ORG_A, EVENT_OF_B, 'u', 'post'),
    ],
    [
      'SurveysController.createLinks',
      (s) => s.createLinks(ORG_A, EVENT_OF_B, 'u'),
    ],
  ];
  it.each(cases)(
    '%s refuses an event owned by someone else',
    async (_n, run) => {
      const { svc, calls } = fake();
      await expect(run(svc)).rejects.toBeInstanceOf(NotFoundException);
      expect(touched(calls)).toEqual(['events']);
    },
  );
});

describe('private post-event survey link', () => {
  const invite = (submitted: string | null = null) => ({
    data: { event_id: EVENT, submitted_at: submitted },
  });
  const survey = {
    data: { is_enabled: true, questions: ['How was it?', 'Come again?'] },
  };

  it('shows the event and questions and nothing about the person', async () => {
    const { svc } = fake({
      event_survey_invites: [invite()],
      event_surveys: [survey],
      events: [{ data: { event_name: 'City Meet' } }],
    });
    await expect(svc.publicSurvey(TOKEN)).resolves.toEqual({
      eventName: 'City Meet',
      submitted: false,
      questions: ['How was it?', 'Come again?'],
    });
  });

  it('saves the answered questions once, only on an unused link', async () => {
    const { svc, calls } = fake({
      event_survey_invites: [invite(), { data: [{ id: 'x' }] }],
      event_surveys: [survey],
    });
    await expect(svc.submit(TOKEN, ['', ' Yes '])).resolves.toEqual({
      saved: true,
    });
    const update = calls.find((c) => c.method === 'update')!;
    expect(update.args[0]).toMatchObject({
      answers: [{ question: 'Come again?', answer: 'Yes' }],
    });
    expect(calls.find((c) => c.method === 'is')?.args).toEqual([
      'submitted_at',
      null,
    ]);
  });

  it('refuses a second answer', async () => {
    const used = fake({ event_survey_invites: [invite('2026-12-01')] });
    await expect(used.svc.submit(TOKEN, ['a'])).rejects.toBeInstanceOf(
      ConflictException,
    );
    const raced = fake({
      event_survey_invites: [invite(), { data: [] }],
      event_surveys: [survey],
    });
    await expect(raced.svc.submit(TOKEN, ['a'])).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('stops working once the ticket is cancelled', async () => {
    const { svc } = fake({
      event_survey_invites: [
        {
          data: {
            event_id: EVENT,
            submitted_at: null,
            ticket: { status: 'cancelled' },
          },
        },
      ],
    });
    await expect(svc.publicSurvey(TOKEN)).rejects.toThrow('not open');
  });

  it('refuses an empty answer and a wrong or unknown token', async () => {
    const { svc } = fake({
      event_survey_invites: [invite()],
      event_surveys: [survey],
    });
    await expect(svc.submit(TOKEN, ['  '])).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(svc.publicSurvey('short')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(fake().svc.publicSurvey(TOKEN)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('says not open, and results say setup needed, before the SQL is applied', async () => {
    const missing = { error: { code: 'PGRST205', message: 'no table' } };
    await expect(
      fake({ event_survey_invites: [missing] }).svc.publicSurvey(TOKEN),
    ).rejects.toBeInstanceOf(NotFoundException);
    const { svc } = fake({
      events: [{ data: { id: EVENT, event_name: 'E' } }],
      event_surveys: [survey],
      event_survey_invites: [missing],
    });
    await expect(svc.postResponses(ORG_A, EVENT)).resolves.toMatchObject({
      setup_needed: true,
      entries: [],
    });
  });
});

describe('pre-event survey answers', () => {
  it('groups stored answers per registrant', async () => {
    const row = (
      field_key: string,
      field_label: string,
      value_text: string,
    ) => ({
      ticket_id: 't1',
      field_key,
      field_label,
      value_text,
      created_at: '2026-12-01',
    });
    const { svc } = fake({
      events: [{ data: { id: EVENT, event_name: 'E' } }],
      registration_answers: [
        {
          data: [
            row('survey_pre_1', 'Heard from?', 'A friend'),
            row('survey_pre_2', 'First time?', 'Yes'),
          ],
        },
      ],
      tickets: [
        {
          data: [
            {
              id: 't1',
              ticket_number: 'T-1',
              attendee_name: 'Asha',
              attendee_email: 'a@example.com',
              status: 'confirmed',
            },
          ],
        },
      ],
    });
    const out = await svc.preAnswers(ORG_A, EVENT);
    expect(out.questions).toEqual(['Heard from?', 'First time?']);
    expect(out.entries).toHaveLength(1);
    expect(out.entries[0]).toMatchObject({
      name: 'Asha',
      answers: { 'Heard from?': 'A friend', 'First time?': 'Yes' },
    });
  });
});
