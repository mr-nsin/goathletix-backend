/**
 * Custom-domain hostname rules (GA-074 phase 3). Pure: no network, no database.
 * The stored form is ASCII (punycode), lower case, no port, no trailing dot.
 */
import { isIP } from 'net';
import { domainToASCII, domainToUnicode } from 'url';

export const MAX_HOSTNAME = 253;
const LABEL = /^(?!-)[a-z0-9-]{1,63}(?<!-)$/;

/** Top-level names that are never public websites. */
const RESERVED_TLDS = new Set([
  'localhost',
  'local',
  'localdomain',
  'internal',
  'intranet',
  'lan',
  'home',
  'corp',
  'private',
  'test',
  'example',
  'invalid',
  'onion',
  'arpa',
]);

/** Comma list of our own host names (env PLATFORM_HOSTS). Ports and a leading "*." are dropped. */
export function parsePlatformHosts(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((h) =>
      h
        .trim()
        .toLowerCase()
        .replace(/^\*\./, '')
        .replace(/:\d+$/, '')
        .replace(/\.$/, ''),
    )
    .filter(Boolean);
}

export const isSameOrSubdomain = (host: string, of: string): boolean =>
  host === of || host.endsWith(`.${of}`);

export type HostnameResult =
  | { ok: true; hostname: string; display: string }
  | { ok: false; reason: string };

const no = (reason: string): HostnameResult => ({ ok: false, reason });

/**
 * Accepts a bare host name such as `events.yourclub.com`. `ownHosts` (our platform hosts and the
 * routing target) and every name under them are refused.
 */
export function validateHostname(
  input: unknown,
  ownHosts: readonly string[] = [],
): HostnameResult {
  if (typeof input !== 'string') return no('Enter a domain name.');
  const raw = input.trim().toLowerCase().replace(/\.$/, '');
  if (!raw) return no('Enter a domain name.');
  if (raw.length > 1000) return no('That domain name is too long.');
  if (raw.includes('://')) return no('Leave out "http://" or "https://".');
  if (raw.includes('*')) return no('Wildcard domains are not supported.');
  if (/[\s/\\?#@%]/.test(raw))
    return no('Enter only the domain name, with no path, spaces or symbols.');
  if (raw.startsWith('[') || isIP(raw))
    return no('IP addresses cannot be used. Enter a domain name.');
  if (raw.includes(':')) return no('Leave out the port number.');

  const hostname = domainToASCII(raw).replace(/\.$/, '');
  if (!hostname) return no('That is not a valid domain name.');
  if (isIP(hostname))
    return no('IP addresses cannot be used. Enter a domain name.');
  if (hostname.length > MAX_HOSTNAME)
    return no('That domain name is too long.');
  const labels = hostname.split('.');
  if (labels.length < 2)
    return no('Enter a full domain name, such as events.yourclub.com.');
  if (!labels.every((l) => LABEL.test(l)))
    return no(
      'Each part may use letters, numbers and hyphens (not at the start or end), up to 63 characters.',
    );
  const tld = labels[labels.length - 1];
  if (!/^(?:[a-z]{2,63}|xn--[a-z0-9-]{2,59})$/.test(tld))
    return no('That domain ending is not valid.');
  if (RESERVED_TLDS.has(tld))
    return no('That name is reserved for private networks.');
  if (ownHosts.some((own) => isSameOrSubdomain(hostname, own)))
    return no('That domain belongs to GoAthletix and cannot be connected.');

  return { ok: true, hostname, display: domainToUnicode(hostname) };
}
