import { BadRequestException } from '@nestjs/common';
import { cleanStorefront } from './storefront.logic';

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
    [Array.from({ length: 13 }, () => ({ type: 'tiles' }))],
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
