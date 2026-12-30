import * as fs from 'fs';
import * as path from 'path';
import { enumerateRoutes, type MatrixRoute } from './route-matrix';
import { OWNERSHIP } from './ownership-registry';
import { PERMISSIONS } from './permissions';
import { SELLER_CLASSIFICATION } from '../seller/seller-registry';

/**
 * Tenant-isolation matrix (GA-071 WP12). Every controller under src/ is discovered automatically.
 * A route under organiser/:organizerId must sit behind SupabaseAuthGuard + OrganiserManagerGuard, take
 * :organizerId as a UUID, and have an entry in ownership-registry.ts that points at a spec proving an
 * id owned by another organiser is refused. Every other route must be classified below, so a new
 * controller cannot slip in unnoticed. `npm test` fails when any of that is missing.
 */

const routes = enumerateRoutes();
const ORGANISER_PREFIX = 'organiser/:organizerId';
const isOrganiserRoute = (r: MatrixRoute) =>
  r.fullPath === ORGANISER_PREFIX ||
  r.fullPath.startsWith(`${ORGANISER_PREFIX}/`);
const organiserRoutes = routes.filter(isOrganiserRoute);
const otherRoutes = routes.filter((r) => !isOrganiserRoute(r));

type Kind = 'public' | 'user' | 'staff' | 'internal' | 'seller' | 'apikey';
const KIND_GUARD: Record<Kind, string | null> = {
  public: null,
  user: 'SupabaseAuthGuard',
  staff: 'PlatformStaffGuard',
  internal: 'InternalKeyGuard',
  seller: 'SellerManagerGuard',
  apikey: 'ApiKeyGuard',
};

/**
 * Routes outside organiser/:organizerId. `public` ones read public data or are protected by a signed
 * token and the public throttle; `user` ones act on the caller's own rows; none may take :organizerId.
 */
const OTHER: Record<string, { kind: Kind; why: string }> = {
  // GA-075: the seller dashboard routes are checked in depth by src/seller/seller-routes.spec.ts.
  ...SELLER_CLASSIFICATION,
  // GA-077 stream C.
  'PublicDiscountController.quote': {
    kind: 'public',
    why: 'automatic discount for a ticket choice on a published event; rate limited; stores nothing',
  },
  'MyActivityController.view': {
    kind: 'user',
    why: 'the ticket is looked up by buyer_id or attendee_user_id = the caller',
  },
  'MyActivityController.submit': {
    kind: 'user',
    why: 'the ticket is looked up by buyer_id or attendee_user_id = the caller',
  },
  'GuestActivityController.view': {
    kind: 'public',
    why: 'ticket QR token proves possession; rate limited',
  },
  'GuestActivityController.submit': {
    kind: 'public',
    why: 'ticket QR token proves possession; rate limited; one live activity per ticket',
  },
  'PublicApiController.events': {
    kind: 'apikey',
    why: 'read only; the organiser comes from the hashed API key; public-api.spec.ts',
  },
  'PublicApiController.registrations': {
    kind: 'apikey',
    why: 'read only; the event must belong to the key organiser; minimal fields; public-api.spec.ts',
  },
  'AppController.getHello': { kind: 'public', why: 'static greeting' },
  'MeController.getMe': { kind: 'user', why: 'the caller own profile' },
  'EventsController.findAll': { kind: 'public', why: 'published events' },
  'EventsController.findDetails': {
    kind: 'public',
    why: 'published event page',
  },
  'EventsController.findOne': { kind: 'public', why: 'published event' },
  'TaxonomyController.findAllSports': { kind: 'public', why: 'sport list' },
  'PublicCertificatesController.verify': {
    kind: 'public',
    why: 'certificate code lookup; returns name, event and date only',
  },
  'PublicUnsubscribeController.preview': {
    kind: 'public',
    why: 'signed token',
  },
  'PublicUnsubscribeController.unsubscribe': {
    kind: 'public',
    why: 'signed token',
  },
  'PublicCouponController.validate': {
    kind: 'public',
    why: 'answers valid or not for a published event',
  },
  'ParticipantSelfServiceController.code': {
    kind: 'public',
    why: 'mails a one-time code; same answer for any address; rate limited',
  },
  'ParticipantSelfServiceController.verify': {
    kind: 'public',
    why: 'one-time code, five tries; rate limited',
  },
  'ParticipantSelfServiceController.entries': {
    kind: 'public',
    why: 'session token from the code proves the address; rate limited',
  },
  'ParticipantSelfServiceController.update': {
    kind: 'public',
    why: 'session token from the code; only entries whose booking used that address; rate limited',
  },
  'ParticipantSelfServiceController.signOut': {
    kind: 'public',
    why: 'ends only the session whose token is presented',
  },
  'GuestTicketsController.detail': {
    kind: 'public',
    why: 'qr_payload token proves possession; rate limited',
  },
  'GuestTicketsController.request': {
    kind: 'public',
    why: 'qr_payload token proves possession; rate limited; name_correction or cancel only',
  },
  'PublicWaiversController.list': {
    kind: 'public',
    why: 'waivers an event shows at checkout',
  },
  'RegistrationsController.create': {
    kind: 'public',
    why: 'guest registration, rate limited',
  },
  'ConfirmationStylesController.list': {
    kind: 'public',
    why: 'fixed catalogue of confirmation styles, no per-user data; rate limited',
  },
  'BookingFeedbackController.submit': {
    kind: 'public',
    why: 'rating for a ticket id the caller holds; the ticket must be under 7 days old; rate limited; writes one row per ticket',
  },
  'OrganiserController.me': {
    kind: 'user',
    why: 'memberships of the caller only',
  },
  'OrganiserController.apply': {
    kind: 'user',
    why: 'creates an organiser for the caller',
  },
  'InvitationAcceptController.accept': {
    kind: 'user',
    why: 'single-use token bound to the invited email',
  },
  'HolderRegistrationsController.requestCancellation': {
    kind: 'user',
    why: 'holderTicket: the ticket must belong to the caller',
  },
  'HolderRegistrationsController.requestChange': {
    kind: 'user',
    why: 'holderTicket: the ticket must belong to the caller',
  },
  'HolderRegistrationsController.detail': {
    kind: 'user',
    why: 'tickets are read with buyer_id or attendee_user_id = the caller',
  },
  'HolderRegistrationsController.requests': {
    kind: 'user',
    why: 'the ticket is looked up by the caller first',
  },
  'MyTicketsController.list': {
    kind: 'user',
    why: 'lists only tickets where buyer_id or attendee_user_id = the caller',
  },
  'InternalRegistrationsController.releaseExpired': {
    kind: 'internal',
    why: 'shared internal key',
  },
  'StaffKycController.queue': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffKycController.review': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffKycController.approve': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffKycController.reject': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffKycController.reveal': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffKycController.requestMoreInfo': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffPanRevealController.request': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  'StaffPanRevealController.approve': {
    kind: 'staff',
    why: 'platform staff allowlist',
  },
  // HealthController is registered by the health module (GA-071 WP12): public liveness only.
  'PublicClickController.track': {
    kind: 'public',
    why: 'daily click counter for an event page; fixed kind list, no cookie, IP or user id stored; rate limited; always 204',
  },
  'PublicClickController.experiment': {
    kind: 'public',
    why: 'landing page A/B daily counter; event id, variant and kind only; rate limited; always 204',
  },
  'PublicDomainsController.resolve': {
    kind: 'public',
    why: 'custom host to organiser and event ids, verified names only; rate limited',
  },
  'PublicDomainsController.organiserSlugs': {
    kind: 'public',
    why: 'slugs of organisers with public published events, for the sitemap; rate limited',
  },
  'PublicDomainsController.organiserPage': {
    kind: 'public',
    why: 'organiser name, logo and published events; rate limited',
  },
  'FindTicketController.find': {
    kind: 'public',
    why: 'registration id plus matching email or mobile gives the ticket link only; one answer for every failure; rate limited',
  },
  'AskOrganiserController.ask': {
    kind: 'public',
    why: 'stores a question for a published event and echoes nothing; rate limited',
  },
  'PrivacyController.export': {
    kind: 'user',
    why: 'only rows carrying the caller own id',
  },
  'PrivacyController.status': {
    kind: 'user',
    why: 'the caller own deletion request',
  },
  'PrivacyController.request': {
    kind: 'user',
    why: 'records a deletion request for the caller; deletes nothing',
  },
  'HealthController.live': { kind: 'public', why: 'liveness, no data' },
  'HealthController.ready': { kind: 'public', why: 'database ping, no data' },

  // GA-071 WP11: competitions public and user-owned routes.
  'PublicWaitlistController.join': {
    kind: 'public',
    why: 'guest waitlist sign-up for a published event; rate limited',
  },
  'PublicResultsController.list': {
    kind: 'public',
    why: 'published event finish-line results; rate limited',
  },
  'MyTeamMembersController.list': {
    kind: 'user',
    why: 'roster of a team ticket where buyer_id = the caller',
  },
  'MyTeamMembersController.add': {
    kind: 'user',
    why: 'adds to a team ticket where buyer_id = the caller',
  },
  'MyTeamMembersController.remove': {
    kind: 'user',
    why: 'removes from a team ticket where buyer_id = the caller',
  },
  // Approval-based entry.
  'PublicApplicationController.apply': {
    kind: 'public',
    why: 'application for a published event that takes them; returns only the new private link; rate limited',
  },
  'PublicApplicationController.view': {
    kind: 'public',
    why: 'private link token; rate limited',
  },
  // GA-076: private-link survey and public sign-up forms.
  'PublicSurveyController.view': {
    kind: 'public',
    why: 'private link token; event name and questions only; rate limited',
  },
  'PublicSurveyController.submit': {
    kind: 'public',
    why: 'private link token, answers once; rate limited',
  },
  'PublicFormPageController.view': {
    kind: 'public',
    why: 'a switched-on form: organiser, event and intro only; rate limited',
  },
  'PublicFormPageController.reply': {
    kind: 'public',
    why: 'one reply to a switched-on form, nothing echoed; rate limited',
  },
};

// GA-077: public reads for series and race photos.
Object.assign(OTHER, {
  'PublicSeriesController.forEvent': {
    kind: 'public',
    why: 'series of a published public event; rate limited',
  },
  'PublicSeriesController.forOrganiser': {
    kind: 'public',
    why: 'published public events in series; rate limited',
  },
  'PublicRacePhotosController.view': {
    kind: 'public',
    why: 'photo links of a published public event, one BIB at a time; rate limited',
  },
});

// Online payments.
Object.assign(OTHER, {
  'PaymentsController.config': {
    kind: 'public',
    why: 'whether payments are on, and the public key id',
  },
  'PaymentsController.create': {
    kind: 'public',
    why: 'unguessable order id; amount read from the order; rate limited',
  },
  'PaymentsController.verify': {
    kind: 'public',
    why: 'needs a signature made with the key secret; rate limited',
  },
  'PaymentsController.webhook': {
    kind: 'public',
    why: 'needs the webhook signature over the raw body; unlimited so retries land',
  },
});

OTHER['PublicClickController.traffic'] = {
  kind: 'public',
  why: 'adds to a daily total with no visitor id; rate limited',
};

OTHER['IdProofUploadController.upload'] = {
  kind: 'public',
  why: 'stores a checkout document and returns only its name; rate limited',
};

// Ticket link routes: participant photo, team members, add-ons and upgrades.
Object.assign(
  OTHER,
  Object.fromEntries(
    [
      'GuestPhotoController.get',
      'GuestPhotoController.upload',
      'GuestTeamMembersController.list',
      'GuestTeamMembersController.add',
      'GuestTeamMembersController.remove',
      'GuestExtrasController.offer',
      'GuestExtrasController.start',
    ].map((id) => [
      id,
      { kind: 'public' as const, why: 'private ticket link; rate limited' },
    ]),
  ),
);

OTHER['PublicApiController.results'] = {
  kind: 'apikey',
  why: 'read only; the event must belong to the key organiser; no ticket or user ids; public-api.spec.ts',
};
OTHER['StaffDocumentsController.link'] = {
  kind: 'staff',
  why: 'a verification document, for review; audited',
};

const SRC_ORGANISER = __dirname;

describe('route matrix: discovery', () => {
  it('finds the organiser routes it is meant to cover', () => {
    expect(organiserRoutes.length).toBeGreaterThan(80);
  });

  it('classifies every route outside organiser/:organizerId', () => {
    const unknown = otherRoutes.map((r) => r.id).filter((id) => !(id in OTHER));
    expect(unknown).toEqual([]);
  });

  it('has no stale entry in the classification of other routes', () => {
    const known = new Set(otherRoutes.map((r) => r.id));
    const stale = Object.keys(OTHER).filter(
      (id) => !known.has(id) && !id.startsWith('HealthController.'),
    );
    expect(stale).toEqual([]);
  });

  it('keeps other routes off :organizerId and behind the guard they declare', () => {
    const bad: string[] = [];
    for (const r of otherRoutes) {
      const meta = OTHER[r.id];
      if (!meta) continue;
      if (r.pathParams.includes('organizerId')) bad.push(`${r.id} organizerId`);
      const need = KIND_GUARD[meta.kind];
      if (need && !r.guards.includes(need)) bad.push(`${r.id} lacks ${need}`);
      if (meta.kind === 'public' && r.guards.includes('OrganiserManagerGuard'))
        bad.push(`${r.id} public but organiser guard`);
    }
    expect(bad).toEqual([]);
  });
});

describe('route matrix: organiser routes', () => {
  it('sits every route behind SupabaseAuthGuard and OrganiserManagerGuard', () => {
    const bad = organiserRoutes
      .filter(
        (r) =>
          !r.guards.includes('SupabaseAuthGuard') ||
          !r.guards.includes('OrganiserManagerGuard'),
      )
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it('puts the auth guard before the membership guard', () => {
    const bad = organiserRoutes
      .filter(
        (r) =>
          r.guards.indexOf('SupabaseAuthGuard') >
          r.guards.indexOf('OrganiserManagerGuard'),
      )
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it('takes :organizerId as a UUID on every route', () => {
    const bad = organiserRoutes
      .filter((r) => r.uuidPiped.organizerId !== true)
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it('takes every other :...Id path parameter as a UUID', () => {
    const bad: string[] = [];
    for (const r of organiserRoutes)
      for (const p of r.pathParams.filter((x) => /Id$/.test(x)))
        if (r.uuidPiped[p] !== true) bad.push(`${r.id} :${p}`);
    expect(bad).toEqual([]);
  });

  it('names a permission that exists on every route', () => {
    const bad = organiserRoutes
      .filter((r) => !r.permission || !PERMISSIONS.includes(r.permission))
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });
});

describe('route matrix: ownership registry', () => {
  it('has an entry for every organiser route (add one, with a test, for a new route)', () => {
    const missing = organiserRoutes
      .map((r) => r.id)
      .filter((id) => !(id in OWNERSHIP));
    expect(missing).toEqual([]);
  });

  it('has no entry for a route that no longer exists', () => {
    const known = new Set(organiserRoutes.map((r) => r.id));
    expect(Object.keys(OWNERSHIP).filter((id) => !known.has(id))).toEqual([]);
  });

  it('allows organizerOnly only where the path has no other id', () => {
    const bad = organiserRoutes
      .filter((r) => 'organizerOnly' in (OWNERSHIP[r.id] ?? {}))
      .filter((r) => r.pathParams.some((p) => p !== 'organizerId'))
      .map((r) => r.id);
    expect(bad).toEqual([]);
  });

  it('points every other route at a spec file that contains the named test', () => {
    const bad: string[] = [];
    for (const r of organiserRoutes) {
      const entry = OWNERSHIP[r.id];
      if (!entry) continue;
      if ('organizerOnly' in entry) {
        if (entry.organizerOnly.trim().length < 10)
          bad.push(`${r.id}: give a reason`);
        continue;
      }
      const file = path.join(SRC_ORGANISER, entry.spec);
      if (!entry.spec.endsWith('.spec.ts') || !fs.existsSync(file)) {
        bad.push(`${r.id}: ${entry.spec} not found`);
        continue;
      }
      if (!fs.readFileSync(file, 'utf8').includes(entry.test))
        bad.push(`${r.id}: "${entry.test}" not in ${entry.spec}`);
    }
    expect(bad).toEqual([]);
  });

  it('keeps the count of routes with a real ownership test visible', () => {
    const tested = organiserRoutes.filter(
      (r) => OWNERSHIP[r.id] && 'spec' in OWNERSHIP[r.id],
    ).length;
    expect(tested).toBeGreaterThanOrEqual(60);
  });
});
