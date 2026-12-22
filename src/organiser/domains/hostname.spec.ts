import { parsePlatformHosts, validateHostname } from './hostname';

const OWN = ['goathletix.in', 'edge.goathletix.net'];
const good = (input: string) => {
  const r = validateHostname(input, OWN);
  if (!r.ok) throw new Error(`${input}: ${r.reason}`);
  return r.hostname;
};

describe('validateHostname', () => {
  it('normalises case, spaces and a trailing dot', () => {
    expect(good('  Events.YourClub.COM. ')).toBe('events.yourclub.com');
    expect(good('yourclub.co.in')).toBe('yourclub.co.in');
    expect(good('a-b.c1.org')).toBe('a-b.c1.org');
  });

  it('stores international names as punycode', () => {
    expect(good('münchen.de')).toBe('xn--mnchen-3ya.de');
    expect(good('xn--mnchen-3ya.de')).toBe('xn--mnchen-3ya.de');
    const r = validateHostname('münchen.de');
    expect(r.ok && r.display).toBe('münchen.de');
    expect(good('खेल.भारत').startsWith('xn--')).toBe(true);
  });

  it.each([
    [''],
    ['   '],
    ['localhost'],
    ['intranet'],
    ['club'],
    ['app.localhost'],
    ['printer.local'],
    ['api.internal'],
    ['site.test'],
    ['x.invalid'],
    ['1.0.0.127.in-addr.arpa'],
    ['abc.onion'],
    ['127.0.0.1'],
    ['192.168.1.10'],
    ['0x7f.0.0.1'],
    ['127.1'],
    ['::1'],
    ['[::1]'],
    ['yourclub.com:8080'],
    ['yourclub.com/path'],
    ['https://yourclub.com'],
    ['yourclub.com?x=1'],
    ['user@yourclub.com'],
    ['*.yourclub.com'],
    ['your club.com'],
    ['your_club.com'],
    ['-club.com'],
    ['club-.com'],
    ['a..com'],
    ['.yourclub.com'],
    ['yourclub.123'],
    ['yourclub.c'],
    ['%31.com'],
    [`${'a'.repeat(64)}.com`],
    [`${Array.from({ length: 5 }, () => 'a'.repeat(60)).join('.')}.com`],
  ])('refuses %j', (input) => {
    expect(validateHostname(input, OWN).ok).toBe(false);
  });

  it('refuses non-strings', () => {
    expect(validateHostname(undefined).ok).toBe(false);
    expect(validateHostname(42).ok).toBe(false);
  });

  it('refuses our own domains and everything under them', () => {
    for (const h of [
      'goathletix.in',
      'www.goathletix.in',
      'a.b.GOATHLETIX.in',
      'edge.goathletix.net',
    ])
      expect(validateHostname(h, OWN).ok).toBe(false);
    expect(good('notgoathletix.in')).toBe('notgoathletix.in');
  });

  it('accepts a 63 character label', () => {
    expect(good(`${'a'.repeat(63)}.com`)).toHaveLength(67);
  });
});

describe('parsePlatformHosts', () => {
  it('cleans the env list', () => {
    expect(
      parsePlatformHosts(' GoAthletix.in, *.preview.app ,localhost:3001,,'),
    ).toEqual(['goathletix.in', 'preview.app', 'localhost']);
    expect(parsePlatformHosts(undefined)).toEqual([]);
  });
});
