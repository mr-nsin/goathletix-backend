---
type: task
status: phase-1-built-awaiting-testing
owner: seller-dashboard
tags: [ga-075, seller, marketplace, dashboard]
created: 2026-12-22
---

# GA-075 — Seller dashboard, phase 1

The owner wants sellers next after the organiser dashboard, then coaches and academies, then the admin
console (GA-073). Phase 1 builds the seller foundation: a guarded API, a live/demo data seam, and the core
screens. Sellers sell sports gear, nutrition, apparel and similar products. Wording is sport-neutral.

## What exists (verified 2026-12-22)

**Database, read-only check against the live project (PostgREST schema description, service role, no DDL).**
Every marketplace table exists with the columns the migrations declare, and every one is empty (0 rows in
`sellers`, `seller_members`, `products`, `product_variants`, `seller_orders`). `products` has more columns than
migration 0021 (`specs`, `size_chart`, `highlights`, `video_urls`, `gender`, `suited_*`, `delivery_info`,
`is_returnable`, `return_window_days`, `warranty_*`, `country_of_origin`, `manufacturer_info`), added by later migrations.

| Table | Present | Notes |
| --- | --- | --- |
| sellers | yes | status pending/active/suspended, `is_verified`, commission, policies, counters. **No `banner_url`.** |
| seller_members | yes | `club_role` owner/admin/member, `membership_status`. Names are not stored here. |
| seller_private | yes | KYC, GSTIN, PAN. **Never read by the dashboard API except `kyc_status`, `legal_name`, `business_type`.** |
| products, product_variants | yes | `review_status` draft / pending_review / approved / rejected / changes_requested; `is_active` is the archive switch. |
| product_moderation_log | yes | Written by a trigger (actor is null when the service key writes). |
| seller_orders, order_items, shipments, return_requests, seller_payouts, seller_payout_items, product_reviews, coupons, merchandising_rules, product_daily_stats, product_clicks | yes | Read by phase 1 where listed below. |
| seller_audit_log | **no** | Added by `supabase/pending/20261225000001_seller_dashboard.sql`. |

**Important fact for anyone touching this:** the Postgres guard triggers (`guard_product_review`, `guard_seller_status`)
treat the service role as staff (`is_staff_session()` is true for `service_role`), so they do **not** protect anything when
the NestJS API writes. The API enforces "a seller can never approve or activate anything" itself, in
`src/seller/seller.logic.ts` and the DTO whitelist. Tested.

**Code before this task:** `src/components/portal/SellerPages.tsx` and `src/app/seller/**` were a demo-only layer (sample data,
no API). No backend seller module existed. `/become/seller` is a demo wizard and does not create a store.

## Built in phase 1

Backend `src/seller/` (SellerModule, registered in `app.module.ts`): `SellerManagerGuard` (owner via `sellers.owner_id` or an
active `seller_members` row; roles owner / manager (club_role admin) / staff (member); unrelated users get 404), seller permission
map and `@RequireSellerPermission`, audit writer, DTOs, services, two controllers.

| Route | Permission | What |
| --- | --- | --- |
| GET seller/me, POST seller/applications | signed in | Own stores and KYC state (no PAN/GSTIN); apply (store starts pending) |
| GET/PATCH seller/:sellerId/profile | profile.read / write | Brand, about, contact, https logo and banner, policies. Banner tolerated when the column is missing |
| GET seller/:sellerId/overview | overview.read | Products by status, low stock, returns waiting, 30-day orders, revenue, daily series, reviews average. Zeros when empty |
| products CRUD, submit, archive | products.* | Draft on create; submit validates; edits to title, photos, description, price, link send an approved product back to review; archive withdraws an in-review one |
| variants create / update / delete, PATCH .../stock | products.write / inventory.write | SKU unique per seller; stock edits never re-enter review; staff can change stock only |
| GET orders, returns, reviews, payouts, team | per page | Paginated reads. Order list shows city and state only |

Frontend `src/lib/seller/*` (types, permissions, logic, demo source, live source) and `src/components/portal/seller/*`.
Pages: Overview, Products (list, filters with counts, search, CSV, create/edit form, variants and stock, submit, archive, history
from the moderation log), Orders, Returns, Reviews, Payouts, Team, Settings (profile edit, storefront preview, verification status).
`useRoleGuard` and `PortalShell` gained a small seller branch (a signed-in store replaces the demo role record).

## Out of scope (phase 1) and why

| Item | Why |
| --- | --- |
| Online payments, order status changes, payout runs, refunds | Payment provider not connected. Pages say so honestly |
| Shipping labels / courier aggregator, tracking | Provider-bound |
| Email or WhatsApp to buyers | Provider-bound |
| Uploading photos or logos | File storage not connected: image fields take https links |
| KYC submission (GSTIN, PAN, bank), agreement | Needs the same dual-control care as organiser KYC; phase 2 with the admin console |
| Team invitations and role changes | Phase 2 |
| Responding to returns, replying to reviews | Needs orders live |
| Seller-created coupons, merchandising rules, analytics beyond the overview | Phase 2 |
| Sport tags and age categories on products (`sport_types`, `discipline_slugs`) | Needs the taxonomy picker; phase 2 |
| `/become/seller` wizard creating a real store | The signed-in "Open your store" card calls `POST seller/applications`; the old wizard stays demo-only |

## Open decisions

1. Should a pending store be allowed to submit products for review (built: yes, nothing sells until the store is active), or only after approval?
2. Roles: the dashboard names owner / manager / staff and stores `club_role` owner / admin / member. Rename in the DB later, or keep the mapping?
3. Photo storage provider and size limits, before replacing the https link fields.
4. Where staff approve products and stores: the admin console (GA-073) is the natural home. Until it exists, approval is manual in the Supabase dashboard.

## Verification

| Check | Result |
| --- | --- |
| Live database tables and columns | Checked read-only 2026-12-22: all tables present and empty; `seller_audit_log` and `sellers.banner_url` absent |
| Backend `npx jest` | 69 suites, 1090 tests passed |
| Backend `npx tsc -p tsconfig.build.json --noEmit` | clean |
| Backend eslint on `src/seller`, `app.module.ts`, `route-matrix.spec.ts` | 0 errors |
| Tenant isolation (`seller-tenant.spec.ts`) and route registry (`seller-routes.spec.ts`) | pass; the organiser route matrix also classifies every seller route |
| Frontend `npx tsc --noEmit` | clean |
| Frontend `npx eslint src` | 0 errors (12 older warnings) |
| Frontend `npx vitest run` | 46 files, 424 tests passed |
| Viewport audit, demo session, light and dark, 375/768/1440/1920 | see the handoff of this task for the exact run |
| Signed-in live rendering against a real store | **not checked** (no store exists; the live routes are exercised through specs only) |
| `20261225000001_seller_dashboard.sql` | written, scanned, **NOT APPLIED** |
