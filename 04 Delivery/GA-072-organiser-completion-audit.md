---
type: task
status: implemented-pending-review
owner: discovery-ui
tags: [ga-072, organiser, audit, completion]
created: 2026-12-22
---

# GA-072 — Organiser dashboard completion audit

The owner wants the organiser dashboard finished before seller, coach and academy dashboards. This note audits every organiser page
(`src/components/portal/nav.ts`, `src/lib/organiser/pageStatus.ts`) for what is missing, weak or inconsistent **without needing a provider**,
and records what was fixed in the same pass. Provider-dependent work (payments, email or WhatsApp sending, file storage, add-ons) is out.
Locked screens (OverviewDashboard, OrganiserCertificates, OrganiserDesigns incl. Ticket/Numbers, `KEEP_ORIGINAL` in LiveSwitch) were not touched.

Method: each screen component and its data source was read against ten checks: (1) loading, empty, error, permission states; (2) demo and live parity;
(3) labels; (4) mobile 375; (5) dead controls; (6) stale "not set up yet"; (7) event workspace tabs; (8) search, filter, pagination, export;
(9) role permissions; (10) keyboard focus and a11y. Signed-in live rendering is **not checkable here**; live screens were read from code and type-checked,
and the demo workspace was rendered.

Severity: **H** blocks or misleads a first-hour task; **M** weak or inconsistent; **L** polish.

## Audit table

| # | Page | Problem | Sev | Fix | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Any page, direct URL | A role without access (viewer, finance, check-in) was hidden from the sidebar only; typing the URL still rendered the page and its buttons | H | `PortalShell` now shows `NoAccess` ("Your role cannot open this page" + link home) for a live organiser whose role fails `canSee` for the matched page | Fixed |
| 2 | Results, Waitlist, Team rosters | Not in `NAV_PERMISSION`, so hidden from every role except owner and admin, although the server allows `participants.read` | M | Added the three entries (`participants.read`); test added | Fixed |
| 3 | Event workspace | Tabs stopped at Communicate: no Reports, Waitlist, Results or Teams for the event you are in; organisers had to leave and pick the event again | H | Added Reports (`finance.read`), Waitlist, Results, Teams tabs. `LiveReports` takes `fixedEventId`; the per-event waitlist, results and roster components are exported | Fixed |
| 4 | Event workspace tabs | Tabs were buttons with no arrow-key movement and every tab in the tab order | M | `PageHeader` tab bar: roving tabindex, Left/Right/Home/End move and select | Fixed |
| 5 | Events list | No search, no status filter, no friendly date, empty state without a way forward | M | Search by name, city or sport; view filter with counts (shown above 4 events); `dmy` dates; empty state with "Create your first event"; "No event matches" with Clear filters. Pure logic in `lib/organiser/eventsList.ts` with tests | Fixed |
| 6 | Events list, Ticket types, Coupons, Waitlist, Results, Lucky draw, Tracking links, Communicate, Participants | Write actions (New event, Publish, Edit, Add ticket type, Pause coupon, Promote, Upload results, Draw, Create link, Queue message, Assign bibs, Export, bulk check-in) showed for every role and failed with a 403 toast | H | Each action now follows the same permission the server uses (`events.write`, `events.publish`, `coupons.write`, `participants.write`, `participants.export`, `checkin.mark`, `communications.send`). Communicate shows "Your role can read messages but not send them" | Fixed |
| 7 | Load errors on first-hour screens | Error line with no way to retry (events, event workspace, ticket types, waitlist, results, messages, notification log, check-in list) | M | `Status` takes `onRetry` and renders the loader-kit error panel; wired into those screens. Check-in list error has a 44px "Try again" | Fixed |
| 8 | `ForEvent` pages (Results, Waitlist, Teams, Participant tools) | "Create an event first." dead end | L | Links to "Create your first event" | Fixed |
| 9 | Modal dialogs (publish, waiver, ticket type and others using `Modal`) | Escape and focus start worked, but Tab could leave the dialog into the page behind | M | Focus trap: Tab and Shift+Tab wrap inside the dialog | Fixed |
| 10 | Waitlist, Results | Raw values shown: `waiting`, `dnf`, `dsq` | M | Plain labels (Waiting, Invited, Did not finish...). Results CSV help rewritten in words; file input given a label | Fixed |
| 11 | Waitlist | No export | L | "Download CSV" (name, email, phone, date, status) | Fixed |
| 12 | Audit log | Actions shown as machine names (`ticket_type.update`); filter placeholder `coupon or team.invite` | M | `actionLabel` / `entityLabel` ("Ticket type update"); placeholder reworded; tests | Fixed |
| 13 | Several screens | Developer text: "Ask the GoAthletix team to apply the pending database update", "... tables are not set up yet", "The database update for API keys has not been applied" | M | Reworded to "not switched on for your account yet. Check back later or contact support." They only appear when the server reports the table missing; all SQL through 20261222000004 is applied so they should not show | Fixed |
| 14 | Coupons | Warning "Checkout does not apply coupon codes yet" is false: the server applies `coupon_code` at checkout | H | Replaced with how codes work; retry on load error | Fixed |
| 15 | Check-in desk | "Event day sync is not set up yet" | L | Says what it means for the volunteer: this device works on its own, use one device at a time | Fixed |
| 16 | Results, Waitlist, Team rosters in the sample workspace | Blank "Sign in to ..." panel that also claimed "not shown for your live account" | M | `NotAvailableYet` takes `signIn`: explains the page needs real events and links to organiser sign-in. (Demo data for these three is in Remaining) | Fixed |
| 17 | `DataTable`, waiver coverage | Plain "Loading ..." text instead of the loader kit | L | `SkeletonBlock` | Fixed |
| 18 | Live screens using `Status` | Skeleton for loading, but many screens render their own error line without retry (audit log, settlements, redemptions already have "Try again") | L | Checked: those have a retry. No change | Checked |
| 19 | Participants (live and demo) | Search, view pills, pagination, CSV export and bulk select exist | - | None needed | Checked |
| 20 | Settings and KYC | "Coming soon" cards: brand name, contact and website editing; documents and staff review; bank verification; notifications; security | M | Brand name, contact email and phone, and website are editable (`GET`/`PATCH organiser/:organizerId/profile`, settings.read / settings.write, audited with old and new name). The other cards stay | Fixed (brand and contact); rest Remaining |
| 21 | Audit log | "Who" shows the first 8 characters of a user id and the filter wants a raw person id; names are not in the API | M | The audit endpoint adds `actor_name` (display name only, short id as fallback); `GET audit-log/people` feeds a named person picker | Fixed |
| 22 | Results, Waitlist, Teams (demo) | No sample data, only the sign-in explanation | L | Sample data behind `demoSource.api` (`lib/organiser/demoCompetitions.ts`); in memory, resets on reload like the other sample data; sidebar says Sample | Fixed |
| 23 | Add-ons | Sell extras to participants | - | Provider and payments dependent | Remaining |
| 24 | Payouts, Settlements | "Payout runs are not enabled yet" | - | Payments provider | Remaining |
| 25 | Communicate | Messages are queued, nothing is sent | - | Email, SMS, WhatsApp providers | Remaining |
| 26 | Certificates, Designs | Locked screens | - | Not touched by instruction | Locked |
| 27 | Overview | Locked screen; live organiser sees the original design | - | Not touched by instruction | Locked |
| 28 | Landing page, custom domains | Not an organiser page yet | - | GA-074, hosting decision open | Remaining |
| 29 | Check-in, bib kit, medals | Offline-first desk exists; no scanner hardware test possible here | - | Needs a device test | Remaining |
| 31 | Coupons (sample workspace) | At 1440 the Code column collapsed, so codes broke one letter per line | M | Code cell has a minimum width and does not wrap (`CouponPages.tsx`); re-rendered, fixed | Fixed |
| 30 | Team roster, Results | Read only; no edit of a single row or member | L | `PATCH .../results/:resultId` and `.../team-rosters/:memberId` (participants.write, audited) with edit dialogs | Fixed |

Counts (31 rows): High 4, all fixed. Medium 12: all fixed (row 20 for brand and contact only). Low 7: all fixed. 8 rows are provider-bound, locked or checked-only (18, 19, 23 to 29).

## Second pass (2026-12-23)

Rows 20, 21, 22 and 30 done, plus a print stylesheet for the Wallet confirmation's "Save ticket". No new SQL. A rename leaves the slug and verification status as they are; whether a verified organiser may rename freely is an owner decision (today: allowed, audited). Contact email and phone live on the publicly readable `organizers` row, and the form says they may be shown to the public.

## Not checked

- Signed-in live rendering of every screen above: no organiser session in this environment. Live screens were read from code and type-checked only.
- Event workspace tabs (Reports, Waitlist, Results, Teams) are live only; the sample workspace has its own `EventWorkspace` and does not show them.
- Role gating was verified by reading and unit tests on `canSee`; it was not exercised with a real viewer or finance account.
- Second pass, rendered: only `/organiser/results`, `/waitlist`, `/teams` in the sample workspace, light theme, 375 (read) and 768 (captured, not read). Not rendered: 1440, 1920, dark theme, the edit dialogs, the Settings brand card and the audit person picker (the dev server did not compile the temporary QA page in time).
- Second pass, print: checked with a static copy of the Wallet markup and the real stylesheet (Edge print-to-pdf, clean one-page ticket), not with the running app; the other confirmation looks were not print-checked.
