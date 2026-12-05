# Global event/race platforms: organiser verification, publishing and payout rules

Research date: 2026-12-03. Method note: Eventbrite support pages (support.eventbrite.com) returned HTTP 403 to direct fetch; Eventbrite facts below come from a search-tool summary of Eventbrite help-centre pages, not a direct read, and are flagged "(search summary)". Let's Do This help pages mostly 404/403'd. Posh, Strava, Active Network/Ironman: no usable primary sources found.

## (b)/(c) Can organisers publish before identity/payout verification? When is KYC triggered?

### Takeaway
Pattern splits in three. (1) Gate-before-sell: Luma, Partiful (comparator), Race Roster (gate before go-live) require payout/Stripe linkage before paid tickets can be priced/sold or event goes live. (2) Progressive: Eventbrite, RunSignup, Ticket Tailor, Humanitix let you build/sell and push hard checks to payout. (3) Evidence for Posh, Strava, Active/Ironman, Let's Do This timing is missing. Free events: no platform documented requires KYC for free events, but only Luma/Eventbrite wording is indirect.

### Cited Findings
- Luma: "Once you've linked your Stripe account, you can set up ticket prices for your event on the Registration tab" — paid pricing needs Stripe linked. The article does not address publishing, identity checks, country limits or Luma review. — [Luma: Creating a Paid Event](https://help.luma.com/p/creating-a-paid-event)
- Luma payouts schedule is managed in Stripe, not Luma; no mention of Luma-side holds, reserves or verification. — [Luma: Understanding Payouts](https://help.luma.com/p/understanding-payouts-and-event-proceeds)
- Race Roster: to go live, payment information section must be complete and the payment profile must have full approval; all seven required settings complete; no separate event-page review described, only payment-profile approval. So Race Roster blocks go-live until payment profile approved (paid and, as documented, any event). — [Race Roster: How to take an event live](https://help.raceroster.com/en-us/knowledge-base/how-to-take-an-event-live)
- Race Roster Stripe Connect profile (USD/CAD/AUD/NZD): Stripe emails a code to the financial admin, SMS-verifies phone, reviews submitted documents; all details must be completed in Stripe before profile is created/approved; "Stripe pending" status until finished; no timeline given. — [Race Roster: Stripe Connect payment profiles](https://help.raceroster.com/en-us/knowledge-base/setting-up-stripe-connect-payment-profiles-for-usd-cad-aud-and-nzd-payouts)
- RunSignup: payment account (Adyen merchant bank, no setup cost) verified before payouts; "Registration can't accept transactions until the bank approves the account"; bank review can take up to ~24 business hours (another RunSignup page says up to 48 hours/two business days). So paid registration cannot take payments until approval, but race page can be built meanwhile. — [RunSignup: Why is it taking so long to send my money](https://help.runsignup.com/support/solutions/articles/17000064134--why-is-it-taking-so-long-to-send-my-money-); 48h/two-day figure via search summary of [RunSignup help: Set up a Payment Account](https://help.runsignup.com/support/solutions/articles/17000063179) (not directly fetched)
- RunSignup underwriting triggers: first-time setup if info incomplete or card networks/banks need more; rising processing volume; periodic reviews even after years; account changes (new bank, ownership change). Documents: ID (driver's licence), bank statements, more for larger orgs; uploaded via secure link. Page does not say whether a race can go live before approval. — [RunSignup: Underwriting and Documentation Requirements](https://info.runsignup.com/?p=35750); [RunSignup: Got a request to verify your payment account](https://info.runsignup.com/2026/05/06/verify/) (no deadline or consequence stated)
- Eventbrite (search summary): KYC info collected by Eventbrite and checked by Stripe before releasing payouts; Stripe may request government photo ID; each verification document usable once; US taxpayer info required above $600 gross ticket sales, payouts held without it. Pages indicate verification gates payouts, not event creation. — Eventbrite help: [Verify your financial information through Stripe](https://www.eventbrite.com/help/en-us/articles/856831/) (direct fetch blocked; summary only)
- Ticket Tailor: each box office connects to one Stripe account; new Stripe/Square/PayPal accounts may trigger extra verification requests, and slow replies can lead to holds on funds; offline payment option lets customers reserve before online payouts ready. Does not state whether sales can start before verification finishes. — [Ticket Tailor: How to get paid for your tickets](https://help.tickettailor.com/en/articles/6176560-how-to-get-paid-for-your-tickets) (search summary)
- Humanitix: default Humanitix gateway (AUD, NZD, USD, GBP) needs no separate application; Stripe required for other currencies and sales go straight to organiser's Stripe. Humanitix says no application or approval needed to use its gateway. — [Humanitix: When will my event be paid out](https://help.humanitix.com/en/articles/8889219-when-will-my-event-be-paid-out); no-approval wording via search summary of Humanitix help (exact article not confirmed)
- Let's Do This: signing up and setting up an event creates a Stripe account that receives participant payments; funds pass through an LDT holding account, then to Stripe after "necessary checks", where Stripe performs additional checks including AML. Info needed: company number (or sole trader), VAT number, business address, bank details; non-profits register as "unincorporated association". — [Let's Do This: Setting up Stripe](https://intercom.help/ldt-partner-help/en/articles/5219881-setting-up-stripe) and [LDT: How does payment work](https://intercom.help/ldt-partner-help/en/articles/5677204-how-does-payment-work) (search summaries; both URLs returned 404 on direct fetch; treat as unverified)
- Comparator (not requested but informative): Partiful guests "can't buy tickets until you connect a payout account via Stripe"; while Stripe checks details you cannot create ticket types. — [Partiful help](https://help.partiful.com/hc/en-us/articles/49439114755611-Do-I-need-to-connect-a-bank-account-before-I-can-sell-tickets)

### Inferences
- Strictest pre-sale gate: Race Roster (profile approval before go-live), Luma and Partiful (Stripe before ticket pricing). Most progressive: Eventbrite and Humanitix (checks mainly at payout); RunSignup is hybrid (build freely, cannot take payments until bank approval, typically within 1-2 business days).
- Free events appear exempt from payment KYC on every platform that ties KYC to Stripe/payout, because there are no funds to pay out. Not explicitly stated by any source read.

### Gaps
- Posh: no Posh help-centre or terms pages found; cannot state account, publishing or KYC rules.
- Strava: no documentation of paid events/payouts found; search returned only a speculative third-party analysis. Treat Strava as not offering organiser ticketing/payouts (unverified).
- Active Network / ActiveWorks Endurance and Ironman registration: no payout, underwriting or publishing documentation found.
- Eventbrite: exact "publish before verify" wording not read first-hand (403).
- Let's Do This: whether Stripe is needed before listing goes live, and any partner application approval, not confirmed (the "partner applications" help article 404'd).
- Account creation requirements (question a): only partially covered: LDT business data (above), Race Roster financial-admin email + phone, RunSignup account owner/control person. Nothing for Luma, Humanitix, Ticket Tailor sign-up beyond standard registration; not researched.

## (d) Payout holds, reserves, first-payout delays

### Takeaway
Common mechanisms: post-event payout (Eventbrite first payout after event end; Humanitix 2-5 business days after event; Race Roster/RunSignup scheduled), rolling reserves (Eventbrite 20% net), and short new-account anti-fraud holds (RunSignup). Luma delegates entirely to Stripe.

### Cited Findings
- Eventbrite (search summary): new organisers' first payout is sent after the event ends; early/scheduled payouts need a prior paid event and prior payout to the same bank account; 20% of net sales held in reserve to cover refunds/chargebacks; all payouts reviewed and may be delayed, declined or blocked; Instant Payouts require a past paid event plus past payout, US only. — [Eventbrite: Delayed or missing payouts](https://www.eventbrite.co.uk/help/en-gb/articles/613631/delayed-or-missing-payouts/) (search summary; reserve duration not found)
- RunSignup: "Newly approved payment accounts have a short hold as an anti-fraud measure"; advises setting up well before registration opens (duration not stated). Check thresholds: mailed checks go out at balance of at least $1,000, or oldest transaction 90+ days; under $200 balance, once oldest transaction is 30+ days. Failed direct deposit resend: 2-3 banking days. — [RunSignup: Why is it taking so long](https://help.runsignup.com/support/solutions/articles/17000064134--why-is-it-taking-so-long-to-send-my-money-)
- Race Roster: new-to-platform events may get additional phone/email verification; event payment profile plus W9 must be submitted to remove a payment hold (search summary of [How to create a USD payment profile](https://help.raceroster.com/en-us/knowledge-base/how-to-create-a-usd-payment-profile), direct fetch 404'd, unverified). Terms of service: funds paid before the fifth business day after event end are advances held in trust, repayable within five business days on demand; Race Roster or payment provider may withhold to cover refunds, disputes, chargebacks, fraud allegations; withholding for suspected fraud/TOS/legal violation "may be temporary or permanent". — [Race Roster Organiser TOS (§4.2, §4.3(c))](https://raceroster.com/legal/tos-for-organizers)
- Humanitix: Humanitix-gateway sales are held until after the event; paid within 5 business days after event ends (due 2 business days after end; bank transfer adds 1-3 days); early payout by request, subject to approval, discouraged pre-event; organiser can delay or pause payouts. Page contradicts itself on sold-out events (says not paid out if sold out; also says automatic) — unreliable. — [Humanitix: When will my event be paid out](https://help.humanitix.com/en/articles/8889219-when-will-my-event-be-paid-out)
- Luma: payout timing governed by Stripe; recent sales appear in later payouts as funds settle; article covers no Luma holds/reserves. — [Luma: Understanding Payouts](https://help.luma.com/p/understanding-payouts-and-event-proceeds)
- Ticket Tailor: Stripe typically pays to bank 7 days after funds received (new accounts; per search summary); slow response to verification emails can cause holds. — [Ticket Tailor help](https://help.tickettailor.com/en/articles/6176560-how-to-get-paid-for-your-tickets) (search summary)

### Inferences
- Platforms that are merchant-of-record or funds-holder (Eventbrite, Humanitix gateway, Race Roster, RunSignup via Adyen) hold funds until after the event; direct-to-Stripe platforms (Luma, Ticket Tailor, Humanitix Stripe mode) leave holds to Stripe.

### Gaps
- Exact new-account hold duration for RunSignup and Eventbrite reserve release timing not found.
- Posh, Active/Ironman, Let's Do This payout hold terms not found. LDT payouts timing page (letsdothis.com/payments) returned 403.

## (e) Event review/moderation before going live

### Takeaway
No platform read documents a human pre-publication review of every event. Moderation is reactive (reports) plus payment-profile approval gates.

### Cited Findings
- Eventbrite community guidelines list "selling tickets to fake events" as fraud; users can "Report this event"; violating events are unpublished entirely; human review is required for most potential unpublish cases (search summary of [How Eventbrite moderates content](https://www.eventbrite.com.au/help/en-au/articles/571283/how-eventbrite-moderates-content/)); fraud violation may mean account suspension. Guidelines page itself does not describe pre-publication review or organiser verification — [Eventbrite Community Guidelines](https://www.eventbrite.com/l/community-guidelines/)
- Race Roster: no event-page review described; only payment-profile approval — [How to take an event live](https://help.raceroster.com/en-us/knowledge-base/how-to-take-an-event-live)
- Race Roster TOS: may cancel events, remove content, terminate accounts with or without notice; if an event is misrepresented may cancel it and all other listed events and refund registrants (§7.2, §15, §8.2). — [Race Roster Organiser TOS](https://raceroster.com/legal/tos-for-organizers)
- Humanitix: no event approval step found (summary says none for gateway; not confirmed).
- Comparator from another platform: Quicket reviews every submitted event within one working day — [Quicket](https://help.quicket.com/portal/kb/articles/how-long-until-my-event-goes-live) (shows manual review model exists; not in requested set).

### Gaps
- Luma, Ticket Tailor, Posh, Let's Do This, Active, Strava moderation processes not found. One 2024 BBB customer complaint claims Eventbrite lets unverified organisers take money — single anecdote, not policy.

## (f) Fraud prevention and buyer protection from fake events

### Takeaway
Main buyer protections found: funds held until after event (Humanitix, Eventbrite, Race Roster), reserves, chargeback liability on organiser, takedown on report, and KYC at Stripe/Adyen before payout. Documented buyer-refund guarantees found only for Let's Do This's Event Cancellation Scheme.

### Cited Findings
- Race Roster: chargebacks charged back to organiser; organiser indemnifies; Race Roster may require refund of payments upon fraud/misrepresentation or substantial complaints — [Race Roster Organiser TOS (§4.2)](https://raceroster.com/legal/tos-for-organizers)
- Eventbrite: fake-event ticketing prohibited; takedown plus possible suspension; 20% reserve; Stripe KYC; payouts reviewable/blockable (see above; search summaries).
- Humanitix: holding sales until after event for refunds/cancellations/postponements — [Humanitix payouts](https://help.humanitix.com/en/articles/8889219-when-will-my-event-be-paid-out)
- RunSignup: new-account anti-fraud hold; underwriting and periodic review under card network/bank rules — [RunSignup](https://help.runsignup.com/support/solutions/articles/17000064134--why-is-it-taking-so-long-to-send-my-money-), [underwriting](https://info.runsignup.com/?p=35750)
- Let's Do This: Event Cancellation Scheme covers customer refunds if event cancelled/postponed/abandoned; organiser must notify within 2 working days of awareness — [LDT cancellation scheme](https://intercom.help/ldt-partner-help/en/articles/11770241-event-cancellation-scheme) (appeared in search results; not fetched; details unverified). AML checks at Stripe stage (search summary above).

### Inferences
- For a new platform, the cheapest layered defence is: Stripe Connect KYC before payout, post-event settlement or reserve for first events, report-and-takedown, and chargeback liability on organiser.

### Gaps
- Luma, Posh, Ticket Tailor buyer-protection specifics, Eventbrite reserve duration, and any ID-verification of organiser identity beyond Stripe: not found.
