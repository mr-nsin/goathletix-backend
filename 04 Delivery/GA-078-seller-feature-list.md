---
type: task
status: built-not-verified-live
owner: seller-dashboard
tags: [ga-078, seller, marketplace, dashboard, launch]
created: 2026-12-29
---

# GA-078 — Seller dashboard: everything needed to launch

Follows GA-075 (phase 1). Survey of the code and migrations on 2026-12-29, before building.

## What "launch" means here

No payment provider and no buyer checkout exist for gear. So the first launch is a **listing marketplace**:
a seller opens a store, gets approved, lists products, and shoppers find them on a public GoAthletix store
page and buy on the seller's own site. Selling **on** GoAthletix (checkout, orders, payouts) is a second
launch and needs a provider.

State before GA-078: **B** built and working (spec-tested; never run against a real store), **H** half-built,
**M** missing, **P** needs an outside provider. Priority: **Must** for the listing launch, or **Wait**.

| # | Area | Function | Before | Priority | GA-078 plan |
| --- | --- | --- | --- | --- | --- |
| 1 | Onboarding | Open a store (starts pending) | B | Must | keep |
| 2 | Onboarding | Business details for review: legal name, business type, GSTIN, address | M | Must | build (no PAN, no bank) |
| 3 | Onboarding | PAN, bank account, payout account | M, P | Wait | payments work; needs the PAN vault approach and a provider |
| 4 | Onboarding | Seller agreement acceptance | M | Wait | needs legal text from the owner |
| 5 | Onboarding | `/become/seller` wizard creates a real store | H (demo) | Wait | the signed-in "Open your store" card does the job |
| 6 | Store | Profile, policies, logo and banner by https link | B | Must | keep |
| 7 | Store | Photo and logo upload | M, P | Wait | seam: `image_urls`, `logo_url`, `banner_url` take any https URL; plug in the Storage upload the organiser work builds |
| 8 | Store | Public store page and product page | M | Must | build |
| 9 | Store | Shop-wide catalogue and search for shoppers | M (demo rail) | Wait | not built |
| 10 | Catalogue | Create, edit, archive, filter, search, CSV | B | Must | keep |
| 11 | Catalogue | Variants, SKU, stock, low-stock limit | B | Must | keep |
| 12 | Catalogue | Price, MRP, GST rate, HSN, weight | B | Must | keep |
| 13 | Catalogue | Sport tags and age groups | M | Wait | not built |
| 14 | Catalogue | Bulk import | M | Wait | not built |
| 15 | Moderation | Submit for review and history | B | Must | keep |
| 16 | Moderation | Staff approve stores and products | M | **Must (launch blocker)** | build staff API and `/staff/marketplace` |
| 17 | Orders | Order list | B (empty until checkout) | Wait | keep |
| 18 | Orders | Checkout and payment | M, P | Wait | Razorpay, after the organiser payments work |
| 19 | Orders | Order detail, accept, pack, ship, deliver | M | Wait | build; dormant until checkout |
| 20 | Orders | Cancel an order | M, P | Wait | needs refunds |
| 21 | Shipping | Manual courier name and tracking number | M | Wait | build with 19 |
| 22 | Shipping | Courier aggregator, labels, live tracking | M, P | Wait | not built |
| 23 | Returns | List | B | Wait | keep |
| 24 | Returns | Approve, reject, mark received | M | Wait | build |
| 25 | Returns | Refund the shopper | M, P | Wait | payments work |
| 26 | Coupons | Seller codes: create, edit, switch off | M | Wait | build; applies only once checkout exists |
| 27 | Reviews | List | B | Wait | keep |
| 28 | Reviews | Public reply | M | Wait | build (SQL) |
| 29 | Questions | Shopper asks on the product page, store answers | M | Wait | build (SQL) |
| 30 | Payouts | Statement list | B | Wait | keep |
| 31 | Payouts | Payout runs, settlement, TCS/TDS | M, P | Wait | payments work |
| 32 | Reports | Product views and clicks | M | Must (the value of a link-out listing) | build on `product_daily_stats` |
| 33 | Reports | CSV of products, orders, returns, views and clicks | H (products only) | Wait | build |
| 34 | Team | List with roles, permission checks | B | Must | keep |
| 35 | Team | Invite, change role, remove | M | Wait | build: copy-link invitations, no email (SQL) |
| 36 | Notifications | Header bell with real items | M (sample) | Wait | build from the store's own data |
| 37 | Notifications | Email or WhatsApp to the seller | M, P | Wait | SMTP from the organiser work; seam: the same feed |
| 38 | Help | Ask the GoAthletix team, see replies | M | Must | build (SQL) with staff reply |
| 39 | Audit | Who changed what | H (written, not shown) | Wait | build the page |
| 40 | Settings | Store settings | B | Must | keep |
| 41 | UI | Same shell, tiles, pills, search, tables, drawers and states as the organiser | H | Must | rebuild lists on the shared pagekit |

## State after GA-078 (2026-12-29)

Checked with jest, vitest, tsc and eslint only. Not run against the real database or in a browser.

- **Built:** rows 2, 8, 16, 19, 21, 24, 26, 27-29 (list and reply/answer), 32, 33, 35, 36, 38, 39, 41.
- **Built but dormant until checkout exists:** orders, shipping, coupons, payouts.
- **Needs the pending SQL** (`supabase/pending/20270101000001_seller_launch.sql`): review replies, questions, invitations, help requests.
- **Not built:** rows 3, 4, 5, 9, 13, 14 (waiting) and 7, 18, 20, 22, 25, 31, 37 (need a provider or the organiser team's integration).
- **Screens:** `/seller` plus products, coupons, orders, returns, reviews, questions, insights, reports, activity, payouts, team, settings, help;
  public `/store/[slug]` and `/store/[slug]/[product]`; `/store-invite`; `/staff/marketplace`.

### To switch on

1. Apply the pending SQL. A production boot stops at the schema check until it is applied (or `SCHEMA_CHECK=off`).
2. Set `STAFF_USER_IDS` so staff can approve stores and products. Nothing goes public without approval.

### Seams for other work

- Upload: `image_urls`, `logo_url`, `banner_url` accept any https link.
- Email: invitations return a copy link (`accept_path`); seller notifications are a feed with no sending.
- Payments: order, coupon and payout tables are read and managed; nothing creates orders or moves money.

## Open owner decisions

1. Checkout: who is merchant of record, commission per category, Razorpay Route or manual payouts.
2. GST: confirm TCS and s.194-O TDS rates with a CA before any payout.
3. Seller agreement and prohibited-items policy text.
4. Is GSTIN mandatory for every seller, or may small unregistered sellers list?
