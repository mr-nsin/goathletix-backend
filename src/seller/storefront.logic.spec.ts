import { BadRequestException } from '@nestjs/common';
import { cleanStorefront, publishedOf } from './storefront.logic';

describe('cleanStorefront', () => {
  it('keeps known blocks and fields only', () => {
    expect(
      cleanStorefront([
        { type: 'hero', headline: ' Hi ', owner_id: 'x', image: '' },
        { type: 'row', pick: 'anything' },
        {
          type: 'videos',
          items: [{ title: 'A', url: 'https://youtu.be/abc' }, { url: '' }],
        },
      ]),
    ).toEqual({
      sections: [
        { type: 'hero', headline: 'Hi' },
        { type: 'row', pick: 'best' },
        {
          type: 'videos',
          items: [{ title: 'A', url: 'https://youtu.be/abc' }],
        },
      ],
    });
  });

  it.each([
    [[]],
    [[{ type: 'script' }]],
    [[{ type: 'hero', image: 'javascript:alert(1)' }]],
    [[{ type: 'hero', video: 'http://example.com/a.mp4' }]],
    [[{ type: 'hero', headline: 'x'.repeat(81) }]],
    [Array.from({ length: 17 }, () => ({ type: 'tiles' }))],
  ])('refuses %j', (input) => {
    expect(() => cleanStorefront(input)).toThrow(BadRequestException);
  });
});

describe('category tiles', () => {
  it('keeps the picked categories and drops empty ones', () => {
    expect(
      cleanStorefront([
        { type: 'tiles', tiles: [{ category: 'shoes', label: 'Run' }, {}] },
      ]).sections[0].tiles,
    ).toEqual([{ category: 'shoes', label: 'Run' }]);
  });
});

describe('the design', () => {
  const blocks = [{ type: 'hero' }];
  it('keeps known choices and hex colours only', () => {
    expect(
      cleanStorefront(blocks, {
        theme: 'track',
        font: 'comic',
        primary: '#AA0011',
        css: 'body{display:none}',
      }).design,
    ).toEqual({ theme: 'track', primary: '#aa0011' });
  });
  it.each(['red', '#fff', 'url(javascript:1)', '#12345g'])(
    'refuses the colour %s',
    (primary) => {
      expect(() => cleanStorefront(blocks, { primary })).toThrow(
        BadRequestException,
      );
    },
  );
  it('keeps the new blocks, their choices, and drops empty entries', () => {
    expect(
      cleanStorefront([
        {
          type: 'faq',
          bg: 'soft',
          align: 'sideways',
          hidden: true,
          items: [{ q: 'Q', a: 'A' }, { q: 'No answer' }],
        },
        {
          type: 'features',
          layout: 'list',
          items: [{ title: 'Fast', icon: 'x' }],
        },
        { type: 'gallery', items: [{ caption: 'no picture' }] },
      ]).sections,
    ).toEqual([
      { type: 'faq', bg: 'soft', hidden: true, items: [{ q: 'Q', a: 'A' }] },
      { type: 'features', layout: 'list', items: [{ title: 'Fast' }] },
      { type: 'gallery', items: [] },
    ]);
  });
  it.each([
    { type: 'banner', link: 'javascript:alert(1)' },
    { type: 'image', image: 'http://example.com/a.png' },
    { type: 'gallery', items: [{ image: 'data:text/html,x' }] },
    { type: 'toString' },
  ])('refuses %j', (block) => {
    expect(() => cleanStorefront([block])).toThrow(BadRequestException);
  });
});

describe('publishedOf', () => {
  it('never returns the draft', () => {
    const page = { sections: [{ type: 'hero' }] };
    expect(publishedOf({ ...page, draft: page })).toEqual(page);
    expect(publishedOf({ draft: page })).toBeNull();
    expect(publishedOf(null)).toBeNull();
  });
});

describe('the store templates', () => {
  it('saves the banner header, dark page and bento tiles', () => {
    const page = cleanStorefront([{ type: 'tiles', layout: 'bento' }], {
      theme: 'brand',
      header: 'marquee',
      surface: 'dark',
    });
    expect(page.design).toEqual({
      theme: 'brand',
      header: 'marquee',
      surface: 'dark',
    });
    expect(page.sections[0].layout).toBe('bento');
  });
  it.each(['midnight', 'bento'])('saves the %s theme', (theme) => {
    expect(cleanStorefront([{ type: 'hero' }], { theme }).design).toEqual({
      theme,
    });
  });
});
