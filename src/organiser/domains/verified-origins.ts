import { Injectable, Logger } from '@nestjs/common';
import { SlidingWindowLimiter } from '../../common/throttle/sliding-window';
import { SupabaseService } from '../../supabase.service';
import { LIVE_STATUSES, ownHosts } from './domains.service';
import { validateHostname } from './hostname';

export const VERIFIED_TTL_MS = 60_000;
export const UNKNOWN_TTL_MS = 30_000;
/** A failed lookup denies, and is not retried for this long. */
export const ERROR_TTL_MS = 5_000;
export const LOOKUP_TIMEOUT_MS = 2_000;
const MAX_ENTRIES = 1000;

/**
 * Is this browser origin a verified organiser domain? Used by CORS for public endpoints only
 * (GA-074). Cached; anything unclear (bad origin, database error, timeout, too many unknown names)
 * answers no.
 */
@Injectable()
export class VerifiedOrigins {
  private readonly logger = new Logger(VerifiedOrigins.name);
  private readonly cache = new Map<string, { ok: boolean; until: number }>();
  private readonly pending = new Map<string, Promise<boolean>>();
  /** Made-up origins must not turn into unlimited database reads. */
  private readonly lookups = new SlidingWindowLimiter(600, 60_000);

  constructor(private readonly supabase: SupabaseService) {}

  isVerified = (origin: string): Promise<boolean> => {
    const hostname = originHostname(origin);
    if (!hostname) return Promise.resolve(false);
    const hit = this.cache.get(hostname);
    if (hit && hit.until > Date.now()) return Promise.resolve(hit.ok);
    let running = this.pending.get(hostname);
    if (!running) {
      if (!this.lookups.hit('all').allowed) return Promise.resolve(false);
      running = this.lookup(hostname).finally(() =>
        this.pending.delete(hostname),
      );
      this.pending.set(hostname, running);
    }
    return running;
  };

  private async lookup(hostname: string): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const query = Promise.resolve(
        this.supabase.client
          .from('organiser_domains')
          .select('id')
          .eq('hostname', hostname)
          .in('status', LIVE_STATUSES)
          .maybeSingle(),
      );
      const timeout = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(
          () => reject(new Error('timed out')),
          LOOKUP_TIMEOUT_MS,
        );
      });
      const { data, error } = await Promise.race([query, timeout]);
      if (error) throw new Error(error.message);
      const ok = Boolean(data);
      this.remember(hostname, ok, ok ? VERIFIED_TTL_MS : UNKNOWN_TTL_MS);
      return ok;
    } catch (e) {
      this.logger.warn(
        `Could not check a domain origin: ${e instanceof Error ? e.message : 'unknown error'}`,
      );
      this.remember(hostname, false, ERROR_TTL_MS);
      return false;
    } finally {
      clearTimeout(timer);
    }
  }

  private remember(hostname: string, ok: boolean, ttl: number) {
    this.cache.delete(hostname);
    if (this.cache.size >= MAX_ENTRIES)
      this.cache.delete(this.cache.keys().next().value as string);
    this.cache.set(hostname, { ok, until: Date.now() + ttl });
  }
}

/** "https://events.club.com" gives "events.club.com". Anything else (http, a port, our own host) is null. */
export function originHostname(origin: string): string | null {
  const match = /^https:\/\/([^/:?#@\s]+)$/i.exec(origin);
  if (!match) return null;
  const checked = validateHostname(match[1], ownHosts());
  // A browser sends the ASCII form in lower case; a trailing dot would be a different origin.
  return checked.ok && checked.hostname === match[1].toLowerCase()
    ? checked.hostname
    : null;
}
