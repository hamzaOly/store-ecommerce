# Logical domain and database model

> **CURRENT v1.5 RELEASE RULES:** [Kuwait-only KWD manual-wallet and WhatsApp click-to-chat source of truth](release-v1.5.md) supersedes conflicting historical text below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


Status: proposed logical schema, not SQL/Prisma or migrations. All core master Stage 2 tables are represented; extra tables support invariants. UUID-style opaque IDs are proposed; every relationship below needs a real FK where possible. Timestamps use UTC (`timestamptz`); local display is separate. Multiple warehouse locations and supplier sources are required from release one; physical stock and supplier commitments are separate.

## Core relationships

```mermaid
erDiagram
  users ||--o{ external_identities : authenticates
  users ||--o{ user_sessions : has
  users ||--o{ user_roles : assigned
  roles ||--o{ user_roles : grants
  roles ||--o{ role_permissions : includes
  permissions ||--o{ role_permissions : binds
  categories ||--o{ products : classifies
  products ||--|{ product_variants : contains
  products ||--o{ product_images : displays
  product_variants ||--o{ variant_prices : priced
  product_variants ||--o{ product_costs : costed
  product_variants ||--o{ inventory : stocked
  warehouses ||--|{ inventory_locations : contains
  inventory_locations ||--o{ inventory : holds
  suppliers ||--o{ supplier_product_offers : offers
  product_variants ||--o{ supplier_product_offers : sourced
  supplier_product_offers ||--o{ supplier_availability : reports
  suppliers ||--o{ supplier_purchase_orders : receives
  supplier_purchase_orders ||--|{ supplier_purchase_order_items : contains
  supplier_purchase_order_items ||--o{ supplier_confirmations : confirms
  supplier_product_offers ||--o{ supplier_costs : versions
  supplier_purchase_order_items ||--o{ supplier_failures : fails
  supplier_purchase_order_items ||--o{ supplier_cancellations : cancels
  orders ||--|{ order_fulfillment_groups : groups
  order_fulfillment_groups ||--|{ fulfillment_allocations : assigns
  order_items ||--|{ fulfillment_allocations : splits
  inventory |o--o{ fulfillment_allocations : warehouse_source
  supplier_product_offers |o--o{ fulfillment_allocations : supplier_source
  fulfillment_allocations ||--o{ supplier_purchase_order_items : procures
  order_fulfillment_groups ||--o{ shipments : dispatches
  shipments ||--|{ shipment_items : carries
  fulfillment_allocations ||--o{ shipment_items : shipped
  shipments ||--o{ tracking_events : tracks
  users |o--o{ carts : may_own
  carts ||--o{ cart_items : contains
  product_variants ||--o{ cart_items : selected
  users ||--o{ checkout_sessions : initiates
  checkout_sessions ||--o| orders : creates
  users ||--o{ orders : owns
  fx_quotes ||--o| orders : freezes
  fx_quotes ||--o{ payments : binds
  warehouses |o--o{ shipments : dispatches
  delivery_reports ||--|{ delivery_report_items : lists
  shipments ||--o{ delivery_report_items : handed_off
  orders ||--|{ order_items : snapshots
  product_variants ||--o{ order_items : references
  orders ||--o{ stock_reservations : reserves
  inventory ||--o{ stock_reservations : allocated
  inventory ||--o{ stock_movements : journals
  orders ||--o{ payments : attempts
  payments ||--o{ payment_events : notified
  orders ||--o| order_settlements : settled
  payments ||--o| order_settlements : selected
  payments ||--o{ refunds : reverses
  refunds ||--o{ refund_items : allocates
  order_items ||--o{ refund_items : refunded
  orders ||--o{ return_items : returns
  order_items ||--o{ return_items : inspected
  orders ||--o{ shipments : fulfills
  orders ||--o| invoices : documents
  orders ||--o{ financial_transactions : posts
  promotions ||--o{ coupons : identifies
  promotions ||--o{ promotion_redemptions : consumes
  orders ||--o{ promotion_redemptions : applies
  orders ||--o{ outbox_events : emits
```

The ERD shows primary relationships, not every index or optional FK. Audit/security records refer to multiple entity kinds by typed entity ID with controlled retention rather than destructive cascading deletes. Anonymous carts are approved; orders and checkout require Google or Apple authentication after cart confirmation. The users-to-carts relationship is optional on the cart side until secure ownership transfer.

## Records and constraints

| Records | Main fields and required constraints |
|---|---|
| users, roles, permissions | Customer identity via unique (issuer, subject) external identity for Google or Apple; no customer password. Staff credentials follow separately approved policy; password hash only if used; status, locale; unique permission codes. user_roles and role_permissions use unique composite pairs and FKs. Credential/reset/MFA records are purpose-limited, encrypted or hashed as appropriate, never exposed. |
| user_sessions | user_id, audience, hashed opaque token, expiry, revocation, authentication strength; unique token hash. Server-side revocation; no raw token in DB logs. |
| categories, products | Localized Arabic/English name/description, category_id, slug, active/archive state. Parent categories cannot cycle. Archive instead of deleting transaction-linked products. |
| product_variants, product_images | product_id FK, unique SKU, validated attributes, archive state; image object key, derivative key, ordering, scan status, optional variant link constrained to same product. Translation records or explicit localized columns are a Stage 2 mapping detail. |
| variant_prices, product_costs | variant_id, country/currency, exact amount, effective interval and version. Amount >= 0; one applicable price/cost per context/time enforced transactionally or with exclusion constraints. Cost currency/conversion source must support approved order-cost policy. No client access to costs. |
| inventory | unique (variant_id, inventory_location_id); warehouse stock only; on_hand, reserved integers; CHECK on_hand >= 0, reserved >= 0, reserved <= on_hand. Supplier availability never contributes to these balances. |
| carts, cart_items | Nullable user_id or hashed anonymous cart capability with expiry, bound to a server session; ownership exclusive; unique (cart_id, variant_id), quantity > 0. Variant determines product; reject mismatching product_id. Displayed totals are advisory and revalidated. |
| checkout_sessions | Server-generated nonsecret business ID, user/session reference, country, display_currency, charge_currency=USD, fx_quote_id, confirmed_at, timestamps, risk reference; separate from cookie secret. Unique order linkage; minimization/retention under Q09. |
| orders, order_items | Owner, checkout_session_id UNIQUE, country, display_currency/display_amount, charge_currency=USD/charge_amount, fx_quote_id and immutable FX snapshot, payment and fulfillment states, policy version, immutable delivery/billing snapshots, totals. Items hold variant/SKU/title, quantity, price, cost, discount and tax snapshots; quantity > 0, nonnegative payable values. Distinct display and USD charge totals, with FX provenance and policy version; snapshot cost currency/conversion separately. |
| stock_reservations | order_id, allocation_id, inventory_id, quantity > 0, status ACTIVE/CONFIRMED/RELEASED/EXPIRED, expires_at, resolution metadata, version; unique active reservation per warehouse allocation; aggregate lock quantities per inventory row. Composite references enforce allocation/order/variant/location consistency. |
| stock_movements | inventory_id, order/reservation/return reference, operation key UNIQUE, delta_on_hand, delta_reserved, reason, actor/time. Reservation changes reserved only; sale changes both; no arbitrary update/delete. All balances/movements change in same transaction. |
| payments | One row per payment_attempt (master payments table); order_id, provider, merchant_account_id, environment, exact charge_amount/charge_currency=USD, fx_quote_id and immutable display/FX snapshot, attempt state, provider request key and invoice/payment/transaction references, verification timestamps. Unique provider reference within its documented account/environment scope. Never PAN/CVV/card token payloads. |
| payment_events | Durable inbox: provider/account/environment, event ID UNIQUE in provider-defined scope (or documented stable dedup key if no event ID), attempt reference, allowed verified fields, processing state and retry times. Signature verification precedes acceptance; event dedup and effect dedup are separate. |
| order_settlements | order_id PRIMARY KEY, payment_id UNIQUE, verified transaction identity UNIQUE in provider/account/environment scope. Composite relationship must prove payment belongs to order; one inventory/financial settlement per order, while duplicate external captures still remain visible in payments. |
| refunds, refund_items | payment_id FK, request key UNIQUE per operation scope, requested amount/currency, reason, approval actor, state, provider refund reference UNIQUE in provider scope. Allocation to order items/fees/shipping/tax; totals cannot exceed unrefunded capture when pending refunds are counted. |
| return_items, shipments | Exceptional legally required physical remedy inspection/disposition (no voluntary returns or exchanges) and unique restock operation, or external delivery fulfillment/tracking status, quantities and actor. Separate return approval from provider refund success; never restock on refund alone. Shipment/return quantities checked under item locks. Structured delivery reports required; automatic carrier API integration not assumed. Report format/handoff pending Q04. |
| invoices | Unique order_id and legal invoice reference under approved country rules; immutable issued amounts; correction/credit document links rather than overwrite. Legal numbering/credit note requirements pending Q03. |
| financial_transactions | Immutable posting ID, order/payment/refund/source-event, type, amount, currency, fee/estimate/actual classification and reversal reference; unique business posting key. Corrections are linked compensating entries. Detailed statutory ledger design requires finance review. |
| promotions, coupons | Master promotion fields: type/discount/start/end/limits/eligible products, categories, customer classes, countries/status; coupon code unique after normalization. Eligibility joins and limits are backend-owned. |
| promotion_redemptions | Order/promotion/coupon reference, allocated quota, applied discount, state; unique business application; quota held with checkout and consumed/released atomically under approved policy. Prevent concurrent cap bypass. |
| audit_logs, security_events | Actor/service, typed entity ID, action, UTC timestamp, result, correlation ID and allowlisted change details. Security signals minimized. Protected append access; no ordinary destructive API. |
| idempotency_records, outbox_events | Scoped unique key, request hash/state/resource/result reference; outbox business key UNIQUE, topic, minimal payload, status/retry/lease. Consumers dedup by business key. Persist atomically with source state. |

## Invariants and implementation obligations

1. `available = on_hand - reserved`; sum of ACTIVE reservations equals reserved per inventory row. Initial balances and all subsequent adjustments need journal entries. Cross-row sums cannot be ordinary CHECK constraints: enforce under locks and verify through reconciliation.
2. Reservation, order, settlement, stock movements, finance postings, audit and outbox changes share a transaction for each business effect. Payment rows can truthfully show an external success under exception handling even when order fulfillment is blocked.
3. Use exact NUMERIC(20,3) JOD/KWD display money, NUMERIC(20,2) USD charge money and NUMERIC(38,18) finite positive FX rates; decimal/string application values, bounded checked arithmetic, no binary floats. Compute at sufficient intermediate precision (proposed decimal context 60); reject overflow or excess source precision, never silently truncate rates. Provider serialization is adapter-specific and unverified. Version conversion, allocation and rounding rules; do not invent tax rounding rules.
4. Order display payable total = sum(item gross − allocated discount + item tax) + shipping charge + shipping tax − shipping discount. Every component is stored, nonnegative where applicable, and currency-consistent. Shipping charge to customer and merchant shipping cost are distinct.
5. Example from master: `20.000 - 2.000 - 10.000 - 1.000 - 0.500 = 6.500 JOD` estimated profit before additional tax/cost. Actual profit awaits real fees, provider settlement, exceptional remedies and approved COGS treatment. Never add JOD and KWD without an approved timestamped FX reporting basis.
6. Mutable catalog/cost/promotion changes cannot alter historical order snapshots, issued invoices or posted finance entries. Archive linked entities; restrictive FKs, not cascade deletion of financial history. PII retention and erasure need legal policy without deleting required financial evidence.
7. Refund capacity checks include requested/approved/submitted/unknown refunds as held amounts. Same-payment/order locks prevent two partial refunds exceeding capture. Release a held refund amount only after authoritative failure/cancellation.
8. State enums, partial uniqueness, indexes on reconciliation/expiry queues, composite order/payment FKs, deadlock behavior and migration reversibility require real PostgreSQL tests in Stage 2 and feature stages. The logical ERD is not evidence these controls exist.

Stage 2 must map this model to reviewed migrations and database constraints, including which invariants use locks or transactions instead of declarative constraints. No migration or database check is possible in Stage 0's empty application repository.

## Revised money, identity and delivery records

| Record | Required fields / invariants |
|---|---|
| external_identities | user_id FK; unique (issuer, subject); provider Google or Apple; account status. Verified email is contact metadata, never an automatic cross-provider linking key. Staff identity is separately scoped. |
| fx_quotes | Opaque ID, country, display_currency JOD/KWD, display_amount, charge_currency USD, charge_amount, exchange_rate, exchange_rate_source, exchange_rate_timestamp, fetched_at, expires_at, currency_pair/direction, conversion_rule_version, rounding_rule_version, consent timestamp and bound principal/cart revision. Immutable after confirmation; positive rate; timestamp/freshness and country/currency validation. |
| order/attempt FX snapshots | Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules as immutable fields or an immutable FK with retention equal to financial history. Quote ID alone cannot point at a mutable/live rate. Each attempt belongs to exactly one order/quote and has USD charge precision of 2 decimals. |
| warehouses | Versioned warehouse address/location, contact phone, contact email, operational status; configured independently of hosting. Multiple warehouses supported; merchant ownership is optional. Inventory locations belong to one warehouse. Supplier dispatch does not require this warehouse FK. Fulfillment requires valid configuration; historical dispatch retains original snapshot after settings change. |
| delivery_reports, delivery_report_items | Version, report ID, external delivery company, generation time/actor, dispatch origin snapshot (warehouse or supplier), order/shipment references, recipient address/contact, SKU/quantity, instructions, tracking/status, handoff acknowledgment and unique dispatch business key. Generate only for verified captured and source-confirmed fulfillable quantities; no cash collection or card secrets. |
| refunds and disputes | Refund amount/currency USD, original USD capture reference, allocated display components and original FX/policy snapshot; unique provider refund key. Disputes retain deadline/evidence/status and separate debit/reversal postings. Link overlapping refunds/chargebacks to prevent double compensation. |

Proposed conversion: rate means USD per one unit of display currency; `charge_amount = round(display_amount × exchange_rate, 0.01, HALF_UP)`. JOD/KWD totals are finalized to 0.001 before conversion. Convert the final payable display total once, then allocate USD cents to components by largest remainder with stable item-ID tie breaking; allocated cents must sum to the USD charge. This is a proposal awaiting finance/provider evidence, not an approved tax algorithm. No fixed exchange rate. Source, TTL and maximum source age remain Q03.

A confirmed order and its attempt never change amounts on retry. Once no old attempt can charge, expired quote replacement creates a new quote and replacement order linked to the cancelled predecessor, with customer consent and fresh atomic stock checks. Original records remain immutable. No new order/payment while old outcome is UNKNOWN/PENDING. FX quote expiry does not revoke a submitted provider invoice or justify releasing stock.

Automated tax module deferred; legal tax obligations remain. Preserve tax-inclusive/exclusive status, approved manually determined tax components, policy evidence and invoice/credit-note references. Checkout cannot go live until the lawful manual process is approved. No voluntary returns or exchanges; exceptional physical remedy records remain available.

## Financial reporting dimensions

Daily/monthly and country reports show JOD/KWD display sales and approved display tax/cost snapshots alongside original USD gross captures, refunds and dispute liabilities. Report pending, unknown and verified amounts separately; no unverified attempt counts as revenue. Provider payout reports retain settlement currency/amount, fee currency/amount, reserves, payout dates and bank references, and bridge gross USD to net payout with explicit conversion facts and exceptions. Distinguish estimated from actual fees/profit and realized FX differences from sales. Consolidation uses a separately approved reporting currency, timestamped source/rate and policy version; it never rewrites checkout snapshots or mixes currencies in a total. No claim of statutory ledger compliance before accountant review.

## Hybrid source and procurement records

One product/variant supports `Warehouse`, `Dropshipping` or `Hybrid` fulfillment mode. Mode restricts eligible source types; variant identity/SKU is shared across inventory and supplier offers. No separate product records per source. Supplier availability is an observation, never a stock reservation; supplier-reported availability is not guaranteed reserved stock.

| Record | Fields, relationships and logical constraints |
|---|---|
| suppliers | Opaque ID, status/approval version, legal/contact and service region references, manual/API capability, dispatch origins, credential secret reference only. Archive referenced suppliers; production approval separate from synthetic fixtures. |
| warehouses, inventory_locations | Warehouse operational origin/contact version; location FK to warehouse and unique (warehouse_id, location_code), active status. Inventory uniquely keyed by variant/location. No requirement to own a physical warehouse locally or for supplier-only operations. |
| supplier_product_offers | supplier_id, variant_id, external SKU, unique (supplier_id, external_sku, offer_context), source origin, regions, lead time, minimum/maximum quantity, active version, currency and current cost version; validate mapping. One variant may have many offers; supplier identity cannot be reassigned on an existing offer. |
| supplier_availability | offer_id, observed quantity/status, observed_at, received_at, valid_until, source/manual actor, source version and validation result. Reject negative, future, replayed or out-of-order observations and stale data; preserve history. No on_hand/reserved field and no guarantee of supplier hold. |
| supplier_costs | offer_id, exact amount/currency, valid interval, source, observed_at, price-lock terms/version; immutable cost history. Supplier currency may differ from display/USD/settlement; exact currency scale and cost FX provenance need Q19 approval. Never sum unlike currencies or expose cost publicly. |
| order_fulfillment_groups | order_id, source_type WAREHOUSE/SUPPLIER, warehouse_id XOR supplier_id with exclusive FK/type CHECK, origin/destination/service snapshot, commitment window, status, required quantity and cancellation/completion metadata. One source per group; multiple shipments per group. Payment/refund state stays separate. |
| fulfillment_allocations | order_item_id, group_id, variant_id, quantity > 0, source_type, inventory_id XOR offer_id, allocation revision, state, immutable source/cost/shipping policy snapshots. Enforce exactly one source FK with CHECK, including type consistency; composite FKs enforce item/group belong to same order, variant matches inventory/offer, and source matches group. Order lock guards allocated totals and active replacement allocations. |
| supplier_purchase_orders | supplier_id, order_id/group_id, operation_key UNIQUE, stable merchant reference UNIQUE per supplier, state/version, currency/cost total, submitted/deadline times, external order reference UNIQUE per supplier/account scope when present, confirmation/cancellation status, evidence reference. UNKNOWN submission keeps the same operation identity. Group/source composite linkage prevents cross-supplier procurement. |
| supplier_purchase_order_items | purchase_order_id, allocation_id, offer_id, quantity > 0, requested/accepted cost currency/amount, cost version, confirmed quantity/deadline. All items match header supplier/order/group. Replacements have new revision/reference only after old commitment is reconciled/cancelled; old records are retained. |
| supplier_confirmations | PO/item FK, accepted/rejected quantity, locked unit cost/currency, hold expiry, dispatch promise, confirmation scope, evidence, actor/channel/time, supplier event reference UNIQUE in sender scope. Partial confirmations are explicit; accepted quantity cannot exceed requested quantity. Manual evidence cannot claim supplier enforcement without terms. |
| supplier_failures, supplier_cancellations | PO/item/allocation FK, reason STOCK_REJECTED/TIMEOUT/PRICE_CHANGED/FULFILLMENT_FAILED or cancellation reason, affected quantity, detection/request/ack times, UNKNOWN/ACKNOWLEDGED/REJECTED status, supplier evidence, resolution owner and linked replacement/refund/credit. Append evidence; cancellation request alone never releases a supplier obligation. |
| shipments, shipment_items, tracking_events | Shipment belongs to one group/order with exclusive warehouse or supplier origin snapshot, carrier, service, tracking reference and status. shipment_items join allocations with quantity > 0; composite group/order checks. Tracking events record carrier/supplier event ID, occurred/received times, validated status and evidence; idempotent business keys. Warehouse FK nullable for supplier dispatch. |
| supplier operations inbox/outbox | Reuse durable inbox/outbox patterns with supplier/account/environment namespace, stable PO operation key, payload hash/version and lease. External acknowledgment and local effects dedup separately; manual entry uses the same domain guards. No raw API credentials or unlimited supplier payloads. |

Quantity invariants under the order → group/allocation → PO/reservation → sorted inventory lock order: at initial routing, current allocation quantities sum to each ordered item quantity; later, current uncancelled quantities plus terminal cancelled quantities still sum to that original quantity. Historical superseded allocations are excluded and replacement revisions cannot double-count their predecessor. Warehouse allocations reserve the exact matching variant/location; supplier allocations never decrement warehouse inventory. Active procurement/confirmation quantities cannot exceed allocation quantity. Active shipment quantities cannot exceed confirmed, paid, uncancelled allocation quantities; quantity cannot be cancelled/refunded as undelivered after authoritative dispatch without exception handling. Reconcile delivered + cancelled + unresolved quantities to original order quantities. Cross-row sums need transactional locks, not ordinary CHECK constraints.

A unique allocation sale movement and unique order settlement prevent repeated warehouse deduction on capture retry. Authorization alone leaves reservations ACTIVE. A verified capture converts eligible warehouse reservations once; supplier allocations post their own procurement/liability facts without a warehouse sale. Failed/released allocations at capture enter payment exception/refund handling; no negative stock or fabricated commitment. Subsequent cancellation/refund does not automatically replenish sold warehouse stock.

Customer display/USD allocation snapshots extend to group/allocation/shipping components with stable cent allocation and policy versions; their sums equal the immutable original order charge. Group cancellation refunds original allocated USD, never new FX or supplier cost. Supplier cost, payable/deposit, credit and invoice references are independent immutable financial postings with source currency/provenance and original/reversal links; refunding a customer does not prove supplier reimbursement. Supplier payments are separate merchant operations, not customer card processing through an assumed marketplace/split-payment facility.

Full fulfillment requires all originally required groups DELIVERED at their required quantities. A group with cancelled quantities resolves as CANCELLED or PARTIALLY_DELIVERED_CANCELLED; the order closes CANCELLED or PARTIALLY_FULFILLED_CLOSED, never FULLY_FULFILLED. Remaining unresolved groups yield partial/pending/exception status. Refund, PO confirmation, shipment label or report creation alone cannot complete a group. Full-fulfillment status and financial closure are independent.

## Optional payment operation records

If PG11 verifies authorization/capture, `payment_operations` records attempt_id, type AUTHORIZE/CAPTURE/VOID, scoped operation key UNIQUE, canonical payload hash, requested exact USD amount, provider operation reference UNIQUE in account/environment scope, state including UNKNOWN, verified amount/status and timestamps. An attempt's authorized, captured, voided and refundable amounts are separate facts; keep authorization expiry and capture deadline. Transactional attempt/order locks guard total capture against approved authorization and the one-full-capture policy. New operation keys cannot bypass business capture uniqueness; reconcile unknown operations before retry. Do not persist PAN/CVV or reusable card credentials. These logical records are dormant for unsupported capabilities; no new provider feature is asserted.

## v1.3 source, shipping and risk records

BD01–BD13 preserve shared product/variant identity; actual suppliers and warehouse locations/counts are not selected. BD02 source eligibility records origin country/market, service regions and active readiness; enforce domestic Jordan→Jordan / Kuwait→Kuwait only before routing. Configurable market/route tables allow later approved expansion, never an implicit cross-border fallback.

| Logical record | Additional proposed immutable/versioned contract |
|---|---|
| sourcing_policies / sourcing_decisions | Rule version, availability, total fulfillment cost/currency comparison provenance, delivery time, supplier reliability, source eligibility/service region, weights/tie-break, selected/rejected candidates and split plan; no AI/ML requirement |
| shipping_quotes / shipping_allocations | Carrier, origin, destination region, weight/unit, fulfillment source, shipment count, tariff version and pre-payment disclosed display/USD charge components; original USD payment allocation and deterministic cent remainder; shipping allocation rules remain open |
| supplier_sla_policies / PO deadline snapshot | Supplier-specific SLA duration, configurable global maximum, effective deadline, escalation owner, version, acknowledgment/evidence and TIMED_OUT_RECONCILIATION; actual durations open, timeout never cancellation |
| loss_policies / loss_approvals | Approved configurable loss threshold, currency/scope, aggregate exposure/consumption, approver, reason and version; concurrent changes lock budget, missing values block auto-absorption; actual limits/authorities open |
| disclosures / customer_consents / notification_attempts | Pre-payment pending supplier confirmation and shipping/partial-resolution notice version/language/quote, consent timestamp and scope, material-change decision and durable notification status; notification is not consent |
| fulfillment_resolutions / refund allocations | Rejection → alternative sourcing → available-item partial fulfillment and original-USD partial refund of unavailable items/associated charges; full refund if none fulfill or law requires. Evidence, consent/legal gate, policy version, original component cents and held/dispute capacity; never new FX |
| paid_unconfirmed_exposure / reconciliation exceptions | Captured/unconfirmed/refund-due/unknown aging and separately recorded supplier payable/credit, funding and operational limits; no silent liability deletion |

BD08 one full immediate capture precedes supplier confirmation; supplier PAID_AWAITING_CONFIRMATION is independent of payment PAID and fulfillment state. Pending supplier status alone never invalidates capture or blocks healthy groups that pass legal/consent/source gates. Capture truth is always recorded, even if warehouse reservations expired; only eligible ACTIVE allocations sell once. Above-threshold supplier price changes need alternatives and appropriate approval, never automatic customer surcharge (BD13). No voluntary customer cancellation (BD09); mandatory/legal/payment remedies and merchant unavailable-item resolution remain separate audited reasons. Refund completion never automatically restocks. PostgreSQL cross-row sums/locks, scoped unique guards and immutable financial/audit records remain mandatory; no migrations implemented.

## v1.4 refund approval evidence

BD14 extends refunds/refund_items with logical approval evidence: separate request/Finance approval/additional Store Owner approval for large refunds/execution identities and permissions, exact authorized payload/hash and amount, original USD capture/allocation, threshold/policy version, related-request aggregation, timestamps, legal deadline and escalation history. Threshold amount, currency/boundary and aggregation values remain unselected. Transactional locks must protect aggregate refund capacity including pending/UNKNOWN requests/disputes and prevent split-request threshold evasion. Execution revalidates required approvals; material changes invalidate stale evidence. No arbitrary financial history deletion, duplicated refund effect or deadline reset. Internal approval cannot prevent legally required timely refunds. These are design fields only, not migrations.

## Active v1.5 logical schema changes

[Current release data authority](release-v1.5.md) supersedes older USD currency and conversion models for newly launched orders. Use KWD and integer fils with three display decimals; server authoritative order/item/refund KWD allocations; symbolic carrier delivery fee (capped at 2 KWD per shipment by the store–carrier contract) outside financial allocations and not stored as a financial amount; immutable wallet receipt/refund postings and supplier/cost evidence. Add logical records: phone OTP verified identity and account linking, finance/sales WhatsApp numbers and prepared-message attempts, Finance manually confirmed incoming WhatsApp receipts, wallet methods (versioned, Admin-configured), customer transfer claims, Finance verified actual-credit records (transaction reference + evidence + actor), Sales handoffs, shipping address for delivery only, configurable reservation expiry and late-payment exceptions, KWD refund executions/reversals, and group-level supplier fulfillment statuses. A public order reference is not authorization; chat-open is not message receipt, receipt screenshot is not verified funds, and refund-request creation is not executed payment. Financial profit derives from retained KWD ledger entries, never a mutable total overwrite.
