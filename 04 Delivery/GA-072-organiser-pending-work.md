---
type: task
status: in-progress
tags: [delivery, organiser]
---

# GA-072 Organiser dashboard: pending work

Owner decision (2026-12-23): finish all organiser work first, then the seller dashboard (GA-075).

## Current status (2026-12-28)

The full completed and pending list for the organiser dashboard is in `goathletix-frontend/docs/22-organiser-status.md`. A code audit that day found seven half-built items; they are listed there. The sections below are history.

## Done 2026-12-23 (committed)

Settings brand/contact/website, names in the audit log, single-row edits, sample data for Results/Waitlist/Rosters,
wallet print layout, CORS and organiser brand on custom domains, sitemap, website builder (custom sections, extra pages,
menu labels, hero image link), DNS re-check on open, A/B results restart, full confirmation previews, Overview counts.

Apply `supabase/pending/20261228000001_landing_content_size.sql` (content-heavy landing pages are refused until then).

## Provider-free items (built 2026-12-24 in GA-076)

| Item | What exists |
| --- | --- |
| Read pre-event survey answers | checkout stores them; no organiser view |
| Public post-event survey | questions can be written; no public form |
| Public volunteer, sponsor and feedback forms (`/f/<slug>`) | none |
| Organiser page: socials, website, contact, tagline, gallery | logo, name, bio, events |
| Find my ticket by registration ID | only the `/t/<token>` link |
| "Ask the organiser" on the event page | none |
| Cookie choices; data export and delete requests | privacy link only |
| Scheduled DNS re-check | on open or by button |
| Sample account: landing config on `/preview/event/[id]` | not applied there |

## Not checked

Signed-in screens against the live database, a real custom domain, Wallet print inside the app.

## Owner decisions

Contact email and phone are on the publicly readable `organizers` table. A verified organiser can rename and stay verified.

## Waiting on the owner

| Item | Needs |
| --- | --- |
| ~~Database changes~~ | done: applied and verified by API on 2026-12-23 |
| Payments, payouts, invoices, refunds, add-ons, paid tickets | payment provider |
| Broadcasts, confirmations, reminders, certificate emails | email provider |
| WhatsApp, SMS | provider and template approval |
| Logo and photo upload | file storage |
| Custom domains live (certificates) | hosting choice: Vercel or Cloudflare for SaaS |
| Signed-in testing of all organiser screens | an organiser account |
| PAN approval screens | admin console (GA-073), after seller, coach, academy |

## Website builder and domains compared with other products

| Capability | Zoho Backstage | GoAthletix |
| --- | --- | --- |
| Themes, colours, fonts | yes | yes |
| Reorder and hide sections | yes | yes |
| Custom sections | yes | built |
| Extra pages | paid plans | built |
| Menu rename and hide | yes | built |
| Custom domain | CNAME, subdomain only, certificate on request (3-5 business days) | DNS check built; certificate waits on hosting |

Dukaan connects domains with A records; its help pages do not describe certificates.
Sources: help.zoho.com/portal/en/kb/backstage (event-custom-domain-mapping, microsite-design), dukaan.help.center articles 1013 and 5164.

## Page design pass (2026-12-23)

Shared kit: `goathletix-frontend/src/components/portal/pagekit/` (stat tiles, charts, pills, search, table), taken from Participants. Committed 2026-12-23.

| Page | What changed | Checked |
| --- | --- | --- |
| Participants | now uses the shared kit, same look | sample: all four widths, light and dark |
| Results, Waitlist, Team rosters | tiles, charts or team cards, search and pills, event picker in header | sample: four widths, light and dark |
| API keys, Branding, Integrations, Lucky draw | tiles, two-column layouts, card grid | sample: four widths, light and dark; signed-in screens not rendered |
| Task manager, Social kit, Payouts, Settings profile | tiles, pills, cards; profile in two columns | same |
| Add-ons, Affiliates, Campaigns, Referrals, Coupons, Audit log, Participant hub, Recycle bin, Reports, War room, Settlements, Insights | stat tiles (truncating tiles replaced), charts where the data supports one | same |
| Tracking links (signed-in only) | tiles and ranked list | type check only |
| Race day, Waivers, Events, Forms, Communicate | not changed | not checked |

Checks: `tsc --noEmit` 0 errors; `eslint src/components src/lib` 0 errors (12 warnings); `npm test` 433 passed; viewport audit 0 overflow. Clicks and forms were not exercised by hand.

## Also 2026-12-23
Sidebar labels shown in full; event page side list without its own scrollbar (two columns); calendar menu (Google, Outlook,
.ics) beside save and share; shorter event cards; internal notes on homepage section titles replaced with "Sample".
Participants phone layout fixed. Not checked: dark theme for the event page, cards and calendar menu.
