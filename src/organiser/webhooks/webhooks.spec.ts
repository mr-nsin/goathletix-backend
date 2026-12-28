import { createHmac } from 'crypto';
import {
  checkTarget,
  isPublicAddress,
  parseWebhookUrl,
  type Resolve,
} from './address-guard';
import { sendWebhook, signature, type Transport } from './send';

const to =
  (...addresses: string[]): Resolve =>
  () =>
    Promise.resolve(
      addresses.map((address) => ({
        address,
        family: address.includes(':') ? 6 : 4,
      })),
    );

describe('webhook address guard', () => {
  it.each([
    '127.0.0.1',
    '10.1.2.3',
    '172.16.0.1',
    '172.31.255.255',
    '192.168.1.1',
    '169.254.169.254',
    '100.100.100.200',
    '0.0.0.0',
    '224.0.0.1',
    '255.255.255.255',
    '168.63.129.16',
    '::1',
    '::',
    'fe80::1',
    'fd00::1',
    'fc00::1',
    'ff02::1',
    '::ffff:127.0.0.1',
    '::ffff:8.8.8.8',
    '64:ff9b::a00:1',
    '2002:a00:1::',
    '2001::1',
    'not-an-ip',
  ])('refuses %s', (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(['8.8.8.8', '1.1.1.1', '172.32.0.1', '2606:4700:4700::1111'])(
    'allows %s',
    (address) => expect(isPublicAddress(address)).toBe(true),
  );

  it.each([
    'http://example.com/hook',
    'ftp://example.com',
    'https://user:pw@example.com',
    'https://example.com:22/',
    'https://localhost/',
    'https://api.localhost/',
    'https://printer.local/',
    'https://metadata.google.internal/',
    'https://intranet/',
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://0x7f000001/',
    'https://[::1]/',
    'https://[::ffff:169.254.169.254]/',
    'nonsense',
  ])('refuses the URL %s', (url) =>
    expect(() => parseWebhookUrl(url)).toThrow(),
  );

  it('refuses a name when any answer is private', async () => {
    await expect(
      checkTarget('https://a.example.com/x', to('8.8.8.8', '10.0.0.1')),
    ).rejects.toThrow('public');
    await expect(checkTarget('https://a.example.com/x', to())).rejects.toThrow(
      'could not be found',
    );
  });

  it('pins the checked address', async () => {
    const got = await checkTarget(
      'https://a.example.com/x',
      to('93.184.216.34'),
    );
    expect(got.address.address).toBe('93.184.216.34');
  });
});

describe('webhook sending', () => {
  const input = {
    url: 'https://hooks.example.com/a?b=1',
    secret: 's3cret',
    deliveryId: 'd',
    eventType: 'ping',
    body: '{}',
  };

  it('signs time and body', () => {
    const mac = createHmac('sha256', 's3cret').update('100.{}').digest('hex');
    expect(signature('s3cret', '{}', 100)).toBe(`t=100,v1=${mac}`);
  });

  const answering = (
    status: number,
    seen: { options?: Record<string, unknown> } = {},
  ) =>
    ((options: Record<string, unknown>, onResponse: (r: unknown) => void) => {
      seen.options = options;
      return {
        on: () => undefined,
        end: () =>
          onResponse({
            statusCode: status,
            on: () => undefined,
            resume: () => undefined,
            destroy: () => undefined,
          }),
      };
    }) as unknown as Transport;

  it('never opens a connection for a private answer', async () => {
    const transport = jest.fn() as unknown as Transport;
    const result = await sendWebhook(input, to('169.254.169.254'), transport);
    expect(result.ok).toBe(false);
    expect(transport).not.toHaveBeenCalled();
  });

  it('treats a redirect as a failure and does not follow it', async () => {
    const result = await sendWebhook(
      input,
      to('93.184.216.34'),
      answering(302),
    );
    expect(result).toEqual({
      ok: false,
      status: 302,
      error: 'Redirects are not followed',
    });
  });

  it('delivers on 2xx with the pinned lookup and a signature header', async () => {
    const seen: { options?: Record<string, unknown> } = {};
    const result = await sendWebhook(
      input,
      to('93.184.216.34'),
      answering(204, seen),
    );
    expect(result.ok).toBe(true);
    expect(seen.options?.path).toBe('/a?b=1');
    const lookup = seen.options?.lookup as (
      h: string,
      o: object,
      cb: (...a: unknown[]) => void,
    ) => void;
    const done = jest.fn();
    lookup('hooks.example.com', {}, done);
    expect(done).toHaveBeenCalledWith(null, '93.184.216.34', 4);
    expect(JSON.stringify(seen.options?.headers)).toContain(
      'x-goathletix-signature',
    );
  });

  it('refuses an oversized message', async () => {
    const result = await sendWebhook(
      { ...input, body: 'x'.repeat(20_000) },
      to('93.184.216.34'),
      answering(200),
    );
    expect(result.error).toBe('Message too large');
  });
});
