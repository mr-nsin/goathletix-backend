import { ConflictException } from '@nestjs/common';
import { fakeDb } from '../../payments/fake-db';
import type { SupabaseService } from '../../supabase.service';
import { ImportHistoryService } from './import-history.service';

/** fakeDb has no range; a single page is enough here. */
function setup() {
  const cancelled: unknown[] = [];
  const base = fakeDb(
    {
      events: [{ id: 'e', organizer_id: 'o' }],
      participant_import_batches: [
        { id: 'b', organizer_id: 'o', event_id: 'e', rolled_back_at: null },
      ],
      tickets: [
        { id: 't1', event_id: 'e', import_batch_id: 'b', status: 'confirmed' },
        { id: 't2', event_id: 'e', import_batch_id: 'b', status: 'checked_in' },
        { id: 't3', event_id: 'e', import_batch_id: null, status: 'confirmed' },
      ],
      organizer_audit_log: [],
    },
    { rpc: (_n, args) => (cancelled.push(args.p_ticket), 'x') },
  );
  const from = (table: string) => {
    const q = base.client.from(table) as unknown as Record<string, unknown>;
    q.range = () => q;
    return q;
  };
  const db = { client: { ...base.client, from } };
  return {
    cancelled,
    tables: base.tables,
    service: new ImportHistoryService(db as unknown as SupabaseService),
  };
}

describe('upload rollback', () => {
  it('cancels only that upload open entries and keeps checked-in ones', async () => {
    const { service, cancelled } = setup();
    await expect(service.rollback('o', 'e', 'b', 'u')).resolves.toEqual({
      cancelled: 1,
      keptCheckedIn: 1,
      failed: 0,
    });
    expect(cancelled).toEqual(['t1']);
    await expect(service.rollback('o', 'e', 'b', 'u')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});
