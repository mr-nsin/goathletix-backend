---
type: task
status: in-progress
tags: [delivery, organiser]
---

# GA-072 Organiser dashboard: pending work

Owner decision (2026-12-23): finish all organiser work first, then the seller dashboard (GA-075).

## Done 2026-12-23 (committed)

Settings brand/contact/website, names in the audit log, single-row edits, sample data for Results/Waitlist/Rosters,
wallet print layout, CORS and organiser brand on custom domains, sitemap, website builder (custom sections, extra pages,
menu labels, hero image link), DNS re-check on open, A/B results restart, full confirmation previews, Overview counts.

Apply `supabase/pending/20261228000001_landing_content_size.sql` (content-heavy landing pages are refused until then).

## Still missing, no provider needed (next)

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
| Custom sections | yes | queued |
| Extra pages | paid plans | queued |
| Menu rename and hide | yes | queued |
| Custom domain | CNAME, subdomain only, certificate on request (3-5 business days) | DNS check built; certificate waits on hosting |

Dukaan connects domains with A records; its help pages do not describe certificates.
Sources: help.zoho.com/portal/en/kb/backstage (event-custom-domain-mapping, microsite-design), dukaan.help.center articles 1013 and 5164.
