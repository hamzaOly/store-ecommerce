# Requirements, proposals and owner decisions

> **CURRENT v1.5 RELEASE RULES:** [Kuwait-only KWD manual-wallet and WhatsApp click-to-chat source of truth](release-v1.5.md) supersedes conflicting historical text below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


Status: Stage 0 draft. References: master sections B, C, D (all stages), E and F. Requirement IDs below are local traceability labels, not replacements for the source.

## Scope and use cases

| ID | Required behavior and principal use cases | Acceptance example | Delivery stages |
|---|---|---|---|
| R01 | Customer browses categories, variants, images, search and filters; Arabic RTL / English LTR, mobile first, WCAG 2.2 AA target | Keyboard browsing works in both directions; archived item cannot be bought | 4, 5, 13 |
| R02 | Markets Jordan/Kuwait; JOD for Jordan / KWD for Kuwait display (3 decimals), USD charge (2 decimals), server pricing and immutable FX quote | Reject unsupported country/currency and stale FX quotes; preserve 1.001 display and exact USD cents | 2, 4, 6, 10 |
| R03 | Anonymous customer maintains cart before authentication; server validates product/variant, positive quantity and current price | Tampered price ignored; cart does not reserve anything | 5, 6 |
| R04 | After cart confirmation and Google or Apple authentication, checkout validates and snapshots display/USD/FX totals, atomically reserves warehouse stock, records supplier allocations and creates pending order | With 5 available, reservation of 3 succeeds and competing 4 fails | 2, 6 |
| R05 | Visa and Mastercard only on external hosted page with provider/bank 3DS; signed webhook and authenticated provider lookup | Forged success redirect cannot mark paid; valid payment settles once | 7 |
| R06 | Safe expiry, cancellation, retry and outage recovery; no overselling or double stock deduction | Pending provider status retains reservation; duplicates do not repeat sale | 6, 7, 14 |
| R07 | Customer views own orders/invoices; staff manage catalog, inventory, orders and users under backend RBAC | Customer B cannot retrieve customer A's invoice; product staff cannot refund | 3, 9 |
| R08 | No voluntary customer cancellation, returns or exchanges; full/partial refunds for mandatory legal/payment remedies, chargebacks and merchant unavailable-item resolution (BD11), with distinct exceptional return/restock decisions | Two refunds cannot exceed captured funds; refund alone adds no stock | 7, 9, 10 |
| R09 | Financial snapshots, costs, discount, fees, external delivery, approved manual tax treatment and display/USD/settlement reports; automated tax module deferred | Historical price survives catalog edit; reference profit is 6.500 JOD | 2, 5, 10 |
| R10 | Promotions/coupons by time, product/category, country, quantity and customer eligibility | Expired coupon fails; concurrent redemptions respect usage cap | 11 |
| R11 | Sensitive actions and login/security events are attributable and retained without secrets | Trace actor/time/result/correlation; no password, session token or card data | 3 onward, 12 |
| R12 | Server checkout session and proportionate fraud signals; privacy assessment for collection | Stolen/other-user session denied; VPN alone is not automatic rejection | 3, 6, 8 |
| R13 | Environment isolation, private data services, TLS, least privilege, secrets management, backups and recovery | Restore succeeds; no frontend secret or publicly reachable DB/Redis | 1, 13, 14 |
| R14 | Actual appropriate tests, security review, evidence and explicit approval between stages | Mandatory failed check blocks transition; no production without approval | 0–14 |

Customer paths: browse physical products → anonymous cart → cart confirmation → Google or Apple authentication → confirm display and expiring USD quote → checkout → hosted Visa/Mastercard payment → pending/paid result → order/invoice → external delivery. No voluntary returns or exchanges; exceptional legal/payment-error remedies remain available. Staff paths: MFA login → authorized catalog/stock action or order handling → audit; finance approves refunds and reconciles payment/fees; privileged staff administer scoped roles. Failure/recovery paths are first-class use cases in [workflows](workflows.md).

## Proposals requiring approval

| Decision | Proposal and rationale | Tradeoff / status |
|---|---|---|
| D01 | BD17 APPROVED: React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker | Versions await Stage 1 compatibility review; Tailwind, test tools and GitHub Actions remain proposals; cloud vendor unselected |
| D02 | Modular monolith API with a separately runnable worker sharing domain services and DB | BD17 retains modular monolith; avoids distributed coordination, extraction requires measured need; worker shares domain invariants |
| D03 | PostgreSQL is authoritative for stock, payment processing, sessions and financial records; Redis for cache/rate limiting | Cache loss cannot release stock or authorize a payment; DB session load needs measurement; proposed |
| D04 | NUMERIC(20,3) display money, NUMERIC(20,2) USD charges, NUMERIC(38,18) FX rates, exact decimal arithmetic and explicit currency per amount | Provider serialization and rounding must be proven; no binary float; proposed |
| D05 | Country-specific JOD/KWD display prices plus immutable server FX quote into USD per order; no fixed exchange rate | Approved currency direction (B04); FX source/TTL/rounding and tax/manual reporting policy still need approval; proposed details |
| D06 | Safe at-least-once delivery with durable inbox/outbox, DB uniqueness and atomic effect guards | Requires retry/reconciliation operations; no distributed exactly-once claim; proposed |
| D07 | Baseline server checkout/session audit begins with each sensitive feature; Stage 8 adds risk evaluation, Stage 12 reporting/governance | Preserves stage order and mandatory audit from first relevant feature; proposed dependency clarification |
| D08 | Do not select a payment provider until technical AND merchant-specific evidence gates pass; design criteria can be approved before selection | Candidate only; selection/integration evidence is separate from local Stage 0 design acceptance, and production onboarding is required before activation |
| D09 | Proposed reservation timeout 15 minutes triggers reconciliation, never unconditional stock release (historical; release one uses Admin-configurable hold expiration per CR15) | Provider lifetime and escalation policy unresolved; proposed |
| D10 | Keep finance, payment and fulfillment states separate; refund does not imply physical return | More explicit recovery states; avoids cancellation hiding money received; proposed |

## Proposed minimum permission matrix

All rights are backend checks on resource/action/ownership. No role-name shortcut grants unrestricted access. Multiple roles require explicit assignment and audit. BD06 approves role families; BD14 approves Finance refund handling plus additional Store Owner approval for large refunds. Detailed grants and threshold values remain Q07. The revised action matrix below is authoritative.

| Action | Customer | Product Management | Warehouse Operations | Supplier Operations | Order Management | Finance | Security and Audit | Store Owner / Super Admin |
|---|---|---|---|---|---|---|---|---|
| Browse/cart/checkout/orders | Own only | — | — | — | Assigned support read | — | Audited scoped read | Explicit grant |
| Catalog/images/selling prices/promotions | — | Assigned edit/archive/promotion grants | Scoped stock read | Assigned offer mapping | Scoped read | Scoped cost/report read | Scoped audit read | Explicit grants |
| Warehouse receipt/adjustment/dispatch | — | — | Assigned locations + reason | — | Assigned shipment coordination | Scoped read | Audit read | Explicit location grants |
| Supplier PO/confirmation/cancellation evidence | — | — | — | Assigned suppliers; evidence/idempotency | Assigned order coordination | Cost approval separately | Audit read | Explicit supplier grants |
| Source replacement/material delivery changes | Consent when required | — | Granted location evidence | Granted supplier evidence | Policy-checked proposal; approval separately | Loss approval if granted | Audit read | Explicit approval grant |
| Refund request/approval/execution | Own mandatory/payment remedy request only | — | — | Evidence only | Request only | Separate request/approve/execute grants + reauthentication; authorized refund handling | Read audit, no execution | Additional Store Owner approval for large refunds; explicit audited grants, no automatic bypass |
| Staff/role administration | — | — | — | — | — | — | Explicit security administration grant | Privileged grant + reauthentication; no self-escalation |
| Financial reports/costs | Own invoice only | — | — | Scoped costs only if granted | — | Scoped finance grants | Explicit scoped audit read | Explicit cost grants |
| Audit/security review/export | — | — | — | — | — | Finance scope | Assigned review/export; no history deletion | Explicit scoped read |

MFA is required for staff. Nobody may delete financial/audit history through normal APIs. Prevent self-escalation, delegating rights one does not hold, and removal of the last recovery-capable administrator. BD14 requires additional Store Owner approval for large refunds; monetary threshold and lawful deadline escalation/coverage remain open. Internal approval cannot block legally required refunds by their deadlines. Bootstrap administrative identity is a controlled operation, not public registration.

## Owner questions and blocking decisions

B01–B08 were **APPROVED** on 2026-11-17; the 2026-11-21 hybrid request clarifies B08 and supersedes single-pool assumptions. Questions below cover remaining details only; approved scope is not reopened. For Q01/Q04/Q15/Q16/Q19/Q20, design and readiness rules are due in Stage 0; actual suppliers, operational contacts/addresses, contracts and production values are due before enabling the affected integration, checkout or dispatch in Stages 7/9/14. P0 design decisions block Stage 0 acceptance and Stage 1 authorization; production operating values and merchant registration/account approvals are due at their explicit later readiness gates, not prerequisites for local work. P1 is an implementation-detail follow-up that must close before its indicated stage. Legal/tax advice is not inferred from this technical design.

| ID | Priority / due | Decision needed; proposed option where useful |
|---|---|---|
| Q01 | P0 / Stage 0 | Physical products only approved. Remaining: categories/restrictions, variant attributes and exact initial mix within BD16 fewer than 100 products, actual warehouse/supplier count and routing weights under BD03; multi-source capability is required, not open. Warehouse address/location, contact phone and contact email required independently of hosting before active warehouse fulfillment; supplier sources require their own valid origin/contact data. |
| Q02 | P1 / before actual provider integration; activation approval before production | Production merchant legal entity/bank country, seller of record, eligible Jordan/Kuwait accounts; which provider and written commercial evidence? Local development/sandbox fixtures do not require registration or merchant account configuration. See payment-feasibility.md. |
| Q03 | P0 / Stage 0 | **Superseded for release one by CR02 (KWD only, no FX); retained as history.** JOD/KWD display and USD charge approved. Select FX source/freshness/TTL, conversion/rounding policy and accounting basis; resolve legal tax/invoicing duties and manual handling while automated tax module is deferred. |
| Q04 | P0 / Stage 0 | External delivery company and structured delivery reports approved. Remaining: company, domestic regions, dynamic charges/times, report format/required fields and handoff; international customer shipping excluded by BD02. Reject unserviceable addresses before payment. |
| Q05 | P0 / Stage 0 | No voluntary returns or exchanges approved. BD09 disallows voluntary customer cancellation. Define legally required remedies, payment-error refunds, chargeback operations, shipping/fee allocation and exceptional physical inspection/restock with qualified review. |
| Q06 | P0 / Stage 0 | Approve reservation/payment lifetime and pending-payment escalation; how to handle verified late payments after release? Proposal: hold while uncertain, late released-stock capture goes to refund review, never oversell. |
| Q07 | P0 / Stage 0 | BD06 role families and BD14 Finance handling / additional Store Owner approval for large refunds approved. Remaining: detailed grants, cost visibility, monetary threshold/currency/boundary, cumulative anti-splitting rule and deadline-safe coverage/escalation; privileged recovery policy. |
| Q08 | P0 / Stage 0 | **Superseded for release one by CR05 and the 2026-11-23 phone OTP decision below; retained as history.** Anonymous browsing/cart and Google or Apple authentication after cart confirmation, before checkout/payment approved. Remaining: identity configuration, account recovery/linking, cart merge/conflict and session expiry policy; no password or guest-payment fallback for customers. |
| Q09 | P0 / Stage 0 | Hosting provider selection optional during local development. Approve privacy/retention/access policy and external identity/carrier processing; hosting/data regions due before hosted staging/production, not a local-development blocker. No screen recording proposed. |
| Q10 | P0 / Stage 0 | BD15 minimum-cost local/free-tools direction, BD16 fewer than 100 products, BD17 core stack/modular monolith and BD18 Ubuntu/Docker Engine/Compose are approved. Accept remaining D03–D10 details/diagrams/threat model; traffic/concurrency, uptime, RTO/RPO, host resources and production costs remain open. Product count does not set capacity targets. |
| Q11 | P1 / before 11 | Promotion stacking, discount allocation, usage reservation/release and refund effects on coupon eligibility. |
| Q12 | P1 / before 4, 13 | Supported browsers/devices, content/translation ownership, measurable performance budgets and accessibility evidence. |
| Q13 | P1 / before 1 implementation | BD18 local environment approved; Stage 1 must review version compatibility, host resources and local backup/restore/alert plan before implementation. Do not lock versions now. Cloud provider/services may remain undecided locally; approve hosting, backup and alert recipients before hosted deployment, consistent with Q09/Q10. |
| Q14 | P0 / Stage 0 | Who owns payment exceptions, reconciliation, chargebacks/disputes and customer communication? Approve escalation times and provider/finance responsibilities. |

## Requirement conflicts resolved in the proposal

The master lists cost and immutable financial records before Stage 10, and mandatory audit before Stage 12. Stage 2 models their storage; sensitive features write their minimum records when introduced; Stages 10/12 deliver full calculations/reporting. No future stage feature is implemented here. Stage 4 can use explicitly marked fixtures for browsing; production checkout waits for Stages 6/7. Stage 6 may test against a simulated provider contract; real sandbox integration is Stage 7.

The 15-minute timer cannot prove a remote payment failed. Pending/unknown outcomes must be reconciled before release. Payment provider recommendations do not override signed-webhook verification and server-side amount/currency/order checks. Absolute security, public-image copy prevention and complete VPN/device inspection remain impossible guarantees, as the master states.

## Approved baseline and delivery acceptance

B01–B08 in [the master](../../ECOMMERCE_MASTER_REFERENCE.md#approved-business-baseline--2026-11-17) are binding. R01 covers physical products only; R05 permits Visa and Mastercard only. R07 additionally requires warehouse configuration and structured delivery reports for the external delivery company, independent of hosting selection. R08 permits no voluntary returns or exchanges while preserving legally required remedies, payment error refunds and chargeback handling. R09 defers the automated tax module; legal tax obligations remain.

Report acceptance: export a versioned structured CSV or JSON report from authorized, paid, fulfillable orders; include dispatch/warehouse snapshot, recipient/address/contact, order reference, SKU/quantity, delivery instructions and carrier/tracking/status fields. No card/payment secrets or unnecessary cost/profit data. Test access denial, incomplete warehouse/address rejection, duplicate handoff, CSV formula injection and report/order quantity reconciliation. Final carrier format and handoff protocol remain Q04.

Money acceptance: display JOD for Jordan / KWD for Kuwait, charge USD, and preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules. Require Google or Apple after cart confirmation and before checkout/payment. Hosting provider optional during local development; warehouse address/location, contact phone and contact email required independently of hosting before active warehouse fulfillment readiness; supplier dispatch uses validated supplier origin/contact data.

## Hybrid release requirements and acceptance

The [master H01–H10](../../ECOMMERCE_MASTER_REFERENCE.md#hybrid-release-baseline--2026-11-21) is the requested business scope; D11–D14 below remain proposed engineering choices. Warehouse, Dropshipping and Hybrid fulfillment share one product/variant record. Multiple warehouses, multiple suppliers, multiple offers per variant, multi-supplier orders, mixed-source orders and multiple shipments are release-one requirements. Supplier-reported availability is not guaranteed reserved stock. Manual supplier operations are mandatory; supplier API integrations are optional. No owned physical warehouse, commercial registration or configured merchant account is a prerequisite for local development or authorized sandbox testing; actual provider sandbox credentials/access may still be required. Applicable legal and provider approvals are required before production payments.

| ID | Required behavior | Acceptance / stages |
|---|---|---|
| R15 | Warehouse fulfillment across multiple warehouses and inventory locations | Same variant at two locations retains separate balances; concurrent warehouse reservation cannot oversell; 2/5/6 |
| R16 | Dropshipping fulfillment across multiple suppliers and offers | Stale or supplier-rejected availability blocks commitment; manual confirmation has actor/time/evidence; 2/5/6/9 |
| R17 | Source allocations, mixed-source orders, multi-supplier orders and split shipments | One line quantity can split across locations/offers without duplicate product; delivered group cannot finish another; 2/6/9 |
| R18 | Supplier purchase orders, confirmations, rejection, timeout and price-change recovery | Lost acknowledgment stays UNKNOWN; duplicate key yields one supplier order; changed cost never overwrites customer USD; 6/7/9 |
| R19 | Safe payment timing and supplier failure after payment | BD08 conditional immediate capture before supplier confirmation; alternative sourcing then available-item continuation and original-USD partial/full refunds, without second charge; 6/7/10 |
| R20 | Source-scoped security and operational readiness | Cross-supplier/warehouse access denied; no real warehouse/registration needed locally; production dispatch requires active source data; 1/3/9/14 |

| Decision | Proposal and rationale | Tradeoff / status |
|---|---|---|
| D11 | Allocate by variant and versioned source policy into fulfillment groups; group keyed by source, dispatch origin, destination/service and commitment window | Routing, split limits and shipping prices need Q15/Q18 approval; no silent source substitution |
| D12 | Warehouse inventory uses per-location PostgreSQL reservations; supplier availability and confirmed commitments are separate records | Avoids fabricated supplier stock guarantees; local customer allocation cannot reserve remote stock |
| D13 | Durable supplier PO operations use transactional outbox, stable merchant reference and manual reconciliation when APIs lack idempotency | Requires operator workload and timeout ownership, Q16; no distributed exactly-once guarantee |
| D14 | BD08 selects conditional immediate capture before supplier confirmation, superseding the former confirm-first preference | Owner-selected commercial risk; activation needs PG11, refund/legal evidence and explicit authorization; no provider support assumed |

| ID | Priority / due | Unresolved decision |
|---|---|---|
| Q15 | Design approval in Stage 0; values before source activation | BD01–BD03 approve supplier-agnostic manual/API architecture, domestic-only eligible sources and configurable rules. Actual suppliers/warehouses, offer mapping, weights, splits and carrier tariffs remain open; cross-border direct-to-customer scope is deferred |
| Q16 | Design approval in Stage 0; durations/staff before integration/operations | BD12 selects per-supplier confirmation SLAs bounded by configurable global maximum. Actual durations, freshness TTL, acknowledgment/enforceability, escalation staff and cancellation evidence remain open; timeout is not cancellation |
| Q17 | BD08 timing APPROVED; evidence before integration/activation | Immediate collection before supplier confirmation is owner-selected commercial risk, not provider-approved capability. Obtain PG11/PG07, applicable legal approval, operational refund funding and explicit activation authorization; unavailable capabilities block collection |
| Q18 | Design approval in Stage 0; policy values before checkout activation | BD04/BD11 select alternative sourcing first, then available-item continuation and appropriate original-USD partial refund, full refund if none can fulfill or law requires. Shipping allocation, consent/legal gates, refund deadlines and notification procedures remain open; no silent material changes |
| Q19 | Design approval in Stage 0; thresholds/authorities before operations | BD13 selects merchant absorption within configurable approved loss threshold, otherwise alternative sourcing, appropriate approval and partial/full refund if fulfillment cannot proceed. Actual limits, authorities, cost currencies/FX, deposits/payables/credits remain open; never auto-charge extra |
| Q20 | P0 / Stage 0 | Supplier due diligence, restricted products, lawful recipient data sharing, dispatch origin/contacts, carrier reporting and failure/incident/reconciliation owners |

Warehouse settings apply only to warehouse sources actually used. Supplier-only fulfillment needs no merchant warehouse; both source types need valid origin/contact and lawful delivery arrangements before production dispatch. A production approval gate is separate from local/sandbox readiness. Version 1.2 revises the old provider-selection prerequisite because the owner explicitly permits local development without registration or merchant configuration. Stage 0 design/owner acceptance stays closed pending design decisions; actual source values are due before dispatch, provider capability evidence before enabling integration, and legal/provider onboarding before production activation. Local fixtures use conditional adapters and cannot claim a real capability.

Supplier Operations staff may view assigned supplier offers/POs and record evidence or request cancellation, but cannot change customer payment, overwrite costs or approve refunds. Warehouse staff may change only granted locations and their shipments. Suppliers have no portal access by default; an eventual supplier identity can view/update only explicitly assigned PO evidence and minimum delivery fields. Finance controls cost visibility, supplier liabilities and customer refunds separately. All assignments require backend action/resource checks, MFA for staff and audit.

BD01–BD13 are approved direction; D14 reflects BD08 while detailed controls still await Stage 0 acceptance. No voluntary customer cancellation is offered (BD09); mandatory legal/payment remedies and merchant unavailable-item resolution remain available.

Customer delivery acceptance includes group-level confirmation/progress, multiple tracking references, partial shipments and exception notices in Arabic/English. Report generation covers both warehouse-to-customer and supplier-to-customer external delivery using the correct dispatch origin snapshot; report generation never proves carrier handoff or customer delivery.

## v1.4 decision trace and remaining scope

| Decision | Requirement / acceptance example | Delivery stages |
|---|---|---|
| BD14 | Finance requests, approves and executes only under distinct backend grants. Large refunds also need Store Owner approval; another Finance approval is insufficient. Missing threshold cannot mean unlimited authority. Splitting requests cannot evade owner approval; hold pending/UNKNOWN capacity and serialize approval/execution to prevent excessive/duplicate refunds. Legal deadlines require staffed escalation and timely approval coverage | Design now; implementation/evidence in 3/7/9/10/12 |
| BD15 | Minimum-cost Ubuntu/free local tools first; no paid hosting, production environment, commercial subscription or production merchant account as a Stage 1 prerequisite. Actual sandbox access still follows provider gates; production costs undecided | Planning now; authorized local work in 1 |
| BD16 | Fewer than 100 products initially; shared variants and multi-source offers retain relational identities and future expansion. No artificial schema cap at 99; no traffic/concurrency/uptime/capacity inference and no specialized search requirement | Design now; catalog 2/4/5, measured scale evidence 13 |
| BD17 | Approved seven-technology core stack plus modular monolith; storefront/admin logically separate with backend action/resource permissions. Versions and ancillary tools are not locked by this decision | Compatibility review in 1; feature implementation in its own stage |
| BD18 | Ubuntu + Docker Engine + Docker Compose local plan, isolated networks, PostgreSQL persistence and approved backup/restore, minimal exposure, synthetic fixtures and container/secret review. Owner explains concepts and sees tests after each step | Learning plan now; implementation only after Stage 0 acceptance and Stage 1 authorization |

Resolved decisions must not reappear as open technology/platform/budget direction. Exact refund thresholds and grants, backup/restore retention and targets, version/host compatibility, scale/recovery requirements and production operating costs remain open at their documented gates. Keep Q03–Q09/Q14–Q20 FX, identity, privacy, supplier, shipping, legal/tax, risk funding and operational policies open as applicable. Overall Stage 0 acceptance remains pending; fewer than 100 products does not weaken financial/warehouse concurrency or security requirements.

## Active v1.5 requirements precedence

[Owner-approved current release-one policy](release-v1.5.md) supersedes historical Jordan/JOD/USD, card-only/3DS and Google/Apple-only rows above. Release one: Kuwait customer/dispatch only, KWD (integer fils), manual electronic-wallet transfers with Finance verification, Google, Apple or phone sign-in plus mandatory verified phone OTP for every customer, pickup/delivery with a symbolic carrier delivery fee (variable, capped at 2 KWD per shipment by the store–carrier contract, no amount shown to the customer), paid by the customer to the carrier on receipt and outside store finances, saved order and stock hold before prepared Finance WhatsApp chat. The customer manually taps Send, and Finance manually confirms receipt; opening a link does not prove sending. Finance dashboard receives the new order immediately; verified payment routes automatically to Sales dashboard. Distinct optional Sales WhatsApp message requires Finance staff Send. Warehouse/supplier sourcing, timeouts, shortages/customer decisions, KWD refunds and lawful remedies remain required. Exact wallet/OTP contact and risk operating values are unresolved readiness gates. Stage 0 acceptance FAIL; Stage 1 not authorized.

## v1.5 owner design decisions — 2026-11-23

The owner approved the following Stage 0 design directions on 2026-11-23. They record design policy only; numeric values, providers, contacts and legal evidence remain due at their stated later gates and are not invented here.

| Topic | Approved direction | Still open (later gate) |
|---|---|---|
| Late payment after hold release (Q06, CR15) | Keep the hold while any payment is uncertain; a verified late payment after release is re-allocated to another eligible source or refunded in KWD; never oversell | Hold duration, extension bound and Finance follow-up deadline |
| Phone verification (CR05) | Every customer must complete verified phone OTP before order confirmation, including customers who sign in with Google or Apple | OTP provider, rates, cost and recovery |
| Staff roles (Q07) | Finance and Sales are role families added to the BD06 families; they do not replace them. Admin and Owner map to the existing Store Owner / Super Admin family. Minimum Sales scope: view and fulfil only PAID_VERIFIED orders; may submit a refund request for a shortage remedy (CR16), with the amount computed by the system from the order snapshot; cannot enter or change refund amounts, change payment status, verify wallet funds, or approve or execute refunds. All grants use scoped backend authorization | Detailed action/resource grant matrix in Stage 3; large-refund threshold value |
| Privacy (Q09) | Approve data minimization and protection of recipient address/location data | Retention durations before the first real customer; hosting/data region before hosted deployment |
| Payment amount mismatch (CR11) | Decided 2026-11-24: Finance checks the credited amount immediately; overpayment proceeds and the excess is refunded with proof; underpayment opens a settlement window from the recorded customer notification, after which an unpaid order is cancelled, the received amount refunded and the warehouse reservation released; every mismatch creates an auditable exception record | Window defaults to 24 hours (Admin-configurable); refund approval thresholds |
| Order reference and Finance WhatsApp message (CR07, CR09) | Decided 2026-11-24: short random public reference from a CSPRNG, non-sequential, with unambiguous characters and separate from the internal ID; prefilled message in the customer's UI language with the reference, first five items then "and N more", products-only KWD total, pickup/delivery choice and a symbolic carrier-fee note with no amount (revised 2026-11-25); no customer name, address/location, wallet details, OTP, tokens or internal IDs; the message is never authoritative | Reference length/alphabet and exact template wording before Stage 4 |
| Superseded questions | Q03 is superseded by CR02 (no FX in release one); Q08 is superseded by CR05 and the phone OTP decision above | None for release one |

These decisions do not constitute final Stage 0 acceptance or Stage 1 authorization.

## Q14 exception ownership — proposed 2026-11-24

**Status: Approved by the owner on 2026-11-24** (proposed and approved the same day). Each owner below is derived from already-approved v1.5 rules; no new staff, provider capability or escalation time is invented.

| Exception area | Primary owner | Escalation / oversight | Basis |
|---|---|---|---|
| Unverified transfer claim, wrong or reused order reference, sender phone not matching the verified order phone, ambiguous wallet transaction | Finance | Owner/Admin through the exception record | CR11, CR17, v1.5 acceptance item 3 |
| Payment amount mismatch (underpayment or overpayment) | Finance | Owner/Admin through the exception record; refunds follow BD14 approvals | CR11 (decision 2026-11-24) |
| Late payment after hold release | Finance | Owner/Admin; any re-allocation reaches Sales only after PAID_VERIFIED | Q06, CR15 |
| Wallet reconciliation of credits, refunds and order states | Finance | Store Owner review | CR11, CR16, CR17 |
| Wallet reversal or dispute claims | Finance | Store Owner informed; provider capability unknown | v1.5 money safeguards (no chargeback behavior assumed) |
| Customer communication before PAID_VERIFIED: wallet instructions, delivery location, amount mismatch | Finance | Owner/Admin | CR06, CR09, CR11, CR14 |
| Customer communication after PAID_VERIFIED: sourcing, shortages, consent, pickup and delivery | Sales | Owner/Admin through the exception record | CR12, CR13, CR14, CR16 |
| Supplier rejection, timeout or shortage | Sales (alternative sourcing and customer choice) | Finance executes any refund; Store Owner for large refunds | CR13, CR16, BD14 |
| Carrier handoff or failed delivery | Sales | Owner/Admin | CR14 |
| Carrier charges a customer above the 2 KWD per-shipment contract cap | Finance | Owner/Admin | CR14 (added 2026-11-25) |
| Refunds | Request: Sales (shortage remedy) or Finance; approval and execution: Finance | Additional Store Owner approval above the large-refund threshold | CR16, Q07, BD14 |

**Rules:** Every exception has exactly one primary owner at a time and an auditable record (actor, time, reason, evidence and outcome) visible to Owner/Admin (CR17). A handoff between owners is recorded, never implicit. Internal ownership never delays a legally required refund.

**Still open (operational values):** escalation times for each area (only the 24-hour underpayment settlement window is decided), named staff and backup coverage, wallet-provider dispute capabilities, and carrier failure and return-fee rules.

## v1.5 KWD refund design — approved 2026-11-24

**Status: Approved by the owner on 2026-11-24.** This consolidates CR11, CR15, CR16, CR20, BD14 and the Q14 ownership matrix into one KWD wallet refund design. It supersedes the USD capture/allocation wording of older refund text for release one; the BD14 approval controls are retained.

**Refund reasons:** shortage after alternative sourcing, partial or full (CR16); overpayment excess (CR11); full refund of the received amount when the underpayment settlement window ends (CR11); late payment after hold release with no eligible re-allocation (Q06, CR15); mandatory legal remedy (CR20).

**Lifecycle:** REQUESTED (Sales for a shortage remedy, Finance for every other reason) → APPROVED_FINANCE → OWNER_APPROVAL_REQUIRED → APPROVED_OWNER (above the large-refund threshold only) → TRANSFER_SENT → VERIFIED_COMPLETE. UNKNOWN and FAILED outcomes are reconciled first; a transfer is never re-sent until the earlier attempt is confirmed failed.

| Control | Rule |
|---|---|
| Amount | Computed by the system in integer fils from the order snapshot and the verified receipts; never typed by staff; the carrier delivery fee is never included |
| Capacity | Total refunds, including pending and UNKNOWN ones, never exceed the verified amount received for the order |
| Duplicates | One refund per reason and order item, protected by a uniqueness constraint and an idempotency key |
| Destination | The same wallet that sent the payment. A different destination requires Store Owner approval and confirmation from the verified order phone |
| Separation of duties | A requester never approves their own request. The same Finance staff member may approve and execute a refund, with every step audited. Store Owner approval is always required above the large-refund threshold |
| Threshold | The large-refund threshold is an Admin-configured operational value set before real collection. Until it is set, every refund requires Store Owner approval |
| Approval binding | Approval is bound to the exact amount, destination, order, reason and policy version; any change invalidates it and requires re-review (BD14) |
| Evidence | VERIFIED_COMPLETE requires recorded outbound-transfer proof, Finance actor and timestamp; a request or claim alone never completes a refund |
| Accounting | Each refund posts immutable journal reversals; revenue and profit are derived from them and never edited directly (CR16) |
| Legal deadlines | Internal approvals never delay a legally required refund; deadline alerts and owner coverage apply (BD14) |

**Still open (operational values):** the large-refund threshold value, refund processing and legal deadlines, owner backup coverage, and wallet-provider transfer and dispute capabilities.

## v1.5 mixed-source orders — approved 2026-11-24

**Status: Approved by the owner on 2026-11-24.** A mixed-source order contains warehouse items and external-supplier items. Existing rules remain: only warehouse stock is reserved and supplier-reported availability is not a hold (CR07); mixed-source orders stay on hold after PAID_VERIFIED while supplier commitments are checked (CR13); the order is a saga of local transactions with recorded compensation and fulfillment groups per source (D11, R17); suppliers receive only the minimum recipient data (T17).

| Topic | Decision |
|---|---|
| Source disclosure | The customer is not told that any item comes from an external supplier, and no pre-payment availability-confirmation note is shown. For release one this supersedes the BD08 pre-payment pending-supplier disclosure. The owner explicitly accepts risk T18 (payment before supplier confirmation can lead to refunds and complaints). A Kuwait legal review of this choice is required before real payment collection |
| Shortage after alternative sourcing | Sales notifies the customer, who chooses among the CR16 remedies at that time; consent is recorded. If the customer does not answer within the shortage response window, the available items are fulfilled and the unavailable items are refunded under the v1.5 KWD refund design |
| Shipments | Default is one combined shipment when all items are ready. A split shipment needs customer consent after being told that each shipment carries its own symbolic carrier delivery fee (capped at 2 KWD per shipment by the store–carrier contract; no amount shown), paid to the carrier. Pickup orders may be collected as items become ready |

**Still open (operational values):** the shortage response window duration, supplier confirmation SLAs, and the Kuwait legal review of non-disclosure.

## v1.5 supplier operations — approved 2026-11-25

**Status: Approved by the owner on 2026-11-25.** Existing rules remain: BD01 (no selected suppliers; manual operations required), BD03 (configurable rule-based sourcing), BD12 (per-supplier confirmation SLA bounded by a global maximum; timeout is not cancellation), BD13 (merchant absorbs supplier increases within an approved loss threshold; never auto-charge the customer), CR07 (supplier-reported availability is not a reservation) and CR13.

| Topic | Decision |
|---|---|
| Timing | Preliminary supplier availability check before payment, run in parallel with the wallet transfer; Finance does not wait for its result. Final supplier confirmation after PAID_VERIFIED. The preliminary check is non-binding and is not a reservation or supplier commitment |
| Owner | Sales contacts suppliers (CR13) |
| Sales visibility | For orders with supplier items, Sales sees the full order before payment to run the check (owner-selected trade-off: Sales sees customer data earlier than strictly needed). The payment handoff to Sales still occurs only after PAID_VERIFIED (CR12) |
| Customer message while checking | A generic "your order is being confirmed" status with no mention of suppliers or availability; this is not the availability note excluded on 2026-11-24 |
| Check fails, no transfer yet | Sales proposes an alternative or removal; with customer consent a new immutable order version under the same public reference supersedes the previous version, which is retained |
| Check fails, transfer already sent | Same new order version; any amount difference follows CR11 (excess refunded). A failure found after PAID_VERIFIED follows alternatives with consent, then the v1.5 KWD refund design |
| Fulfillment path | Suppliers deliver to the store's office or warehouse; the store ships under its own name through the carrier. Suppliers receive only SKU, quantity and a store reference, never customer data (refines T17 for release one). Supersedes supplier-to-customer dispatch for release one |
| Channel | Manual only (WhatsApp, phone or email), recording staff, supplier reference, quantity, cost and evidence. Supplier APIs are deferred |
| Warehouse holds | Warehouse holds of the same order must remain active while the check runs (CR15) |

**Still open (operational values):** preliminary check time limit, per-supplier confirmation SLA and global maximum, BD13 loss threshold in KWD, and the store location that receives supplier goods.

## v1.5 open follow-up questions — resolved 2026-11-25

**Status: Approved by the owner on 2026-11-25** (Stage 0 acceptance criterion 6). Behavior rules are decided; operational values are deferred.

| Question | Decision |
|---|---|
| Several partial transfers | Accepted within the CR11 settlement window. Finance verifies each transfer separately; the system sums them and sets PAID_VERIFIED when the total is reached |
| Transfer received after cancellation | Never revives the order. The amount is fully refunded as a late payment under the v1.5 KWD refund design; the customer may place a new order |
| Failed delivery | Sales coordinates another attempt. If it still fails, the goods return to the store and the full products amount is refunded. Any carrier return fee is a recorded store expense and is never deducted from the refund. Delivery revenue and normal delivery cost stay outside store finances |

**Deferred values (gate: before real payment collection or production activation, Stage 14).** Each is an Admin-configurable setting with no invented default:

| Value | Related rule |
|---|---|
| Shortage response window | Mixed-source orders |
| Preliminary supplier check time limit | Supplier operations |
| Per-supplier confirmation SLA and global maximum | BD12 |
| Owner-approval refund threshold | v1.5 KWD refund design |
| Supplier price-increase loss threshold in KWD | BD13 |
| Maximum open orders per account | v1.5 threat review |
| Store location that receives supplier goods | Supplier operations |
| Number of delivery attempts | Failed delivery |
| Carrier contract evidence for the 2 KWD cap | Delivery-fee revision |
| Kuwait legal reviews (T18, delivery-fee non-disclosure, tax, privacy) | Consolidated risk acceptances |
