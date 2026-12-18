# GA-071 WP12 rendered QA, 2026-12-19

First rendered check of the combined frontend. Tool: `npm run audit:viewports` (headless Edge, demo account with all roles active, `--concurrency=1`), run once with `--theme=light` and once with `--theme=dark` (a `--theme` option was added to `scripts/viewport-audit.mjs`). Sizes 375x812, 768x1024, 1440x900, 1920x1080. 42 pages x 4 sizes x 2 themes = 336 checks. Screenshots: headless Edge at 375 and 1440, light and dark, for the 10 pages marked below (40 PNGs, read by eye) and again for the fixed pages.

**Environment.** The running frontend on :3001 returned 404 for every route (the known stale `.next` / Turbopack root state), so the audit ran against a second dev server on :3011 with its own build folder (`NEXT_DIST_DIR=.next-qa`, gitignored). Nothing was signed in; demo mode only. Live API data was not reachable from :3011, so data-driven sections show empty or error states.

**Result.** Overflow 0 in all 336 checks. Narrow content only on two deliberately small centred cards. Tiny controls at 375: inline text links and sr-only radios only. Defects found by eye were all fixed (below) and the affected pages re-audited: 4 pages x 4 sizes x 2 themes, 0 overflow, 0 narrow, 0 tiny.

## Fixed

| Defect | Where | Fix |
| --- | --- | --- |
| Fifth overview KPI card had navy text on a dark card (unreadable in dark) | `/organiser` at 375 and 1440, dark | `components/hub/hub.css`: `--tone` and theme text colours for the fifth card |
| Sample tags on sidebar sub-items clipped; rows 25px wider than the 224px sidebar | every organiser page with an expanded group (seen on `/organiser/race-day`) | `components/portal/hub-shell.css`: `minmax(0,1fr)` column and `min-width:0` on nested list items |
| Stat labels ("events listed", "still to come") collided with the sparkline bars | `/organisers` (partner landing stats) | `components/organiser-landing/backdrop.css`: label max-width clears the bars |
| "Make something happen" label unreadable over the bright swoosh in dark | `/organisers` dark | `components/organiser-landing/stage.css`: lighter colour and text shadow in dark |

## Open (not fixed)

- Hero search placeholder on `/` is clipped at its left edge in the screenshot ("demy"); it is rotating text, so confirm in a real browser.
- Hero lede on `/` in dark sits over the photo with modest contrast.
- Announcement bar is a light bar in dark theme and shows the dev annotation `NEEDS REGISTRATION_CLOSES_AT` (sample-content mode, intentional).
- `/events` (a list page) has no route, only `/events/[id]`; not testable.
- Event page content, `/staff/kyc`, `/become/*`, `/seller`, `/coach` and the live (signed-in) organiser screens were not checked rendered.
- The :3001 dev server is serving 404 for all routes: needs `.next` cleared and a restart via `preview_start`.

## Page matrix

Each cell is the audit result at that width, both themes (`L:`/`D:` shown only when light and dark differ). "pass" = no overflow, no narrow content, no tiny controls. Light and dark columns cover the audit and, where a screenshot is listed, the screenshot read at 375 and 1440.

| Page | 375 | 768 | 1440 | 1920 | Light | Dark | Notes and screenshots |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `/` | pass | pass | pass | pass | pass | pass | Dev annotations "NEEDS REGISTRATION_CLOSES_AT" are intentional sample-content tags. Hero search placeholder clips at its left edge (rotating text, animation not painted). API unreachable from the QA server so live rails show empty states.; screenshots `home-375-light/dark.png`, `home-1440-light/dark.png` |
| `/events/<id>` | tiny: a | pass | pass | pass | issue (data not reachable) | issue (data not reachable) | API not reachable from the QA server (port 3011 is not in the CORS allowlist and the frontend API URL points at 3000): error state "We could not find that event" rendered cleanly. Event content NOT checked rendered.; screenshots `event-375/1440-light/dark.png` |
| `/signin` | tiny: a | pass | pass | pass | pass | pass | Inline links (Terms, Privacy Policy, Organiser sign in) are under 24px: inline text links, left as is.; screenshots `signin-375-light/dark.png`, `signin-1440-light/dark.png` |
| `/signup` | tiny: a | pass | pass | pass | pass | pass | Same inline links as /signin. |
| `/organisers` | pass | pass | pass | pass | fixed (stat labels, hero label) | fixed (stat labels, hero label) | Fixed: stat labels ran under the sparkline bars; "Make something happen" label unreadable on the bright swoosh in dark.; screenshots `organisers-375-light/dark.png`, `organisers-1440-light/dark.png` |
| `/organisers/sign-in` | pass | pass | pass | pass | pass | pass | screenshots `orgsignin-375-light/dark.png`, `orgsignin-1440-light/dark.png` |
| `/organisers/accept-invite` | pass | pass | pass | pass | pass | pass |  |
| `/verify/certificate` | pass | pass | narrow (by design, centred card) | narrow (by design, centred card) | pass | pass | Narrow centred card by design. |
| `/unsubscribe/test` | pass | pass | narrow (by design, centred card) | narrow (by design, centred card) | pass | pass | Narrow centred card by design (UnsubscribeConfirm owned by another agent, not edited). |
| `/organiser` | pass | pass | pass | pass | fixed (dark KPI text) | fixed (dark KPI text) | Fixed: fifth KPI card (Check-in readiness) navy text on dark card, unreadable in dark theme.; screenshots `dash-375-light/dark.png`, `dash-1440-light/dark.png` |
| `/organiser/events` | pass | pass | pass | pass | pass | pass | screenshots `events-375-light/dark.png`, `events-1440-light/dark.png` |
| `/organiser/events/new` | tiny: input.sr-only,input.sr-only | pass | pass | pass | pass | pass | Tiny items are visually hidden radio inputs (sr-only), not real targets. Sticky action bar covers content in full-page captures only.; screenshots `newevent-375-light/dark.png`, `newevent-1440-light/dark.png` |
| `/organiser/events/e1` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/events/e1/settings` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/race-day` | pass | pass | pass | pass | fixed (sidebar tags) | fixed (sidebar tags) | Fixed: Sample tags on sidebar sub-items were clipped by the 224px sidebar (rows 25px too wide).; screenshots `raceday-375-light/dark.png`, `raceday-1440-light/dark.png` |
| `/organiser/audit-log` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/settings` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/reports` | pass | pass | pass | pass | pass | pass | screenshots `reports-375-light/dark.png`, `reports-1440-light/dark.png` |
| `/organiser/settlements` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/payouts` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/coupons` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/coupons/new` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/registrations` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/waivers` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/certificates` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/communicate` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/forms` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/designs` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/add-ons` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/affiliates` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/api-keys` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/branding` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/campaigns` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/insights` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/integrations` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/lucky-draw` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/participant-hub` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/recycle-bin` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/referrals` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/social-kit` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/task-manager` | pass | pass | pass | pass | pass | pass |  |
| `/organiser/war-room` | pass | pass | pass | pass | pass | pass |  |

Screenshot folder (not committed): `C:\Users\nitinsin\AppData\Local\Temp\claude\s\165363749930\scratchpad\shots` (before fixes) and `...\shots2` (dark, after fixes).

## Not checked

- Real devices and real animation (headless Edge with reduced motion).
- Screenshots exist only for the 10 pages above at 375 and 1440; the other 32 pages and the 768 and 1920 widths were checked by the automated audit only.
- Pages behind sign-in with a live account.
