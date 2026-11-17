# Stage boundaries and acceptance evidence

Planning map derived from the complete master plan, stages 0–14. This is a dependency review, not permission to execute any future stage. Each stage requires a real report of appropriate lint/typecheck/tests/security findings, database checks where applicable, updated documentation and explicit owner approval before the next stage.

| Stage | Scope / dependencies | Required evidence before approval |
|---|---|---|
| 0 | Approved B01–B08 alignment, remaining requirements, use cases, ERD, flows, APIs, threats/privacy, technology and merchant payment selection | Documentary review/checks; close P0 questions and provider evidence; owner approves scope/design; currently FAIL |
| 1 | Approved isolated local environments (hosting optional locally), later authorized hosted environments, least privilege, private DB/Redis, Secrets Manager, TLS/WAF, non-root containers, backup/monitoring and dependency/image scans | Reachability, secret/build exposure, TLS/privilege tests, encrypted backup restore; discovered Critical/High findings resolved |
| 2 | Approved domain model → Prisma/PostgreSQL migrations, FKs/uniqueness/checks, encrypted fields where needed, protected history | Real DB constraints, SQLi, commit/rollback, concurrency, uniqueness, encryption/access checks |
| 3 | Google/Apple customer identity after cart confirmation, anonymous cart transfer, secure server sessions, MFA, CSRF protections, scoped permissions, reset/revocation and audit baseline | Auth/role/ownership matrix, expired/stolen/reset sessions, MFA/rate limiting, role-tampering denial |
| 4 | Customer Arabic/English RTL/LTR mobile UI, catalog/search/filter/cart/checkout presentation | Components, keyboard/accessibility, mobile/desktop, locale, performance and browse-to-cart E2E; no claim of live payment before Stage 7 |
| 5 | Authorized product/variant/image/cost management, archive and journaled inventory | Negative/bad input, image validation, concurrent adjustments, permissions, balance-to-movement reconciliation |
| 6 | Server cart validation, atomic checkout/reservations and pending order/payment contract | Last-piece races, all-item rollback, price tampering, duplicate keys, expiry/pending/late-payment simulations; adapter contract fixtures only |
| 7 | Merchant-verified provider hosted USD Visa/Mastercard only with 3DS, immutable FX, signed notifications, authenticated verification, refunds/reconciliation | Actual authorized sandbox integration for success/decline/3DS/network loss/forgery/duplicates/order/money mismatch, late capture, DB crash and refunds |
| 8 | Privacy-approved checkout risk telemetry and proportionate fraud actions | Changed IP/session, session ownership, automation/rate abuse, concurrent login and step-up; no screen/device spying claims |
| 9 | Warehouse settings and structured external delivery reports; staff UI and workflows with scoped order/customer/product/finance/inventory access | Backend and UI role matrix, refund authorization, separation of duties and audit coverage |
| 10 | Display JOD/KWD, USD capture and settlement financial reports; automated tax module deferred, legal duties retained; immutable costs/prices, actual fees/refunds/COGS/approved manual tax/FX policy | Master reference profit and boundary rounding, partial refunds, cost edits, provider settlement matching |
| 11 | Approved promotion stacking/eligibility/quota policy and coupons | Invalid/expired/reused coupon, ineligible product/country/customer, quota race and no negative payable amount |
| 12 | Central audit governance, retention/access/reporting and security exports | Required event coverage, secret/PII redaction, ordinary delete/update denial, authorized filter/export |
| 13 | Full staging regression, ASVS/API security review, SCA/ZAP/Semgrep, load/recovery and independent authorized pentest | Mandatory checks pass, target 90% critical-logic coverage with all inventory/payment transitions, zero unresolved discovered Critical/High, no duplicate effects/oversell and successful restore |
| 14 | Approved production config, staged rollout, reconciliation/alerts/on-call, backup/rollback | Smoke/recovery/rollback/alert drills, provider matching and explicit production approval; ongoing monitoring |

## Dependency clarifications

Required security and audit are implemented alongside each feature; Stage 12 adds centralized reporting and governance, rather than postponing all audit recording. Stage 6 defines and simulates the payment adapter contract; Stage 7 implements and validates the external provider. Stage 4 checkout UI can use fixtures until its backend exists. Stage 2 models finance/promotion structures, while Stages 10/11 add complete rules/reports/UI; basic correct money snapshots and deduplication are required when first taking payment. These are sequencing clarifications proposed for approval, not a reordering of stages.

Do not start application scaffolding, infrastructure provisioning, dependency installation, DB migrations, payment accounts or live transactions during Stage 0. Reopen affected decisions if owner answers change inventory scope, currency routing, eligibility or privacy design. New material scope requires explaining decisions, risks and verification before implementation.

## Approved scope carried through stages

Physical products only. External delivery company with structured delivery reports in Stage 9; Stage 2 defines warehouse/report snapshots and Stage 5 respects approved allocation keys. Warehouse address/location, contact phone and contact email required independently of hosting before fulfillment readiness; hosting provider optional during local development. Hosted staging/production provider and data-region decisions must precede their deployment, not block all local development.

Stages 3/4/6 preserve anonymous browsing/cart, then Google or Apple authentication after cart confirmation and before checkout/payment. Stages 2/6/7/10 display JOD for Jordan / KWD for Kuwait and charge USD, preserving display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules; no fixed exchange rate. Stage 7 proves hosted Visa and Mastercard only, exact USD verification, quote expiry/retry, original-capture refunds and dispute/reconciliation paths.

No voluntary returns or exchanges at any stage. Legally required remedies, payment error refunds and chargeback handling remain in Stages 7/9/10. Automated tax module deferred; legal tax obligations remain; approve manual tax and invoice treatment before real commerce. Existing tax snapshot/report fields do not authorize an automated tax engine. The stage map is planning only: Stage 0 FAIL; Stage 1 prohibited until explicit owner approval; do not merge without approval.
