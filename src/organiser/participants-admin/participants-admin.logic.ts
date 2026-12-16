/**
 * Pure rules for manual add, bulk import and export. No database or HTTP in here, so they are unit tested.
 */

export const PAYMENT_MODES = ['free', 'offline_paid', 'pending'] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];
export const GENDERS = [
  'female',
  'male',
  'non_binary',
  'prefer_not_to_say',
] as const;
export const MAX_IMPORT_ROWS = 500;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface RowError {
  row: number;
  field: string;
  message: string;
}

export interface ParsedEntry {
  fullName: string;
  email: string | null;
  phone: string | null;
  gender: string | null;
  birthDate: string | null;
  /** event_categories id, or a label to resolve. */
  ticketId: string | null;
  ticketLabel: string | null;
  divisionId: string | null;
  divisionName: string | null;
  team: string | null;
  paymentMode: PaymentMode;
  amountInr: number;
  hasNote: boolean;
}

/** A formula-injection safe CSV cell: a leading = + - @ tab or CR gets a single quote in front. */
export function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let s =
    typeof value === 'string' || typeof value === 'number'
      ? String(value)
      : JSON.stringify(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  return [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

export const phoneDigits = (v: string | null | undefined): string =>
  (v ?? '').replace(/\D/g, '').slice(-10);

const str = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  return t === '' ? null : t;
};

const isIsoDate = (v: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};

/** Validates one raw row (a manual add is a row too). Returns the entry or every problem found. */
export function parseEntry(
  raw: unknown,
  row: number,
): { entry?: ParsedEntry; errors: RowError[] } {
  const errors: RowError[] = [];
  const bad = (field: string, message: string) =>
    errors.push({ row, field, message });
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    bad('row', 'Row must be an object');
    return { errors };
  }
  const r = raw as Record<string, unknown>;

  const fullName = str(r.fullName);
  if (!fullName || fullName.length < 2 || fullName.length > 120)
    bad('fullName', 'Name must be 2 to 120 characters');

  const email = str(r.email)?.toLowerCase() ?? null;
  if (email && (email.length > 254 || !EMAIL.test(email)))
    bad('email', 'Not a valid email address');

  const phone = str(r.phone);
  if (phone && (phoneDigits(phone).length < 10 || phone.length > 20))
    bad('phone', 'Phone must have at least 10 digits');

  const gender = str(r.gender)?.toLowerCase() ?? null;
  if (gender && !(GENDERS as readonly string[]).includes(gender))
    bad('gender', `Gender must be one of ${GENDERS.join(', ')}`);

  const birthDate = str(r.birthDate);
  if (birthDate && !isIsoDate(birthDate))
    bad('birthDate', 'Birth date must be YYYY-MM-DD');
  else if (birthDate && birthDate < '1900-01-01')
    bad('birthDate', 'Birth date is too early');

  const ticketId = str(r.ticketId);
  const ticketLabel = str(r.ticketLabel);
  if (ticketId && !UUID.test(ticketId)) bad('ticketId', 'Not a valid id');
  if (!ticketId && !ticketLabel) bad('ticketId', 'A ticket type is required');

  const divisionId = str(r.divisionId);
  if (divisionId && !UUID.test(divisionId)) bad('divisionId', 'Not a valid id');
  const divisionName = str(r.divisionName);

  const team = str(r.team);
  if (team && team.length > 80)
    bad('team', 'Team name is at most 80 characters');

  const modeRaw = str(r.paymentMode) ?? 'pending';
  if (!(PAYMENT_MODES as readonly string[]).includes(modeRaw))
    bad(
      'paymentMode',
      `Payment mode must be one of ${PAYMENT_MODES.join(', ')}`,
    );
  const paymentMode = modeRaw as PaymentMode;

  let amountInr = 0;
  if (r.amountInr !== undefined && r.amountInr !== null && r.amountInr !== '') {
    const n =
      typeof r.amountInr === 'string' ? Number(r.amountInr) : r.amountInr;
    if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 10000000)
      bad('amountInr', 'Amount must be a whole number of rupees, 0 or more');
    else amountInr = n;
  }
  if (paymentMode === 'free' && amountInr !== 0)
    bad('amountInr', 'A free entry must have amount 0');

  const note = str(r.note);
  if (note && note.length > 500) bad('note', 'Note is at most 500 characters');

  if (errors.length) return { errors };
  return {
    errors,
    entry: {
      fullName: fullName as string,
      email,
      phone,
      gender,
      birthDate,
      ticketId,
      ticketLabel,
      divisionId,
      divisionName,
      team,
      paymentMode,
      amountInr,
      hasNote: !!note,
    },
  };
}
