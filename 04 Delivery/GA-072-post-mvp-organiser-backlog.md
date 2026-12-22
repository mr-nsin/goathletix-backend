---
type: task
status: in-progress
owner: organiser-dashboard
tags: [ga-072, organiser, event-form, communications, feedback]
created: 2026-12-22
---

# GA-072 — Post-MVP organiser backlog

Captures the owner's 2026-12-22 asks. These do not block the in-flight finishing
work (GA-071 WP11, cancellation decisions, bib transaction, API keys) and are
scheduled after that lands.

## Scope

1. **Shorter sport-aware Create Event form and better preview**
   - Group the form by relevance to the chosen sport so ski/fun-run events do
     not get asked about swim leg distance, bike cutoffs or saddle number.
   - Introduce a sport profile that drives which fields are shown, required,
     hidden or defaulted. Examples: a **running** profile asks distance in km
     and surface, a **cycling** profile asks distance plus elevation gain, a
     **triathlon** profile asks per-leg distances and cutoffs, a **training**
     profile asks capacity and recurring days only.
   - Preview updates live in a phone frame beside the form (desktop) and under
     the form (mobile).
   - Mandatory base fields stay for every sport: name, date, start/end times,
     venue address, cover image.
   - Out of scope: changing the backing `events` schema beyond adding a
     `sport_profile` jsonb column (deferred until a specific profile demands it).

2. **Ticket-confirmation layout styles**
   - A gallery of 3–4 confirmation-screen templates (vertical card, split, 
     pass-style, badge). One is the current default.
   - Chosen per event in event Settings → Booking confirmation (NOT Designs → Ticket,
     which is a locked screen). The participant's confirm screen renders the selected template.
   - Storage: `event_settings.confirmation_template` text with a CHECK of the
     allowed values.

3. **Platform communications tab per participant**
   - A tab on each participant's detail that shows every message sent to them
     via the platform: email, in-app notice, and WhatsApp (when enabled).
   - Columns: sent_at, channel, template, subject/first line, status (queued,
     sent, delivered, failed), resend action.
   - Backing table: `participant_messages` (id, event_id, ticket_id, channel,
     template_id, subject, body_preview, status, provider_message_id, sent_at,
     sent_by). RLS on, no public policies.
   - Event-wide Communicate screen gains a "Sent" tab that groups by
     template/campaign.

4. **WhatsApp template configurator with a phone preview**
   - Screen: Communicate → WhatsApp templates (NOT under Designs, which is locked).
   - Editor on the left (header text, body with {{placeholders}}, footer, two
     quick-reply buttons), a phone mock on the right rendering the result as
     a native WhatsApp message.
   - Variables resolved against the event + ticket (event.name, event.date,
     ticket.attendee_name, ticket.bib). Save stores to `whatsapp_templates`
     (organizer_id, name, body, header, footer, buttons jsonb, status).
   - Approval / BSP sync is deferred (needs a provider).

5. **Improve event information page design**
   - Capture the critique in a child note before changing anything.
   - Candidate improvements: shrink the hero height, group schedule/venue/rules
     into a left-sticky TOC + right content column on desktop; keep the
     register card sticky; reduce typographic whitespace at 1440.
   - Keep the lifecycle banner, cancellation reason, sport-neutral wording and
     the mobile-first dates rule.

6. **Post-purchase feedback modal**
   - After a successful registration the confirm screen shows a one-screen
     modal: "How was the booking? 1–5 stars + one short line." Skip link
     "Explore more events →".
   - Backing: `booking_feedbacks` (id, ticket_id, user_id?, rating 1-5,
     comment text, created_at). Unique on (ticket_id).
   - Shown once per ticket; `localStorage['ga.fb.<ticketId>']` suppresses on
     the browser side while the server upsert is the source of truth.

## Status 2026-12-22 — items 2 and 6 built (not committed)

- **Item 2 (confirmation styles):** four looks (Classic = the current screen, unchanged; Ticket pass; Compact; Celebration) in
  `goathletix-frontend/src/components/checkout/confirmation/`. Chosen in event Settings, section "Booking confirmation"
  (`ConfirmationPicker.tsx`, live and demo settings). Stored in `event_settings.confirmation_template`; exposed on
  `GET /events/:id/details` as `confirmation_template` and on the organiser settings GET/PUT as `confirmationTemplate`.
  The backend answers classic when the column is missing.
- **Item 6 (feedback):** inline card on the confirmation screen (not a modal, so nothing is covered or blocked), one per ticket,
  `POST /registrations/feedback` (public, throttled, 7-day window, answers `{saved:false}` if the table is missing),
  organiser read `GET organiser/:organizerId/events/:eventId/feedback` (events.read) shown as a "Booking feedback" card on the
  live event Overview tab.
- **SQL:** `supabase/pending/20261223000001_confirmation_and_feedback.sql`, NOT APPLIED.
- Rendered check: see activeContext.md 2026-12-22 block.

## Acceptance (per item)

Each item gets its own GA-072-<slug> child note with the field list, API
contract, SQL migration file and rendered-QA record. GA-072 itself lands when
every child is closed.

## Out of scope

- Payment provider.
- Email and WhatsApp BSP integration.
- File storage for logo upload.
- Overview, Certificates and Designs are locked screens: nothing in this task touches them.

## Dependencies

Child notes block on the four in-flight modules landing first:
cancellation decisions, bib transaction + KYC status, WP11 and platform.
