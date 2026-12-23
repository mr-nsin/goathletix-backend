/* Same cases as goathletix-frontend/src/lib/landing/landing.test.ts. */
import {
  PRESETS,
  REQUIRED_SECTIONS,
  SECTION_IDS,
  TEMPLATES,
  applyTemplate,
  contrastRatio,
  contrastWarnings,
  defaultLanding,
  httpsUrl,
  landingRootProps,
  normaliseLanding,
  publishedLanding,
  readableText,
  validateLanding,
  visibleSectionOrder,
} from './landing';

describe('presets', () => {
  it('every template is valid and survives normalisation unchanged', () => {
    for (const t of TEMPLATES) {
      const p = { status: 'draft' as const, ...PRESETS[t] };
      const { config, errors } = validateLanding(p);
      expect(errors).toEqual([]);
      expect(config).toEqual(p);
      expect(config.sections.map((s) => s.id).sort()).toEqual(
        [...SECTION_IDS].sort(),
      );
    }
  });
  it('brand colours of every preset read as text on white', () => {
    for (const t of TEMPLATES)
      expect(contrastWarnings(PRESETS[t].theme)).toEqual([]);
  });
  it('applyTemplate keeps button text, links and status', () => {
    const base = {
      ...defaultLanding(),
      status: 'published' as const,
      cta: { label: 'Enter now' },
      footer: { links: [{ label: 'Club', url: 'https://club.example.com' }] },
    };
    const next = applyTemplate(base, 'schedule');
    expect(next.template).toBe('schedule');
    expect(next.status).toBe('published');
    expect(next.cta.label).toBe('Enter now');
    expect(next.footer.links).toHaveLength(1);
    expect(next.sections[0].id).toBe('schedule');
  });
});

describe('validation', () => {
  it('falls back to Classic for junk', () => {
    expect(normaliseLanding('x').template).toBe('classic');
    expect(normaliseLanding(null).template).toBe('classic');
    expect(normaliseLanding({ template: 'nope' }).template).toBe('classic');
    expect(validateLanding({ template: 'nope' }).errors).toContain(
      'unknown template',
    );
  });
  it('drops unknown keys, clamps overlay, cuts the button label', () => {
    const c = normaliseLanding({
      evil: 1,
      hero: { overlay: 999, style: 'wide', extra: 1 },
      cta: { label: 'x'.repeat(80) },
      theme: { radius: 'xl' },
    });
    expect(c).not.toHaveProperty('evil');
    expect(c.hero.overlay).toBe(60);
    expect(normaliseLanding({ hero: { overlay: -5 } }).hero.overlay).toBe(0);
    expect(c.cta.label).toHaveLength(24);
    expect(c.theme.radius).toBe('md');
  });
  it('strips angle brackets and control characters from text', () => {
    expect(normaliseLanding({ cta: { label: '<b>Go</b>\n' } }).cta.label).toBe(
      'bGo/b',
    );
  });
  it('accepts only https links and at most three', () => {
    expect(httpsUrl('https://club.example.com/x?y=1')).toBe(
      'https://club.example.com/x?y=1',
    );
    for (const bad of [
      'http://a.com',
      'javascript:alert(1)',
      'https://user@a.com',
      '//a.com',
      'https://localhost',
      'https://a.com/ x',
      'ftp://a.com',
      5,
      '',
    ]) {
      expect(httpsUrl(bad)).toBeNull();
    }
    const v = validateLanding({
      footer: { links: [{ label: 'A', url: 'http://a.com' }] },
    });
    expect(v.errors).toContain('footer links must be https URLs');
    expect(v.config.footer.links).toEqual([]);
    const four = validateLanding({
      footer: {
        links: [1, 2, 3, 4].map((n) => ({
          label: `L${n}`,
          url: `https://a${n}.example.com`,
        })),
      },
    });
    expect(four.errors).toContain('at most 3 footer links');
    expect(four.config.footer.links).toHaveLength(3);
  });
  it('rejects bad colours', () => {
    const v = validateLanding({ theme: { primary: 'red' } });
    expect(v.errors).toContain('primary must be a #RRGGBB colour');
    expect(v.config.theme.primary).toBe(PRESETS.classic.theme.primary);
  });
  it('required sections cannot be hidden or dropped', () => {
    const c = normaliseLanding({
      sections: SECTION_IDS.map((id) => ({ id, visible: false })),
    });
    for (const id of REQUIRED_SECTIONS)
      expect(c.sections.find((s) => s.id === id)?.visible).toBe(true);
    const dropped = normaliseLanding({
      sections: [{ id: 'about', visible: true }],
    });
    expect(dropped.sections).toHaveLength(SECTION_IDS.length);
    for (const id of REQUIRED_SECTIONS)
      expect(visibleSectionOrder(dropped)).toContain(id);
    expect(dropped.sections[0].id).toBe('about');
  });
  it('ignores unknown and repeated section ids', () => {
    const c = normaliseLanding({
      sections: [
        { id: 'hack' },
        { id: 'faq', visible: false },
        { id: 'faq', visible: true },
      ],
    });
    expect(c.sections.filter((s) => s.id === 'faq')).toEqual([
      { id: 'faq', visible: false },
    ]);
    expect(c.sections.some((s) => (s.id as string) === 'hack')).toBe(false);
  });
});

describe('contrast', () => {
  it('matches known WCAG ratios', () => {
    expect(contrastRatio('#000000', '#FFFFFF')).toBeCloseTo(21, 0);
    expect(contrastRatio('#FFFFFF', '#FFFFFF')).toBeCloseTo(1, 5);
    expect(contrastRatio('#767676', '#FFFFFF')).toBeGreaterThan(4.5);
    expect(contrastRatio('#777777', '#FFFFFF')).toBeLessThan(4.6);
  });
  it('picks a readable text colour', () => {
    expect(readableText('#111111')).toBe('#FFFFFF');
    expect(readableText('#FFE066')).toBe('#0F172A');
  });
  it('warns when the main colour is weak on white', () => {
    expect(
      contrastWarnings({ primary: '#FFE066', accent: '#0B7A6C' }).length,
    ).toBeGreaterThan(0);
    expect(contrastWarnings({ primary: '#1E3A8A', accent: '#0B7A6C' })).toEqual(
      [],
    );
  });
});

describe('public helpers', () => {
  it('uses only a published config', () => {
    expect(
      publishedLanding({ ...defaultLanding(), status: 'draft' }),
    ).toBeNull();
    expect(publishedLanding(null)).toBeNull();
    expect(
      publishedLanding({ ...defaultLanding(), status: 'published' })?.template,
    ).toBe('classic');
  });
  it('root props carry order, hidden sections and colour flag', () => {
    const c = normaliseLanding({
      template: 'bold',
      sections: [
        { id: 'faq', visible: false },
        { id: 'about', visible: true },
      ],
    });
    const p = landingRootProps(c);
    expect(p.attrs['data-template']).toBe('bold');
    expect(p.attrs['data-lp-hide']).toContain('faq');
    expect(p.style['--lp-o-faq']).toBe('100');
    expect(p.style['--lp-o-about']).toBe('200');
    expect('data-lp-colors' in p.attrs).toBe(true);
    expect('data-lp-colors' in landingRootProps(defaultLanding()).attrs).toBe(
      false,
    );
  });
});

describe('new templates', () => {
  it('poster and spotlight are templates with readable colours', () => {
    for (const t of ['poster', 'spotlight'] as const) {
      expect(TEMPLATES).toContain(t);
      expect(contrastWarnings(PRESETS[t].theme)).toEqual([]);
      expect(applyTemplate(defaultLanding(), t).template).toBe(t);
    }
  });
});

describe('A/B experiment', () => {
  it('is absent unless set up', () => {
    expect(defaultLanding()).not.toHaveProperty('experiment');
    expect(
      normaliseLanding({ experiment: { enabled: false, variantB: {} } }),
    ).not.toHaveProperty('experiment');
  });
  it('keeps only the two things version B may change', () => {
    const c = normaliseLanding({
      experiment: {
        enabled: true,
        extra: 1,
        variantB: {
          heroStyle: 'none',
          ctaLabel: `<b>${'x'.repeat(40)}`,
          template: 'bold',
        },
      },
    });
    expect(c.experiment).toEqual({
      enabled: true,
      variantB: { heroStyle: 'none', ctaLabel: `b${'x'.repeat(23)}` },
    });
    expect(applyTemplate(c, 'bold').experiment).toEqual(c.experiment);
  });
  it('reports a bad hero style or shape', () => {
    expect(
      validateLanding({
        experiment: { enabled: true, variantB: { heroStyle: 'huge' } },
      }).errors,
    ).toHaveLength(1);
    expect(validateLanding({ experiment: 'yes' }).errors).toHaveLength(1);
  });
});
