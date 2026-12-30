import { NotFoundException } from '@nestjs/common';
import { fakeDb } from '../../payments/fake-db';
import { ResultsService } from './results.service';

function setup(on = false, missing: string[] = []) {
  const db = fakeDb(
    {
      events: [{ id: 'e1', organizer_id: 'org1' }],
      event_settings: [{ event_id: 'e1', verify_winners: on }],
      events_results: [
        { id: 'r1', event_id: 'e1', attendee_name: 'A', verified_at: null },
        {
          id: 'r2',
          event_id: 'e1',
          attendee_name: 'B',
          verified_at: '2027-01-01T00:00:00Z',
        },
      ],
      organizer_audit_log: [],
    },
    { missing },
  );
  return { db, service: new ResultsService(db as never) };
}

describe('winner verification', () => {
  it('OrganiserCompetitionsController.setVerification refuses another organiser', async () => {
    const { service } = setup();
    await expect(
      service.setVerification('org2', 'u1', 'e1', true),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('OrganiserCompetitionsController.verifyResults refuses another organiser', async () => {
    const { service, db } = setup(true);
    await expect(
      service.verify('org2', 'u1', 'e1', ['r1'], true),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.tables.events_results[0].verified_at).toBeNull();
  });

  it('publishes only verified results while the switch is on, everything while off', async () => {
    await expect(setup(false).service.listPublic('e1')).resolves.toHaveLength(
      2,
    );
    await expect(setup(true).service.listPublic('e1')).resolves.toHaveLength(1);
  });

  it('records who signed off', async () => {
    const { service, db } = setup(true);
    await expect(
      service.verify('org1', 'u1', 'e1', ['r1'], true),
    ).resolves.toEqual({ count: 1, verified: true });
    expect(db.tables.events_results[0]).toMatchObject({ verified_by: 'u1' });
  });

  it('is simply off before the SQL is applied', async () => {
    const { service } = setup(true, ['event_settings']);
    await expect(service.listPublic('e1')).resolves.toHaveLength(2);
  });
});
