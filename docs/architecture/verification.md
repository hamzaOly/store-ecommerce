# Stage 0 revision verification and report

Date: 2026-11-17 (Asia/Amman). Branch: `docs/stage-0-revision`. This report supersedes the 2026-11-16 draft's environment/test results; Git is available in this session. Documentation-only revision; Stage 1 has not started.

## Approved requirement alignment

B01–B08 in the master are owner-approved. Product type, external delivery/reporting, card brands, display/charge currency direction, authentication sequence, no voluntary returns/exchanges, deferred automated tax and optional local hosting are resolved business decisions. Remaining implementation choices do not reopen these decisions. Warehouse configuration is required independently of hosting: actual address/location, phone and email are due before fulfillment readiness, while local design uses synthetic data.

## Scenario review

Review results are design coverage, never claims of running application behavior.

| ID | Requirements / threats | Design review scenario and expected result | Review result |
|---|---|---|---|
| V01 | R03, T02 | Add item to cart; stock unchanged. Begin checkout; only reserved rises. | Covered by workflow steps 1/2; runtime not run |
| V02 | R03, R04, T03/T05 | Fake variant, mismatching product, negative quantity, changed client price or inactive item rejected/repriced server-side. | Covered by API/domain/checkout validation; runtime not run |
| V03 | R06, T02 | Available 5, first reservation 3 succeeds; second reservation 4 fails. Last-piece race has one winner. | Sorted locks and atomic check specified; real DB concurrency not run |
| V04 | R04, R06, T02/T10 | Multi-item failure or crash during checkout/settlement rolls back all related rows; retry finds one result. | Transaction boundaries and business unique guards specified; runtime not run |
| V05 | R05, R06, T01 | Valid provider success settles exact order once: on_hand and reserved both fall by sold quantity. | Verification and settlement specified; sandbox not run |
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
| V18 | R02, R05, R14, T01/T12 | Provider supports merchant/legal entity, USD charging, JOD/KWD display, Visa/Mastercard only and 3DS; selected stack/scope/policies explicitly approved. | **OPEN / blocks Stage 0 gate**: public technical discovery only, commercial evidence and owner decisions absent |

| V19 | B01–B03, R01/R05/R07 | Physical products only; hosted Visa/Mastercard only; external delivery company with structured delivery reports. Reject other methods and duplicate/ineligible dispatch. | Documented; runtime and merchant activation not run |
| V20 | B04, R02/R05, T01/T12 | Display JOD/KWD and charge USD; preserve FX source/timestamp/direction/policies. Wrong USD cents/currency/account/order rejected even if display amount matches. | Documented; synthetic decimal checks only |
| V21 | B04, R04/R06, T01/T12 | Expired/stale/invalid/future rate blocks submission; expiry during PENDING/UNKNOWN retains original amount/hold; never silently requote or create second charge. | Documented; runtime concurrency/provider semantics not run |
| V22 | B04/B06, R08/R09 | Full/partial refund uses original USD capture; allocated cents sum exactly; refund/chargeback overlap held; reconcile payout FX/fees separately. | Documented; provider/finance runtime not run |
| V23 | B05, R03/R04/R12, T03/T04 | Anonymous browse/cart succeeds; Google or Apple after cart confirmation required before checkout/payment. Forged/replayed tokens, bad issuer/audience/nonce and cross-user cart merge denied. | Documented; identity E2E not run |
| V24 | B06, R08 | No voluntary returns or exchanges; legally required remedies, payment error refunds and chargeback handling remain. Refund alone cannot restock. | Documented; legal/process approval and runtime not run |
| V25 | B07, R09 | Automated tax module deferred; legal tax obligations remain. Preserve approved manually determined tax/invoice fields; no live payment without lawful operational process. | Documented; qualified tax/legal review not performed |
| V26 | B08, R07/R13 | Hosting provider optional during local development; warehouse address/location, contact phone and contact email required independently of hosting before fulfillment. Missing fields block dispatch export, not anonymous browsing. | Documented; export/warehouse runtime not run |

## Documentation checks and limits

The standard-library verifier checks 11 Markdown documents: both authoritative references plus nine architecture documents. It checks titles, local file links, balanced fences, NUL bytes, traceability B01–B08/R/D/Q/T/PG/V and stages 0–14. Bounded textual policy checks cover the baseline in the master, requirements, components, workflows, threats and stage map, plus narrower agent/domain/provider/report contracts. Known obsolete English assertions are rejected. Self-tests mutate actual document fixtures to remove each checked policy/contract, inject contradictory policies, remove a requirement/stage and break structure/links. Exact Decimal examples use synthetic rates to demonstrate proposed rounding, not production FX.

These checks cannot prove arbitrary semantic consistency or detect every contradictory paraphrase (especially across languages). Manual cross-document review remains required. Link anchors, external link availability beyond four public provider pages, Mermaid rendering, runtime financial correctness, legal compliance and security implementation are not validated by the verifier.

## Commands executed and results

| Command / action | Actual result |
|---|---|
| `pwd`, `git status --short`, `git branch --show-current`, `rg --files` with Markdown/test/manifest filters | Passed; initial branch main, clean worktree, references plus architecture documents/verifier found |
| `git switch -c docs/stage-0-revision` | First failed: sandbox could not write .git/refs. Rerun with approved escalation passed; all edits performed on requested branch |
| `cat AGENTS.md`, `cat ECOMMERCE_MASTER_REFERENCE.md`, architecture `cat` reads, `sed -n '165,310p' ECOMMERCE_MASTER_REFERENCE.md`, `tail -40 docs/architecture/workflows.md` | Read/review completed; large combined outputs truncated, focused reads and diff review used for affected sections |
| Official provider hosted-page, webhook, status-guidelines and API-Key pages via read-only web opens | Four pages reopened; references and limitations in payment-feasibility.md; no merchant/payment API or account action |
| `python3 /tmp/revise_stage0.py`, `python3 /tmp/revise_stage0_detail.py`, inline Python documentation/verifier edits | Completed; documentation and documentary verifier only; no application generated |
| `rg -n 'OPEN\|unresolved\|Visa\|currency\|tax\|return\|hosting\|password\|Q0\|NUMERIC' AGENTS.md ECOMMERCE_MASTER_REFERENCE.md docs/architecture/*.md` and focused `git diff` reviews | Completed; obsolete currency/guest/return/hosting statements revised; known open details retained |
| `python3 docs/architecture/verify_docs.py` | Final PASS, exit 0: 11 documents, traceability/stages, business wording/contracts and known contradictions |
| `python3 docs/architecture/verify_docs.py --self-test` | Final PASS, exit 0: 186 self-checks, including negative fixtures and synthetic decimal examples |
| Initial runs of the preceding two commands | Failed while developing checks: severity-bearing threat rows, valid phrasing mismatches, and fixture omitted verifier link target. Corrected checker/fixtures and explicit policy wording, then reran. No outstanding test failures |
| `git diff --check` | First failed on changed Markdown hard-break trailing spaces inherited from source style; changed lines normalized; final PASS, exit 0 |
| `git diff --stat`, `git status --short`, `git branch --show-current`, `rg --files docs/architecture` | Passed; 12 intended files changed on docs/stage-0-revision. Temporary interpreter cache from diagnostic import removed |

Recorded final verifier output:

```text
PASS: 11 documents; titles, local file links, balanced fences and NUL checks
PASS: B01–B08, R01–R14, D01–D10, Q01–Q14, T01–T12, PG01–PG10, V01–V26; stages 0–14
PASS: approved policy wording, domain/provider contracts and known contradiction checks
LIMIT: bounded textual checks only; no runtime, legal, external-link, anchor or Mermaid rendering proof
PASS: 186 self-checks (structure, policy/contract removal, contradictions, traceability, synthetic decimal examples)
```

Checks not performed: application lint/typecheck/unit/integration/API/E2E/security/concurrency; database/migration execution; dependency/container scans; identity/provider sandbox; FX-feed integration; delivery exports; legal/tax/PCI assessment; Mermaid rendering or comprehensive external-link/anchor checking. No application/dependencies/services were created, so runtime checks have no target. This is a documentation security review only. No production services configured, provider selected, merge, or Stage 1 work performed.

## Remaining blockers

- Merchant legal entity/bank/account eligibility and PG01–PG10 evidence, especially USD presentment, exact verification fields, Visa/Mastercard-only restrictions, 3DS, refund/dispute and payout/FX contracts. No provider selected.
- FX source/freshness/TTL, precision/rounding/allocation proposal and disclosure/accounting basis; reservation/provider lifetime, safe retry/expiry and late-capture escalation.
- Physical catalog categories/restrictions, warehouse count/allocation, delivery company/coverage/pricing and final structured report/handoff contract. Actual warehouse values are needed before fulfillment; hosting selection is not required for local development.
- Cancellation/remedy/manual tax/invoice policies with qualified legal/accounting review, finance role/approval limits, dispute/reconciliation ownership and deadlines.
- Identity configuration/recovery/linking/cart merge rules; privacy/retention/processor review; technology/scale/recovery objectives and owner acceptance of the revised design. Hosted data regions/provider due before hosted deployment.
- Explicit owner approval before merging or moving to Stage 1. Documentary success alone does not grant approval.

## Revised Stage 0 report

```text
Stage: 0 — Requirements alignment and architecture revision
Work completed: B01–B08 incorporated into authoritative references and all
  affected architecture documents; display/USD/settlement and immutable FX
  design, identity/cart boundary, external delivery/warehouse and remedy/tax
  scope revised. Provider remains unselected. Stage 1 has not started.
Files changed: AGENTS.md; ECOMMERCE_MASTER_REFERENCE.md; all nine architecture
  Markdown documents; docs/architecture/verify_docs.py (12 files total).
Tests added: Policy/contract/obsolete-wording consistency checks; negative
  mutation fixtures and synthetic exact-decimal rounding examples; V19–V26
  future scenarios alongside revised V01–V18.
Commands executed: See the executed command/result table in this report.
Results (Passed/Failed/Not run): Documentation verifier PASS (11 documents),
  self-tests PASS (186 checks), git diff --check PASS. Initial development/check
  failures corrected; no outstanding documentation test failures. Application,
  infrastructure, database and provider checks Not run as detailed above.
Security review and risks: Design review only; USD field mismatches, stale FX,
  duplicate charge/refund/dispute, cart/identity takeover and delivery export
  leakage addressed by proposed controls; no implementation security scan.
Database/migrations checked: Logical fields, relationships, precision and
  invariants reviewed; no DB/migration created, applied or runtime-tested.
Known issues: Remaining blockers above. No merchant-specific provider evidence,
  operational/legal approval or executable system behavior established.
Acceptance gate: FAIL — revised documents ready for review after checks;
  outstanding evidence/decisions and explicit owner acceptance still required.
Approval required before next stage: Yes; owner must explicitly approve Stage 0
  and authorize Stage 1. No merge without owner approval.
```
