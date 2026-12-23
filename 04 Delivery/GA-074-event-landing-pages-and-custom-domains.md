---
type: task
status: phases-1-2-4-built
owner: organiser-growth
tags: [ga-074, landing-page, custom-domain, templates, branding]
created: 2026-12-22
---

# GA-074 — Event landing pages, templates and custom domains

Requested by the owner 2026-12-22, modelled on Dukaan (store templates, own domain) and Zoho Backstage
(branded event site on the organiser's domain). An organiser should be able to give an event, or all of their
events, a branded landing page, pick a starting template, customise it, and serve it from their own domain.

## Status (2026-12-23): website builder, custom-domain finishing (not committed)

The owner applied `20261224000003`, `20261226000001` and `20261226000002` on 2026-12-23 (see `supabase/pending/README.md`), so the
"NOT APPLIED" notes further down are historical. Nothing was exercised signed-in against the live database.

| Built | Where |
| --- | --- |
| Website builder: added sections (text, picture by https link, sponsors, people, questions, video), show/hide/reorder/remove; menu labels renamed or hidden; hero picture by https link; up to 3 extra pages (`/events/<id>/p/<page>`) | both `landing.ts` copies (keep in step), `LandingContentCards`, `LandingBlocks`, `app/events/[id]/p/[page]`. No organiser HTML is ever rendered; https only; 8 sections, 12 entries, 32 KB |
| CORS for verified custom domains: listed public routes only, no credentials, cached, fails closed | `organiser/domains/verified-origins.ts`, `common/security/cors.ts` |
| Organiser brand instead of the site header on a custom host; "Powered by GoAthletix" in the footer only | `OrganiserBar`, `SiteChrome`, `useCustomHost`, `useRoutePath`, `custom-host.css` |
| Sitemap (none existed): home, sports, each `/o/<slug>`; on a custom host only its root | `app/sitemap.ts`, `GET /domains/organisers` |
| Domains screen re-checks waiting domains when opened (at most 3, not within 30 s) | `DomainsScreen`, `lib/domains/recheck.ts` |
| A/B results count afresh when version B changes | `event-config.service.ts` (`experimentBase`) |

Needs applying: `supabase/pending/20261228000001_landing_content_size.sql` (raises the 8 KB check to 48 KB). Until then a page with
a lot of content is refused with a clear 400; smaller pages save.

Still open: certificate and edge attachment (hosting decision); no scheduled DNS re-check; the hero picture is a link, not an upload;
the sample account's saved config is not applied to `/preview/event/[id]`.

Checked (headless Edge, production build against a stub API, 375/768/1440/1920, light and dark where listed in the report): landing
editor with A/B card, version A/B preview and date strip; event page, extra page, `/o`, custom host root and event (no console
errors); seven confirmation looks and the picker. Not checked: a real custom domain, real DNS, a signed-in organiser, video playback.

## Status (2026-12-24): phase 1 built, not applied

Phase 1 is in the working tree (not committed). What exists:

| Piece | Where |
| --- | --- |
| Shared pure module (types, 6 presets, validate/normalise, contrast helpers, tests) | `goathletix-frontend/src/lib/landing/landing.ts` (+ `landing.test.ts`); duplicated on purpose in `goathletix-backend/src/organiser/event-config/landing.ts` (+ `landing.spec.ts`). Keep the two in step. |
| Storage | `event_settings.landing jsonb` (null = Classic, 8 KB cap) and `organizers.landing_defaults jsonb` (column only; phase 2 reads it). Pending SQL `supabase/pending/20261224000003_event_landing_config.sql`, NOT APPLIED. |
| API | `GET` and `PUT organiser/:organizerId/events/:eventId/landing` in the event-config module. Read needs `events.read`, write needs `events.write` (there is no `events.update` permission in this codebase). Server validates, rejects non-https links and unknown templates with 400, caps size, audits `landing.update`. A missing column answers `available:false` on read and 503 on write. Public `GET /events/:id/details` returns `landing` only when published (else null). |
| Editor | "Landing page" tab in the event workspace (live and sample) and the page `/organiser/events/[id]/landing`: template cards, theme with contrast warnings, hero, section show/hide/reorder (locked rows, keyboard), button text, footer links, phone and laptop live preview (real `EventPage` in an iframe on `/landing-preview`), Save draft, Publish, Reset to Classic. Sample account stores in localStorage (`ga.landing.v1`). |
| Public page | `EventPage` applies a published config through `data-template`, `--lp-*` variables, CSS order/hide rules (`components/event/landing-theme.css`), the nav follows the configured order, button text and footer links. No config or a draft renders exactly as before. |

Still open in phase 1: apply the SQL; live signed-in save and publish not exercised against a real database; the preview shows sample event content (a draft event is not served by the public API); the sample (demo) account's saved config is not applied to `/preview/event/[id]`; template looks are CSS-only (Bold has no title-over-image, Schedule has no date strip, Gallery has no extra photo grid beyond moving Photos first); the hero uses the event cover (no separate hero image upload); `organizers.landing_defaults` has no UI.
Phases 2 to 4 are untouched.

## Status (2026-12-22): phases 2 and 4 built, not applied, not committed

- Phase 2: `GET/PUT organiser/:organizerId/landing-defaults` (events.read / events.write, audit `landing.defaults`, no A/B in defaults). An event with no published page of its own shows the organiser's published default (event config wins; drafts ignored). Editor at `/organiser/landing-defaults` ("Default style", same `LandingEditor`). Microsite `/o/<slug>` now shows logo, bio, upcoming and past public published events, themed by the default (else brand colour), with title, description, canonical and Open Graph tags; 404 for unknown. `GET /domains/organisers/:slug` returns those fields and lists public events only (the phase 3 version also listed private published ones). `/o` draws no consumer header or footer.
- Phase 4: templates `poster` and `spotlight`; Bold puts the title over the picture; Schedule has a date strip. Optional `experiment` in the config (hero style and button text for version B): 50/50, sessionStorage only, Do Not Track or GPC always A and uncounted. `POST /analytics/experiments` (throttled, 204), `GET .../landing/results`; no comparison shown under 100 views per version. SQL `supabase/pending/20261226000002_landing_experiment_counts.sql`, NOT APPLIED.
- Needs applied to work live: `20261224000003` and `20261226000002`.
- Gaps: the landing SQL is not applied, so no live save, inheritance or counting has been exercised against the database; results are all-time and mix earlier version B setups; custom-domain browsers cannot post counts until CORS allows the domain (as for click counting); the microsite has no sitemap entry.

## Scope

| # | Feature | Summary |
| --- | --- | --- |
| 1 | Landing page templates | 6 ready-made templates the organiser picks as a starting point. One is the default (today's event page). |
| 2 | Customisation | Per-event (and per-organiser default): colours, font pair, hero style and image, section order and visibility, button text, logo, footer links. |
| 3 | Custom domain | Organiser connects `events.theirclub.com` (or an apex) to GoAthletix. HTTPS issued automatically. |
| 4 | Organiser microsite | One branded page listing all of an organiser's events (`/o/<slug>` and on the custom domain root). |
| 5 | Preview and publish | Live preview (phone and laptop frame), save as draft, publish; revert to the default template at any time. |

## Template set (sport-neutral)

| Template | Feel | Hero |
| --- | --- | --- |
| Classic (default) | Today's event page, unchanged | Cover image beside the title |
| Bold | Large type, strong colour block | Full-width hero, title over image |
| Minimal | Calm, text first, lots of space | No hero image, title and key facts only |
| Gallery | Photo led, for events with past editions | Image grid then details |
| Schedule | Programme first, for multi-day and multi-session events | Date strip and agenda up top |
| Community | Clubs and academies: roster, coach, join CTA | Round logo, short pitch |

Rules: every template renders the same data and the same register flow, so switching never loses content.
Required blocks (key facts, tickets, register button, lifecycle banner, organiser, legal links) cannot be hidden.
"Powered by GoAthletix" stays in the footer only (owner rule 2026-12-22).

## Customisation model

- Stored as one validated JSON document per event, plus an organiser-level default: `{ template, theme:{primary, accent, radius, fontPair}, hero:{style, imageUrl, overlay}, sections:[{id, visible, order}], cta:{label}, footer:{links[]} }`.
- A fixed token set drives the CSS (CSS variables); no free-form CSS or HTML from organisers (security and consistency).
- Fonts come from a short approved list (no external font URLs from users).
- Colour contrast is checked in the editor (warn below WCAG AA; auto-pick readable text colour).
- Images go through the existing upload path and are size-limited; heavy images are converted to WebP.

## Custom domain design

| Step | What happens |
| --- | --- |
| 1 | Organiser enters a hostname. We reject our own domains, IPs, `localhost` and anything already claimed. |
| 2 | We show the DNS records to add: a `CNAME` to the GoAthletix edge host (or `A` records for an apex) plus a `TXT` ownership token. |
| 3 | We poll DNS. Status moves `pending → verifying → active` or `failed` with a plain reason. |
| 4 | The hosting layer issues the TLS certificate automatically once DNS points at us. |
| 5 | Requests arriving on that host are mapped to the organiser (or a single event) and rendered with the chosen template. |

- Table `organiser_domains` (hostname unique, organiser_id, event_id nullable, verification_token, status, verified_at, created_at); RLS on, no public policies; hostnames stored lowercase.
- Host routing in the Next.js proxy/middleware: look up the host (cached, short TTL), rewrite to the internal route. Unknown hosts get the normal 404, never another tenant's data.
- Takeover protection: the TXT token must verify before activation; removing a domain releases it; a hostname cannot be claimed by two organisers.
- Provider choice is open: the frontend host's domains API (for example Vercel) versus a reverse proxy we run. Needs a decision (ADR) and the owner's hosting details before building. Until then: build templates, customisation and preview on the normal URL; the domain UI shows the DNS steps but stays "Not available yet".
- SEO: canonical URL points at the custom domain once active; `sitemap` and Open Graph tags use the organiser's logo and hero; the GoAthletix URL keeps working and canonicalises to the custom domain.
- Checkout and sign-in on a custom domain: payment and auth redirects must be allow-listed per verified domain (Supabase redirect URLs); cookies stay first-party. Treat as a phase 3 risk.

## Phases

| Phase | Deliverable | Depends on |
| --- | --- | --- |
| 1 | Template system and customisation editor with live preview; stored per event; public event page renders from it (Classic stays the default) | Event page redesign (done) |
| 2 | Organiser microsite page and organiser-level defaults | Phase 1 |
| 3 | Custom domains: table, DNS verification, host routing, TLS | Hosting decision, owner provides provider details |
| 4 | Template gallery growth (seasonal and sport-specific), A/B of hero and CTA | Phase 1 and click tracking (GA-072 Insights) |

## Where it lives in the UI

- Organiser dashboard: new "Landing page" item under Design (NOT inside the locked Designs screen: that screen stays untouched. Add it as a separate nav entry and page).
- Event workspace: "Landing page" tab with template picker, editor and preview.
- Settings: "Custom domain" section.

## Out of scope

- Free-form HTML or CSS, custom scripts and tracking pixels (consider later with a review step).
- Email sending domains (separate, with the email provider).
- Selling domains (the organiser brings their own).

## Open decisions

- Hosting provider for custom domains (domains API vs our own proxy) and who pays certificate and domain-routing costs.
- Whether custom domains are free or a paid plan feature.
- Whether the organiser microsite replaces the existing organiser card page or sits beside it.
- Template count for launch (6 proposed).

## Phase 3: built without a hosting provider (2026-12-22)

SQL `supabase/pending/20261226000001_organiser_domains.sql` (NOT APPLIED). Backend `src/organiser/domains/`; frontend
`src/proxy.ts`, `src/lib/domains/`, `/organiser/domains`, and a minimal `/o/<slug>` page (name, logo, published events; the
full microsite is still phase 2). Provider work sits behind `DomainHosting`, whose only implementation is `manual`.

Env vars (names only):

| Name | Where | Purpose |
| --- | --- | --- |
| `PLATFORM_HOSTS` | backend | Our own host names; they and their subdomains cannot be claimed |
| `CUSTOM_DOMAIN_TARGET` | backend | Host (or IP) organisers point CNAME/A at; unset means nothing can be verified |
| `NEXT_PUBLIC_PLATFORM_HOSTS` | frontend | Hosts served normally (`*.x` covers subdomains). First plain entry is where sign-in and checkout are sent. Unset in production turns custom-domain routing off |

The hosting decision still unblocks:

- Attaching a verified domain at the edge and issuing and renewing its certificate (a second `DomainHosting`; only then does status become `active`).
- The value of `CUSTOM_DOMAIN_TARGET` (and fixed A addresses for apex domains).
- Whether the host passes the original `Host` header to Next (the proxy reads `Host` only, never `X-Forwarded-Host`).
- Periodic re-checking of DNS (no scheduler exists; a domain is re-checked only when someone presses Check now).

Sign-in and payment: on a custom host, sign-in, account, dashboards and checkout redirect to the first platform host, so no
per-domain Supabase redirect URL is needed now. If they are ever served on the custom domain, each verified domain must be
added to Supabase Auth redirect URLs (and the payment provider's allow list), and to the API's `CORS_ORIGINS`.

Open: browser calls from a custom domain to the API (waitlist, click counting) are refused by CORS until `CORS_ORIGINS`
includes that origin or the API learns verified domains.

## Verification (to fill when built)

| Check | Result |
| --- | --- |
| Template switch keeps all data | Unit-tested (applyTemplate keeps button text, links, status; every preset keeps all 19 sections); rendered for 6 templates on the sample event |
| Contrast warning works | Unit-tested (WCAG ratios, readable text pick, warnings) and seen in the editor |
| Domain verification, takeover attempts rejected | not run |
| Unknown host returns 404 | not run |
| Widths 375/768/1440/1920, light and dark | See the handoff for what was looked at; live signed-in rendering not checked |
