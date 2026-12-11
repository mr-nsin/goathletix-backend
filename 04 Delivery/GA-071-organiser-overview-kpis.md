---
type: delivery
status: active
tags: [ga-071, organiser, overview, kpi, product]
---

# Organiser Overview: what it must show (product-first)

Written 2026-12-11 after the owner asked for the KPIs to be decided from the platform and product, not from the template.

## What GoAthletix is, for the organiser

GoAthletix is a **discovery plus ticketing** platform for every sport (running, cycling, badminton, football, swimming and more; individuals, pairs and teams; all ages). Participants find events on the public site, save or show interest, click register, check out, sign a waiver, get a QR ticket and check in on the day. Organisers publish free events with contact details only; paid events and payouts need verification and full KYC.

Unlike a pure ticketing tool, the platform already records **demand before purchase**: `event_daily_stats` holds `views`, `saves`, `interests`, `shares`, `register_clicks` and `registrations` per event per day. That is the organiser's edge: they can see interest, not only sales.

## The organiser's questions, in order

1. **Am I selling?** Registrations versus the pace needed to fill the event.
2. **Do I need to do anything today?** Pending payments, change requests, unsigned waivers, drafts, verification.
3. **Is my event ready?** Waivers, participant details, check-in set-up, communications.
4. **Is the money right?** Net revenue, refunds, what is available for payout.
5. **Is discovery working?** Views to saves to register clicks to registrations.

The Overview answers 1 to 3 at a glance and 4 to 5 in one widget each. Everything else lives in Reports.

## Default Overview (Rexora-style grid)

| Slot | Widget | Metric and definition | Data source | Real today |
| --- | --- | --- | --- | --- |
| Card 1 | Registrations | Confirmed plus checked-in tickets created in the period; delta against the previous period. Teams: show "teams" and "participants" as two numbers | `tickets` (status confirmed or checked_in), `event_daily_stats.registrations` | Yes (0022) |
| Card 2 | Net revenue | Paid minus refunds, before platform fee, in INR. A free-only organiser sees "Free entries" instead | `payments`, `refunds`, `orders` | Yes for platform tickets |
| Card 3 | Seats filled | Sold seats divided by total capacity across live events; second line "N seats left" | `event_categories` capacity, `tickets` | Yes |
| Card 4 | Needs your action | Count of open items: pending payments, change requests, unsigned waivers for events in 14 days, drafts to publish, verification step. Click opens the list | `tickets`, 0033 change requests, 0036 waivers, `events` | Partly: 0033 and 0036 not applied yet |
| Wide chart | Registrations over time | Daily registrations with a dashed "pace needed to sell out" line; headline total and delta pill; highlighted best day | `event_daily_stats`, capacity, event date | Yes |
| Gauge | Event readiness (next event) | Composite: waivers signed, participant details complete, check-in staff and QR ready, announcement sent; two sub-tiles: waivers signed percent, days to event | 0036, `event_staff`, `tickets`, `organizer_broadcasts` | Partly |
| Table | Your events | Event (poster thumbnail, sport icon, date, city), status (Draft, Live, Closed), registered/capacity bar, revenue, days to event, row action. Second tab: Recent registrations | `events`, `tickets`, `payments` | Yes |
| Side widget | Discovery funnel | Views, saves and interest, register clicks, registrations with conversion between steps; shares as a small line | `event_daily_stats` | Yes, if the public site writes these counters (verify) |

## Stage-aware behaviour

| Stage | Overview change |
| --- | --- |
| No events | One empty-state card in the chart slot: create your first event; note free events need only contact details |
| Draft only | Readiness checklist replaces the chart and funnel |
| Selling | Default layout above |
| Event week (7 days or less) | Card 4 becomes "Check-in readiness"; gauge shows check-in set-up; a live check-in count appears on the event day (checked in out of registered, no-shows) |
| Ended (30 days or less) | Results published, certificates sent, feedback score, payout status replace the funnel |

A scope switch at the top, "All events" or one event, filters every widget.

## Reports tab (not on the default screen)

Revenue breakdown (gross, coupon discounts, platform fees, refunds, net, available for payout); ticket, category and division mix; team versus individual; repeat participants share; cancellation and refund rate; coupon performance; referral and affiliate sources; check-in rate; waiver completion; message delivery; payout schedule; age and gender only when collected and optional.

## Do not show

Vanity totals with no action attached, city or gender or age donuts on the front page, fake precision, and any metric the platform cannot compute. Anything simulated carries a "Sample data" label.

## Open questions

| Question | Why it matters |
| --- | --- |
| Does the public site increment `event_daily_stats.views`, `saves`, `register_clicks`? | If not, the discovery funnel needs instrumentation before it can be real |
| Is net revenue shown before or after the platform fee? | Organisers expect to see both; the Money page shows the full waterfall |
| Do team events count one registration per team or per participant? | Changes every KPI; show both |
