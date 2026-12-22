---
type: task
status: planned
owner: organiser-growth
tags: [ga-074, landing-page, custom-domain, templates, branding]
created: 2026-12-22
---

# GA-074 — Event landing pages, templates and custom domains

Requested by the owner 2026-12-22, modelled on Dukaan (store templates, own domain) and Zoho Backstage
(branded event site on the organiser's domain). An organiser should be able to give an event, or all of their
events, a branded landing page, pick a starting template, customise it, and serve it from their own domain.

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

## Verification (to fill when built)

| Check | Result |
| --- | --- |
| Template switch keeps all data | not run |
| Contrast warning works | not run |
| Domain verification, takeover attempts rejected | not run |
| Unknown host returns 404 | not run |
| Widths 375/768/1440/1920, light and dark | not checked |
