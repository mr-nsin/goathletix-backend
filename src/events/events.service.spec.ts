import {
  EventsService,
  PriceTier,
  pickCurrentTierId,
  toAuthorName,
  todayInIst,
} from './events.service';
import {
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { SupabaseService } from '../supabase.service';

/**
 * A minimal, chainable stand-in for the Supabase PostgREST query builder. Every filter method
 * records its call and returns `this` so the fluent chain used by EventsService works
 * unmodified; the terminal `.range()` resolves the recorded `result`.
 */
class FakeQueryBuilder {
  calls: { method: string; args: unknown[] }[] = [];
  result: { data: unknown[]; count: number; error: unknown } = {
    data: [],
    count: 0,
    error: null,
  };

  single: unknown = null;

  private record(method: string, args: unknown[]) {
    this.calls.push({ method, args });
    return this;
  }

  select(...args: unknown[]) {
    return this.record('select', args);
  }
  or(...args: unknown[]) {
    return this.record('or', args);
  }
  eq(...args: unknown[]) {
    return this.record('eq', args);
  }
  in(...args: unknown[]) {
    return this.record('in', args);
  }
  ilike(...args: unknown[]) {
    return this.record('ilike', args);
  }
  lte(...args: unknown[]) {
    return this.record('lte', args);
  }
  gte(...args: unknown[]) {
    return this.record('gte', args);
  }
  overlaps(...args: unknown[]) {
    return this.record('overlaps', args);
  }
  textSearch(...args: unknown[]) {
    return this.record('textSearch', args);
  }
  order(...args: unknown[]) {
    this.record('order', args);
    return this;
  }
  limit(...args: unknown[]) {
    return this.record('limit', args);
  }
  maybeSingle() {
    this.calls.push({ method: 'maybeSingle', args: [] });
    return Promise.resolve({ data: this.single, error: null });
  }
  range(...args: unknown[]) {
    this.record('range', args);
    return Promise.resolve(this.result);
  }
  /** Awaiting the builder directly (no terminal call) resolves `result`, like PostgREST. */
  then<T>(resolve: (value: FakeQueryBuilder['result']) => T) {
    return Promise.resolve(this.result).then(resolve);
  }
}

function buildFakeSupabase(
  sportsRows: { slug: string; family: string }[] = [],
) {
  const eventsBuilder = new FakeQueryBuilder();
  const sportsBuilder = {
    select: () => Promise.resolve({ data: sportsRows, error: null }),
  };

  const client = {
    from: (table: string) => {
      if (table === 'sports') {
        return sportsBuilder;
      }
      return eventsBuilder;
    },
  };

  return { client, eventsBuilder } as unknown as {
    client: SupabaseService['client'];
    eventsBuilder: FakeQueryBuilder;
  };
}

describe('EventsService', () => {
  function makeService(sportsRows?: { slug: string; family: string }[]) {
    const { client, eventsBuilder } = buildFakeSupabase(sportsRows);
    const supabaseService = { client } as SupabaseService;
    const service = new EventsService(supabaseService);
    return { service, eventsBuilder };
  }

  it('filters by disciplines using .overlaps on discipline_slugs', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({
      disciplines: 'marathon,badminton',
    });

    const call = eventsBuilder.calls.find(
      (c) => c.method === 'overlaps' && c.args[0] === 'discipline_slugs',
    );
    expect(call).toBeDefined();
    expect(call?.args[1]).toEqual(['marathon', 'badminton']);
  });

  it('filters by ageCategories using .overlaps on age_categories', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({
      ageCategories: 'kids,junior',
    });

    const call = eventsBuilder.calls.find(
      (c) => c.method === 'overlaps' && c.args[0] === 'age_categories',
    );
    expect(call).toBeDefined();
    expect(call?.args[1]).toEqual(['kids', 'junior']);
  });

  it('prefix-matches every token so search works while the user types', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({ search: 'marathon club' });

    const call = eventsBuilder.calls.find((c) => c.method === 'textSearch');
    expect(call).toBeDefined();
    expect(call?.args[0]).toBe('search_vector');
    // `:*` on every token, AND'd. Without the prefix operator a partial word like "Mumb"
    // matches nothing, and the directory queries on every keystroke — so the box reads as
    // broken until a whole word is typed. No `type` means the plain `fts` operator, which
    // is the only one that accepts `:*`.
    expect(call?.args[1]).toBe('marathon:* & club:*');
    expect(call?.args[2]).toEqual({ config: 'simple' });

    // The old ilike-based .or() search must be gone.
    const orCall = eventsBuilder.calls.find((c) => c.method === 'or');
    expect(orCall).toBeUndefined();
  });

  it('strips tsquery operators from user input', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({ search: "run & !(club) | 'x'" });

    const call = eventsBuilder.calls.find((c) => c.method === 'textSearch');
    expect(call?.args[1]).toBe('run:* & club:* & x:*');
  });

  it('resolves family to sport slugs and filters sport_type with .in', async () => {
    const { service, eventsBuilder } = makeService([
      { slug: 'running', family: 'endurance' },
      { slug: 'cycling', family: 'endurance' },
      { slug: 'racquet_sport', family: 'racquet' },
    ]);

    await service.findAll({ family: 'endurance' });

    const call = eventsBuilder.calls.find(
      (c) => c.method === 'in' && c.args[0] === 'sport_type',
    );
    expect(call).toBeDefined();
    expect(call?.args[1]).toEqual(['running', 'cycling']);
  });

  const VISIBILITY_ID = '123e4567-e89b-42d3-a456-426614174000';

  function eqCalls(builder: FakeQueryBuilder) {
    return builder.calls
      .filter((c) => c.method === 'eq')
      .map((c) => [c.args[0], c.args[1]]);
  }

  it('list restricts to public + published on the same builder as the exact count', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({});

    expect(eqCalls(eventsBuilder)).toEqual(
      expect.arrayContaining([
        ['visibility', 'public'],
        ['publication_status', 'published'],
      ]),
    );
    // Filters must precede .range() and live on the builder created with count: 'exact'.
    const names = eventsBuilder.calls.map((c) => c.method);
    expect(eventsBuilder.calls[0]).toEqual({
      method: 'select',
      args: [expect.any(String), { count: 'exact' }],
    });
    expect(names.indexOf('eq')).toBeLessThan(names.indexOf('range'));
  });

  it('list keeps the visibility filters alongside user filters', async () => {
    const { service, eventsBuilder } = makeService();

    await service.findAll({ sport: 'running' });

    expect(eqCalls(eventsBuilder)).toEqual(
      expect.arrayContaining([
        ['visibility', 'public'],
        ['publication_status', 'published'],
        ['sport_type', 'running'],
      ]),
    );
  });

  it('findOne filters by public + published and returns the row', async () => {
    const { service, eventsBuilder } = makeService();
    eventsBuilder.single = { id: VISIBILITY_ID };

    await expect(service.findOne(VISIBILITY_ID)).resolves.toEqual({
      id: VISIBILITY_ID,
    });
    expect(eqCalls(eventsBuilder)).toEqual(
      expect.arrayContaining([
        ['id', VISIBILITY_ID],
        ['visibility', 'public'],
        ['publication_status', 'published'],
      ]),
    );
  });

  it('findOne throws NotFoundException when no public published row matches', async () => {
    const { service } = makeService();

    await expect(service.findOne(VISIBILITY_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('EventsService.findDetails', () => {
  const EVENT_ID = '123e4567-e89b-42d3-a456-426614174000';

  type TableResult = { data: unknown[] | null; error: unknown };

  function makeDetailsService(
    eventRow: unknown,
    tables: Record<string, TableResult> = {},
  ) {
    const builders = new Map<string, FakeQueryBuilder>();
    const client = {
      from: (table: string) => {
        const builder = new FakeQueryBuilder();
        if (table === 'events') {
          builder.single = eventRow;
        } else {
          const r = tables[table] ?? { data: [], error: null };
          builder.result = {
            data: r.data as unknown[],
            count: 0,
            error: r.error,
          };
        }
        builders.set(table, builder);
        return builder;
      },
    } as unknown as SupabaseService['client'];
    const service = new EventsService({ client });
    return { service, builders };
  }

  function eqPairs(builder: FakeQueryBuilder | undefined) {
    return (builder?.calls ?? [])
      .filter((c) => c.method === 'eq')
      .map((c) => [c.args[0], c.args[1]]);
  }

  const EVENT_ROW = {
    id: EVENT_ID,
    event_name: 'Hill Run',
    ticketing_mode: 'external',
    organizer: { id: 'org-1', name: 'Org', instagram_url: null },
  };

  afterEach(() => {
    jest.useRealTimers();
  });

  it('404s on a path that is neither an id nor a link, without querying', async () => {
    const { service, builders } = makeDetailsService(EVENT_ROW);

    await expect(service.findDetails('not a/link')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(builders.size).toBe(0);
  });

  it('looks a custom link up among public, published events only (GA-077)', async () => {
    const { service, builders } = makeDetailsService(null);

    await expect(service.findDetails('pune-10k')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(eqPairs(builders.get('events'))).toEqual(
      expect.arrayContaining([
        ['slug', 'pune-10k'],
        ['visibility', 'public'],
        ['publication_status', 'published'],
      ]),
    );
    expect([...builders.keys()]).toEqual(['events']);
  });

  it('404s when no public + published event matches and reads no child tables', async () => {
    const { service, builders } = makeDetailsService(null);

    await expect(service.findDetails(EVENT_ID)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(eqPairs(builders.get('events'))).toEqual(
      expect.arrayContaining([
        ['id', EVENT_ID],
        ['visibility', 'public'],
        ['publication_status', 'published'],
      ]),
    );
    expect([...builders.keys()]).toEqual(['events']);
  });

  it('returns empty arrays (never null) and splits the organizer out of the event', async () => {
    const { service } = makeDetailsService(EVENT_ROW, {
      event_categories: { data: null, error: null },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.ticket_types).toEqual([]);
    expect(data.media).toEqual([]);
    expect(data.faqs).toEqual([]);
    expect(data.schedule).toEqual([]);
    expect(data.sponsors).toEqual([]);
    // GA-050 (migration 0026) child tables default to [] when no rows exist.
    expect(data.awards).toEqual([]);
    expect(data.checkpoints).toEqual([]);
    expect(data.resources).toEqual([]);
    expect(data.offers).toEqual([]);
    expect(data.itinerary_days).toEqual([]);
    // The organiser block also carries the organiser's bio and accent colour (null when none is set).
    expect(data.organizer).toEqual({
      ...EVENT_ROW.organizer,
      description: null,
      brand_color: null,
    });
    expect(data.event).toEqual({
      id: EVENT_ID,
      event_name: 'Hill Run',
      ticketing_mode: 'external',
    });
  });

  it('returns organizer null when the event has none', async () => {
    const { service } = makeDetailsService({ id: EVENT_ID, organizer: null });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.organizer).toBeNull();
  });

  it('excludes hidden ticket types and keeps only published media in the query', async () => {
    const { service, builders } = makeDetailsService(EVENT_ROW);

    await service.findDetails(EVENT_ID);

    expect(eqPairs(builders.get('event_categories'))).toEqual([
      ['event_id', EVENT_ID],
      ['is_hidden', false],
    ]);
    expect(eqPairs(builders.get('event_media'))).toEqual([
      ['event_id', EVENT_ID],
      ['status', 'published'],
    ]);
  });

  it('orders ticket types and tiers, and picks the tier valid today in IST', async () => {
    // 2026-10-31T20:00Z is already 1 Nov in India (UTC+5:30).
    jest.useFakeTimers({ now: new Date('2026-10-31T20:00:00Z') });
    const { service } = makeDetailsService(EVENT_ROW, {
      event_categories: {
        data: [
          {
            id: 'c-10k',
            label: '10K',
            sort_order: 1,
            event_price_tiers: [
              {
                id: 't-late',
                label: 'Late',
                price_inr: 1500,
                valid_from: '2026-11-15',
                valid_until: null,
              },
              {
                id: 't-reg',
                label: 'Regular',
                price_inr: 1200,
                valid_from: '2026-11-01',
                valid_until: '2026-11-14',
              },
              {
                id: 't-early',
                label: 'Early bird',
                price_inr: 900,
                valid_from: null,
                valid_until: '2026-10-31',
              },
            ],
          },
          { id: 'c-hm', label: 'Half', sort_order: 0, event_price_tiers: [] },
          { id: 'c-5k', label: '5K', sort_order: 1, event_price_tiers: null },
        ],
        error: null,
      },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.ticket_types.map((t) => t.id)).toEqual([
      'c-hm',
      'c-10k',
      'c-5k',
    ]);
    const tenK = data.ticket_types[1];
    expect(tenK.tiers.map((t) => t.id)).toEqual(['t-early', 't-reg', 't-late']);
    expect(tenK.current_tier_id).toBe('t-reg');
    expect(tenK).not.toHaveProperty('event_price_tiers');
    expect(data.ticket_types[0].tiers).toEqual([]);
    expect(data.ticket_types[0].current_tier_id).toBeNull();
    expect(data.ticket_types[2].tiers).toEqual([]);
  });

  it('orders media cover first, then newest edition', async () => {
    const media = (
      id: string,
      is_cover: boolean,
      edition_year: number | null,
    ) => ({
      id,
      url: `https://x/${id}.jpg`,
      kind: 'photo',
      caption: null,
      credit: null,
      edition_year,
      is_cover,
      created_at: '2026-01-01T00:00:00Z',
    });
    const { service } = makeDetailsService(EVENT_ROW, {
      event_media: {
        data: [
          media('m-2023', false, 2023),
          media('m-none', false, null),
          media('m-2025', false, 2025),
          media('m-cover', true, 2024),
        ],
        error: null,
      },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.media.map((m) => m.id)).toEqual([
      'm-cover',
      'm-2025',
      'm-2023',
      'm-none',
    ]);
    expect(data.media[0]).not.toHaveProperty('created_at');
  });

  it('maps faqs and schedule to contract keys in order', async () => {
    const { service } = makeDetailsService(EVENT_ROW, {
      event_faqs: {
        data: [
          { question: 'B?', answer: 'b', sort_order: 2, created_at: null },
          { question: 'A?', answer: 'a', sort_order: 1, created_at: null },
        ],
        error: null,
      },
      event_schedule_items: {
        data: [
          {
            title: 'Flag off',
            starts_at: '2026-11-02T00:30:00+00:00',
            ends_at: null,
            notes: null,
            sort_order: 0,
          },
          {
            title: 'Expo',
            starts_at: '2026-11-01T04:30:00+00:00',
            ends_at: '2026-11-01T12:30:00+00:00',
            notes: 'Bring ID',
            sort_order: 0,
          },
        ],
        error: null,
      },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.faqs).toEqual([
      { question: 'A?', answer: 'a' },
      { question: 'B?', answer: 'b' },
    ]);
    expect(data.schedule).toEqual([
      {
        title: 'Expo',
        starts_at: '2026-11-01T04:30:00+00:00',
        ends_at: '2026-11-01T12:30:00+00:00',
        notes: 'Bring ID',
      },
      {
        title: 'Flag off',
        starts_at: '2026-11-02T00:30:00+00:00',
        ends_at: null,
        notes: null,
      },
    ]);
  });

  function selectOf(builder: FakeQueryBuilder | undefined): string {
    const call = builder?.calls.find((c) => c.method === 'select');
    const select = call?.args[0];
    return typeof select === 'string' ? select : '';
  }

  function topLevelColumns(select: string): string[] {
    // Drop embedded resources such as organizer:organizers(...) before splitting.
    return select
      .replace(/[\w:]+\([^)]*\)/g, '')
      .split(',')
      .map((c) => c.trim())
      .filter(Boolean);
  }

  it('selects the GA-048 event and ticket-type columns', async () => {
    const { service, builders } = makeDetailsService(EVENT_ROW);

    await service.findDetails(EVENT_ID);

    const eventColumns = topLevelColumns(selectOf(builders.get('events')));
    expect(eventColumns).toEqual(
      expect.arrayContaining([
        'tagline',
        'start_time',
        'end_time',
        'reporting_time',
        'is_certified',
        'certifying_body',
        'is_chip_timed',
        'timing_partner',
        'altitude_m',
        'course_map_url',
        'aid_stations',
        'amenities',
        'safety_info',
        'address_line',
        'pincode',
        'venue_notes',
        'refund_policy',
        'transfer_policy',
        'deferral_policy',
        'cancellation_policy',
        'terms_text',
        'waiver_text',
        'tax_mode',
        'gst_rate',
        'waitlist_enabled',
        'contact_email',
        'contact_phone',
        'whatsapp_url',
        'bib_expo_opens_at',
        'bib_expo_closes_at',
        'certificate_available_at',
        'results_url',
        'rating_avg',
        'rating_count',
      ]),
    );
    // No duplicate column names, which PostgREST would reject.
    expect(new Set(eventColumns).size).toBe(eventColumns.length);

    const ticketColumns = topLevelColumns(
      selectOf(builders.get('event_categories')),
    );
    expect(ticketColumns).toEqual(
      expect.arrayContaining([
        'description',
        'includes',
        'sales_start_at',
        'sales_end_at',
        'max_per_order',
        'min_age',
        'max_age',
        'age_as_on_date',
        'required_documents',
        'qualifying_standard',
        'team_size_min',
        'team_size_max',
        'eligibility_notes',
      ]),
    );
    expect(new Set(ticketColumns).size).toBe(ticketColumns.length);
    expect(eqPairs(builders.get('event_sponsors'))).toEqual([
      ['event_id', EVENT_ID],
    ]);
  });

  it('passes the new event and ticket-type fields through unchanged', async () => {
    const eventRow = {
      ...EVENT_ROW,
      tagline: 'Run the ghats',
      refund_policy: 'No refunds after 1 Nov',
      amenities: ['parking', 'medical'],
      aid_stations: [{ km: 5, offers: ['water'] }],
      gst_rate: 18,
      waitlist_enabled: true,
      bib_expo_opens_at: '2026-11-01T04:30:00+00:00',
      rating_avg: 4.5,
    };
    const { service } = makeDetailsService(eventRow, {
      event_categories: {
        data: [
          {
            id: 'c-10k',
            label: '10K',
            sort_order: 0,
            includes: ['T-shirt', 'Medal'],
            min_age: 18,
            max_age: null,
            age_as_on_date: '2026-11-02',
            required_documents: ['medical_certificate'],
            team_size_min: null,
            eligibility_notes: 'Open to all',
            event_price_tiers: [],
          },
        ],
        error: null,
      },
    });

    const { data } = await service.findDetails(EVENT_ID);

    const { organizer: _organizer, ...expectedEvent } = eventRow;
    void _organizer;
    expect(data.event).toEqual(expectedEvent);
    expect(data.ticket_types[0]).toMatchObject({
      includes: ['T-shirt', 'Medal'],
      min_age: 18,
      max_age: null,
      age_as_on_date: '2026-11-02',
      required_documents: ['medical_certificate'],
      team_size_min: null,
      eligibility_notes: 'Open to all',
    });
  });

  it('orders sponsors by sort_order, then tier, and maps to contract keys', async () => {
    const sponsor = (
      name: string,
      tier: string,
      sort_order: number,
      created_at = '2026-01-01T00:00:00Z',
    ) => ({
      name,
      tier,
      logo_url: `https://x/${name}.png`,
      website_url: null,
      sort_order,
      created_at,
    });
    const { service } = makeDetailsService(EVENT_ROW, {
      event_sponsors: {
        data: [
          sponsor('Media Co', 'media', 0),
          sponsor('Late Partner', 'partner', 1, '2026-02-01T00:00:00Z'),
          sponsor('Title Co', 'title', 0),
          sponsor('Early Partner', 'partner', 1, '2026-01-15T00:00:00Z'),
          sponsor('Gold Co', 'gold', 0),
        ],
        error: null,
      },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.sponsors.map((s) => s.name)).toEqual([
      'Title Co',
      'Gold Co',
      'Media Co',
      'Early Partner',
      'Late Partner',
    ]);
    expect(data.sponsors[0]).toEqual({
      name: 'Title Co',
      tier: 'title',
      logo_url: 'https://x/Title Co.png',
      website_url: null,
    });
  });

  it('treats an absent sponsors table as [] but fails on a sponsors query error', async () => {
    const missing = makeDetailsService(EVENT_ROW, {
      event_sponsors: { data: null, error: { code: '42P01', message: 'x' } },
    });
    await expect(missing.service.findDetails(EVENT_ID)).resolves.toMatchObject({
      data: { sponsors: [] },
    });

    const broken = makeDetailsService(EVENT_ROW, {
      event_sponsors: { data: null, error: { code: '500', message: 'boom' } },
    });
    jest
      .spyOn(
        (broken.service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);
    await expect(broken.service.findDetails(EVENT_ID)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('selects the GA-050 (migration 0026) event, organiser-social and ticket-type columns', async () => {
    const { service, builders } = makeDetailsService(EVENT_ROW);

    await service.findDetails(EVENT_ID);

    const eventSelect = selectOf(builders.get('events'));
    const eventColumns = topLevelColumns(eventSelect);
    expect(eventColumns).toEqual(
      expect.arrayContaining([
        // 0026 event-page fields
        'sport_details',
        'mandatory_gear',
        'recommended_gear',
        'fitness_requirement',
        'changes_allowed_until',
        'kit_collection_mandatory',
        'race_day_collection',
        'gpx_url',
        'elevation_gain_m',
        'sanction_reference',
        'edition_number',
        'women_safety',
        'sponsorship_contact',
        'closes_when_sold_out',
        // 0026 event social links
        'instagram_url',
        'facebook_url',
        'youtube_url',
        'x_url',
        'linkedin_url',
        'strava_url',
        'hashtag',
      ]),
    );
    expect(new Set(eventColumns).size).toBe(eventColumns.length);

    // Organiser join carries the 0026 social links.
    for (const col of [
      'facebook_url',
      'youtube_url',
      'x_url',
      'linkedin_url',
      'strava_url',
      'whatsapp_url',
    ]) {
      expect(eventSelect).toContain(col);
    }

    const ticketColumns = topLevelColumns(
      selectOf(builders.get('event_categories')),
    );
    expect(ticketColumns).toEqual(
      expect.arrayContaining([
        'sport_details',
        'is_timed',
        'compare_at_price_inr',
        'excludes',
        'team_composition',
        'ticket_kind',
        'session_starts_on',
        'session_ends_on',
        'deposit_inr',
        'balance_due_days',
        'course_map_url',
      ]),
    );
    expect(new Set(ticketColumns).size).toBe(ticketColumns.length);
  });

  it('passes the GA-050 child-table rows through unchanged (snake_case)', async () => {
    const award = {
      id: 'a1',
      category_id: null,
      scope: 'overall',
      age_band: null,
      gender: 'open',
      position_from: 1,
      position_to: 3,
      cash_inr: 10000,
      prize_text: 'Medal + trophy',
      min_entries_female: null,
      min_entries_male: null,
      sort_order: 0,
    };
    const checkpoint = {
      id: 'cp1',
      category_id: null,
      seq: 2,
      name: 'CP2',
      km: 42.5,
      location: 'Water point',
      cutoff_at: null,
      cutoff_after_minutes: 180,
      services: ['water', 'medical'],
      notes: null,
    };
    const resource = {
      id: 'r1',
      category_id: null,
      kind: 'gpx',
      label: 'Course GPX',
      url: 'https://x/c.gpx',
      sort_order: 1,
    };
    const offer = {
      id: 'o1',
      category_id: null,
      label: 'Women 50% off',
      audience: 'women',
      discount_type: 'percent',
      discount_value: 50,
      min_qty: 1,
      valid_from: null,
      valid_until: '2026-12-31T00:00:00Z',
      terms: null,
      is_active: true,
      sort_order: 0,
    };
    const day = {
      id: 'd1',
      day_no: 1,
      title: 'Sankri to Juda ka Talab',
      description: null,
      distance_km: 4.5,
      duration_text: '4-5 h',
      start_altitude_m: 1950,
      end_altitude_m: 2800,
      meals: ['breakfast', 'lunch', 'dinner'],
      stay: 'Tents, 3 sharing',
      sort_order: 0,
    };

    const { service } = makeDetailsService(EVENT_ROW, {
      event_awards: { data: [award], error: null },
      event_checkpoints: { data: [checkpoint], error: null },
      event_resources: { data: [resource], error: null },
      event_offers: { data: [offer], error: null },
      event_itinerary_days: { data: [day], error: null },
    });

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.awards).toEqual([award]);
    expect(data.checkpoints).toEqual([checkpoint]);
    expect(data.resources).toEqual([resource]);
    expect(data.offers).toEqual([{ ...offer, value: offer.discount_value }]);
    expect(data.itinerary_days).toEqual([day]);
  });

  it('isolates a failing GA-050 child table: returns [] for that section only', async () => {
    const { service } = makeDetailsService(EVENT_ROW, {
      event_awards: {
        data: null,
        error: { code: '42P01', message: 'relation missing' },
      },
      event_checkpoints: {
        data: null,
        error: { code: '500', message: 'boom' },
      },
      event_offers: {
        data: [
          {
            id: 'o1',
            category_id: null,
            label: 'Group of 10',
            audience: 'group',
            discount_type: 'flat',
            discount_value: 500,
            min_qty: 10,
            valid_from: null,
            valid_until: null,
            terms: null,
            is_active: true,
            sort_order: 0,
          },
        ],
        error: null,
      },
    });
    // Silence the logger — these errors are expected.
    jest
      .spyOn(
        (service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.awards).toEqual([]);
    expect(data.checkpoints).toEqual([]);
    expect(data.offers).toHaveLength(1);
    expect(data.resources).toEqual([]);
    expect(data.itinerary_days).toEqual([]);
  });

  it('treats an absent faq table as [] but fails on a ticket query error', async () => {
    const missing = makeDetailsService(EVENT_ROW, {
      event_faqs: { data: null, error: { code: 'PGRST205', message: 'x' } },
    });
    await expect(missing.service.findDetails(EVENT_ID)).resolves.toMatchObject({
      data: { faqs: [] },
    });

    const broken = makeDetailsService(EVENT_ROW, {
      event_categories: { data: null, error: { code: '500', message: 'boom' } },
    });
    jest
      .spyOn(
        (broken.service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);
    await expect(broken.service.findDetails(EVENT_ID)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});

describe('toAuthorName', () => {
  it('derives first name + last initial', () => {
    expect(toAuthorName('Priya Sharma')).toBe('Priya S.');
    expect(toAuthorName('  Priya   Kumari   Sharma ')).toBe('Priya S.');
  });

  it('keeps a single word, and falls back to Participant', () => {
    expect(toAuthorName('Priya')).toBe('Priya');
    expect(toAuthorName(null)).toBe('Participant');
    expect(toAuthorName(undefined)).toBe('Participant');
    expect(toAuthorName('   ')).toBe('Participant');
  });

  it('caps at 40 characters', () => {
    expect(toAuthorName('A'.repeat(80))).toHaveLength(40);
    expect(toAuthorName(`${'B'.repeat(60)} Sharma`).length).toBeLessThanOrEqual(
      40,
    );
  });
});

describe('EventsService.findDetails reviews (GA-060)', () => {
  const EVENT_ID = '123e4567-e89b-42d3-a456-426614174000';

  function make(
    eventExtra: Record<string, unknown>,
    reviews: { data: unknown[] | null; error: unknown },
  ) {
    const builders = new Map<string, FakeQueryBuilder>();
    const client = {
      from: (table: string) => {
        const builder = new FakeQueryBuilder();
        if (table === 'events') {
          builder.single = { id: EVENT_ID, organizer: null, ...eventExtra };
        } else if (table === 'event_reviews') {
          builder.result = {
            data: reviews.data as unknown[],
            count: 0,
            error: reviews.error,
          };
        }
        builders.set(table, builder);
        return builder;
      },
    } as unknown as SupabaseService['client'];
    return { service: new EventsService({ client }), builders };
  }

  const review = (id: string, rating: number, full_name: string | null) => ({
    id,
    rating,
    title: 'Great',
    body: 'Loved it',
    edition_year: 2025,
    category_label: '10K',
    helpful_count: 2,
    created_at: '2026-01-01T00:00:00Z',
    author: { full_name },
  });

  it('returns shaped reviews with no user_id, full name or updated_at', async () => {
    const { service, builders } = make(
      { rating_avg: '4.46', rating_count: 2 },
      {
        data: [
          { ...review('r1', 5, 'Priya Sharma'), user_id: 'u1' },
          review('r2', 4, null),
        ],
        error: null,
      },
    );

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.reviews.map((r) => r.author_name)).toEqual([
      'Priya S.',
      'Participant',
    ]);
    const json = JSON.stringify(data.reviews);
    expect(json).not.toContain('user_id');
    expect(json).not.toContain('full_name');
    expect(json).not.toContain('Sharma');
    expect(json).not.toContain('updated_at');
    expect(data.reviews[0]).not.toHaveProperty('author');

    const eqs = builders
      .get('event_reviews')
      ?.calls.filter((c) => c.method === 'eq')
      .map((c) => [c.args[0], c.args[1]]);
    expect(eqs).toEqual([
      ['event_id', EVENT_ID],
      ['status', 'published'],
    ]);
  });

  it('counts the distribution when rows account for rating_count', async () => {
    const { service } = make(
      { rating_avg: 4.5, rating_count: 2 },
      {
        data: [review('r1', 5, 'A B'), review('r2', 4, 'C D')],
        error: null,
      },
    );

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.rating_summary).toEqual({
      avg: 4.5,
      count: 2,
      distribution: { '1': 0, '2': 0, '3': 0, '4': 1, '5': 1 },
    });
  });

  it('returns a null distribution when rows do not account for the count (seeded event)', async () => {
    const { service } = make(
      { rating_avg: 4.6, rating_count: 312 },
      { data: [], error: null },
    );

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.reviews).toEqual([]);
    expect(data.rating_summary).toEqual({
      avg: 4.6,
      count: 312,
      distribution: null,
    });
  });

  it('returns avg null and count 0 when the event has no ratings', async () => {
    const { service } = make(
      { rating_avg: null, rating_count: null },
      { data: [], error: null },
    );

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.reviews).toEqual([]);
    expect(data.rating_summary.avg).toBeNull();
    expect(data.rating_summary.count).toBe(0);
  });

  it('isolates a review read error to [] without failing the response', async () => {
    const { service } = make(
      { rating_avg: 4, rating_count: 3 },
      { data: null, error: { code: '500', message: 'boom' } },
    );
    jest
      .spyOn(
        (service as unknown as { logger: { error: () => void } }).logger,
        'error',
      )
      .mockImplementation(() => undefined);

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.reviews).toEqual([]);
    expect(data.rating_summary.distribution).toBeNull();
    expect(data.rating_summary.count).toBe(3);
    expect(data.event).toMatchObject({ id: EVENT_ID });
  });
});

describe('pickCurrentTierId', () => {
  const tier = (
    id: string,
    valid_from: string | null,
    valid_until: string | null,
  ): PriceTier => ({ id, label: id, price_inr: 0, valid_from, valid_until });

  it('returns null when no tier covers today', () => {
    expect(
      pickCurrentTierId([tier('a', '2026-12-01', null)], '2026-11-01'),
    ).toBeNull();
    expect(pickCurrentTierId([], '2026-11-01')).toBeNull();
  });

  it('includes both boundary dates', () => {
    const tiers = [tier('a', '2026-11-01', '2026-11-10')];
    expect(pickCurrentTierId(tiers, '2026-11-01')).toBe('a');
    expect(pickCurrentTierId(tiers, '2026-11-10')).toBe('a');
  });

  it('prefers a dated early bird over an undated regular tier', () => {
    const tiers = [
      tier('regular', null, null),
      tier('early', null, '2026-11-10'),
    ];
    expect(pickCurrentTierId(tiers, '2026-11-05')).toBe('early');
    expect(pickCurrentTierId(tiers, '2026-11-11')).toBe('regular');
  });
});

describe('todayInIst', () => {
  it('formats the Asia/Kolkata calendar date', () => {
    expect(todayInIst(new Date('2026-10-31T18:29:00Z'))).toBe('2026-10-31');
    expect(todayInIst(new Date('2026-10-31T18:30:00Z'))).toBe('2026-11-01');
  });
});

describe('EventsService.findDetails form_fields (GA-065)', () => {
  const EVENT_ID = '123e4567-e89b-42d3-a456-426614174000';

  function make(rows: unknown[] | null, error: unknown = null) {
    const builders = new Map<string, FakeQueryBuilder>();
    const client = {
      from: (table: string) => {
        const builder = new FakeQueryBuilder();
        if (table === 'events') {
          builder.single = { id: EVENT_ID, organizer: null };
        } else if (table === 'event_form_fields') {
          builder.result = { data: rows as unknown[], count: 0, error };
        }
        builders.set(table, builder);
        return builder;
      },
    } as unknown as SupabaseService['client'];
    return { service: new EventsService({ client }), builders };
  }

  const field = (id: string, extra: Record<string, unknown>) => ({
    id,
    category_id: null,
    field_key: `k_${id}`,
    label: `Label ${id}`,
    field_type: 'text',
    options: null,
    is_required: false,
    help_text: null,
    sort_order: 0,
    created_at: '2026-01-01T00:00:00Z',
    ...extra,
  });

  it('returns sorted, shaped form_fields with coerced options', async () => {
    const { service, builders } = make([
      field('c', { sort_order: null }),
      field('b', { sort_order: 2, options: ['S', 'M'], field_type: 'select' }),
      field('a', {
        sort_order: 1,
        field_type: 'select',
        options: [{ label: 'A+' }, { value: 'B+' }, 5],
        is_required: true,
      }),
    ]);

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.form_fields.map((f) => f.id)).toEqual(['a', 'b', 'c']);
    expect(data.form_fields[0]).toEqual({
      id: 'a',
      category_id: null,
      field_key: 'k_a',
      label: 'Label a',
      field_type: 'select',
      options: ['A+', 'B+'],
      is_required: true,
      help_text: null,
      show_if: null,
    });
    expect(data.form_fields[1].options).toEqual(['S', 'M']);
    expect(data.form_fields[2].options).toBeNull();
    const eqs = builders
      .get('event_form_fields')
      ?.calls.filter((c) => c.method === 'eq')
      .map((c) => [c.args[0], c.args[1]]);
    expect(eqs).toEqual([['event_id', EVENT_ID]]);
  });

  it('returns show_if per field, dropping a malformed rule', async () => {
    const { service } = make([
      field('a', {
        show_if: { field_key: 'k_b', op: 'isnot', value: 'No' },
      }),
      field('b', { show_if: { op: 'is' } }),
    ]);
    const { data } = await service.findDetails(EVENT_ID);
    expect(data.form_fields[0].show_if).toEqual({
      field_key: 'k_b',
      op: 'isnot',
      value: 'No',
    });
    expect(data.form_fields[1].show_if).toBeNull();
  });

  it('retries without show_if while the column is missing', async () => {
    const selects: string[] = [];
    const client = {
      from: (table: string) => {
        const builder = new FakeQueryBuilder();
        if (table === 'events') {
          builder.single = { id: EVENT_ID, organizer: null };
        } else if (table === 'event_form_fields') {
          const orig = builder.select.bind(builder) as (
            ...a: unknown[]
          ) => FakeQueryBuilder;
          builder.select = (...args: unknown[]): FakeQueryBuilder => {
            selects.push(String(args[0]));
            return orig(...args);
          };
          const withRule = selects.length === 0;
          builder.result = withRule
            ? {
                data: null as never,
                count: 0,
                error: {
                  code: '42703',
                  message: 'column show_if does not exist',
                },
              }
            : { data: [field('a', {})] as never, count: 0, error: null };
        }
        return builder;
      },
    } as unknown as SupabaseService['client'];
    const { data } = await new EventsService({ client }).findDetails(EVENT_ID);
    expect(selects.filter((c) => c.includes('is_required'))).toHaveLength(2);
    expect(selects[selects.length - 1]).not.toContain('show_if');
    expect(data.form_fields.map((f) => f.id)).toEqual(['a']);
    expect(data.form_fields[0].show_if).toBeNull();
  });

  it('returns [] when the form fields fetch fails', async () => {
    const { service } = make(null, { message: 'boom' });
    const { data } = await service.findDetails(EVENT_ID);
    expect(data.form_fields).toEqual([]);
  });
});

describe('EventsService.findAll page past the end', () => {
  function make(
    rangeResults: { data: unknown[]; count: number | null; error: unknown }[],
  ) {
    const { client, eventsBuilder } = buildFakeSupabase();
    const queue = [...rangeResults];
    eventsBuilder.range = (...args: unknown[]) => {
      eventsBuilder.calls.push({ method: 'range', args });
      return Promise.resolve(queue.shift()) as never;
    };
    const service = new EventsService({ client });
    return { service, eventsBuilder };
  }

  const outOfRange = {
    data: null as never,
    count: null,
    error: { code: 'PGRST103', message: 'Requested range not satisfiable' },
  };

  it('returns an empty page with correct meta on PGRST103', async () => {
    const { service, eventsBuilder } = make([
      outOfRange,
      { data: [{ id: 'x' }], count: 25, error: null },
    ]);

    await expect(service.findAll({ page: 999, limit: 10 })).resolves.toEqual({
      data: [],
      meta: { total: 25, page: 999, limit: 10, totalPages: 3 },
    });
    const ranges = eventsBuilder.calls.filter((c) => c.method === 'range');
    expect(ranges.map((c) => c.args)).toEqual([
      [9980, 9989],
      [0, 0],
    ]);
  });

  it('still raises InternalServerErrorException for other errors', async () => {
    const { service } = make([
      { data: [], count: null, error: { code: '42703', message: 'boom' } },
    ]);

    await expect(service.findAll({})).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('raises when the count probe itself fails', async () => {
    const { service } = make([
      outOfRange,
      { data: [], count: null, error: { code: '42703', message: 'boom' } },
    ]);

    await expect(service.findAll({ page: 5 })).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });
});

describe('EventsService.findDetails pre-0026 fallback and offer alias (GA-071)', () => {
  const EVENT_ID = '123e4567-e89b-42d3-a456-426614174000';
  const missingColumn = {
    code: '42703',
    message: 'column events.sport_details does not exist',
  };

  /** events/event_categories answer per call from the given queues; other tables are empty. */
  function make(
    eventResponses: { data: unknown; error: unknown }[],
    ticketResponses: { data: unknown[]; error: unknown }[] = [],
    offers: unknown[] = [],
  ) {
    const eventSelects: string[] = [];
    const ticketSelects: string[] = [];
    class RecordingBuilder extends FakeQueryBuilder {
      constructor(private readonly sink: string[]) {
        super();
      }
      select(...args: unknown[]) {
        this.sink.push(args[0] as string);
        return super.select(...args);
      }
    }
    const client = {
      from: (table: string) => {
        const builder =
          table === 'events'
            ? new RecordingBuilder(eventSelects)
            : table === 'event_categories'
              ? new RecordingBuilder(ticketSelects)
              : new FakeQueryBuilder();
        if (table === 'events') {
          const next = eventResponses.shift() ?? { data: null, error: null };
          builder.maybeSingle = () => Promise.resolve(next) as never;
        } else if (table === 'event_categories') {
          const next = ticketResponses.shift() ?? { data: [], error: null };
          builder.result = { ...next, count: 0 };
        } else if (table === 'event_offers') {
          builder.result = { data: offers, count: 0, error: null };
        }
        return builder;
      },
    } as unknown as SupabaseService['client'];
    const service = new EventsService({ client });
    const warn = jest
      .spyOn(
        (service as unknown as { logger: { warn: () => void } }).logger,
        'warn',
      )
      .mockImplementation(() => undefined);
    return { service, eventSelects, ticketSelects, warn };
  }

  const row = { id: EVENT_ID, event_name: 'Hill Run', organizer: null };

  it('retries the event select without 0026 columns on an undefined column', async () => {
    const { service, eventSelects, warn } = make([
      { data: null, error: missingColumn },
      { data: row, error: null },
    ]);

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.event).toMatchObject({ id: EVENT_ID });
    expect(eventSelects).toHaveLength(2);
    expect(eventSelects[0]).toContain('sport_details');
    expect(eventSelects[0]).toContain('facebook_url');
    expect(eventSelects[1]).not.toContain('sport_details');
    expect(eventSelects[1]).not.toContain('hashtag');
    expect(eventSelects[1]).not.toContain('facebook_url');
    // applied columns stay
    expect(eventSelects[1]).toContain('banner_url');
    expect(eventSelects[1]).toContain('waitlist_enabled');
    expect(eventSelects[1]).toContain('certificate_available_at');
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('also recognises the message form, and warns only once per instance', async () => {
    const msgOnly = { message: 'column "x" does not exist' };
    const { service, warn } = make([
      { data: null, error: msgOnly },
      { data: row, error: null },
      { data: null, error: msgOnly },
      { data: row, error: null },
    ]);

    await service.findDetails(EVENT_ID);
    await service.findDetails(EVENT_ID);

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('falls back to base ticket-type columns when event_categories lacks 0026 columns', async () => {
    const { service, ticketSelects } = make(
      [{ data: row, error: null }],
      [
        { data: [], error: missingColumn },
        { data: [{ id: 't1', label: 'Ten K', sort_order: 1 }], error: null },
      ],
    );

    const { data } = await service.findDetails(EVENT_ID);

    expect(ticketSelects).toHaveLength(2);
    expect(ticketSelects[0]).toContain('deposit_inr');
    expect(ticketSelects[1]).not.toContain('deposit_inr');
    expect(data.ticket_types).toHaveLength(1);
  });

  it('does not retry on other errors', async () => {
    const { service, eventSelects } = make([
      { data: null, error: { code: '500', message: 'boom' } },
    ]);

    await expect(service.findDetails(EVENT_ID)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
    expect(eventSelects).toHaveLength(1);
  });

  it('propagates a failure of the retry itself', async () => {
    const { service } = make([
      { data: null, error: missingColumn },
      { data: null, error: { code: '500', message: 'boom' } },
    ]);

    await expect(service.findDetails(EVENT_ID)).rejects.toBeInstanceOf(
      InternalServerErrorException,
    );
  });

  it('selects banner_url and website_url on the event', async () => {
    const { service, eventSelects } = make([{ data: row, error: null }]);
    await service.findDetails(EVENT_ID);
    expect(eventSelects[0]).toContain('banner_url');
    expect(eventSelects[0]).toMatch(/\bwebsite_url\b.*organizer:/s);
  });

  it('adds a value alias beside discount_value on offers', async () => {
    const offer = { id: 'o1', discount_type: 'percent', discount_value: 15 };
    const { service } = make([{ data: row, error: null }], [], [offer]);

    const { data } = await service.findDetails(EVENT_ID);

    expect(data.offers).toEqual([{ ...offer, value: 15 }]);
  });
});
