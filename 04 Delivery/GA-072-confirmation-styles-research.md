---
type: research
status: done
owner: organiser-dashboard
tags: [ga-072, checkout, confirmation, motion]
created: 2026-12-24
---

# GA-072 — Booking-confirmation styles: research note

Method: web search was available but returned mostly gallery and generic pages (no full-page reads of Eventbrite, BookMyShow, Luma or Apple Wallet);
the pattern table below therefore combines what the sources confirm with general knowledge of how those products behave. Treat the per-product
claims as observations to re-check, not quotes. No text is copied from any source.

## Sources (titles and URLs only)

- Mobbin, Web Order Confirmation Page UI: https://mobbin.com/explore/web/screens/order-confirmation
- Mobbin, Mobile Success Screen: https://mobbin.com/explore/mobile/screens/acknowledgement-success
- Stripe, "Payment successful" pages: what to include and how to design them: https://stripe.com/resources/more/payment-successful-pages
- Stripe Docs, custom success page: https://docs.stripe.com/payments/checkout/custom-success-page
- CodeShack, Animated success checkmark (SVG and CSS): https://codeshack.io/animated-success-checkmark-svg-css/
- UX4G (Government of India design system), search-discovery booking confirmation pattern: https://doc.ux4g.gov.in/web/llms/patterns/search-discovery-booking-confirmation.md
- Airbnb Engineering, Animations: Bringing the Host Passport to Life on iOS: https://medium.com/airbnb-engineering/animations-bringing-the-host-passport-to-life-on-ios-72856aea68a7

## Patterns found

| Pattern | Seen in (observed or typical) | Motion | Cost |
| --- | --- | --- | --- |
| Tick draw (circle then check stroke) | Stripe-style success pages, Typeform thank-you | stroke-dashoffset 400-600 ms | SVG, no JS |
| Ticket slides out of a slot | ticket printers, Classic look | translateY from above a clipped slot | transform |
| Perforation tear / stub nudge | event and cinema tickets | short rotate and translate wiggle | transform |
| QR scan-line shimmer | wallet and check-in screens | one pass of a gradient bar | transform, opacity |
| Boarding-pass flip | airline apps, Apple Wallet passes | rotateX from edge | transform |
| Departure-board (split-flap) characters | airline and rail boards | per-character rotateX, staggered 40-50 ms | transform |
| Seal / stamp pressing | paper tickets, "approved" stamps | scale down from large with overshoot, paper shake | transform |
| Confetti burst | Classic look, celebration screens | radial translate, fade | transform, opacity |
| Count-up number | dashboards, receipts | numeric tween | text (JS) |
| Ribbon unfurl | event covers | scaleX from left | transform |
| Card stack into wallet | Apple Wallet "add pass" | drop and settle, small bump | transform |
| Staggered reveal of next steps | Typeform, Luma-style pages | rise and fade by block | transform, opacity |

Guidance kept from the sources: a visual cue (tick or similar) plus the facts the person needs next (what, when, where, reference number, what happens next);
one orchestrated sequence rather than many looping decorations; a short pause before the success state reads as deliberate.

## Which pattern each style uses

| Key | Name | Patterns | Sequence (ms) |
| --- | --- | --- | --- |
| classic | Classic | tick draw, confetti burst, ticket slot | unchanged (existing) |
| pass | Ticket pass | slot slide, perforation tear, QR scan line | slide 0-800, tear 800-1220, scan 1250-2050 |
| boarding | Boarding pass | flip open, split-flap characters | flip 0-800, characters from 700 (+45 each) |
| stamp | Stamp | seal press, paper shake, ripple ring | seal 250-950, shake 850-1210 |
| celebration | Celebration | confetti burst, ribbon unfurl, count-up | ribbon 300-950, burst 150-1550, count 450-1350 |
| minimal-tick | Minimal tick | tick draw, staggered fade-in of blocks | circle 0-550, tick 450-900, blocks from 950 |
| wallet | Wallet | card drop, wallet bump, list rise | cards 150-1300, bump 1150-1600, list 1100 |

Every style: transform, opacity and stroke-dashoffset only (the count-up changes text), played once, and a finished static page under prefers-reduced-motion.
