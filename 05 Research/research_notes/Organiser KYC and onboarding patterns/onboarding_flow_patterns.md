# Organiser sign-up and onboarding flow patterns (marketplace sellers and event organisers), as of Dec 2026

## What 6-10 distinct patterns make onboarding feel modern rather than a long form?

### Takeaway
Modern flows cut the number of fields and decisions per screen, defer the heavy compliance step until money moves, make the first win (a live, shareable event page) arrive fast, and tie each step to a concrete payoff. Evidence is strong for fewer fields, progressive collection and staged checklists; evidence for "one question per screen" is mostly vendor case studies.

### Cited Findings
- Pattern 1, fewer fields beats fewer steps. Baymard's 2024 benchmark: average checkout has 5.1 steps and 11.3 fields, 17% of users abandoned due to complexity, and most sites need only about 8 fields. Baymard argues field count affects usability far more than step count. Tactics: one "Full Name" field, hide "Address Line 2" behind a link (30% of test participants stopped at it). Checkout context, not onboarding. — [Baymard](https://baymard.com/blog/checkout-flow-average-form-fields)
- Pattern 2, conversational one-question-per-screen. Typeform attributes its completion rates to the one-question format; its help pages give conflicting averages (47% older page, 57% newer page). Vendor case studies: Clay +70% completion on a one-question form; a community post reports a 12-field to 4-question switch roughly doubled lead conversion. No independent controlled onboarding study found. One source says benefit fades past about 12-14 questions and short forms (<5 fields) gain little. — [Typeform help](https://typeform.com/help/whats-the-average-completion-rate-of-a-typeform); [Typeform/Clay](https://www.typeform.com/blog/clay-boosts-form-completion-rates-by-70-with-typeform); [Typeform community](https://community.typeform.com/integrate-your-typeform-43/switching-from-a-12-field-form-to-a-4-question-typeform-doubled-our-client-s-lead-conversion-rate-18423); [Fillout](https://fillout.com/blog/one-question-at-a-time-form)
- Pattern 3, selection-first inputs and step grouping (Airbnb host flow). A UX teardown says the flow is mostly tap-to-select rather than free text, groups tasks into steps so setup feels achievable, and puts pricing near the end to reconnect hosts to the earnings motive. Teardown is member-gated; the page itself returned 403 to my fetch, so I relied on the search summary. — [UX Collective](https://uxdesign.cc/how-airbnb-attracted-close-to-a-million-new-hosts-in-2022-4a7811b24b3d)
- Pattern 4, earnings/value nudge beside the form. Chameleon's analysis of Airbnb: step list, progress bar, one primary "continue" action, and a corner tooltip with a location-based earnings estimate; first screen of a Lazyweb 9-screen flow (updated Jan 2026) estimates earnings from nights and nightly rate. — [Chameleon](https://www.chameleon.io/inspiration/airbnb-value-reminder); [Lazyweb](https://lazyweb.com/canvas/flows/airbnb/onboarding)
- Pattern 5, preview before publish. Airbnb's product updates describe a preview-before-listing screen, welcome message on completion, and "prepare for your first guest" follow-up guidance. Luma shows a live preview of the event page on the create screen while the user picks cover image and theme (40+ themes). — [Airbnb 2021 release](https://www.airbnb.co.uk/2021); [Luma help](https://help.luma.com/p/creating-an-event)
- Pattern 6, go live immediately, configure after. Luma: enter title, date, location, cover and theme, press create; event goes live and user lands on a management dashboard to add tickets, guests, emails. The help page does not mention templates, AI, or a draft workflow. — [Luma help](https://help.luma.com/p/creating-an-event)
- Pattern 7, progressive KYC. Stripe's seller-onboarding guide: ask individual vs business first, route to matching flow, collect payout details after identity is confirmed; provisional activation lets sellers transact before verification completes, with transaction caps or held payouts; segment low-risk sellers to simpler onboarding and ask for more as volume or risk rises; automate low-risk approvals. Stripe's requirements model exposes currently-due vs eventually-due items with enforcement limits expressed as time and/or amount thresholds (e.g. payouts paused if not provided by a threshold). — [Stripe resources](https://stripe.com/au/resources/more/reducing-seller-onboarding-friction); [Stripe requirements docs](https://docs.stripe.com/connect/required-verification-information)
- Pattern 8, personalise via one early question. Notion's first-run reportedly asks a use-case question (work/personal/school) and shows about 5 curated templates rather than the full library (secondary sources). Linear reportedly runs about 7 steps in about 60 seconds and delivers onboarding tasks as real issues; sources conflict on whether Linear shows a tour video. — [Appcues](https://www.appcues.com/blog/the-10-best-user-onboarding-experiences); [Candu](https://candu.ai/blog/how-notion-crafts-a-personalized-onboarding-experience-6-lessons-to-guide-new-users); [SaaSUI](https://saasui.design/blog/saas-onboarding-flows-that-actually-convert-2026)
- Pattern 9, unpublished-until-ready with a resumable dashboard. RunSignup's Race Wizard (6 or 7 steps depending on source) starts with name, short description, valid address; payment account is one of the most detailed steps and can be created, reused, or handed to a teammate via instructions; the race is not public or searchable until setup completes, and stays editable from the dashboard; onboarding team contacts new directors after first race. — [RunSignup get started](https://info.runsignup.com/2026/01/20/get-started-with-runsignup/); [RunSignup race wizard](https://info.runsignup.com/webinars_events/runsignup-101-race-wizard/); [RunSignup new RDs](https://info.runsignup.com/use-cases/new-race-directors-2-2/)
- Pattern 10, platform checklists. Shopify provides setup checklists to track progress; its stated philosophy is gradually introducing tasks with a defined goal and benefit (quote via userguiding.com, secondary). — [Shopify help](https://help.shopify.com/manual/intro-to-shopify/initial-setup/goals-checklist); [UserGuiding](https://userguiding.com/blog/shopify-onboarding)
- Pattern 11, AI-assisted drafting. Eventbrite (May 2023) lets organisers enter title, location, dates and AI drafts description, summary, images and fills event type/category/sub-category; company-reported 30% cut in creation and campaign time. Not found: any Posh feature that imports a flyer or link to autofill an event (Posh docs describe manual flyer upload). — [TechCrunch](https://techcrunch.com/2023/05/09/eventbrite-integrates-gpt-capabilites-into-platform-to-aid-the-event-planning-process/); [Eventbrite blog](https://www.eventbrite.com/blog/ai-tools-for-events/); [Posh support](https://support.posh.vip/en/articles/10723693-creating-a-new-event)
- Stripe's Express onboarding redesign (2019) added a progress bar, larger fields for mobile, more visible platform branding, inline validation, prompts to fix invalid addresses, WCAG accessibility, and localised flows; reported +5.3% average conversion and +17% for platform Qwick. Dated 2019. — [Stripe blog](https://stripe.com/ie/blog/connect-express-onboarding)
- Stripe says to collect bank details during onboarding; Express accepts prefilled country/capabilities which the user must still confirm. — [Stripe Express docs](https://docs.stripe.com/connect/express-accounts?locale=en-GB)
- Gumroad: only secondary sources; described as optimised for speed, with a 14-day first-product challenge acting as an onramp; one 2026 guide says do not start with sales-tax setup and keep the first product simple. — [Sacra](https://sacra.com/chat/h/96e83452-ce88-419c-a41e-52f0594a872c/); [Beehiiv guide](https://roo.beehiiv.com/p/how-to-sell-on-gumroad-for-beginners-2026)

### Inferences
- A shortlist of 8 patterns for GoAthletix: (1) one question per screen with large tap targets, (2) selection chips before free text, (3) AI "paste a link or upload a poster" prefill, (4) live preview pane, (5) go live first on an unpublished-until-ready draft, (6) progressive KYC at first payout or first ticket sale, (7) a persistent checklist with progress ring after first publish, (8) value nudge (projected revenue or registrations) beside the form.
- Because Baymard shows fields matter more than steps, splitting into several screens only helps if total fields drop; keep a field budget (about 8 required inputs before first publish).
- Hybrid is safer than pure one-question-per-screen: use it for the 3-4 identity/intent questions, then a single-page grouped form with live preview for event details.

### Gaps
- Calendly, Framer, Vercel, Substack and Gumroad official onboarding flows: no primary teardown found; not covered beyond secondary mentions.
- Posh and Let's Do This organiser onboarding specifics (Let's Do This returned nothing): not found.
- No independent A/B data for one-question-per-screen in organiser onboarding; Typeform/Clay figures are vendor-published.
- Luma AI-assisted creation or templates: Luma's help page does not mention any; unverified whether newer features exist.

## Which exact steps, in which order, should a sports-event organiser onboarding use (5-7 screens, purpose of each)?

### Takeaway
Proposed 6-screen flow: intent and sport, event basics (with AI prefill from a link or poster), distances/ticket types from a sport template, live-preview page polish, publish and share, then a checklist that triggers KYC only when payout or first paid sale is near. This is a synthesis from the cited patterns, not a copy of any single product.

### Cited Findings
- Evidence for ordering: Stripe advises routing individual vs business first and collecting payout details after identity is confirmed. — [Stripe resources](https://stripe.com/au/resources/more/reducing-seller-onboarding-friction)
- Evidence for deferring verification: provisional activation with caps or held payouts is a documented Stripe pattern; requirements have time/amount thresholds. — [Stripe resources](https://stripe.com/au/resources/more/reducing-seller-onboarding-friction); [Stripe requirements docs](https://docs.stripe.com/connect/required-verification-information)
- RunSignup keeps a race private until setup is complete, allows delegating payment setup to a teammate, and starts with name/description/address. — [RunSignup](https://info.runsignup.com/webinars_events/runsignup-101-race-wizard/)
- Luma puts cover/theme choice with a live preview on the creation screen, goes live on create, then sends the user to a dashboard for tickets and guests. — [Luma help](https://help.luma.com/p/creating-an-event)
- Airbnb leaves pricing late and shows an earnings estimate early. — [Chameleon](https://www.chameleon.io/inspiration/airbnb-value-reminder)
- Eventbrite AI generates description and category from title/location/date. — [Eventbrite blog](https://www.eventbrite.com/blog/ai-tools-for-events/)
- Notion limits choice by asking a use-case question then showing about 5 templates. — [Candu](https://candu.ai/blog/how-notion-crafts-a-personalized-onboarding-experience-6-lessons-to-guide-new-users)

### Inferences
Proposed flow (minutes estimates are design targets, not measured):
0. Account creation (before screen 1): email or Google/Apple one-tap, plus phone or magic link; no password-first, no KYC. Purpose: lowest-friction identity, keep promise "your first event live in about 5 minutes".
1. "What are you organising?" (about 15 s). Choose sport chips (run, ride, swim, triathlon, other) and event kind (race, club run, charity, series), plus organiser type (individual, club, company) which also pre-routes later KYC (individual vs business). Purpose: personalise templates and copy; capture KYC route early without asking identity.
2. "Start from what you have" (about 30 s). Three tiles: paste a link (existing event page or Facebook/Strava/Instagram), upload a poster or flyer, or start from a sport template. AI extracts name, date, venue, distances, price and description into a draft; user edits. Purpose: time-to-value and fewer fields. Show extracted fields with confidence cues and "edit" affordance; never auto-publish.
3. "Date, place, distances" (about 60 s). One question per screen on mobile (when, where with map pin, which distances), grouped on desktop. Sport template pre-fills distances (e.g. 5K/10K/half), capacity, age categories, typical price bands; show a projected-registrations or revenue nudge as a hint, clearly labelled estimate. Purpose: the minimum data for a bookable event.
4. "Make it yours" with live preview (about 60 s). Cover image or poster crop, accent and short description (AI draft button), preview of the public page beside the form (stacked above/below on mobile). Purpose: pride and ownership; visible output.
5. "Preview and publish" (about 20 s). Full-page preview, readiness summary ("Ready to publish; payouts need setting up before you can receive money"), choose Publish now or Save draft; celebratory moment, share sheet (copy link, WhatsApp, QR, Instagram story card). Purpose: the first win and distribution.
6. "Get paid" checklist (after publish, non-blocking). Progress ring with items: add payout account (Stripe-hosted or embedded onboarding, opens when first paid ticket is about to be sold or user taps), add co-organiser/teammate, add race-day info, set refund policy, share event. Purpose: progressive KYC at the moment of motivation, with a clear reason ("so we can pay you the XX in registrations").
- Design rule: collect payout/KYC when money moves; consider provisional sales with a cap or held payouts per Stripe's pattern (a risk/compliance decision for GoAthletix, not settled by sources).
- Resumability: autosave each answer to a draft record keyed to the account; "Continue where you left off" tile on dashboard and in a reminder email (RunSignup's unpublished-but-editable model supports this).
- Allow "send these instructions to a teammate" for payout setup, mirroring RunSignup.

### Gaps
- No source quantifies completion benefits of "5 minutes" framing; the time budgets are targets to test.
- Legal/regulatory KYC obligations for provisional sales in the GoAthletix market are outside these sources.
- Whether sports-specific templates measurably improve onboarding conversion: no data found.

## What micro-interactions and visual motifs fit a sports/running brand (teal #12B4A0, light backgrounds, no dark pages)?

### Takeaway
Sources support progress feedback, inline validation, preview, and celebration at milestones; sport-specific motifs below are design proposals. Accessibility sources require managed focus, step headings and aria-current for steppers.

### Cited Findings
- Progress bar/stepper orientation, larger mobile fields, inline validation and accessible markup were part of Stripe's Express redesign. — [Stripe blog](https://stripe.com/ie/blog/connect-express-onboarding)
- Chameleon notes progress bars help users visualise advancement, and a single primary action reduces decision fatigue. — [Chameleon](https://www.chameleon.io/inspiration/airbnb-value-reminder)
- W3C: for a known number of steps, a step indicator helps orientation; move focus to the next relevant element or a heading/container with tabindex="-1" on a new step. — [W3C WAI](https://w3.org/WAI/tutorials/forms/multi-page/)
- Mass.gov: do not rely on a progress indicator alone; use a heading such as "Mailing Address (Step 2 of 4)". — [Mass.gov](https://www.mass.gov/info-details/creating-html-forms-for-websites-and-applications)
- Toyota design system: mark current step with aria-current="step". — [Toyota DX playbook](https://dx-playbook.toyota-europe.com/cds/components/forms/stepper-pages/accessibility/)
- EZUD: advance sequence is update indicator, show new content, move focus; otherwise keyboard users are lost on hidden content. — [EZUD](https://ezud.com/accessible-multi-step-wizard-forms/)
- VA design system: single error moves focus to the field; multiple errors go to first errored field or an error summary. — [VA.gov](https://design.va.gov/templates/forms/accessibility-guidelines)
- Luma offers categorised themes (Minimal, Confetti, Pattern, Playful, Seasonal etc.) with live preview and colour customisation. — [Luma help](https://help.luma.com/p/creating-an-event)
- Anti-patterns: long forms (Baymard: 17% abandoned for complexity in 2024; 26% in a 2019 summary, different years, do not treat as a trend); extra or duplicate fields; also, Typeform-style splitting past about 12-14 questions reportedly hurts. — [Baymard](https://baymard.com/blog/checkout-flow-average-form-fields); [Baymard 2019 summary via Amazon Pay](https://pay.amazon.com/blog/the-baymard-report-series-too-many-fields-too-little-time)
- Reduced motion: WCAG 2.3.3 Animation from Interactions (AAA) and the `prefers-reduced-motion` query are the standard handling; this came from my own knowledge plus a secondary directory, not a primary source found in search; verify against the WCAG text. — [skills directory result](https://skillselion.com/skills/asyrafhussin/agent-skills/web-design-guidelines)

### Inferences
Micro-interactions for framer-motion (all gated by `useReducedMotion`; fall back to instant fades):
- Step transition: horizontal slide of 24-40 px with 200-280 ms ease-out, shared layout for the progress track; new step heading receives focus.
- Progress as a "track": a thin teal line with a runner dot that advances per step (a 5K-course-line motif), plus text "Step 3 of 6" (not colour alone).
- Checklist progress ring: SVG stroke-dashoffset animation in #12B4A0 on light track; announce changes via `aria-live="polite"`; tick draws itself on completion.
- Chips for sport and distance: pressed state scale 0.97, selected state teal fill with check icon (not colour alone).
- Distance picker: tap chips 5K / 10K / Half / Marathon / Custom; selected distances stack as "bib" cards.
- Bib-number motif: registration confirmation and preview shown as a race bib or ticket with notches; the event title printed like a bib.
- Finish-line moment at publish: confetti burst in teal plus a white and a warm accent (e.g. amber), or a ribbon sweeping across the preview; keep to 1-2 s, skippable, and a static banner for reduced motion.
- Live preview: crossfade text changes, 150 ms; skeleton on AI prefill with fields filling in sequentially ("reading your poster..." status) and a "Review" highlight on AI-filled fields.
- Save status: small "Draft saved just now" with a subtle check; "Continue where you left off" card.
- Trust cues: payout wording near the KYC prompt ("handled by Stripe", lock icon, why-we-ask line, estimated time "about 3 minutes"), organiser count or events-hosted counter, visible refund/payout policy. (Stripe doc says nothing about trust cues; this is an inference.)
- Copywriting tone: second person, active, short; sport-flavoured but plain (e.g. "Set your start line", "Almost at the finish", "Your event is live. Share it."), avoid jargon like "KYC"; use "Verify so we can pay you".
- Palette: white and very light grey backgrounds, teal #12B4A0 for primary actions and progress, check text contrast (teal on white is likely below 4.5:1 for small text; use a darker teal for text/links or dark text on teal buttons). This contrast point is my inference; verify with a contrast checker.
- Accessibility checklist: headings per step with "Step X of Y", aria-current="step", labels not placeholders, error summary with focus management, touch targets of at least 44 px, keyboard-operable chips, no motion-only meaning, confetti disabled under reduced motion.
- Mobile-first: one thumb-reachable primary button fixed at bottom, large inputs (Stripe cites larger fields), native date/time and camera upload, autosave on blur, preview opens as bottom sheet.

### Gaps
- No primary source for sport-brand-specific motion conventions; the running motifs are design proposals.
- No cited data on whether celebration animations improve retention or conversion.
- Dribbble/Behance/Awwwards case studies and Mobbin/Page Flows teardowns were not retrieved (not reachable via these searches); visual references to be gathered manually.
- Linear and Notion onboarding details come from secondary sources and partly conflict (tour video vs none).
