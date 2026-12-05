# Indian event/run ticketing platforms: organiser publishing rules and KYC (as of Dec 2026)

Coverage caveat: many help centres (Townscript Freshdesk) are login-walled to fetchers, and Insider, Meraevents, BookMyShow pages failed to load or had no organiser terms. Townscript lines come from search-result snippets of the official help pages, not full-page reads. Anything not listed is a gap, not a "no".

## (a) What organiser must provide to sign up; (b) KYC before publish free / publish paid / payouts

### Takeaway
Where evidence exists, KYC gates PAYOUTS (and sometimes paid ticket sales), not publishing of free events. No platform found requires KYC just to publish a free event. India Running's terms say KYC is mandatory and "may" apply before settlement; the exact publish-time gating is not stated in the terms.

### Cited Findings
- India Running (Organizer Terms, Part II): s2(e) "The Organizer shall undergo mandatory KYC verification in accordance with applicable laws"; s5(a) "Organizers' must complete mandatory KYC verification before requesting any payment settlement or clearance."; "The Platform shall not process settlements until KYC documentation is submitted and verified."; s2(b) "To register as an Organizer, you shall furnish such information and documents as may be required by the Platform", listing PAN and bank account details for settlement; s2(c) platform may request additional documents "at any time". Aadhaar, GST, cancelled cheque, signatory ID not named in the terms. — [India Running T&C](https://www.indiarunning.com/tnc) (footer link /tnc; the /terms-and-conditions path returned 404)
- India Running: terms do not state whether KYC is needed before publishing a free or paid event; they gate settlement. Organiser dashboard page (organiser.indiarunning.com) returned only a title, no content. — [India Running T&C](https://www.indiarunning.com/tnc); [organiser portal](https://organiser.indiarunning.com)
- India Running is "Powered by Fitpage". — [indiarunning.com footer](https://www.indiarunning.com)
- Townscript (India): default payment system requires KYC; quote: "For using Townscript's default payment system, an organizer would need to provide us some information that would help us complete their KYC verification... In this case, the KYC process will be done on Townscript and the information asked will be passed internally to Stripe." Bank details needed to send ticket revenue and "can be done before or after creating your event". Help article asks for "a valid ID proof like PAN or Aadhaar number and your bank account details". Per snippets, changing details triggers KYC resubmission. — [Townscript: why KYC](https://support.townscript.com/support/solutions/articles/1000283037-why-is-townscript-asking-for-kyc-details-and-how-is-it-important-); [payment setup](https://support.townscript.com/support/solutions/articles/1000283040-why-do-i-need-to-setup-payment-method-before-selling-tickets-); [add/update KYC](https://support.townscript.com/support/solutions/articles/1000156343-how-to-add-update-kyc-details-) (snippet-level only; pages login-walled)
- KonfHub: "KYC is required only for paid-events and is a one-time process." (payments page). KYC is only for organisers hosting events in India; one-time per organiser profile; Aadhaar e-verification via OTP to Aadhaar-linked mobile, 3 attempts; KYC and bank-account verification are both needed for settlements. Blog does not state whether KYC is needed to publish. — [KonfHub payments & settlements](https://konfhub.com/payments-settlements); [KonfHub KYC blog](https://blog.konfhub.com/konfhubs-secure-organizer-verification-kyc-made-easy)
- Explara: INR payouts are "based on our KYC (know your customer) process"; bank account must be provided. Required documents not listed on the help page. — [Explara help](https://www.explara.com/help/9/setup-manage-organization)
- Commudle (community platform, not a run platform): payouts via Razorpay; page mentions no KYC. — [Commudle paid ticketing](https://www.commudle.com/paid-ticketing)
- Zomato Events / "Zomato Live" merchant terms (District by Zomato lineage; not BookMyShow): KYC not addressed; terms reference a Merchant Enrolment Form; must hold licences. — [Eternal events policy](https://www.eternal.com/policies/events/)
- Paytm Insider: organiser bank details and supporting documents are collected at registration; GST dropdown in setup form. Per search summary only; Insider pages returned 502 on fetch. — [Insider list your events](https://insider.in/list-your-events) (unfetched)

### Inferences
- Common pattern: free event = no financial KYC (bank/ID only needed when money flows); paid = KYC before first payout (India Running, KonfHub, Explara) or before selling (Townscript default gateway).
- PAN + bank account is the minimum named by India Running and Townscript; Aadhaar is the sole named KYC doc at KonfHub.

### Gaps
- No platform page found stating KYC is required before publishing a FREE event. India Running's exact publish gating unverified.
- Sportifi Events: searched "Sportifi Events", "Sportifi" with running/ticketing; no such product found. Cannot be found/verified. (PES University has an unrelated campus event "Sportify".)
- Insider, BookMyShow/BookMyShow Live, Meraevents, Allevents India, Entryticket, Bhaago India, Yes Running, RaceDay: no organiser KYC/documents terms retrieved. Allevents organiser page ([allevents.in/organizer](https://allevents.in/organizer)) not fetched; Meraevents dev-site comparison page claims "Document-Free DIY Setup" (marketing, weak source, [Meraevents](https://devsite.meraevents.com/documentation/details/payments-transactions/how-to-make-a-payment-for-event-tickets)).
- Exact documents (GST, cancelled cheque, signatory ID) unverified for every platform.

## (c) Manual review / moderation before going live

### Takeaway
Only India Running (post-hoc right) and Zomato Events (pre-approval) have documented review rights; Townscript has compliance review that can request permissions.

### Cited Findings
- India Running s3(e): "The Platform reserves the right, at its sole discretion, to review, modify, or remove any Event listing", "without prior notice"; false or misleading representation can lead to suspension or delisting (s3(a)). No stated pre-publication approval. — [India Running T&C](https://www.indiarunning.com/tnc)
- Townscript: "Our compliance team may ask you for Event/Venue permission document and event day photographs in addition to the Bank and Tax details." — [Townscript KYC article](https://support.townscript.com/support/solutions/articles/1000283037-why-is-townscript-asking-for-kyc-details-and-how-is-it-important-) (snippet)
- Zomato Events cl. 2(aa): "the listing of the Event(s) is subject to Zomato's approval in accordance with its guidelines"; events must go live within 24 hours of signing. — [Eternal events policy](https://www.eternal.com/policies/events/)
- BookMyShow has said it is the organiser's or venue's decision to list/delist; BMS is a platform provider, not seller or promoter (press/site statements, not organiser terms). — [Outlook](https://www.outlookindia.com/national/bookmyshow-rejects-kunal-kamras-claims-says-it-is-organisers-decision-to-list-or-delist)

### Inferences
- A human gate is plausible at marketplaces (Zomato) but self-serve tools (KonfHub, Townscript) appear to publish immediately, with review triggered by risk or complaints; unverified.

### Gaps
- Turnaround for any manual event review: not found. KonfHub/Explara event approval: nothing found.

## (d) Settlement timing, fees, TDS/GST; verification turnaround

### Takeaway
Settlement is weekly (KonfHub, Insider) or T+2/T+3 working days (Commudle, Explara); India Running does not state a timeline and takes a high revenue share. TDS 194-O is documented only for Zomato.

### Cited Findings
- India Running s5(a): "pre-Event partial settlements" and "post-Event final settlement after deductions of agreed fees"; platform may retain "approximately 30%-50% ... at the sole discretion of Platform" of total event revenue; no payout days given; not liable for delays from "incomplete or pending KYC processes"; fees non-refundable on cancellation (s5(b), s6); TDS/GST not named, "The Organizer is solely responsible for calculation and deposit of applicable taxes". — [India Running T&C](https://www.indiarunning.com/tnc)
- Townscript: KYC verification takes 24-48 hours (search snippet quoting help). — [Townscript](https://support.townscript.com/support/solutions/articles/1000283037-why-is-townscript-asking-for-kyc-details-and-how-is-it-important-)
- KonfHub: settles every Thursday for the prior Monday-Sunday transactions; platform fee percentages not on page; organiser may absorb or pass on fees; GST invoicing available; no TDS mention; organiser pays GST to government; no KYC turnaround stated. — [KonfHub](https://konfhub.com/payments-settlements)
- Explara: KYC-done accounts paid every T+3 working days. — [Explara help](https://www.explara.com/help/9/setup-manage-organization)
- Commudle: payout T+2 bank working days after event; gateway 2% + GST, Commudle 1% + GST, Razorpay 0.25% + GST. — [Commudle](https://www.commudle.com/paid-ticketing)
- Insider: settled weekly; payouts usually the week after the event; tickets above Rs 499 attract GST (search summary, not read from page). — [Insider](https://insider.in/list-your-events)
- Meraevents FAQ: service charge 2% + gateway 1.99% (4.71% total, per search summary); payment advice has GST/TDS/TCS breakdown (comparison page). — [Meraevents FAQ](https://devsite.meraevents.com/faq); [Meraevents docs](https://devsite.meraevents.com/documentation/details/payments-transactions/how-to-make-a-payment-for-event-tickets)
- Zomato Events: TDS under s194-O on Gross Ticket Value (cl. 6.1(ii)); TCS under s52 CGST Act; GST on commission; commission refund of TDS on quarterly certificate; 45 days' notice for rate changes. — [Eternal events policy](https://www.eternal.com/policies/events/)
- Other Indian platforms (not requested but found): Tikkl payouts 1-7 business days after close; KIBI 10% on paid, free events no fee; Ticmint plans from Rs 249/month (search summaries only).

### Inferences
- Risk for GoAthletix: s194-O TDS (1% on gross for e-commerce operators) likely applies to any Indian platform that collects money; only Zomato documents it.

### Gaps
- India Running payout timeline, GST/TDS handling: not stated. Insider, BMS, Allevents, Entryticket fees/timelines not verified from primary pages.

## (e) Listing rules: prohibited events, permissions

### Takeaway
Platforms push permission responsibility to the organiser; Townscript can request venue/event permission; no police-permission rule found explicitly.

### Cited Findings
- India Running s5(c)-(d): organisers must ensure "all required permissions, safety arrangements" and "obtaining all required permits" with compliance with "traffic, sports, health and municipal regulations"; no explicit police mention; s4(g) bars selling unrelated goods/services; must publish refund/cancellation policy. — [India Running T&C](https://www.indiarunning.com/tnc)
- Zomato Events: merchant responsible for "procuring all the relevant licences" (cl. 2(kk)), liquor and FSSAI licences where applicable; no event category list; bars content advertising items prohibited by law. — [Eternal events policy](https://www.eternal.com/policies/events/)
- Townscript compliance may request event/venue permission documents (see above).

### Gaps
- Prohibited-event lists for Townscript, KonfHub, Insider, BMS, Meraevents not retrieved.
