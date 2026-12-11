---
type: delivery
status: active
tags: [ga-071, organiser, design, pages]
---

# Organiser pages: audit and redesign brief

Audit of the Phase 1 to 3 pages on 2026-12-11 (screenshots at 1440 x 900, current build). Owner questions: are Events, Settings and the other pages good; is a Settings popup good; "the certificate designer and ticket designer: what are you building?" Honest answer: functionally complete, visually and experientially weak. The designers are forms with a tiny preview, not designers.

## Findings

| Page | What is wrong | Verdict |
| --- | --- | --- |
| Certificates list | Preview is a small cream rectangle with a single tiny serif template; text is unreadable at card size; the preview hugs the left and 60% of the card is empty; every certificate looks the same; only one layout exists | Poor |
| Certificate editor | A form with a live preview; no template gallery, no background art, no fonts, no drag or resize, no signature or seal, no QR verification | Poor |
| Designs, Ticket pass | Ten stacked checkboxes plus native file input and native select; the preview is a plain strip with a checkerboard fake QR and all-caps labels; one layout only; no templates, no sport theming, no download | Poor |
| Designs, Participant numbers | Same pattern: form first, preview second | Poor |
| Events list | Works, but a flat table: no poster thumbnail, no fill bar, no quick actions menu; a "Settings" button on every row opens a large modal | Fair |
| Event Settings popup | A large modal full of toggles, fees and tabs. Too big for a modal: no deep links, cannot be bookmarked, poor on phones, easy to lose edits | Wrong pattern |
| Settings and KYC | A very long wall of read-only rows reading "Not provided"; no progress, no inline edit; sections are just rows | Poor |
| Coupons, Participants | Closer to the target; still need the new table and form kit | Fair |
| Communicate, Forms, Waivers | Not yet audited visually; assume the older styling | Unknown |

## Principles

Modals only for short confirmations and small forms (under about 5 fields). Anything bigger is a full page, a side drawer, or a stepper with a URL. Creative tools are visual editors: preview first, big, sticky; controls in a side panel; templates to start from.

## Redesign specs

### Certificate designer (visual, template-based)

| Part | Spec |
| --- | --- |
| Gallery | 8 to 10 start templates as large thumbnails: Classic border, Modern geometric, Sporty ribbon, Minimal, Medal gold, Kids bright, Team trophy, Dark premium. Each is an SVG template (no images needed), landscape and portrait, sport-neutral |
| Editor layout | Canvas centred (at least 60% of the width), left tool rail (Templates, Text, Colours, Logo and signature, Background, Fields), right properties panel; zoom controls; undo and redo |
| Editing | Click any text block on the canvas to edit it; merge fields as chips ({name}, {event}, {team}, {position}, {time or score}, {date}); font family (6 curated pairs), size, weight, colour; accent colour presets plus custom; background pattern or upload; logo, seal and signature upload (with drawn-signature option); optional QR "verify this certificate"; "Powered by GoAthletix" toggle |
| Output | Real PNG and PDF export of the sample (use `html-to-image` and `jspdf` or an SVG to PNG path), bulk "generate for all participants" as a simulated progress with a zip placeholder |
| List page | Cards with a large crisp thumbnail, template name, assigned events, status; "Duplicate" and "Use template" actions |

### Ticket and pass designer

| Part | Spec |
| --- | --- |
| Gallery | 6 start styles: Classic stub with perforation, Boarding-pass, Minimal card, Bold sport (big sport icon or pattern), Dark premium, Wallet-pass style |
| Editor layout | Large sticky preview on the right showing the ticket and, below it, the phone wallet view and the print view; controls on the left in collapsible groups (Style, Colours, Fields, Logo, QR, Footer note) instead of ten checkboxes |
| Features | Real scannable QR (the `qrcode` library) from a sample ticket id; field toggles as compact chips; colour presets drawn from the event's sport; font choice; background pattern; a tear-off stub option; download PNG and print |
| Numbers card | Same pattern for the optional participant number card |

### Settings as pages, not popups

| Item | Spec |
| --- | --- |
| Event settings | Move the popup to `/organiser/events/[id]/settings` with a left sub-nav (Registration, Fees and add-ons, Attendee rights, Notifications, Advanced) and a sticky Save bar; keep a small "Quick settings" popover on the events list for 2 or 3 toggles only |
| Settings and KYC | A page with tabs (Profile, Verification, Payout details, Team, Notifications, Security); each tab is a form with inline edit and a progress ring for verification; empty values show an "Add" call to action, never a column of "Not provided" |

### Events list

Poster thumbnail, sport icon, date and city, status pill, a registered/capacity bar, revenue, row menu (Open, Edit, Settings, Duplicate, Participants, Share), row click opens the event workspace; bulk select; saved views; use the shared table kit.

## Acceptance

Each page screenshotted at 375 and 1440, light and dark; designers exercised end to end (pick template, edit text, change colours, upload logo, export PNG); keyboard accessible; no modal larger than a small form remains; the page reads well with the new type scale.
