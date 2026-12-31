import { HttpException } from '@nestjs/common';
import type { SupabaseService } from '../supabase.service';
import { AuditLogService } from './audit/audit-log.service';
import { ManualDomainHosting } from './domains/domain-hosting';
import { DomainsService } from './domains/domains.service';
import { CertificatesService } from './certificates/certificates.service';
import { WhatsappTemplatesService } from './communications/whatsapp-templates.service';
import { CommunicationsService } from './communications/communications.service';
import { EventDayService } from './event-day/event-day.service';
import { OrganiserCouponsService } from './organiser-coupons.service';
import { OrganiserEventLifecycleService } from './organiser-event-lifecycle.service';
import { OrganiserEventsService } from './organiser-events.service';
import { OrganiserParticipantsService } from './organiser-participants.service';
import { ParticipantsAdminService } from './participants-admin/participants-admin.service';
import { ImportHistoryService } from './participants-admin/import-history.service';
import { CouponExtrasService } from './registrations-admin/coupon-extras.service';
import { RegistrationsAdminService } from './registrations-admin/registrations-admin.service';
import { ClickTrackingService } from './growth/click-tracking.service';
import { InsightsService } from './growth/insights.service';
import { LuckyDrawService } from './growth/lucky-draw.service';
import { TrackingLinksService } from './growth/tracking-links.service';
import { TrafficService } from './growth/traffic.service';
import { ApiKeysService } from './platform/api-keys.service';
import { ReportsService } from './reports/reports.service';
import { EntryService } from './entry/entry.service';
import { QuestionsInboxService } from './questions/questions.service';
import { InvitationsService } from './team/invitations.service';
import { TeamService } from './team/team.service';
import { TicketTypesService } from './ticket-types/ticket-types.service';
import { WaiversService } from './waivers/waivers.service';
import { DeskWaiversService } from './waivers/desk-waivers.service';
import { DiscountsService } from './discounts/discounts.service';
import { VirtualService } from './virtual/virtual.service';
import { OWNERSHIP } from './ownership-registry';
import { RacePhotosService } from './race-photos/race-photos.service';
import { SeriesService } from './series/series.service';
import { WebhooksService } from './webhooks/webhooks.service';

/**
 * Tenant isolation (GA-071 WP12). The backend reaches the database with the service key, so every
 * organiser service has to scope its own queries. This file replays each method that takes an id
 * other than :organizerId against a database that owns nothing for the calling organiser, as if the
 * id belonged to somebody else, and checks three things:
 *   1. the call is refused with 403/404 (or, for filters, still answers without leaking);
 *   2. the first lookup is filtered by organizer_id = the caller;
 *   3. no write is issued that is not itself filtered by organizer_id, and no RPC runs.
 * Add a case here (and an entry in ownership-registry.ts) for every new organiser route.
 */

const ORG = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';
const OTHER_USER = '99999999-9999-4999-8999-999999999999';
// Ids that exist in the database but belong to some other organiser.
const EVT = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const TICKET = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OBJ = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

type Op = [string, unknown[]];
interface Query {
  table: string;
  ops: Op[];
}

const WRITES = ['insert', 'update', 'upsert', 'delete'];
const orgColumn = /(^|\.)organizer_id$/;

function foreignWorld(respond: (q: Query) => unknown = () => null): {
  supabase: SupabaseService;
  queries: Query[];
  rpcs: string[];
} {
  const queries: Query[] = [];
  const rpcs: string[] = [];
  const from = (table: string) => {
    const query: Query = { table, ops: [] };
    queries.push(query);
    const target: Record<string, unknown> = {
      then: (done: (r: unknown) => unknown, fail?: (e: unknown) => unknown) =>
        Promise.resolve({
          data: respond(query),
          error: null,
          count: 0,
        }).then(done, fail),
    };
    const self: unknown = new Proxy(target, {
      get(t, prop: string) {
        if (prop in t) return t[prop];
        return (...args: unknown[]) => {
          query.ops.push([prop, args]);
          return self;
        };
      },
    });
    return self;
  };
  const rpc = (name: string) => {
    rpcs.push(name);
    return Promise.resolve({ data: null, error: null });
  };
  const auth = {
    admin: {
      getUserById: () => Promise.resolve({ data: { user: null }, error: null }),
      listUsers: () => Promise.resolve({ data: { users: [] }, error: null }),
    },
  };
  return {
    supabase: {
      client: { from, rpc, auth },
    } as unknown as SupabaseService,
    queries,
    rpcs,
  };
}

const isWrite = (q: Query) => q.ops.some(([name]) => WRITES.includes(name));
const isOrgScoped = (q: Query) =>
  q.ops.some(
    ([name, args]) =>
      name === 'eq' && orgColumn.test(String(args[0])) && args[1] === ORG,
  );

async function denied(promise: Promise<unknown>): Promise<void> {
  const result = await promise.then(
    () => 'resolved' as const,
    (e: unknown) => e,
  );
  expect(result).not.toBe('resolved');
  expect(result).toBeInstanceOf(HttpException);
  expect([403, 404]).toContain((result as HttpException).getStatus());
}

function owners(q: Query): unknown {
  // The caller is an active owner of ORG; nobody else has a membership row.
  if (q.table !== 'organizer_members') return null;
  const user = q.ops.find(([n, a]) => n === 'eq' && a[0] === 'user_id');
  return user && user[1][1] === USER
    ? { role: 'owner', status: 'active' }
    : null;
}

interface Case {
  /** Controller.handler, the key used in ownership-registry.ts. */
  id: string;
  /** 'refuse': a foreign id must be answered 403/404. 'scoped': a foreign filter must stay inside the organiser. */
  kind: 'refuse' | 'scoped';
  respond?: (q: Query) => unknown;
  run: (supabase: SupabaseService) => Promise<unknown>;
}

const dto = <T = never>(value: object) => value as unknown as T;

/** Refusal happens before any DNS lookup, so the resolver is never used here. */
const domains = (s: SupabaseService) =>
  new DomainsService(s, dto({}), new ManualDomainHosting());

const CASES: Case[] = [
  // ---- events and lifecycle
  {
    id: 'OrganiserEventsController.get',
    kind: 'refuse',
    run: (s) => new OrganiserEventsService(s).get(ORG, EVT),
  },
  {
    id: 'OrganiserEventsController.update',
    kind: 'refuse',
    run: (s) =>
      new OrganiserEventsService(s).update(ORG, EVT, dto({ title: 'x' }), USER),
  },
  {
    id: 'OrganiserEventsController.publish',
    kind: 'refuse',
    run: (s) => new OrganiserEventsService(s).publish(ORG, EVT),
  },
  ...(
    [
      [
        'OrganiserEventsController.unpublish',
        (l: OrganiserEventLifecycleService) => l.unpublish(ORG, USER, EVT),
      ],
      [
        'OrganiserEventsController.pauseSales',
        (l: OrganiserEventLifecycleService) => l.pauseSales(ORG, USER, EVT),
      ],
      [
        'OrganiserEventsController.resumeSales',
        (l: OrganiserEventLifecycleService) => l.resumeSales(ORG, USER, EVT),
      ],
      [
        'OrganiserEventsController.cancel',
        (l: OrganiserEventLifecycleService) =>
          l.cancel(ORG, USER, EVT, dto({ reason: 'weather' })),
      ],
      [
        'OrganiserEventsController.postpone',
        (l: OrganiserEventLifecycleService) =>
          l.postpone(ORG, USER, EVT, dto({ new_start_date: '2099-01-01' })),
      ],
      [
        'OrganiserEventsController.duplicate',
        (l: OrganiserEventLifecycleService) => l.duplicate(ORG, USER, EVT),
      ],
      [
        'OrganiserEventsController.remove',
        (l: OrganiserEventLifecycleService) => l.remove(ORG, USER, EVT),
      ],
    ] as Array<
      [string, (l: OrganiserEventLifecycleService) => Promise<unknown>]
    >
  ).map(([handler, call]): Case => ({
    id: handler,
    kind: 'refuse',
    run: (s) =>
      call(
        new OrganiserEventLifecycleService(s, new OrganiserEventsService(s)),
      ),
  })),
  // ---- participants, bibs, coupons
  {
    id: 'OrganiserOpsController.update',
    kind: 'refuse',
    run: (s) =>
      new OrganiserParticipantsService(s).update(
        ORG,
        TICKET,
        dto({ bib: '7' }),
      ),
  },
  {
    id: 'OrganiserOpsController.assignBibs',
    kind: 'refuse',
    run: (s) =>
      new OrganiserParticipantsService(s).assignBibs(
        ORG,
        dto({ eventId: EVT, start: 1 }),
      ),
  },
  {
    id: 'OrganiserOpsController.updateCoupon',
    kind: 'refuse',
    run: (s) => new OrganiserCouponsService(s).setActive(ORG, OBJ, false),
  },
  {
    id: 'OrganiserOpsController.createCoupon',
    kind: 'refuse',
    run: (s) =>
      new OrganiserCouponsService(s).create(
        ORG,
        dto({
          code: 'ABC',
          discount_type: 'flat',
          discount_value: 5,
          event_id: EVT,
        }),
      ),
  },
  {
    id: 'OrganiserOpsController.list',
    kind: 'scoped',
    run: (s) =>
      new OrganiserParticipantsService(s).list(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'OrganiserOpsController.stats',
    kind: 'scoped',
    run: (s) =>
      new OrganiserParticipantsService(s).stats(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'OrganiserOpsController.overview',
    kind: 'scoped',
    run: (s) =>
      new OrganiserParticipantsService(s).overview(ORG, dto({ eventId: EVT })),
  },
  // ---- registrations admin (cancel, restore, mark paid, change requests, redemptions)
  {
    id: 'RegistrationsAdminController.cancel',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).cancel(ORG, TICKET, USER, dto({})),
  },
  {
    id: 'RegistrationsAdminController.restore',
    kind: 'refuse',
    run: (s) => new RegistrationsAdminService(s).restore(ORG, TICKET, USER),
  },
  {
    id: 'RegistrationsAdminController.markPaid',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).markPaid(ORG, EVT, TICKET, USER),
  },
  {
    id: 'RegistrationsAdminController.resendTicket',
    kind: 'refuse',
    run: (s) => new RegistrationsAdminService(s).resendTicket(ORG, EVT, TICKET),
  },
  {
    id: 'RegistrationsAdminController.moveTicketType',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).moveTicketType(
        ORG,
        EVT,
        TICKET,
        USER,
        dto({ toCategoryId: OBJ }),
      ),
  },
  {
    id: 'RegistrationsAdminController.changeRequests',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).listChangeRequests(ORG, EVT, dto({})),
  },
  {
    id: 'RegistrationsAdminController.decide',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).decide(
        ORG,
        OBJ,
        USER,
        dto({ approve: true }),
      ),
  },
  {
    id: 'RegistrationsAdminController.redemptions',
    kind: 'refuse',
    run: (s) => new CouponExtrasService(s).redemptions(ORG, OBJ, dto({})),
  },
  {
    id: 'RegistrationsAdminController.cancellationRequests',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).listCancellationRequests(
        ORG,
        EVT,
        dto({}),
      ),
  },
  {
    id: 'RegistrationsAdminController.decideCancellation',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).decideCancellation(
        ORG,
        EVT,
        OBJ,
        USER,
        dto({ approve: false }),
      ),
  },
  {
    id: 'RegistrationsAdminController.transfer',
    kind: 'refuse',
    run: (s) =>
      new RegistrationsAdminService(s).transferTicket(
        ORG,
        EVT,
        TICKET,
        USER,
        dto({
          newHolderName: 'Guest',
          newHolderEmail: 'guest@example.com',
        }),
      ),
  },
  // ---- participants admin (add, import, export)
  {
    id: 'ParticipantsAdminController.add',
    kind: 'refuse',
    run: (s) =>
      new ParticipantsAdminService(s).addManual(ORG, EVT, USER, dto({})),
  },
  {
    id: 'ParticipantsAdminController.import',
    kind: 'refuse',
    run: (s) =>
      new ParticipantsAdminService(s).importRows(
        ORG,
        EVT,
        USER,
        dto({ rows: [] }),
      ),
  },
  {
    id: 'ParticipantsAdminController.export',
    kind: 'refuse',
    run: (s) => new ParticipantsAdminService(s).exportCsv(ORG, EVT, USER),
  },
  {
    id: 'ParticipantsAdminController.imports',
    kind: 'refuse',
    run: (s) => new ImportHistoryService(s).list(ORG, EVT),
  },
  {
    id: 'ParticipantsAdminController.rollback',
    kind: 'refuse',
    run: (s) => new ImportHistoryService(s).rollback(ORG, EVT, OBJ, USER),
  },
  {
    id: 'ParticipantsAdminController.completeness',
    kind: 'refuse',
    run: (s) => new ImportHistoryService(s).completeness(ORG, EVT),
  },
  {
    id: 'GrowthController.trafficReport',
    kind: 'refuse',
    run: (s) => new TrafficService(s).report(ORG, dto({ eventId: EVT })),
  },
  // ---- ticket types
  {
    id: 'TicketTypesController.list',
    kind: 'refuse',
    run: (s) => new TicketTypesService(s).list(ORG, EVT),
  },
  {
    id: 'TicketTypesController.create',
    kind: 'refuse',
    run: (s) =>
      new TicketTypesService(s).create(
        ORG,
        USER,
        EVT,
        dto({ name: 'Early', priceInr: 0 }),
      ),
  },
  {
    id: 'TicketTypesController.update',
    kind: 'refuse',
    run: (s) =>
      new TicketTypesService(s).update(ORG, USER, EVT, OBJ, dto({ name: 'x' })),
  },
  // ---- communications
  {
    id: 'CommunicationsController.preview',
    kind: 'refuse',
    run: (s) =>
      new CommunicationsService(s).preview(
        ORG,
        EVT,
        dto({ channel: 'email', body: 'hello there' }),
      ),
  },
  {
    id: 'CommunicationsController.create',
    kind: 'refuse',
    run: (s) =>
      new CommunicationsService(s).create(
        ORG,
        USER,
        EVT,
        dto({ channel: 'email', subject: 'Hi', body: 'hello there' }),
      ),
  },
  {
    id: 'CommunicationsController.get',
    kind: 'refuse',
    run: (s) => new CommunicationsService(s).get(ORG, OBJ),
  },
  {
    id: 'CommunicationsController.cancel',
    kind: 'refuse',
    run: (s) => new CommunicationsService(s).cancel(ORG, USER, OBJ),
  },
  {
    id: 'CommunicationsController.list',
    kind: 'refuse',
    run: (s) => new CommunicationsService(s).list(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'CommunicationsController.log',
    kind: 'refuse',
    run: (s) =>
      new CommunicationsService(s).log(ORG, USER, dto({ eventId: EVT })),
  },
  {
    id: 'CommunicationsController.messages',
    kind: 'refuse',
    run: (s) =>
      new CommunicationsService(s).messages(
        ORG,
        EVT,
        dto({ ticketId: TICKET }),
      ),
  },
  {
    id: 'CommunicationsController.messagesSummary',
    kind: 'refuse',
    run: (s) =>
      new CommunicationsService(s).messagesSummary(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'WhatsappTemplatesController.update',
    kind: 'refuse',
    run: (s) =>
      new WhatsappTemplatesService(s).update(
        ORG,
        USER,
        OBJ,
        dto({ body: 'Hi {{participant_name}}' }),
      ),
  },
  {
    id: 'WhatsappTemplatesController.remove',
    kind: 'refuse',
    run: (s) => new WhatsappTemplatesService(s).remove(ORG, USER, OBJ),
  },
  // ---- GA-077: discounts, virtual activities, desk waivers
  {
    id: 'DiscountsController.list',
    kind: 'refuse',
    run: (s) => new DiscountsService(s).list(ORG, EVT),
  },
  {
    id: 'DiscountsController.create',
    kind: 'refuse',
    run: (s) =>
      new DiscountsService(s).create(ORG, USER, EVT, dto({ kind: 'group' })),
  },
  {
    id: 'DiscountsController.update',
    kind: 'refuse',
    run: (s) => new DiscountsService(s).setActive(ORG, USER, EVT, OBJ, false),
  },
  {
    id: 'DiscountsController.remove',
    kind: 'refuse',
    run: (s) => new DiscountsService(s).remove(ORG, USER, EVT, OBJ),
  },
  {
    id: 'VirtualController.list',
    kind: 'refuse',
    run: (s) => new VirtualService(s).list(ORG, EVT),
  },
  {
    id: 'VirtualController.settings',
    kind: 'refuse',
    run: (s) => new VirtualService(s).setVirtual(ORG, USER, EVT, true),
  },
  {
    id: 'VirtualController.decide',
    kind: 'refuse',
    run: (s) =>
      new VirtualService(s).decide(
        ORG,
        USER,
        EVT,
        OBJ,
        dto({ decision: 'approve' }),
      ),
  },
  {
    id: 'DeskWaiversController.forTicket',
    kind: 'refuse',
    run: (s) =>
      new DeskWaiversService(s, new WaiversService(s)).forTicket(
        ORG,
        EVT,
        TICKET,
      ),
  },
  {
    id: 'DeskWaiversController.record',
    kind: 'refuse',
    run: (s) =>
      new DeskWaiversService(s, new WaiversService(s)).record(
        ORG,
        EVT,
        USER,
        TICKET,
        OBJ,
        dto({ version: 1 }),
      ),
  },
  // ---- waivers
  {
    id: 'WaiversController.update',
    kind: 'refuse',
    run: (s) =>
      new WaiversService(s).update(ORG, USER, OBJ, dto({ name: 'Waiver 2' })),
  },
  {
    id: 'WaiversController.deactivate',
    kind: 'refuse',
    run: (s) => new WaiversService(s).deactivate(ORG, USER, OBJ),
  },
  {
    id: 'WaiversController.coverage',
    kind: 'refuse',
    run: (s) => new WaiversService(s).coverage(ORG, EVT),
  },
  {
    id: 'WaiversController.record',
    kind: 'refuse',
    run: (s) =>
      new WaiversService(s).recordOffline(ORG, USER, TICKET, OBJ, dto({})),
  },
  {
    id: 'WaiversController.create',
    kind: 'refuse',
    run: (s) =>
      new WaiversService(s).create(
        ORG,
        USER,
        dto({
          name: 'Waiver',
          body: 'I accept the risks of taking part.',
          allEvents: false,
          eventIds: [EVT],
        }),
      ),
  },
  // ---- certificates
  {
    id: 'CertificatesController.update',
    kind: 'refuse',
    run: (s) =>
      new CertificatesService(s).update(ORG, USER, OBJ, dto({ name: 'x' })),
  },
  {
    id: 'CertificatesController.remove',
    kind: 'refuse',
    run: (s) => new CertificatesService(s).remove(ORG, USER, OBJ),
  },
  {
    id: 'CertificatesController.issue',
    kind: 'refuse',
    run: (s) =>
      new CertificatesService(s).issue(
        ORG,
        USER,
        EVT,
        dto({ templateId: OBJ, allFinishers: true }),
      ),
  },
  // ---- team
  {
    id: 'TeamController.update',
    kind: 'refuse',
    respond: owners,
    run: (s) =>
      new TeamService(s, new InvitationsService(s)).update(
        ORG,
        USER,
        OTHER_USER,
        dto({ role: 'viewer' }),
      ),
  },
  {
    id: 'TeamController.deactivate',
    kind: 'refuse',
    respond: owners,
    run: (s) =>
      new TeamService(s, new InvitationsService(s)).deactivate(
        ORG,
        USER,
        OTHER_USER,
      ),
  },
  {
    id: 'TeamController.revokeInvitation',
    kind: 'refuse',
    respond: owners,
    run: (s) =>
      new TeamService(s, new InvitationsService(s)).revokeInvitation(
        ORG,
        USER,
        OBJ,
      ),
  },
  // ---- reports
  {
    id: 'ReportsController.sales',
    kind: 'refuse',
    run: (s) => new ReportsService(s).sales(ORG, EVT, dto({})),
  },
  {
    id: 'ReportsController.refundsDue',
    kind: 'refuse',
    run: (s) => new ReportsService(s).refundsDue(ORG, EVT),
  },
  {
    id: 'ReportsController.participantsCsv',
    kind: 'refuse',
    run: (s) => new ReportsService(s).participantsCsv(ORG, EVT, USER, dto({})),
  },
  {
    id: 'ReportsController.eventSections',
    kind: 'refuse',
    run: (s) => new ReportsService(s).sections(ORG, EVT, dto({})),
  },
  {
    id: 'ReportsController.eventSectionsCsv',
    kind: 'refuse',
    run: (s) =>
      new ReportsService(s).sectionExport(ORG, EVT, USER, 'cities', dto({})),
  },
  // ---- growth: insights, tracking links, lucky draw
  {
    id: 'GrowthController.insightsReport',
    kind: 'refuse',
    run: (s) =>
      new InsightsService(s, new ClickTrackingService(s)).insights(
        ORG,
        dto({ eventId: EVT }),
      ),
  },
  {
    id: 'GrowthController.listLinks',
    kind: 'refuse',
    run: (s) => new TrackingLinksService(s).list(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'GrowthController.createLink',
    kind: 'refuse',
    run: (s) =>
      new TrackingLinksService(s).create(
        ORG,
        USER,
        dto({ eventId: EVT, kind: 'campaign', name: 'Test' }),
      ),
  },
  {
    id: 'GrowthController.updateLink',
    kind: 'refuse',
    run: (s) =>
      new TrackingLinksService(s).update(ORG, USER, OBJ, dto({ name: 'Test' })),
  },
  {
    id: 'GrowthController.listDraws',
    kind: 'refuse',
    run: (s) => new LuckyDrawService(s).list(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'GrowthController.runDraw',
    kind: 'refuse',
    run: (s) =>
      new LuckyDrawService(s).run(ORG, USER, dto({ eventId: EVT, count: 1 })),
  },
  {
    id: 'GrowthController.redrawWinner',
    kind: 'refuse',
    run: (s) => new LuckyDrawService(s).redraw(ORG, USER, OBJ, TICKET, dto({})),
  },
  {
    id: 'GrowthController.winnersCsv',
    kind: 'refuse',
    run: (s) => new LuckyDrawService(s).winnersCsv(ORG, USER, OBJ),
  },
  // ---- event day
  {
    id: 'EventDayController.marks',
    kind: 'refuse',
    run: (s) =>
      new EventDayService(s, new OrganiserParticipantsService(s)).marks(
        ORG,
        EVT,
        dto({}),
      ),
  },
  {
    id: 'EventDayController.mark',
    kind: 'refuse',
    run: (s) =>
      new EventDayService(s, new OrganiserParticipantsService(s)).mark(
        ORG,
        EVT,
        USER,
        dto({ ticketId: TICKET, station: 'checkin', action: 'done' }),
      ),
  },
  {
    id: 'EventDayController.people',
    kind: 'refuse',
    run: (s) =>
      new EventDayService(s, new OrganiserParticipantsService(s)).people(
        ORG,
        EVT,
        dto({}),
      ),
  },
  {
    id: 'EventDayController.history',
    kind: 'refuse',
    run: (s) =>
      new EventDayService(s, new OrganiserParticipantsService(s)).history(
        ORG,
        EVT,
        TICKET,
      ),
  },
  // ---- custom domains (eventId in the body and domainId may belong to another organiser)
  {
    id: 'DomainsController.add',
    kind: 'refuse',
    run: (s) =>
      domains(s).add(ORG, USER, dto({ hostname: 'a.club.org', eventId: EVT })),
  },
  {
    id: 'DomainsController.check',
    kind: 'refuse',
    run: (s) => domains(s).check(ORG, USER, OBJ),
  },
  {
    id: 'DomainsController.remove',
    kind: 'refuse',
    run: (s) => domains(s).remove(ORG, USER, OBJ),
  },
  // ---- ask the organiser (questionId may belong to another organiser)
  {
    id: 'QuestionsController.setStatus',
    kind: 'refuse',
    run: (s) =>
      new QuestionsInboxService(s).setStatus(ORG, USER, OBJ, 'answered'),
  },
  // ---- approval entry and on-spot (applicationId and eventId may belong to another organiser)
  {
    id: 'EntryController.decide',
    kind: 'refuse',
    run: (s) => new EntryService(s).decide(ORG, USER, OBJ, 'approved'),
  },
  {
    id: 'EntryController.onSpot',
    kind: 'refuse',
    run: (s) => new EntryService(s).onSpot(ORG, EVT),
  },
  {
    id: 'EntryController.saveOnSpot',
    kind: 'refuse',
    run: (s) => new EntryService(s).saveOnSpot(ORG, USER, EVT, true, false),
  },
  // ---- GA-077: webhooks, series, race photos (foreign ids in the path or body)
  {
    id: 'WebhooksController.update',
    kind: 'refuse',
    run: (s) =>
      new WebhooksService(s).update(ORG, OBJ, dto({ is_active: false })),
  },
  {
    id: 'WebhooksController.remove',
    kind: 'refuse',
    run: (s) => new WebhooksService(s).remove(ORG, OBJ),
  },
  {
    id: 'WebhooksController.test',
    kind: 'refuse',
    run: (s) => new WebhooksService(s).test(ORG, OBJ),
  },
  {
    id: 'WebhooksController.deliveries',
    kind: 'refuse',
    run: (s) => new WebhooksService(s).deliveries(ORG, OBJ),
  },
  {
    id: 'SeriesController.create',
    kind: 'refuse',
    run: (s) =>
      new SeriesService(s).create(ORG, dto({ name: 'x', eventIds: [EVT] })),
  },
  {
    id: 'SeriesController.update',
    kind: 'refuse',
    run: (s) =>
      new SeriesService(s).update(
        ORG,
        OBJ,
        dto({ name: 'x', eventIds: [EVT] }),
      ),
  },
  {
    id: 'SeriesController.remove',
    kind: 'refuse',
    run: (s) => new SeriesService(s).remove(ORG, OBJ),
  },
  {
    id: 'RacePhotosController.get',
    kind: 'refuse',
    run: (s) => new RacePhotosService(s).get(ORG, EVT),
  },
  {
    id: 'RacePhotosController.saveGalleries',
    kind: 'refuse',
    run: (s) =>
      new RacePhotosService(s).saveGalleries(ORG, EVT, dto({ galleries: [] })),
  },
  {
    id: 'RacePhotosController.addBibLinks',
    kind: 'refuse',
    run: (s) =>
      new RacePhotosService(s).addBibLinks(ORG, EVT, dto({ links: [] })),
  },
  {
    id: 'RacePhotosController.clearBibLinks',
    kind: 'refuse',
    run: (s) => new RacePhotosService(s).clearBibLinks(ORG, EVT),
  },
  // ---- audit
  {
    id: 'AuditLogController.list',
    kind: 'scoped',
    run: (s) => new AuditLogService(s).list(ORG, dto({ eventId: EVT })),
  },
  {
    id: 'AuditLogController.people',
    kind: 'scoped',
    run: (s) => new AuditLogService(s).people(ORG),
  },
  // ---- platform: api keys (revoke uses a keyId that might belong to another organiser)
  {
    id: 'PlatformController.revokeApiKey',
    kind: 'refuse',
    run: (s) => new ApiKeysService(s).revoke(ORG, USER, OBJ),
  },
];

describe('tenant isolation: ids owned by another organiser', () => {
  it.each(CASES.map((c) => [c.id, c] as const))(
    '%s refuses or stays inside the organiser',
    async (_id, c) => {
      const world = foreignWorld(c.respond);
      const outcome = c.run(world.supabase);
      if (c.kind === 'refuse') await denied(outcome);
      else await outcome.catch(() => undefined);

      expect(world.queries.length).toBeGreaterThan(0);
      expect(world.queries.some(isOrgScoped)).toBe(true);
      // The first lookup that touches a tenant table must already be filtered by the organiser.
      const firstTenant = world.queries.find(
        (q) => q.table !== 'organizer_members',
      );
      if (firstTenant && c.kind === 'refuse')
        expect(isOrgScoped(firstTenant)).toBe(true);
      // A write is allowed only when the same statement is filtered by organizer_id; an RPC never runs.
      const loose = world.queries
        .filter((q) => isWrite(q) && !isOrgScoped(q))
        .map((q) => q.table);
      expect(loose).toEqual([]);
      expect(world.rpcs).toEqual([]);
    },
  );

  it('has a case for every registry entry that points at this file', () => {
    const ids = new Set(CASES.map((c) => c.id));
    const missing = Object.entries(OWNERSHIP)
      .filter(
        ([, e]) =>
          'spec' in e &&
          e.spec === 'tenant-isolation.spec.ts' &&
          !ids.has(e.test),
      )
      .map(([route]) => route);
    expect(missing).toEqual([]);
  });
});
