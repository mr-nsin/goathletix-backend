/** Key names that must never appear in an audit row, even as a name. */
const SENSITIVE_KEY =
  /pan|bank|account|ifsc|token|secret|password|passwd|otp|aadhaar|aadhar|card|cvv|authorization|api_?key|upi|gst/i;

export const MAX_AUDIT_KEYS = 20;

/** Top-level body KEYS only, sorted, sanitised, sensitive names dropped. Values are never read. */
export function bodyKeys(body: unknown): { keys: string[]; redacted: number } {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { keys: [], redacted: 0 };
  }
  const keys: string[] = [];
  let redacted = 0;
  for (const raw of Object.keys(body)) {
    const key = raw.replace(/[^A-Za-z0-9_]/g, '').slice(0, 40);
    if (!key) continue;
    if (SENSITIVE_KEY.test(key)) {
      redacted += 1;
      continue;
    }
    keys.push(key);
  }
  return { keys: keys.sort().slice(0, MAX_AUDIT_KEYS), redacted };
}

const VERB: Record<string, string> = {
  POST: 'create',
  PUT: 'update',
  PATCH: 'update',
  DELETE: 'delete',
};

/**
 * `entity.verb` in the shape the audit table accepts (^[a-z_]+\.[a-z_]+$) from the route template:
 * POST organiser/:organizerId/events -> events.create, POST .../events/:eventId/publish -> events.publish,
 * PATCH .../events/:eventId -> events.update, PUT .../events/:eventId/settings -> events.update_settings.
 */
export function actionFor(method: string, template: string): string | null {
  const segments = template.split('/').filter(Boolean);
  const prefix = segments[0];
  if (prefix !== 'organiser' && prefix !== 'staff') return null;
  const names = segments
    .slice(1)
    .filter((s) => !s.startsWith(':'))
    .map((s) =>
      s
        .toLowerCase()
        .replace(/[^a-z]+/g, '_')
        .replace(/^_|_$/g, ''),
    )
    .filter(Boolean);
  if (names.length === 0) return null;
  const entity = (prefix === 'staff' ? 'staff_' : '') + names[0];
  const rest = names.slice(1).join('_');
  const base = VERB[method.toUpperCase()];
  if (!base) return null;
  const verb = !rest ? base : method === 'POST' ? rest : `${base}_${rest}`;
  return `${entity}.${verb}`;
}
