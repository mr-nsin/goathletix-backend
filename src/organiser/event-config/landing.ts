/**
 * Event landing page configuration (GA-074 phase 1). PLAIN MODULE: no imports, no client or server APIs.
 *
 * KEEP IN STEP WITH THE BACKEND COPY: goathletix-backend/src/organiser/event-config/landing.ts is this same file
 * (the two repos are separate, so it is duplicated on purpose). The server runs `validateLanding` on every write and
 * never trusts the client; the public page runs `normaliseLanding` on whatever it reads and falls back to Classic.
 *
 * What an organiser can change is a fixed token set: no free-form CSS or HTML. Fonts are only families the site already
 * loads (Outfit and Roboto Condensed, see app/layout.tsx), so no font is downloaded for a landing page.
 */

export const TEMPLATES = [
  'classic',
  'bold',
  'minimal',
  'gallery',
  'schedule',
  'community',
  'poster',
  'spotlight',
] as const;
export type LandingTemplate = (typeof TEMPLATES)[number];

export const RADII = ['sm', 'md', 'lg'] as const;
export type LandingRadius = (typeof RADII)[number];

/** default and friendly: Outfit. editorial: Roboto Condensed headings over Outfit text. compact: Roboto Condensed throughout. */
export const FONT_PAIRS = [
  'default',
  'editorial',
  'friendly',
  'compact',
] as const;
export type LandingFontPair = (typeof FONT_PAIRS)[number];

export const HERO_STYLES = ['cover', 'wide', 'none'] as const;
export type LandingHeroStyle = (typeof HERO_STYLES)[number];

/** The blocks of the page body, in today's page order. `custom` is the organiser's own tabs as a group. */
export const SECTION_IDS = [
  'tickets',
  'glance',
  'about',
  'included',
  'glimpses',
  'course',
  'format',
  'eligibility',
  'schedule',
  'prizes',
  'policies',
  'safety',
  'venue',
  'reviews',
  'faq',
  'custom',
  'resources',
  'sponsors',
  'host',
] as const;
export type LandingSectionId = (typeof SECTION_IDS)[number];

/**
 * Blocks that can never be hidden: tickets, the organiser and the legal policies. (The key facts, the register panel and the
 * lifecycle banner sit outside this list: they are not sections, so no config can touch them.)
 */
export const REQUIRED_SECTIONS: readonly LandingSectionId[] = [
  'tickets',
  'policies',
  'host',
];

export const SECTION_LABELS: Record<LandingSectionId, string> = {
  tickets: 'Tickets',
  glance: 'Key details',
  about: 'About',
  included: "What's included",
  glimpses: 'Photos',
  course: 'Course',
  format: 'Format',
  eligibility: 'Eligibility',
  schedule: 'Schedule',
  prizes: 'Prizes',
  policies: 'Policies',
  safety: 'Safety',
  venue: 'Venue',
  reviews: 'Reviews',
  faq: 'FAQ',
  custom: 'Your own sections',
  resources: 'Documents',
  sponsors: 'Sponsors',
  host: 'Hosted by',
};

export const TEMPLATE_LABELS: Record<
  LandingTemplate,
  { name: string; blurb: string }
> = {
  classic: { name: 'Classic', blurb: "Today's event page, unchanged." },
  bold: { name: 'Bold', blurb: 'Large type and a strong colour block.' },
  minimal: { name: 'Minimal', blurb: 'Calm and text first, no hero image.' },
  gallery: {
    name: 'Gallery',
    blurb: 'Photo led, for events with past editions.',
  },
  schedule: {
    name: 'Schedule',
    blurb: 'Programme first, for multi-day events.',
  },
  community: {
    name: 'Community',
    blurb: 'For clubs and groups, with a join button.',
  },
  poster: {
    name: 'Poster',
    blurb: 'A tall picture beside the title, sections below.',
  },
  spotlight: {
    name: 'Spotlight',
    blurb: 'Everything centred in one focused column.',
  },
};

export interface LandingSection {
  id: LandingSectionId;
  visible: boolean;
}
export interface LandingLink {
  label: string;
  url: string;
}
export interface LandingConfig {
  /** Only a published config is used by the public page. */
  status: 'draft' | 'published';
  template: LandingTemplate;
  theme: {
    primary: string;
    accent: string;
    radius: LandingRadius;
    fontPair: LandingFontPair;
  };
  hero: { style: LandingHeroStyle; overlay: number };
  /** Order = array order. */
  sections: LandingSection[];
  cta: { label: string };
  footer: { links: LandingLink[] };
  /** A/B test of the hero style and register button text. Absent unless the organiser set one up. */
  experiment?: LandingExperiment;
}

export interface LandingExperiment {
  enabled: boolean;
  /** What version B changes. Version A is the page as configured. */
  variantB: { heroStyle?: LandingHeroStyle; ctaLabel?: string };
}

/** Below this many views in either version the editor makes no comparison. */
export const MIN_EXPERIMENT_VIEWS = 100;

export const MAX_CTA = 24;
export const MAX_LINKS = 3;
export const MAX_LINK_LABEL = 30;
export const MAX_LINK_URL = 300;
export const MAX_OVERLAY = 60;
/** Serialised size cap, enforced by the server. */
export const MAX_LANDING_BYTES = 8 * 1024;

const HEX = /^#[0-9a-fA-F]{6}$/;

const allVisible = (order: readonly LandingSectionId[]): LandingSection[] =>
  order.map((id) => ({ id, visible: true }));
/** Moves `first` to the front of the default order, in the given sequence. */
const front = (...first: LandingSectionId[]): LandingSectionId[] => [
  ...first,
  ...SECTION_IDS.filter((s) => !first.includes(s)),
];

type Preset = Omit<LandingConfig, 'status'>;

/** The starting points. Colours are chosen to clear 4.5:1 against white. */
export const PRESETS: Record<LandingTemplate, Preset> = {
  classic: {
    template: 'classic',
    theme: {
      primary: '#D31F45',
      accent: '#0B7A6C',
      radius: 'md',
      fontPair: 'default',
    },
    hero: { style: 'cover', overlay: 0 },
    sections: allVisible(SECTION_IDS),
    cta: { label: '' },
    footer: { links: [] },
  },
  bold: {
    template: 'bold',
    theme: {
      primary: '#1E3A8A',
      accent: '#B45309',
      radius: 'lg',
      fontPair: 'editorial',
    },
    hero: { style: 'wide', overlay: 40 },
    sections: allVisible(SECTION_IDS),
    cta: { label: 'Get your spot' },
    footer: { links: [] },
  },
  minimal: {
    template: 'minimal',
    theme: {
      primary: '#1F2937',
      accent: '#0F766E',
      radius: 'sm',
      fontPair: 'compact',
    },
    hero: { style: 'none', overlay: 0 },
    sections: allVisible(SECTION_IDS),
    cta: { label: '' },
    footer: { links: [] },
  },
  gallery: {
    template: 'gallery',
    theme: {
      primary: '#6D28D9',
      accent: '#0E7490',
      radius: 'lg',
      fontPair: 'friendly',
    },
    hero: { style: 'wide', overlay: 20 },
    sections: allVisible(front('glimpses')),
    cta: { label: '' },
    footer: { links: [] },
  },
  schedule: {
    template: 'schedule',
    theme: {
      primary: '#0F766E',
      accent: '#B91C1C',
      radius: 'md',
      fontPair: 'compact',
    },
    hero: { style: 'cover', overlay: 0 },
    sections: allVisible(front('schedule', 'tickets')),
    cta: { label: '' },
    footer: { links: [] },
  },
  community: {
    template: 'community',
    theme: {
      primary: '#BE185D',
      accent: '#1D4ED8',
      radius: 'lg',
      fontPair: 'friendly',
    },
    hero: { style: 'cover', overlay: 0 },
    sections: allVisible(front('about', 'host', 'tickets')),
    cta: { label: 'Join us' },
    footer: { links: [] },
  },
  poster: {
    template: 'poster',
    theme: {
      primary: '#9A3412',
      accent: '#155E75',
      radius: 'md',
      fontPair: 'editorial',
    },
    hero: { style: 'cover', overlay: 0 },
    sections: allVisible(SECTION_IDS),
    cta: { label: '' },
    footer: { links: [] },
  },
  spotlight: {
    template: 'spotlight',
    theme: {
      primary: '#4338CA',
      accent: '#9D174D',
      radius: 'lg',
      fontPair: 'friendly',
    },
    hero: { style: 'wide', overlay: 0 },
    sections: allVisible(front('about', 'tickets')),
    cta: { label: '' },
    footer: { links: [] },
  },
};

const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

/** The default (Classic), as a draft. */
export function defaultLanding(): LandingConfig {
  return { status: 'draft', ...clone(PRESETS.classic) };
}

/** Starts from a template: its theme, hero and section order. Keeps the organiser's button text and links, and the status. */
export function applyTemplate(
  base: LandingConfig,
  template: LandingTemplate,
): LandingConfig {
  const p = clone(PRESETS[template]);
  return {
    ...p,
    status: base.status,
    cta: { label: base.cta.label || p.cta.label },
    footer: base.footer,
    ...(base.experiment ? { experiment: base.experiment } : {}),
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// Contrast (WCAG 2.x relative luminance)

export function hexToRgb(hex: string): [number, number, number] | null {
  if (!HEX.test(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

export function luminance(hex: string): number {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, 1 to 21. An unreadable colour counts as 1. */
export function contrastRatio(a: string, b: string): number {
  if (!hexToRgb(a) || !hexToRgb(b)) return 1;
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** White or near-black, whichever reads better on `bg`. */
export function readableText(bg: string): '#FFFFFF' | '#0F172A' {
  return contrastRatio(bg, '#FFFFFF') >= contrastRatio(bg, '#0F172A')
    ? '#FFFFFF'
    : '#0F172A';
}

export const AA_TEXT = 4.5;

/** Plain-language warnings for the editor. Empty when the colours are fine. */
export function contrastWarnings(
  theme: Pick<LandingConfig['theme'], 'primary' | 'accent'>,
): string[] {
  const out: string[] = [];
  const onWhite = contrastRatio(theme.primary, '#FFFFFF');
  if (onWhite < AA_TEXT)
    out.push(
      `Main colour is hard to read as text on white (${onWhite.toFixed(1)}:1, aim for ${AA_TEXT}:1). Pick a darker shade.`,
    );
  const text = readableText(theme.primary);
  const onButton = contrastRatio(theme.primary, text);
  if (onButton < AA_TEXT)
    out.push(
      `Button text will be hard to read on the main colour (${onButton.toFixed(1)}:1). Pick a lighter or darker shade.`,
    );
  const accentWhite = contrastRatio(theme.accent, '#FFFFFF');
  if (accentWhite < AA_TEXT)
    out.push(
      `Accent colour is hard to read as text on white (${accentWhite.toFixed(1)}:1).`,
    );
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// Validation and normalisation

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const oneOf = <T extends string>(
  list: readonly T[],
  v: unknown,
): T | undefined =>
  (list as readonly string[]).includes(v as string) ? (v as T) : undefined;
const clean = (v: unknown, max: number): string =>
  typeof v === 'string'
    ? [...v]
        .filter(
          (ch) =>
            ch.charCodeAt(0) > 31 &&
            ch.charCodeAt(0) !== 127 &&
            ch !== '<' &&
            ch !== '>',
        )
        .join('')
        .trim()
        .slice(0, max)
    : '';

/** https only, a real host, no credentials, no whitespace. Returns the normalised URL or null. */
export function httpsUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  if (!s || s.length > MAX_LINK_URL || /\s/.test(s) || !/^https:\/\//i.test(s))
    return null;
  const m = /^https:\/\/([^/?#]*)([/?#].*)?$/i.exec(s);
  if (!m) return null;
  const authority = m[1];
  if (authority.includes('@')) return null;
  const host = authority.replace(/:\d{1,5}$/, '').toLowerCase();
  if (
    !/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(
      host,
    )
  )
    return null;
  return `https://${authority.toLowerCase()}${m[2] ?? ''}`;
}

/**
 * Lenient read: always returns a valid config, never throws. Unknown keys are dropped, numbers are clamped, text is cut to
 * length, bad colours and links are replaced or dropped, section ids come from the fixed list, missing sections are added back
 * in default order and required sections are forced visible.
 */
export function normaliseLanding(input: unknown): LandingConfig {
  return validateLanding(input).config;
}

/**
 * Strict read for writes: the same normalised config plus a list of problems the server turns into a 400.
 * Reported (not silently fixed): a non-object, an unknown template, a bad colour, and a footer link that is not a plain https URL.
 */
export function validateLanding(input: unknown): {
  config: LandingConfig;
  errors: string[];
} {
  const errors: string[] = [];
  const src = isObj(input) ? input : {};
  if (input !== undefined && input !== null && !isObj(input))
    errors.push('landing must be an object');

  const template = oneOf(TEMPLATES, src.template) ?? 'classic';
  if (src.template !== undefined && !oneOf(TEMPLATES, src.template))
    errors.push('unknown template');
  const base = PRESETS[template];

  const theme = isObj(src.theme) ? src.theme : {};
  const colour = (v: unknown, fallback: string, name: string): string => {
    if (v === undefined) return fallback;
    if (typeof v === 'string' && HEX.test(v)) return v.toUpperCase();
    errors.push(`${name} must be a #RRGGBB colour`);
    return fallback;
  };
  const hero = isObj(src.hero) ? src.hero : {};
  const overlayN = Number(hero.overlay);
  const overlay =
    hero.overlay === undefined || !Number.isFinite(overlayN)
      ? base.hero.overlay
      : Math.min(MAX_OVERLAY, Math.max(0, Math.round(overlayN)));

  // Sections: first mention of each known id wins; the rest are appended in default order.
  const seen = new Set<LandingSectionId>();
  const sections: LandingSection[] = [];
  if (Array.isArray(src.sections)) {
    for (const s of src.sections) {
      const id = isObj(s) ? oneOf(SECTION_IDS, s.id) : undefined;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      sections.push({
        id,
        visible: REQUIRED_SECTIONS.includes(id)
          ? true
          : (s as Record<string, unknown>).visible !== false,
      });
    }
  }
  if (!Array.isArray(src.sections))
    for (const s of base.sections) {
      seen.add(s.id);
      sections.push({ ...s });
    }
  for (const id of SECTION_IDS)
    if (!seen.has(id)) sections.push({ id, visible: true });

  const cta = isObj(src.cta) ? src.cta : {};
  const links: LandingLink[] = [];
  const rawLinks =
    isObj(src.footer) && Array.isArray(src.footer.links)
      ? src.footer.links
      : [];
  if (rawLinks.length > MAX_LINKS)
    errors.push(`at most ${MAX_LINKS} footer links`);
  for (const l of rawLinks.slice(0, MAX_LINKS)) {
    if (!isObj(l)) continue;
    const label = clean(l.label, MAX_LINK_LABEL);
    const url = httpsUrl(l.url);
    if (!label && !l.url) continue;
    if (!url) {
      errors.push('footer links must be https URLs');
      continue;
    }
    if (!label) {
      errors.push('footer links need a label');
      continue;
    }
    links.push({ label, url });
  }

  const config: LandingConfig = {
    status: src.status === 'published' ? 'published' : 'draft',
    template,
    theme: {
      primary: colour(theme.primary, base.theme.primary, 'primary'),
      accent: colour(theme.accent, base.theme.accent, 'accent'),
      radius: oneOf(RADII, theme.radius) ?? base.theme.radius,
      fontPair: oneOf(FONT_PAIRS, theme.fontPair) ?? base.theme.fontPair,
    },
    hero: { style: oneOf(HERO_STYLES, hero.style) ?? base.hero.style, overlay },
    sections,
    cta: {
      label:
        cta.label === undefined ? base.cta.label : clean(cta.label, MAX_CTA),
    },
    footer: { links },
  };
  const experiment = readExperiment(src.experiment, errors);
  if (experiment) config.experiment = experiment;
  return { config, errors };
}

/** Undefined unless there is something to keep, so a page without a test is stored exactly as before. */
function readExperiment(
  raw: unknown,
  errors: string[],
): LandingExperiment | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isObj(raw)) {
    errors.push('experiment must be an object');
    return undefined;
  }
  const b = isObj(raw.variantB) ? raw.variantB : {};
  const variantB: LandingExperiment['variantB'] = {};
  const heroStyle = oneOf(HERO_STYLES, b.heroStyle);
  if (heroStyle) variantB.heroStyle = heroStyle;
  else if (b.heroStyle !== undefined && b.heroStyle !== '')
    errors.push('unknown hero style for version B');
  const ctaLabel = clean(b.ctaLabel, MAX_CTA);
  if (ctaLabel) variantB.ctaLabel = ctaLabel;
  const enabled = raw.enabled === true;
  return enabled || heroStyle || ctaLabel ? { enabled, variantB } : undefined;
}

/** True when two configs differ in anything an organiser can edit. */
export const sameLanding = (a: LandingConfig, b: LandingConfig): boolean =>
  JSON.stringify(a) === JSON.stringify(b);

// ---------------------------------------------------------------------------------------------------------------------
// Public page helpers

/** The config the public page should use: only a published one, else null (Classic, exactly as today). */
export function publishedLanding(input: unknown): LandingConfig | null {
  if (!isObj(input) || input.status !== 'published') return null;
  return normaliseLanding(input);
}

/** Section ids in configured order, hidden ones removed. */
export function visibleSectionOrder(c: LandingConfig): LandingSectionId[] {
  return c.sections
    .filter((s) => s.visible || REQUIRED_SECTIONS.includes(s.id))
    .map((s) => s.id);
}

export const RADIUS_PX: Record<LandingRadius, number> = {
  sm: 8,
  md: 16,
  lg: 24,
};

/** The CSS variables and data attributes for the page root. Values come from fixed sets or validated hex, so they are safe in a style prop. */
export function landingRootProps(c: LandingConfig): {
  attrs: Record<string, string>;
  style: Record<string, string>;
} {
  const order = c.sections.map((s) => s.id);
  const hidden = c.sections
    .filter((s) => !s.visible && !REQUIRED_SECTIONS.includes(s.id))
    .map((s) => s.id);
  const style: Record<string, string> = {
    '--lp-primary': c.theme.primary,
    '--lp-on-primary': readableText(c.theme.primary),
    '--lp-accent': c.theme.accent,
    '--lp-radius': `${RADIUS_PX[c.theme.radius]}px`,
    '--lp-overlay': String(c.hero.overlay / 100),
  };
  order.forEach((id, i) => {
    style[`--lp-o-${id}`] = String(i + 1);
  });
  const custom =
    c.theme.primary !== PRESETS.classic.theme.primary ||
    c.theme.accent !== PRESETS.classic.theme.accent;
  const attrs: Record<string, string> = {
    'data-template': c.template,
    'data-lp-font': c.theme.fontPair,
    'data-lp-hero': c.hero.style,
    'data-lp-hide': hidden.join(' '),
  };
  if (custom) attrs['data-lp-colors'] = '';
  return { attrs, style };
}

/** For GET /events/:id/details: the normalised config when it is published, else null (Classic). Never throws. */
export function publishedLandingOrNull(input: unknown): LandingConfig | null {
  return publishedLanding(input);
}
