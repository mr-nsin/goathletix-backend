---
type: delivery
status: implemented-pending-review
tags: [ga-072, organiser, overview, dashboard]
created: 2026-12-22
---

# GA-072: Organiser Overview redesign (live data)

Parent: [[GA-072-post-mvp-organiser-backlog]]. Target: [[GA-071-organiser-design-direction]] (Overview section). Findings used: F-45 and F-50 in [[GA-071-organiser-dashboard-critical-review]].

## What the owner's approval covers

On 2026-12-23 the owner wrote in chat, about the locked Overview: "yes go ahead and check". That is the approval for this note and nothing wider. It covers **only** `OverviewDashboard.tsx` / the Overview route, and wiring live data into it. Certificates and Designs (Ticket, Numbers) stay locked and untouched. No `KEEP_ORIGINAL` entry was removed or edited: the `overview` entry stays, and the live/sample choice is made inside `OverviewDashboard` itself.

## Findings (Step 1)

Rendered the sample Overview at 375, 768, 1440 and 1920 (light) and compared it with the design direction and the redesigned Participants screen.

| Area | Problem | Change |
| --- | --- | --- |
| Routing | `KEEP_ORIGINAL` held `overview`, so a signed-in organiser saw the **sample** screen with invented figures (1,712 registrations, 41L gross, "Sample data" tag), not their own events. The real-data `Dashboard` in `organiser/Overview.tsx` was reachable only through the unlocked path and is a different, older look | `OverviewDashboard` now switches on `source.live`: live gets `OverviewLive`, sample keeps the existing screen unchanged |
| Data | Nothing on the live path used the hub kit or loaders; the old live `Dashboard` showed a bare skeleton and bib-number advice for every account | `OverviewLive` uses `QueryBoundary`, `SkeletonCards`, `ChartSkeleton`, the ECharts hub charts and `StatCard` |
| Deltas | Sample deltas are constants (`+10.2%`). Old live `Delta` showed a percentage even when the previous period was tiny | `deltaPct` returns null when the previous period is 0; the chip is then hidden, never invented |
| Needs attention | Sample list is static; old live list had a hardcoded "Check bib numbers" row | `buildAttention` from real signals only: verification not done, cancellation and change requests, unpaid entries, waitlist, low fill close to the date, drafts. Each row links to the page that fixes it |
| New organiser | Zeros everywhere | One "Create your first event" panel when the organiser has no events |
| Money | Sample "Available", "Fees (4% sample)" and "Paid out" read like settlement claims | Live money card shows collected, unpaid entries (count and value), paid entries and average ticket only, with "Not a payout statement" |
| Performance (F-45) | `overview()` pages through every ticket and aggregates in Node on each load | 30 second in-memory cache per service instance, keyed organiser + event + days, failed loads not kept. No SQL RPC added: the aggregation window is still the same, so a true fix is still open (see gaps) |
| Analytics (F-50) | No unpaid value, so the money strip could not show pending money | `totals.pendingInr` added to the overview response (additive) |
| Mobile | Sample screen is 5 stacked tall cards before the first chart | Live screen: 4 stat cards in one column at 375, 2 at tablet, 4 at laptop; every control 44px |

## What changed

- Frontend: `src/components/portal/OverviewLive.tsx` and `.css` (new), `src/lib/organiser/overviewLogic.ts` and `.test.ts` (new), a 7-line switch in `OverviewDashboard.tsx` (the existing screen was renamed `SampleOverview`, otherwise untouched), `pendingInr?` in `lib/organiser/types.ts`.
- Backend: `organiser-participants.service.ts` (cache) and `.logic.ts` (`pendingInr`), specs in `organiser-ops.spec.ts`. No new route, so no ownership-registry, tenant-isolation or route-matrix entry changes (the existing `OrganiserOpsController.overview` entries still cover it).
- No SQL file.

## Open

- Live rendering with a real signed-in account was not checked here (no credentials); the live component was rendered against the sample data source instead.
- The cache can serve figures up to 30 seconds old and is per server process.
- Events carry no registration-close date in `OrgEvent`, so "closing soon with low fill" uses the event start date.
- Per-event request counts are read for the three nearest upcoming events only.
