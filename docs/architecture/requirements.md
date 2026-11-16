# Requirements, proposals and owner decisions

Status: Stage 0 draft. References: master sections B/ب, C/ج, D/د (all stages), E/هـ and F/و. Requirement IDs below are local traceability labels, not replacements for the source.

## Scope and use cases

| ID | Required behavior and principal use cases | Acceptance example | Delivery stages |
|---|---|---|---|
| R01 | Customer browses categories, variants, images, search and filters; Arabic RTL / English LTR, mobile first, WCAG 2.2 AA target | Keyboard browsing works in both directions; archived item cannot be bought | 4, 5, 13 |
| R02 | Markets Jordan/Kuwait; JOD/KWD, three decimal places, server pricing | Reject unsupported country/currency; preserve 1.001 exactly | 2, 4, 6, 10 |
| R03 | Customer maintains cart; server validates product/variant, positive quantity and current price | Tampered price ignored; cart does not reserve anything | 5, 6 |
| R04 | Checkout validates, snapshots totals, atomically reserves stock and creates pending order | With 5 available, reservation of 3 succeeds and competing 4 fails | 2, 6 |
| R05 | Visa on external hosted page with provider/bank 3DS; signed webhook and authenticated provider lookup | Forged success redirect cannot mark paid; valid payment settles once | 7 |
| R06 | Safe expiry, cancellation, retry and outage recovery; no overselling or double stock deduction | Pending provider status retains reservation; duplicates do not repeat sale | 6, 7, 14 |
| R07 | Customer views own orders/invoices; staff manage catalog, inventory, orders and users under backend RBAC | Customer B cannot retrieve customer A's invoice; product staff cannot refund | 3, 9 |
| R08 | Full/partial refund workflow with distinct return/restock decisions | Two refunds cannot exceed captured funds; refund alone adds no stock | 7, 9, 10 |
| R09 | Financial snapshots, costs, discount, fees, shipping, taxes and currency-separated reports | Historical price survives catalog edit; reference profit is 6.500 JOD | 2, 5, 10 |
| R10 | Promotions/coupons by time, product/category, country, quantity and customer eligibility | Expired coupon fails; concurrent redemptions respect usage cap | 11 |
| R11 | Sensitive actions and login/security events are attributable and retained without secrets | Trace actor/time/result/correlation; no password, session token or card data | 3 onward, 12 |
| R12 | Server checkout session and proportionate fraud signals; privacy assessment for collection | Stolen/other-user session denied; VPN alone is not automatic rejection | 3, 6, 8 |
| R13 | Environment isolation, private data services, TLS, least privilege, secrets management, backups and recovery | Restore succeeds; no frontend secret or publicly reachable DB/Redis | 1, 13, 14 |
| R14 | Actual appropriate tests, security review, evidence and explicit approval between stages | Mandatory failed check blocks transition; no production without approval | 0–14 |

Customer paths: browse → cart → checkout → hosted payment → pending/paid result → order/invoice; request cancellation or return subject to policy. Staff paths: MFA login → authorized catalog/stock action or order handling → audit; finance approves refunds and reconciles payment/fees; privileged staff administer scoped roles. Failure/recovery paths are first-class use cases in [workflows](workflows.md).

## Proposals requiring approval

| Decision | Proposal and rationale | Tradeoff / status |
|---|---|---|
| D01 | Retain proposed React/TypeScript, Tailwind, NestJS, PostgreSQL/Prisma, Redis, Docker and GitHub Actions | Matches master; versions and cloud vendor unselected; proposed |
| D02 | Modular monolith API with a separately runnable worker sharing domain services and DB | Easier atomic stock/payment/ledger writes; future extraction requires measured need; proposed |
| D03 | PostgreSQL is authoritative for stock, payment processing, sessions and financial records; Redis for cache/rate limiting | Cache loss cannot release stock or authorize a payment; DB session load needs measurement; proposed |
| D04 | NUMERIC(20,3) monetary storage with exact decimal arithmetic and currency on every amount-bearing record | Provider serialization and rounding must be proven; no binary float; proposed |
| D05 | Country-specific price lists, one country and one currency per immutable order; no automatic FX at checkout | Needs owner pricing/tax policy; consolidated FX reporting remains unapproved; proposed |
| D06 | Safe at-least-once delivery with durable inbox/outbox, DB uniqueness and atomic effect guards | Requires retry/reconciliation operations; no distributed exactly-once claim; proposed |
| D07 | Baseline server checkout/session audit begins with each sensitive feature; Stage 8 adds risk evaluation, Stage 12 reporting/governance | Preserves stage order and mandatory audit from first relevant feature; proposed dependency clarification |
| D08 | Do not select a payment provider until technical AND merchant-specific commercial gates pass | MyFatoorah is a candidate only; blocks Stage 0 acceptance |
| D09 | Proposed reservation timeout 15 minutes triggers reconciliation, never unconditional stock release | Provider lifetime and escalation policy unresolved; proposed |
| D10 | Keep finance, payment and fulfillment states separate; refund does not imply physical return | More explicit recovery states; avoids cancellation hiding money received; proposed |

## Proposed minimum permission matrix

All rights are backend checks on resource/action/ownership. No role-name shortcut grants unrestricted access. Multiple roles require explicit assignment and audit. This matrix awaits owner approval (Q07).

| Action | Customer | Product Manager | Inventory Manager | Finance Manager | Admin | Super Admin |
|---|---|---|---|---|---|---|
| Browse / own cart, checkout and order | Own only | — | — | — | — | — |
| Catalog edit/archive, images and selling price | — | Yes | Read | Read | Explicit grant | Explicit grant |
| Stock receipt/adjustment | — | — | Yes + reason | Read | Explicit grant | Explicit grant |
| Cost records and financial reports | — | — | — | Yes | Explicit grant | Explicit grant |
| Fulfillment / cancellation request handling | Own request | — | Scoped fulfillment | Read | Yes, policy checked | Explicit grant |
| Refund request / approval | Own request | — | — | Approval + reauthentication | Request only | Explicit audited finance grant |
| Staff and role administration | — | — | — | — | Scoped staff management | Privileged grants + reauthentication |
| Audit/security log review | — | — | — | Finance scope | Scoped read | Scoped read |
| Promotions | — | Proposed scoped grant | — | Read | Scoped grant | Explicit grant |

MFA is required for staff. Nobody may delete financial/audit history through normal APIs. Prevent self-escalation, delegating rights one does not hold, and removal of the last recovery-capable administrator. Refund threshold, dual approval and break-glass procedure need explicit policy. Bootstrap administrative identity is a controlled operation, not public registration.

## Owner questions and blocking decisions

Every answer is currently **OPEN**. P0 blocks Stage 0 acceptance and Stage 1 authorization. P1 is an implementation-detail follow-up that must close before its indicated stage. Legal/tax advice is not inferred from this technical design.

| ID | Priority / due | Decision needed; proposed option where useful |
|---|---|---|
| Q01 | P0 / Stage 0 | What products, variant attributes, restricted/perishable/digital goods, initial SKU volume and stock locations? Proposal: physical goods, one logical stock pool; no commitment without answer. |
| Q02 | P0 / Stage 0 | Merchant legal entity/bank country, seller of record, eligible Jordan/Kuwait accounts; which provider and written commercial evidence? See payment-feasibility.md. |
| Q03 | P0 / Stage 0 | Approve JOD for Jordan and KWD for Kuwait with independent prices? Tax-inclusive or exclusive, invoicing obligations, rounding, shipping taxes and reporting FX policy require owner/accountant confirmation. |
| Q04 | P0 / Stage 0 | Serviceable regions, carriers, delivery charges/times, address fields, cross-border shipping/customs and payer? Out-of-service addresses must be rejected before payment. |
| Q05 | P0 / Stage 0 | Cancellation cutoffs, return window/eligibility, full/partial refunds, shipping/fee deductions, damaged returns and stock inspection? |
| Q06 | P0 / Stage 0 | Approve reservation/payment lifetime and pending-payment escalation; how to handle verified late payments after release? Proposal: hold while uncertain, late released-stock capture goes to refund review, never oversell. |
| Q07 | P0 / Stage 0 | Approve role matrix, cost visibility, refund thresholds, dual approval and privileged recovery policy. |
| Q08 | P0 / Stage 0 | Account-required or guest checkout? Proposal: account-required first release. Do not implement guest identity implicitly. |
| Q09 | P0 / Stage 0 | Approve hosting/data regions, retention/deletion/access policy, privacy notices and permitted risk data with qualified privacy review. No screen recording proposed. |
| Q10 | P0 / Stage 0 | Approve D01–D10, diagrams/threat model, initial scale/budget, uptime target, recovery time and acceptable data loss (RTO/RPO). Targets are unselected, not guaranteed. |
| Q11 | P1 / before 11 | Promotion stacking, discount allocation, usage reservation/release and refund effects on coupon eligibility. |
| Q12 | P1 / before 4, 13 | Supported browsers/devices, content/translation ownership, measurable performance budgets and accessibility evidence. |
| Q13 | P1 / before 1 implementation | Select supported versions, cloud services, backup schedule and alert recipients consistent with approved Q09/Q10. |
| Q14 | P0 / Stage 0 | Who owns payment exceptions, reconciliation, chargebacks/disputes and customer communication? Approve escalation times and provider/finance responsibilities. |

## Requirement conflicts resolved in the proposal

The master lists cost and immutable financial records before Stage 10, and mandatory audit before Stage 12. Stage 2 models their storage; sensitive features write their minimum records when introduced; Stages 10/12 deliver full calculations/reporting. No future stage feature is implemented here. Stage 4 can use explicitly marked fixtures for browsing; production checkout waits for Stages 6/7. Stage 6 may test against a simulated provider contract; real sandbox integration is Stage 7.

The 15-minute timer cannot prove a remote payment failed. Pending/unknown outcomes must be reconciled before release. Payment provider recommendations do not override signed-webhook verification and server-side amount/currency/order checks. Absolute security, public-image copy prevention and complete VPN/device inspection remain impossible guarantees, as the master states.
