# Payment candidate and feasibility record

Review date: 2026-11-17. **No provider selected or commercially verified.** No account created, provider contacted, merchant/payment API request made, credential used or sandbox transaction run. Official public documentation only was reopened read-only on 2026-11-17. Public documentation review is read-only technical discovery, not merchant approval.

MyFatoorah remains the master's candidate. No alternative provider is assumed eligible. If merchant-specific evidence fails any mandatory requirement, compare other candidates against the same matrix and request approval before changing the architecture.

## Public technical evidence

| Requirement | Evidence checked | What remains unknown |
|---|---|---|
| External hosted Visa/Mastercard payment | Official [Hosted Payment Page](https://docs.myfatoorah.com/docs/v3-hosted-payment-page) describes redirect integration and Visa/Mastercard among supported methods; activation depends on account | Merchant's activated Visa/Mastercard and ability to exclude other brands/wallets |
| Server notifications with signatures | Official [Webhook](https://docs.myfatoorah.com/docs/webhook) describes HTTPS and signature verification | Exact event version/signing rules, key rotation/replay handling, account permissions and fixtures |
| Jordan/Kuwait routing | Official [API Key](https://docs.myfatoorah.com/docs/api-key) lists Jordan and Kuwait in its regional routing table | Merchant legal entity eligibility, onboarding approval, acquiring/settlement arrangement and exact currency support |
| Server status/recovery | Official [Updating Payment Status Guidelines](https://docs.myfatoorah.com/docs/v3-updating-payment-status-guidelines) covers inquiry, unreliable redirects, repeated callbacks and unavailable-status recovery | Contracted rate limits, inquiry identifiers, safe retry/cancellation and terminal invoice semantics |
| Sandbox availability | Official [Get Started](https://docs.myfatoorah.com/docs/get-started) provides demo onboarding instructions | Authorized merchant demo account/features and executable sandbox results |

Public evidence shows a plausible integration shape. It does **not** establish USD charging, JOD/KWD display or settlement capability for this merchant, EMV 3DS settings/liability, fees, legal availability, refund support or PCI scope. Documentation currently distinguishes hosted API v3 and webhook versions; do not assume their version numbers or signing contracts are interchangeable. No endpoint is implemented from this review.

## Merchant-specific selection gate

All rows below are OPEN / not verified. Owner supplies business decisions and obtains evidence from provider/acquirer; architect reviews technical compatibility. Do not provide credentials in documentation or chat.

| Gate | Required evidence / acceptance |
|---|---|
| PG01 | Legal entity/country/product-category eligibility and onboarding approval for selling into Jordan/Kuwait; authorized merchant accounts and acquiring arrangement |
| PG02 | Written USD charge eligibility/serialization (2 decimals), JOD/KWD display treatment (3 decimals), FX responsibility and base/payout currencies; authoritative gross USD charge field to compare against immutable attempt, distinct from display/net settlement; approved merchant/account routing |
| PG03 | Hosted Visa and Mastercard only plus EMV 3DS support/configuration and evidence other brands/wallets can be excluded, frictionless/challenge/failure behavior and responsibility boundaries; no merchant collection of PAN/CVV |
| PG04 | Approved API/webhook versions, signature canonicalization/verification and rotation, event/transaction uniqueness scope, delivery retries and inquiry endpoints/rate limits |
| PG05 | Safe creation idempotency or lookup by merchant reference, all identifiers for unknown outcomes; duplicate capture handling; no blind new charge on timeout |
| PG06 | Provider invoice/session expiry, cancellation and possible delayed capture semantics; compatible stock hold maximum and escalation SLA. Failed transaction alone cannot prove non-payable invoice |
| PG07 | Full/partial refunds in original USD capture currency, idempotency/status lookup, timing, fees, fee refunds, dispute deadlines/evidence/debits and reconciliation/settlement exports including FX and payout currencies |
| PG08 | Pricing contract, conversion rate/source/timestamp/spread disclosure, transaction/FX/refund fees, payout timing, reserves and expected/actual accounting treatment; finance approval |
| PG09 | Data processing/hosting locations, retention, subcontractors, incident handling and applicable merchant PCI validation scope confirmed with qualified parties |
| PG10 | Authorized sandbox account and test plan agreed; production requires later Stage 7 sandbox evidence plus launch approvals, not merely Stage 0 selection |

Version 1.2 supersedes the old mandatory Stage 0 commercial-selection gate to honor local development without registration or merchant configuration. Stage 0 approves selection criteria, conditional flows and the evidence plan; it may leave the provider unselected. Before selecting/implementing actual integration in Stage 7, obtain merchant-specific technical/contract evidence PG02–PG09/PG11, an eligibility assessment for PG01 and authorized PG10 sandbox access. Executed sandbox integration belongs to Stage 7. Applicable PG01 legal/onboarding approvals are mandatory before production activation in Stage 14. Unsupported mandatory signed notification/verification or merchant currency requirements fail selection; no production approval is inferred from test access. Missing merchant production registration/configuration does not block local synthetic work after Stage 0 design acceptance. Owner may revise requirements explicitly, but this packet does not waive them.

## USD impact and unresolved merchant evidence

Physical products only; external delivery company and structured delivery reports do not prove merchant onboarding eligibility. Display JOD for Jordan / KWD for Kuwait; charge USD. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, currency conversion and rounding rules. No fixed exchange rate. PG02/PG08 must determine whether merchant backend FX or a provider quote can meet this immutable two-amount contract; a provider display-currency setting does not prove USD presentment/charging.

Order has display and USD amounts; every payment attempt references its immutable order/quote and exact USD amount. USD money uses 2 decimal places, JOD/KWD 3; rate precision, conversion direction and HALF_UP final-total rounding are proposals in domain-model.md. Confirm provider minor-unit limits, minimum/maximum charge, serialization and gross transaction currency fields. No tolerance-based success matching: compare exact USD cents and account/order/attempt identity. FX quote expiry blocks new submission, but does not invalidate already submitted pending invoices. Unknown outcomes must reconcile before repricing/retry.

Refunds use original USD capture/allocation, not current FX; cardholder issuer conversion differences are outside merchant control and need clear disclosure. Reconcile USD captures/refunds/disputes separately from payout currency, fee currency, provider conversion/spread, reserves and bank net. Finance reports retain original display and USD snapshots, settlement facts and separately versioned reporting conversion; never silently sum JOD, KWD and USD. No voluntary returns or exchanges; preserve legally required remedies, payment error refunds and chargeback handling.

Hosted generic CARD support may expose AMEX/Mada/wallets. Public [hosted documentation](https://docs.myfatoorah.com/docs/v3-hosted-payment-page) is technical discovery only; merchant-specific evidence must prove Visa and Mastercard only, USD and 3DS configuration. Google or Apple authentication after cart confirmation, before checkout/payment is unrelated to accepting Apple Pay/Google Pay.

Automated tax module deferred; legal tax obligations remain and manual invoicing/tax process requires review. Hosting provider optional during local development. Warehouse address/location, contact phone and contact email required independently of hosting before active warehouse fulfillment readiness, not evidence of provider eligibility. All PG01–PG11 remain OPEN; no payment provider selected.

Evidence limits: hosted page, webhook, API Key routing and status-guidelines pages were reopened on 2026-11-17. Get Started is retained as a historical 2026-11-16 link, not refreshed in this revision. No merchant-specific statement can be inferred from these public pages.

## Hybrid payment timing feasibility — no capabilities assumed

This revision specifies evidence to obtain; it adds no live provider capability claim and does not refresh the historical public links above. **No provider selected**. Manual suppliers and optional API suppliers both require explicit commitment evidence; supplier-reported availability is not guaranteed reserved stock. Product scope, card brands, hosted page, EMV 3D Secure, JOD/KWD display, USD charging and immutable FX remain unchanged.

| Gate | Required merchant-specific evidence / acceptance |
|---|---|
| PG11 | Actual hosted USD Visa/Mastercard + 3DS authorization/capture and/or immediate-capture capability for this merchant; authorization expiry, full/partial capture limits, multiple captures, void/cancel semantics, capture/refund idempotency and status lookup, webhook/inquiry amount fields, fees and permitted fulfillment timelines. Verify each supported capability in Stage 7 sandbox; unsupported capability must be disabled, not simulated as available. |

| Proposed strategy | Supplier timing / safety gate | Benefits and material risks | Evidence / fallback |
|---|---|---|---|
| Authorization/capture | Authorize exact immutable USD total on hosted page; confirm all required sources, then full capture once while authorization and commitments remain valid | Can avoid collecting before supplier confirmation; authorization can expire, holds affect cardholder funds, capture may fail and suppliers may still breach commitments | Only if PG11 proves support. Separate AUTHORIZED, CAPTURE_PENDING, CAPTURED and VOID_PENDING/VOIDED facts; authorization is not PAID and never commits warehouse sale. If unsupported, disable strategy. |
| Confirm-first immediate capture | Obtain all supplier quantity/cost commitments and warehouse reservations before opening immediate-capture page; recheck commitment windows before dispatch | Avoids knowingly collecting against unconfirmed stock; supplier confirmation may expire during 3DS and supplier breach after capture remains possible | Only if actual immediate capture and cancel/refund/inquiry semantics verified. Require adequate enforceable supplier window; otherwise block checkout for that route. |
| Immediate capture before confirmation | Collection precedes supplier readiness | Highest unavailable-stock/refund/cash-flow/fee/customer-harm risk; needs rapid communication, funded original-USD refunds and explicit owner risk acceptance | Disabled by default; no inferred authorization from this revision. Q17 must explicitly approve and PG11 plus refund/reconciliation evidence must pass before enabling. |

Preferred design is commitment before collection, with either verified authorization/capture or verified confirm-first immediate capture. No option is assumed supported. If neither provider capabilities nor supplier commitments can satisfy the safety gate, affected checkout routes remain unavailable. Do not silently switch charge currency or provider. Partial capture/multiple capture is outside the baseline until proven and explicitly approved; proposed default is one full capture after all required groups are ready. Existing order_settlements uniqueness reflects that default. Partial cancellations before capture use verified full void/cancellation and consented replacement order/quote when needed, preserving history and no overlapping chargeability; do not mutate the original amount.

Durable capture/void operations have stable scoped business keys and payload hashes, independent of webhook-event dedup. Timeout keeps CAPTURE_PENDING/UNKNOWN or VOID_PENDING/UNKNOWN and blocks a second capture/payment attempt. Inquiry matches merchant/environment/order/attempt, original exact USD amount, transaction identity and authoritative operation state. Webhook authentication plus server inquiry remains mandatory; browser return cannot authorize capture or shipment. A verified authorization is not a successful capture or accounting revenue. Unknown/duplicate capture recovery applies the same guarded money/stock effects as immediate capture.

Supplier rejection/timeout/price change before capture blocks capture, initiates verified void/cancellation and PO compensation; holds are released only when safe. Supplier fulfillment failure after payment records actual capture, blocks affected fulfillment and refunds original allocated USD or whole order under approved partial cancellation policy. No second customer charge, no dropshipping warehouse deduction, no automatic refund restock. Pending/unknown refunds and chargebacks hold refund capacity. Reconcile capture/refund/dispute USD, payout currency/fees/FX, supplier payable/credit/cancellation fees and bank movements separately. Supplier reimbursements cannot delay owed customer refunds.

Commercial registration and production merchant-account configuration are supported readiness requirements, not local-development or sandbox-fixture prerequisites. Provider-issued authorized demo access may still be necessary for actual sandbox transactions. Production payment activation requires applicable legal/provider approvals including actual merchant eligibility; no transaction, account setup or provider selection was performed in this documentation revision. PG01–PG11 and Q17/Q19 remain unresolved.
