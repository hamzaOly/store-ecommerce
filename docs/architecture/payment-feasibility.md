# Payment candidate and feasibility record

> **CURRENT v1.5 RELEASE RULES:** [Kuwait-only KWD manual-wallet and WhatsApp click-to-chat source of truth](release-v1.5.md) supersedes conflicting historical text below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.)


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

| Strategy | Supplier timing / safety gate | Risk and authorization |
|---|---|---|
| Immediate capture before confirmation | BD08 owner-selected baseline: hosted USD Visa/Mastercard + 3DS, verified capture, then supplier confirmation; warehouse holds and delivery/FX quote valid at submission | Owner-selected commercial risk, not implemented or provider-approved. Actual collection disabled until PG02–PG11 evidence, original-USD full/partial refunds, applicable legal approval and explicit activation authorization. Missing evidence blocks collection; no silent fallback. |
| Authorization/capture | Historical conditional alternative: separate authorization and capture only if provider proves support | Not the selected baseline; changing timing requires owner approval. Authorization is not PAID, never warehouse sale. Unsupported capability remains disabled. |
| Confirm-first immediate capture | Historical alternative with all supplier commitments before collection | Superseded as default by BD08; not an automatic fallback. Requires separate approval and evidence if ever selected. |

No option is assumed supported. BD08 authorizes this conditional design and commercial risk only. Baseline uses one full verified capture with partial/full refunds, not assumed partial/multiple capture or split payments. Preserve order_settlements uniqueness; separate truthful capture, supplier commitment and fulfillment state. Before payment disclose unconfirmed supplier availability, split delivery/charges, selected no-voluntary-cancellation policy subject to legal rights, and unavailable-item resolution in Arabic/English; record disclosure version/consent. If provider/legal/refund/operational gates cannot be met, disable affected checkout. Never silently change currency/provider/timing.

Durable capture/void operations have stable scoped business keys and payload hashes, independent of webhook-event dedup. Timeout keeps CAPTURE_PENDING/UNKNOWN or VOID_PENDING/UNKNOWN and blocks a second capture/payment attempt. Inquiry matches merchant/environment/order/attempt, original exact USD amount, transaction identity and authoritative operation state. Webhook authentication plus server inquiry remains mandatory; browser return cannot authorize capture or shipment. A verified authorization is not a successful capture or accounting revenue. Unknown/duplicate capture recovery applies the same guarded money/stock effects as immediate capture.

Supplier confirmation follows verified capture under BD08. Rejection triggers eligible alternative sourcing first. Timeout preserves UNKNOWN acknowledgment and existing PO identity for inquiry/manual escalation, never inferred cancellation. BD13 absorbs cost increases only within approved loss limits; above limits attempt alternatives and seek appropriate approval, then partial/full refund when fulfillment cannot proceed. If alternatives fail, continue eligible available items subject to consent/legal controls and refund unavailable items plus associated approved charges using original allocated USD; if no items can fulfill or law requires, full refund. Owed refunds do not await supplier cancellation or reimbursement; unknown obligations remain separately reconciled. No second customer charge, no dropshipping warehouse deduction, no automatic refund restock. Pending/unknown refunds and chargebacks hold refund capacity. Reconcile capture/refund/dispute USD, payout currency/fees/FX, supplier payable/credit/cancellation fees and bank movements separately. Supplier reimbursements cannot delay owed customer refunds.

Commercial registration and production merchant-account configuration are supported readiness requirements, not local-development or sandbox-fixture prerequisites. Provider-issued authorized demo access may still be necessary for actual sandbox transactions. Production payment activation requires applicable legal/provider approvals including actual merchant eligibility; no transaction, account setup or provider selection was performed in this documentation revision. PG01–PG11 evidence and Q19 operating thresholds remain unresolved; BD08 timing itself is approved, not reopened.

## Active release-one payment feasibility v1.5

[Current approved method](release-v1.5.md) is **manual KWD electronic-wallet transfer verified by Finance**, not the historical Visa/Mastercard/3DS hosted USD checkout discussed above. Card PG01–PG11 and authorization/capture comparisons are postponed future research only, not release-one acceptance gates. Admin manages wallet options; Finance shares payee instructions manually via customer-initiated WhatsApp conversation, checks actual credited funds separately from screenshots/claims and marks paid with transaction identifier, verified KWD amount, staff, time and protected evidence. Wrong/reused receipts, under/overpayment, late payment after hold expiry and wallet refund failures require reconciliation. No WhatsApp API or automatic wallet provider API in launch. Actual wallet service terms, Kuwait legal/compliance/finance policy, approved shipping totals, fraud controls, refunds and operational staff coverage are required before **real** payments, not for synthetic local development.
