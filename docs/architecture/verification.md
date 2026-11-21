# Stage 0 revision verification and report

Date: 2026-11-21 (Asia/Amman). Branch: `docs/stage-0-revision`. This hybrid report supersedes previous run results. Documentation-only revision; Stage 1 has not started.

## Approved requirement alignment

B01–B08 in the master are owner-approved. Product type, external delivery/reporting, card brands, display/charge currency direction, authentication sequence, no voluntary returns/exchanges, deferred automated tax and optional local hosting are resolved business decisions. Remaining implementation choices do not reopen these decisions. Warehouse configuration is required independently of hosting: actual address/location, phone and email are due before active warehouse dispatch, while supplier dispatch uses its own valid origin/contact data; no merchant-owned warehouse is required locally or for supplier-only operation.

## Scenario review

Review results are design coverage, never claims of running application behavior.

| ID | Requirements / threats | Design review scenario and expected result | Review result |
|---|---|---|---|
| V01 | R03, T02 | Add item to cart; stock unchanged. Begin checkout; only warehouse reserved rises; supplier intents do not reserve warehouse stock. | Covered by workflow steps 1/2; runtime not run |
| V02 | R03, R04, T03/T05 | Fake variant, mismatching product, negative quantity, changed client price or inactive item rejected/repriced server-side. | Covered by API/domain/checkout validation; runtime not run |
| V03 | R06, T02 | Available 5, first reservation 3 succeeds; second reservation 4 fails. Last-piece race has one winner. | Sorted locks and atomic check specified; real DB concurrency not run |
| V04 | R04, R06, T02/T10 | Multi-item failure or crash during checkout/settlement rolls back all related rows; retry finds one result. | Transaction boundaries and business unique guards specified; runtime not run |
| V05 | R05, R06, T01 | Valid provider capture settles exact order once: warehouse on_hand and reserved both fall by eligible sold quantity; supplier allocations have no warehouse movement. | Verification and settlement specified; sandbox not run |
| V06 | R05, T01 | Decline/3DS failure leaves no paid order; browser closes or connection drops; reconciliation recovers independently. | Covered; provider terminal invoice semantics unresolved |
| V07 | R05, R06, T01 | Forged, duplicate, unordered or concurrent callbacks cannot create extra stock sale or downgrade capture. | Inbox plus settlement guards specified; runtime not run |
| V08 | R05, T01/T03 | Wrong amount/currency/order/account/environment or forged success URL cannot mark paid. | Quarantine, owner checks and server inquiry specified; runtime not run |
| V09 | R06, T01/T02 | Expiry with pending bank outcome retains hold; release races success safely; late capture uses compensation. | Covered; Q06/PG06 timeout policy still blocks acceptance |
| V10 | R06, T01/T10 | Provider creation response lost, crash after commit, or inquiry unavailable: unknown retained, no blind second charge. | Durable attempt/outbox/reconciliation specified; provider retry evidence open |
| V11 | R08, T07 | Concurrent partial refunds include pending/unknown holds, total never exceeds capture; restock only after exceptional legal remedy inspection/approval. | Covered by refund/domain locks; commercial allocation policy open |
| V12 | R07, R12, T03/T04 | Another user's order/session/invoice denied; staff without finance grant cannot refund; privilege tampering denied. | API and role matrix specified; runtime not run |
| V13 | R09, T12 | Preserve 1.001; catalog cost/price edit does not mutate historical sale. 20.000−10.000−2.000−1.000−0.500 = 6.500 JOD. | Exact arithmetic reference checked; report implementation not run |
| V14 | R10, T02/T12 | Expired/ineligible coupon fails; simultaneous redemption cannot exceed quota; payable amount stays nonnegative. | Quota transaction/eligibility requirements specified for Stage 11; runtime not run |
| V15 | R11, R12, T06/T11 | Password/token/card fields never logged; checkout audit uses nonsecret ID; no default screen recording; data retention approved. | Design controls specified; retention/legal basis still open, no log scan target |
| V16 | R01, T05 | Arabic RTL/English LTR, mobile/keyboard accessibility and safe image handling. | Acceptance targets specified; no UI/render/accessibility tests run |
| V17 | R13, R14, T08/T10 | DB/Redis private; no frontend secrets; restore backup and enforce CI/approval. | Stage 1/13/14 evidence gates specified; no infrastructure checks run |
| V18 | R02, R05, R14, T01/T12 | Provider supports merchant/legal entity, USD charging, JOD/KWD display, Visa/Mastercard only and 3DS; selected stack/scope/policies explicitly approved. | **OPEN**: design/owner acceptance blocks Stage 0; actual provider evidence blocks selection/integration, production merchant approvals block activation; local fixtures require neither registration nor production account |

| V19 | B01–B03, R01/R05/R07 | Physical products only; hosted Visa/Mastercard only; external delivery company with structured delivery reports. Reject other methods and duplicate/ineligible dispatch. | Documented; runtime and merchant activation not run |
| V20 | B04, R02/R05, T01/T12 | Display JOD/KWD and charge USD; preserve FX source/timestamp/direction/policies. Wrong USD cents/currency/account/order rejected even if display amount matches. | Documented; synthetic decimal checks only |
| V21 | B04, R04/R06, T01/T12 | Expired/stale/invalid/future rate blocks submission; expiry during PENDING/UNKNOWN retains original amount/hold; never silently requote or create second charge. | Documented; runtime concurrency/provider semantics not run |
| V22 | B04/B06, R08/R09 | Full/partial refund uses original USD capture; allocated cents sum exactly; refund/chargeback overlap held; reconcile payout FX/fees separately. | Documented; provider/finance runtime not run |
| V23 | B05, R03/R04/R12, T03/T04 | Anonymous browse/cart succeeds; Google or Apple after cart confirmation required before checkout/payment. Forged/replayed tokens, bad issuer/audience/nonce and cross-user cart merge denied. | Documented; identity E2E not run |
| V24 | B06, R08 | No voluntary returns or exchanges; legally required remedies, payment error refunds and chargeback handling remain. Refund alone cannot restock. | Documented; legal/process approval and runtime not run |
| V25 | B07, R09 | Automated tax module deferred; legal tax obligations remain. Preserve approved manually determined tax/invoice fields; no live payment without lawful operational process. | Documented; qualified tax/legal review not performed |
| V26 | B08, R07/R13 | Hosting provider optional during local development; warehouse address/location, contact phone and contact email required independently of hosting before active warehouse fulfillment. Missing active-source origin/contact fields block its dispatch export, not anonymous browsing or local fixtures. | Documented; export/warehouse runtime not run |

## Hybrid scenario review

H01–H10 are release-scope requirements; R15–R20, D11–D14, Q15–Q20, T13–T17 and PG11 trace their proposed controls and unresolved decisions. Each scenario below is documentary design coverage only: runtime Not run. No supplier/provider API, real database or application test was executed.

| ID | Scenario | Expected design outcome / evidence | Review result |
|---|---|---|---|
| V27 | Warehouse fulfillment | Warehouse-to-customer group uses PostgreSQL atomic reservation and once-only capture sale; source-aware external delivery report and tracking | Domain + hybrid workflow covered; runtime Not run |
| V28 | Dropshipping fulfillment | Supplier-to-customer group requires supplier confirmation/PO; supplier availability never becomes warehouse reserved stock | Domain + hybrid workflow covered; runtime Not run |
| V29 | Multi-supplier orders | One shared variant/line can allocate across suppliers; each PO/group scoped; partial confirmation cannot open all-order readiness | Domain + saga covered; runtime Not run |
| V30 | Multi-warehouse inventory | Same variant has independent location balances; aggregate ordered locks prevent cross-location oversell and misallocation | Domain + saga covered; runtime Not run |
| V31 | Mixed-source orders | Warehouse and supplier allocations commit locally together; all required sources gate collection/capture and multiple shipments aggregate by group | Domain + saga covered; runtime Not run |
| V32 | Supplier stock rejection | Reject affected allocation, block collection/capture, compensate accepted POs and reconcile/void payment before safe release | Failure table covered; runtime Not run |
| V33 | Supplier timeout | UNKNOWN submission retains stable reference, blocks blind resubmit/new charge; deadline triggers inquiry/manual escalation, not assumed cancellation | Failure table + PG11 covered; runtime Not run |
| V34 | Supplier price changes | Preserve original display/USD and supplier cost snapshots; authorized loss absorption or safe consented replacement, no silent price increase | Failure table + Q19 covered; runtime Not run |
| V35 | Partial fulfillment | Multiple shipments and group quantities remain independent; one delivered group cannot mark order fully fulfilled; cancellations close explicitly | Aggregation + quantity invariants covered; runtime Not run |
| V36 | Supplier fulfillment failure after payment | Preserve capture, stop affected group, approved reroute or original-USD refund; no second charge or automatic restock | Compensation + finance covered; runtime Not run |
| V37 | Refund/reconciliation scenarios | Partial/whole customer USD refunds, supplier credits/payables, payout FX/fees and chargeback overlap reconcile separately; unknown refund holds capacity | Payment + failure table covered; runtime Not run |
| V38 | Duplicate supplier order prevention | Crash after submit/manual duplicate keeps same operation key/reference; unknown remote effect reconciles before another PO | Domain + saga covered; runtime Not run |
| V39 | Warehouse reservation concurrency | Last-piece/multi-location race has bounded winners, no negative balance, all-local rollback; capture/expiry cannot duplicate movements | Domain + atomic boundaries covered; real PostgreSQL Not run |
| V40 | Authorization/capture capability gate | Unsupported capability disabled; authorization not PAID; expiry/void/capture UNKNOWN reconciles, no second charge; confirm-first immediate capture requires real evidence | PG11 timing comparison covered; sandbox Not run |
| V41 | Supplier and warehouse permissions | Cross-source PO/location/shipment/export access denied; forged callbacks/client costs cannot authorize money; secret and recipient PII minimized | T13–T17 + API grants covered; security runtime Not run |
| V42 | Local versus production readiness | Synthetic hybrid sources require no warehouse ownership/registration/production merchant account; production payments need legal/provider approvals and dispatch needs active source readiness | H10 + readiness contracts covered; external approval Not run |

## Documentation checks and limits

The standard-library verifier checks 11 Markdown documents (two references and nine architecture documents), local file links, titles, fences and NUL bytes. It checks baseline policies, H01–H10/R01–R20/D01–D14/Q01–Q20/T01–T17/PG01–PG11/V01–V42 and all 15 stages. Hybrid source/procurement/payment/permission/readiness contracts are checked in their owning documents; scenario rows must retain their named topic and concrete expected-outcome text. Negative fixtures remove contracts, rows and scenario outcomes, inject known contradictions, and break structure; synthetic Decimal examples remain documentation arithmetic only.

Bounded text checks cannot prove semantic consistency in all languages, runtime safety, supplier enforceability, legality, external links/anchors or Mermaid rendering. This revision adds no new provider claim or fresh public-source review; historical links remain dated in payment-feasibility.md. Manual cross-document review is required. No migrations, dependencies, application or production configuration changed.

## Commands executed and results

| Command / action | Actual result |
|---|---|
| `git status --short --branch`, `git remote -v`, focused `cat`/`sed`/`rg` reads | Clean initial worktree on `docs/stage-0-revision`, tracking origin; expected GitHub repository confirmed; references and all 15 stages reviewed |
| Temporary Python editing scripts and focused `git diff` reviews | Twelve requested files revised; early editing-script assertions caught unmatched replacement text and were corrected before rerun; no application or dependencies created |
| `python3 docs/architecture/verify_docs.py` | PASS, exit 0: 11 documents, baseline/hybrid traceability, stages 0–14, source/payment/readiness contracts and scenario coverage |
| `python3 docs/architecture/verify_docs.py --self-test` | PASS, exit 0: 467 self-checks, including negative hybrid contract/scenario/traceability/contradiction fixtures and fixture-restoration check. Earlier completed runs passed 439 and 442 checks as coverage expanded |
| `git diff --check` | Initially failed on trailing whitespace in changed Arabic Markdown lines; corrected. Latest completed run PASS, exit 0 |
| Source/domain/security review | Superseded single-pool and universal warehouse prerequisites; separated supplier commitments from stock and authorization from capture; corrected commercial prerequisites to preserve local development without registration/configuration |

Application lint/typecheck/unit/integration/API/E2E/security/concurrency, PostgreSQL migrations, supplier APIs and payment sandbox: **Not run**; no application, dependencies, database or integration implemented. No fresh public-source verification, legal/tax/PCI assessment or production configuration performed. Documentary checks do not prove remote supplier stock, provider capabilities or runtime security.

Modified files: `AGENTS.md`, `ECOMMERCE_MASTER_REFERENCE.md`, and under `docs/architecture/`: `requirements.md`, `domain-model.md`, `system-design.md`, `workflows.md`, `security-privacy.md`, `payment-feasibility.md`, `stage-plan.md`, `verification.md`, `README.md`, `verify_docs.py`.

Git workflow: reviewed documentation only is to be committed/pushed on `docs/stage-0-revision` after successful verification. Exact commit SHA and push result are reported in the handoff after those actions; they cannot be embedded in the same commit without self-reference. No merge or Stage 1 is authorized.

## Remaining blockers

- Q01–Q10/Q14–Q20: product/category restrictions and source/service configuration; routing/splits, confirmation freshness/deadlines/enforceability, safe cancellation, partial fulfillment consent, pricing/loss limits and supplier liability/refund ownership.
- PG01–PG11: actual merchant/currency/3DS/webhook/refund/payout and authorization/capture or immediate-capture evidence. No provider selected. Production activation needs applicable legal/provider approvals; local development/synthetic sandbox fixtures do not require registration or production accounts. Provider-issued authorized access may be needed for real sandbox tests.
- FX source/TTL/rounding/accounting, lawful manual tax/invoice process, legal remedies/disputes and shipping/discount/refund allocations; no fixed exchange rate or voluntary returns/exchanges introduced.
- Supplier/warehouse permissions, processor/privacy/retention agreements, delivery contracts and origin/contact readiness, operational staff/escalation runbooks and scale/recovery targets.
- Explicit owner acceptance of revised architecture before merge or Stage 1. Passing documentation tests and pushing this branch cannot grant acceptance.

## Revised Stage 0 report

```text
Stage: 0 — Hybrid e-commerce architecture revision, master version 1.2
Work completed: Hybrid sources, procurement, reservations, payment timing,
  groups/shipments/tracking, compensation, permissions and readiness documented.
  Currency/card/FX/security policies preserved. Stage 1 has not started.
Files changed: AGENTS.md; ECOMMERCE_MASTER_REFERENCE.md; nine architecture
  Markdown documents; docs/architecture/verify_docs.py (12 total).
Tests added: Hybrid contract/traceability/scenario checks and negative fixtures;
  V27–V42 future runtime scenarios. See actual command results above.
Commands executed: See actual command/result table above.
Results (Passed/Failed/Not run): Documentation verifier and whitespace check
  PASS; self-tests PASS (467 checks). Application,
  provider/supplier sandbox, database, security and concurrency runtime Not run
  because this scope creates no executable application or integrations.
Security review and risks: Documentation threat review T13–T17; source IDOR,
  credential/PII leakage, stale supplier evidence, duplicate PO/capture and paid
  fulfillment failure addressed by proposed controls, not implementation proof.
Database/migrations checked: Logical relationships/keys/quantity/currency and
  transaction invariants reviewed; no migration created/applied or DB run.
Known issues: Remaining blockers above; merchant/supplier evidence and owner
  decisions absent. No real provider capability or supplier hold assumed.
Acceptance gate: FAIL — documentation verification does not close design
  decisions or explicit owner acceptance. Commercial/legal evidence remains
  mandatory at provider integration and production activation gates.
Approval required before next stage: Yes; wait for owner acceptance of Stage 0
  and explicit authorization for Stage 1. Do not merge.
```
