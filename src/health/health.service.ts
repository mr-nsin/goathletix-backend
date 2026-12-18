import { Injectable } from '@nestjs/common';
import * as fs from 'fs';
import * as path from 'path';
import { logger } from '../common/log';
import { SupabaseService } from '../supabase.service';

export const READY_TIMEOUT_MS = 3000;

export interface Liveness {
  status: 'ok';
  uptime: number;
  name?: string;
  version?: string;
}

function readPackage(): { name?: string; version?: string } {
  try {
    const file = path.join(__dirname, '..', '..', 'package.json');
    const pkg = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      name?: unknown;
      version?: unknown;
    };
    return {
      name: typeof pkg.name === 'string' ? pkg.name : undefined,
      version: typeof pkg.version === 'string' ? pkg.version : undefined,
    };
  } catch {
    return {};
  }
}

@Injectable()
export class HealthService {
  private readonly pkg = readPackage();

  constructor(private readonly supabase: SupabaseService) {}

  live(): Liveness {
    return {
      status: 'ok',
      uptime: Math.round(process.uptime()),
      ...this.pkg,
    };
  }

  /** True when a one-row read from the database answers within the timeout. Never throws, never returns detail. */
  async databaseUp(
    requestId?: string,
    timeoutMs = READY_TIMEOUT_MS,
  ): Promise<boolean> {
    const controller = new AbortController();
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => {
        controller.abort();
        resolve('timeout');
      }, timeoutMs);
    });
    try {
      const query = Promise.resolve(
        this.supabase.client
          .from('events')
          .select('id')
          .limit(1)
          .abortSignal(controller.signal),
      ).then((r) => (r.error ? ('error' as const) : ('ok' as const)));
      const outcome = await Promise.race([query, timeout]);
      if (outcome !== 'ok')
        logger.error('database ping failed', { requestId, reason: outcome });
      return outcome === 'ok';
    } catch (e) {
      logger.error('database ping failed', {
        requestId,
        reason: e instanceof Error ? e.name : 'error',
      });
      return false;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
