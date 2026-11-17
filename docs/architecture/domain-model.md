# Logical domain and database model

Status: proposed logical schema, not SQL/Prisma or migrations. All core master Stage 2 tables are represented; extra tables support invariants. UUID-style opaque IDs are proposed; every relationship below needs a real FK where possible. Timestamps use UTC (`timestamptz`); local display is separate. A single stock pool is only a proposal pending Q01.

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
  product_variants ||--|| inventory : stocked
  users |o--o{ carts : may_own
  carts ||--o{ cart_items : contains
  product_variants ||--o{ cart_items : selected
  users ||--o{ checkout_sessions : initiates
  checkout_sessions ||--o| orders : creates
  users ||--o{ orders : owns
  fx_quotes ||--o| orders : freezes
  fx_quotes ||--o{ payments : binds
  warehouses ||--o{ shipments : dispatches
  delivery_reports ||--|{ delivery_report_items : lists
  shipments ||--o{ delivery_report_items : handed_off
  orders ||--|{ order_items : snapshots
  product_variants ||--o{ order_items : references
  orders ||--|{ stock_reservations : reserves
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
| inventory | unique variant_id for proposed single pool; on_hand, reserved integers; CHECK on_hand >= 0, reserved >= 0, reserved <= on_hand. Future locations require changing allocation keys explicitly. |
| carts, cart_items | Nullable user_id or hashed anonymous cart capability with expiry, bound to a server session; ownership exclusive; unique (cart_id, variant_id), quantity > 0. Variant determines product; reject mismatching product_id. Displayed totals are advisory and revalidated. |
| checkout_sessions | Server-generated nonsecret business ID, user/session reference, country, display_currency, charge_currency=USD, fx_quote_id, confirmed_at, timestamps, risk reference; separate from cookie secret. Unique order linkage; minimization/retention under Q09. |
| orders, order_items | Owner, checkout_session_id UNIQUE, country, display_currency/display_amount, charge_currency=USD/charge_amount, fx_quote_id and immutable FX snapshot, payment and fulfillment states, policy version, immutable delivery/billing snapshots, totals. Items hold variant/SKU/title, quantity, price, cost, discount and tax snapshots; quantity > 0, nonnegative payable values. Distinct display and USD charge totals, with FX provenance and policy version; snapshot cost currency/conversion separately. |
| stock_reservations | order_id, inventory_id, quantity > 0, status ACTIVE/CONFIRMED/RELEASED/EXPIRED, expires_at, resolution metadata, version; unique (order_id, inventory_id). Aggregate repeated variants before reserving. |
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
| warehouses | Versioned warehouse address/location, contact phone, contact email, operational status; configured independently of hosting. Single-pool inventory proposal does not decide warehouse count. Fulfillment requires valid configuration; historical dispatch retains original snapshot after settings change. |
| delivery_reports, delivery_report_items | Version, report ID, external delivery company, generation time/actor, dispatch warehouse snapshot, order/shipment references, recipient address/contact, SKU/quantity, instructions, tracking/status, handoff acknowledgment and unique dispatch business key. Generate only for paid/fulfillable quantities; no cash collection or card secrets. |
| refunds and disputes | Refund amount/currency USD, original USD capture reference, allocated display components and original FX/policy snapshot; unique provider refund key. Disputes retain deadline/evidence/status and separate debit/reversal postings. Link overlapping refunds/chargebacks to prevent double compensation. |

Proposed conversion: rate means USD per one unit of display currency; `charge_amount = round(display_amount × exchange_rate, 0.01, HALF_UP)`. JOD/KWD totals are finalized to 0.001 before conversion. Convert the final payable display total once, then allocate USD cents to components by largest remainder with stable item-ID tie breaking; allocated cents must sum to the USD charge. This is a proposal awaiting finance/provider evidence, not an approved tax algorithm. No fixed exchange rate. Source, TTL and maximum source age remain Q03.

A confirmed order and its attempt never change amounts on retry. Once no old attempt can charge, expired quote replacement creates a new quote and replacement order linked to the cancelled predecessor, with customer consent and fresh atomic stock checks. Original records remain immutable. No new order/payment while old outcome is UNKNOWN/PENDING. FX quote expiry does not revoke a submitted provider invoice or justify releasing stock.

Automated tax module deferred; legal tax obligations remain. Preserve tax-inclusive/exclusive status, approved manually determined tax components, policy evidence and invoice/credit-note references. Checkout cannot go live until the lawful manual process is approved. No voluntary returns or exchanges; exceptional physical remedy records remain available.

## Financial reporting dimensions

Daily/monthly and country reports show JOD/KWD display sales and approved display tax/cost snapshots alongside original USD gross captures, refunds and dispute liabilities. Report pending, unknown and verified amounts separately; no unverified attempt counts as revenue. Provider payout reports retain settlement currency/amount, fee currency/amount, reserves, payout dates and bank references, and bridge gross USD to net payout with explicit conversion facts and exceptions. Distinguish estimated from actual fees/profit and realized FX differences from sales. Consolidation uses a separately approved reporting currency, timestamped source/rate and policy version; it never rewrites checkout snapshots or mixes currencies in a total. No claim of statutory ledger compliance before accountant review.
