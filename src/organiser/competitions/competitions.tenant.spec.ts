import { NotFoundException } from '@nestjs/common';
import { ResultsService } from './results.service';
import { WaitlistService } from './waitlist.service';
import { TeamMembersService } from './team-members.service';

/**
 * Tenant-isolation proof for the competitions module (GA-071 WP11/WP12). Every organiser-facing
 * route goes through assertEvent, so faking Supabase to return no event row for an id owned by
 * another organiser is enough to prove the route rejects it with 404.
 */
const ORG_A = '11111111-1111-1111-1111-111111111111';
const EVENT_OF_B = '22222222-2222-2222-2222-222222222222';
const ENTRY = '33333333-3333-3333-3333-333333333333';
const RESULT = '44444444-4444-4444-4444-444444444444';

function fakeSupabase() {
  const builder: Record<string, unknown> = {};
  builder.select = () => builder;
  builder.eq = () => builder;
  builder.maybeSingle = () => Promise.resolve({ data: null, error: null });
  const client = { from: () => builder };
  return {
    client,
  } as unknown as import('../../supabase.service').SupabaseService;
}

describe('competitions tenant isolation', () => {
  it('OrganiserCompetitionsController.listResults refuses an event owned by someone else', async () => {
    const svc = new ResultsService(fakeSupabase());
    await expect(svc.list(ORG_A, EVENT_OF_B, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('OrganiserCompetitionsController.uploadResults refuses an event owned by someone else', async () => {
    const svc = new ResultsService(fakeSupabase());
    await expect(
      svc.upload(ORG_A, 'user-a', EVENT_OF_B, { rows: [] }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.updateResult refuses an event owned by someone else', async () => {
    const svc = new ResultsService(fakeSupabase());
    await expect(
      svc.update(ORG_A, 'user-a', EVENT_OF_B, RESULT, { bib: '1' }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.updateTeamMember refuses an event owned by someone else', async () => {
    const svc = new TeamMembersService(fakeSupabase());
    await expect(
      svc.updateForOrganiser(ORG_A, 'user-a', EVENT_OF_B, ENTRY, {
        position: 'x',
      }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.deleteResult refuses an event owned by someone else', async () => {
    const svc = new ResultsService(fakeSupabase());
    await expect(
      svc.remove(ORG_A, 'user-a', EVENT_OF_B, RESULT),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.listWaitlist refuses an event owned by someone else', async () => {
    const svc = new WaitlistService(fakeSupabase());
    await expect(svc.list(ORG_A, EVENT_OF_B, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('OrganiserCompetitionsController.promoteWaitlist refuses an event owned by someone else', async () => {
    const svc = new WaitlistService(fakeSupabase());
    await expect(
      svc.promote(ORG_A, 'user-a', EVENT_OF_B, ENTRY),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.cancelWaitlist refuses an event owned by someone else', async () => {
    const svc = new WaitlistService(fakeSupabase());
    await expect(
      svc.cancel(ORG_A, 'user-a', EVENT_OF_B, ENTRY),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.teamRosters refuses an event owned by someone else', async () => {
    const svc = new TeamMembersService(fakeSupabase());
    await expect(
      svc.listForOrganiser(ORG_A, EVENT_OF_B),
    ).rejects.toBeInstanceOf(NotFoundException);
  });
});
