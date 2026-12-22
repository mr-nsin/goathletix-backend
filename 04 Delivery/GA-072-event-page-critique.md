---
type: task
status: implemented
owner: discovery-ui
tags: [ga-072, event-page, design, ux]
created: 2026-12-22
---

# Event information page: critique and design pass

Note on the id: `GA-072-post-mvp-organiser-backlog.md` already uses GA-072. This note keeps the name the owner asked for; renumber it if the task board needs unique ids.

Scope: `/events/[id]` (`src/components/event/EventPage.tsx`, `EventSections.tsx`, `OrganizerCard.tsx`, `MobileTicketBar.tsx`, `event.css`, new `EventSectionNav.tsx`). No API or backend contract changes. Out of scope: create-event form, checkout, confirmation, organiser portal, Communicate, Participants screens.

Evidence: audit screenshots of a live event (`/events/ea088c7f-...`, a sparse record) and the sample event (`/events/sample-tata-mumbai-marathon-2027`, a full one) at 375 and 1440, light theme, taken before any change.

## Critique

| Area | Problem seen | Proposal |
| --- | --- | --- |
| Hero height, above the fold | At 1440 the left column is a 4:5 poster (about 490px tall) and the right column stacks title, badges, date tile, venue tile, banner, status card, then "At a glance". The register status card sits about 560px down, at the fold. On a phone the square cover alone takes 340px, so title and date arrive at 520px and the status card at 830px, below the fold on a 812px screen. | Slim hero: title row and one facts row on top. Cover moves into the side column (desktop) or becomes a 16:9 strip (phone). Register card is in view without scrolling at both sizes. |
| Scanning order | What (title) comes first, but when, where and price live in three different blocks: a date tile, a venue tile, and "Price" as the last cell of a 2-column "At a glance" grid. Distances and start time are buried in the same grid. Places left only appears in a strip inside the status card. | One facts row directly under the title: when, where, format or distances, price from, places left. Same order everywhere; each cell a label plus one value. Remove those items from "At a glance" so nothing is said twice. |
| Register card | It is a plain bordered box inside the right column, so it scrolls away. The only persistent action is a bottom bar at every width, which on desktop is a wide strip detached from the content. Status text "Registration has closed" gives no next step. | Desktop: the card becomes a sticky side panel (status, price from, urgency, one button, waiting-list slot). Phones keep the sticky bottom bar, hidden while the card or the Tickets section is on screen. Closed states keep the disabled card with the reason. A named empty container `ev-waitlist-slot` is left for the waitlist form. |
| Section nav | None (GA-062 removed it). Sections run to 15 in one column and a sample event is about 6000px tall, so there is no way to jump or to know where you are. | Sticky in-page nav under the site header: anchor links built only for sections that render, active section highlighted by IntersectionObserver, horizontal scroll on narrow widths with arrow buttons for mouse users, 44px targets, smooth scroll only when motion is allowed. |
| Schedule, venue, rules (policies), FAQ | Body type is already large (18px prose) and the one-column rhythm is calm. Problems: prose is capped at 70ch but sections are full width so the right half of each section is empty on 1440; headings are loud (32px "big" for Tickets, 24px elsewhere) with similar weight to the page title; section gaps are all 56px regardless of importance. | Main column becomes about 800px wide beside the side panel, so line length and section width agree. Section headings get one size, with a quiet rule. Spacing tightened to 40px on phones. No content removed. |
| Organiser card | Sits under the cover on desktop, so it lands at the bottom of the left column and is far from the content it relates to; on phones it is the last thing on the page, after Sponsors. It keeps accent colour and bio, which work. | Move to the end of the main column as a "Hosted by" section with its own anchor in the nav; keep accent top rule and bio; contacts laid out in two columns when there is room. The event's own social links stay in the side panel. |
| Lifecycle banner (cancelled, postponed, paused) | The banner exists but is placed between the head and the register card, with 15px text and a thin border, easy to miss next to a loud hero. The register card still shows a neutral "closed" dot and no price. | Full-width banner directly under the title row, with an icon, 16px text, tone colour (danger for cancelled, warning for the rest), keeping cancel reason and original date. In the side panel the button is disabled with the same reason; no price push. |
| Custom tabs and results link | Custom tabs render after FAQ, correct, but have no nav entry. The results link hides inside "Documents and links" at the very bottom, so people looking for results do not find it. | Custom tabs get nav entries after FAQ. When a results link exists it also shows as a secondary button in the side panel (and "Results" stays in Documents). |
| Mobile | Square cover pushes everything down. Rating link is under 44px tall (the audit flags `a.ev-ratelink`). Quick-action buttons are 34px. Share/save are fine functionally. Bottom bar is good but its name is hidden under 900px. | 16:9 cover, rating link and quick buttons at 44px, facts row as a 2-column grid (when and where full width), nav as a scrolling chip row that sticks under the header. Bar keeps price, and adds bottom padding so it never covers the last section. |
| Dark theme | All colours come from tokens, so dark inherits. Hard-coded: tile gradients are fine; the selected distance pill uses fixed cyan to green with dark text, readable in both. Lifecycle banner uses `color-mix` on `--surface`, fine. New work must use tokens only. | Use `--surface`, `--line`, `--ink`, `--muted`, `--accent`, `--danger`; check both themes in the audit. |
| Content width at 1440 (audit "narrow content", 198px gutters vs 115px limit) | `.ev` is `max-width: 1160px`, centred, so at 1440 content is 1160 wide inside 58px page padding: gutters of 198px. Other pages fill to 1440 or wider. The limit is right: the page is narrower than the site shell. Past 1440 the rule is "centred, about 1440 max". | Raise `.ev` to `max-width: 1440px` (border-box, so content is 1324px at 1440 and the gutter is 58px, the same as the header). Capped at 1920 by the same max. |
| Motion and loading | `SectionReveal` hides sections until they scroll in, which is fine live but leaves full-page screenshots and print empty below the fold; the global reduced-motion rule is overridden by the owner for this page. | No change to the reveal. New motion is transform and opacity only (nav active indicator, side panel is static). Reduced motion: no smooth scroll, no indicator slide. |

## Decisions

1. Layout: head, facts, lifecycle banner full width; below, main column plus a 380px sticky side panel (desktop at 1024px and up); single column under that.
2. Side panel holds cover, register card, event links. Organiser moves into the main column.
3. Nav is built in `EventPage` (server) from the existing `has*` helpers and rendered by the client `EventSectionNav`.
4. The bottom bar stays, but is hidden from 1024px up where the panel is always visible.

## Verification

Recorded in the handoff for this task: type check, lint, tests, and viewport audit with screenshots at 375, 768, 1440, 1920 in light and dark, plus rendered cancelled and postponed states.

## Round 2

Evidence: audit screenshots (light and dark, 375, 768, 1440, 1920) of `sample-tata-mumbai-marathon-2027` (every section), `sample-pune-open-badminton-championship-2026` and the live `ea088c7f-...` event, plus tall headless captures so sections below the fold were actually seen (Details, About, What's included, Photos, Course, Format, Eligibility, Schedule, Prizes, Policies, Safety, Venue, Reviews, FAQ, Documents, Sponsors, Hosted by).

| Area | Problem seen | Change |
| --- | --- | --- |
| Ticket rows | About 275px tall each at 1440: boxed "What's included" grid, wide gaps, the Add button pushed to the bottom of a tall column with empty space above it. | 104px stub, 232px price column, 16px padding. Included items become a label plus one wrapped line. Price block and Add button centred together. Every field kept; Add flow and the sticky summary untouched. Rows are about 220px. |
| Side rail | With the register panel, the 15 to 18 item "On this page" list and social links the column was taller than a 900px window, and its scrollbar was hidden, so social links and parts of the list could not be reached. | Social links moved out of the rail into the end of the page (next to Hosted by, or a "Follow" nav entry when there is no organiser). The panel never scrolls; the rail list scrolls inside its own box with a visible thin scrollbar and keeps the active link in view. |
| Cover and panel gap | Cover in row 1, register panel in row 3: 60 to 95px of dead space between them, so Register sat lower than needed. | Grid re-flowed: title block spans two rows, panel starts directly under the cover. Cover stretches to the title block height (220 to 360px). |
| Add to calendar | Missing. | Client-built .ics (string-split dates, floating local time, all-day for no time or multi-day, 3h default length) under the date, `data-track-click="calendar"`. Hidden for cancelled, postponed and finished events. |
| Waiting list | `ev-waitlist-slot` empty. | Accessible form (name, email, optional phone, ticket) in the panel when the event has a waiting list, tickets are sold here, registration is open and a category is sold out. Collapsed "Sold out? Join the waiting list" when other categories are open, expanded when all are sold out. Honest success and error states; nothing kept in the browser. |
| Reviews | The disabled write-a-review form (about 600px) came before the reviews. | Reviews first; the form folds away below them. |
| Reveal | Sections below the fold stayed hidden in full-page captures and print. | Reduced motion: nothing is armed. Print: forced visible. Without JS nothing was ever hidden. |
| Tablet and phone | 768 cover was 400px tall and pushed the title to 560px. Phone cover and fact rows were generous. | 21:8 cover at 600 to 959px, 2:1 on phones, tighter fact rows. Register stays one tap away through the bottom bar. |
| Not changed | Course map sample image has its caption overlapping the "Course map" badge (inside the sample asset). Eligibility "Documents to bring" is a narrow column. Finished events show only a status line in the panel. | Noted for a later round. |
