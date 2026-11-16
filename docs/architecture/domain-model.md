# Logical domain and database model

Status: proposed logical schema, not SQL/Prisma or migrations. All core master Stage 2 tables are represented; extra tables support invariants. UUID-style opaque IDs are proposed; every relationship below needs a real FK where possible. Timestamps use UTC (`timestamptz`); local display is separate. A single stock pool is only a proposal pending Q01.

## Core relationships

```mermaid
erDiagram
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
  users ||--o{ carts : owns
  carts ||--o{ cart_items : contains
  product_variants ||--o{ cart_items : selected
  users ||--o{ checkout_sessions : initiates
  checkout_sessions ||--o| orders : creates
  users ||--o{ orders : owns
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

The ERD shows primary relationships, not every index or optional FK. Audit/security records refer to multiple entity kinds by typed entity ID with controlled retention rather than destructive cascading deletes. Guest checkout is unresolved; this draft assumes authenticated checkout for relationships and does not silently approve guest identity handling.

## Records and constraints

| Records | Main fields and required constraints |
|---|---|
| users, roles, permissions | Normalized unique login identifier; password hash only; status, locale; unique permission codes. user_roles and role_permissions use unique composite pairs and FKs. Credential/reset/MFA records are purpose-limited, encrypted or hashed as appropriate, never exposed. |
| user_sessions | user_id, audience, hashed opaque token, expiry, revocation, authentication strength; unique token hash. Server-side revocation; no raw token in DB logs. |
| categories, products | Localized Arabic/English name/description, category_id, slug, active/archive state. Parent categories cannot cycle. Archive instead of deleting transaction-linked products. |
| product_variants, product_images | product_id FK, unique SKU, validated attributes, archive state; image object key, derivative key, ordering, scan status, optional variant link constrained to same product. Translation records or explicit localized columns are a Stage 2 mapping detail. |
| variant_prices, product_costs | variant_id, country/currency, exact amount, effective interval and version. Amount >= 0; one applicable price/cost per context/time enforced transactionally or with exclusion constraints. Cost currency/conversion source must support approved order-cost policy. No client access to costs. |
| inventory | unique variant_id for proposed single pool; on_hand, reserved integers; CHECK on_hand >= 0, reserved >= 0, reserved <= on_hand. Future locations require changing allocation keys explicitly. |
| carts, cart_items | Cart user/anonymous identity subject to Q08; unique (cart_id, variant_id), quantity > 0. Variant determines product; reject mismatching product_id. Displayed totals are advisory and revalidated. |
| checkout_sessions | Server-generated nonsecret business ID, user/session reference, country, currency, timestamps, risk reference; separate from cookie secret. Unique order linkage; minimization/retention under Q09. |
| orders, order_items | Owner, checkout_session_id UNIQUE, country/currency, payment and fulfillment states, policy version, immutable delivery/billing snapshots, totals. Items hold variant/SKU/title, quantity, price, cost, discount and tax snapshots; quantity > 0, nonnegative payable values. One currency per order; snapshot FX source if costs require conversion. |
| stock_reservations | order_id, inventory_id, quantity > 0, status ACTIVE/CONFIRMED/RELEASED/EXPIRED, expires_at, resolution metadata, version; unique (order_id, inventory_id). Aggregate repeated variants before reserving. |
| stock_movements | inventory_id, order/reservation/return reference, operation key UNIQUE, delta_on_hand, delta_reserved, reason, actor/time. Reservation changes reserved only; sale changes both; no arbitrary update/delete. All balances/movements change in same transaction. |
| payments | One row per payment_attempt (master payments table); order_id, provider, merchant_account_id, environment, exact amount/currency, attempt state, provider request key and invoice/payment/transaction references, verification timestamps. Unique provider reference within its documented account/environment scope. Never PAN/CVV/card token payloads. |
| payment_events | Durable inbox: provider/account/environment, event ID UNIQUE in provider-defined scope (or documented stable dedup key if no event ID), attempt reference, allowed verified fields, processing state and retry times. Signature verification precedes acceptance; event dedup and effect dedup are separate. |
| order_settlements | order_id PRIMARY KEY, payment_id UNIQUE, verified transaction identity UNIQUE in provider/account/environment scope. Composite relationship must prove payment belongs to order; one inventory/financial settlement per order, while duplicate external captures still remain visible in payments. |
| refunds, refund_items | payment_id FK, request key UNIQUE per operation scope, requested amount/currency, reason, approval actor, state, provider refund reference UNIQUE in provider scope. Allocation to order items/fees/shipping/tax; totals cannot exceed unrefunded capture when pending refunds are counted. |
| return_items, shipments | Physical inspection/return disposition and unique restock operation, or fulfillment/tracking status, quantities and actor. Separate return approval from provider refund success; never restock on refund alone. Shipment/return quantities checked under item locks. Carrier integration pending Q04. |
| invoices | Unique order_id and legal invoice reference under approved country rules; immutable issued amounts; correction/credit document links rather than overwrite. Legal numbering/credit note requirements pending Q03. |
| financial_transactions | Immutable posting ID, order/payment/refund/source-event, type, amount, currency, fee/estimate/actual classification and reversal reference; unique business posting key. Corrections are linked compensating entries. Detailed statutory ledger design requires finance review. |
| promotions, coupons | Master promotion fields: type/discount/start/end/limits/eligible products, categories, customer classes, countries/status; coupon code unique after normalization. Eligibility joins and limits are backend-owned. |
| promotion_redemptions | Order/promotion/coupon reference, allocated quota, applied discount, state; unique business application; quota held with checkout and consumed/released atomically under approved policy. Prevent concurrent cap bypass. |
| audit_logs, security_events | Actor/service, typed entity ID, action, UTC timestamp, result, correlation ID and allowlisted change details. Security signals minimized. Protected append access; no ordinary destructive API. |
| idempotency_records, outbox_events | Scoped unique key, request hash/state/resource/result reference; outbox business key UNIQUE, topic, minimal payload, status/retry/lease. Consumers dedup by business key. Persist atomically with source state. |

## Invariants and implementation obligations

1. `available = on_hand - reserved`; sum of ACTIVE reservations equals reserved per inventory row. Initial balances and all subsequent adjustments need journal entries. Cross-row sums cannot be ordinary CHECK constraints: enforce under locks and verify through reconciliation.
2. Reservation, order, settlement, stock movements, finance postings, audit and outbox changes share a transaction for each business effect. Payment rows can truthfully show an external success under exception handling even when order fulfillment is blocked.
3. Use exact NUMERIC(20,3) storage and decimal/string application values; verify overflow bounds. JOD/KWD precision follows the master. Provider request/response representation is adapter-specific and unverified. Round at explicitly approved allocation boundaries, with deterministic remainder assignment; do not invent tax rounding rules.
4. Order payable total = sum(item gross − allocated discount + item tax) + shipping charge + shipping tax − shipping discount. Every component is stored, nonnegative where applicable, and currency-consistent. Shipping charge to customer and merchant shipping cost are distinct.
5. Example from master: `20.000 - 2.000 - 10.000 - 1.000 - 0.500 = 6.500 JOD` estimated profit before additional tax/cost. Actual profit awaits real fees, settlement, returns and approved COGS treatment. Never add JOD and KWD without an approved timestamped FX reporting basis.
6. Mutable catalog/cost/promotion changes cannot alter historical order snapshots, issued invoices or posted finance entries. Archive linked entities; restrictive FKs, not cascade deletion of financial history. PII retention and erasure need legal policy without deleting required financial evidence.
7. Refund capacity checks include requested/approved/submitted/unknown refunds as held amounts. Same-payment/order locks prevent two partial refunds exceeding capture. Release a held refund amount only after authoritative failure/cancellation.
8. State enums, partial uniqueness, indexes on reconciliation/expiry queues, composite order/payment FKs, deadlock behavior and migration reversibility require real PostgreSQL tests in Stage 2 and feature stages. The logical ERD is not evidence these controls exist.

Stage 2 must map this model to reviewed migrations and database constraints, including which invariants use locks or transactions instead of declarative constraints. No migration or database check is possible in Stage 0's empty application repository.
