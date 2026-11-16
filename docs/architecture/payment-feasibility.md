# Payment candidate and feasibility record

Review date: 2026-11-16. **No provider selected or commercially verified.** No account created, provider contacted, API request made, credential used or sandbox transaction run. Public documentation review is read-only technical discovery, not merchant approval.

MyFatoorah remains the master's candidate. No alternative provider is assumed eligible. If merchant-specific evidence fails any mandatory requirement, compare other candidates against the same matrix and request approval before changing the architecture.

## Public technical evidence

| Requirement | Evidence checked | What remains unknown |
|---|---|---|
| External hosted Visa payment | Official [Hosted Payment Page](https://docs.myfatoorah.com/docs/v3-hosted-payment-page) describes redirect integration and Visa among supported methods; activation depends on account | Merchant's activated Visa method and enabled configuration |
| Server notifications with signatures | Official [Webhook](https://docs.myfatoorah.com/docs/webhook) describes HTTPS and signature verification | Exact event version/signing rules, key rotation/replay handling, account permissions and fixtures |
| Jordan/Kuwait routing | Official [API Key](https://docs.myfatoorah.com/docs/api-key) lists both countries and notes separate keys for enabled countries | Merchant legal entity eligibility, onboarding approval, acquiring/settlement arrangement and exact currency support |
| Server status/recovery | Official [Updating Payment Status Guidelines](https://docs.myfatoorah.com/docs/v3-updating-payment-status-guidelines) covers inquiry, unreliable redirects, repeated callbacks and unavailable-status recovery | Contracted rate limits, inquiry identifiers, safe retry/cancellation and terminal invoice semantics |
| Sandbox availability | Official [Get Started](https://docs.myfatoorah.com/docs/get-started) provides demo onboarding instructions | Authorized merchant demo account/features and executable sandbox results |

Public evidence shows a plausible integration shape. It does **not** establish JOD/KWD charge and settlement capability for this merchant, EMV 3DS settings/liability, fees, legal availability, refund support or PCI scope. Documentation currently distinguishes hosted API v3 and webhook versions; do not assume their version numbers or signing contracts are interchangeable. No endpoint is implemented from this review.

## Merchant-specific selection gate

All rows below are OPEN / not verified. Owner supplies business decisions and obtains evidence from provider/acquirer; architect reviews technical compatibility. Do not provide credentials in documentation or chat.

| Gate | Required evidence / acceptance |
|---|---|
| PG01 | Legal entity/country/product-category eligibility and onboarding approval for selling into Jordan/Kuwait; authorized merchant accounts and acquiring arrangement |
| PG02 | Written JOD and KWD charge/display/base/settlement currency rules, three-decimal precision and serialization; authoritative field to compare against immutable order amount; approved country-specific account routing |
| PG03 | Hosted Visa plus EMV 3DS support/configuration, frictionless/challenge/failure behavior and responsibility boundaries; no merchant collection of PAN/CVV |
| PG04 | Approved API/webhook versions, signature canonicalization/verification and rotation, event/transaction uniqueness scope, delivery retries and inquiry endpoints/rate limits |
| PG05 | Safe creation idempotency or lookup by merchant reference, all identifiers for unknown outcomes; duplicate capture handling; no blind new charge on timeout |
| PG06 | Provider invoice/session expiry, cancellation and possible delayed capture semantics; compatible stock hold maximum and escalation SLA. Failed transaction alone cannot prove non-payable invoice |
| PG07 | Full/partial refunds, idempotency/status lookup, timing, fees, fee refunds, chargeback/dispute and reconciliation/settlement exports |
| PG08 | Pricing contract, transaction/FX/refund fees, payout timing, reserves and expected/actual accounting treatment; finance approval |
| PG09 | Data processing/hosting locations, retention, subcontractors, incident handling and applicable merchant PCI validation scope confirmed with qualified parties |
| PG10 | Authorized sandbox account and test plan agreed; production requires later Stage 7 sandbox evidence plus launch approvals, not merely Stage 0 selection |

Stage 0 selection needs PG01–PG09 evidence and PG10 sandbox access/plan readiness; executed sandbox integration belongs to Stage 7. Unsupported mandatory signed notification/verification or merchant currency requirements fail selection. Unresolved evidence keeps Stage 0 acceptance FAIL. Owner may revise requirements explicitly, but this packet does not waive them.
