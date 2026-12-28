/**
 * SSRF guard for outgoing webhooks. Only https to a public address: the name is resolved first, every answer must be
 * public, and the connection is pinned to the checked address so the name cannot be re-pointed in between.
 */
import { lookup } from 'dns/promises';
import { BlockList, isIP } from 'net';

export interface Address {
  address: string;
  family: 4 | 6;
}
export type Resolve = (host: string) => Promise<Address[]>;

export const systemResolve: Resolve = async (host) =>
  (await lookup(host, { all: true, verbatim: true })) as Address[];

const blocked4 = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], // "this" network
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier NAT (cloud metadata on some providers)
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local and cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved and broadcast
] as const)
  blocked4.addSubnet(net, bits, 'ipv4');
blocked4.addAddress('168.63.129.16', 'ipv4'); // Azure host service

/** IPv6 is an allow list: global unicast only (2000::/3), minus the tunnels and documentation ranges inside it. */
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const blocked6 = new BlockList();
for (const [net, bits] of [
  ['2001::', 23], // includes Teredo
  ['2001:db8::', 32],
  ['2002::', 16], // 6to4
  ['3fff::', 20],
] as const)
  blocked6.addSubnet(net, bits, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked4.check(address, 'ipv4');
  if (family === 6 && !address.includes('%'))
    return global6.check(address, 'ipv6') && !blocked6.check(address, 'ipv6');
  return false;
}

export class UnsafeAddress extends Error {}

const PORTS = new Set(['', '443', '8443']);
const LOCAL_NAME =
  /(^|\.)(localhost|local|internal|lan|home|arpa|test|invalid)$/;

/** The rules that need no lookup. Returns the parsed URL. */
export function parseWebhookUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeAddress('That is not a web address');
  }
  if (url.protocol !== 'https:')
    throw new UnsafeAddress('The address must start with https://');
  if (url.username || url.password)
    throw new UnsafeAddress(
      'The address must not contain a user name or password',
    );
  if (!PORTS.has(url.port))
    throw new UnsafeAddress('Only ports 443 and 8443 are allowed');
  if (raw.length > 500) throw new UnsafeAddress('The address is too long');
  const host = bare(url.hostname);
  if (isIP(host)) {
    if (!isPublicAddress(host))
      throw new UnsafeAddress('That address is not on the public internet');
  } else if (!host.includes('.') || LOCAL_NAME.test(host)) {
    throw new UnsafeAddress('That address is not on the public internet');
  }
  return url;
}

export const bare = (hostname: string) =>
  hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase();

/** Parses, resolves and checks every answer. Returns the one address to connect to. */
export async function checkTarget(
  raw: string,
  resolve: Resolve = systemResolve,
): Promise<{ url: URL; address: Address }> {
  const url = parseWebhookUrl(raw);
  const host = bare(url.hostname);
  const literal = isIP(host);
  let answers: Address[];
  try {
    answers = literal
      ? [{ address: host, family: literal as 4 | 6 }]
      : await resolve(host);
  } catch {
    throw new UnsafeAddress('That host name could not be found');
  }
  if (answers.length === 0)
    throw new UnsafeAddress('That host name could not be found');
  if (!answers.every((a) => isPublicAddress(a.address)))
    throw new UnsafeAddress('That address is not on the public internet');
  return { url, address: answers[0] };
}
