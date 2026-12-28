/**
 * The custom link of an event: /events/<slug> (GA-077). events.slug is unique in the database
 * (idx_events_slug). These rules apply to a link an organiser chooses; lookups stay lenient so links
 * made by older imports keep opening.
 */
export const SLUG_MIN = 3;
export const SLUG_MAX = 60;
const SLUG_FORMAT = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LOOKUP_FORMAT = /^[a-z0-9][a-z0-9-]{0,199}$/i;
const UUID_SHAPE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const RESERVED_SLUGS: readonly string[] = [
  'admin',
  'api',
  'calendar',
  'checkout',
  'create',
  'edit',
  'event',
  'events',
  'goathletix',
  'help',
  'login',
  'new',
  'organiser',
  'organizer',
  'results',
  'search',
  'sample',
  'settings',
  'signup',
  'support',
  'undefined',
  'null',
];

/** Why a chosen link cannot be used, in plain words; null when it is fine. */
export function slugProblem(value: unknown): string | null {
  if (typeof value !== 'string') return 'The event link must be text';
  if (value.length < SLUG_MIN || value.length > SLUG_MAX) {
    return `The event link must be ${SLUG_MIN} to ${SLUG_MAX} characters`;
  }
  if (!SLUG_FORMAT.test(value)) {
    return 'The event link may use small letters, numbers and single hyphens between them';
  }
  if (
    RESERVED_SLUGS.includes(value) ||
    value.startsWith('sample-') ||
    UUID_SHAPE.test(value)
  ) {
    return 'That event link is reserved. Choose another one';
  }
  return null;
}

/** Whether a path segment can be looked up as a slug at all. */
export const isSlugShaped = (value: string): boolean =>
  LOOKUP_FORMAT.test(value) && !UUID_SHAPE.test(value);
