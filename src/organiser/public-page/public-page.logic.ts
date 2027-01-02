import { BadRequestException } from '@nestjs/common';

/**
 * An organiser's public page as they saved it: the look, and the sections in order. Everything here ends up on a public
 * page, so only known sections, fields and choices are kept, words are capped, every address must be https and a colour
 * is six hex digits. There is no free HTML, CSS or script anywhere.
 *
 * The same lists live in the frontend (lib/organiser/publicPage.ts): keep them in step.
 */
export interface PageSection {
  type: string;
  [field: string]: unknown;
}
export interface PublicPageLayout {
  sections: PageSection[];
  design: Record<string, string>;
}

export const DESIGN_CHOICES: Record<string, readonly string[]> = {
  theme: [
    'stadium',
    'night',
    'meadow',
    'sunrise',
    'ocean',
    'paper',
    'carnival',
    'brand',
    'midnight',
  ],
  font: ['modern', 'editorial', 'athletic', 'friendly'],
  radius: ['square', 'soft', 'round'],
  spacing: ['compact', 'cosy', 'airy'],
  card: ['plain', 'framed', 'raised'],
  button: ['pill', 'rounded', 'outline'],
  surface: ['plain', 'tinted', 'dark'],
  motion: ['calm', 'none'],
};
const COLOURS = ['primary', 'accent'];

/** Sections and the longest length of each of their text fields. */
const TEXT: Record<string, Record<string, number>> = {
  hero: { headline: 80, text: 240 },
  about: { title: 60, text: 2000 },
  upcoming: { title: 60 },
  past: { title: 60 },
  gallery: { title: 60 },
  video: { title: 60 },
  results: { title: 60 },
  sponsors: { title: 60 },
  team: { title: 60 },
  faq: { title: 60 },
  contact: { title: 60, text: 300 },
};
const LINKS: Record<string, string[]> = { hero: ['image'], video: ['url'] };
const LAYOUTS: Record<string, readonly string[]> = {
  hero: ['cover', 'split', 'centered', 'minimal', 'marquee'],
  about: ['split', 'stacked'],
  upcoming: ['cards', 'list', 'rail', 'spotlight'],
  past: ['cards', 'list', 'rail'],
  gallery: ['grid', 'mosaic', 'rail'],
  sponsors: ['grid', 'strip'],
  team: ['grid', 'list'],
};
/** A page has one of each at most. */
const MAX_SECTIONS = Object.keys(TEXT).length;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const choice = (v: unknown, allowed: readonly string[]) =>
  typeof v === 'string' && allowed.includes(v) ? v : undefined;

function text(v: unknown, max: number): string | undefined {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string')
    throw new BadRequestException('Text fields must be words.');
  const out = v.trim();
  if (out.length > max)
    throw new BadRequestException(`Keep that text within ${max} characters.`);
  return out || undefined;
}

function link(v: unknown): string | undefined {
  const out = text(v, 500);
  if (out === undefined) return undefined;
  if (
    !URL.canParse(out) ||
    new URL(out).protocol !== 'https:' ||
    /[\s"<>]/.test(out) ||
    new URL(out).username
  )
    throw new BadRequestException(
      'Links must be full addresses starting with https://',
    );
  return out;
}

function list<T>(
  v: unknown,
  max: number,
  what: string,
  read: (r: Record<string, unknown>) => T | null,
): T[] {
  const items = Array.isArray(v) ? v : [];
  if (items.length > max)
    throw new BadRequestException(`Add up to ${max} ${what}.`);
  return items.filter(isRecord).flatMap((r) => {
    const out = read(r);
    return out ? [out] : [];
  });
}

function section(raw: unknown): PageSection {
  if (
    !isRecord(raw) ||
    typeof raw.type !== 'string' ||
    !Object.hasOwn(TEXT, raw.type)
  )
    throw new BadRequestException('That section is not one we know.');
  const type = raw.type;
  const out: PageSection = { type };
  for (const [field, max] of Object.entries(TEXT[type])) {
    const value = text(raw[field], max);
    if (value !== undefined) out[field] = value;
  }
  for (const field of LINKS[type] ?? []) {
    const value = link(raw[field]);
    if (value !== undefined) out[field] = value;
  }
  const layout = choice(raw.layout, LAYOUTS[type] ?? []);
  if (layout) out.layout = layout;
  if (raw.hidden === true) out.hidden = true;

  if (type === 'gallery')
    out.items = list(raw.items, 12, 'pictures', (p) => {
      const image = link(p.image);
      return image ? { image, caption: text(p.caption, 80) } : null;
    });
  if (type === 'sponsors')
    out.items = list(raw.items, 16, 'sponsors', (p) => {
      const name = text(p.name, 60);
      return name ? { name, image: link(p.image), link: link(p.link) } : null;
    });
  if (type === 'team')
    out.items = list(raw.items, 12, 'people', (p) => {
      const name = text(p.name, 60);
      return name
        ? { name, role: text(p.role, 60), image: link(p.image) }
        : null;
    });
  if (type === 'faq')
    out.items = list(raw.items, 12, 'questions', (f) => {
      const q = text(f.q, 160);
      const a = text(f.a, 800);
      return q && a ? { q, a } : null;
    });
  return out;
}

function design(input: unknown): Record<string, string> {
  if (input === undefined || input === null) return {};
  if (!isRecord(input))
    throw new BadRequestException('That design is not one we know.');
  const out: Record<string, string> = {};
  for (const [field, allowed] of Object.entries(DESIGN_CHOICES)) {
    const value = choice(input[field], allowed);
    if (value) out[field] = value;
  }
  for (const field of COLOURS) {
    const value = input[field];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(value))
      throw new BadRequestException('A colour is written like #1a2b3c.');
    out[field] = value.toLowerCase();
  }
  return out;
}

export function cleanPage(input: unknown): PublicPageLayout {
  if (!isRecord(input) || !Array.isArray(input.sections))
    throw new BadRequestException('Send the sections of the page.');
  if (!input.sections.length || input.sections.length > MAX_SECTIONS)
    throw new BadRequestException(
      `A page holds 1 to ${MAX_SECTIONS} sections.`,
    );
  const sections = input.sections.map(section);
  if (new Set(sections.map((s) => s.type)).size !== sections.length)
    throw new BadRequestException('Each section can be on the page once.');
  return { sections, design: design(input.design) };
}

/** A stored value read back, or null when it is not a page we can show. */
export function storedPage(value: unknown): PublicPageLayout | null {
  try {
    return value ? cleanPage(value) : null;
  } catch {
    return null;
  }
}
