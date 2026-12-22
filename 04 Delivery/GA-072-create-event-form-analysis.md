---
type: delivery
status: implemented-pending-review
tags: [ga-072, organiser, event-form, sport-profile]
created: 2026-12-22
---

# GA-072 item 1: Create Event form analysis and sport profiles

Parent: [[GA-072-post-mvp-organiser-backlog]] item 1. Builds on [[GA-071-event-page-vs-create-form-audit]]. Sport list: ADR-006 two-axis taxonomy plus the 22 labels the live form offers (`LIVE_SPORT_OPTIONS`).

## What was there

`/organiser/events/new` renders `EventForm` (`src/components/portal/EventForm.tsx`) through `LiveSwitch`. The same component is the Edit page. In the default (non-guided) mode it put about 30 cards on one page (About, Media, When, Where, Registration, Tickets, Early-bird, Schedule, Course, Venue, Included, Sport format, Safety, Prizes, Badges, Social, Sponsors, Documents, Participant form, Event day, Contact, Policies, plus FAQ/SEO/survey extras), most of them optional and many sport-specific.

## What the API actually requires (CreateEventDto, `src/organiser/dto/event.dto.ts`)

`event_name` (2-160), `sport_type` (enum), `start_date`, `city`, `state`, `venue`, and `categories` with at least one ticket type (`label`, `price_inr`). Everything else is optional. Publishing adds checks in the form (description of 20+ characters, a registration link for external events, spots for platform tickets) and server-side readiness (free events: contact details only, no PAN; paid: approved account).

## Field table

| Field or section | Needed by API | Applies to | Decision |
| --- | --- | --- | --- |
| Sport | yes (draft) | all | Essentials |
| Event name | yes | all | Essentials |
| Start date | yes | all | Essentials |
| Start and end time | no | all (base field per GA-072) | Essentials |
| City, state, venue | yes | all | Essentials |
| Cover image | no | all (base field per GA-072) | Essentials, optional, stock picture if skipped |
| First ticket: name, free or paid, price, spots | yes (one ticket) | all | Essentials; free needs no PAN |
| Event type (79 types), visibility, short description | no | all | More details |
| Full description | publish only | all | More details, hint says it is needed to publish |
| Banner, share image, gallery | no | all | More details |
| End date, registration open and close, certificate date | no | all | More details |
| Kit collection dates | no | mass-participation: running, cycling, triathlon, athletics, swim, outdoor | More details for those sports; later for the rest |
| Address, map link | no | all | More details |
| Registration mode (platform, external, none) | no | all | More details, defaults to platform |
| More ticket types, early-bird, categories, age and gender limits | no | all | More details |
| Course and route (distance, elevation, terrain, GPX, aid stations) | no | endurance, swimming (open water), outdoor | Under the essentials, expanded, for those sports; More details otherwise (shown as venue layout) |
| Sport format (surface, pacers, ball, match format, draw size, rounds, boards) | no | every sport has its own block | Under the essentials for athletics, swimming, racquet, team, combat, fitness, skill, mind, outdoor; More details for endurance |
| Weight classes, belt levels | no | combat only | Part of the combat format block, so only combat shows it |
| Team entry: team size min and max | no | team sports (racquet doubles via ticket editor) | Under the essentials for team sports; ticket editor otherwise |
| Rules, safety, gear, medical | no | endurance, swimming, outdoor, combat | Under the essentials for those; More details otherwise |
| Badges and timing (chip timing, certified course) | no | endurance, athletics | More details for those; later for the rest |
| Schedule, venue and travel, inclusions, prizes | no | all | More details |
| Contact, refund and cancellation policy, news link, waitlist | no | all | More details |
| Social links, sponsors, documents | no | all | Add later (Edit page) |
| Participant form questions, T-shirt, DOB, gender, city, emergency contact | no | all | Add later; defaults stay on (emergency contact off for mind sports) |
| Event-day stations | no | all | Add later |
| FAQs, search and sharing, videos, tabs, surveys, referral | no | all | Add later |
| Pool or lane count | not modelled | swimming | Not added: no field exists in the form or API; the swim format block has water body, wetsuit and safety cover |

## Auto-defaults and removals

- Nothing is removed from the API payload. Sections placed "later" keep their blank or default values and are saved exactly as before, so no data the backend needs is dropped.
- Defaults applied when a sport is picked: emergency contact switch (on, except mind sports); first ticket is renamed "Team entry" and marked as a team ticket for team sports, only while the ticket is still untouched.
- Guided mode (`?guided=1`, the welcome-panel flow) and the Edit page keep the full form unchanged.

## Sport profiles (`src/lib/organiser/sportProfiles.ts`)

Groups: endurance (running, cycling, triathlon), swim, athletics, racquet, team, combat, fitness, outdoor (trekking, adventure), skill (skating, gymnastics), mind. Each has a placement table (`sport`, `more`, `later`) for 25 sections, a block title and defaults. Covered by `sportProfiles.test.ts`.

## Preview

Laptop and wider: sticky phone frame beside the form showing the existing `EventCardPreview` (name, date, venue, price from, cover, spots), updating as the organiser types. Phone and tablet: a collapsible Preview panel under the form. The public home `EventCard` needs a full `CardModel` and page-scoped CSS, so the portal's existing card preview was reused rather than that component. The frame has a fixed height and scrolls inside, so it never grows.

## Open points

- A description is still needed to publish; it now sits in More details, and a publish error opens that group.
- Sport groups for sports outside the 22 labels fall back to "unknown": nothing sport-specific is shown and every optional section stays in More details.
- Whether to store the chosen profile (`sport_profile` jsonb) is deferred, as GA-072 says.
