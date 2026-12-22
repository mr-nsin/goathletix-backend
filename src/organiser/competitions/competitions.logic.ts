import { randomBytes } from 'crypto';

/** 64-char url-safe token for a waitlist invite. */
export function newInviteToken(): string {
  return randomBytes(32).toString('base64url');
}

/** Hours a waitlist invite stays valid. */
export const INVITE_HOURS = 48;

export function inviteExpiry(now: Date = new Date()): string {
  return new Date(now.getTime() + INVITE_HOURS * 3600 * 1000).toISOString();
}

export interface NormalisedResultRow {
  bib: string | null;
  attendeeName: string;
  category: string | null;
  divisionId: string | null;
  finishTimeMs: number | null;
  status: 'finished' | 'dnf' | 'dns' | 'dsq';
}

/** Trim a result row and drop empty names. One of bib or attendeeName must be there. */
export function normaliseResultRow(raw: {
  bib?: string;
  attendeeName?: string;
  category?: string;
  divisionId?: string;
  finishTimeMs?: number;
  status?: 'finished' | 'dnf' | 'dns' | 'dsq';
}): NormalisedResultRow | null {
  const bib = raw.bib?.trim() || null;
  const name = raw.attendeeName?.trim() || '';
  if (!bib && !name) return null;
  return {
    bib,
    attendeeName: name || (bib ? `BIB ${bib}` : ''),
    category: raw.category?.trim() || null,
    divisionId: raw.divisionId ?? null,
    finishTimeMs:
      typeof raw.finishTimeMs === 'number' ? raw.finishTimeMs : null,
    status: raw.status ?? 'finished',
  };
}

/** Group results by their category label. Null-category falls under an empty-string key. */
export function groupByCategory<T extends { category: string | null }>(
  rows: T[],
): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const r of rows) {
    const key = r.category ?? '';
    (out[key] ??= []).push(r);
  }
  return out;
}
