# Stage boundaries and acceptance evidence

Planning map derived from the complete master plan, stages 0–14. This is a dependency review, not permission to execute any future stage. Each stage requires a real report of appropriate lint/typecheck/tests/security findings, database checks where applicable, updated documentation and explicit owner approval before the next stage.

| Stage | Scope / dependencies | Required evidence before approval |
|---|---|---|
| 0 | Requirements, use cases, ERD, flows, APIs, threats/privacy, technology and merchant payment selection | Documentary review/checks; close P0 questions and provider evidence; owner approves scope/design; currently FAIL |
| 1 | Approved isolated environments, least privilege, private DB/Redis, Secrets Manager, TLS/WAF, non-root containers, backup/monitoring and dependency/image scans | Reachability, secret/build exposure, TLS/privilege tests, encrypted backup restore; discovered Critical/High findings resolved |
| 2 | Approved domain model → Prisma/PostgreSQL migrations, FKs/uniqueness/checks, encrypted fields where needed, protected history | Real DB constraints, SQLi, commit/rollback, concurrency, uniqueness, encryption/access checks |
| 3 | Users, secure server sessions, MFA, CSRF protections, scoped permissions, reset/revocation and audit baseline | Auth/role/ownership matrix, expired/stolen/reset sessions, MFA/rate limiting, role-tampering denial |
| 4 | Customer Arabic/English RTL/LTR mobile UI, catalog/search/filter/cart/checkout presentation | Components, keyboard/accessibility, mobile/desktop, locale, performance and browse-to-cart E2E; no claim of live payment before Stage 7 |
| 5 | Authorized product/variant/image/cost management, archive and journaled inventory | Negative/bad input, image validation, concurrent adjustments, permissions, balance-to-movement reconciliation |
| 6 | Server cart validation, atomic checkout/reservations and pending order/payment contract | Last-piece races, all-item rollback, price tampering, duplicate keys, expiry/pending/late-payment simulations; adapter contract fixtures only |
| 7 | Selected provider hosted Visa/3DS, signed notifications, authenticated verification, refunds/reconciliation | Actual authorized sandbox integration for success/decline/3DS/network loss/forgery/duplicates/order/money mismatch, late capture, DB crash and refunds |
| 8 | Privacy-approved checkout risk telemetry and proportionate fraud actions | Changed IP/session, session ownership, automation/rate abuse, concurrent login and step-up; no screen/device spying claims |
| 9 | Staff UI and workflows with scoped order/customer/product/finance/inventory access | Backend and UI role matrix, refund authorization, separation of duties and audit coverage |
| 10 | Currency-separated financial reports, immutable costs/prices, actual fees/refunds/COGS/tax/FX policy | Master reference profit and boundary rounding, partial refunds, cost edits, provider settlement matching |
| 11 | Approved promotion stacking/eligibility/quota policy and coupons | Invalid/expired/reused coupon, ineligible product/country/customer, quota race and no negative payable amount |
| 12 | Central audit governance, retention/access/reporting and security exports | Required event coverage, secret/PII redaction, ordinary delete/update denial, authorized filter/export |
| 13 | Full staging regression, ASVS/API security review, SCA/ZAP/Semgrep, load/recovery and independent authorized pentest | Mandatory checks pass, target 90% critical-logic coverage with all inventory/payment transitions, zero unresolved discovered Critical/High, no duplicate effects/oversell and successful restore |
| 14 | Approved production config, staged rollout, reconciliation/alerts/on-call, backup/rollback | Smoke/recovery/rollback/alert drills, provider matching and explicit production approval; ongoing monitoring |

## Dependency clarifications

Required security and audit are implemented alongside each feature; Stage 12 adds centralized reporting and governance, rather than postponing all audit recording. Stage 6 defines and simulates the payment adapter contract; Stage 7 implements and validates the external provider. Stage 4 checkout UI can use fixtures until its backend exists. Stage 2 models finance/promotion structures, while Stages 10/11 add complete rules/reports/UI; basic correct money snapshots and deduplication are required when first taking payment. These are sequencing clarifications proposed for approval, not a reordering of stages.

Do not start application scaffolding, infrastructure provisioning, dependency installation, DB migrations, payment accounts or live transactions during Stage 0. Reopen affected decisions if owner answers change inventory scope, currency routing, eligibility or privacy design. New material scope requires explaining decisions, risks and verification before implementation.
