import { BadRequestException } from '@nestjs/common';

/**
 * A store's page layout as the seller saved it. Everything here ends up on a public page, so only the known blocks and
 * fields are kept, words are capped and every address must be https.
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

const MAX_SECTIONS = 12;
const MAX_VIDEOS = 6;
const MAX_TILES = 6;
// The text fields of each block, with their longest length. `headline` and `text` show as typed.
const TEXT: Record<string, Record<string, number>> = {
  hero: { headline: 80, text: 240 },
  spotlight: { title: 60, productSlug: 80 },
  tiles: { title: 60 },
  videos: { title: 60 },
  row: { title: 60 },
  catalogue: { title: 60 },
  about: { title: 60, text: 1500 },
};
const LINKS: Record<string, string[]> = { hero: ['image', 'video'] };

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

export function cleanStorefront(input: unknown): { sections: StoreSection[] } {
  if (!Array.isArray(input) || input.length === 0)
    throw new BadRequestException('Keep at least one block on the page.');
  if (input.length > MAX_SECTIONS)
    throw new BadRequestException(`A page holds up to ${MAX_SECTIONS} blocks.`);
  const sections = input.map((raw): StoreSection => {
    if (!isRecord(raw) || typeof raw.type !== 'string' || !(raw.type in TEXT))
      throw new BadRequestException('That block is not one we know.');
    const out: StoreSection = { type: raw.type };
    for (const [field, max] of Object.entries(TEXT[raw.type])) {
      const value = text(raw[field], max);
      if (value !== undefined) out[field] = value;
    }
    for (const field of LINKS[raw.type] ?? []) {
      const value = link(raw[field]);
      if (value !== undefined) out[field] = value;
    }
    if (raw.type === 'row') out.pick = raw.pick === 'deals' ? 'deals' : 'best';
    if (raw.type === 'tiles' && Array.isArray(raw.tiles)) {
      if (raw.tiles.length > MAX_TILES)
        throw new BadRequestException(`Pick up to ${MAX_TILES} categories.`);
      out.tiles = raw.tiles.filter(isRecord).flatMap((t) => {
        const category = text(t.category, 40);
        const label = text(t.label, 40);
        const image = link(t.image);
        return category ? [{ category, label, image }] : [];
      });
    }
    if (raw.type === 'videos') {
      const items = Array.isArray(raw.items) ? raw.items : [];
      if (items.length > MAX_VIDEOS)
        throw new BadRequestException(`Add up to ${MAX_VIDEOS} videos.`);
      out.items = items.filter(isRecord).flatMap((v): StoreVideo[] => {
        const title = text(v.title, 80);
        const url = link(v.url);
        const poster = link(v.poster);
        return title ? [{ title, url, poster }] : [];
      });
    }
    return out;
  });
  return { sections };
}
