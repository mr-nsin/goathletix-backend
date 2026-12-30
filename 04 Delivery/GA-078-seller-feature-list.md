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

Status checked against the code on 2026-12-29. **Built** = API and screen exist, covered by specs; nothing here has been run against the
real database or looked at in a browser. **Partly** and **Not built** say what is missing.

| # | Area | Function | Status | Notes |
| --- | --- | --- | --- | --- |
| 1 | Onboarding | Open a store (starts pending) | Built | `POST seller/applications` |
| 2 | Onboarding | Business details: legal name, type, GSTIN, address | Built | |
| 3 | Onboarding | PAN and bank account | Built, needs SQL 20270103000001 | PAN goes to Supabase Vault; only the last four of PAN and account are kept visible; the full account number is not stored |
| 3b | Onboarding | Payout account at a payment provider | Not built | needs a provider |
| 4 | Onboarding | Seller agreement acceptance | Partly: mechanism built, needs SQL 20270105000001 and the text | Version, who and when are recorded at KYC submission once `SELLER_AGREEMENT_VERSION` and `SELLER_AGREEMENT_URL` (https) are set. Until then the form says "Draft, to be supplied by the owner" and nothing is blocked |
| 5 | Onboarding | `/become/seller` creates a real store and sends KYC | Built | signed out keeps the sample wizard |
| 6 | Store | Profile, policies, logo and banner | Built | |
| 7 | Store | Photo, logo and banner upload | Built | `POST seller/:sellerId/uploads?kind=`; bucket `event-media`; pasting a link still works |
| 8 | Store | Public store page and product page | Built | approved stores and products only; shows ships-from, and published reviews with the store's reply |
| 9 | Store | Shop-wide catalogue with search and filters | Built | `/shop`, `GET shop/products`; linked from the header Shop menu, cart panel, phone menu, footer, home gear rail and sitemap |
| 10 | Catalogue | Create, edit, archive, filter, search, CSV | Built | an archived product can be restored as a draft; "running low" filter |
| 11 | Catalogue | Variants, SKU, stock, low-stock limit | Built | SKU, size, colour, own price and MRP editable after adding |
| 12 | Catalogue | Price, MRP, GST rate, HSN, weight | Built | |
| 13 | Catalogue | Sport tags and age groups | Built | discipline-level tags not built |
| 14 | Catalogue | Bulk import | Built | CSV on the Products page, up to 100 drafts; `sizes` and `colour` columns make the variants |
| 15 | Moderation | Submit for review and history | Built | |
| 16 | Moderation | Approve stores and products | Partly | staff API and `/staff/marketplace` exist; the owner wants this in the admin portal (see below) |
| 17 | Orders | Order list | Built, dormant | nothing creates orders |
| 18 | Orders | Checkout and payment | Not built | needs a provider and owner decisions |
| 18b | Orders | Stock reservation for checkout | Built, dormant, needs SQL 20270110000001 | place holds stock, shipping consumes it, cancel and expiry (15 min) release it, returns do not restock; safe to repeat. No route until checkout exists |
| 19 | Orders | Order detail, accept, pack, ship, deliver | Built, dormant | |
| 20 | Orders | Cancel an order | Built, dormant, needs SQL 20270109000001 | before shipping only; releases held stock; the refund is recorded as due and nothing sends it |
| 21 | Shipping | Manual courier and tracking number | Built, dormant | |
| 22 | Shipping | Courier aggregator, labels, live tracking | Not built | needs a provider |
| 23 | Returns | List | Built, dormant | |
| 24 | Returns | Approve, reject, mark received | Built, dormant | |
| 25 | Returns | Refund the shopper | Not built | needs a provider |
| 26 | Coupons | Create, edit, switch off | Built, dormant | limits and dates editable on screen (code and discount are fixed); applies only once checkout exists |
| 27 | Reviews | List | Built | |
| 28 | Reviews | Public reply | Built | |
| 29 | Questions | Shopper asks, store answers | Built | |
| 30 | Payouts | Statement list | Built, dormant | |
| 31 | Payouts | Payout runs, settlement, TCS/TDS | Not built | needs a provider and CA advice |
| 32 | Reports | Product views and clicks | Built | |
| 33 | Reports | CSV of products, orders, returns, payouts, views and clicks | Built | |
| 34 | Team | Roles and permission checks | Built | |
| 35 | Team | Invite, change role, remove | Built | invitation link is shown to copy, and emailed when mail is configured |
| 36 | Notifications | Header bell with real items | Built | |
| 37 | Notifications | Email or WhatsApp to the seller | Partly | email built for KYC result, store approved or suspended, product decision, new question and team invite; silent until SMTP is configured. No email for a new review (no server path creates one until checkout exists). Emails for staff decisions are sent only when the decision goes through `staff/marketplace`. WhatsApp not built |
| 38 | Help | Ask the GoAthletix team, see replies | Built | |
| 39 | Audit | Who changed what | Built | |
| 40 | Settings | Store settings | Built | |
| 42 | Store | Design the store page | Built | 6 themes, 8 colour sets or own colours, 4 font sets, header, corner, spacing, button, card, background and motion choices; 14 block types with layout, tint, alignment, hide, duplicate; undo/redo, draft and publish, laptop and phone preview in light and dark. Server keeps known choices, hex colours and https links only; the draft is never public |
| 43 | Onboarding | Going-live checklist | Built | on Overview and `/become/seller` while the store is not active |
| 44 | UI | Store page loading, error and not-found states | Built | |
| 41 | UI | Same shell and parts as the organiser dashboard | Built | on 2026-12-30 seller and store pages had no sideways scroll at 375, 768 and 1440 (sample data, headless Edge) |

## Owner rule: KYC first, approval from the admin portal

A seller is onboarded only after KYC is done, and is approved from the admin portal only.

- `/become/seller` collects business details, PAN and bank account. KYC counts as submitted only with all three.
- A store stays pending until approved. It can prepare and submit products; nothing is public or on sale. The public store, product, shop,
  tracking and question routes all require an active store.
- The API refuses to verify KYC or activate a store without legal name, PAN and bank account, and fails closed until the SQL is applied.
  Rejecting the KYC of a live store suspends it.
- The SQL adds a database trigger, so no writer (an admin portal included) can make a store active without complete, verified KYC.

### What the admin portal (GA-073) needs

1. List pending stores with `seller_private` (legal name, type, GSTIN, address, `pan_last4`) and `seller_bank_accounts`.
2. Read a full PAN only through `get_seller_pan(seller, actor, 'kyc_review')`, which is audited.
3. Verify or reject KYC with a note, then approve, suspend (set `sellers.status`, `is_verified`), writing `seller_audit_log`.
4. Set `seller_bank_accounts.verification_status` when the account is checked (needed before any payout).
5. Product review queue (approve, reject, ask for changes) and seller help requests.
6. Once the portal does this, remove `/staff/marketplace` and the `staff/marketplace` API, or point the portal at that API.

## To switch on

1. Apply `supabase/pending/20270103000001_seller_kyc.sql` (Supabase Vault must be enabled, as for the organiser PAN). A production boot stops at
   the schema check until it is applied (or `SCHEMA_CHECK=off`), and no store can be approved without it.
2. `STAFF_USER_IDS` for the people who approve, while `/staff/marketplace` is in use.
3. For seller email: `SMTP_HOST`, `MAIL_FROM` (and `SMTP_USER`, `SMTP_PASS`, `SMTP_PORT` as needed) and `SITE_URL` for the links.
4. When the agreement text is ready: apply `supabase/pending/20270105000001_seller_agreement.sql`, then set `SELLER_AGREEMENT_VERSION` and `SELLER_AGREEMENT_URL`.

## Added later on 2026-12-29: links, email, agreement

- The admin portal must make approval, suspension, KYC and product decisions through the backend API, or send the emails itself:
  a direct database write sends nothing.
- The agreement is enforced at KYC submission only. A store that sent KYC before the text was configured is not asked again unless it resubmits.
- `seller_agreement_acceptances` is not in the boot schema check, because it is needed only once the two settings are set.
- Specs: `seller-notify.spec.ts`. Not run against the real database or looked at in a browser.

## Open owner decisions

1. Checkout: who is merchant of record, commission per category, Razorpay Route or manual payouts.
2. GST: confirm TCS and s.194-O TDS rates with a CA before any payout.
3. Seller agreement and prohibited-items policy text.
4. Is GSTIN mandatory for every seller, or may small unregistered sellers list?

## 2026-12-30

- Needs SQL `supabase/pending/20270109000001_seller_order_cancel.sql` for order cancel. The store design needs no new SQL (it lives in `sellers.storefront`, SQL 20270105000002, applied).
- Stock reservation built (SQL `20270110000001`, run after `20270109000001`). Checkout calls `StockReservationService.place(userId, { key, items, address })`, then `confirm(orderId)` from the payment webhook; `cancelled` from confirm means refund the money. The database refuses to accept or ship an order that still awaits payment. Shipping charge, tax and coupons are 0 at placement. Before launch: hide unpaid holds from the seller's order list and sales totals (they show today), and add a route with rate limits.
- Low-stock email is not built: without checkout, stock changes only by the seller's own edit. The header bell shows low stock.
- Not tried: signed in against the real database, saving or publishing a design on a live store, uploads.
