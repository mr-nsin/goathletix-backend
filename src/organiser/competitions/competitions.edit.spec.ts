import { ConflictException, NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import type { SupabaseService } from '../../supabase.service';
import { UpdateResultDto, UpdateTeamMemberDto } from './competitions.dto';
import { ResultsService } from './results.service';
import { TeamMembersService } from './team-members.service';

const ORG = '11111111-1111-4111-8111-111111111111';
const EVT = '22222222-2222-4222-8222-222222222222';
const ROW = '33333333-3333-4333-8333-333333333333';

type Answer = { data?: unknown; error?: { code: string; message: string } };
interface Query {
  table: string;
  update?: Record<string, unknown>;
}

/** Answers per table; records every update and audit row. */
function build(answer: (q: Query) => Answer) {
  const updates: Array<Record<string, unknown>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const from = (table: string) => {
    const q: Query = { table };
    const done = () => Promise.resolve({ error: null, ...answer(q) });
    const b: Record<string, unknown> = {
      then: (ok: (r: unknown) => unknown) => done().then(ok),
      maybeSingle: done,
      update: (row: Record<string, unknown>) => {
        q.update = row;
        updates.push(row);
        return b;
      },
      insert: (row: Record<string, unknown>) => {
        audits.push(row);
        return Promise.resolve({ error: null });
      },
    };
    for (const m of ['select', 'eq', 'in', 'order']) b[m] = () => b;
    return b;
  };
  return {
    supabase: { client: { from } } as unknown as SupabaseService,
    updates,
    audits,
  };
}

describe('editing one result row', () => {
  const world = (q: Query): Answer => {
    if (q.table === 'events') return { data: { id: EVT } };
    if (q.table === 'tickets')
      return {
        data: [{ id: 't9', attendee_name: 'Meera', bib_number: '9' }],
      };
    if (q.update) return { data: [{ id: ROW }] };
    return { data: { bib: '1', attendee_name: 'Someone' } };
  };

  it('re-matches the ticket on a new bib and audits field names only', async () => {
    const { supabase, updates, audits } = build(world);
    await new ResultsService(supabase).update(ORG, 'u', EVT, ROW, { bib: '9' });
    expect(updates[0]).toEqual({ bib: '9', ticket_id: 't9' });
    expect(audits[0].action).toBe('results.update');
    expect(audits[0].changes).toEqual({ fields: ['bib'] });
  });

  it('reports a bib that another row holds', async () => {
    const { supabase } = build((q) =>
      q.update ? { error: { code: '23505', message: 'dup' } } : world(q),
    );
    await expect(
      new ResultsService(supabase).update(ORG, 'u', EVT, ROW, { bib: '9' }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('validates the DTO', async () => {
    const errors = await validate(
      plainToInstance(UpdateResultDto, {
        attendeeName: '  ',
        status: 'won',
        finishTimeMs: -1,
      }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual([
      'attendeeName',
      'finishTimeMs',
      'status',
    ]);
    expect(
      await validate(
        plainToInstance(UpdateResultDto, { bib: '', finishTimeMs: null }),
      ),
    ).toHaveLength(0);
  });
});

describe('editing one roster entry', () => {
  const world = (q: Query): Answer => {
    if (q.table === 'events') return { data: { id: EVT } };
    if (q.update) return { data: [{ id: ROW }] };
    return {
      data: Object.assign(
        [
          { id: ROW, member_name: 'Asha', ticket_id: 't' },
          { id: 'other', member_name: 'Ravi', ticket_id: 't' },
        ],
        { ticket_id: 't' },
      ),
    };
  };

  it('saves the change and audits it', async () => {
    const { supabase, updates, audits } = build(world);
    await new TeamMembersService(supabase).updateForOrganiser(
      ORG,
      'u',
      EVT,
      ROW,
      { position: 'Keeper', age: null },
    );
    expect(updates[0]).toEqual({ age: null, position: 'Keeper' });
    expect(audits[0].action).toBe('team_member.update');
  });

  it('refuses a name already on the team', async () => {
    const { supabase } = build(world);
    await expect(
      new TeamMembersService(supabase).updateForOrganiser(ORG, 'u', EVT, ROW, {
        memberName: 'ravi',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('answers 404 for a member of another event', async () => {
    const { supabase } = build((q) =>
      q.table === 'events' ? { data: { id: EVT } } : { data: null },
    );
    await expect(
      new TeamMembersService(supabase).updateForOrganiser(ORG, 'u', EVT, ROW, {
        position: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('validates the DTO', async () => {
    const errors = await validate(
      plainToInstance(UpdateTeamMemberDto, { memberName: '', age: 200 }),
    );
    expect(errors.map((e) => e.property).sort()).toEqual(['age', 'memberName']);
  });
});
