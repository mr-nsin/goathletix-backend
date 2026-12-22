import { txtName, verifyDns, type DnsResolver } from './dns-verify';

const HOST = 'events.yourclub.com';
const TOKEN = 'ga-verify-abc';
const TARGET = 'edge.goathletix.net';

const err = (code: string) => Object.assign(new Error(code), { code });

function dns(records: {
  txt?: string[][] | string;
  cname?: string[] | string;
  a?: Record<string, string[] | string>;
}): DnsResolver {
  const give = <T>(value: T | string | undefined): Promise<T> =>
    value === undefined
      ? Promise.reject(err('ENODATA'))
      : typeof value === 'string'
        ? Promise.reject(err(value))
        : Promise.resolve(value);
  return {
    resolveTxt: (name) =>
      give(name === txtName(HOST) ? records.txt : undefined),
    resolveCname: () => give(records.cname),
    resolve4: (name) => give(records.a?.[name]),
  };
}
const run = (r: DnsResolver, target: string | null = TARGET) =>
  verifyDns(r, HOST, TOKEN, target);

describe('verifyDns', () => {
  it('passes with the token and a matching CNAME (trailing dot and case ignored)', async () => {
    await expect(
      run(dns({ txt: [[TOKEN]], cname: ['Edge.GoAthletix.net.'] })),
    ).resolves.toEqual({ state: 'verified' });
  });

  it('joins split TXT chunks and accepts other TXT values beside the token', async () => {
    await expect(
      run(
        dns({
          txt: [['v=spf1'], ['ga-verify-', 'abc']],
          cname: [TARGET],
        }),
      ),
    ).resolves.toEqual({ state: 'verified' });
  });

  it('passes an apex whose A records are the target addresses', async () => {
    await expect(
      run(
        dns({
          txt: [[TOKEN]],
          a: { [HOST]: ['10.1.1.1'], [TARGET]: ['10.1.1.1', '10.1.1.2'] },
        }),
      ),
    ).resolves.toEqual({ state: 'verified' });
  });

  it('accepts an IP address as the target', async () => {
    await expect(
      run(dns({ txt: [[TOKEN]], a: { [HOST]: ['10.9.9.9'] } }), '10.9.9.9'),
    ).resolves.toEqual({ state: 'verified' });
  });

  it('refuses an apex with any address that is not ours', async () => {
    const r = await run(
      dns({
        txt: [[TOKEN]],
        a: { [HOST]: ['10.1.1.1', '6.6.6.6'], [TARGET]: ['10.1.1.1'] },
      }),
    );
    expect(r.state).toBe('failed');
  });

  it('refuses a wrong CNAME and a wrong token', async () => {
    expect(
      (await run(dns({ txt: [[TOKEN]], cname: ['evil.example.net'] }))).state,
    ).toBe('failed');
    expect(
      (await run(dns({ txt: [['someone-else']], cname: [TARGET] }))).state,
    ).toBe('failed');
  });

  it('never passes on the CNAME alone', async () => {
    const r = await run(dns({ cname: [TARGET] }));
    expect(r).toMatchObject({ state: 'waiting', transient: false });
  });

  it('waits while records are missing', async () => {
    expect((await run(dns({ txt: [[TOKEN]] }))).state).toBe('waiting');
    expect((await run(dns({ txt: 'ENOTFOUND' }))).state).toBe('waiting');
  });

  it('marks timeouts and server failures as transient', async () => {
    for (const r of [
      dns({ txt: 'ETIMEOUT' }),
      dns({ txt: [[TOKEN]], cname: 'ESERVFAIL' }),
    ])
      expect(await run(r)).toMatchObject({ transient: true });
  });

  it('says the target is not configured instead of passing', async () => {
    const r = await run(dns({ txt: [[TOKEN]], cname: [TARGET] }), null);
    expect(r).toMatchObject({ state: 'waiting' });
    expect(r.state === 'waiting' && r.reason).toContain('not configured');
  });
});
