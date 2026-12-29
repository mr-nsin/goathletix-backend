import { NotFoundException } from '@nestjs/common';
import { fakeDb } from '../../payments/fake-db';
import { EventUpdatesService } from './event-updates.service';

const setup = () => {
  const db = fakeDb({
    events: [{ id: 'e1', organizer_id: 'org1' }],
    event_updates: [
      { id: 'u1', organizer_id: 'org1', event_id: 'e1', title: 'Parking' },
    ],
  });
  return { db, service: new EventUpdatesService(db as never) };
};

describe('ticket page updates', () => {
  it('EventUpdatesController.list refuses another organiser', async () => {
    const { service } = setup();
    await expect(service.list('org2', 'e1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.list('org1', 'e1')).resolves.toMatchObject({
      ready: true,
      data: [{ title: 'Parking' }],
    });
  });

  it('EventUpdatesController.post refuses another organiser', async () => {
    const { db, service } = setup();
    await expect(
      service.post('org2', 'e1', 'x', { title: 't', body: 'b' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(db.tables.event_updates).toHaveLength(1);
  });

  it('EventUpdatesController.remove refuses another organiser', async () => {
    const { db, service } = setup();
    await expect(service.remove('org2', 'e1', 'u1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(db.tables.event_updates).toHaveLength(1);
    await service.remove('org1', 'e1', 'u1');
    expect(db.tables.event_updates).toHaveLength(0);
  });
});
