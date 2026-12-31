/**
 * Ownership registry (GA-071 WP12). One entry per organiser route (`Controller.handler`), kept in step
 * with the controllers by route-matrix.spec.ts: `npm test` fails when a route has no entry, when an
 * entry names a route that is gone, or when the named test does not exist.
 *
 *  - { spec, test }: the spec file (path relative to src/organiser) and a string that must appear in
 *    it as a test title or case id. The test must prove an id owned by another organiser is refused
 *    (404/403) or never read or written.
 *  - { organizerOnly }: allowed only for a route whose path has no id except :organizerId; the
 *    OrganiserManagerGuard membership check is the control. Give the reason.
 *
 * A route that reads or writes by an id from its body (not the path) still needs a { spec, test }.
 */
export type OwnershipEntry =
  { spec: string; test: string } | { organizerOnly: string };

const T = 'tenant-isolation.spec.ts';
const tenant = (id: string): OwnershipEntry => ({ spec: T, test: id });
const W = (id: string): OwnershipEntry => ({
  spec: 'workspace/workspace.service.spec.ts',
  test: id,
});

export const OWNERSHIP: Record<string, OwnershipEntry> = {
  'EventUpdatesController.list': {
    spec: 'event-updates/event-updates.spec.ts',
    test: 'EventUpdatesController.list',
  },
  'EventUpdatesController.post': {
    spec: 'event-updates/event-updates.spec.ts',
    test: 'EventUpdatesController.post',
  },
  'EventUpdatesController.remove': {
    spec: 'event-updates/event-updates.spec.ts',
    test: 'EventUpdatesController.remove',
  },
  'RemindersController.get': {
    spec: 'reminders/reminders.spec.ts',
    test: 'RemindersController.get',
  },
  'RemindersController.save': {
    spec: 'reminders/reminders.spec.ts',
    test: 'RemindersController.save',
  },
  'OrganiserCompetitionsController.setVerification': {
    spec: 'competitions/competitions.verify.spec.ts',
    test: 'OrganiserCompetitionsController.setVerification',
  },
  'OrganiserCompetitionsController.verifyResults': {
    spec: 'competitions/competitions.verify.spec.ts',
    test: 'OrganiserCompetitionsController.verifyResults',
  },
  'RefundsController.quote': {
    spec: '../payments/refunds.spec.ts',
    test: 'RefundsController.quote',
  },
  'RefundsController.previewAll': {
    spec: '../payments/refunds.spec.ts',
    test: 'RefundsController.previewAll',
  },
  'RefundsController.refundAll': {
    spec: '../payments/refunds.spec.ts',
    test: 'RefundsController.refundAll',
  },
  'RefundsController.sendExtra': {
    spec: '../payments/extras.spec.ts',
    test: 'RefundsController.sendExtra',
  },
  'RefundsController.send': {
    spec: '../payments/refunds.spec.ts',
    test: 'RefundsController.send',
  },
  'OrganiserUploadsController.upload': {
    spec: '../uploads/uploads.spec.ts',
    test: 'OrganiserUploadsController.upload',
  },
  'OrganiserUploadsController.idProof': {
    spec: '../uploads/uploads.spec.ts',
    test: 'OrganiserUploadsController.idProof',
  },
  'OrganiserUploadsController.photo': {
    spec: '../uploads/uploads.spec.ts',
    test: 'OrganiserUploadsController.photo',
  },
  'LedgerController.addons': {
    spec: '../payments/refunds.spec.ts',
    test: 'LedgerController.addons',
  },
  'LedgerController.statement': {
    organizerOnly: 'filtered by this organiser; the path has no other id',
  },
  // GA-077 stream C: discounts, virtual activities, waiver signing at the desk.
  'DiscountsController.list': tenant('DiscountsController.list'),
  'DiscountsController.create': tenant('DiscountsController.create'),
  'DiscountsController.update': tenant('DiscountsController.update'),
  'DiscountsController.remove': tenant('DiscountsController.remove'),
  'VirtualController.list': tenant('VirtualController.list'),
  'VirtualController.settings': tenant('VirtualController.settings'),
  'VirtualController.decide': tenant('VirtualController.decide'),
  'DeskWaiversController.forTicket': tenant('DeskWaiversController.forTicket'),
  'DeskWaiversController.record': tenant('DeskWaiversController.record'),
  'AuditLogController.list': tenant('AuditLogController.list'),
  'NotificationsController.list': {
    organizerOnly:
      'items of this organiser only; the path has no id but :organizerId',
  },
  'NotificationsController.read': {
    organizerOnly:
      'writes the caller own read mark; the body carries only a time',
  },
  'HelpRequestsController.list': {
    organizerOnly:
      'lists this organiser requests; the path has no id but :organizerId',
  },
  'HelpRequestsController.create': {
    organizerOnly:
      'creates a request owned by :organizerId; the body carries no ids',
  },
  'DomainsController.list': {
    organizerOnly:
      'lists this organiser domains; the path has no id but :organizerId',
  },
  'DomainsController.add': tenant('DomainsController.add'),
  'DomainsController.check': tenant('DomainsController.check'),
  'DomainsController.remove': tenant('DomainsController.remove'),
  'CertificatesController.update': tenant('CertificatesController.update'),
  'CertificatesController.issue': tenant('CertificatesController.issue'),
  'CertificatesController.remove': tenant('CertificatesController.remove'),
  'CommunicationsController.preview': tenant(
    'CommunicationsController.preview',
  ),
  'CommunicationsController.create': tenant('CommunicationsController.create'),
  'CommunicationsController.list': tenant('CommunicationsController.list'),
  'CommunicationsController.get': tenant('CommunicationsController.get'),
  'CommunicationsController.cancel': tenant('CommunicationsController.cancel'),
  'CommunicationsController.log': tenant('CommunicationsController.log'),
  'CommunicationsController.messages': tenant(
    'CommunicationsController.messages',
  ),
  'CommunicationsController.messagesSummary': tenant(
    'CommunicationsController.messagesSummary',
  ),
  'WhatsappTemplatesController.list': {
    organizerOnly:
      'lists this organiser templates; the path has no id but :organizerId',
  },
  'WhatsappTemplatesController.create': {
    organizerOnly:
      'creates a template owned by :organizerId; the body carries no ids',
  },
  'WhatsappTemplatesController.update': tenant(
    'WhatsappTemplatesController.update',
  ),
  'WhatsappTemplatesController.remove': tenant(
    'WhatsappTemplatesController.remove',
  ),
  'EventDayController.marks': tenant('EventDayController.marks'),
  'EventDayController.mark': tenant('EventDayController.mark'),
  'EventDayController.people': tenant('EventDayController.people'),
  'EventDayController.history': tenant('EventDayController.history'),
  'OrganiserEventsController.get': tenant('OrganiserEventsController.get'),
  'OrganiserEventsController.update': tenant(
    'OrganiserEventsController.update',
  ),
  'OrganiserEventsController.publish': tenant(
    'OrganiserEventsController.publish',
  ),
  'OrganiserEventsController.unpublish': tenant(
    'OrganiserEventsController.unpublish',
  ),
  'OrganiserEventsController.pauseSales': tenant(
    'OrganiserEventsController.pauseSales',
  ),
  'OrganiserEventsController.resumeSales': tenant(
    'OrganiserEventsController.resumeSales',
  ),
  'OrganiserEventsController.cancel': tenant(
    'OrganiserEventsController.cancel',
  ),
  'OrganiserEventsController.postpone': tenant(
    'OrganiserEventsController.postpone',
  ),
  'OrganiserEventsController.duplicate': tenant(
    'OrganiserEventsController.duplicate',
  ),
  'OrganiserEventsController.remove': tenant(
    'OrganiserEventsController.remove',
  ),
  'OrganiserOpsController.overview': tenant('OrganiserOpsController.overview'),
  'OrganiserOpsController.list': tenant('OrganiserOpsController.list'),
  'OrganiserOpsController.stats': tenant('OrganiserOpsController.stats'),
  'OrganiserOpsController.update': tenant('OrganiserOpsController.update'),
  'OrganiserOpsController.assignBibs': tenant(
    'OrganiserOpsController.assignBibs',
  ),
  'OrganiserOpsController.createCoupon': tenant(
    'OrganiserOpsController.createCoupon',
  ),
  'OrganiserOpsController.updateCoupon': tenant(
    'OrganiserOpsController.updateCoupon',
  ),
  'ParticipantsAdminController.add': tenant('ParticipantsAdminController.add'),
  'ParticipantsAdminController.import': tenant(
    'ParticipantsAdminController.import',
  ),
  'ParticipantsAdminController.imports': tenant(
    'ParticipantsAdminController.imports',
  ),
  'ParticipantsAdminController.rollback': tenant(
    'ParticipantsAdminController.rollback',
  ),
  'ParticipantsAdminController.completeness': tenant(
    'ParticipantsAdminController.completeness',
  ),
  'ParticipantsAdminController.export': tenant(
    'ParticipantsAdminController.export',
  ),
  'RegistrationsAdminController.cancel': tenant(
    'RegistrationsAdminController.cancel',
  ),
  'RegistrationsAdminController.markPaid': tenant(
    'RegistrationsAdminController.markPaid',
  ),
  'RegistrationsAdminController.resendTicket': tenant(
    'RegistrationsAdminController.resendTicket',
  ),
  'RegistrationsAdminController.moveTicketType': tenant(
    'RegistrationsAdminController.moveTicketType',
  ),
  'RegistrationsAdminController.restore': tenant(
    'RegistrationsAdminController.restore',
  ),
  'RegistrationsAdminController.changeRequests': tenant(
    'RegistrationsAdminController.changeRequests',
  ),
  'RegistrationsAdminController.decide': tenant(
    'RegistrationsAdminController.decide',
  ),
  'RegistrationsAdminController.redemptions': tenant(
    'RegistrationsAdminController.redemptions',
  ),
  'RegistrationsAdminController.cancellationRequests': tenant(
    'RegistrationsAdminController.cancellationRequests',
  ),
  'RegistrationsAdminController.decideCancellation': tenant(
    'RegistrationsAdminController.decideCancellation',
  ),
  'RegistrationsAdminController.transfer': tenant(
    'RegistrationsAdminController.transfer',
  ),
  'ReportsController.sales': tenant('ReportsController.sales'),
  'ReportsController.refundsDue': tenant('ReportsController.refundsDue'),
  'ReportsController.eventSections': tenant('ReportsController.eventSections'),
  'ReportsController.eventSectionsCsv': tenant(
    'ReportsController.eventSectionsCsv',
  ),
  'ReportsController.participantsCsv': tenant(
    'ReportsController.participantsCsv',
  ),
  'GrowthController.insightsReport': tenant('GrowthController.insightsReport'),
  'GrowthController.trafficReport': tenant('GrowthController.trafficReport'),
  'GrowthController.listLinks': tenant('GrowthController.listLinks'),
  'GrowthController.createLink': tenant('GrowthController.createLink'),
  'GrowthController.updateLink': tenant('GrowthController.updateLink'),
  'GrowthController.listDraws': tenant('GrowthController.listDraws'),
  'GrowthController.runDraw': tenant('GrowthController.runDraw'),
  'GrowthController.redrawWinner': tenant('GrowthController.redrawWinner'),
  'GrowthController.winnersCsv': tenant('GrowthController.winnersCsv'),
  'TeamController.revokeInvitation': tenant('TeamController.revokeInvitation'),
  'TeamController.update': tenant('TeamController.update'),
  'TeamController.deactivate': tenant('TeamController.deactivate'),
  'TicketTypesController.list': tenant('TicketTypesController.list'),
  'TicketTypesController.create': tenant('TicketTypesController.create'),
  'TicketTypesController.update': tenant('TicketTypesController.update'),
  'WaiversController.create': tenant('WaiversController.create'),
  'WaiversController.update': tenant('WaiversController.update'),
  'WaiversController.deactivate': tenant('WaiversController.deactivate'),
  'WaiversController.coverage': tenant('WaiversController.coverage'),
  'WaiversController.record': tenant('WaiversController.record'),
  // Event configuration: one test walks every method against an event of another organiser.
  'EventConfigController.getSettings': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putSettings': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getFeedback': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getLanding': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putLanding': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getLandingResults': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'LandingDefaultsController.getDefaults': {
    organizerOnly:
      'reads this organiser own default; the path has no id but :organizerId',
  },
  'LandingDefaultsController.putDefaults': {
    organizerOnly: 'writes this organiser own default; the body carries no ids',
  },
  'EventConfigController.getFees': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putFees': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getTabs': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putTabs': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getSurvey': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putSurvey': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getDivisions': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putDivisions': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getTicketDesign': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putTicketDesign': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getNumberScheme': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putNumberScheme': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.getForm': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  'EventConfigController.putForm': {
    spec: 'event-config/event-config.service.spec.ts',
    test: 'returns 404 for every method when the event is not the organiser',
  },
  // Body ids: the event ids in an invitation to a check-in member are checked against the organiser.
  'TeamController.invite': {
    spec: 'team/invitations.service.spec.ts',
    test: 'limits a check_in invitation to events of this organiser',
  },
  'CertificatesController.list': {
    organizerOnly: 'certificate templates are listed by organizer_id only',
  },
  'CertificatesController.create': {
    organizerOnly:
      'a template is created under the caller organizer_id; no other id in the request',
  },
  'OrganiserEventsController.list': {
    organizerOnly: 'lists rows filtered by organizer_id',
  },
  'OrganiserEventsController.create': {
    organizerOnly:
      'inserts with organizer_id from the route; ticket categories are created with the new event',
  },
  'OrganiserOpsController.listCoupons': {
    organizerOnly: 'lists rows filtered by organizer_id',
  },
  'ReportsController.summary': {
    organizerOnly: 'sums only the events of the organizer in the route',
  },
  'ReportsController.sections': {
    organizerOnly: 'reads only the events of the organizer in the route',
  },
  'ReportsController.sectionsCsv': {
    organizerOnly: 'exports only the events of the organizer in the route',
  },
  'TeamController.list': {
    organizerOnly: 'lists members filtered by organizer_id',
  },
  'TeamController.listInvitations': {
    organizerOnly: 'lists invitations filtered by organizer_id',
  },
  'WaiversController.list': {
    organizerOnly: 'lists waivers filtered by organizer_id',
  },
  'VerificationController.get': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.profile': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.pan': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.address': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.bank': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.company': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.gst': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  'VerificationController.submit': {
    organizerOnly:
      'verification rows are keyed by organizer_id only; no other id in the request',
  },
  // Verification documents: see verification/documents.spec.ts.
  'OrganiserDocumentsController.list': {
    spec: 'verification/documents.spec.ts',
    test: 'OrganiserDocumentsController.list',
  },
  'OrganiserDocumentsController.upload': {
    spec: 'verification/documents.spec.ts',
    test: 'OrganiserDocumentsController.upload',
  },
  'OrganiserDocumentsController.link': {
    spec: 'verification/documents.spec.ts',
    test: 'OrganiserDocumentsController.link',
  },
  'OrganiserDocumentsController.remove': {
    spec: 'verification/documents.spec.ts',
    test: 'OrganiserDocumentsController.remove',
  },
  // Workspace pages (war room, task manager, recycle bin, branding): see workspace/workspace.service.spec.ts.
  'WarRoomController.snapshot': W('WarRoomController.snapshot'),
  'TasksController.list': W('TasksController.list'),
  'TasksController.create': W('TasksController.create'),
  'TasksController.template': W('TasksController.template'),
  'TasksController.update': W('TasksController.update'),
  'TasksController.remove': W('TasksController.remove'),
  'RecycleBinController.list': {
    organizerOnly: 'lists archived events filtered by organizer_id',
  },
  'RecycleBinController.restore': W('RecycleBinController.restore'),
  'RecycleBinController.purge': W('RecycleBinController.purge'),
  'PublicPageController.get': {
    organizerOnly: 'reads rows keyed by the organizer id from the route only',
  },
  'PublicPageController.save': {
    organizerOnly:
      'writes the row keyed by the organizer id from the route only',
  },
  'BrandingController.get': {
    organizerOnly: 'reads the organizers row with the id from the route only',
  },
  'BrandingController.save': {
    organizerOnly: 'updates the organizers row with the id from the route only',
  },
  'ProfileController.get': {
    organizerOnly: 'reads the organizers row with the id from the route only',
  },
  'ProfileController.save': {
    organizerOnly: 'updates the organizers row with the id from the route only',
  },
  'AuditLogController.people': tenant('AuditLogController.people'),
  // Platform (GA-071 WP?): API keys and participant-hub summary.
  'PlatformController.createApiKey': {
    organizerOnly:
      'inserts under the caller organizer_id; no other id in the request',
  },
  'PlatformController.listApiKeys': {
    organizerOnly: 'lists rows filtered by organizer_id',
  },
  'PlatformController.revokeApiKey': tenant('PlatformController.revokeApiKey'),
  'PlatformController.participantHubSummary': {
    organizerOnly: 'reads events and tickets filtered by organizer_id only',
  },

  // GA-071 WP11: competitions — results, waitlist, team rosters. Each route proves event ownership
  // via assertEvent before touching the row.
  'OrganiserCompetitionsController.listResults': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.listResults',
  },
  'OrganiserCompetitionsController.uploadResults': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.uploadResults',
  },
  'OrganiserCompetitionsController.deleteResult': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.deleteResult',
  },
  'OrganiserCompetitionsController.listWaitlist': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.listWaitlist',
  },
  'OrganiserCompetitionsController.promoteWaitlist': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.promoteWaitlist',
  },
  'OrganiserCompetitionsController.cancelWaitlist': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.cancelWaitlist',
  },
  'OrganiserCompetitionsController.updateResult': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.updateResult',
  },
  'OrganiserCompetitionsController.updateTeamMember': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.updateTeamMember',
  },
  'OrganiserCompetitionsController.teamRosters': {
    spec: 'competitions/competitions.tenant.spec.ts',
    test: 'OrganiserCompetitionsController.teamRosters',
  },
  'QuestionsController.list': {
    organizerOnly:
      'lists this organiser questions; the path has no id but :organizerId',
  },
  'QuestionsController.setStatus': tenant('QuestionsController.setStatus'),
  // Approval-based entry and on-spot registration.
  'EntryController.list': {
    organizerOnly: 'lists applications filtered through events.organizer_id',
  },
  'EntryController.decide': tenant('EntryController.decide'),
  'EntryController.onSpot': tenant('EntryController.onSpot'),
  'EntryController.saveOnSpot': tenant('EntryController.saveOnSpot'),
  // GA-077: webhooks, series and race photo links.
  'WebhooksController.list': {
    organizerOnly: 'lists webhooks filtered by organizer_id',
  },
  'WebhooksController.create': {
    organizerOnly:
      'inserts under the caller organizer_id; no other id in the request',
  },
  'WebhooksController.update': tenant('WebhooksController.update'),
  'WebhooksController.remove': tenant('WebhooksController.remove'),
  'WebhooksController.test': tenant('WebhooksController.test'),
  'WebhooksController.deliveries': tenant('WebhooksController.deliveries'),
  'SeriesController.list': {
    organizerOnly: 'lists series and member events filtered by organizer_id',
  },
  'SeriesController.create': tenant('SeriesController.create'),
  'SeriesController.update': tenant('SeriesController.update'),
  'SeriesController.remove': tenant('SeriesController.remove'),
  'RacePhotosController.get': tenant('RacePhotosController.get'),
  'RacePhotosController.saveGalleries': tenant(
    'RacePhotosController.saveGalleries',
  ),
  'RacePhotosController.addBibLinks': tenant(
    'RacePhotosController.addBibLinks',
  ),
  'RacePhotosController.clearBibLinks': tenant(
    'RacePhotosController.clearBibLinks',
  ),
  // GA-076: survey answers and public sign-up forms.
  'SurveysController.preAnswers': {
    spec: 'surveys/surveys.service.spec.ts',
    test: 'SurveysController.preAnswers',
  },
  'SurveysController.postResponses': {
    spec: 'surveys/surveys.service.spec.ts',
    test: 'SurveysController.postResponses',
  },
  'SurveysController.exportPre': {
    spec: 'surveys/surveys.service.spec.ts',
    test: 'SurveysController.exportPre',
  },
  'SurveysController.exportPost': {
    spec: 'surveys/surveys.service.spec.ts',
    test: 'SurveysController.exportPost',
  },
  'SurveysController.createLinks': {
    spec: 'surveys/surveys.service.spec.ts',
    test: 'SurveysController.createLinks',
  },
  'PublicFormsController.list': {
    organizerOnly: 'lists forms filtered by organizer_id',
  },
  'PublicFormsController.save': {
    spec: 'public-forms/public-forms.service.spec.ts',
    test: 'PublicFormsController.save',
  },
  'PublicFormsController.replies': {
    spec: 'public-forms/public-forms.service.spec.ts',
    test: 'PublicFormsController.replies',
  },
  'PublicFormsController.exportReplies': {
    spec: 'public-forms/public-forms.service.spec.ts',
    test: 'PublicFormsController.exportReplies',
  },
};
