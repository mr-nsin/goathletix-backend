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
