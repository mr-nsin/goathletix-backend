import 'reflect-metadata';
import { ForbiddenException } from '@nestjs/common';
import type { ExecutionContext, Type } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AuditLogController } from './audit/audit-log.controller';
import { CertificatesController } from './certificates/certificates.controller';
import { CommunicationsController } from './communications/communications.controller';
import { EventConfigController } from './event-config/event-config.controller';
import { EventDayController } from './event-day/event-day.controller';
import { OrganiserEventsController } from './organiser-events.controller';
import { OrganiserOpsController } from './organiser-ops.controller';
import { OrganiserManagerGuard } from './organiser.guard';
import {
  PERMISSION_KEY,
  PERMISSIONS,
  ROLE_PERMISSIONS,
  ROLES,
  denialMessage,
  normaliseRole,
  roleHas,
  rolesWith,
  type OrganiserRole,
  type Permission,
} from './permissions';
import { ParticipantsAdminController } from './participants-admin/participants-admin.controller';
import { RegistrationsAdminController } from './registrations-admin/registrations-admin.controller';
import { ReportsController } from './reports/reports.controller';
import { TeamController } from './team/team.controller';
import { TicketTypesController } from './ticket-types/ticket-types.controller';
import { VerificationController } from './verification/verification.controller';
import { WaiversController } from './waivers/waivers.controller';
import type { SupabaseService } from '../supabase.service';

/**
 * Every controller guarded by OrganiserManagerGuard. A route in these classes without a
 * @RequirePermission() fails the matrix test below, unless it is listed in DEFERRED.
 */
const CONTROLLERS: Array<Type<unknown>> = [
  AuditLogController,
  CertificatesController,
  CommunicationsController,
  EventConfigController,
  EventDayController,
  OrganiserEventsController,
  OrganiserOpsController,
  ParticipantsAdminController,
  RegistrationsAdminController,
  ReportsController,
  TeamController,
  TicketTypesController,
  VerificationController,
  WaiversController,
];

/**
 * Routes another work package is still editing (WP6 event-day, WP7/8 export). They keep the old
 * owner/admin-only rule until the decorator is added; remove each entry when it is done.
 */
const DEFERRED = new Set<string>([]);

interface Route {
  controller: string;
  handler: string;
  method: number;
  path: string;
  permission: Permission | undefined;
  proto: object;
  fn: (...args: unknown[]) => unknown;
}

function routes(): Route[] {
  const out: Route[] = [];
  for (const ctrl of CONTROLLERS) {
    const proto = ctrl.prototype as Record<string, unknown>;
    for (const name of Object.getOwnPropertyNames(proto)) {
      if (name === 'constructor') continue;
      const fn = proto[name] as (...args: unknown[]) => unknown;
      if (typeof fn !== 'function') continue;
      const method = Reflect.getMetadata('method', fn) as number | undefined;
      if (method === undefined) continue;
      out.push({
        controller: ctrl.name,
        handler: name,
        method,
        path: String(Reflect.getMetadata('path', fn)),
        permission: Reflect.getMetadata(PERMISSION_KEY, fn) as
          Permission | undefined,
        proto,
        fn,
      });
    }
  }
  return out;
}

function guardFor(role: string | null, eventIds: string[] | null = null) {
  const calls: string[] = [];
  const from = () => {
    calls.push('from');
    let columns = '';
    const b: Record<string, unknown> = {};
    b.select = (c: string) => {
      columns = c;
      return b;
    };
    b.eq = () => b;
    b.maybeSingle = () =>
      Promise.resolve(
        columns === 'event_ids'
          ? { data: { event_ids: eventIds }, error: null }
          : { data: role ? { role } : null, error: null },
      );
    return b;
  };
  return new OrganiserManagerGuard(
    { client: { from } } as unknown as SupabaseService,
    new Reflector(),
  );
}

function ctxFor(route: Route, params: Record<string, string> = {}) {
  const request = {
    user: { id: 'u1' },
    params: { organizerId: '00000000-0000-4000-8000-0000000000a1', ...params },
  };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
    getHandler: () => route.fn,
    getClass: () => ({}),
    request,
  } as unknown as ExecutionContext & { request: Record<string, unknown> };
}

describe('permission map', () => {
  it('gives the owner every permission and the admin all but bank and team management', () => {
    expect(ROLE_PERMISSIONS.owner).toEqual(PERMISSIONS);
    const missing = PERMISSIONS.filter((p) => !roleHas('admin', p));
    expect(missing.sort()).toEqual(['bank.write', 'team.manage']);
  });

  it('keeps bank.write and team.manage with the owner only', () => {
    expect(rolesWith('bank.write')).toEqual(['owner']);
    expect(rolesWith('team.manage')).toEqual(['owner']);
  });

  it('lets finance read money and export, and nothing that changes data', () => {
    const f = ROLE_PERMISSIONS.finance;
    expect(f).toEqual(
      expect.arrayContaining([
        'finance.read',
        'participants.read',
        'participants.export',
        'coupons.read',
      ]),
    );
    for (const p of PERMISSIONS.filter((x) =>
      /write|send|mark|publish|manage/.test(x),
    ))
      expect(f).not.toContain(p);
  });

  it('lets check_in mark entries and nothing else', () => {
    expect([...ROLE_PERMISSIONS.check_in].sort()).toEqual([
      'checkin.mark',
      'checkin.read',
    ]);
  });

  it('keeps viewer read-only with no export, money or audit', () => {
    for (const p of ROLE_PERMISSIONS.viewer) expect(p).toMatch(/\.read$/);
    expect(ROLE_PERMISSIONS.viewer).not.toContain('participants.export');
    expect(ROLE_PERMISSIONS.viewer).not.toContain('finance.read');
    expect(ROLE_PERMISSIONS.viewer).not.toContain('audit.read');
  });

  it('treats the legacy member role as viewer and an unknown role as nothing', () => {
    expect(normaliseRole('member')).toBe('viewer');
    expect(normaliseRole('check_in')).toBe('check_in');
    expect(normaliseRole('superuser')).toBeNull();
    expect(roleHas(null, 'events.read')).toBe(false);
  });

  it('names what is needed in a refusal', () => {
    const text = denialMessage('viewer', 'participants.export');
    expect(text).toContain('Viewer');
    expect(text).toContain('participants.export');
    expect(text).toContain('Owner, Admin, Finance');
  });
});

describe('route permission matrix', () => {
  const all = routes();

  it('finds the routes it is meant to cover', () => {
    expect(all.length).toBeGreaterThan(80);
  });

  it('has a @RequirePermission on every route outside the deferred list', () => {
    const lacking = all
      .filter((r) => !r.permission)
      .map((r) => `${r.controller}.${r.handler}`)
      .filter(
        (id) => !DEFERRED.has(id) && !DEFERRED.has(`${id.split('.')[0]}.*`),
      );
    expect(lacking).toEqual([]);
  });

  it('only lists deferred routes that still lack a decorator', () => {
    // When the deferred owner adds the decorator, drop the entry from DEFERRED.
    const done = all
      .filter((r) => r.permission)
      .map((r) => `${r.controller}.${r.handler}`)
      .filter(
        (id) => DEFERRED.has(id) || DEFERRED.has(`${id.split('.')[0]}.*`),
      );
    expect(done).toEqual([]);
  });

  it('only uses permissions that exist', () => {
    for (const r of all)
      if (r.permission) expect(PERMISSIONS).toContain(r.permission);
  });

  it('keeps owner and admin access as before on every covered route (admin loses only bank and team changes)', async () => {
    for (const r of all.filter((x) => x.permission)) {
      const ctx = () => ctxFor(r, { eventId: 'e1' });
      await expect(guardFor('owner').canActivate(ctx())).resolves.toBe(true);
      const admin = await guardFor('admin')
        .canActivate(ctx())
        .catch(() => false);
      const adminOnly =
        r.permission === 'bank.write' || r.permission === 'team.manage';
      expect(admin).toBe(!adminOnly);
    }
  });

  it('grants a role access exactly when its permission set holds the route permission', async () => {
    const mismatches: string[] = [];
    for (const r of all.filter((x) => x.permission)) {
      for (const role of ROLES) {
        const result = await guardFor(role)
          .canActivate(ctxFor(r, { eventId: 'e1' }))
          .catch((e: unknown) => e);
        const allowed = result === true;
        if (allowed !== roleHas(role, r.permission!))
          mismatches.push(`${r.controller}.${r.handler} ${role}`);
        if (!allowed) expect(result).toBeInstanceOf(ForbiddenException);
      }
    }
    expect(mismatches).toEqual([]);
  });

  it('never lets a non-owner reach bank, PAN, submit or team changes', async () => {
    const sensitive = all.filter(
      (r) => r.permission === 'bank.write' || r.permission === 'team.manage',
    );
    expect(sensitive.length).toBeGreaterThanOrEqual(7);
    for (const r of sensitive)
      for (const role of ROLES.filter((x) => x !== 'owner'))
        await expect(
          guardFor(role).canActivate(ctxFor(r, { eventId: 'e1' })),
        ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuses a check-in member on export, coupons, bank and team routes with a named permission', async () => {
    const wanted = all.filter((r) =>
      ['coupons.read', 'coupons.write', 'bank.write', 'team.read'].includes(
        r.permission ?? '',
      ),
    );
    for (const r of wanted) {
      const err = await guardFor('check_in')
        .canActivate(ctxFor(r))
        .catch((e: ForbiddenException) => e);
      expect((err as ForbiddenException).message).toContain(r.permission!);
    }
  });
});

describe('event-scoped check-in', () => {
  const route = {
    controller: 'X',
    handler: 'mark',
    method: 1,
    path: 'marks',
    permission: 'checkin.mark',
    proto: {},
    fn: Object.assign(() => undefined, {}),
  } as Route;
  Reflect.defineMetadata(PERMISSION_KEY, 'checkin.mark', route.fn);

  it('allows every event when the member has no list', async () => {
    await expect(
      guardFor('check_in', null).canActivate(ctxFor(route, { eventId: 'e9' })),
    ).resolves.toBe(true);
    await expect(
      guardFor('check_in', []).canActivate(ctxFor(route, { eventId: 'e9' })),
    ).resolves.toBe(true);
  });

  it('allows a listed event and refuses any other', async () => {
    const g = guardFor('check_in', ['e1', 'e2']);
    await expect(g.canActivate(ctxFor(route, { eventId: 'e2' }))).resolves.toBe(
      true,
    );
    await expect(
      g.canActivate(ctxFor(route, { eventId: 'e3' })),
    ).rejects.toThrow(/events an owner chose/);
  });

  it('refuses a limited member on a route with no event in it', async () => {
    await expect(
      guardFor('check_in', ['e1']).canActivate(ctxFor(route)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('does not limit other roles', async () => {
    await expect(
      guardFor('admin', ['e1']).canActivate(ctxFor(route, { eventId: 'e3' })),
    ).resolves.toBe(true);
  });

  it('records the member on the request for the services', async () => {
    const c = ctxFor(route, { eventId: 'e1' });
    await guardFor('check_in', ['e1']).canActivate(c);
    expect(c.request.organiserMember).toEqual({
      role: 'check_in',
      eventIds: ['e1'],
    });
  });
});

describe('undecorated routes', () => {
  const bare = { fn: () => undefined } as unknown as Route;

  it('stay owner or admin only, as before', async () => {
    await expect(guardFor('owner').canActivate(ctxFor(bare))).resolves.toBe(
      true,
    );
    await expect(guardFor('admin').canActivate(ctxFor(bare))).resolves.toBe(
      true,
    );
    for (const role of [
      'finance',
      'check_in',
      'viewer',
      'member',
    ] as OrganiserRole[])
      await expect(
        guardFor(role).canActivate(ctxFor(bare)),
      ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('refuse a non-member and an unknown role', async () => {
    await expect(guardFor(null).canActivate(ctxFor(bare))).rejects.toThrow(
      'Not allowed',
    );
    await expect(guardFor('weird').canActivate(ctxFor(bare))).rejects.toThrow(
      'Not allowed',
    );
  });
});
