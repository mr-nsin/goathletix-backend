import 'reflect-metadata';
import { RequestMethod, type ExecutionContext } from '@nestjs/common';
import { PATH_METADATA, METHOD_METADATA } from '@nestjs/common/constants';
import { Reflector } from '@nestjs/core';
import { Observable } from 'rxjs';
import { lastValueFrom, of } from 'rxjs';
import type { SupabaseService } from '../../supabase.service';
import { AUDITED_KEY, markAudited } from './audit-context';
import { actionFor, bodyKeys } from './audit-summary';
import { AuditInterceptor } from './audit.interceptor';
import { AuditLogController } from '../../organiser/audit/audit-log.controller';
import { CertificatesController } from '../../organiser/certificates/certificates.controller';
import { PublicUnsubscribeController } from '../../organiser/communications/communications.controller';
import { CommunicationsController } from '../../organiser/communications/communications.controller';
import { EventConfigController } from '../../organiser/event-config/event-config.controller';
import { EventDayController } from '../../organiser/event-day/event-day.controller';
import { OrganiserEventsController } from '../../organiser/organiser-events.controller';
import { OrganiserOpsController } from '../../organiser/organiser-ops.controller';
import { OrganiserController } from '../../organiser/organiser.controller';
import { ParticipantsAdminController } from '../../organiser/participants-admin/participants-admin.controller';
import { RegistrationsAdminController } from '../../organiser/registrations-admin/registrations-admin.controller';
import { ReportsController } from '../../organiser/reports/reports.controller';
import {
  InvitationAcceptController,
  TeamController,
} from '../../organiser/team/team.controller';
import { TicketTypesController } from '../../organiser/ticket-types/ticket-types.controller';
import { VerificationController } from '../../organiser/verification/verification.controller';
import { WaiversController } from '../../organiser/waivers/waivers.controller';
import {
  StaffKycController,
  StaffPanRevealController,
} from '../../staff/staff-kyc.controller';

const ORG = '33333333-3333-4333-8333-333333333333';
const USER = '11111111-1111-4111-8111-111111111111';
const EVENT = '22222222-2222-4222-8222-222222222222';

function setup() {
  const inserts: Record<string, unknown>[] = [];
  let fail = false;
  const supabase = {
    client: {
      from: () => ({
        insert: (row: Record<string, unknown>) => {
          if (fail) return Promise.reject(new Error('db down'));
          inserts.push(row);
          return Promise.resolve({ error: null });
        },
      }),
    },
  } as unknown as SupabaseService;
  const reflector = new Reflector();
  return {
    inserts,
    interceptor: new AuditInterceptor(supabase, reflector),
    breakDb: () => (fail = true),
  };
}

function ctx(
  req: Record<string, unknown>,
  handler: () => void = () => undefined,
  cls: object = class {},
) {
  return {
    getType: () => 'http',
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => handler,
    getClass: () => cls,
  } as unknown as ExecutionContext;
}

const post = (extra: Record<string, unknown> = {}) => ({
  method: 'POST',
  route: { path: '/organiser/:organizerId/events/:eventId/publish' },
  params: { organizerId: ORG, eventId: EVENT },
  user: { id: USER },
  requestId: 'req-12345678',
  body: {
    title: 'Secret title',
    pan: 'ABCDE1234F',
    bank_account: '123',
    ok: 1,
  },
  ...extra,
});

const settle = () => new Promise((r) => setImmediate(r));

describe('actionFor', () => {
  it.each([
    ['POST', '/organiser/:organizerId/events', 'events.create'],
    ['PATCH', '/organiser/:organizerId/events/:eventId', 'events.update'],
    ['DELETE', '/organiser/:organizerId/events/:eventId', 'events.delete'],
    [
      'POST',
      '/organiser/:organizerId/events/:eventId/publish',
      'events.publish',
    ],
    [
      'PUT',
      '/organiser/:organizerId/events/:eventId/ticket-design',
      'events.update_ticket_design',
    ],
    [
      'POST',
      '/staff/organisers/:orgId/kyc/approve',
      'staff_organisers.kyc_approve',
    ],
  ])('%s %s -> %s', (m, t, expected) => {
    expect(actionFor(m, t)).toBe(expected);
    expect(expected).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });
  it('ignores routes outside organiser and staff', () => {
    expect(actionFor('POST', '/registrations')).toBeNull();
  });
});

describe('bodyKeys', () => {
  it('keeps key names only and drops sensitive ones', () => {
    const r = bodyKeys({
      b: 1,
      a: 2,
      pan: 'x',
      bankAccount: 'y',
      access_token: 'z',
      'we ird!': 1,
    });
    expect(r.keys).toEqual(['a', 'b', 'weird']);
    expect(r.redacted).toBe(3);
    expect(JSON.stringify(r)).not.toContain('"x"');
  });
});

describe('AuditInterceptor', () => {
  it('writes one redacted row for a successful mutating request', async () => {
    const { interceptor, inserts } = setup();
    await lastValueFrom(
      interceptor.intercept(ctx(post()), { handle: () => of({ ok: true }) }),
    );
    await settle();
    expect(inserts).toHaveLength(1);
    const row = inserts[0];
    expect(row).toMatchObject({
      organizer_id: ORG,
      event_id: EVENT,
      actor_user_id: USER,
      action: 'events.publish',
      entity_type: 'events',
      entity_id: EVENT,
    });
    const text = JSON.stringify(row);
    expect(text).not.toContain('Secret title');
    expect(text).not.toContain('ABCDE1234F');
    expect(text).not.toContain('bank_account');
    expect(row.changes).toMatchObject({
      keys: ['ok', 'title'],
      redacted_keys: 2,
      request_id: 'req-12345678',
    });
  });

  it('skips reads, failures and handlers that already audited', async () => {
    const { interceptor, inserts } = setup();
    await lastValueFrom(
      interceptor.intercept(ctx(post({ method: 'GET' })), {
        handle: () => of(1),
      }),
    );
    await expect(
      lastValueFrom(
        interceptor.intercept(ctx(post()), {
          handle: () => {
            throw new Error('x');
          },
        }),
      ),
    ).rejects.toThrow();
    await lastValueFrom(
      interceptor.intercept(ctx(post()), {
        handle: () => {
          // an explicit writer ran inside the request
          return new Observable((s) => {
            markAudited();
            s.next(1);
            s.complete();
          });
        },
      }),
    );
    const marked = () => undefined;
    Reflect.defineMetadata(AUDITED_KEY, true, marked);
    await lastValueFrom(
      interceptor.intercept(ctx(post(), marked), { handle: () => of(1) }),
    );
    await settle();
    expect(inserts).toHaveLength(0);
  });

  it('never fails the request when the audit write fails', async () => {
    const { interceptor, breakDb } = setup();
    breakDb();
    const out = await lastValueFrom(
      interceptor.intercept(ctx(post()), { handle: () => of({ ok: 1 }) }),
    );
    await settle();
    expect(out).toEqual({ ok: 1 });
  });
});

/** Every mutating organiser or staff route is either self-audited, covered by the interceptor, or listed with a reason. */
describe('audit coverage of mutating organiser and staff routes', () => {
  const CONTROLLERS = [
    AuditLogController,
    CertificatesController,
    CommunicationsController,
    PublicUnsubscribeController,
    EventConfigController,
    EventDayController,
    OrganiserEventsController,
    OrganiserOpsController,
    OrganiserController,
    ParticipantsAdminController,
    RegistrationsAdminController,
    ReportsController,
    TeamController,
    InvitationAcceptController,
    TicketTypesController,
    VerificationController,
    WaiversController,
    StaffKycController,
    StaffPanRevealController,
  ];
  /** No organiser id in the route, so the interceptor cannot attribute a row. */
  const EXEMPT: Record<string, string> = {
    'POST organiser/applications':
      'creates the organiser; no organiser id exists before the call (open item)',
    'POST organiser/invitations/accept':
      'token route; the invitation service writes its own row',
  };

  const routes: {
    key: string;
    method: string;
    path: string;
    audited: boolean;
  }[] = [];
  for (const controller of CONTROLLERS) {
    const base = String(Reflect.getMetadata(PATH_METADATA, controller) ?? '');
    const classAudited = Boolean(Reflect.getMetadata(AUDITED_KEY, controller));
    for (const name of Object.getOwnPropertyNames(controller.prototype)) {
      const handler = (controller.prototype as Record<string, unknown>)[name];
      if (typeof handler !== 'function') continue;
      const method = Reflect.getMetadata(METHOD_METADATA, handler) as
        RequestMethod | undefined;
      if (method === undefined || method === RequestMethod.GET) continue;
      if (
        ![
          RequestMethod.POST,
          RequestMethod.PUT,
          RequestMethod.PATCH,
          RequestMethod.DELETE,
        ].includes(method)
      )
        continue;
      const sub = String(Reflect.getMetadata(PATH_METADATA, handler) ?? '');
      const path = [base, sub].filter(Boolean).join('/').replace(/\/+/g, '/');
      const verb = RequestMethod[method];
      routes.push({
        key: `${verb} ${path}`,
        method: verb,
        path,
        audited:
          classAudited || Boolean(Reflect.getMetadata(AUDITED_KEY, handler)),
      });
    }
  }
  const scoped = routes.filter((r) => /^(organiser|staff)(\/|$)/.test(r.path));

  it('finds the mutating routes', () => {
    expect(scoped.length).toBeGreaterThan(40);
  });

  it.each(scoped.map((r) => [r.key, r] as const))('%s', (_key, r) => {
    const interceptorCovers =
      /:organizerId|:orgId/.test(r.path) &&
      actionFor(r.method, `/${r.path}`) !== null;
    expect(r.audited || interceptorCovers || r.key in EXEMPT).toBe(true);
  });

  it('exempt routes still exist, so the list cannot go stale', () => {
    for (const key of Object.keys(EXEMPT)) {
      expect(scoped.map((r) => r.key)).toContain(key);
    }
  });
});
