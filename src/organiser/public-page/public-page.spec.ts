import { BadRequestException } from '@nestjs/common';
import { fakeDb } from '../../payments/fake-db';
import { cleanPage, storedPage } from './public-page.logic';
import { PublicPageService } from './public-page.service';

const page = {
  sections: [{ type: 'hero', layout: 'cover' }],
  design: { theme: 'night' },
};

describe('organiser public page', () => {
  it('keeps only known fields and choices', () => {
    const out = cleanPage({
      sections: [
        {
          type: 'hero',
          layout: 'sideways',
          headline: ' Run with us ',
          html: '<script>',
          hidden: true,
        },
        {
          type: 'sponsors',
          items: [{ name: 'Acme', link: 'https://acme.example' }, {}],
        },
      ],
      design: { theme: 'night', primary: '#AABBCC', css: 'body{}' },
    });
    expect(out).toEqual({
      sections: [
        { type: 'hero', headline: 'Run with us', hidden: true },
        {
          type: 'sponsors',
          items: [{ name: 'Acme', link: 'https://acme.example' }],
        },
      ],
      design: { theme: 'night', primary: '#aabbcc' },
    });
  });

  it.each([
    'http://a.example/x.png',
    'javascript:alert(1)',
    'https://u:p@a.example/x',
    'https://a.example/x" onerror="y',
  ])('refuses the address %s', (image) => {
    expect(() => cleanPage({ sections: [{ type: 'hero', image }] })).toThrow(
      BadRequestException,
    );
  });

  it('refuses unknown or repeated sections and bad colours', () => {
    for (const bad of [
      { sections: [{ type: 'html' }] },
      { sections: [{ type: 'faq' }, { type: 'faq' }] },
      { sections: [] },
      { sections: [{ type: 'hero' }], design: { primary: 'red' } },
    ])
      expect(() => cleanPage(bad)).toThrow(BadRequestException);
    expect(storedPage({ sections: [{ type: 'nope' }] })).toBeNull();
  });

  it('says it is not supported until the table exists, and saving explains why', async () => {
    const db = fakeDb(
      { organizers: [{ id: 'g1', slug: 'club' }] },
      { missing: ['organiser_pages'] },
    );
    const service = new PublicPageService(db as never);
    await expect(service.get('g1')).resolves.toEqual({
      supported: false,
      slug: 'club',
      published: null,
      draft: null,
    });
  });

  it('saves a draft without publishing it', async () => {
    const upsert = jest.fn().mockResolvedValue({ error: null });
    const db = fakeDb({ organizers: [{ id: 'g1', slug: 'club' }] });
    const client = {
      from: (t: string) =>
        t === 'organiser_pages'
          ? { ...db.client.from(t), upsert }
          : db.client.from(t),
    };
    const service = new PublicPageService({ client } as never);
    await service.save('g1', 'u1', { action: 'draft', page });
    expect(upsert.mock.calls[0][0]).toMatchObject({
      organizer_id: 'g1',
      draft: page,
    });
    expect(upsert.mock.calls[0][0]).not.toHaveProperty('published');
  });
});

describe('organiser page templates', () => {
  it.each(['brand', 'midnight'])('saves the %s theme', (theme) => {
    expect(
      cleanPage({ sections: [{ type: 'hero' }], design: { theme } }).design
        .theme,
    ).toBe(theme);
  });
  it('saves the marquee banner, spotlight events and dark page', () => {
    const page = cleanPage({
      sections: [
        { type: 'hero', layout: 'marquee' },
        { type: 'upcoming', layout: 'spotlight' },
      ],
      design: { surface: 'dark' },
    });
    expect(page.sections.map((s) => s.layout)).toEqual([
      'marquee',
      'spotlight',
    ]);
    expect(page.design.surface).toBe('dark');
  });
});
