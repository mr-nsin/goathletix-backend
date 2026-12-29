---
type: reference
status: active
tags: [product, features, gaps, roadmap]
updated: 2026-12-28
---

# All features list

Every GoAthletix feature by role, with what is left to build. Read from the code on 28 December 2026 (both repos).
Organiser rows summarise `goathletix-frontend/docs/22-organiser-status.md` and `23-organiser-dashboard-plan.md`.

> **Partly out of date (2026-12-29):** written before the payments, email, uploads and seller launch work (`c1315d9`, `2bd5d8a`). For sellers, use GA-078.

## How to read it

- **Built**: the screen and, where needed, the server side exist in code. It does **not** mean anyone has tried it signed in.
- **Partly**: something exists, but a part is missing, it is demo or sample only, or the other half is not connected.
- **Not built**: no working feature. A dead link or a "Coming soon" label counts as not built.
- **Not checked**: could not be verified.
- **Needs**: Payment, Email, SMS/WA (SMS or WhatsApp), Storage (file storage), Hosting, Owner (decision), or a dash for nothing outside.

## Summary

| Role | Built | Partly | Not built | Total |
| --- | --- | --- | --- | --- |
| Visitor (discovery) | 9 | 4 | 8 | 22 |
| Participant | 9 | 6 | 11 | 26 |
| Organiser | 17 | 13 | 7 | 37 |
| Seller | 4 | 6 | 5 | 15 |
| Coach | 0 | 7 | 1 | 8 |
| Academy and club | 1 | 3 | 2 | 6 |
| Platform admin | 1 | 0 | 11 | 12 |
| Cross-cutting | 3 | 4 | 9 | 18 |
| **All** | 44 | 43 | 54 | 144 |

Totals include rows marked Not checked. Rows differ in size, so the counts show spread, not effort.

- The organiser side is the most complete. Its gaps are half-built items and provider work.
- Participants can book free entries and manage them. Paid booking needs a payment provider.
- Seller has a real first phase but no shop for buyers.
- Coach and academy dashboards are demo only. There is no server code for them.
- Platform admin has one screen: organiser KYC review.

## Visitor (discovery)

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Home page feed | Partly | Several rails (closing, popular, results, clubs, gear, guides) are sample content | Real data |
| Event listing by sport and city | Partly | If the API fails it silently shows built-in sample events | - |
| Search and filters | Built | No distance filter | - |
| Event page | Built | - | - |
| Organiser public page, website and custom tabs | Built | - | - |
| Course maps, add to calendar, share | Built | - | - |
| Event results page (one event) | Built | - | - |
| Certificate check | Built | - | - |
| Public forms and surveys by link | Built | Sending the links needs a provider | Email |
| Ask the organiser | Built | Answers are not sent from the platform | Email |
| Read event reviews | Built | Nobody can post one (see Participant) | - |
| Calendar page | Not built | Header "Calendar" and footer "Full calendar" are dead | - |
| Results search across events (name or bib) | Not built | Header and footer "Results" links are dead | - |
| Clubs listing and club page | Not built | Home cards are sample | Owner |
| Training and academy listing | Not built | Header "Training" is dead | Owner |
| Shop, product page, cart | Not built | Menu items are dead; gear cards are sample | Payment |
| Blog and guides | Not built | Dead link; guide cards are sample | Owner |
| Explore tab, partner athletes, public posts | Not built | Only a requirements note | Owner |
| Quick filters (this weekend, closing soon, free, kids, masters, certified) | Not built | Labels in menu and footer go nowhere | - |
| Info and legal pages | Partly | Policy pages are marked Draft | Owner |
| Sitemap and search engine basics | Partly | Per-event SEO fields are ignored | - |
| Athletics events in the catalogue | Not checked | Was zero on 19 October; not rechecked | Data |

## Participant

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Sign in and sign up (mobile code, email, Google) | Partly | Code exists; a real sign-in was not tried. Demo account button remains | SMS/WA, Owner |
| Free entry booking | Built | Real booking not tested | - |
| Paid entry booking | Partly | Seats are held and priced; no money is taken | Payment |
| Registration questions, waivers, age and ticket rules | Built | - | - |
| Coupons, group and member discounts | Built | Member emails are not verified | Email |
| Apply for approval-based events | Built | No email with the decision | Email |
| Join a waitlist | Partly | Server accepts joins when the waitlist is switched off; no offer message | Email |
| Team entry and team members | Partly | Server routes for team members have no screen | - |
| My tickets, entry pass, certificate download | Built | - | - |
| Ask for cancellation, name or category change | Built | "Changes allowed until" is not enforced | - |
| See refund rules before asking | Not built | Saved rules are shown nowhere and not applied | - |
| Get a refund | Not built | - | Payment |
| Find my ticket without sign-in | Built | - | - |
| Virtual race activity submission | Built | No Strava or Garmin sync | Owner |
| Buy add-ons | Not built | Checkout never offers them | Payment for paid ones |
| Ticket and reminder messages | Not built | - | Email, SMS/WA |
| Save and Interested | Partly | Card buttons forget on reload; event page buttons do nothing | - |
| Follow an organiser or club | Not built | Toggle on sample cards only | - |
| Post a review | Not built | Form is disabled; no server route | - |
| Comments on events | Not built | "Coming soon" bubble | Owner |
| Event alerts signup | Not built | Form says nothing is saved | Email |
| Notification bell | Not built | Shows sample items, hidden outside development by default | - |
| Profile (date of birth, gender, emergency contact, saved details) | Not built | Account page shows name and email only | - |
| Download my data | Built | - | - |
| Delete my account | Partly | Request is saved; no staff screen acts on it | - |
| Personal results and bests | Not built | - | - |

## Organiser

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Sign-up, sign-in, onboarding, KYC details | Built | Document upload and bank verification show "Coming soon" | Storage |
| Overview, sidebar, command search, header bell | Built | - | - |
| Events: create, edit, duplicate, publish, pause, cancel, postpone, delete | Built | - | - |
| Ticket types, form builder, page tabs, waivers, fees | Built | - | - |
| Images and media | Partly | Image links only | Storage |
| SEO fields, hide from Google, Meta pixel, news link | Partly | Saved; public page ignores them. Pixel needs cookie consent | - |
| Cancellation refund rules | Partly | Saved; nothing reads them; refund typed by hand | - |
| Add-ons | Partly | Can be set up, not sold or reported; bundles missing | Payment for paid ones |
| "Changes allowed until" date | Partly | No form field and not enforced | - |
| Approval-based entry and applications | Built | Link is copied or emailed by hand | Email |
| On-spot registration and mark as paid | Partly | Server route exists; no mark-paid button | Owner to confirm |
| Participants: list, add, import, export, cancel, move, transfer, bibs | Built | - | - |
| Master import from other platforms | Partly | CSV into one event only | - |
| Check-in desk, scanner, offline queue, war room, tasks | Built | Camera and two devices not tested; no live map tools | - |
| Results, CSV import, public results | Built | - | - |
| Waitlist and team rosters | Built | Server-side waitlist switch check missing | - |
| Certificates and ticket or bib design | Partly | Signed-in pages show sample data (locked, needs owner approval). Event workspace versions are live | Owner |
| Coupons and discounts | Built | - | - |
| Broadcasts and WhatsApp templates | Partly | Drafts and log only; nothing is sent | Email, SMS/WA |
| Surveys, public forms, questions inbox | Built | Automatic sending | Email |
| Referrals and affiliates | Partly | Credit and commission payout | Payment |
| Campaign links, click counts, insights, social kit, lucky draw | Built | No unique visitors; no selfie poster | - |
| Organiser page, landing templates, website builder | Built | - | - |
| Custom domains | Partly | No certificate for the domain; slug URLs not taken | Hosting |
| Website embed, webhooks, event series, race photo links, virtual runs | Built | Webhooks need `WEBHOOK_SECRET_KEY`; no embed domain list | Owner |
| Reports with CSV | Built | Funnel and offline reconciliation not confirmed | - |
| Settlements, payouts, invoices, tax statements | Partly | View only | Payment |
| Team roles and invitations | Built | Invite is a link | Email |
| Audit log, recycle bin, branding, API keys, integrations | Built | Logo and favicon upload; API documentation not found | Storage |
| Help requests | Partly | No staff screen to read or answer them | - |
| Winner verification | Not built | - | Storage |
| Category upgrade paid by participant, split payments | Not built | - | Payment |
| Playbook (step guides) | Not built | - | - |
| Google Search report | Not built | - | Owner (Google account) |
| AI tools (draft event, chatbot, feedback summary) | Not built | - | Owner |
| Timing, BIB expo app, GPS tracking | Not built | - | Owner (vendors) |
| Race services ordering (T-shirts, medals, timing) | Not built | - | Owner (vendors) |

## Seller

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Landing page | Built | - | - |
| Sign-up and open a store | Partly | `/become/seller` wizard is demo only; a signed-in card does create a store | - |
| Store profile, policies, storefront preview | Built | Logo and banner are links only | Storage |
| Overview | Built | Zero until there are orders | - |
| Products, variants, stock, CSV, history | Built | Photos are links only | Storage |
| Submit a product for approval | Partly | Nobody can approve it in the app | - |
| GSTIN, PAN, bank, agreement | Not built | Only the status is shown | Storage |
| Orders | Partly | Read-only list; no accept, pack or ship | Payment |
| Shipping labels and tracking | Not built | - | Owner (courier) |
| Returns and reviews | Partly | Read-only; cannot respond or reply | Payment |
| Payouts and invoices | Partly | Read-only list | Payment |
| Team | Partly | List only; no invite or role change | Email |
| Seller coupons and merchandising | Not built | - | - |
| Sport and age tags on products | Not built | - | - |
| Public shop, product page, cart, checkout | Not built | Buyers cannot see or buy anything | Payment |

## Coach

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Sign-up and verification | Partly | Demo wizard, saved in the browser. Owner rated the wizards "not good" | Owner, Storage |
| Overview | Partly | Sample numbers | - |
| Trainings and batches | Partly | Demo store; no server, no publish | Owner (ADR-008) |
| Students, attendance, enquiries | Partly | Sample list only; no attendance or reply | - |
| Public profile | Partly | Preview only; no public page | Storage |
| Fees and payouts | Partly | Sample data | Payment |
| Settings and KYC | Partly | Demo only | Storage |
| Athletes finding and booking a coach | Not built | - | Payment for fees |

## Academy and club

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Academy and club landing page | Built | - | - |
| Academy sign-up (inside the coach flow) | Partly | Demo only | Owner |
| Staff management | Partly | Demo list; no invite or roles | Email |
| Batches, students, fees | Partly | Same demo screens as Coach | Payment |
| Public academy page, reviews, enquiry | Not built | Database tables exist; no screen | - |
| Club role: members, fixtures, hosted events | Not built | Decide if a club is separate from an academy | Owner |

## Platform admin

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Organiser KYC review and two-person PAN reveal (`/staff/kyc`) | Built | Needs two staff ids in `STAFF_USER_IDS` | Owner |
| One admin console at `/admin` | Not built | Planned in GA-073 | - |
| Overview counts | Not built | - | - |
| Organiser list, suspend, notes | Not built | - | - |
| Event search, unpublish or flag with reason | Not built | - | - |
| Seller and product approval | Not built | Stores and products stay pending | - |
| Coach and academy approval | Not built | No server side for these roles | - |
| Review and report moderation | Not built | - | - |
| Help and account deletion queues | Not built | Requests are saved and nobody sees them | - |
| Cross-organiser audit view | Not built | - | - |
| Support tools, refunds, disputes | Not built | - | Payment |
| Platform analytics | Not built | - | Owner (privacy) |

## Cross-cutting

| Feature | Status | What is missing | Needs |
| --- | --- | --- | --- |
| Accounts and server-side auth checks | Partly | Not tried end to end with a real account | Owner |
| Separate roles | Partly | Coach role exists only in the browser; demo layer still ships | - |
| Two-step verification | Not built | "Coming soon" | - |
| In-app notifications | Partly | Organiser bell only | - |
| Email sending | Not built | No provider in the code | Email |
| SMS and WhatsApp sending | Not built | No provider in the code | SMS/WA |
| Payments, webhooks, refunds, fee ledger | Not built | No provider in the code; no fee rate set | Payment, Owner |
| File uploads | Not built | No upload code | Storage |
| Rate limits, security headers, CORS list, audit | Built | Set `CORS_ORIGINS` and `TRUST_PROXY` at deploy | Hosting |
| Plaintext PAN cleanup | Partly | Manual SQL not recorded as run; irreversible, needs backup | Owner |
| Service key rotation | Not checked | - | Owner |
| Privacy: cookie choice, unsubscribe, data export | Built | - | - |
| Health checks | Built | - | - |
| Deployment (hosting, pipeline, environments) | Not built | No Dockerfile, CI or host config in either repo | Hosting |
| Monitoring and backups | Not checked | - | Hosting |
| Live activity ticker | Not built | Component is unused; no server gateway | - |
| Real event data collection | Not built | Events are test or seeded data; crawler does not crawl | Owner |
| Signed-in, device and two-device testing | Not built | Organiser and seller screens never tried signed in | Owner (test account) |

## Server routes and settings nothing uses

| Item | Note |
| --- | --- |
| `.../registrations/:ticketId/mark-paid` | No screen calls it |
| `me/tickets/:ticketId/team-members` (list, add, delete) | No screen calls them |
| `internal/registrations/release-expired` | No scheduler in the code calls it |
| Refund rules, SEO fields, Meta pixel, news link | Saved, never read |
| Help requests, account deletion requests | Saved, no staff screen reads them |

## Build order without outside providers

1. **Test signed in** what is already built (organiser, then participant, then seller). Needs only a test account.
2. **Finish organiser half-built items:** mark-paid button, waitlist check on the server, refund rules, SEO fields, team members screen, "changes allowed until".
3. **Make the public site honest:** remove the silent sample fallback, hide sample rails and dead links, wire quick filters.
4. **Participant basics:** saved and interested events, post a review, profile details.
5. **Small admin console:** seller and product approval, help and deletion queues, event unpublish, organiser list.
6. **Discovery pages:** calendar, results search, club and academy pages from real tables.
7. **Seller phase 2 (non-money):** team invites by link, review replies, sport tags.
8. **Coach and academy backend:** after the owner settles the training model and the wizard feedback.
9. **Prepare deployment:** hosting config, pipeline, scheduler, monitoring.

Then providers: file storage, email, payments, SMS and WhatsApp.

## Not checked

- No screen was run or signed in to; this is a reading of code and documents.
- The live database was not queried, so whether each SQL file is applied rests on the project notes.
- Organiser features were not audited again.
- Screen widths, light and dark, and camera scanning.
