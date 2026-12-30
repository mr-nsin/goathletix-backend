import { fakeDb, type Row } from '../payments/fake-db';
import type { MailService } from '../common/mail/mail.service';
import type { SupabaseService } from '../supabase.service';
import { ParticipantSelfService } from './participant-hub.service';

/** fakeDb has no ilike/gte/update-returning; add just what this service uses. */
function db(tables: Record<string, Row[]>) {
  const base = fakeDb(tables);
  const from = (table: string) => {
    const q = base.client.from(table) as unknown as Record<string, unknown>;
    q.ilike = (c: string, v: string) =>
      (q.eq as (c: string, v: unknown) => unknown)(c, v.replace(/\\/g, ''));
    q.gte = () => q;
    return q;
  };
  return { tables, client: { from } };
}

function setup() {
  const sent: string[] = [];
  const store = db({
    participant_codes: [],
    participant_sessions: [],
    participants: [{ id: 'p1', email: 'a@example.test' }],
    orders: [],
    tickets: [
      {
        id: 't1',
        participant_id: 'p1',
        status: 'confirmed',
        qr_token: 'abc',
      },
      {
        id: 't2',
        participant_id: 'p2',
        status: 'confirmed',
        qr_token: 'def',
      },
    ],
    certificate_issues: [],
  });
  const mail = {
    configured: () => true,
    send: (m: { text: string }) => {
      sent.push(m.text);
      return Promise.resolve({ status: 'sent' as const });
    },
  };
  const service = new ParticipantSelfService(
    store as unknown as SupabaseService,
    mail as unknown as MailService,
  );
  const code = () => /code is (\d{6})/.exec(sent.at(-1) ?? '')?.[1] ?? '';
  return { service, sent, store, code };
}

describe('participant self-service', () => {
  it('answers the same for a known and an unknown address, and only mails the known one', async () => {
    const { service, sent } = setup();
    const unknown = await service.requestCode('nobody@example.test');
    await service.pending;
    expect(sent).toHaveLength(0);
    const known = await service.requestCode('a@example.test');
    await service.pending;
    expect(known).toEqual(unknown);
    expect(sent).toHaveLength(1);
  });

  it('stores the code hashed and does not resend within a minute', async () => {
    const { service, sent, store, code } = setup();
    await service.requestCode('a@example.test');
    await service.pending;
    expect(JSON.stringify(store.tables.participant_codes)).not.toContain(
      code(),
    );
    expect(JSON.stringify(store.tables.participant_codes)).not.toContain(
      'a@example.test',
    );
    await service.requestCode('a@example.test');
    await service.pending;
    expect(sent).toHaveLength(1);
  });

  it('signs in once with the right code and shows only that address entries', async () => {
    const { service, code } = setup();
    await service.requestCode('a@example.test');
    await service.pending;
    const { token } = await service.verify('a@example.test', code());
    await expect(service.verify('a@example.test', code())).rejects.toThrow(
      'wrong or has expired',
    );
    const out = await service.entries(`Bearer ${token}`);
    expect(out.entries.map((e) => e.ticketToken)).toEqual(['abc']);
    await service.signOut(`Bearer ${token}`);
    await expect(service.entries(`Bearer ${token}`)).rejects.toThrow('Sign in');
  });

  it('locks a code after five wrong tries and expires it after ten minutes', async () => {
    const { service, code } = setup();
    await service.requestCode('a@example.test');
    await service.pending;
    const wrong = code() === '000000' ? '111111' : '000000';
    for (let i = 0; i < 5; i += 1)
      await expect(service.verify('a@example.test', wrong)).rejects.toThrow();
    await expect(service.verify('a@example.test', code())).rejects.toThrow();

    const late = setup();
    await late.service.requestCode('a@example.test');
    await late.service.pending;
    late.service.now = () => Date.now() + 11 * 60_000;
    await expect(
      late.service.verify('a@example.test', late.code()),
    ).rejects.toThrow('wrong or has expired');
  });

  it('is off without mail settings, whatever the address', async () => {
    const { service } = setup();
    (
      service as unknown as { mail: { configured: () => boolean } }
    ).mail.configured = () => false;
    await expect(service.requestCode('a@example.test')).rejects.toThrow(
      'not switched on',
    );
  });
});

describe('the person who booked edits their entries', () => {
  async function booked(settings: Row = {}, event: Row = {}) {
    const t = setup();
    const entry = (id: string, buyer: string) => ({
      id,
      status: 'confirmed',
      qr_token: id === 'mine' ? 'aa' : 'bb',
      event_id: 'e1',
      participant_id: `p-${id}`,
      attendee_name: 'Old Name',
      participants: {
        full_name: 'Old Name',
        email: 'kid@example.test',
        phone: '9000000000',
      },
      order: { buyer_email: buyer },
      event: {
        id: 'e1',
        organizer_id: 'org1',
        start_date: '2099-01-01',
        status: 'upcoming',
        ...event,
      },
    });
    Object.assign(t.store.tables, {
      participants: [
        { id: 'p-mine', event_id: 'e1', email: 'kid@example.test' },
        { id: 'p1', email: 'a@example.test' },
      ],
      orders: [{ id: 'o1', buyer_email: 'a@example.test' }],
      tickets: [
        { ...entry('mine', 'a@example.test'), order_id: 'o1' },
        { ...entry('theirs', 'z@example.test'), participant_id: 'p1' },
      ],
      event_settings: [{ event_id: 'e1', ...settings }],
      events: [{ id: 'e1' }],
      registration_change_requests: [],
      organizer_audit_log: [],
    });
    await t.service.requestCode('a@example.test');
    await t.service.pending;
    const { token } = await t.service.verify('a@example.test', t.code());
    return { ...t, auth: `Bearer ${token}` };
  }

  it('saves contact details, and sends a name to the organiser once', async () => {
    const { service, store, auth } = await booked();
    const out = await service.update(auth, {
      ticketToken: 'aa',
      name: 'New Name',
      phone: '9111111111',
    });
    expect(out).toEqual({ saved: ['phone'], nameRequested: true });
    expect(store.tables.participants[0].phone).toBe('9111111111');
    expect(store.tables.participants[0].full_name).toBeUndefined();
    expect(store.tables.registration_change_requests).toHaveLength(1);
    expect(JSON.stringify(store.tables.organizer_audit_log)).not.toContain(
      '9111111111',
    );
    await expect(
      service.update(auth, { ticketToken: 'aa', name: 'Another' }),
    ).rejects.toThrow('already waiting');
  });

  it('shows and changes only entries this address booked', async () => {
    const { service, auth } = await booked();
    const { entries } = await service.entries(auth);
    expect(entries.find((e) => e.ticketToken === 'aa')?.edit).toMatchObject({
      name: true,
      contact: true,
      phone: '9000000000',
    });
    expect(entries.find((e) => e.ticketToken === 'bb')?.edit).toBeNull();
    await expect(
      service.update(auth, { ticketToken: 'bb', phone: '9111111111' }),
    ).rejects.toThrow('Entry not found');
    await expect(
      service.update(undefined, { ticketToken: 'aa', phone: '9111111111' }),
    ).rejects.toThrow('Sign in');
  });

  it('gives the booker no contact details and no edits after a transfer', async () => {
    for (const mark of ['column', 'log'] as const) {
      const { service, store, auth } = await booked();
      if (mark === 'column')
        store.tables.tickets[0].transferred_at = '2027-01-01T00:00:00Z';
      else
        store.tables.organizer_audit_log.push({
          action: 'registration.transfer',
          entity_id: 'mine',
        });
      const { entries } = await service.entries(auth);
      expect(entries.map((e) => e.ticketToken)).not.toContain('aa');
      const moved = entries.find((e) => e.ticketToken === null);
      // No ticket link or QR for the previous holder.
      expect(moved?.ticketToken).toBeNull();
      expect(moved?.edit).toBeNull();
      expect(JSON.stringify(moved)).not.toContain('9000000000');
      await expect(
        service.update(auth, { ticketToken: 'aa', phone: '9111111111' }),
      ).rejects.toThrow('transferred');
      expect(store.tables.participants[0].phone).toBeUndefined();
    }
  });

  it('follows the organiser locks, the settings and the event state', async () => {
    for (const [settings, event, change] of [
      [{ locked_fields: ['details'] }, {}, { phone: '9111111111' }],
      [{ locked_fields: ['name'] }, {}, { name: 'New Name' }],
      [{ participants_can_edit: false }, {}, { phone: '9111111111' }],
      [{}, { status: 'cancelled' }, { phone: '9111111111' }],
      [{}, { start_date: '2000-01-01' }, { phone: '9111111111' }],
    ] as const) {
      const { service, store, auth } = await booked({ ...settings }, event);
      await expect(
        service.update(auth, { ticketToken: 'aa', ...change }),
      ).rejects.toThrow();
      expect(store.tables.participants[0].phone).toBeUndefined();
      expect(store.tables.registration_change_requests).toHaveLength(0);
    }
  });
});
