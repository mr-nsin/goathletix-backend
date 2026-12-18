import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { writeAudit } from '../../organiser/verification/audit-log';
import { SupabaseService } from '../../supabase.service';
import type { AuthenticatedRequest } from '../../auth/supabase-auth.guard';
import type { RequestWithId } from '../security/request-id';
import { AUDITED_KEY, AuditStore, auditStore } from './audit-context';
import { actionFor, bodyKeys } from './audit-summary';

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type AuditedRequest = AuthenticatedRequest &
  RequestWithId & {
    route?: { path?: string };
    params: Record<string, string>;
  };

/**
 * Backstop: every successful POST/PUT/PATCH/DELETE under /organiser/ or /staff/ that did not write an
 * audit row itself gets one generic row (action from the route, actor, organiser, body KEYS only).
 * A handler that already audits is skipped, either by the @Audited() marker or because an explicit
 * writer ran during the request (markAudited). A failed audit write is logged and never fails the request.
 */
@Injectable()
export class AuditInterceptor implements NestInterceptor {
  private readonly logger = new Logger(AuditInterceptor.name);

  constructor(
    private readonly supabase: SupabaseService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') return next.handle();
    const req = context.switchToHttp().getRequest<AuditedRequest>();
    if (!MUTATING.has(String(req.method).toUpperCase())) return next.handle();
    const selfAudited = this.reflector.getAllAndOverride<boolean>(AUDITED_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (selfAudited) return next.handle();

    const store: AuditStore = { audited: false };
    return new Observable((subscriber) => {
      const inner = auditStore.run(store, () =>
        next.handle().subscribe({
          next: (value) => subscriber.next(value),
          error: (err) => subscriber.error(err),
          complete: () => {
            subscriber.complete();
            if (!store.audited) void this.record(req);
          },
        }),
      );
      return () => inner.unsubscribe();
    });
  }

  /** Public so a spec can await it. Never throws. */
  async record(req: AuditedRequest): Promise<void> {
    const requestId = req.requestId ?? 'none';
    try {
      const route = req.route as { path?: string } | undefined;
      const template = route?.path ?? '';
      const action = actionFor(req.method, template);
      const organizerId = req.params?.organizerId ?? req.params?.orgId;
      const actor = req.user?.id;
      if (!action || !organizerId || !UUID_RE.test(organizerId) || !actor) {
        return;
      }
      const ids = Object.entries(req.params ?? {}).filter(
        ([k, v]) => k !== 'organizerId' && k !== 'orgId' && UUID_RE.test(v),
      );
      const { keys, redacted } = bodyKeys(req.body);
      await writeAudit(this.supabase, {
        organizerId,
        eventId:
          req.params.eventId && UUID_RE.test(req.params.eventId)
            ? req.params.eventId
            : null,
        actorUserId: actor,
        action,
        entityType: action.split('.')[0],
        entityId: ids.length ? ids[ids.length - 1][1] : null,
        summary: `${req.method} ${template}`,
        changes: {
          keys,
          redacted_keys: redacted,
          request_id: requestId,
          auto: true,
        },
      });
      this.logger.log(
        `[${requestId}] audit ${action} organiser=${organizerId}`,
      );
    } catch (err) {
      this.logger.error(`[${requestId}] audit write failed: ${String(err)}`);
    }
  }
}
