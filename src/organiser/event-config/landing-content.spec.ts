/* Website builder content: blocks, menu names, extra pages, and restarting an A/B test. */
import {
  MAX_LANDING_BYTES,
  applyTemplate,
  blockOrder,
  defaultLanding,
  moveRow,
  pageRows,
  validateLanding,
} from './landing';
import { experimentKey, readBase, sinceBase } from './landing-experiment';

const block = (over: object) => ({ id: 'b1', type: 'text', pos: 0, ...over });

describe('added sections', () => {
  it('leaves a page without content exactly as before', () => {
    const { config, errors } = validateLanding(defaultLanding());
    expect(errors).toEqual([]);
    expect(config).toEqual(defaultLanding());
    expect(Object.keys(config)).not.toContain('blocks');
  });

  it('strips markup, keeps line breaks and only takes https addresses', () => {
    const { config, errors } = validateLanding({
      blocks: [
        block({ body: '<script>x</script>\r\nsecond <b>line</b>' }),
        block({ id: 'b2', type: 'image', url: 'javascript:alert(1)' }),
        block({
          id: 'b3',
          type: 'people',
          items: [{ name: 'Asha', image: 'http://a.in/x.png', text: 'Coach' }],
        }),
      ],
    });
    expect(config.blocks?.[0].body).toBe('scriptx/script\nsecond bline/b');
    expect(config.blocks?.[1].url).toBeUndefined();
    expect(config.blocks?.[2].items?.[0]).toEqual({
      name: 'Asha',
      text: 'Coach',
    });
    expect(errors).toHaveLength(2);
  });

  it('limits counts, rejects unknown kinds and pages, and ignores extra keys', () => {
    const many = Array.from({ length: 9 }, (_, i) => block({ id: `b${i}` }));
    expect(validateLanding({ blocks: many }).errors[0]).toMatch(/at most 8/);
    expect(
      validateLanding({ blocks: [block({ type: 'html' })] }).errors,
    ).toEqual(['unknown added section']);
    expect(
      validateLanding({ pages: [{ id: '../x', title: 'X' }] }).errors,
    ).toHaveLength(1);
    const { config } = validateLanding({
      blocks: [block({ html: '<p>no</p>', page: 'gone' })],
    });
    expect(config.blocks?.[0]).not.toHaveProperty('html');
    expect(config.blocks?.[0]).not.toHaveProperty('page');
  });

  it('keeps a full page within the size limit', () => {
    const { config } = validateLanding({
      blocks: Array.from({ length: 8 }, (_, i) =>
        block({ id: `b${i}`, body: 'a'.repeat(5000) }),
      ),
    });
    expect(config.blocks?.[0].body).toHaveLength(2000);
    expect(JSON.stringify(config).length).toBeLessThan(MAX_LANDING_BYTES);
  });

  it('moves blocks among the built-in sections and keeps them through a template change', () => {
    let c = validateLanding({ blocks: [block({ title: 'News' })] }).config;
    expect(pageRows(c)[0].kind).toBe('block');
    c = moveRow(c, 0, 1);
    expect(c.blocks?.[0].pos).toBe(1);
    expect(blockOrder(c, 'b1')).toBe(101);
    expect(pageRows(moveRow(c, 1, -1))[0].kind).toBe('block');
    expect(applyTemplate(c, 'bold').blocks).toEqual(c.blocks);
  });

  it('keeps menu names and menu-hidden sections for known sections only', () => {
    const { config } = validateLanding({
      labels: { about: ' Our story ', nope: 'x', venue: '' },
      menuHidden: ['faq', 'nope'],
    });
    expect(config.labels).toEqual({ about: 'Our story' });
    expect(config.menuHidden).toEqual(['faq']);
  });
});

describe('restarting an A/B test', () => {
  it('keys on what version B changes, only while the test is on', () => {
    const e = (enabled: boolean, ctaLabel: string) => ({
      experiment: { enabled, variantB: { ctaLabel } },
    });
    expect(experimentKey(e(true, 'a'))).not.toBe(experimentKey(e(true, 'b')));
    expect(experimentKey(e(false, 'a'))).toBe('');
  });

  it('subtracts the counts collected before the change', () => {
    const base = readBase({
      experimentBase: {
        since: '2026-12-01',
        a: { views: 10, registerClicks: 1 },
        b: { views: 50, registerClicks: 5 },
      },
    })!;
    expect(
      sinceBase(
        {
          a: { views: 15, registerClicks: 3 },
          b: { views: 40, registerClicks: 9 },
        },
        base,
      ),
    ).toEqual({
      a: { views: 5, registerClicks: 2 },
      b: { views: 0, registerClicks: 4 },
    });
    expect(readBase({})).toBeNull();
  });
});
