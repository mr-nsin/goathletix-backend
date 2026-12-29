/**
 * Pure seller rules (GA-075): slugs, moderation, stock, the submit checklist and the sales series.
 * No Nest, no Supabase, so every rule here is covered by seller.logic.spec.ts.
 *
 * The product guard trigger in Postgres is bypassed by the service key (is_staff_session() is true for
 * service_role), so these rules are the only thing that stops a seller approving their own product.
 */

export const PRODUCT_CATEGORIES = [
  'shoes',
  'spikes',
  'apparel',
  'nutrition',
  'hydration',
  'recovery',
  'wearables',
  'protective',
  'equipment',
  'accessories',
  'other',
] as const;

export const REVIEW_STATUSES = [
  'draft',
  'pending_review',
  'approved',
  'rejected',
  'changes_requested',
] as const;
export type ReviewStatus = (typeof REVIEW_STATUSES)[number];

/** The statuses a seller may start from when submitting. Never approved, never already in review. */
export const SUBMITTABLE: readonly string[] = [
  'draft',
  'changes_requested',
  'rejected',
];

/**
 * What a shopper sees or pays. Changing any of these on an approved product sends it back to review.
 * Stock, SKU and low-stock limits are not here: inventory edits never re-enter review.
 */
export const REVIEW_FIELDS = [
  'title',
  'description',
  'brand',
  'category',
  'image_urls',
  'external_url',
  'purchase_mode',
  'price_inr',
  'mrp_inr',
  'weight_grams',
  'gst_rate',
  'sport_types',
  'discipline_slugs',
  'age_categories',
] as const;

/** The database enums sport_category and age_category. */
export const SPORT_TYPES = [
  'running',
  'cycling',
  'triathlon',
  'trekking',
  'fitness',
  'racquet',
  'water',
  'adventure',
  'athletics',
  'skating',
  'gymnastics',
  'martial_arts',
  'team_sports',
  'mind_sports',
] as const;
export const AGE_GROUPS = [
  'kids',
  'sub_junior',
  'junior',
  'youth',
  'open',
  'masters',
] as const;

export function slugify(text: string): string {
  const base = text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '');
  return base || 'product';
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? null) === JSON.stringify(b ?? null);

/** The review fields a patch really changes (equal values do not count). */
export function changedReviewFields(
  current: Record<string, unknown>,
  patch: Record<string, unknown>,
): string[] {
  return REVIEW_FIELDS.filter(
    (f) => f in patch && patch[f] !== undefined && !same(current[f], patch[f]),
  );
}

/**
 * The review status after an edit. Approved + a shopper-visible change = back to pending_review.
 * Everything else keeps its status: a seller edit can never move a product to approved.
 */
export function statusAfterEdit(
  current: string,
  changedFields: string[],
): ReviewStatus {
  if (current === 'approved' && changedFields.length > 0)
    return 'pending_review';
  return (REVIEW_STATUSES as readonly string[]).includes(current)
    ? (current as ReviewStatus)
    : 'draft';
}

export interface SubmitCandidate {
  title?: string | null;
  description?: string | null;
  category?: string | null;
  price_inr?: number | null;
  mrp_inr?: number | null;
  image_urls?: string[] | null;
  purchase_mode?: string | null;
  external_url?: string | null;
}

/** Plain-language list of what is still missing before a product can go to review. Empty means ready. */
export function missingForSubmit(
  p: SubmitCandidate,
  activeVariants: number,
): string[] {
  const out: string[] = [];
  if (!p.title || p.title.trim().length < 3) out.push('A product name');
  if (!p.description || p.description.trim().length < 20)
    out.push('A description of at least 20 characters');
  if (!p.category) out.push('A category');
  if (typeof p.price_inr !== 'number' || p.price_inr <= 0)
    out.push('A price above zero');
  if (!p.image_urls || p.image_urls.length < 1) out.push('At least one photo');
  if (p.purchase_mode === 'checkout') {
    if (activeVariants < 1) out.push('At least one size or colour with stock');
  } else if (!p.external_url) out.push('The link to your own product page');
  return out;
}

export interface VariantStock {
  stock_qty: number;
  reserved_qty: number;
  low_stock_threshold: number;
  is_active: boolean;
}

/** in_stock / low / out_of_stock from the active variants. No variants: null (keep what is stored). */
export function stockStatusFrom(
  variants: VariantStock[],
): 'in_stock' | 'low' | 'out_of_stock' | null {
  const active = variants.filter((v) => v.is_active);
  if (active.length === 0) return null;
  const available = active.map((v) => v.stock_qty - v.reserved_qty);
  if (available.every((a) => a <= 0)) return 'out_of_stock';
  if (active.some((v, i) => available[i] <= v.low_stock_threshold))
    return 'low';
  return 'in_stock';
}

export function isLowStock(v: VariantStock): boolean {
  return v.is_active && v.stock_qty - v.reserved_qty <= v.low_stock_threshold;
}

/** Whole days from `days-1` ago to today, oldest first, with zero-filled gaps. UTC calendar days. */
export function dailySeries(
  rows: { created_at: string; total_inr: number }[],
  days: number,
  now: Date,
): { day: string; orders: number; revenue_inr: number }[] {
  const out = new Map<
    string,
    { day: string; orders: number; revenue_inr: number }
  >();
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - i),
    );
    const key = d.toISOString().slice(0, 10);
    out.set(key, { day: key, orders: 0, revenue_inr: 0 });
  }
  for (const r of rows) {
    const slot = out.get(String(r.created_at).slice(0, 10));
    if (!slot) continue;
    slot.orders += 1;
    slot.revenue_inr += r.total_inr;
  }
  return [...out.values()];
}

/** Order statuses that count as sales. Cancelled and returned orders never add to revenue. */
export const REVENUE_STATUSES = [
  'pending',
  'accepted',
  'packed',
  'shipped',
  'delivered',
] as const;

export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  return (
    Math.round((values.reduce((s, v) => s + v, 0) / values.length) * 10) / 10
  );
}

/** City and state only: the full shipping address is not shown in the phase 1 order list. */
export function shipTo(address: unknown): {
  city: string | null;
  state: string | null;
} {
  const a = (address && typeof address === 'object' ? address : {}) as Record<
    string,
    unknown
  >;
  const s = (v: unknown) => (typeof v === 'string' && v ? v : null);
  return { city: s(a.city), state: s(a.state) };
}
