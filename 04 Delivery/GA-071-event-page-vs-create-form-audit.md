---
type: delivery
status: draft
tags: [ga-071, events]
---

# GA-071 audit: public event landing page vs organiser Create/Edit Event form

Read-only code audit, 2026-12-14. Owner question: "did you check what all details we show on the event landing page, and give the options to capture all of them in the Create Event form?" Short answer: **no. The form captures roughly a third of what the landing page can show, and the demo layer is not wired to the landing page at all.**

Frontend paths below are under `D:\project\goathletix\goathletix-frontend\src`. Nothing was run in a browser. "Not verified" marks anything I could not confirm.

## 1. Summary

1. **The demo store never feeds `/events/[id]`.** `app/events/[id]/page.tsx:4,41` calls `loadEventDetail` (`lib/loadEventDetail.ts`), which reads only the API (`getEventDetails`) or sample content. Nothing in `app/events` or `components/event` imports `lib/demo/store`. An event created in the form is a localStorage `CreatedRow` (`lib/demo/types.ts:41`) visible only to the organiser. "Stored in demo layer" below means saved on that row only.
2. The landing page reads about 120 distinct fields (event row, ticket types, 11 child tables). The form saves 47 row keys. About 25 landing fields are captured fully or partly; about 95 have no input.
3. Largest structural gaps: per-category detail, early-bird tiers, schedule, course/GPX, sport format (`sport_details`), prizes, includes/amenities, gear/safety, social links, sponsors, typed documents, poster/banner/gallery upload, ticketing mode.
4. Form keys the landing page never shows are listed in section 5.
5. **Backend contract defects found while tracing** (fields would stay invisible even if the form captured them):
   - Offers: backend `OFFER_SELECT` returns `discount_value` (`events.service.ts:126`); the page reads `value` (`lib/eventDetails.ts:227`, `offerValue` at 880). Offers render a label with no discount amount. Not verified against live data.
   - `banner_url` is normalised (`eventDetails.ts:121,976`) and exists in 0023, but is not in `EVENT_COLUMNS` or `EVENT_DETAIL_COLUMNS`, and no component renders `bannerUrl` (zero hits in `components/event`).
   - Event-level `website_url` (0023) is not selected; the page reads it via `socials(ev)` (`eventDetails.ts:848`), so the event Website icon cannot light up from the API.
   - `waitlist_enabled` is selected and normalised (`d.waitlist`, `eventDetails.ts:974`) but never rendered. `certificate_available_at` likewise (`d.certificateAt`, 1013).
   - Selected but ignored by the page: checkpoint `notes`, itinerary `description`, offer `terms`/`valid_from`, resource `category_id`, organiser `cover_url`.
   - Frontend comments say 0026 is "not applied yet" (`eventDetails.ts:13,161`); the backend lists 0026 columns in `EVENT_DETAIL_COLUMNS` (`events.service.ts:67-90`) although its own comment (16-20) allows only applied migrations; the 0026 header says "NOT APPLIED from the repository". **Applied status of 0026 is not verified.** If it is unapplied, `/events/:id/details` would error on unknown columns.

## 2. Everything the landing page can show

Composition: `components/event/EventPage.tsx` (cover, head, action, at-a-glance) and body order at `EventPage.tsx:291-306`. Every block below renders only when its data exists unless noted (each has a `has*` guard or returns null). Keys are API snake_case as read in `lib/eventDetails.ts` (`RawEventRow` 117-177, `RawTicketType` 62-105, `RawEventDetails` 264-283). camelCase fallbacks come from `normalizeEvent` (`types/events.ts:31-178`): `eventName`, `startDate`, `endDate`, `distanceOptions`, `priceRange`, `registrationUrl`, `posterUrl`, `ageCategories`, `disciplineSlugs`, `organizerName`, `elevationGain`, `isPopular`, `registrationClosesAt`.

| # | Section | Rendered at | Field(s) read |
|---|---|---|---|
| 1 | Cover / poster | EventPage.tsx:165-173; `coverImage` eventDetails.ts:1151 | `poster_url`/`posterUrl`/`poster`/`image_url`; else cover or first photo from `event_media`; else sport glyph gradient |
| 2 | Banner (wide) | not rendered | `banner_url` -> `bannerUrl` (model only) |
| 3 | Title, sport tag, head badges | EventPage.tsx:187-215 | `event_name`/`eventName`/`title`; `sport_type`/`sportType`/`sport`; `edition_number` (>1); `certifying_body`, `is_certified`; `is_chip_timed`; `rating_avg`, `rating_count`; organiser `is_verified` ("Official event") |
| 4 | Date and time tile | EventPage.tsx:217-229 | `start_date`/`startDate`/`event_date`/`date`, `end_date`/`endDate`, `start_time` (else earliest ticket `start_time`). Start date required, else the page 404s (eventDetails.ts:903) |
| 5 | Venue chip and directions link | EventPage.tsx:158-252 | `venue`, `city`, `state`, `is_virtual`, `location` fallback (types/events.ts:108) |
| 6 | Registration status and urgency strip | EventPage.tsx:257-270; eventDetails.ts:1189,1200 | `status`, `registration_opens_at`, `registration_closes_at`, `closes_when_sold_out`, ticket `capacity`/`slots_taken`, tier `valid_from` |
| 7 | Primary CTA and mobile bar | EventPage.tsx:79-99,309; MobileTicketBar.tsx | `ticketing_mode`, `registration_url`/`registrationUrl`/`link` |
| 8 | At a glance | EventPage.tsx:127-148 | distances (`distance_options`/`distanceOptions`/`distance`), `age_categories`, `start_time`, `reporting_time`, ticket `cutoff_minutes`, ticket `min_age`, `difficulty`, `terrain`, `elevation_gain`/`elevationGain`/`elevation`/`elevation_gain_m`, `altitude_m`, `timing_partner`, price, `sanction_reference` |
| 9 | Social event links and hashtag | EventPage.tsx:177; SocialLinks.tsx:47-72 | event `website_url`, `instagram_url`, `facebook_url`, `youtube_url`, `x_url`, `linkedin_url`, `strava_url`, `hashtag` (`whatsapp_url` goes to contacts). Unset platforms show as dimmed icons |
| 10 | Hosted by (organiser card) | OrganizerCard.tsx:37-107 | organiser `name`, `logo_url`, `is_verified`, `website_url`, `instagram_url`, `facebook_url`, `youtube_url`, `x_url`, `linkedin_url`, `strava_url`; event `contact_email`, `contact_phone`, `whatsapp_url`, `sponsorship_contact` |
| 11 | Tickets, categories, pricing | EventTickets.tsx:35-318 | per ticket: `label`, `ticket_kind`, `distance_km`, `description`, `includes`, `excludes`, `price_inr`, `compare_at_price_inr`, tiers (`event_price_tiers`: label, price_inr, valid_from, valid_until), `capacity`, `slots_taken`, `is_sold_out`, `start_time`, `session_starts_on`, `session_ends_on`, `cutoff_minutes`, `is_timed`, `gender`, `age_categories`, `min_age`, `max_age`, `age_as_on_date`, `required_documents`, `qualifying_standard`, `team_size_min/max`, `team_composition`, `eligibility_notes`, `deposit_inr`, `balance_due_days`, `sales_end_at`, `course_map_url`, `sport_details`; event `tax_mode`, `gst_rate`, `max_tickets_per_order`. No ticket types: one fallback card from `price_range` |
| 12 | Offers | EventTickets.tsx:99-108 | `event_offers`: `label`, `audience`, `discount_type`, `value` (backend sends `discount_value`), `min_qty`, `valid_until`, `category_id` |
| 13 | About | EventSections.tsx:62-94 | `tagline`, `description` (plain text, split on blank lines, first 2 paragraphs open) |
| 14 | What's included | EventSections.tsx:98-144 | common `includes` across participant tickets, `amenities`, `excludes` |
| 15 | Past glimpses (gallery) | EventPage.tsx:294; PastGlimpses.tsx | `event_media`: `url`, `kind` (photo/video, YouTube parsed), `caption`, `credit`, `edition_year` (older than event year = "Past editions"), `is_cover` |
| 16 | Course | EventSections.tsx:148-269 | `course_map_url` (event and per ticket; images thumbnail, else link), `gpx_url`, elevation, `altitude_m`, `aid_stations[{km,name,offers or items}]`, `event_checkpoints{category_id,seq,name,km,location,cutoff_at,cutoff_after_minutes,services}` |
| 17 | Format (sport-specific) | EventSections.tsx:273-354; formatRegistry.ts:30-103 | event and category `sport_details` JSON (course_type, surface, pacers, itra_points, ride_format, support_level, bike_types_allowed, night_riding, time_limit_hours, duration_days, trek_distance_km, pickup_point, group_size_max, stay, meals, best_season, permits, tournament_format, scoring, courts, shuttle, swim/wetsuit/drafting, bout_format, judging, `legs[]`, `stations[]` and more; unknown keys still shown); `itinerary_days` (day_no, title, distance_km, duration_text, start/end_altitude_m, meals, stay) |
| 18 | Eligibility and requirements | EventSections.tsx:358-464 | ticket `min_age`/`max_age`/`age_as_on_date`/`qualifying_standard`/`required_documents`/`eligibility_notes`/`team_composition`; event `fitness_requirement`, `mandatory_gear`, `recommended_gear` |
| 19 | Schedule, bib and kit collection | EventSections.tsx:468-502; eventDetails.ts:1228 | `event_schedule_items{title,starts_at,ends_at,notes}`; `bib_expo_opens_at`, `bib_expo_closes_at`, `kit_collection_mandatory`, `race_day_collection`; `reporting_time` |
| 20 | Prizes and awards | EventSections.tsx:508-577 | `event_awards{category_id,scope,age_band,gender,position_from,position_to,cash_inr,prize_text,min_entries_female,min_entries_male}` |
| 21 | Policies | EventSections.tsx:581-627 | `cancellation_policy`, `refund_policy`, `transfer_policy`, `deferral_policy`, `changes_allowed_until`, `waiver_text`, `terms_text` |
| 22 | Safety and support | EventSections.tsx:631-648 | `safety_info`, `women_safety` |
| 23 | Venue and directions | EventSections.tsx:652-694 | `address_line`, `pincode`, `venue_notes`; Google Maps iframe and link built from venue, address, city, state, pincode. Hidden for virtual events or if none of address, notes, pincode is set |
| 24 | Ratings and reviews | Reviews.tsx | `rating_summary{avg,count,distribution}`, `event_reviews{rating,title,body,edition_year,category_label,helpful_count,created_at,author}`; empty state when none (Reviews.tsx:80, not read in full) |
| 25 | FAQ | EventSections.tsx:698-715 | `event_faqs{question,answer}` |
| 26 | Documents and links | EventSections.tsx:729-752 | `event_resources{kind,label,url}` (icons for rules, athlete_guide, circular, waiver_pdf, gpx, route_map, results) plus `results_url` |
| 27 | Sponsors | EventSections.tsx:758-790 | `event_sponsors{name,tier,logo_url,website_url,sort_order}` |
| 28 | Share and SEO | page.tsx:16-29 | `description`, `social_share_image_url`, `poster_url` |
| 29 | Checkout questions (not landing) | app/events/[id]/checkout/page.tsx | `form_fields` (event_form_fields) |

Backend selection: `EVENT_COLUMNS` (`events.service.ts:11-12`): id, source_id, event_name, sport_type, description, slug, start_date, end_date, city, state, venue, distance_options, elevation_gain, difficulty, price_range, registration_url, registration_opens_at, registration_closes_at, poster_url, is_popular, age_categories, discipline_slugs, organizer_id, organizer_name, club_id, is_club_activity, interest_count, terrain, is_virtual, status, created_at, updated_at. `EVENT_SELECT` (line 14) adds the organiser join (id, name, logo_url, website_url, is_verified). `/details` uses `EVENT_DETAILS_SELECT` (93): those plus `EVENT_DETAIL_COLUMNS` (21-91) plus a wider organiser join. Child tables fetched at lines 838-915: event_categories, event_media, event_faqs, event_schedule_items, event_sponsors, event_awards, event_checkpoints, event_resources, event_offers, event_itinerary_days, event_reviews, event_form_fields.

## 3. Every input in the organiser Create/Edit form

Sources: `components/portal/EventForm.tsx` (guided and single-page; `save()` at 174-205 writes one `CreatedRow` via `addItem("events", ...)` or `updateItem`), `components/portal/EventExtras.tsx`, `lib/demo/eventExtras.ts` (`extrasToRow` 49-63), `components/portal/EventSettings.tsx`. **No wizard creates events**: `lib/demo/wizards/organiser.ts` and `components/wizard/*` are the organiser onboarding and KYC wizard, and `addItem("events"` appears only in `EventForm.tsx`. Row type: `CreatedRow = Record<string, string | number> & {id}`; lists are JSON strings. Store: `lib/demo/store.ts` (localStorage; `setEventCfg` line 183).

| Section | Input | Row key saved | EventForm line |
|---|---|---|---|
| About | Event name (text, max 90, required) | `name` | 264 |
| About | Sport (select, required to publish) | `sport` | 265 |
| About | Event type (10 fixed values) | `eventType` | 266 |
| About | Who can see it (public, unlisted, private) | `visibility` | 267 |
| About | Short description (140) | `shortDesc` | 268 |
| About | Full description (textarea, 1200, min 20 to publish, plain text) | `description` | 269 |
| When | Starts on, Ends on (date) | `date`, `endDate` | 279-280 |
| When | Start time, End time | `startTime`, `endTime` | 281-282 |
| When | Registration opens, closes (date) | `opens`, `closes` | 283-284 |
| When | Kit collection opens, closes (date only) | `expoOpens`, `expoCloses` | 285-286 |
| When | Certificates available from (date) | `certDate` | 287 |
| Where | City, Venue, State | `city`, `venue`, `state` | 295-298 |
| Where | Address (one line) | `address` | 297 |
| Where | Map link (url) | `mapUrl` | 299 |
| Tickets | Repeater: name, price, spots, status (available, paused, soldout), min age, max age | `tickets` (JSON of `{name,price,spots,status,minAge,maxAge}`), derived `capacity`, `minAge` | 307-323; 192 |
| Tickets | Absorb platform fee (paid only) | `absorbFee` | 332 |
| Tickets | Add 18% GST (paid only) | `gst` | 333 |
| Tickets | Ask for ID proof | `idProof` | 338 |
| Participant form | Toggles: T-shirt, DOB, Gender, City, Emergency contact | `askTshirt`, `askDob`, `askGender`, `askCity`, `askEmergency` | 346-350 |
| Participant form | Custom question builder | `questions` (labels JSON) plus `eventCfg.formQuestions` (full JSON, line 203) | 353 |
| Contact | Organiser name, Contact number, Contact email | `organiserName`, `phone`, `email`, derived `contact` | 361-363 |
| Policies and links | Refund policy | `refundPolicy` | 371 |
| Policies and links | If the event is cancelled | `cancelPolicy` | 372 |
| Policies and links | Handbook or rules link | `handbook` | 373 |
| Policies and links | Directions link, News link, Results link | `directions`, `newsUrl`, `resultsUrl` | 374-376 |
| Policies and links | Keep a waiting list | `waitlist` | 377 |
| Media (EventExtras 58-82) | Photo URLs, YouTube URLs, Instagram reel URLs | `gallery`, `youtube`, `reels` (JSON string[]) | 61-63 |
| Media | Custom tabs repeater (title 30, body 3000) | `tabs` (JSON) | 64-79 |
| Questions (84-106) | FAQ repeater (q 160, a 800) | `faqs` (JSON `{q,a}`) | 87-99 |
| Questions | Support phone, Support email | `supportPhone`, `supportEmail` | 101-102 |
| Search and sharing (108-119) | Meta title, Meta description, Share image URL, Keywords, Meta Pixel ID, Hide from search | `metaTitle`, `metaDesc`, `shareImage`, `keywords`, `pixelId`, `noindex` | 111-116 |
| Surveys (121-128) | Pre and post survey on/off plus questions | `preSurvey`, `postSurvey` | 124-125 |
| Referral (130-138) | Friends needed, Reward | `referFriends`, `referReward` | 133-134 |

Also set on create: `status` (draft or published), `registrations: 0`, `revenue: 0` (EventForm.tsx:188-201).

Per-event settings, separate page, `eventCfg` (EventSettings.tsx:28-66): `regOpen`, `showPublic`, `waitlist`, `showRemaining`, `buyerOnly`, `application`, `restricted`, `canEdit`, `canTransfer`, `canCancel`, `refundOnCancel`, `nEmail`, `nSms`, `nWhatsapp`, `offline`, `bulk`, `coupons`, plus fees (`customFees`, `addons`, `feeAbsorb`; eventExtras.ts:127-132). Backend home is drafted in `20261211000031_event_editor_settings_fees.sql` (event_settings, event_fee_items, event_custom_tabs, event_surveys, seo columns). Applied status not verified; the GA-071 gap analysis (line 14) says nothing from 0030-0042 is applied.

## 4. Gap table

Captured: yes, partial or no. "Demo" = saved on the localStorage row (never reaches the landing page, see 1.1). "Backend" = selected by `EVENT_SELECT`/`EVENT_DETAILS_SELECT` or a child select, with the migration in brackets (0026 applied status not verified). Priority: high = core conversion or trust content for most events, med = useful, low = niche.

### 4a. Hero, media, identity

| Landing field | Read at | Captured | Form key | Demo | Backend | Recommended input | Pri |
|---|---|---|---|---|---|---|---|
| Poster (portrait cover) | eventDetails.ts:975; EventPage.tsx:165 | no (no upload; preview uses stock art, EventPreview.tsx:25) | none | no | `poster_url` selected | image upload with 4:5 crop | high |
| Banner (wide) | eventDetails.ts:976, not rendered | no | none | no | `banner_url` [0023] not selected | image upload; wire select and render | low |
| Gallery photos | eventDetails.ts:1033; PastGlimpses | partial (URLs only) | `gallery` | yes | `event_media` [0017] | multi-upload with caption, credit, edition year, cover flag | high |
| Videos | eventDetails.ts:677 | partial | `youtube` | yes | `event_media.kind=video` | URL repeater with caption | med |
| Past-edition photos | eventDetails.ts:1159 | no | none | no | `event_media.edition_year` | year select per photo | med |
| Instagram reels | not read | form has it | `reels` | yes | none | show or drop | low |
| Name | eventDetails.ts:947 | yes | `name` | yes | `event_name` | text | - |
| Tagline | EventSections.tsx:74 | partial (`shortDesc` is never mapped to `tagline`) | `shortDesc` | yes | `tagline` [0023, max 140] | map or rename | med |
| Description (About) | EventSections.tsx:66-94 | partial (plain, 1200 chars) | `description` | yes | `description` | textarea or light rich text (bold, lists, links), higher limit | high |
| Sport | EventPage.tsx:188 | yes | `sport` | yes | `sport_type` | select | - |
| Event type | not read | form has it | `eventType` | yes | no column found (not verified) | map to `sport_details.event_type` or drop | low |
| Visibility | events.service.ts:654 | yes | `visibility` | yes | `visibility` [0022] | select | - |
| Edition number | EventPage.tsx:106 | no | none | no | `edition_number` [0026] | number | med |
| Certified course, certifying body | EventPage.tsx:102 | no | none | no | `is_certified`, `certifying_body` [0014] | toggle plus text | med |
| Chip timing, timing partner | EventPage.tsx:108,146 | no | none | no | `is_chip_timed`, `timing_partner` [0014] | toggle plus text | med |
| Sanction reference | EventPage.tsx:148 | no | none | no | `sanction_reference` [0026] | text | low |

### 4b. When, where, route

| Landing field | Read at | Captured | Form key | Demo | Backend | Recommended input | Pri |
|---|---|---|---|---|---|---|---|
| Start and end date | EventPage.tsx:224 | yes | `date`, `endDate` | yes | yes | date | - |
| Start time | EventPage.tsx:134 | yes | `startTime` | yes | `start_time` [0014] | time | - |
| End time | not rendered | form has it | `endTime` | yes | `end_time` [0023] | keep | low |
| Reporting time | EventPage.tsx:135; EventSections.tsx:488 | no | none | no | `reporting_time` [0023] | time | med |
| Registration open and close | eventDetails.ts:1189 | yes | `opens`, `closes` | yes | yes | date | - |
| Closes when sold out | eventDetails.ts:1211 | no | none | no | `closes_when_sold_out` [0026] | tri-state select | low |
| Event status (cancelled, postponed) | eventDetails.ts:1190 | no | `status` is draft or published | yes | `status` | action on the event page, not the form | med |
| Virtual event | EventPage.tsx:158 | no | none | no | `is_virtual` | checkbox "Online event" (hides venue) | med |
| City, state, venue | EventPage.tsx:158 | yes | `city`, `state`, `venue` | yes | yes | text | - |
| Address line | EventSections.tsx:658 | yes | `address` | yes | `address_line` [0023] | text | - |
| Pincode | EventSections.tsx:658 | no (typed into address) | none | no | `pincode` [0023] | validated 6-digit text | med |
| How to reach, parking, transport | EventSections.tsx:686 | no | none | no | `venue_notes` [0023] | textarea | high |
| Map or directions link | page builds its own (EventSections.tsx:661) | form has 2 ignored links | `mapUrl`, `directions` | yes | no column | use, or replace by lat/long (no backend column) | low |
| Distances (chips) | EventPage.tsx:130 | no | none (category name is free text) | no | `distance_options`; ticket `distance_km` | per-category distance number | high |
| Difficulty | EventPage.tsx:142 | no | none | no | `difficulty` | select | med |
| Terrain | EventPage.tsx:143 | no | none | no | `terrain` | select | med |
| Elevation gain | EventPage.tsx:144 | no | none | no | `elevation_gain`, `elevation_gain_m` [0026] | number (m) | med |
| Highest altitude | EventPage.tsx:145 | no | none | no | `altitude_m` [0014] | number (m) | low (high for trek) |
| Course map | EventSections.tsx:160 | no | none | no | `course_map_url` [0014] | image or PDF upload | high |
| GPX | EventSections.tsx:192 | no | none | no | `gpx_url` [0026] | .gpx upload | med |
| Aid stations | EventSections.tsx:206 | no | none | no | `aid_stations` jsonb [0023] | repeater: km plus service chips | med |
| Checkpoints and cut-offs | EventSections.tsx:228 | no | none | no | `event_checkpoints` [0026] | repeater: name, km, location, closes at or minutes after start, services | med |
| Sport format details | formatRegistry.ts:30-103 | no | none | no | `sport_details` on events and categories [0026] | dynamic per-sport fields generated from the same registry | med |
| Itinerary (multi-day) | EventSections.tsx:320 | no | none | no | `event_itinerary_days` [0026] | day repeater | med (high for trek) |
| Schedule, run-of-show | EventSections.tsx:489 | no | none | no | `event_schedule_items` | repeater: title, start, end, notes | high |
| Kit and bib collection window | EventSections.tsx:478 | partial (dates only; page expects timestamps) | `expoOpens`, `expoCloses` | yes | `bib_expo_*_at` [0025] | datetime-local plus place | med |
| Kit mandatory, race-day collection | eventDetails.ts:1233 | no | none | no | `kit_collection_mandatory`, `race_day_collection` [0026] | two tri-state toggles | low |

### 4c. Categories, tickets, pricing, eligibility

| Landing field | Read at | Captured | Form key | Demo | Backend | Recommended input | Pri |
|---|---|---|---|---|---|---|---|
| Category name | EventTickets.tsx:245 | yes | `tickets[].name` | yes | `event_categories.label` | text | - |
| Category kind (participant, team, spectator, add-on) | eventDetails.ts:786 | no | none | no | `ticket_kind` [0026] | select per row | high |
| Category description | EventTickets.tsx:260 | no | none | no | `description` [0022] | textarea | med |
| Price | EventTickets.tsx:293 | yes | `tickets[].price` | yes | `price_inr` | number | - |
| Early-bird tiers | eventDetails.ts:740; EventTickets.tsx:300 | no | none | no | `event_price_tiers` [0014] | nested repeater: label, price, from, until | high |
| Compare-at price | EventTickets.tsx:294 | no | none | no | `compare_at_price_inr` [0026] | number | low |
| Spots | EventTickets.tsx:95 | yes | `tickets[].spots` | yes | `capacity` | number | - |
| Sold out, paused | eventDetails.ts:801 | partial | `tickets[].status` | yes | `is_sold_out` only; "paused" has no column (not verified) | keep | low |
| Category start time or batch dates | EventTickets.tsx:192 | no | none | no | `start_time`, `session_starts_on/ends_on` | time; date range | high |
| Cut-off per category | EventPage.tsx:136 | no | none | no | `cutoff_minutes` | duration | high |
| Timed or not | EventTickets.tsx:248 | no | none | no | `is_timed` [0026] | select | low |
| Gender | EventTickets.tsx:172 | no | none | no | `gender` | select | med |
| Age min and max | EventTickets.tsx:173 | yes | `tickets[].minAge/maxAge` | yes | `min_age`, `max_age` [0023] | number | - |
| Age counted as on | EventSections.tsx:390 | no | none | no | `age_as_on_date` [0023] | date | low |
| Includes per category | EventTickets.tsx:266 | no | none | no | `includes` [0022] | chip multi-select (vocab.tsx) plus custom | high |
| Excludes | EventSections.tsx:132 | no | none | no | `excludes` [0026] | chip multi-select | med |
| Required documents | EventSections.tsx:424 | partial (global toggle only) | `idProof` | yes | `required_documents` [0023] | per-category chips | med |
| Qualifying standard | EventSections.tsx:408 | no | none | no | `qualifying_standard` [0023] | text | low |
| Team size, composition | EventTickets.tsx:165 | no | none | no | `team_size_min/max`, `team_composition` | two numbers plus text | med |
| Eligibility notes | EventSections.tsx:372 | no | none | no | `eligibility_notes` [0023] | textarea | low |
| Deposit and balance due | EventTickets.tsx:203 | no | none | no | `deposit_inr`, `balance_due_days` [0026] | two numbers | low |
| Category sales end | eventDetails.ts:826 | no | none | no | `sales_end_at` [0022] | date | low |
| Max tickets per order | eventDetails.ts:979 | no | none | no | `max_tickets_per_order` [0022] | number | low |
| Ticketing mode (platform or external) | EventPage.tsx:83-98 | no | none | no | `ticketing_mode` [0022] | radio | high |
| External registration URL | EventPage.tsx:89 | no | none | no | `registration_url` | url, shown when external | high |
| Tax mode and GST rate | eventDetails.ts:871 | partial | `gst` (boolean) | yes | `tax_mode`, `gst_rate` [0023] | select plus rate | med |
| Offers, group discounts | EventTickets.tsx:99 | no (coupons are a separate module) | none | separate | `event_offers` [0026]; `discount_value` vs `value` mismatch | repeater | med |
| Waitlist | not rendered | yes | `waitlist` | yes | `waitlist_enabled` [0023] | toggle; render on sold out | low |
| Fitness requirement | EventSections.tsx:418 | no | none | no | `fitness_requirement` [0026] | text | low |
| Mandatory gear | EventSections.tsx:440 | no | none | no | `mandatory_gear` [0026] | chips plus custom | med |
| Recommended gear | EventSections.tsx:446 | no | none | no | `recommended_gear` [0026] | chips plus custom | low |
| Amenities | EventSections.tsx:126 | no | none | no | `amenities` [0023] | chips (water, toilets, parking, bag drop) | med |
| Prizes and awards | EventSections.tsx:527 | no | none | no | `event_awards` [0026] | repeater: category, scope, positions, gender, cash, prize | med |

### 4d. Policies, safety, links, contacts, organiser

| Landing field | Read at | Captured | Form key | Demo | Backend | Recommended input | Pri |
|---|---|---|---|---|---|---|---|
| Refund policy | EventSections.tsx:591 | yes | `refundPolicy` | yes | `refund_policy` [0022] | textarea | - |
| Cancellation policy | EventSections.tsx:590 | yes | `cancelPolicy` | yes | `cancellation_policy` [0023] | textarea | - |
| Transfer policy | EventSections.tsx:592 | no | none (settings toggle `canTransfer` only) | partial | `transfer_policy` [0023] | textarea | med |
| Deferral policy | EventSections.tsx:593 | no | none | no | `deferral_policy` [0023] | textarea | low |
| Changes allowed until | EventSections.tsx:594 | no | none | no | `changes_allowed_until` [0026] | date | low |
| Waiver text | EventSections.tsx:613 | no here (separate Waivers module) | none | `waivers` in store (types.ts:205) | `waiver_text` [0023] | pick a waiver template | med |
| Terms and conditions | EventSections.tsx:618 | no | none | no | `terms_text` [0023] | textarea | low |
| Safety, medical support | EventSections.tsx:639 | no | none | no | `safety_info` [0023] | textarea | med |
| Women's safety | EventSections.tsx:640 | no | none | no | `women_safety` [0026] | chips | low |
| FAQs | EventSections.tsx:698 | yes | `faqs` | yes | `event_faqs` | repeater | - |
| Documents and links | EventSections.tsx:729 | partial (`handbook` single URL, not mapped) | `handbook` | yes | `event_resources` [0026] | typed repeater: kind, label, URL or upload | med |
| Results link | EventSections.tsx:731 | yes | `resultsUrl` | yes | `results_url` [0016] | url | - |
| Certificate date | eventDetails.ts:1013, not rendered | yes | `certDate` | yes | `certificate_available_at` [0025] | keep; add a page line | low |
| Sponsors | EventSections.tsx:758 | no | none | no | `event_sponsors` | repeater: name, tier, logo upload, URL | med |
| Event social links (7 platforms) | EventPage.tsx:177; SocialLinks.tsx | no | none | no | event `instagram_url`..`strava_url` [0026] selected; `website_url` [0023] not selected | 7 URL inputs with brand icons | high |
| Hashtag | SocialLinks.tsx:67 | no | none | no | `hashtag` [0026] | text | low |
| WhatsApp contact | OrganizerCard.tsx:75 | no | none | no | `whatsapp_url` [0023] | phone or wa.me link | med |
| Contact email, phone | OrganizerCard.tsx:69-74 | yes (page ignores `supportEmail/supportPhone`) | `email`, `phone` | yes | `contact_email`, `contact_phone` [0023] | keep one pair, remove duplicate | med |
| Corporate and group enquiries | OrganizerCard.tsx:82 | no | none | no | `sponsorship_contact` [0026] | text | low |
| Organiser name | eventDetails.ts:858 | partial (page uses the `organizers` row) | `organiserName` | yes | `organizer_name`, join | prefill from profile | low |
| Organiser logo, verified, socials | OrganizerCard.tsx | no (organiser profile) | none | no | `organizers.*` [0013, 0026] | organiser profile page; existence not verified | med |
| Share image | page.tsx:23 | partial | `shareImage` | yes | `social_share_image_url` [0022] | upload, default to poster | low |
| Meta title, description, keywords, noindex, pixel | page.tsx:21-28 | form has them, page ignores | `metaTitle`, `metaDesc`, `keywords`, `noindex`, `pixelId` | yes | `seo_*`, `noindex`, `meta_pixel_id` (0031 draft) | wire into `generateMetadata` or drop | low |
| Custom tabs | not rendered | form has them | `tabs` | yes | `event_custom_tabs` (0031 draft) | add a renderer or drop | med |
| Reviews and ratings | Reviews.tsx | n/a (participants write them) | none | no | `event_reviews` | none needed | - |

## 5. Form fields the landing page never displays

Verified by grep over `app/events/[id]` and `components/event`.

- `eventType`: no public read; no backend column found (not verified).
- `endTime`: `end_time` is selected but not rendered.
- `mapUrl`, `directions`: the page builds its own Google Maps link (EventSections.tsx:661; `directionsUrl` eventDetails.ts:684).
- `handbook`: not mapped to `event_resources`, yet the form says "Participants see these on the event page" (EventForm.tsx:369).
- `newsUrl`, `reels`, `tabs`: no renderer.
- `supportPhone`, `supportEmail`: page reads `contact_*`.
- `waitlist`: `d.waitlist` is never rendered.
- `certDate`: `d.certificateAt` is never rendered.
- `metaTitle`, `metaDesc`, `keywords`, `noindex`, `pixelId`: `generateMetadata` (page.tsx:16-29) ignores them.
- `shareImage`: only useful if it reaches `social_share_image_url`; not verified.
- `preSurvey`, `postSurvey`, `referFriends`, `referReward`: not public by design (a referral line could be shown).
- `absorbFee`, `idProof`, `askTshirt/askDob/askGender/askCity/askEmergency`, `questions`: registration and checkout, correctly not on the landing page.
- `organiserName`: the page uses the organiser record instead.
- `capacity`, row-level `minAge`, `contact`, `registrations`, `revenue`: derived or private.

## 6. Top 15 gaps

1. Poster, banner and share-image upload: no upload exists; the hero is the poster.
2. Ticketing mode and external registration URL: decides the whole CTA (`EventPage.tsx:79-99`), no input.
3. Per-category detail: only name, price, spots, status, ages exist. Missing kind, distance, start time or batch dates, cut-off, includes, excludes, description, gender, team size, documents.
4. Early-bird price tiers: drive the "price rises on" strip and tier badge, no input.
5. Schedule and run-of-show: no input.
6. Gallery done properly: URLs only, needs uploads with caption, credit, edition year, cover flag.
7. Course map and GPX: core section for running, cycling, trek, no input.
8. Venue pincode and "how to reach" notes: missing; address is one line.
9. Social links (7 platforms plus hashtag): whole block empty for demo events; backend also does not select event `website_url`.
10. What's included per category and amenities: key conversion info, no input.
11. Sport format (`sport_details`) and trek itinerary: no input; `formatRegistry.ts` can drive the form.
12. Prizes and awards: no input.
13. Safety, mandatory gear, recommended gear, fitness requirement, women's safety: no input.
14. Badges: certified course, chip timing, timing partner, edition number, sanction reference: no input.
15. Documents (typed) and sponsors: `handbook` is not mapped to `event_resources`; sponsors have no input.

Also notable: difficulty, terrain, elevation, offers, transfer, deferral and terms policies, virtual flag, reporting time, kit collection datetime and flags.

## 7. Suggested next steps (not done)

1. Bridge the demo row to the landing page (or build the create-event endpoint). Cheapest: a "Preview as landing page" in `PreviewDialog` that maps the row to `RawEventDetails` and calls `normalizeDetails` (`lib/eventDetails.ts:899`).
2. Add form sections in this order: Media uploads, expanded Tickets, Schedule, Course, Venue details, Eligibility and gear, Safety, Social links, Prizes, Sponsors, Documents.
3. Backend fixes: select `banner_url` and event `website_url`; return offers as `value` or read `discount_value` on the page; confirm 0026 is applied before relying on `EVENT_DETAIL_COLUMNS`; render `waitlist` and `certificateAt` or remove them.
4. Remove or wire the dead form keys in section 5 so the form does not promise public visibility it does not deliver.
