import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateEventDto, UpdateEventDto } from '../dto/event.dto';
import {
  isMissingColumn,
  mapCategory,
  mapEventFields,
  mapVocabulary,
  withoutPending,
} from './event-page.logic';
import { sanitiseRichText } from './sanitise-rich';

const base = {
  event_name: 'Pune Monsoon 10K',
  sport_type: 'running',
  start_date: '2027-01-10',
  city: 'Pune',
  state: 'Maharashtra',
  venue: 'Race Course',
  categories: [{ label: '10K', price_inr: 800 }],
};

const errorsOf = async (cls: new () => object, plain: object) =>
  (await validate(plainToInstance(cls, plain))).map((e) => e.property);

describe('sanitiseRichText', () => {
  it('drops scripts, styles and event-handler attributes', () => {
    expect(
      sanitiseRichText(
        '<p onclick="x()">Hi</p><script>alert(1)</script><style>a{}</style>',
      ),
    ).toBe('<p>Hi</p>');
  });

  it('keeps a safe link and adds rel, drops a javascript link', () => {
    expect(sanitiseRichText('<a href="https://x.in/a?b=1&c=2">go</a>')).toBe(
      '<a href="https://x.in/a?b=1&amp;c=2" rel="noopener noreferrer nofollow">go</a>',
    );
    expect(sanitiseRichText('<a href="javascript:alert(1)">go</a>')).toBe(
      '<a>go</a>',
    );
  });

  it('escapes an unclosed or unknown tag instead of passing it through', () => {
    expect(sanitiseRichText('a <img src=x onerror=y')).toBe(
      'a &lt;img src=x onerror=y',
    );
    expect(sanitiseRichText('<img src=x>text')).toBe('text');
    expect(sanitiseRichText('5 < 6')).toBe('5 &lt; 6');
  });

  it('neutralises markdown links with script schemes', () => {
    expect(sanitiseRichText('[x](javascript:alert(1))')).toBe('[x]()');
  });
});

describe('event page DTO validation', () => {
  it('accepts a full valid payload', async () => {
    const errors = await errorsOf(CreateEventDto, {
      ...base,
      tagline: 'Run the rain',
      start_time: '06:30',
      poster_url: 'https://cdn.example.in/p.jpg',
      sport_details: { course_type: 'loop', itra_points: 2, pacers: ['a'] },
      schedule_items: [{ day: 'Day 1', time: '06:30', title: 'Flag off' }],
      early_bird: [
        { category_label: '10K', price_inr: 600, valid_until: '2026-12-31' },
      ],
      categories: [
        { label: '10K', price_inr: 800, ticket_kind: 'addon', gender: '' },
      ],
    });
    expect(errors).toEqual([]);
  });

  it('rejects data URLs, bad times, long text and unknown vocab', async () => {
    const errors = await errorsOf(CreateEventDto, {
      ...base,
      poster_url: 'data:image/png;base64,AAAA',
      start_time: '25:00',
      tagline: 'x'.repeat(141),
      sport_details: { nested: { a: 1 } },
      ticketing_mode: 'sms',
    });
    expect(errors).toEqual(
      expect.arrayContaining([
        'poster_url',
        'start_time',
        'tagline',
        'sport_details',
        'ticketing_mode',
      ]),
    );
  });

  it('validates nested list rows and category limits', async () => {
    const errors = await errorsOf(UpdateEventDto, {
      schedule_items: [{ day: 'Day 1', time: '06:30', title: '' }],
      gallery_items: [{ url: 'data:image/png;base64,AAAA' }],
      categories: [{ label: 'A', price_inr: -1 }],
    });
    expect(errors).toEqual(
      expect.arrayContaining(['schedule_items', 'gallery_items', 'categories']),
    );
  });

  it('accepts empty string to clear a link and treats it as absent-safe', async () => {
    expect(
      await errorsOf(UpdateEventDto, { website_url: '', pincode: '' }),
    ).toEqual([]);
  });
});

describe('mapEventFields', () => {
  it('sanitises rich text and clears empty strings to null', () => {
    const { row } = mapEventFields({
      description: '<b>x</b><script>y</script>',
      tagline: '  ',
      website_url: '',
    });
    expect(row).toEqual({
      description: '<b>x</b>',
      tagline: null,
      website_url: null,
    });
  });

  it('maps vocabulary and keeps unmapped values in inclusion_extras', () => {
    const { row } = mapEventFields({
      amenities: ['washrooms', 'music', 'medical'],
      women_safety: ['female_medics', 'female_trek_leader'],
      inclusion_extras: { included: ['medal'] },
    });
    expect(row.amenities).toEqual(['toilets', 'medical']);
    expect(row.women_safety).toEqual(['female_medics']);
    expect(row.inclusion_extras).toEqual({
      included: ['medal'],
      amenities_other: ['music'],
      women_safety_other: ['female_trek_leader'],
    });
  });

  it('maps registration link, aid stations and unsupported ticketing mode', () => {
    const mapped = mapEventFields({
      ticketing_mode: 'none',
      external_registration_url: 'https://x.in',
      aid_stations: [
        { km: '5', name: 'Water', services: ['water'] },
        { km: '', name: ' ' },
      ],
    });
    expect(mapped.unsupported).toEqual(['ticketing_mode']);
    expect(mapped.row).not.toHaveProperty('ticketing_mode');
    expect(mapped.row.registration_url).toBe('https://x.in');
    expect(mapped.row.aid_stations).toEqual([
      { km: 5, name: 'Water', offers: ['water'] },
    ]);
  });

  it('keeps calendar dates and clock times as typed strings', () => {
    const { row } = mapEventFields({
      start_date: '2027-01-10',
      start_time: '06:30',
      changes_allowed_until: '2027-01-05T18:30:00+05:30',
    });
    expect(row).toEqual({
      start_date: '2027-01-10',
      start_time: '06:30',
      changes_allowed_until: '2027-01-05T18:30:00+05:30',
    });
  });
});

describe('registration, kit and certificate windows', () => {
  it('maps calendar days to timestamps that keep the same UTC day', () => {
    const { row } = mapEventFields({
      registration_opens_on: '2027-01-01',
      registration_closes_on: '2027-01-08',
      kit_collection_opens_on: '2027-01-09',
      kit_collection_closes_on: '2027-01-09',
      certificate_available_on: '2027-01-12',
    });
    expect(row).toEqual({
      registration_opens_at: '2027-01-01T06:00:00+05:30',
      registration_closes_at: '2027-01-08T23:59:59+05:30',
      bib_expo_opens_at: '2027-01-09T06:00:00+05:30',
      bib_expo_closes_at: '2027-01-09T23:59:59+05:30',
      certificate_available_at: '2027-01-12T06:00:00+05:30',
    });
    // 06:00 IST is 00:30 UTC and 23:59:59 IST is 18:29:59 UTC: same calendar day either way.
    expect(row.registration_opens_at).toMatch(/^2027-01-01T/);
  });

  it('clears a column with an empty string and ignores absent keys', () => {
    expect(mapEventFields({ certificate_available_on: '' }).row).toEqual({
      certificate_available_at: null,
    });
    expect(mapEventFields({}).row).toEqual({});
  });

  it('validates the day format on the DTO', async () => {
    expect(
      await errorsOf(CreateEventDto, {
        ...base,
        registration_opens_on: '2027-01-01',
        certificate_available_on: '',
      }),
    ).toEqual([]);
    expect(
      await errorsOf(CreateEventDto, {
        ...base,
        registration_opens_on: '2027-01-01T10:00:00Z',
      }),
    ).toContain('registration_opens_on');
  });
});

describe('mapCategory', () => {
  it('maps form values to live event_categories columns', () => {
    expect(
      mapCategory({
        label: 'Team',
        price_inr: 100,
        gender: '',
        ticket_kind: 'addon',
        required_documents: ['age_proof', 'emergency_contact_form', 'photo'],
        description: ' ',
        id: 'ignored',
      }),
    ).toEqual({
      label: 'Team',
      price_inr: 100,
      gender: 'open',
      ticket_kind: 'add_on',
      required_documents: ['govt_id', 'photo'],
      description: null,
    });
  });
});

describe('helpers', () => {
  it('mapVocabulary splits kept and other', () => {
    expect(mapVocabulary(['a', 'b', 'a'], new Set(['a']))).toEqual({
      kept: ['a'],
      other: ['b'],
    });
  });
  it('detects a missing column from code or message', () => {
    expect(isMissingColumn({ code: '42703' })).toBe(true);
    expect(isMissingColumn({ code: 'PGRST204', message: 'x' })).toBe(true);
    expect(isMissingColumn({ message: 'column "x" does not exist' })).toBe(
      true,
    );
    expect(isMissingColumn({ code: '23505', message: 'dup' })).toBe(false);
    expect(isMissingColumn(null)).toBe(false);
  });
  it('withoutPending strips only pending columns', () => {
    expect(withoutPending({ city: 'a', sponsor_items: [] })).toEqual({
      row: { city: 'a' },
      dropped: ['sponsor_items'],
    });
  });
});
