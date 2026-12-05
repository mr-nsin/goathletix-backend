# India regulatory and payment-provider baseline for onboarding event organisers who collect money

Research date: 2026-12-03. Source quality note: RBI, Income Tax Dept and some provider pages returned 403/redirect to the fetcher, so RBI/tax points rely on law-firm and news summaries (secondary). Items marked [UNSOURCED] are from model background knowledge, not verified this session; treat as leads to confirm with a CA/lawyer.

## 1. What is the minimum a platform MUST collect before paying out an individual organiser vs a registered entity?

### Takeaway
No single statute fixes a "platform minimum"; the binding floor comes from RBI PA Directions 2025 (applies to the payment aggregator, which is the provider, not the marketplace) plus each provider's contract. Practical floor: individual = PAN + verified bank account (name match) + one address/ID proof; entity = entity PAN + registration doc + signatory PAN/address + bank proof, plus UBO declaration for Razorpay/PayU. GSTIN only above Rs 20 lakh settlements (Cashfree).

### Cited Findings
- RBI consolidated PA Directions issued 15 Sep 2025; PAs must do merchant due diligence under the KYC Master Direction, first retrieving CKYCR records with merchant consent; new onboarding follows new standard from 1 Jan 2026; pre-existing merchants get one year — [Legal500/Mondaq summary](https://www.legal500.com/intelligence/india/finance-and-banking/rbi-master-direction-on-digital-payment-aggregators-understanding-compliance-requirements-and-industry-implications); [Mondaq search snippet](https://rbi.org.in/ScriptS/NotificationPreVersion.aspx?Histid=361&id=12896)
- Simplified onboarding for merchants with domestic annual turnover up to Rs 40 lakh (export up to Rs 5 lakh): PAN/Form 60 verification, contact point verification, certified OVD of proprietor/POA holder; background checks and monitoring still apply — [Legal500 summary](https://www.legal500.com/intelligence/india/finance-and-banking/rbi-master-direction-on-digital-payment-aggregators-understanding-compliance-requirements-and-industry-implications)
- Non-bank PAs may use designated agents for digital KYC but remain responsible — [YourStory (snippet via search)](https://yourstory.com/2025/09/new-rbi-rulebook-opens-agent-assisted-kyc-route-for-payment-aggregators)
- Razorpay (India, general merchant KYC doc): bank account number + IFSC mandatory for every type; if bank verification fails, a video of cancelled cheque is required — [Razorpay business-types KYC](https://razorpay.com/docs/payments/business-types-kyc-documents.md)
  - Individual/unregistered: identity auto-fetched from CKYC; fallback PAN + mobile; address via CKYC or DigiLocker/Aadhaar/photo ID/passport.
  - Proprietorship: any 2 of MSME/Udyam, GST cert, Shop & Establishment, IEC, postpaid mobile bill; owner PAN; owner address proof (Aadhaar/voter ID/passport).
  - Pvt/Public Ltd/Section 8: CKYC auto-fetch else CoI, CIN, MOA, AOA; business PAN; authorised signatory PAN + address proof + Board Resolution/POA; UBO declaration (>10% holders, PAN+Aadhaar+%).
  - Partnership: partnership deed (+registration cert if registered); firm PAN; signatory PAN/address/POA; UBO >10%.
  - LLP: CoI/LLPIN/LLP deed; LLP PAN; signatory docs/POA; UBO >10%.
  - Trust: trust deed or gazette notification (+registration cert); trust PAN; signatory docs/POA; UBO; 12A/80G or 10AC (80G/10AC preferred).
  - Society: registration certificate; society PAN; signatory docs/POA; UBO threshold >15%.
  - HUF, Govt/local authority also listed. PAN and signatory address proof must belong to same person.
- Razorpay Route linked account API: `business_type` and `pan` required; stakeholder entity used for individual-type KYC; linked account activates only after Razorpay review; business type cannot be changed after creation — [Razorpay Route create linked account (composite)](https://razorpay.com/docs/api/payments/route/create-linked-account-composite.md); [Razorpay KYC FAQ](https://razorpay.com/docs/payments/faqs?preferred-country=IN) (via search summary)
- Razorpay Master KYC flow: documents by business type, video KYC, DigiLocker within 3 days, review ~3-4 business days (summary of FAQ; applies to the platform's own account, Route linked-account flow may differ — unconfirmed) — [Razorpay docs index](https://razorpay.com/docs/payments/kyc)
- Cashfree Easy Split vendor KYC: individual (critical or non-critical) = PAN + one address proof (Aadhaar/DL/passport/voter ID); business = business PAN, CIN, and GSTIN only when settlements to a single PAN across vendors exceed Rs 20 lakh in trailing 12 months; individuals need no GSTIN — [Cashfree vendor KYC](https://www.cashfree.com/docs/payments/split/vendor/kyc.md)
- Cashfree vendor add: required fields vendor ID, phone, email, line of business, business type (Individual or Business Entity), settlement cycle; bank account (name, number, IFSC) or UPI VPA, not both; PAN required at all limits (alternative GSTIN); GSTIN required above Rs 20 lakh; docs marked "Due Currently" vs "Due Eventually"; NBFC vendors need extra docs — [Cashfree add vendor](https://www.cashfree.com/docs/payments/split/vendor/add.md)
- Cashfree vendor statuses: Document not shared / In Document Review / Completed / On Hold (set by Cashfree) / Blocked (set by merchant to stop settlements) — [Cashfree vendor KYC](https://www.cashfree.com/docs/payments/split/vendor/kyc.md)
- PayU account activation checklist: Individual = signer PAN, signer address proof, bank proof; Proprietorship adds any 2 govt proofs (GSTIN, MSME, IEC, FSSAI, ITR, shop est., trade licence, utility bills); Partnership adds deed, govt cert, firm PAN, authorisation/BR letter; LLP adds CoI, LLP deed, LLP PAN, authorisation; Company adds CoI, MOA, AOA, company PAN, authorisation; Trust adds trust deed, beneficiary list, trust PAN, authorisation, Darpan declaration for NGO trusts; Society adds govt cert, bye-laws, society PAN, authorisation, registrar-certified member list; shareholding pattern only if UBO not submitted — [PayU checklist](https://docs.payu.in/docs/documents-checklist-for-account-activation)
- PayU partner API flow: create merchant, update PAN/bank/business, CKYC OTP, upload KYC docs, add beneficial owners, e-sign agreement; sub-account dashboard flow activates ~2 working days after docs — [PayU partner integration search results](https://docs.payu.in/docs/integration-using-partner-apis); [PayU add sub-account](https://docs.payu.in/docs/add-a-sub-account)

### Inferences
- Common denominator across all three providers: PAN (holder's own) + bank account in same name + address/ID proof of signatory. Entity types add registration doc, entity PAN, authority letter, UBO.
- Cashfree is the lightest (individual = PAN + address proof; GSTIN only at Rs 20 lakh); Razorpay/PayU require video KYC/CKYC-style verification and UBO for entities.
- Provider likely refuses to settle until its own KYC is "Completed"/Activated, so the platform's de facto minimum = whatever the provider requires to reach that state.

### Gaps
- Razorpay Route linked-account-specific document list for India not found (the page I fetched is generic merchant KYC); confirm in Route onboarding docs.
- PayU "marketplace/split sub-merchant" specific docs not found separately from merchant activation checklist.
- RBI primary text (para numbers) not accessed; Rs 40 lakh figure comes from a law-firm summary.

## 2. Can a platform legally let someone publish a free event with no KYC?

### Takeaway
No source found that requires KYC for a free event with no money flowing; RBI PA KYC duty attaches to merchants receiving payments via a PA. A free event handles no payments, so payment-KYC is not triggered. Permission regime for the physical event (police/municipal) is separate and organiser-side.

### Cited Findings
- RBI PA Directions regulate merchant onboarding by payment aggregators (payment collection), not event listing — [Legal500 summary](https://www.legal500.com/intelligence/india/finance-and-banking/rbi-master-direction-on-digital-payment-aggregators-understanding-compliance-requirements-and-industry-implications)
- Road/running events require police (licensing/traffic cell) permission and route approval from traffic police and municipal authorities; applying is not approval (Bhubaneswar police advisory); rules are city-specific, no national rulebook found — [iPleaders marathon compliance](https://blog.ipleaders.in/organizing-marathon-legal-compliance-must-know/); [Bhubaneswar advisory](https://english.hindusthansamachar.in//Encyc/2025/12/31/Marathons-Walkathons-Banned-.php)
- Large marathons publish traffic closure advisories (e.g., Tata Mumbai Marathon 2026 closures 3:30 am to 11 am) — [Free Press Journal](https://www.freepressjournal.in/sports/tata-mumbai-marathon-2026-major-road-closures-during-race-hours-police-issue-traffic-advisory)

### Inferences
- Legally, free listing without payment KYC looks permissible under payment rules; no payments-law bar found. Intermediary liability for unlawful events (IT Act safe-harbour due diligence) not researched.
- A platform could reasonably require lightweight identity (verified email/phone) and a permission declaration/upload for road events as a risk control, not a legal mandate. [Recommend lawyer confirm.]

### Gaps
- No source on IT Act intermediary obligations, or on consumer-protection (e-commerce) rules for listing sellers; not researched.
- No source quantifying penalties for unpermitted events.

## 3. Is verification the provider's job (provider-hosted KYC) or the platform's, in marketplace products?

### Takeaway
Provider verifies documents and decides activation; platform's job is to collect/forward data (via API or hosted flow) and keep sub-merchant records. Under RBI, the PA (provider) is accountable for merchant due diligence; a marketplace is a merchant of the PA with its own sub-seller diligence obligations in contracts (unconfirmed).

### Cited Findings
- RBI: PA does merchant due diligence; agents may be used but PA stays responsible — [YourStory](https://yourstory.com/2025/09/new-rbi-rulebook-opens-agent-assisted-kyc-route-for-payment-aggregators)
- Cashfree: vendor KYC docs verified by Cashfree ops; On Hold set by Cashfree; merchant can Block vendor settlements; Cashfree states KYC added to comply with PA-PG norms — [Cashfree vendor KYC](https://www.cashfree.com/docs/payments/split/vendor/kyc.md)
- Cashfree offers a Verify Account Details API (chargeable); name mismatch gives `BANK_VALIDATION_FAILED` — [Cashfree add vendor](https://www.cashfree.com/docs/payments/split/vendor/add.md)
- Razorpay: linked account created via API/dashboard, activated after Razorpay review; stakeholder + product configuration + bank details steps — [Razorpay Route composite](https://razorpay.com/docs/api/payments/route/create-linked-account-composite.md)
- PayU: partner API handles create merchant, CKYC OTP, document upload, e-sign, KYC verification — [PayU partner APIs](https://docs.payu.in/docs/integration-using-partner-apis)
- Razorpay India KYC page indicates KYC auto-fetched from CKYC where possible — [Razorpay KYC](https://razorpay.com/docs/payments/business-types-kyc-documents.md)

### Inferences
- All three: provider owns verification outcome; platform owns data collection UX and the decision of when to allow publishing/payout (gate on provider status).
- Whether Razorpay Route offers provider-hosted KYC links for linked accounts (vs API-only) not confirmed.

### Gaps
- Contractual allocation (platform vs provider liability for seller fraud) not found; read provider marketplace T&Cs.

## 4. What should be stored vs left with the provider?

### Takeaway
Store minimal: provider account ID, KYC status, entity type, masked PAN/bank, consent record, timestamps; leave raw documents with the provider. DPDP Act/Rules push data minimisation and erasure; RBI storage-in-India rules apply to payment data held by PAs.

### Cited Findings
- DPDP Rules 2025 notified 13/14 Nov 2025; Rules 1, 2, 17-21 effective immediately; Rule 4 after one year; Rules 3, 5-16, 22, 23 after 18 months (~13 May 2027) — [Bar & Bench](https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025); [YourStory](https://yourstory.com/2025/11/digital-personal-data-protection-dpdp-rules-2025-rollout-over-18-months); [Legal500/Saga](https://www.legal500.com/firms/237811-saga-legal/c-india/news-and-developments/the-privacy-timer-starts-now-analysing-the-dpdp-rules-and-its-18-month-countdown)
- Core fiduciary duties (notice, consent, security safeguards, rights) are in the 18-month tranche — [Bar & Bench](https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025)
- One secondary source says personal data cannot be kept beyond one year of user inactivity unless legally required (applies to specified classes such as e-commerce above user thresholds); not verified against Gazette — [search result summary](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/)
- RBI PA Directions: payment system data stored in India; escrow auditor certificates; no retention period for merchant KYC stated in summary — [Legal500 summary](https://www.legal500.com/intelligence/india/finance-and-banking/rbi-master-direction-on-digital-payment-aggregators-understanding-compliance-requirements-and-industry-implications)

### Inferences
- Raw ID images (Aadhaar, PAN card scans) are highest-risk; avoid storing; if stored, encrypt, restrict access, define retention. Aadhaar number storage has separate restrictions [UNSOURCED: Aadhaar Act/UIDAI masking rules] — confirm with lawyer.
- Tax records (TDS, GST invoices) force multi-year retention of payout records and PAN against payouts [UNSOURCED: typically 6-8 years under IT/GST law]; reconcile with DPDP erasure (legal-retention carve-out).

### Gaps
- DPDP Rules text (Khaitan PDF) could not be parsed; exact retention schedule, breach-notice timing (reported 72 h to Board), log retention (1 year) unverified.
- PAN verification via NSDL/UIDAI usage rules not researched.

## 5. Bank penny-drop verification

### Takeaway
Providers offer account verification (Cashfree chargeable verify API; Razorpay bank verification with cancelled-cheque fallback). No RBI rule mandating penny drop found; it is a provider/industry control with name matching.

### Cited Findings
- Cashfree Verify Account Details API validates beneficiary account or UPI VPA; chargeable; name mismatch fails — [Cashfree add vendor](https://www.cashfree.com/docs/payments/split/vendor/add.md)
- Razorpay: bank account number + IFSC mandatory; failed verification requires cancelled-cheque video — [Razorpay KYC](https://razorpay.com/docs/payments/business-types-kyc-documents.md)

### Gaps
- No primary source on a regulatory mandate for penny drop; Rs 1 reverse penny-drop mechanics not researched.

## 6. GST: registration and applicability

### Takeaway
Source quality poor; treat as leads. Ticket sale rates vary by event type; platform/convenience fee is separately taxable at 18% (SAC 998554); sellers of ordinary services via platforms follow normal threshold. Section 9(5) lists transport, accommodation, restaurant services, not event ticketing (in sources reviewed).

### Cited Findings
- E-commerce operators must register for 9(5) supplies irrespective of turnover; 9(5) notified categories are mainly passenger transport, accommodation, restaurant-type services; no result listed event ticketing — [ClearTax](https://cleartax.in/s/gst-on-notified-services-ecommerce-operators-95); [Masters India](https://www.mastersindia.co/blog/gst-implications-ecommerce-operator-guide/)
- Sources conflict on supplier threshold under 9(5) — [TaxBuddy](https://www.taxbuddy.com/blog/supplies-u-s-9-5) vs [ClearTax](https://cleartax.in/s/gst-registration-for-ecommerce)
- Ticket rates (2017 notifications): theatre/classical dance/drama/planetarium 18%; entertainment events/amusement (e.g., IPL) 28%; cinema Rs 100 or less 12%, above 18%; recognised sporting events at Rs 500 or less exempt, above 18%; one blog claims premium sports at 40% from 22 Sep 2025 (conflicting with 28%; unverified) — [Taxmann](https://taxmann.com/post/blog/gst-on-entertainment-services); [CA Rajput](https://carajput.com/blog/gst-on-event-entry-tickets/)
- Booking/convenience fee: 18% under SAC 998554 — [Taxmann/blog results above](https://taxmann.com/post/blog/gst-on-entertainment-services)

### Inferences
- GST on platform's own fee (18%) applies once the platform is registered; platform fee base should be invoiced separately from organiser ticket value.
- Running/endurance events (participation fees) likely fall under "other recreational/sporting services"; category unconfirmed.

### Gaps
- Threshold figures not confirmed from official source this session. [UNSOURCED: services Rs 20 lakh (Rs 10 lakh special category states); inter-state supply of services generally allowed under threshold per notification; goods Rs 40 lakh.] Confirm on CBIC.
- Official CBIC notification for current sports/event rates (post-2025 GST Council changes) not retrieved.

## 7. TDS on marketplace payouts: Section 194-O

### Takeaway
194-O plausibly applies to ticketing platforms that pay organisers (a TaxGuru article gives BookMyShow-style example). Rate reported as 1% earlier, 0.1% later (conflict); Rs 5 lakh threshold for individuals/HUFs with PAN/Aadhaar.

### Cited Findings
- Operator deducts at credit or payment, whichever earlier; participant = resident selling goods/services including digital products; Rs 5 lakh gross threshold for individual/HUF participants who furnished PAN/Aadhaar; not applicable to non-resident participants; direct payments by buyer deemed paid by operator — [TaxGuru 194O](https://taxguru.in/income-tax/section-194o-tds-e-commerce-operator.html) (2020 article, 1% rate)
- Later sources state 0.1% effective 1 Oct 2024 (conflict with 1% above; not confirmed from statute) — [ClearTax](https://cleartax.in/s/section-194o); [Bajaj Finserv](https://www.bajajfinserv.in/section-194o)
- Convenience fees/commission charged by operator form part of gross amount; if 194-O applies, no further 194H on commission — [TaxGuru 194H article](https://taxguru.in/income-tax/section-194h-applicability-commission-e-commerce-operators.html); CBDT Circular 20/2023 referenced
- Ticketing example (BookMyShow to theatre) — [TaxGuru](https://taxguru.in/income-tax/section-194h-applicability-commission-e-commerce-operators.html)

### Inferences
- Platform paying organisers should capture PAN (rate escalation when no PAN [UNSOURCED: 206AA 5%/20%]) and track cumulative gross per organiser per FY against Rs 5 lakh for individuals.
- Income-tax Act 2025 (effective 1 Apr 2026) renumbers sections [UNSOURCED]; cite both numbers in legal docs.

### Gaps
- Official rate and current section number not retrieved (incometaxindia.gov.in returned 403).
- Whether platforms that only facilitate payments through a PA (not themselves paying) are "operators" depends on payment flow; seek CA opinion.

## 8. PAN requirements

### Takeaway
PAN is required by Cashfree at all limits (alt GSTIN), by Razorpay Route as required field, PayU for signer and entity; simplified RBI route needs PAN/Form 60 verification.

### Cited Findings
- Cashfree: PAN required at all limits — [Cashfree add vendor](https://www.cashfree.com/docs/payments/split/vendor/add.md)
- Razorpay Route: `pan` required — [Razorpay Route](https://razorpay.com/docs/api/payments/route/create-linked-account-composite.md)
- RBI simplified: PAN/Form 60 — [Legal500](https://www.legal500.com/intelligence/india/finance-and-banking/rbi-master-direction-on-digital-payment-aggregators-understanding-compliance-requirements-and-industry-implications)
- 194-O: PAN or Aadhaar needed to claim Rs 5 lakh exemption — [TaxGuru](https://taxguru.in/income-tax/section-194o-tds-e-commerce-operator.html)

### Gaps
- Entity PAN type checks (4th character) are an engineering heuristic, not sourced.

## 9. Event permissions platform should ask for

### Takeaway
Permissions are city- and event-type-specific; police (licensing cell/commissionerate) and traffic police are central; municipal authority for routes/parks. Platform can ask for a declaration plus uploaded permission for road-closure events.

### Cited Findings
- Permits from police, or park authority if a park; apply early — [iPleaders](https://blog.ipleaders.in/organizing-marathon-legal-compliance-must-know/)
- Route approval from traffic police and municipal authorities; police may mandate a route — [iPleaders](https://blog.ipleaders.in/organizing-marathon-legal-compliance-must-know/)
- Application is not approval; written permission required (Bhubaneswar) — [Hindusthan Samachar](https://english.hindusthansamachar.in//Encyc/2025/12/31/Marathons-Walkathons-Banned-.php)

### Inferences
- Candidate fields: police permission letter/reference, traffic police NOC, municipal/park permission, venue owner consent, medical/ambulance plan, insurance. Only first three are supported by sources reviewed.

### Gaps
- Per-state statutes (e.g., Police Acts, Bombay Entertainment Duty) and entertainment-tax licensing not researched; fire/NOC for crowd venues not researched.

## Recommended next steps (not legal advice)
- Confirm with a CA: 194-O rate/section under Income-tax Act 2025, whether platform is "operator", GST registration/threshold, platform fee invoicing.
- Confirm with a lawyer/provider: DPDP retention schedule, provider's marketplace liability for sub-merchant KYC, whether Razorpay Route allows hosted KYC.
