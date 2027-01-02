import { BadRequestException } from '@nestjs/common';

/**
 * A store's page as the seller saved it: the blocks in order, and the look (colours, fonts, shapes). Everything here
 * ends up on a public page, so only known blocks, fields and choices are kept, words are capped, every address must be
 * https and a colour is six hex digits. There is no free HTML, CSS or script anywhere.
 *
 * The same lists live in the frontend (lib/store/storefront.ts): keep them in step.
 */
export interface StoreVideo {
  title: string;
  url?: string;
  poster?: string;
}
export interface StoreSection {
  type: string;
  [field: string]: unknown;
}
export type StoreDesign = Record<string, string>;
export interface StorefrontPage {
  sections: StoreSection[];
  design?: StoreDesign;
}
/** As kept in sellers.storefront: the published page, and the draft being worked on. */
export interface SavedStorefront extends Partial<StorefrontPage> {
  draft?: StorefrontPage;
}

const MAX_SECTIONS = 16;
const MAX_VIDEOS = 6;
const MAX_TILES = 6;

export const DESIGN_CHOICES: Record<string, readonly string[]> = {
  theme: [
    'classic',
    'track',
    'studio',
    'trail',
    'pop',
    'minimal',
    'brand',
    'midnight',
    'bento',
  ],
  font: ['modern', 'editorial', 'athletic', 'classic'],
  radius: ['square', 'soft', 'round'],
  spacing: ['compact', 'cosy', 'airy'],
  header: ['bar', 'centered', 'banner', 'marquee'],
  button: ['pill', 'rounded', 'outline'],
  card: ['plain', 'framed', 'raised'],
  surface: ['plain', 'tinted', 'dark'],
  motion: ['calm', 'none'],
};
const COLOURS = ['primary', 'accent'];

// The text fields of each block, with their longest length. All of it shows as typed, as plain text.
const TEXT: Record<string, Record<string, number>> = {
  hero: { headline: 80, text: 240 },
  spotlight: { title: 60, productSlug: 80 },
  tiles: { title: 60 },
  videos: { title: 60 },
  row: { title: 60 },
  catalogue: { title: 60 },
  about: { title: 60, text: 1500 },
  banner: { text: 160, label: 30 },
  text: { title: 80, text: 2000 },
  image: { title: 80, text: 300, label: 30 },
  gallery: { title: 60 },
  features: { title: 60 },
  faq: { title: 60 },
  contact: { title: 60, text: 300 },
};
const LINKS: Record<string, string[]> = {
  hero: ['image', 'video'],
  banner: ['link'],
  image: ['image', 'link'],
};
// Layout choices per block; anything else is left out and the page uses its default.
const BACKGROUND = ['soft', 'solid'];
const ALIGN = ['center'];
const CHOICES: Record<string, Record<string, readonly string[]>> = {
  hero: {
    layout: ['split', 'centered', 'bottom'],
    height: ['short', 'medium', 'tall'],
  },
  spotlight: { layout: ['left', 'right'] },
  tiles: { layout: ['mosaic', 'grid', 'circles', 'bento'] },
  videos: { layout: ['grid', 'feature'] },
  row: { layout: ['grid', 'rail'] },
  image: { layout: ['wide', 'left', 'right'] },
  gallery: { layout: ['grid', 'mosaic', 'rail'] },
  features: { layout: ['cards', 'list'] },
  about: { layout: ['split', 'stacked'] },
};
export const FEATURE_ICONS = [
  'truck',
  'returns',
  'shield',
  'star',
  'ruler',
  'leaf',
  'trophy',
  'chat',
];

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
  if (!URL.canParse(out) || new URL(out).protocol !== 'https:')
    throw new BadRequestException(
      'Links must be full addresses starting with https://',
    );
  return out;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const choice = (v: unknown, allowed: readonly string[]) =>
  typeof v === 'string' && allowed.includes(v) ? v : undefined;

/** A list inside a block, capped. Entries the reader finds nothing in are dropped. */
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

function section(raw: unknown): StoreSection {
  if (
    !isRecord(raw) ||
    typeof raw.type !== 'string' ||
    !Object.hasOwn(TEXT, raw.type)
  )
    throw new BadRequestException('That block is not one we know.');
  const type = raw.type;
  const out: StoreSection = { type };
  for (const [field, max] of Object.entries(TEXT[type])) {
    const value = text(raw[field], max);
    if (value !== undefined) out[field] = value;
  }
  for (const field of LINKS[type] ?? []) {
    const value = link(raw[field]);
    if (value !== undefined) out[field] = value;
  }
  for (const [field, allowed] of Object.entries(CHOICES[type] ?? {})) {
    const value = choice(raw[field], allowed);
    if (value !== undefined) out[field] = value;
  }
  const bg = choice(raw.bg, BACKGROUND);
  if (bg) out.bg = bg;
  const align = choice(raw.align, ALIGN);
  if (align) out.align = align;
  if (raw.hidden === true) out.hidden = true;

  if (type === 'row') out.pick = raw.pick === 'deals' ? 'deals' : 'best';
  if (type === 'tiles' && Array.isArray(raw.tiles))
    out.tiles = list(raw.tiles, MAX_TILES, 'categories', (t) => {
      const category = text(t.category, 40);
      const label = text(t.label, 40);
      const image = link(t.image);
      return category ? { category, label, image } : null;
    });
  if (type === 'videos')
    out.items = list(
      raw.items,
      MAX_VIDEOS,
      'videos',
      (v): StoreVideo | null => {
        const title = text(v.title, 80);
        const url = link(v.url);
        const poster = link(v.poster);
        return title ? { title, url, poster } : null;
      },
    );
  if (type === 'gallery')
    out.items = list(raw.items, 8, 'pictures', (p) => {
      const image = link(p.image);
      return image ? { image, caption: text(p.caption, 80) } : null;
    });
  if (type === 'features')
    out.items = list(raw.items, 6, 'highlights', (f) => {
      const title = text(f.title, 50);
      return title
        ? {
            title,
            text: text(f.text, 160),
            icon: choice(f.icon, FEATURE_ICONS),
          }
        : null;
    });
  if (type === 'faq')
    out.items = list(raw.items, 10, 'questions', (f) => {
      const q = text(f.q, 160);
      const a = text(f.a, 800);
      return q && a ? { q, a } : null;
    });
  return out;
}

export function cleanDesign(input: unknown): StoreDesign | undefined {
  if (input === undefined || input === null) return undefined;
  if (!isRecord(input))
    throw new BadRequestException('That design is not one we know.');
  const out: StoreDesign = {};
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
  return Object.keys(out).length ? out : undefined;
}

export function cleanStorefront(
  input: unknown,
  design?: unknown,
): StorefrontPage {
  if (!Array.isArray(input) || input.length === 0)
    throw new BadRequestException('Keep at least one block on the page.');
  if (input.length > MAX_SECTIONS)
    throw new BadRequestException(`A page holds up to ${MAX_SECTIONS} blocks.`);
  const out: StorefrontPage = { sections: input.map(section) };
  const look = cleanDesign(design);
  if (look) out.design = look;
  return out;
}

/** The published page only: the draft never leaves the dashboard. */
export function publishedOf(saved: unknown): StorefrontPage | null {
  if (!isRecord(saved) || !Array.isArray(saved.sections)) return null;
  const { sections, design } = saved as unknown as StorefrontPage;
  return design ? { sections, design } : { sections };
}
