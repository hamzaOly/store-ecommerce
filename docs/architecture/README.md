# Stage 0 — Requirements analysis and architecture

> **GLOBAL EDITION (this branch, owner change request 2026-12-29):** [release-global.md](release-global.md) is the current design: JOD and USD, any country, Google sign-in and PayPal sandbox. It has nothing to do with the Kuwait store. Everything below about Kuwait, KWD or a single market is history of another edition.

> **CURRENT v1.5 RELEASE (owner-approved change request):** [Kuwait-only KWD manual wallet/WhatsApp operational design](release-v1.5.md) supersedes conflicting historical Jordan/JOD/USD/Visa launch statements below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


Date: 2026-11-22 (Asia/Amman). Status: draft for owner review; **Stage 0 acceptance gate FAIL / pending decisions and approval**. Stage 1 has not started.

Authority: [AGENTS.md](../../AGENTS.md) and [ECOMMERCE_MASTER_REFERENCE.md](../../ECOMMERCE_MASTER_REFERENCE.md), particularly sections B, C, D Stage 0, and E. These documents remain authoritative. This revision incorporates owner-approved B01–B08 and the requested H01–H10 hybrid release scope and elaborates remaining proposals without changing stage order.

## Deliverables

| Document | Purpose |
|---|---|
| [Requirements and decisions](requirements.md) | Scope, use cases, traceability, role matrix, owner questions, proposed decisions |
| [Components and API boundaries](system-design.md) | Trust boundaries, module ownership, deployment proposal, API contracts |
| [Domain and database model](domain-model.md) | Logical ERD, records, constraints, monetary and historical invariants |
| [Reservation and payment workflows](workflows.md) | State transitions, atomic operations, failures, refunds, reconciliation |
| [Security and privacy](security-privacy.md) | Threat model, mitigations, residual risks, data handling |
| [Payment feasibility](payment-feasibility.md) | Public evidence, commercial unknowns, selection gates |
| [Global edition](release-global.md) | Current design of this branch: JOD and USD, any country, Google and PayPal sandbox |
| [Verification and stage report](verification.md) | Executable documentation checks, scenario review, results and acceptance gate |
| [Stages 0–14](stage-plan.md) | Dependencies, evidence and approval gates, without implementing later stages |
| [Documentation verifier](verify_docs.py) | Standard-library checks for links, document structure and coverage identifiers |

## Scope and review process

Only documentation and its verification are created. No app, schema migration, environment, payment account, integration, dependency installation or deployment is created. BD17/BD18 approve the core stack, modular monolith and local platform; remaining technical choices need owner approval. Approved B01–B08 are recorded; remaining operational and design questions are explicitly unresolved.

Stage 0 acceptance requires approved product/market/currency/shipping/cancellation/refund and role scope; reviewed use cases, ERD, API boundaries, payment and failure flows; accepted threat/privacy model and remaining technology details (core stack approved by BD17); and approved payment selection criteria, conditional timing/fallback policy and evidence gates. Version 1.3 preserves the separation of local design acceptance from provider integration and production activation: commercial registration/account approval is not a prerequisite for local development. Merchant-specific evidence is mandatory when selecting/integrating a provider; production legal/provider approvals are mandatory before activation. Documentary feasibility never substitutes for those later gates.

Owner review starts with remaining P0 details in Q01–Q10 and Q14–Q20; hosting selection alone does not block local development. See requirements.md. Record explicit answers and approval in this package before Stage 1. Do not infer approval from silence or a passing documentation check.

## Revision status

Branch: `docs/stage-0-revision`. See [approved baseline](../../ECOMMERCE_MASTER_REFERENCE.md#approved-business-baseline--2026-11-17) and [revised report](verification.md). Physical-only, external delivery/reporting, Visa/Mastercard-only USD charging, JOD/KWD display with immutable FX, anonymous cart then Google/Apple login, statutory/payment/dispute remedies without voluntary returns/exchanges, deferred automated tax and hosting-independent source-aware warehouse/supplier configuration are aligned. No provider selected, no merge, no Stage 1, no application/dependencies/production changes.

<a id="hybrid-architecture-revision--master-version-13"></a>

## Hybrid architecture revision — master version 1.4

Release one supports Warehouse fulfillment and Dropshipping fulfillment together: multiple warehouses/locations, multiple suppliers/offers per shared variant, multi-supplier orders, mixed-source orders and multiple shipments. Supplier-reported availability is not guaranteed reserved stock. PostgreSQL atomic warehouse reservations remain separate from supplier confirmation/PO commitments. Manual supplier operation is required; supplier API integrations are optional. Required groups complete independently and all must be delivered before full order fulfillment; partial cancellation cannot masquerade as full delivery.

Read [H01–H10](../../ECOMMERCE_MASTER_REFERENCE.md#hybrid-release-baseline--2026-11-21), [R15–R20 / D11–D14 / Q15–Q20](requirements.md), [source model](domain-model.md), [supplier saga](workflows.md), [payment timing / PG11](payment-feasibility.md), [T13–T17](security-privacy.md) and [V27–V42 plus actual checks](verification.md). BD08 selects conditional immediate capture before supplier confirmation, superseding the confirm-first preference; authorization/capture remains an unselected historical alternative. Neither is a claimed provider feature. Read BD01–BD13 in the master and the v1.3 contracts in each document. Currency/FX and hosted Visa/Mastercard/3DS policies remain binding; no provider selected.

Local development/synthetic sandbox fixtures require no physical warehouse, commercial registration or production merchant configuration. Actual sandbox access may be provider-issued. Production payments require applicable legal/provider approvals and dispatch requires active source origin/contact readiness. The branch remains `docs/stage-0-revision`; commit/push documentation after verification is requested, merge and Stage 1 are prohibited pending owner approval. Stage 0 acceptance gate FAIL remains independent of passing documentation checks.

## v1.3 review entry point

[BD01–BD13](../../ECOMMERCE_MASTER_REFERENCE.md#stage-0-v13-business-decisions--2026-11-22) select supplier-neutral domestic hybrid fulfillment, configurable sourcing, explicit role families, conditional immediate capture before supplier confirmation, no voluntary customer cancellation, dynamic pre-payment shipping, alternatives then available-item continuation/original-USD partial or full refunds, supplier SLAs and merchant loss absorption controls. This supersedes prior confirm-first normative wording; payment capabilities and activation remain unapproved. Technical documentation is English; customer Arabic/English RTL/LTR is preserved. Review new V43–V55 and T18–T21, the action matrix and operational/design readiness split before owner acceptance.

## v1.4 owner decisions and learning plan

[BD14–BD18](../../ECOMMERCE_MASTER_REFERENCE.md#stage-0-v14-owner-decisions--2026-11-22) add Finance refund handling with additional Store Owner approval for large refunds, minimum-cost local development, fewer than 100 initial products, the approved React/TypeScript/NestJS/PostgreSQL/Prisma/Redis/Docker modular monolith, and Ubuntu with Docker Engine and Docker Compose. Thresholds, dependency versions, traffic/capacity and production costs are unselected. No paid local service prerequisite and no production approval is inferred.

Read [responsibilities/tradeoffs](system-design.md#v14-approved-technology-responsibilities-and-local-boundaries), [refund controls](workflows.md#v14-refund-approval-and-deadline-controls), [security review](security-privacy.md#v14-local-container-and-refund-security-review), [Stage 1 learning checklist](stage-plan.md#stage-1-learning-checklist--v14) and [verification](verification.md). Every future implementation step must explain its purpose/tradeoffs and show actual tests, failure cases and recovery. This update documents the plan only; Stage 1 has not started. B01–B08, H01–H10, BD01–BD13 and customer Arabic/English RTL/LTR remain binding. Stage 0 acceptance gate FAIL remains pending explicit owner approval.


## v1.5 current release authority

Read [release-v1.5.md](release-v1.5.md) **before all historical B/H/BD requirements**. Kuwait-only, KWD-only and manual electronic-wallet Finance verification replace Jordan/JOD/USD/card checkout for release one. Customer manually sends prefilled Finance WhatsApp, the order is already visible in Finance dashboard, and Sales receives internally verified paid orders with a separate optional manual Sales WhatsApp message. Phone OTP login is an alternative to Google/Apple. The old verifier contains historical-policy tests and cannot alone validate v1.5 until adapted. Stage 0 acceptance still FAIL.
