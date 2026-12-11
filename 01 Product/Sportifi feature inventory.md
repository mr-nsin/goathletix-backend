# Sportifi India — feature inventory

Collected 2026-12-11, read-only, from a signed-in organiser account on sportifiindia.com (one test event, "Marathon Jaipur", no registrations, KYC pending). Nothing was submitted or changed.

**Sources:** organiser cockpit and every sidebar module, the event editor (10 sections), event Settings / Fees / BIB-designer screens, public `/features`, `/services/bib-expo`, `/verify`, `/runner`, the public event page, and the sign-in / sign-up / KYC / profile pages from the earlier pass.

**Limits of this inventory**
- Modules that were empty or still loading show what the screen offers, not how it behaves with data.
- Locked add-ons (greyed in the sidebar): Virtual Runs, Photo Management, TapTime, Sportifi Track, BIB Expo. Only BIB Expo's marketing page was readable.
- Not read: Course Builder (blank), Questions (stuck loading), Pro Services, Winner Verification, Reports, Traffic, the Ops checklist, Google Search Console detail. Treated as unknown.
- The coach, pacer, motivator, influencer and volunteer dashboards were not opened. Sportifi runs those as application forms (`/f/…`), noted below.
- "Our status" is judged from the routes that exist in `goathletix-frontend/src/app` on this date. It says a page exists, not that it is complete.

---

## 1. Account, roles and onboarding

| Feature | What Sportifi does | Our status |
| --- | --- | --- |
| Sign-up | One form: Runner / Organizer toggle, name, email, phone, password (min 6) | Partial: email-code sign-up exists; no phone, no role toggle |
| Sign-in | Role tabs (Runner, Pacer, Coach, Motivator, Influencer, Volunteer) plus separate Organiser login; remember me; forgot password | Partial: email-code only; separate organiser sign-in with `next` redirect |
| Organiser state | APPROVED immediately; KYC · PENDING badge; "5-minute launch" shortcut | Not built |
| Business verification | 8-step checklist: identity, address, PAN + photo, AI PAN read, bank, ₹1 penny-drop, optional GST, admin approval | Built (demo): "Path to verified" checklist; no AI read, no penny-drop |
| Organiser public profile | URL slug, tagline, about, established, location, contact, WhatsApp, 4 socials, logo, cover, gallery, stat overrides | Not built |
| Other roles | Pacer, coach, motivator, influencer, volunteer, vendor, sponsor: each is an application form at `/f/<slug>` | Partial: coach and seller portals exist; others not |
| Consent | Cookie banner (Accept all / Essential only / Customize), DPDPA export and delete rights | Not built |

## 2. Event creation and editing (10 sections)

| # | Section | Fields and options | Our status |
| --- | --- | --- | --- |
| 1 | Event basics | Name, type, primary category, public/private visibility, start/end, physical venue + map URL, three cover images (desktop, mobile, social share), short and full description, AI writing helper, public URL slug | Partial: `organiser/events/new` exists, depth unchecked |
| 2 | Registration and tickets | Open/close dates, ancillary dates (BIB expo open/close, certificate available), multiple tickets with price, capacity, status (available / halted / sold out), age limits, deliverables, absorb-fees toggle, require ID proof, 18% GST toggle | Partial |
| 3 | Contact | Organiser name, phone, email | Partial |
| 4 | Participant form | Locked: name, phone, email. Toggles: T-shirt size, gender, city, emergency contact. Templates (running defaults, demographics, waiver). Unlimited custom fields with drag reorder; up to 3 quick questions | Partial |
| 5 | Media and tabs | Gallery, YouTube, Instagram reels, fully custom event-page tabs | Built (demo) in the editor; not yet shown on the public event page |
| 6 | Advanced | Refund policy, cancellation policy, directions, race handbook URL, news URL, results URL, waiting list | Built (demo) |
| 7 | Ask-a-Question AI | Multilingual marshal chatbot, manual FAQ first, extra notes, support phone/email, 10 questions per visitor | Partial: FAQ and support contact built; no chatbot (out of scope) |
| 8 | SEO and discovery | Meta title/description, share image, keywords, noindex, Meta Pixel ID, JSON-LD | Built (demo), no JSON-LD |
| 9 | Surveys | Pre-event expectations and post-event feedback, public links, automated sends | Partial: questions and toggles built; no public links or sends |
| 10 | Referral reward goal | e.g. "3 friends register, get 100% refund", auto-refund | Built (demo) setting; no refund logic |
| — | Live preview, save draft, clone event, delete (30-day recycle bin) | | Not built |

## 3. Per-event settings (modal)

| Group | Toggles | Our status |
| --- | --- | --- |
| Registration control | Registration open, remaining-tickets counter, buyer details only, application-based (approve before payment), restricted (invite only) | Built (demo) |
| Attendee rights | Edit details, ticket transfer, cancellation, refund on cancellation | Built (demo) |
| Organiser tools | Offline registration, bulk upload, coupons | Built (demo) |
| Notification channels | Email, SMS, WhatsApp | Built (demo) |
| On-spot registration | Unique link + QR for race day, same form and checkout | Placeholder only |
| Fees and add-ons | Platform fee 7%, GST 18% on fees, custom fees (late surcharge, delivery), opt-in add-ons and bundles, absorb-fees | Built (demo) |

## 4. Runner experience

| Feature | What Sportifi does | Our status |
| --- | --- | --- |
| Public event page | Hero, about, categories, price, countdown, organiser card, Razorpay trust strip, share poster (AI generated), ask the organiser | Partial: `events/[id]` exists |
| Checkout | 3-minute mobile flow, guest checkout, corporate bulk links, coupons | Partial: `events/[id]/checkout` exists |
| Race Pass (`/verify`) | OTP by SMS or email, 15-language country codes, Hindi toggle; shows pass, handbook, news, results, requests, feedback box | Not built |
| Change requests | Runner asks to change name, category, T-shirt; organiser approves or rejects | Not built |
| Cancellations and refunds | Request cancel; rule-based window; one-click refund | Not built |
| Find ticket | Enter registration ID | Not built |
| Referral and share codes | Auto share code after paid registration | Not built |
| Waiver | Public e-sign page, mobile OTP, QR poster for expo | Not built |
| Certificates | Auto finisher and participation certificates with timing and photo | Not built |
| Cities and discovery | `/cities`, `/events`, featured races, blog | Partial: locations, sports pages exist |

## 5. Organiser operations

| Module | What it does | Our status |
| --- | --- | --- |
| Cockpit | Registrations, revenue, active events, pending payout, 14-day trend, attention alerts (e.g. police permit missing) | Partial: `organiser` dashboard |
| Events list | Status, regs, revenue, announcements used (0 of 3), Edit / Settings / BIB / Ops / Fees / Clone / Delete | Partial |
| Participants | Filters (status, category, source, date), ADD DATA (manual, bulk CSV, master import), GET DATA (export), announcement, trash tab, BIB assigned | Partial: `organiser/registrations` |
| Runner Hub | Upload any platform's master file, event updates, race-day checklist, correction requests | Not built |
| Task manager | Pre-event, race-day, post-event checklists, 12 tasks per event | Not built |
| War Room | Live map: stations (water, medic, turn, marshal, timing, start, finish), GPX import, route draw, weather, low-supply alerts by SMS/WhatsApp, spam review, corrections, recovered payments | Not built |
| BIB designer | Templates, colours, logo, sponsor strip, number style and size, print size 200×150 mm, sample data | Not built |
| BIB Expo (paid) | Volunteer web app, QR scan, photo evidence, multi-station, offline sync, uncollected report | Not built |
| Add-on services | Upsell items by personal link via WhatsApp, SMS, email; OTP public link; CSV import; reminders | Not built |
| Lucky draw | Free promotional draw, public entry page, live draw, fairness log | Not built |
| Winner verification | Listed; contents not read | Unknown |
| Waivers | Edit text with placeholders, signed log, CSV, coverage % | Not built |
| Certificates | Template per event, campaigns for non-race certificates | Not built |
| Ticket design | Race Entry Pass PDF: 8 templates, section order, theme, watermark, field picker, race kit, instructions, sponsors, emergency contacts | Not built |
| Branding (white label) | Logo, dark logo, favicon, accent colour, brand name, tagline, "Powered by" strip | Not built |
| Forms | Volunteer, sponsor, feedback form builder at `/f/<slug>` | Not built |
| Feedback and insights | Pre/post survey results, finishers heard, rating, AI summary of text answers, suggestion box | Not built |
| Recycle bin | Deleted events kept 30 days | Not built |
| Locked modules | Virtual Runs, Photo Management, TapTime (timing), Sportifi Track | Not built |

## 6. Growth and marketing

| Module | What it does | Our status |
| --- | --- | --- |
| Coupons | Code or auto-applied; % or ₹; capped usage; per category; group and corporate | Not built |
| Referrals | Engine rules, presets ("Launch weekend boost", "Steady growth"), sharers, redemptions, credit issued | Not built |
| Affiliates | Unlimited tracking links for clubs and influencers; clicks, regs, revenue, commission, export | Not built |
| Campaigns | UTM short links `/r/{code}`, attributed registrations | Not built |
| Social kit | Runner poster generator with per-event frames and selfie | Not built |
| Communicate | Retargeting reminders for unfinished registrations; announcement broadcast; email, SMS, WhatsApp; variables; delivery log | Not built |
| Notification log | Every SMS, email, WhatsApp attempt, 90-day retention, status and error | Not built |
| Traffic | Event traffic analytics (screen did not load) | Unknown |
| Google Search | Search Console connect | Not built |
| Website integration | Embed/integration (not read) | Unknown |

## 7. Money, reports, trust, integrations

| Module | What it does | Our status |
| --- | --- | --- |
| Settlements | Gross, fees + GST, net, available to withdraw; request payout; payout history, CSV, PDF | Partial: `organiser/payouts` |
| Financial summary | Runner GST collected, monthly tax statement Excel for the CA (back to July 2025) | Not built |
| Reports | Listed; contents not read | Unknown |
| API keys | Scoped keys (events, participants, tickets, payments, coupons, check-in, results, certificates, webhooks) | Not built |
| Integrations | Import from Townscript and generic CSV, tagged by source | Not built |
| Audit log | Every mutation with actor, IP, device; suspicious-login alerts | Not built |
| Master playbook | In-app guide per module (most pages still "coming soon") | Not built |
| Services (sold) | Timing (RFID + BIB crew), BIB expo crew, e-certificates | Not applicable |

---

## What this means for sign-up and the wizards

Fields in sections 1–4 and the KYC list are what organiser onboarding must eventually collect. They are not all needed on day one:

| Stage | Collect | Needed by |
| --- | --- | --- |
| Account | Name, email, phone, password or code, role | Everything |
| First event | Event basics, one ticket, contact, participant form | Creating a draft |
| Publish a free event | Contact details only. No PAN, no review. Decided 2026-12-11; matches Sportifi, where a free event is live on an account with KYC pending | Going live |
| Paid events and payouts | Legal name, PAN + photo, address, bank, penny-drop, company details if company or trust, GST if registered | Settlements, GST invoices |
| Later | Public profile, branding, waiver, ticket design, certificates | Optional modules |

## Open points for the owner

1. ~~Free events publishing without KYC~~ decided 2026-12-11: yes, contact details only. Still untested on Sportifi: whether a *paid* event can publish before KYC (we keep the gate).
2. Which modules are in scope for the first release. Sportifi has about 35; the minimum for paid events is sections 1–3, coupons, participants, settlements and KYC.
3. Whether payments use Razorpay (as Sportifi does) and who sends SMS and WhatsApp.
4. Whether sections 5 and 6 (operations, growth) are phase 2.
