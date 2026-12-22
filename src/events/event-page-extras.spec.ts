import { EventsService } from './events.service';
import {
  jsonbList,
  safeHttpUrl,
  shapeDocumentItems,
  shapeInclusionExtras,
  shapePrizeItems,
  shapeScheduleItems,
  shapeSponsorItems,
  shapeVenueExtras,
  shapeGalleryItems,
} from './event-page-extras';
import { SupabaseService } from '../supabase.service';

const EVENT_ID = '123e4567-e89b-42d3-a456-426614174000';
const ctx = { startDate: '2027-02-14', categoryIdByLabel: new Map() };

describe('event-page-extras helpers (GA-071)', () => {
  it('treats null / malformed jsonb as empty', () => {
    expect(jsonbList(null)).toEqual([]);
    expect(jsonbList('{not json')).toEqual([]);
    expect(jsonbList({ a: 1 })).toEqual([]);
    expect(jsonbList([1, 'x', null, { a: 1 }])).toEqual([{ a: 1 }]);
    expect(shapeVenueExtras('garbage')).toBeNull();
    expect(shapeInclusionExtras([1])).toBeNull();
    expect(shapeScheduleItems(42, ctx)).toEqual([]);
  });

  it('caps list length at 200', () => {
    const big = Array.from({ length: 500 }, (_, i) => ({ name: `s${i}` }));
    expect(shapeSponsorItems(big)).toHaveLength(200);
  });

  it('keeps only absolute http(s) URLs', () => {
    expect(safeHttpUrl('https://a.example/x.png')).toBe(
      'https://a.example/x.png',
    );
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,<b>x</b>')).toBeNull();
    expect(safeHttpUrl('//a.example/x')).toBeNull();
    expect(safeHttpUrl('ftp://a.example/x')).toBeNull();
    const [s] = shapeSponsorItems([
      { name: 'Acme', logo_url: 'javascript:x', url: 'http://acme.example' },
    ]);
    expect(s).toMatchObject({
      logo_url: null,
      website_url: 'http://acme.example',
    });
    expect(
      shapeDocumentItems([
        { type: 'waiver', title: 'W', url: 'javascript:x' },
        { type: 'map', title: 'M', url: 'https://m.example/m.pdf' },
      ]),
    ).toEqual([
      { kind: 'route_map', label: 'M', url: 'https://m.example/m.pdf' },
    ]);
    expect(
      shapeGalleryItems([{ url: 'file:///etc/passwd' }, { url: 'x' }]),
    ).toEqual([]);
  });

  it('strips HTML from text and maps shapes', () => {
    const [sch] = shapeScheduleItems(
      [
        {
          day: '',
          time: '6:30',
          title: '<b>Flag off</b>',
          detail: '<i>go</i>',
        },
      ],
      ctx,
    );
    expect(sch).toEqual({
      title: 'Flag off',
      starts_at: '2027-02-14T06:30:00+05:30',
      ends_at: null,
      notes: 'go',
    });
    const [aw] = shapePrizeItems(
      [{ rank: '1-3', category: '', prize: 'Medal', value: '5,000' }],
      ctx,
    );
    expect(aw).toMatchObject({
      position_from: 1,
      position_to: 3,
      cash_inr: 5000,
      prize_text: 'Medal',
    });
    expect(
      shapeVenueExtras({
        how_to_reach: '<script>x</script>Take the metro',
        lat: '18.5',
        lng: 999,
      }),
    ).toMatchObject({ how_to_reach: 'xTake the metro', lat: 18.5, lng: null });
  });
});

describe('EventsService.findDetails jsonb sections (GA-071)', () => {
  const missing = { code: '42703', message: 'column events.x does not exist' };

  function make(
    eventResponses: { data: unknown; error: unknown }[],
    tables: Record<string, unknown[]> = {},
  ) {
    const eventSelects: string[] = [];
    const client = {
      from: (table: string) => {
        const state = { rows: tables[table] ?? [] };
        const builder: Record<string, unknown> = {};
        const chain = () => builder;
        for (const m of ['eq', 'order', 'limit', 'in', 'is']) {
          builder[m] = chain;
        }
        builder.select = (s: string) => {
          if (table === 'events') eventSelects.push(s);
          return builder;
        };
        builder.maybeSingle = () =>
          Promise.resolve(
            eventResponses.shift() ?? { data: null, error: null },
          );
        builder.then = (resolve: (v: unknown) => unknown) =>
          Promise.resolve({ data: state.rows, error: null }).then(resolve);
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
    return { service, eventSelects, warn };
  }

  const baseRow = {
    id: EVENT_ID,
    event_name: 'Hill Run',
    start_date: '2027-02-14',
    organizer: null,
  };

  it('selects the jsonb columns and strips them from event', async () => {
    const { service, eventSelects } = make([
      {
        data: {
          ...baseRow,
          schedule_items: [],
          venue_extras: { parking: 'Gate 2' },
        },
        error: null,
      },
    ]);
    const { data } = await service.findDetails(EVENT_ID);
    expect(eventSelects[0]).toContain('schedule_items');
    expect(eventSelects[0]).toContain('inclusion_extras');
    expect(data.event).not.toHaveProperty('schedule_items');
    expect(data.event).not.toHaveProperty('venue_extras');
    expect(data.venue_extras).toMatchObject({ parking: 'Gate 2' });
    expect(data.inclusion_extras).toBeNull();
  });

  it('merges relational rows with jsonb items without duplicating', async () => {
    const { service } = make(
      [
        {
          data: {
            ...baseRow,
            schedule_items: [
              { title: 'Flag off', time: '06:00' },
              { title: 'Prize ceremony', time: '10:00' },
            ],
            sponsor_items: [
              { name: 'ACME', tier: 'gold' },
              { name: 'Beta', tier: 'silver' },
            ],
            document_items: [
              { type: 'handbook', title: 'Guide', url: 'https://g.example/a' },
            ],
            gallery_items: [{ url: 'https://p.example/1.jpg', cover: true }],
          },
          error: null,
        },
      ],
      {
        event_schedule_items: [
          {
            title: 'flag off',
            starts_at: '2027-02-14T06:00:00+05:30',
            ends_at: null,
            notes: null,
            sort_order: 0,
          },
        ],
        event_sponsors: [
          {
            name: 'Acme',
            tier: 'gold',
            logo_url: null,
            website_url: null,
            sort_order: 0,
            created_at: null,
          },
        ],
        event_resources: [
          {
            id: 'r',
            kind: 'athlete_guide',
            label: 'G',
            url: 'https://g.example/a',
          },
        ],
        event_media: [
          {
            id: 'm1',
            url: 'https://p.example/1.jpg',
            kind: 'photo',
            caption: null,
            credit: null,
            edition_year: null,
            is_cover: false,
            created_at: null,
          },
        ],
      },
    );
    const { data } = await service.findDetails(EVENT_ID);
    expect(data.schedule.map((s) => s.title)).toEqual([
      'flag off',
      'Prize ceremony',
    ]);
    expect(data.sponsors.map((s) => s.name)).toEqual(['Acme', 'Beta']);
    expect(data.resources).toHaveLength(1);
    expect(data.media).toHaveLength(1);
  });

  it('ignores malformed jsonb', async () => {
    const { service } = make([
      {
        data: {
          ...baseRow,
          schedule_items: '{oops',
          sponsor_items: 7,
          prize_items: { a: 1 },
          document_items: null,
          gallery_items: 'x',
          venue_extras: [],
          inclusion_extras: 'nope',
        },
        error: null,
      },
    ]);
    const { data } = await service.findDetails(EVENT_ID);
    expect(data.schedule).toEqual([]);
    expect(data.sponsors).toEqual([]);
    expect(data.awards).toEqual([]);
    expect(data.venue_extras).toBeNull();
    expect(data.inclusion_extras).toBeNull();
  });

  it('exposes landing only when published, null otherwise (GA-074)', async () => {
    const row = { data: baseRow, error: null };
    const published = make([row], {
      event_settings: [{ landing: { status: 'published', template: 'bold' } }],
    });
    expect(
      (await published.service.findDetails(EVENT_ID)).data.landing,
    ).toMatchObject({
      template: 'bold',
      status: 'published',
    });
    const draft = make([row], {
      event_settings: [{ landing: { status: 'draft', template: 'bold' } }],
    });
    expect((await draft.service.findDetails(EVENT_ID)).data.landing).toBeNull();
    const none = make([row]);
    expect((await none.service.findDetails(EVENT_ID)).data.landing).toBeNull();
  });

  it('retries without the new columns on 42703 and warns once', async () => {
    const { service, eventSelects, warn } = make([
      { data: null, error: missing },
      { data: baseRow, error: null },
      { data: null, error: missing },
      { data: baseRow, error: null },
    ]);
    const { data } = await service.findDetails(EVENT_ID);
    await service.findDetails(EVENT_ID);
    expect(eventSelects[0]).toContain('gallery_items');
    expect(eventSelects[1]).not.toContain('gallery_items');
    expect(data.venue_extras).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

import { shapeCustomTabs, shapeDivisions, shapeSurvey } from './events.service';

describe('WP9 public config shapes', () => {
  it('orders tabs, drops blank titles and cleans bodies', () => {
    const tabs = shapeCustomTabs([
      {
        id: 'b',
        title: 'Rules',
        body: '<script>x</script><b>Hi</b>',
        sort_order: 2,
      },
      { id: 'a', title: 'Kit', body: 'Bring shoes', sort_order: 1 },
      { id: 'c', title: ' ', body: 'x', sort_order: 0 },
    ]);
    expect(tabs.map((t) => t.title)).toEqual(['Kit', 'Rules']);
    expect(tabs[1].body).toBe('<b>Hi</b>');
  });

  it('shapes divisions and an enabled survey only', () => {
    expect(
      shapeDivisions([
        {
          id: 'd',
          name: 'Open',
          gender: 'open',
          min_age: null,
          max_age: 40,
          sort_order: 0,
        },
      ]),
    ).toEqual([
      { id: 'd', name: 'Open', gender: 'open', min_age: null, max_age: 40 },
    ]);
    expect(shapeSurvey([{ is_enabled: false, questions: ['a'] }])).toBeNull();
    expect(shapeSurvey([{ is_enabled: true, questions: ['a'] }])).toEqual({
      questions: ['a'],
    });
    expect(shapeSurvey([])).toBeNull();
  });
});
