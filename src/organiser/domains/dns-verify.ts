/**
 * DNS proof for a custom domain (GA-074 phase 3): a TXT token proves ownership and a CNAME or A record
 * proves the name points at us. The resolver is injected, so specs never touch the network.
 */
import { isIP } from 'net';

export interface DnsResolver {
  resolveTxt(name: string): Promise<string[][]>;
  resolveCname(name: string): Promise<string[]>;
  resolve4(name: string): Promise<string[]>;
}
export const DNS_RESOLVER = 'domains:dns-resolver';

export const txtName = (hostname: string) => `_goathletix.${hostname}`;

export type DnsOutcome =
  | { state: 'verified' }
  /** Records are not visible yet (or cannot be read now): try again later. */
  | { state: 'waiting'; reason: string; transient: boolean }
  /** Records exist but are wrong. */
  | { state: 'failed'; reason: string };

const ABSENT = new Set(['ENOTFOUND', 'ENODATA', 'NXDOMAIN']);
const clean = (name: string) => name.trim().toLowerCase().replace(/\.$/, '');

type Lookup<T> = { ok: true; records: T[] } | { ok: false };

/** "No such record" is an empty answer; anything else (timeout, SERVFAIL) is a lookup we cannot trust. */
async function lookup<T>(run: () => Promise<T[]>): Promise<Lookup<T>> {
  try {
    return { ok: true, records: await run() };
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    return ABSENT.has(code) ? { ok: true, records: [] } : { ok: false };
  }
}

const unreachable: DnsOutcome = {
  state: 'waiting',
  transient: true,
  reason: 'We could not read your DNS records just now. Try again shortly.',
};

export async function verifyDns(
  resolver: DnsResolver,
  hostname: string,
  token: string,
  target: string | null,
): Promise<DnsOutcome> {
  const txt = await lookup(() => resolver.resolveTxt(txtName(hostname)));
  if (!txt.ok) return unreachable;
  if (txt.records.length === 0)
    return {
      state: 'waiting',
      transient: false,
      reason: `The TXT record ${txtName(hostname)} is not visible yet. DNS changes can take a few hours.`,
    };
  if (!txt.records.some((chunks) => chunks.join('').trim() === token))
    return {
      state: 'failed',
      reason: `The TXT record ${txtName(hostname)} does not contain your verification value.`,
    };

  if (!target)
    return {
      state: 'waiting',
      transient: false,
      reason:
        'Ownership is proven, but the address your domain must point to is not configured on GoAthletix yet.',
    };

  const wanted = clean(target);
  const cname = await lookup(() => resolver.resolveCname(hostname));
  if (cname.ok && cname.records.some((c) => clean(c) === wanted))
    return { state: 'verified' };

  // An apex cannot hold a CNAME: its A records must be exactly (a subset of) the target's.
  const own = await lookup(() => resolver.resolve4(hostname));
  if (!cname.ok || !own.ok) return unreachable;
  let targetIps: string[];
  if (isIP(wanted)) targetIps = [wanted];
  else {
    const t = await lookup(() => resolver.resolve4(wanted));
    if (!t.ok) return unreachable;
    targetIps = t.records;
  }
  if (
    own.records.length > 0 &&
    own.records.every((ip) => targetIps.includes(ip))
  )
    return { state: 'verified' };

  if (cname.records.length === 0 && own.records.length === 0)
    return {
      state: 'waiting',
      transient: false,
      reason: `No CNAME or A record for ${hostname} is visible yet.`,
    };
  return {
    state: 'failed',
    reason: `${hostname} points somewhere else. It must point to ${wanted}.`,
  };
}
