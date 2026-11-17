# Stage 0 — Requirements analysis and architecture

Date: 2026-11-17 (Asia/Amman). Status: draft for owner review; **Stage 0 acceptance gate FAIL / pending decisions and approval**. Stage 1 has not started.

Authority: [AGENTS.md](../../AGENTS.md) and [ECOMMERCE_MASTER_REFERENCE.md](../../ECOMMERCE_MASTER_REFERENCE.md), particularly sections B/ب, C/ج, D/د Stage 0, and E/هـ. These documents remain authoritative. This revision incorporates owner-approved B01–B08 and elaborates remaining proposals without changing stage order.

## Deliverables

| Document | Purpose |
|---|---|
| [Requirements and decisions](requirements.md) | Scope, use cases, traceability, role matrix, owner questions, proposed decisions |
| [Components and API boundaries](system-design.md) | Trust boundaries, module ownership, deployment proposal, API contracts |
| [Domain and database model](domain-model.md) | Logical ERD, records, constraints, monetary and historical invariants |
| [Reservation and payment workflows](workflows.md) | State transitions, atomic operations, failures, refunds, reconciliation |
| [Security and privacy](security-privacy.md) | Threat model, mitigations, residual risks, data handling |
| [Payment feasibility](payment-feasibility.md) | Public evidence, commercial unknowns, selection gates |
| [Verification and stage report](verification.md) | Executable documentation checks, scenario review, results and acceptance gate |
| [Stages 0–14](stage-plan.md) | Dependencies, evidence and approval gates, without implementing later stages |
| [Documentation verifier](verify_docs.py) | Standard-library checks for links, document structure and coverage identifiers |

## Scope and review process

Only documentation and its verification are created. No app, schema migration, environment, payment account, integration, dependency installation or deployment is created. Proposed technical choices below need owner approval. Approved B01–B08 are recorded; remaining operational and design questions are explicitly unresolved.

Stage 0 acceptance requires approved product/market/currency/shipping/cancellation/refund and role scope; reviewed use cases, ERD, API boundaries, payment and failure flows; accepted threat/privacy model and technology; and payment selection with merchant-specific commercial verification. Documentary technical feasibility alone cannot satisfy commercial verification.

Owner review starts with remaining P0 details in Q01–Q10 and Q14; hosting selection alone does not block local development. See requirements.md. Record explicit answers and approval in this package before Stage 1. Do not infer approval from silence or a passing documentation check.

## Revision status

Branch: `docs/stage-0-revision`. See [approved baseline](../../ECOMMERCE_MASTER_REFERENCE.md#approved-business-baseline--2026-11-17) and [revised report](verification.md). Physical-only, external delivery/reporting, Visa/Mastercard-only USD charging, JOD/KWD display with immutable FX, anonymous cart then Google/Apple login, statutory/payment/dispute remedies without voluntary returns/exchanges, deferred automated tax and hosting-independent warehouse configuration are aligned. No provider selected, no merge, no Stage 1, no application/dependencies/production changes.
