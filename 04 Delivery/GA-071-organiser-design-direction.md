# GA-071 organiser hub design direction

Revised 2026-12-11. The owner supplied three reference screenshots and said to take the design from them in detail. This replaces the first version, which asked for a compact hairline "tool" look; that was my own guess and is dropped.

Reference images (read them, do not rely on this summary alone):
- `C:\Users\nitinsin\AppData\Local\Temp\claude\c960ab48ae8648a2\8237fe58-30b8-4519-9784-f328f8ca3fc9\images\10.png` widget set: dark card, light cards, mint and lilac accent cards
- `...\images\11.png` "ACRU" dashboard: sidebar app
- `...\images\12.png` "Rexora" dashboard: top pill nav, stat cards, table

## What the references share (observed)

| Trait | Detail |
| --- | --- |
| Soft canvas | Page background is a very light tinted grey (cool grey-green in 10, warm grey in 11, pale blue in 12), never pure white; the app frame has a large radius |
| Big rounded cards | Radius about 20 to 32 px, white or near-white, almost no border, very soft or no shadow; gaps of 16 to 20 px |
| Card tone variety | Not every card is white. One dark near-black card (10), solid mint and lilac accent cards (10), tinted panels inside cards (12). This creates hierarchy |
| Large light numerals | Hero numbers are 32 to 56 px, regular or medium weight, tight tracking; captions are small and muted; currency and units sit small beside them |
| Delta chips | Small green or orange arrow plus percentage plus muted "vs last week" |
| Hatched texture | Diagonal-stripe fills on inactive bars, gauge remainder and progress tracks (the signature detail) |
| Chart style | Rounded-top bars in muted grey with the active bar highlighted in the accent, a tooltip card on the highlighted bar, no heavy gridlines; segmented semicircle gauges; segmented stacked bars; thin progress bars with a rounded cap |
| Controls | Pill-shaped dropdowns and search ("Monthly", "7d", "All Category", "Filter"), circular icon buttons, avatar stacks |
| Lists | Rows with a small thumbnail or logo avatar, title plus muted second line, amount on the right, coloured by sign |
| Status | Light tinted pills: green Completed, blue Pending, red Cancelled (12); text plus small dot elsewhere |
| Navigation | 11: white sidebar, grouped, active item is a soft grey rounded pill with slight shadow, expandable sub-items with a count badge, a promo card at the bottom ("Upgrade to Pro"), collapse control. 12: top pill nav, active tab filled lime with dark text. We use the sidebar form because the hub has 30+ features |
| Top bar | Rounded search field, icon buttons for notifications and settings, user chip with name and role, one primary action button ("Add widget") |
| Palette | Near-black `#1d1d1d`, lime `#b7e87a` to `#a6d04a`, mint `#a8f2a6`, lilac `#b9a7f5`, orange `#f6a35c`, yellow `#f4e46a`, soft greys. One strong accent family (lime/mint), one secondary (lilac), orange for warnings or highlights |

## How we apply it to the organiser hub

| Area | Decision |
| --- | --- |
| Canvas and cards | Tinted soft-grey canvas in light mode; white cards radius 20 px; one dark hero card on the overview; accent-filled cards used sparingly for the one number that matters |
| Palette | Adopt the reference palette inside the organiser hub through CSS variables (so it can be swapped): near-black, lime/mint primary, lilac secondary, orange highlight. The public site keeps the existing brand; this hub departs from the indigo `#2C3D8F` and the teal-to-lime gradient. Primary buttons: near-black or lime pill, flat |
| Type | Existing sans; hero numerals large and light; labels small and muted; no uppercase tracked headings |
| Sidebar | Grouped like 11: Overview, Events (with sub-items and count badges), Communicate, Design, Grow, Operations, Money, Account. Soft grey active pill, collapse control, a bottom card "Finish verification to unlock payouts" with progress |
| Top bar | Rounded search / command palette (Ctrl or Cmd+K), notifications, help, theme, user chip, one primary action (Create event) |
| Overview | Greeting; four stat cards (registrations, revenue, live events, check-in) each with delta chip and "Details" link; a registrations-over-time bar chart with highlighted bar and tooltip; a semicircle gauge for fill rate; needs-attention list; recent registrations list with avatar initials; money strip as a mint card; keep the dark card for the next event |
| Tables | Rounded bordered container with search pill, dropdown pills and Filter button; tinted status pills; avatar initials; kebab row actions; phone turns rows into list items |
| Textures | Hatched diagonal fill for empty portions of bars, progress tracks and gauges |
| Dark mode | Keep supported: near-black canvas, dark cards, same accents |
| Responsive | 375 px: sidebar becomes a sheet, cards stack, tables become list rows, 44 px targets |

## Not to do

Identical card grids with equal weight, gradient decoration, uppercase letter-spaced labels, donut charts used as filler, welcome banners above the work.

## Addendum: shadcn UI Kit dashboards (shadcnuikit.com), looked at 2026-12-11

Viewed live: hotel, e-commerce, CRM, finance, project management, website analytics, hospital management. These are monochrome (black, greys, one tiny status colour) with hairline cards, so they supply **page structure and widget patterns**; the **visual skin** stays the soft rounded lime/lilac look from the three owner screenshots above.

| Pattern seen | Use in the organiser hub |
| --- | --- |
| Page header row: title left; date-range picker and Export button right | Every hub page: title, optional date range, one primary action, Export |
| Secondary tab bar under the title (Overview, Reports, Activities) | Overview / Reports / Activity on the Overview; Participants / Change requests / Announcements already follow it |
| One row of four KPI cards: label, big number, delta text, small icon top right | Registrations, revenue, live events, check-in rate (with delta and "vs last month") |
| Composite "performance overview" card: a progress bar plus three inline stats | Event fill rate with checked-in, paid, pending inline |
| Tasks / Reminders card with checkboxes, priority dot and due date | Organiser to-do list (also the base of the Phase 5 task manager) |
| Calendar card with dots on event days and "no appointments this day" empty text | Event calendar card on the Overview |
| Sales pipeline: one segmented bar plus a list of stages with counts and values | Registration funnel: viewed, started, paid, confirmed, checked in |
| Ranked list with avatars and a thin bar per row ("Top sales reps") | Top affiliates, top referrers, top cities |
| Horizontal ranked bars with value and delta (sales by location) | Registrations by city or by category/division |
| Recent activity list with initials avatars and "x mins ago" | Latest registrations and activity feed |
| Data table: search box, Filters button, sortable headers, status badge, row kebab, pagination footer | Participants, coupons, communications log, audit log |
| Left sidebar: logo and workspace switcher, search with a keyboard hint, collapsible groups with chevrons, "New" badges, bottom promo card | Same; workspace switcher becomes an organiser/organisation switcher; "Soon" badges on unbuilt features |
| Donut with centre total and a legend list with percentages | Only where a share-of-total question exists (ticket mix); not on the Overview |

Do not copy: the promo balloon, the black-and-white-only chart palette (use the lime/lilac/orange set), unlabeled generic metrics.

## Design system v1 for the organiser hub (decided 2026-12-11)

Owner brief: think about header, footer and sidebar as well; research; design the best dashboard with colours, graphs, tables, forms and everything; use the best libraries, new ones allowed; top-notch design.

### Libraries

| Need | Choice | Why |
| --- | --- | --- |
| Charts | Apache ECharts (`echarts`, tree-shaken imports, our own thin React wrapper) | Apache-2.0, free for commercial use. Highcharts needs a paid licence for commercial sites. ECharts has decal (hatch) patterns for the signature striped look, gauges, rounded bars, tooltips, dark theme, and animation |
| Tables | `@tanstack/react-table` | Headless: sorting, filtering, pagination, column visibility, row selection; we supply the look |
| Forms | `react-hook-form` + `zod` + `@hookform/resolvers` | Typed validation shared by every form; fewer hand-written validators |
| Command palette | `cmdk` | Standard accessible command menu (Ctrl or Cmd + K) |
| Toasts | `sonner` | Clean, accessible, themeable |
| Mobile sheets | `vaul` | Drawer for the phone navigation and filters |
| Primitives | existing `@base-ui/react` + shadcn-style components in `src/components/ui` | Already in the repo; extend rather than replace |
| Icons, dates | `lucide-react`, `date-fns`, `react-day-picker` | Already installed |

### Shell

| Part | Spec |
| --- | --- |
| Header (64 px, sticky) | Left: sidebar toggle and breadcrumb (Hub / Events / Pune Monsoon 10K). Centre: search pill with a Ctrl+K hint that opens the command palette (features, events, participants). Right: primary pill "Create event", notifications popover with unread dot, help menu, theme toggle, organisation switcher and user chip with a menu (profile, verification status, switch organisation, sign out). A small "Sample data" chip while the demo layer is active |
| Sidebar (264 px, collapses to a 72 px icon rail, persisted) | Top: logo and organisation switcher card. Grouped nav as in the ACRU reference: Overview; Events (Events, Participants, Coupons) with count badges; Communicate; Design; Grow; Operations; Money; Account. Active item is a soft pill with a lime marker; sub-items expand; unbuilt features show a "Soon" badge and are not links. Bottom: a progress card "Finish verification, 3 of 5 done" with a button; then Help and Collapse. On phone: a drawer (vaul) opened from the header, 44 px rows |
| Footer (inside the content column, slim) | Left: copyright and the organiser guide. Centre: Help centre, Terms, Privacy, Contact support. Right: a status dot "All systems operational" (demo), app version. Never fixed to the viewport; sits after the content |
| Page header | Title, short description, optional date-range picker, Export, one primary action; tab bar below when a page has sub-views |
| Canvas | Soft tinted grey page; content max width about 1440 px centred; 24 px gutters (16 px on phone) |

### Visual language

| Item | Spec |
| --- | --- |
| Palette (CSS variables, swappable) | Ink `#1d1d1d`; lime `#b7e87a` with deep lime `#8fc93a`; mint `#a8f2a6`; lilac `#b9a7f5`; orange `#f6a35c`; sky `#9fd3f5`; red `#e5604f`; canvas `#eef0ec`; card `#ffffff`; muted text `#6b7280`. Dark mode: canvas `#111312`, card `#1b1d1c`, same accents slightly deeper |
| Radius and depth | Cards 20 px, inner panels 14 px, pills fully round; no heavy shadows (a 1 px border at 6% opacity plus a very soft shadow); one dark ink card per page maximum |
| Type | Existing sans; hero numerals 36 to 56 px, medium weight, tight tracking, tabular numerals; labels 12 to 13 px muted; no uppercase tracked labels |
| Status | Tinted pills with a dot: green confirmed or paid, amber pending, blue info, red cancelled or refunded, grey draft |
| Motion | 150 ms transitions; chart entrance animation once; skeletons for loading; respect reduced motion |

### Charts (ECharts wrapper `HubChart`)

| Chart | Style |
| --- | --- |
| Bars | Rounded-top; inactive bars light grey with a hatched decal, the active or latest bar solid lime; tooltip card on hover |
| Lines and areas | 2 px smooth line, soft gradient fill under it, dotted gridlines, no axis lines |
| Gauge | Segmented semicircle with a hatched remainder, large centre value |
| Funnel or pipeline | Segmented bar plus stage list |
| Donut | Only where a share-of-total question exists; thick ring, centre total |
| Sparkline | In stat cards; no axes |
| Rules | Same palette order everywhere; theme follows light and dark; empty state text when no data; every chart has an accessible text summary or a "View as table" toggle |

### Tables (`HubTable` on TanStack)

Toolbar row with search pill, filter pills, column menu and Export; sticky header; sortable columns; row selection with a bulk-action bar; row kebab menu; avatar-initials cell; muted second line; pagination footer with page size; phone shows two-line list rows; empty and loading (skeleton) states.

### Forms (`Field` kit on react-hook-form and zod)

Label above, helper text below, inline error text with an icon, 44 px inputs on phone and 40 px on desktop, pill or rounded-xl inputs matching the cards, grouped sections in cards with a sticky save bar, stepper for long wizards, dirty-state warning, success toast on save, accessible error summary.

### Page recipes

Overview (stat cards with sparklines, registrations bar chart, fill-rate gauge, funnel, tasks, calendar, needs attention, activity feed, money card); list pages (page header, tabs, HubTable); detail pages (summary header card plus tabs); form pages (sectioned cards plus sticky save bar); settings pages (left sub-nav plus cards).

## Visual spec v2: what the references do that our build still misses (2026-12-11)

Owner feedback: the reference screenshots (ACRU, widget set, Rexora) look far better than the build: more vibrant, better typography and sidebars. Re-read of the three images, measured by eye:

| Area | Reference does | Our build did | Fix |
| --- | --- | --- | --- |
| Typeface | Geometric humanist sans with round bowls and open apertures, close to Plus Jakarta Sans or Manrope; weights 500 for UI, 600 for numbers; tight tracking on big numerals | Outfit, a rounder, lighter display face used for everything | Use Plus Jakarta Sans for the hub (self-hosted via `@fontsource-variable/plus-jakarta-sans`, no runtime font fetch); body 14 px/500, labels 13 px/500 muted, hero numerals 40 to 48 px/600 with -0.02em tracking, tabular numerals. Compare Manrope side by side, keep the better |
| Sidebar | No card, no border: sits straight on the canvas; the active item is a white rounded pill with a soft shadow; 44 px rows, 20 px outline icons; a group opens to sub-items with a thin vertical guide line and a dark circular count badge; bottom: white promo card with a black rounded-square icon, close button and black pill CTA; "Collapse sidebar" row | White bordered card around everything, tiny group captions | Remove the card, border and group captions; use expandable groups; white active pill; ink count badges; promo-style verification card |
| Header | No bar: a white rounded search pill on the left; right: white rounded-square icon buttons, a white user chip with avatar, name and muted email, and an "Add widget" white button | A bar with divider and several chips | Float the controls on the canvas, no header background, 44 px rounded-14 white controls |
| Canvas and cards | Canvas `#ececec` (ACRU), pale sage (widgets), pale blue `#edf3fa` (Rexora); cards pure white, radius 20 to 24, no border, no visible shadow, 14 to 16 px gaps; inner panels `#f4f5f7`; widget set uses squircle radius 32 to 36 and long soft shadows | Cards with borders and shadows, similar tone everywhere | Flat white cards on a tinted canvas; fill 2 to 3 cards per page with solid lime, lilac or ink; inner tinted panels |
| Colour | Vibrant and varied: lime `#b4e268`/`#a6d943`, mint `#a8f2a6`, lilac `#b9a7f5`, orange `#f58a1f`, salmon `#f4978e`, yellow `#f9d56e`, cyan `#67d4e8`, blue `#5b8def`, near-black `#1d1d1d` | Mostly grey and one green | Every page uses at least four of these; categorical charts cycle lime, lilac, orange, cyan, salmon, yellow |
| Stat cards | Label top-left in muted 15 px, circular pale icon chip top-right, 40 px number, delta as a small coloured triangle plus bold percent plus muted "vs last week", "Details" link with arrow bottom-right | Similar but smaller and busier | Match exactly; deltas are coloured text, not pills |
| Charts | Ghost bars: pale grey with hatching and slight blur; one active bar in a vivid colour, stacked in 2 to 3 colours, with a white tooltip card; gauges with rounded segments that fade in opacity; vertical-tick bars (thin pills in purple, salmon, yellow) for share-of-total; multi-colour segmented horizontal bar with a legend list and percentages | Hatched bars and a gauge exist but muted | Add the tick-bar and the multi-colour segmented bar; stacked highlighted bar with the colour set; thicker, rounder gauge |
| Imagery | Photo avatars, product thumbnails with rounded corners, a pixel-block illustration in the tips card, brand logos in transaction rows | Initials only | Use event poster thumbnails and avatar images (check public/posters and public/characters), a decorative illustration tile, sport icons in rows |
| Table | Bordered rounded container, light-grey header row, 64 px rows with a 40 px thumbnail and two lines of text, pastel status pills, pill search, pill dropdown and Filter button | Closer but dense | Match |

Process rule for the agent: build, screenshot at 1440 x 900, stitch it beside the reference image, list the five largest differences, fix, repeat at least three rounds.
