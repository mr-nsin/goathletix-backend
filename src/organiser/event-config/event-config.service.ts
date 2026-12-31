import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { SupabaseService } from '../../supabase.service';
import { markAudited } from '../../common/audit/audit-context';
import { isMissingColumn } from '../event-page/event-page.logic';
import {
  DivisionsDto,
  FeesDto,
  FormDto,
  LandingDto,
  NumberSchemeDto,
  SettingsDto,
  SurveyDto,
  TabsDto,
  TicketDesignDto,
} from './dto/event-config.dto';
import { sanitiseTabBody } from './sanitise';
import {
  MAX_LANDING_BYTES,
  defaultLanding,
  normaliseLanding,
  validateLanding,
  type LandingConfig,
  publishedLandingOrNull,
} from './landing';
import { writeAudit } from '../verification/audit-log';
import { istToday } from '../event-lifecycle.logic';
import {
  experimentKey,
  readBase,
  sinceBase,
  sumExperiment,
  type ExperimentBase,
  type ExperimentResults,
} from './landing-experiment';
import {
  CONFIRMATION_TEMPLATES,
  loadConfirmationStyles,
  normaliseConfirmationTemplate,
} from './confirmation-template';
import {
  summariseFeedback,
  type FeedbackRow,
} from '../../registrations/booking-feedback.logic';

type Row = Record<string, unknown>;
type Res<T> = { data: T; error: DbError | null };
interface DbError {
  code?: string;
  message: string;
}

export interface LandingAnswer {
  landing: LandingConfig;
  stored: boolean;
  available: boolean;
  /** Event reads only: the published organiser default this event falls back to. */
  inherited?: LandingConfig | null;
}

const BAD_INPUT_CODES = new Set(['23514', '23505', '23502', '22P02', '23503']);
const CHECK_VIOLATION = '23514';
/** The column still has its 8 KB check until pending SQL 20261228000001 is applied. */
const tooLargeForDatabase = () =>
  new BadRequestException(
    'This page is too large to save until a database update is applied. Shorten some text or remove a section.',
  );

const SETTINGS_DEFAULTS: Row = {
  registration_open: true,
  show_remaining: false,
  buyer_details_only: false,
  application_based: false,
  restricted: false,
  participants_can_edit: true,
  edit_locked_at: null,
  allow_transfer: false,
  allow_cancellation: false,
  refund_on_cancel: false,
  cancellation_rules: [],
  event_day_stations: [],
  allow_offline_registration: true,
  allow_bulk_upload: false,
  allow_coupons: true,
  notify_email: true,
  notify_sms: false,
  notify_whatsapp: false,
  confirmation_template: 'classic',
  locked_fields: [],
  require_id_proof: false,
  sales_end_at: null,
};

const SETTINGS_MAP: Record<string, string> = {
  registrationOpen: 'registration_open',
  showRemaining: 'show_remaining',
  buyerDetailsOnly: 'buyer_details_only',
  applicationBased: 'application_based',
  restricted: 'restricted',
  participantsCanEdit: 'participants_can_edit',
  allowTransfer: 'allow_transfer',
  allowCancellation: 'allow_cancellation',
  refundOnCancel: 'refund_on_cancel',
  allowOfflineRegistration: 'allow_offline_registration',
  allowBulkUpload: 'allow_bulk_upload',
  allowCoupons: 'allow_coupons',
  notifyEmail: 'notify_email',
  notifySms: 'notify_sms',
  notifyWhatsapp: 'notify_whatsapp',
  editLockedAt: 'edit_locked_at',
  eventDayStations: 'event_day_stations',
  confirmationTemplate: 'confirmation_template',
  lockedFields: 'locked_fields',
  requireIdProof: 'require_id_proof',
  salesEndAt: 'sales_end_at',
};

/** Columns that exist only once supabase/pending/*_event_form_fields.sql is applied. */
const PENDING_SETTINGS = [
  'event_day_stations',
  'confirmation_template',
  'locked_fields',
  'require_id_proof',
  'sales_end_at',
];
const PENDING_FORM = ['show_if'];

const without = (row: Row, keys: string[]): Row => {
  const rest = { ...row };
  for (const k of keys) delete rest[k];
  return rest;
};

const DESIGN_MAP: Record<string, string> = {
  accent: 'accent',
  theme: 'theme',
  logoPath: 'logo_path',
  fields: 'fields',
  showQr: 'show_qr',
  tagline: 'tagline',
  note: 'note',
  design: 'design',
};

const SCHEME_MAP: Record<string, string> = {
  enabled: 'enabled',
  prefix: 'prefix',
  startNumber: 'start_number',
  padDigits: 'pad_digits',
  accent: 'accent',
  showName: 'show_name',
  showCategory: 'show_category',
  showTeam: 'show_team',
  showEvent: 'show_event',
  cardSize: 'card_size',
  design: 'design',
};

/** Copies the defined DTO keys to their snake_case columns. */
function mapColumns(dto: object, map: Record<string, string>): Row {
  const out: Row = {};
  for (const [key, column] of Object.entries(map)) {
    const value = (dto as Row)[key];
    if (value !== undefined) out[column] = value;
  }
  return out;
}

function duplicates(values: string[]): boolean {
  return new Set(values).size !== values.length;
}

/**
 * Per-event editor extras. The service key bypasses RLS, so every method first proves the event
 * belongs to the organiser in the route; every write and delete is scoped by `event_id`.
 */
@Injectable()
export class EventConfigService {
  private readonly logger = new Logger(EventConfigService.name);

  constructor(private readonly supabase: SupabaseService) {}

  // ---- settings -------------------------------------------------------

  async getSettings(organizerId: string, eventId: string): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const row = await this.one('event_settings', eventId);
    return row
      ? {
          ...row,
          confirmation_template: normaliseConfirmationTemplate(
            row.confirmation_template,
          ),
        }
      : { event_id: eventId, ...SETTINGS_DEFAULTS };
  }

  async putSettings(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: SettingsDto,
  ): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const rules = dto.cancellationRules;
    if (rules) {
      for (let i = 1; i < rules.length; i++) {
        if (rules[i].daysBefore >= rules[i - 1].daysBefore) {
          throw new BadRequestException(
            'cancellationRules must be in strictly descending daysBefore order',
          );
        }
      }
    }
    if (dto.confirmationTemplate !== undefined) {
      // The database list when confirmation_styles exists, the built-in list otherwise.
      const { styles } = await loadConfirmationStyles(this.supabase.client);
      const known = styles.map((s) => s.key);
      if (
        !known.includes(dto.confirmationTemplate) ||
        !(CONFIRMATION_TEMPLATES as readonly string[]).includes(
          dto.confirmationTemplate,
        )
      ) {
        throw new BadRequestException('Unknown confirmation style');
      }
    }
    const row: Row = { event_id: eventId, ...mapColumns(dto, SETTINGS_MAP) };
    if (rules) {
      row.cancellation_rules = rules.map((r) => ({
        days_before: r.daysBefore,
        refund_pct: r.refundPct,
      }));
    }
    const saved = await this.upsertOne(
      'event_settings',
      row,
      'event_id',
      PENDING_SETTINGS,
    );
    await this.audit(organizerId, eventId, userId, 'settings.update', saved);
    // A write that had to drop the pending column did not store the look: say so by answering with the classic one.
    return {
      ...saved,
      confirmation_template: normaliseConfirmationTemplate(
        saved.confirmation_template,
      ),
    };
  }

  // ---- landing page (GA-074) ------------------------------------------------

  /**
   * The saved landing config, or the Classic draft when nothing is saved. `available` is false while the
   * column is missing (pending SQL 20261224000003 not applied): the editor then says so instead of pretending to save.
   */
  async getLanding(
    organizerId: string,
    eventId: string,
  ): Promise<LandingAnswer> {
    await this.assertEvent(organizerId, eventId);
    const inherited = await this.publishedDefaults(organizerId);
    const { data, error } = (await this.supabase.client
      .from('event_settings')
      .select('landing')
      .eq('event_id', eventId)
      .maybeSingle()) as Res<{ landing: unknown } | null>;
    if (error) {
      if (isMissingColumn(error) || this.isMissingTable(error)) {
        return {
          landing: defaultLanding(),
          stored: false,
          available: false,
          inherited,
        };
      }
      this.fail('get landing', error);
    }
    const raw = data?.landing;
    if (raw === null || raw === undefined) {
      return {
        landing: defaultLanding(),
        stored: false,
        available: true,
        inherited,
      };
    }
    return {
      landing: normaliseLanding(raw),
      stored: true,
      available: true,
      inherited,
    };
  }

  /** The organiser's published default, or null. A missing column or a failed read is simply "no default". */
  private async publishedDefaults(
    organizerId: string,
  ): Promise<LandingConfig | null> {
    const { data, error } = (await this.supabase.client
      .from('organizers')
      .select('landing_defaults')
      .eq('id', organizerId)
      .maybeSingle()) as Res<{ landing_defaults?: unknown } | null>;
    if (error) return null;
    return publishedLandingOrNull(data?.landing_defaults);
  }

  /** The default style every event without its own published page inherits. */
  async getLandingDefaults(organizerId: string): Promise<LandingAnswer> {
    const { data, error } = (await this.supabase.client
      .from('organizers')
      .select('landing_defaults')
      .eq('id', organizerId)
      .maybeSingle()) as Res<{ landing_defaults?: unknown } | null>;
    if (error) {
      if (isMissingColumn(error)) {
        return { landing: defaultLanding(), stored: false, available: false };
      }
      this.fail('get landing defaults', error);
    }
    const raw = data?.landing_defaults;
    if (raw === null || raw === undefined) {
      return { landing: defaultLanding(), stored: false, available: true };
    }
    return { landing: normaliseLanding(raw), stored: true, available: true };
  }

  async putLandingDefaults(
    organizerId: string,
    userId: string,
    dto: LandingDto,
  ): Promise<LandingAnswer> {
    // A default is a style only: A/B tests, added content and pictures belong to one event.
    const config = this.checkedLanding({
      ...dto,
      hero: dto.hero && { ...dto.hero, imageUrl: undefined },
      experiment: undefined,
      blocks: undefined,
      pages: undefined,
    });
    const { data, error } = (await this.supabase.client
      .from('organizers')
      .update({ landing_defaults: config })
      .eq('id', organizerId)
      .select('id')
      .maybeSingle()) as Res<Row | null>;
    if (error) {
      if (isMissingColumn(error)) {
        throw new ServiceUnavailableException(
          'Landing pages need a database update first. Nothing was saved.',
        );
      }
      if (error.code === CHECK_VIOLATION) throw tooLargeForDatabase();
      this.fail('put landing defaults', error);
    }
    if (!data) throw new NotFoundException('Organiser not found');
    await writeAudit(this.supabase, {
      organizerId,
      eventId: null,
      actorUserId: userId,
      action: 'landing.defaults',
      entityType: 'landing',
      entityId: organizerId,
      summary: 'landing.defaults',
      changes: { keys: [config.template, config.status] },
    });
    return { landing: config, stored: true, available: true };
  }

  /**
   * The counts already collected when the current version B was set up, so that changing it starts the
   * comparison again without deleting anything. Kept while version B is unchanged.
   */
  private async experimentBase(
    eventId: string,
    next: LandingConfig,
  ): Promise<ExperimentBase | null> {
    if (!next.experiment) return null;
    const { data, error } = (await this.supabase.client
      .from('event_settings')
      .select('landing')
      .eq('event_id', eventId)
      .maybeSingle()) as Res<{ landing: unknown } | null>;
    if (error) return null; // the save itself reports a missing column
    const previous = data?.landing ? normaliseLanding(data.landing) : null;
    if (
      previous &&
      experimentKey(previous) === experimentKey(next) &&
      previous.experiment
    )
      return readBase(data?.landing);
    if (!next.experiment.enabled) return readBase(data?.landing);
    const counts = await this.experimentRows(eventId);
    if (!counts) return null;
    return { since: istToday(), ...sumExperiment(counts) };
  }

  /** null when the counting table is not there. */
  private async experimentRows(eventId: string): Promise<unknown[] | null> {
    const { data, error } = (await this.supabase.client
      .from('landing_experiment_counts')
      .select('variant, views, register_clicks')
      .eq('event_id', eventId)
      .order('day', { ascending: false })
      .range(0, 999)) as Res<unknown>;
    if (error) {
      if (isMissingColumn(error) || this.isMissingTable(error)) return null;
      this.fail('get landing results', error);
    }
    return Array.isArray(data) ? (data as unknown[]) : [];
  }

  /** A/B test totals for one event. `ready` is false until the counting table exists. */
  async getLandingResults(
    organizerId: string,
    eventId: string,
  ): Promise<ExperimentResults> {
    await this.assertEvent(organizerId, eventId);
    const rows = await this.experimentRows(eventId);
    if (!rows) return { ready: false, ...sumExperiment([]) };
    const stored = (await this.supabase.client
      .from('event_settings')
      .select('landing')
      .eq('event_id', eventId)
      .maybeSingle()) as Res<{ landing: unknown } | null>;
    const base = readBase(stored.data?.landing);
    const totals = sumExperiment(rows);
    if (!base) return { ready: true, ...totals };
    return { ready: true, since: base.since, ...sinceBase(totals, base) };
  }

  private checkedLanding(input: Row): LandingConfig {
    const { config, errors } = validateLanding(input);
    if (errors.length) throw new BadRequestException(errors.join('; '));
    if (Buffer.byteLength(JSON.stringify(config), 'utf8') > MAX_LANDING_BYTES) {
      throw new BadRequestException(
        'Landing page settings are too large. Shorten some text or remove a section.',
      );
    }
    return config;
  }

  /** Validates (never trusts the client), stores the normalised config and audits it. */
  async putLanding(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: LandingDto,
  ): Promise<{ landing: LandingConfig; stored: boolean; available: boolean }> {
    await this.assertEvent(organizerId, eventId);
    const config = this.checkedLanding({ ...dto });
    const base = await this.experimentBase(eventId, config);
    const { error } = (await this.supabase.client
      .from('event_settings')
      .upsert(
        // experimentBase sits beside the config: reads drop unknown keys, so it is never sent out.
        {
          event_id: eventId,
          landing: base ? { ...config, experimentBase: base } : config,
        },
        { onConflict: 'event_id' },
      )
      .select('landing')
      .single()) as Res<Row>;
    if (error) {
      if (isMissingColumn(error)) {
        throw new ServiceUnavailableException(
          'Landing pages need a database update first. Nothing was saved.',
        );
      }
      if (error.code === CHECK_VIOLATION) throw tooLargeForDatabase();
      this.fail('put landing', error);
    }
    await this.audit(organizerId, eventId, userId, 'landing.update', {
      keys: [config.template, config.status],
    });
    return { landing: config, stored: true, available: true };
  }

  // ---- booking feedback (organiser read) -------------------------------

  /** Ratings and short comments left after booking. No email, name or ticket id is returned. A missing table reads as no feedback. */
  async getFeedback(organizerId: string, eventId: string) {
    await this.assertEvent(organizerId, eventId);
    const read = (cols: string) =>
      this.supabase.client
        .from('booking_feedbacks')
        .select(cols)
        .eq('event_id', eventId)
        .order('created_at', { ascending: false })
        .limit(5000) as unknown as Promise<Res<FeedbackRow[] | null>>;
    let { data, error } = await read('rating, comment, tags, created_at');
    // Without the 1-to-10 SQL file there is no tags column: read what exists.
    if (error && /tags/i.test(error.message)) {
      ({ data, error } = await read('rating, comment, created_at'));
    }
    if (error) {
      const missing =
        error.code === '42P01' ||
        error.code === 'PGRST205' ||
        /relation .* does not exist|could not find the table/i.test(
          error.message,
        );
      if (missing) return { ...summariseFeedback([]), available: false };
      this.fail('get booking_feedbacks', error);
    }
    return { ...summariseFeedback(data ?? []), available: true };
  }

  // ---- fees -----------------------------------------------------------

  async getFees(organizerId: string, eventId: string): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    return this.list('event_fee_items', eventId, 'kind');
  }

  async putFees(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: FeesDto,
  ): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    const keys = dto.items.map((i) => `${i.kind}:${i.name.trim()}`);
    if (duplicates(keys)) {
      throw new BadRequestException('Fee names must be unique per kind');
    }
    const rows = dto.items.map((i, n) => ({
      event_id: eventId,
      kind: i.kind,
      name: i.name.trim(),
      amount_inr: i.amountInr,
      is_active: i.isActive ?? true,
      sort_order: n,
      // Only sent when a bundle is used, so fees keep saving before the SQL is applied.
      ...(dto.items.some((x) => x.bundleItems?.length)
        ? { bundle_items: i.kind === 'addon' ? (i.bundleItems ?? null) : null }
        : {}),
    }));
    const saved = await this.replaceSet(
      'event_fee_items',
      eventId,
      rows,
      'event_id,kind,name',
    );
    await this.audit(organizerId, eventId, userId, 'fees.update', {
      count: saved.length,
    });
    return saved;
  }

  // ---- tabs -----------------------------------------------------------

  async getTabs(organizerId: string, eventId: string): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    return this.list('event_custom_tabs', eventId, 'sort_order');
  }

  /** Tabs have no natural key, so this is delete (scoped by event_id) then insert. */
  async putTabs(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: TabsDto,
  ): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    const rows = dto.tabs.map((t, n) => ({
      event_id: eventId,
      title: t.title.trim(),
      body: sanitiseTabBody(t.body),
      sort_order: n,
    }));
    if (rows.some((r) => r.title.length === 0)) {
      throw new BadRequestException('Tab titles must not be blank');
    }
    const { error: delError } = await this.supabase.client
      .from('event_custom_tabs')
      .delete()
      .eq('event_id', eventId);
    if (delError) this.fail('putTabs', delError);
    let saved: Row[] = [];
    if (rows.length > 0) {
      const { data, error } = await this.supabase.client
        .from('event_custom_tabs')
        .insert(rows)
        .select();
      if (error) this.fail('putTabs', error);
      saved = this.sorted(data, 'sort_order');
    }
    await this.audit(organizerId, eventId, userId, 'tabs.update', {
      count: saved.length,
    });
    return saved;
  }

  // ---- surveys --------------------------------------------------------

  async getSurvey(
    organizerId: string,
    eventId: string,
    phase: string,
  ): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const { data, error } = (await this.supabase.client
      .from('event_surveys')
      .select()
      .eq('event_id', eventId)
      .eq('phase', phase)
      .maybeSingle()) as Res<Row | null>;
    if (error) this.fail('getSurvey', error);
    return (
      data ?? {
        event_id: eventId,
        phase,
        is_enabled: false,
        questions: [],
      }
    );
  }

  async putSurvey(
    organizerId: string,
    eventId: string,
    userId: string,
    phase: string,
    dto: SurveyDto,
  ): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const questions = dto.questions.map((q) => q.trim());
    if (questions.some((q) => q.length === 0)) {
      throw new BadRequestException('Survey questions must not be blank');
    }
    const saved = await this.upsertOne(
      'event_surveys',
      {
        event_id: eventId,
        phase,
        is_enabled: dto.isEnabled,
        questions,
      },
      'event_id,phase',
    );
    await this.audit(organizerId, eventId, userId, 'survey.update', {
      phase,
      count: questions.length,
    });
    return saved;
  }

  // ---- divisions ------------------------------------------------------

  async getDivisions(organizerId: string, eventId: string): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    return this.list('event_divisions', eventId, 'sort_order');
  }

  async putDivisions(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: DivisionsDto,
  ): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    const names = dto.divisions.map((d) => d.name.trim());
    if (names.some((n) => n.length === 0) || duplicates(names)) {
      throw new BadRequestException(
        'Division names must be unique and not blank',
      );
    }
    for (const d of dto.divisions) {
      if (
        d.minAge !== undefined &&
        d.maxAge !== undefined &&
        d.maxAge < d.minAge
      ) {
        throw new BadRequestException('maxAge must be at least minAge');
      }
    }
    const rows = dto.divisions.map((d, n) => ({
      event_id: eventId,
      name: names[n],
      gender: d.gender ?? 'open',
      min_age: d.minAge ?? null,
      max_age: d.maxAge ?? null,
      is_minor: d.isMinor ?? false,
      sort_order: n,
    }));
    const saved = await this.replaceSet(
      'event_divisions',
      eventId,
      rows,
      'event_id,name',
    );
    await this.audit(organizerId, eventId, userId, 'divisions.update', {
      count: saved.length,
    });
    return saved;
  }

  // ---- ticket design and number scheme ---------------------------------

  async getTicketDesign(organizerId: string, eventId: string): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    return (
      (await this.one('event_ticket_designs', eventId)) ?? {
        event_id: eventId,
        accent: '#2C3D8F',
        theme: 'light',
        logo_path: null,
        fields: ['name', 'ticket', 'category', 'team', 'date', 'city'],
        show_qr: true,
        tagline: null,
        note: 'Show this pass and a photo ID at check-in.',
      }
    );
  }

  async putTicketDesign(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: TicketDesignDto,
  ): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const saved = await this.upsertOne(
      'event_ticket_designs',
      { event_id: eventId, ...mapColumns(dto, DESIGN_MAP) },
      'event_id',
      ['design'],
    );
    await this.audit(organizerId, eventId, userId, 'ticket_design.update', {
      keys: Object.keys(mapColumns(dto, DESIGN_MAP)),
    });
    return saved;
  }

  async getNumberScheme(organizerId: string, eventId: string): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    return (
      (await this.one('event_number_schemes', eventId)) ?? {
        event_id: eventId,
        enabled: false,
        prefix: '',
        start_number: 1001,
        pad_digits: 0,
        ranges: [],
        accent: '#2C3D8F',
        show_name: true,
        show_category: true,
        show_team: true,
        show_event: true,
        card_size: 'card',
      }
    );
  }

  async putNumberScheme(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: NumberSchemeDto,
  ): Promise<Row> {
    await this.assertEvent(organizerId, eventId);
    const row: Row = { event_id: eventId, ...mapColumns(dto, SCHEME_MAP) };
    if (dto.ranges) {
      await this.checkRanges(eventId, dto.ranges);
      row.ranges = dto.ranges.map((r) => ({
        division_id: r.divisionId,
        start: r.start,
        end: r.end,
      }));
    }
    const saved = await this.upsertOne(
      'event_number_schemes',
      row,
      'event_id',
      ['design'],
    );
    await this.audit(organizerId, eventId, userId, 'number_scheme.update', {
      keys: Object.keys(row).filter((k) => k !== 'event_id'),
    });
    return saved;
  }

  /** Blocks are validated here because the column only checks that ranges is an array (migration 0037). */
  private async checkRanges(
    eventId: string,
    ranges: { divisionId: string; start: number; end: number }[],
  ): Promise<void> {
    for (const r of ranges) {
      if (r.end < r.start) {
        throw new BadRequestException('Range end must be at least its start');
      }
    }
    const sorted = [...ranges].sort((a, b) => a.start - b.start);
    for (let i = 1; i < sorted.length; i++) {
      if (sorted[i].start <= sorted[i - 1].end) {
        throw new BadRequestException('Number ranges must not overlap');
      }
    }
    if (ranges.length === 0) return;
    const ids = [...new Set(ranges.map((r) => r.divisionId))];
    const { data, error } = await this.supabase.client
      .from('event_divisions')
      .select('id')
      .eq('event_id', eventId)
      .in('id', ids);
    if (error) this.fail('checkRanges', error);
    if (((data as unknown as Row[] | null) ?? []).length !== ids.length) {
      throw new BadRequestException('Unknown division in number ranges');
    }
  }

  // ---- custom registration form -----------------------------------------

  async getForm(organizerId: string, eventId: string): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    return this.list('event_form_fields', eventId, 'sort_order');
  }

  async putForm(
    organizerId: string,
    eventId: string,
    userId: string,
    dto: FormDto,
  ): Promise<Row[]> {
    await this.assertEvent(organizerId, eventId);
    if (duplicates(dto.fields.map((f) => f.fieldKey))) {
      throw new BadRequestException('fieldKey values must be unique');
    }
    for (const f of dto.fields) {
      // Mirrors CHECK event_form_fields_semantic_type (migration 0038).
      if (
        f.semantic === 'dob' &&
        (f.fieldType !== 'date' || f.maxItems != null)
      ) {
        throw new BadRequestException(
          `${f.fieldKey}: dob needs fieldType date and no maxItems`,
        );
      }
      if (
        f.semantic === 'roster' &&
        (f.fieldType !== 'textarea' || f.maxItems == null)
      ) {
        throw new BadRequestException(
          `${f.fieldKey}: roster needs fieldType textarea and maxItems 2-30`,
        );
      }
      if (
        f.fieldType === 'number' &&
        (f.options ?? []).some((o) => !/^(min|max)=-?\d+(\.\d+)?$/.test(o))
      ) {
        throw new BadRequestException(
          `${f.fieldKey}: a number question only takes min=N and max=N limits`,
        );
      }
      if (!f.semantic && f.maxItems != null) {
        throw new BadRequestException(
          `${f.fieldKey}: maxItems is only valid with semantic roster`,
        );
      }
    }
    const keys = new Set(dto.fields.map((f) => f.fieldKey));
    for (const f of dto.fields) {
      if (
        f.showIf &&
        (f.showIf.fieldKey === f.fieldKey || !keys.has(f.showIf.fieldKey))
      ) {
        throw new BadRequestException(
          `${f.fieldKey}: showIf must name another question of this form`,
        );
      }
    }
    const categoryIds = [
      ...new Set(
        dto.fields.map((f) => f.categoryId).filter((c): c is string => !!c),
      ),
    ];
    if (categoryIds.length > 0) {
      const { data, error } = await this.supabase.client
        .from('event_categories')
        .select('id')
        .eq('event_id', eventId)
        .in('id', categoryIds);
      if (error) this.fail('putForm', error);
      if (
        ((data as unknown as Row[] | null) ?? []).length !== categoryIds.length
      ) {
        throw new BadRequestException(
          'categoryId must be a ticket type of this event',
        );
      }
    }
    const rows = dto.fields.map((f, n) => ({
      event_id: eventId,
      category_id: f.categoryId ?? null,
      field_key: f.fieldKey,
      label: f.label.trim(),
      field_type: f.fieldType,
      options: f.options ?? null,
      is_required: f.isRequired ?? false,
      help_text: f.helpText ?? null,
      semantic: f.semantic ?? null,
      max_items: f.maxItems ?? null,
      is_sensitive: f.isSensitive ?? false,
      // Null for a question without a rule, so removing a rule clears it. Dropped on retry while the column is missing.
      show_if: f.showIf
        ? {
            field_key: f.showIf.fieldKey,
            op: f.showIf.op,
            value: f.showIf.value,
          }
        : null,
      sort_order: n,
    }));
    const saved = await this.replaceSet(
      'event_form_fields',
      eventId,
      rows,
      'event_id,field_key',
      PENDING_FORM,
    );
    await this.audit(organizerId, eventId, userId, 'form.update', {
      count: saved.length,
    });
    return saved;
  }

  // ---- helpers ----------------------------------------------------------

  private async assertEvent(
    organizerId: string,
    eventId: string,
  ): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('events')
      .select('id')
      .eq('id', eventId)
      .eq('organizer_id', organizerId)
      .maybeSingle();
    if (error) this.fail('assertEvent', error);
    if (!data) throw new NotFoundException('Event not found');
  }

  private async one(table: string, eventId: string): Promise<Row | null> {
    const { data, error } = (await this.supabase.client
      .from(table)
      .select()
      .eq('event_id', eventId)
      .maybeSingle()) as Res<Row | null>;
    if (error) this.fail(`get ${table}`, error);
    return data ?? null;
  }

  private async list(
    table: string,
    eventId: string,
    orderBy: string,
  ): Promise<Row[]> {
    const { data, error } = (await this.supabase.client
      .from(table)
      .select()
      .eq('event_id', eventId)
      .order(orderBy, { ascending: true })) as Res<Row[]>;
    if (error) this.fail(`list ${table}`, error);
    return data ?? [];
  }

  /** `pending` names columns that may not exist yet: one retry without them, so the rest is still saved. */
  private async upsertOne(
    table: string,
    row: Row,
    onConflict: string,
    pending: string[] = [],
  ): Promise<Row> {
    const run = (r: Row) =>
      this.supabase.client
        .from(table)
        .upsert(r, { onConflict })
        .select()
        .single() as unknown as Promise<Res<Row>>;
    let { data, error } = await run(row);
    if (isMissingColumn(error) && pending.some((k) => k in row)) {
      this.logger.warn(`${table}: pending column missing: ${error?.message}`);
      ({ data, error } = await run(without(row, pending)));
    }
    if (error) this.fail(`put ${table}`, error);
    return data;
  }

  /**
   * Upserts the new set on its natural key, then deletes the event's rows that are not in it.
   * Both steps are scoped by event_id; the delete is never unqualified. Not a single transaction:
   * supabase-js has no multi-statement transaction, so a failure between the two leaves extra rows.
   */
  private async replaceSet(
    table: string,
    eventId: string,
    rows: Row[],
    onConflict: string,
    pending: string[] = [],
  ): Promise<Row[]> {
    let saved: Row[] = [];
    if (rows.length > 0) {
      const run = (r: Row[]) =>
        this.supabase.client
          .from(table)
          .upsert(r, { onConflict })
          .select() as unknown as Promise<Res<Row[] | null>>;
      let { data, error } = await run(rows);
      if (isMissingColumn(error) && pending.some((k) => k in rows[0])) {
        this.logger.warn(`${table}: pending column missing: ${error?.message}`);
        ({ data, error } = await run(rows.map((r) => without(r, pending))));
      }
      if (error) this.fail(`put ${table}`, error);
      saved = this.sorted(data, 'sort_order');
    }
    let del = this.supabase.client.from(table).delete().eq('event_id', eventId);
    if (saved.length > 0) {
      del = del.not(
        'id',
        'in',
        `(${saved.map((r) => String(r.id)).join(',')})`,
      );
    }
    const { error: delError } = await del;
    if (delError) this.fail(`prune ${table}`, delError);
    return saved;
  }

  private sorted(rows: Row[] | null, key: string): Row[] {
    return [...(rows ?? [])].sort(
      (a, b) => Number(a[key] ?? 0) - Number(b[key] ?? 0),
    );
  }

  /** Best effort: an audit failure is logged, never allowed to undo a saved change. No secrets are recorded. */
  private async audit(
    organizerId: string,
    eventId: string,
    userId: string,
    action: string,
    changes: Row,
  ): Promise<void> {
    markAudited();
    const { error } = await this.supabase.client
      .from('organizer_audit_log')
      .insert({
        organizer_id: organizerId,
        event_id: eventId,
        actor_user_id: userId,
        actor_kind: 'user',
        action,
        entity_type: action.split('.')[0],
        entity_id: eventId,
        summary: action,
        changes: Object.fromEntries(
          Object.entries(changes).filter(
            ([k]) => k === 'count' || k === 'phase' || k === 'keys',
          ),
        ),
      });
    if (error) {
      this.logger.warn(`audit ${action} failed: ${error.message}`);
    }
  }

  private isMissingTable(error: DbError): boolean {
    return (
      error.code === '42P01' ||
      error.code === 'PGRST205' ||
      /relation .* does not exist|could not find the table/i.test(error.message)
    );
  }

  private fail(op: string, error: DbError): never {
    this.logger.error(`${op}: ${error.message}`);
    if (error.code && BAD_INPUT_CODES.has(error.code)) {
      throw new BadRequestException(error.message);
    }
    throw new InternalServerErrorException(error.message);
  }
}
