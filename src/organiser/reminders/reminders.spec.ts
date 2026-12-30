import { NotFoundException } from '@nestjs/common';
import { fakeDb, type Row } from '../../payments/fake-db';
import type { MailService } from '../../common/mail/mail.service';
import type { SupabaseService } from '../../supabase.service';
import { RemindersService } from './reminders.service';

/** 10:00 on 3 Jan 2027 in India; the event is on 10 Jan. */
const NOW = Date.parse('2027-01-03T04:30:00Z');

/** fakeDb has no range; a single page is all these tests need. */
function db(tables: Record<string, Row[]>, missing: string[] = []) {
  const base = fakeDb(tables, {
    unique: { event_reminder_sends: 'claim_key' },
    missing,
  });
  const from = (table: string) => {
    const q = base.client.from(table) as unknown as Record<string, unknown>;
    q.range = () => q;
    // `organizer_id.is.null,organizer_id.eq.<id>`
    q.or = (filter: string) => {
      const id = filter.split('organizer_id.eq.')[1];
      if (table === 'message_opt_outs')
        base.tables[table] = base.tables[table].filter(
          (r) => r.organizer_id === null || r.organizer_id === id,
        );
      return q;
    };
    return q;
  };
  return { tables: base.tables, client: { from } };
}

const ticket = (id: string, email: string, extra: Row = {}) => ({
  id,
  event_id: 'e1',
  status: 'confirmed',
  ticket_number: id,
  qr_token: `tok-${id}`,
  participants: { full_name: `Person ${id}`, email },
  ...extra,
});

function setup(
  event: Row = {},
  options: { configured?: boolean; optOuts?: Row[]; missing?: string[] } = {},
) {
  const mails: {
    to: string;
    text: string;
    unsubscribeUrl?: string;
    passes?: unknown[];
  }[] = [];
  const store = db(
    {
      event_reminders: [
        { event_id: 'e1', organizer_id: 'org1', enabled: true, days: [7, 1] },
      ],
      events: [
        {
          id: 'e1',
          organizer_id: 'org1',
          event_name: 'Open Meet',
          start_date: '2027-01-10',
          status: 'upcoming',
          publication_status: 'published',
          ...event,
        },
      ],
      tickets: [
        ticket('t1', 'a@x.test'),
        ticket('t2', 'A@x.test'),
        ticket('t3', 'b@x.test'),
        ticket('t4', 'c@x.test', { status: 'cancelled' }),
      ],
      event_reminder_sends: [],
      message_opt_outs: options.optOuts ?? [],
      notification_log: [],
    },
    options.missing,
  );
  const state = { configured: options.configured ?? true };
  const mail = {
    configured: () => state.configured,
    send: (m: (typeof mails)[number]) => {
      mails.push(m);
      return Promise.resolve({ status: 'sent' as const });
    },
  };
  const make = () => {
    const s = new RemindersService(
      store as unknown as SupabaseService,
      mail as unknown as MailService,
    );
    s.now = () => NOW;
    return s;
  };
  return { store, mails, state, make, service: make() };
}

describe('event reminders', () => {
  const saved = { ...process.env };
  beforeEach(() => {
    process.env.UNSUBSCRIBE_SECRET = 'test-secret';
  });
  afterEach(() => {
    process.env = { ...saved };
  });

  it('mails each person once, with passes and an unsubscribe link, even on a second round or server', async () => {
    const { service, make, mails, store } = setup();
    expect(await service.runDue()).toBe(2);
    expect(mails.map((m) => m.to).sort()).toEqual(['a@x.test', 'b@x.test']);
    expect(mails[0].passes).toHaveLength(2);
    expect(mails[0].unsubscribeUrl).toContain('/unsubscribe/');
    expect(mails[0].text).toContain('is in 7 days');
    await service.runDue();
    await make().runDue();
    expect(mails).toHaveLength(2);
    expect(JSON.stringify(store.tables.event_reminder_sends)).not.toContain(
      '@x.test',
    );
  });

  it('is not stopped by a quote in an address', async () => {
    const { service, mails, store } = setup(
      {},
      {
        optOuts: [
          {
            organizer_id: null,
            channel: 'email',
            recipient_norm: '"odd"@x.test',
          },
        ],
      },
    );
    store.tables.tickets.push(ticket('t5', '"odd"@x.test'));
    expect(await service.runDue()).toBe(2);
    expect(mails.map((m) => m.to)).not.toContain('"odd"@x.test');
  });

  it('does not remind an entry again when its address changes', async () => {
    const { service, mails, store } = setup();
    await service.runDue();
    for (const t of store.tables.tickets)
      t.participants = {
        full_name: 'New',
        email: `new-${String(t.id)}@x.test`,
      };
    await service.runDue();
    expect(mails).toHaveLength(2);
    expect(
      store.tables.event_reminder_sends.map((r) => r.ticket_id).sort(),
    ).toEqual(['t1', 't2', 't3']);
  });

  it('sends nothing for a cancelled, postponed or unpublished event, or on another day', async () => {
    for (const event of [
      { status: 'cancelled' },
      { status: 'postponed' },
      { publication_status: 'draft' },
      { deleted_at: '2027-01-01' },
      { start_date: '2027-01-12' },
    ]) {
      const { service, mails } = setup(event);
      expect(await service.runDue()).toBe(0);
      expect(mails).toHaveLength(0);
    }
  });

  it('waits until morning in India', async () => {
    const { service, mails } = setup();
    service.now = () => Date.parse('2027-01-02T20:00:00Z');
    await service.runDue();
    expect(mails).toHaveLength(0);
  });

  it('leaves out people who unsubscribed from this organiser or from everyone', async () => {
    const { service, mails } = setup(
      {},
      {
        optOuts: [
          {
            organizer_id: 'org1',
            channel: 'email',
            recipient_norm: 'a@x.test',
          },
          {
            organizer_id: 'org2',
            channel: 'email',
            recipient_norm: 'b@x.test',
          },
        ],
      },
    );
    await service.runDue();
    expect(mails.map((m) => m.to)).toEqual(['b@x.test']);
  });

  it('logs skipped once without mail settings, and sends when they arrive the same day', async () => {
    const { service, mails, state, store } = setup({}, { configured: false });
    await service.runDue();
    await service.runDue();
    expect(mails).toHaveLength(0);
    expect(store.tables.notification_log.map((r) => r.status)).toEqual([
      'skipped',
      'skipped',
    ]);
    state.configured = true;
    await service.runDue();
    expect(mails).toHaveLength(2);
  });

  it('does nothing and reports not ready before the database update', async () => {
    const { service, mails } = setup({}, { missing: ['event_reminders'] });
    expect(await service.runDue()).toBe(0);
    expect(mails).toHaveLength(0);
    await expect(service.get('org1', 'e1')).resolves.toMatchObject({
      ready: false,
    });
    await expect(
      service.save('org1', 'e1', 'u', { enabled: true, days: [1] }),
    ).rejects.toThrow('not set up');
  });

  it('RemindersController.get refuses another organiser', async () => {
    const { service } = setup();
    await expect(service.get('org2', 'e1')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(service.get('org1', 'e1')).resolves.toMatchObject({
      enabled: true,
      days: [7, 1],
    });
  });

  it('RemindersController.save refuses another organiser', async () => {
    const { service, store } = setup();
    await expect(
      service.save('org2', 'e1', 'u', { enabled: false, days: [] }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(store.tables.event_reminders[0].enabled).toBe(true);
    await service.save('org1', 'e1', 'u', { enabled: true, days: [1, 3] });
    expect(store.tables.event_reminders[0].days).toEqual([3, 1]);
  });
});
