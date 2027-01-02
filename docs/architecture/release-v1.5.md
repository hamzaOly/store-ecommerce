# Stage 0 v1.5 — Kuwait-Only Manual Wallet & WhatsApp Order Workflow

> **GLOBAL EDITION (this branch, owner change request 2026-12-29):** [release-global.md](release-global.md) is the current design: JOD and USD, any country, Google sign-in and PayPal sandbox. It has nothing to do with the Kuwait store. Everything below about Kuwait, KWD or a single market is history of another edition.

**Effective design change approval:** 2026-11-23. **Current status:** the owner accepted Stage 0 on 2026-11-25; **Stage 0 gate: PASS** (documentary design acceptance; see verification.md). *Historical status record (kept for audit):* **Status:** owner approved the change request, not final Stage 0 acceptance. **Stage 0 gate: FAIL / awaiting final architecture approval. (Superseded 2026-11-25: Stage 0 accepted; see verification.md.) Stage 1 not authorized. (Superseded 2026-11-25: Stage 1 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-25: Stage 1 started, local environment setup only; see verification.md.) (Updated 2026-11-26: Stage 1 accepted by the owner; Stage 2 not authorized; see verification.md.) (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)**

## Current-release authority and history

This document supersedes contradictory release-one requirements in B01–B08, H01–H10 and BD01–BD18. Older dated requirements are retained as change history, not active guidance where inconsistent. The original physical-product, hybrid warehouse/dropshipping, audit, security, finance, bilingual Arabic/English UI, owner learning, and technology choices remain unless explicitly superseded below. Card payment and Jordan are future features only; no live integration is authorized here.

## Approved change decisions

| ID | Current release rule |
|---|---|
| CR01 | **Kuwait only:** no Jordanian store, destinations, active Jordanian sources or JOD display in release one. Design may later add markets through a separately approved change. |
| CR02 | **KWD only:** prices, delivery, customer transfer, accounting allocation and refund expressed in Kuwaiti dinars (3 decimal places; integer fils for calculations); no USD capture, JOD conversion, or active checkout FX. |
| CR03 | **Card payment deferred:** Visa/Mastercard, hosted card payment and 3D Secure not part of launch; historical gateway feasibility may be retained for reactivation later. |
| CR04 | **Manual electronic wallets:** Store Admin configures active wallets and protected payee details; Finance communicates payment instructions manually through WhatsApp. Wallet transfer is not an API charge. |
| CR05 | Customer browses/cart anonymously, then signs in via Google, Apple or phone number before confirming an order. **Every customer, including Google/Apple sign-ins, must complete verified phone OTP before order confirmation** (owner decision 2026-11-23); sign-in method and phone verification are separate steps, and social sign-in alone never verifies phone ownership. Collect a suitable contact name. OTP provider, rates, cost and recovery remain undecided. |
| CR06 | Customer chooses **office pickup or delivery**. Residential address is collected in checkout only for delivery. For delivery, Finance asks the customer to share a map location on WhatsApp before the wallet transfer so the order is dispatch-ready at Sales handoff (owner decision 2026-11-25; the carrier serves all Kuwait areas); Finance records the location on the order, and Sales sees it after PAID_VERIFIED for carrier handoff. Pickup place/time is confirmed by Sales once ready. |
| CR07 | Confirming a cart triggers backend price/stock/market/shipping validation, atomic temporary warehouse reservation, immutable KWD order snapshot and unique public reference (owner decision 2026-11-24: short, random, server-generated with a CSPRNG, non-sequential, using unambiguous characters, for example KW-7F3K-9Q2M; separate from the internal ID) **before** leaving the website. Supplier-reported availability is not reserved inventory. |
| CR08 | The saved order appears **immediately in the Finance dashboard**, even when the customer never sends a WhatsApp message. |
| CR09 | Website displays a personalized greeting and opens a **prefilled chat with the Finance WhatsApp number** with order reference, products/quantities, KWD total and relevant pickup/delivery information (owner decision 2026-11-24: in the customer's selected UI language; first five items, then "and N more"; products-only KWD total; a note that a symbolic delivery fee is collected by the carrier on receipt, with no amount shown (revised 2026-11-25); no customer name, address/location, wallet details, OTP, tokens or internal IDs). The **customer presses Send manually**. No official WhatsApp API integration or paid auto-messaging is required at launch. An open/click event is **not proof of sending or receipt**. Provide a retry-open button. |
| CR10 | Finance manually matches the incoming customer WhatsApp message using the order reference and authoritative database record; Finance records manual **message received** confirmation, staff identity/time, distinct from order creation and link-open attempts. A prepared greeting reply may be manually sent by Finance. |
| CR11 | Admin manages available wallet choices; wallet options may appear on the website. Finance manually sends wallet payee details over WhatsApp. The customer reports transfer with receipt image and/or transaction reference. **Only Finance confirmation of actual credited funds** can set PAID_VERIFIED; screenshots, claims or chat links are never sufficient. Record verified KWD amount, wallet, reference, evidence pointer, Finance staff and timestamp. **Amount mismatch** (owner decision 2026-11-24): Finance checks the credited amount immediately against the products-only order amount. Exact match sets PAID_VERIFIED and hands off to Sales. OVERPAID: the order proceeds to PAID_VERIFIED and Finance refunds the excess through the KWD refund lifecycle with proof. UNDERPAID: Finance notifies the customer immediately and a settlement window starts (default 24 hours from the recorded notification time, Admin-configurable); the warehouse hold is extended to cover it. If the remainder is verified within the window, the order becomes PAID_VERIFIED; otherwise the order is cancelled, Finance refunds the full received amount and the warehouse reservation is released, while the order snapshot is retained. Every mismatch creates an auditable exception record (required, received and difference amounts, notification time, Finance actor, outcome and evidence) visible to Owner/Admin. (Owner decision 2026-11-25: several transfers within the settlement window are each verified and summed by the system; PAID_VERIFIED when the total is reached. A transfer received after cancellation never revives the order and is fully refunded as a late payment under the v1.5 KWD refund design.) |
| CR12 | After actual payment verification, order goes **automatically into the Sales dashboard** with internal notification. Finance can additionally open a **different Sales WhatsApp number** with prepared order text and press Send manually. Finance and Sales numbers are distinct. The internal dashboard is authoritative; WhatsApp handoff is supplementary. (Owner decision 2026-11-25: for orders with supplier items, Sales also sees the full order before payment to run a preliminary supplier check; the payment handoff to Sales still occurs only after PAID_VERIFIED.) |
| CR13 | Sales verifies all warehouse and external-supplier quantities before marking the complete order ready. Warehouse-only orders proceed after valid stock holds; mixed-source orders remain on hold while external supplier commitments are checked. Search eligible Kuwait alternatives first for failures; no silent price, quantity or material delivery-term change. (Owner decision 2026-11-25: Sales runs a manual, non-binding preliminary supplier availability check before payment, in parallel with the wallet transfer; it is not a reservation or supplier commitment. After PAID_VERIFIED Sales obtains the supplier's final confirmation. Suppliers deliver to the store's office or warehouse and the store ships under its own name through the carrier; suppliers receive no customer data. Release-one supplier communication is manual only, recording staff, reference, quantity, cost and evidence.) |
| CR14 | Sales contacts the customer to confirm pickup office/time or external-carrier delivery and tracks handoff/delivery evidence. Both fulfillment modes are supported. **The delivery fee is set by the external carrier and is outside store finances** (owner decision 2026-11-24, revised 2026-11-25): the carrier serves all Kuwait areas and charges a symbolic, variable fee capped at 2 KWD per shipment under the store–carrier contract; the customer is told only that delivery carries a symbolic fee, with no amount displayed (owner-accepted legal risk; Kuwait legal review required before launch), and pays it to the carrier on receipt. The store records no delivery revenue or expense; the fee is excluded from the wallet transfer amount, the order financial snapshot, accounting/profit journals and store refunds. A carrier charge above the contract cap is a Finance-owned exception (Q14). Pickup has no delivery fee. **Final approved KWD payment amount (products only; excludes the carrier delivery fee) and customer consent must precede wallet transfer.** (Owner decision 2026-11-25: on failed delivery Sales coordinates another attempt; if it still fails, the goods return to the store, the full products amount is refunded and any carrier return fee is a recorded store expense, never deducted from the refund.) |
| CR15 | Temporary warehouse holds use **Admin-configurable expiration, bounded extension and Finance escalation**. When no uncertain incoming payment exists, release under transactional inventory checks at approved expiry; never erase order history. A reported/potential wallet transfer requires Finance reconciliation. Late payment after release cannot oversell: re-evaluate source allocation or process a lawful refund. No fabricated default duration. |
| CR16 | If shortages remain after alternative sourcing, Sales offers lawful situation-dependent customer choices: wait where appropriate, available products plus partial refund, or full remedy when applicable. Record meaningful change consent. Finance executes and verifies **KWD wallet refunds** and documents the outgoing transaction. Refunds update immutable journal/reversals and derived revenue/profit, **not manually decrement a mutable profit field**. Maintain additional Store Owner approval for large refunds and statutory time limits. |
| CR17 | Owner/Admin oversees each order with separate immutable/auditable **communication, order, payment, inventory reservation, supplier procurement, Sales fulfillment, and refund statuses**, employee actor/time and exception history. All dashboard/API access requires scoped backend roles. Public order reference is not authorization. |
| CR18 | No unneeded paid WhatsApp subscriptions/integrations for launch. Local development remains Ubuntu + Docker Compose and approved React/TypeScript/NestJS/PostgreSQL/Prisma/Redis modular monolith with synthetic data. Kuwait wallet eligibility, legal/tax/invoicing/privacy, OTP delivery/cost, contacts, carrier tariffs and operational values must be checked before actual collection. |
| CR19 | Keep 15 stages (0–14), **reorder feature acceptance** so minimal Finance inbox, verified manual wallet approval and Sales handoff exist before calling checkout operational. Stage 7 becomes wallet-payment verification, not card integration. Stage 9 can expand full dashboards. |
| CR20 | Keep the previous no-voluntary-cancellation/returns position only to the extent lawful, with mandatory remedies, chargeback handling where applicable, delayed payments, supplier-failure customer choices and refunds preserved. |

## Required order lifecycle

```text
Browse and prepare cart
  -> Sign in (Google, Apple or phone) + mandatory verified phone OTP
  -> Pickup or delivery + delivery address when needed
  -> Confirm product prices and KWD product total (symbolic carrier delivery fee, capped at 2 KWD per shipment by contract, paid to carrier on receipt)
  -> Atomic backend order creation + temporary warehouse holds
  -> Finance dashboard notified immediately; order saved
  -> Website personalized greeting + WhatsApp Finance prefilled link
  -> Customer presses Send; link opening alone is not proof
  -> Finance manually matches incoming message to order reference
  -> Finance sends wallet instructions manually
  -> Customer transfers KWD and supplies receipt/reference
  -> Finance independently verifies credited funds, records evidence and confirms
  -> Sales dashboard notified automatically
  -> Optional Finance staff manually sends prepared Sales WhatsApp message
  -> Sales checks warehouse allocations and supplier commitments
  -> If shortage: alternatives, customer decision, KWD refund/exception as needed
  -> Sales contacts customer; office pickup or carrier delivery
  -> Handoff/delivery and auditable financial/fulfillment closure
```

## Independent states and authority

- **Communication:** ORDER_CREATED, AWAITING_WHATSAPP_MESSAGE, MESSAGE_MANUALLY_CONFIRMED, CONTACT_IN_PROGRESS, CONTACT_EXCEPTION. CHAT_LINK_OPENED is a separate telemetry event, never MESSAGE_MANUALLY_CONFIRMED.
- **Payment:** AWAITING_WALLET_INSTRUCTIONS, AWAITING_TRANSFER, CUSTOMER_CLAIMED_TRANSFER, FINANCE_REVIEW, PAID_VERIFIED, UNDERPAID, OVERPAID, PAYMENT_EXCEPTION, REFUND_DUE, PARTIAL_REFUND, REFUNDED. Only Finance verification of actually credited wallet funds authorizes Sales handoff.
- **Reservation:** ACTIVE, EXTENDED, RELEASED, CONFIRMED, EXPIRED_RECONCILIATION; remote supplier offers remain unconfirmed and never decrement owned inventory.
- **Supplier:** AWAITING_CONFIRMATION, CONFIRMED, PARTIAL, REJECTED, UNKNOWN, ESCALATED.
- **Fulfillment:** WAITING_FINANCE, SALES_REVIEW, AWAITING_SUPPLIER, PREPARING, READY_FOR_PICKUP, READY_FOR_DELIVERY, HANDED_OFF, DELIVERED, PARTIAL_EXCEPTION.
- **Refund:** REQUESTED, APPROVED_FINANCE, OWNER_APPROVAL_REQUIRED, APPROVED_OWNER, TRANSFER_SENT, VERIFIED_COMPLETE, UNKNOWN, FAILED.

State names are proposed model identifiers, not implemented behavior. Preserve partial-order and separate fulfillment group states; never equate paid with delivered, or WhatsApp opened with sent. A WhatsApp number/reference cannot authorize reading another customer's order.

## Atomicity, fraud and money safeguards

Warehouse reservations must use PostgreSQL transactions, stable idempotency scope and locked stock quantities; supplier offers are availability evidence, not owned holds. Generate and snapshot the KWD product prices server-side in integer fils; the symbolic carrier delivery fee is outside the financial snapshot and is not stored as a financial amount; no USD conversions. If the WhatsApp browser handoff is blocked, the saved order and Finance alert persist. Provide an in-site retry button.

Finance must independently check actual credited wallet amount, recipient, time and transaction reference; record audit/evidence and prevent duplicate transaction-reference reuse across orders. Customer screenshots are untrusted. Handle under/overpayment, multiple transfers, possible late payment after reservation expiry and ambiguous wallet transactions before any dispatch. No automatic wallet debits, balances, chargebacks, refunds or message receipts are assumed without provider-specific proof. Owner/refund approval boundaries remain.

Partial/full KWD wallet refund requires its own outbound-transfer proof, approval audit, idempotency and finance journal. Recording a refund request does not prove money was returned. Customer legal rights and applicable deadlines override internal queues.

WhatsApp prefilled messages should include order identifier and necessary item totals, without credentials, OTP, dashboard secrets or unnecessary personal details. The prefilled text travels in the URL and is customer-editable, so it is never authoritative: Finance opens the order by reference, checks the sender phone against the verified order phone and relies on the recorded server amount. Recipient address/location is sensitive and should be minimized and protected. Google/Apple identity must not silently replace verified phone OTP controls; per the 2026-11-23 owner decision, every customer, including Google/Apple sign-ins, completes verified phone OTP before order confirmation.

## Stages and testing overlay

| Stage | Current release acceptance adjustment |
|---|---|
| 0 | Owner-approved Kuwait/manual-wallet/WhatsApp design documentation; final architecture acceptance and Stage 1 authorization remain separate gates |
| 1 | Ubuntu/Docker Compose, learning checklist, synthetic data and isolated PostgreSQL/Redis; no paid/live provider connection |
| 2 | KWD fils, immutable order/holds, supplier groups, wallet methods/claims/verifications, communications, refund and audit schemas |
| 3 | Google/Apple and verified phone OTP, sessions, staff scoped RBAC and protected finance actions |
| 4 | Kuwait-only storefront/cart, pickup/delivery/address, symbolic carrier delivery-fee notice, greeting and prefilled WhatsApp link |
| 5 | Warehouses, suppliers, reservations, source routing and stock invariants |
| 6 | Durable checkout order/hold with immediate **minimal Finance dashboard queue** and basic Sales handoff plumbing |
| 7 | **Manual KWD wallet verification**, payment exceptions and safe finance-to-sales routing; card gateway deferred |
| 8 | OTP abuse, fake/reused receipts, duplicate orders, late money and hold expiry/concurrency |
| 9 | Full Finance/Sales/Admin dashboards, supplier checks, carrier reports, WhatsApp staff links |
| 10 | KWD reconciliation, wallet refunds, proper revenue/profit reversal accounting and approval limits |
| 11 | Promotions/discount/refund allocation in KWD |
| 12 | Audit governance, staff access and reports |
| 13 | E2E concurrency/security/failure scenarios with synthetic data |
| 14 | Kuwait legal/payment/privacy, supported OTP/wallet operations, shipping and explicit production activation approval |

Any safe minimum refund procedure must exist before **real** payment collection, even if detailed accounting reports are a later stage. Do not mark real checkout ready solely because an inbox is displayed.

## Required documentary acceptance scenarios

1. Customer confirms but never opens/sends WhatsApp: Finance still sees saved held order.
2. Customer opens chat but abandons: Finance must not receive a false incoming-message status.
3. Finance confirms wrong/reused order reference: reject or escalate impersonation; no cross-customer access.
4. Customer shares screenshot with no wallet funds: payment must remain pending.
5. Same transfer reference used twice: no duplicate sale or double-credit.
6. Payment arrives after stock-hold release: no overselling, safe reallocation/refund.
7. Mixed supplier order rejected after verified funds: seek alternative, record customer consent, refund appropriate KWD amounts.
8. Refund claimed but not transferred: do not mark VERIFIED_COMPLETE or directly alter profit.
9. Pickup selection: no mandatory residence address and Sales later supplies office place/time.
10. Delivery selection: address provided; the customer is told **before** payment that delivery carries a symbolic carrier fee paid on receipt (no amount displayed; capped at 2 KWD per shipment by the store–carrier contract), excluded from the wallet amount and store finances.
11. Sales WhatsApp number distinct from Finance, manual send; internal dashboard handoff independent.
12. Invalid OTP, missing staff grant, duplicate checkout, forged receipt and overly broad delivery-data access rejected.

**Verification state:** Documentation-only. No actual Docker, application, WhatsApp, OTP, wallet, PostgreSQL, security E2E, refunds or shipment tests run. Superseded v1.4 verifier checks and claims cannot certify v1.5. Stage 0 remains FAIL pending final owner architecture acceptance and risk/operational policy review. (Superseded on 2026-11-25: the owner accepted Stage 0; see verification.md. Stage 1 not authorized.)

**Stage 0 acceptance criteria:** see [stage-plan.md](stage-plan.md) ("v1.5 Stage 0 acceptance criteria — 2026-11-25").

## Open operational values

Real Finance and Sales numbers, wallet accounts/eligibility, OTP vendor/cost (all customers verify phone; decided 2026-11-23), pickup office location, shipping tariff/fee confirmation method, reservation/Finance follow-up deadlines (underpayment settlement window defaults to 24 hours; decided 2026-11-24), supplier SLAs, risk exposure/refund funding, KWD wallet refund approvals/thresholds, financial accounting specifics, Kuwait legal/tax/privacy obligations, hosting and recovery targets. Do not invent defaults. Local synthetic development can be approved separately only after full Stage 0 acceptance.
