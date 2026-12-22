/** The booking-confirmation looks an organiser can choose between (event Settings > Booking confirmation). */
export const CONFIRMATION_TEMPLATES = [
  'classic',
  'pass',
  'compact',
  'celebration',
] as const;
export type ConfirmationTemplate = (typeof CONFIRMATION_TEMPLATES)[number];
export const DEFAULT_CONFIRMATION_TEMPLATE: ConfirmationTemplate = 'classic';

/** Anything that is not one of the known looks (a missing column, an old row) is the classic look. */
export function normaliseConfirmationTemplate(
  value: unknown,
): ConfirmationTemplate {
  return (CONFIRMATION_TEMPLATES as readonly string[]).includes(value as string)
    ? (value as ConfirmationTemplate)
    : DEFAULT_CONFIRMATION_TEMPLATE;
}
