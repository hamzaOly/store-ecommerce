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

Stage 0 selection needs PG01–PG09 evidence and PG10 sandbox access/plan readiness; executed sandbox integration belongs to Stage 7. Unsupported mandatory signed notification/verification or merchant currency requirements fail selection. Unresolved evidence keeps Stage 0 acceptance FAIL. Owner may revise requirements explicitly, but this packet does not waive them.

## USD impact and unresolved merchant evidence

Physical products only; external delivery company and structured delivery reports do not prove merchant onboarding eligibility. Display JOD for Jordan / KWD for Kuwait; charge USD. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, currency conversion and rounding rules. No fixed exchange rate. PG02/PG08 must determine whether merchant backend FX or a provider quote can meet this immutable two-amount contract; a provider display-currency setting does not prove USD presentment/charging.

Order has display and USD amounts; every payment attempt references its immutable order/quote and exact USD amount. USD money uses 2 decimal places, JOD/KWD 3; rate precision, conversion direction and HALF_UP final-total rounding are proposals in domain-model.md. Confirm provider minor-unit limits, minimum/maximum charge, serialization and gross transaction currency fields. No tolerance-based success matching: compare exact USD cents and account/order/attempt identity. FX quote expiry blocks new submission, but does not invalidate already submitted pending invoices. Unknown outcomes must reconcile before repricing/retry.

Refunds use original USD capture/allocation, not current FX; cardholder issuer conversion differences are outside merchant control and need clear disclosure. Reconcile USD captures/refunds/disputes separately from payout currency, fee currency, provider conversion/spread, reserves and bank net. Finance reports retain original display and USD snapshots, settlement facts and separately versioned reporting conversion; never silently sum JOD, KWD and USD. No voluntary returns or exchanges; preserve legally required remedies, payment error refunds and chargeback handling.

Hosted generic CARD support may expose AMEX/Mada/wallets. Public [hosted documentation](https://docs.myfatoorah.com/docs/v3-hosted-payment-page) is technical discovery only; merchant-specific evidence must prove Visa and Mastercard only, USD and 3DS configuration. Google or Apple authentication after cart confirmation, before checkout/payment is unrelated to accepting Apple Pay/Google Pay.

Automated tax module deferred; legal tax obligations remain and manual invoicing/tax process requires review. Hosting provider optional during local development. Warehouse address/location, contact phone and contact email required independently of hosting before fulfillment readiness, not evidence of provider eligibility. All PG01–PG10 remain OPEN; no payment provider selected.

Evidence limits: hosted page, webhook, API Key routing and status-guidelines pages were reopened on 2026-11-17. Get Started is retained as a historical 2026-11-16 link, not refreshed in this revision. No merchant-specific statement can be inferred from these public pages.
