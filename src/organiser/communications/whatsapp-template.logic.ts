import { BadRequestException } from '@nestjs/common';

/** The only merge fields a WhatsApp template may use. Anything else is refused with a 400. */
export const WHATSAPP_PLACEHOLDERS = [
  'participant_name',
  'event_name',
  'event_date',
  'event_venue',
  'ticket_type',
  'bib',
  'order_id',
] as const;
export const WHATSAPP_CATEGORIES = [
  'confirmation',
  'reminder',
  'update',
  'custom',
] as const;
export const WHATSAPP_STATUSES = ['draft', 'ready'] as const;
export const WHATSAPP_LIMITS = {
  name: 80,
  header: 60,
  body: 1024,
  footer: 60,
  buttons: 2,
  buttonLabel: 20,
} as const;

const TOKEN = /\{\{\s*([^{}]*?)\s*\}\}/g;

/** Placeholder names in the text that are not on the allow-list (deduplicated, in order of appearance). */
export function unknownPlaceholders(text: string): string[] {
  const bad: string[] = [];
  for (const match of text.matchAll(TOKEN)) {
    const name = match[1];
    if (
      !(WHATSAPP_PLACEHOLDERS as readonly string[]).includes(name) &&
      !bad.includes(name)
    ) {
      bad.push(name);
    }
  }
  return bad;
}

/** Throws a 400 naming the first field that uses a placeholder outside the allow-list. */
export function assertPlaceholders(
  fields: Record<string, string | null | undefined>,
): void {
  for (const [field, text] of Object.entries(fields)) {
    if (!text) continue;
    const bad = unknownPlaceholders(text);
    if (bad.length > 0) {
      throw new BadRequestException(
        `${field} uses {{${bad[0]}}}, which is not allowed. Allowed: ${WHATSAPP_PLACEHOLDERS.map((p) => `{{${p}}}`).join(', ')}`,
      );
    }
  }
}
