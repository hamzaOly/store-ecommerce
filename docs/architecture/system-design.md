# Components, boundaries and API proposal

> **CURRENT v1.5 RELEASE RULES:** [Kuwait-only KWD manual-wallet and WhatsApp click-to-chat source of truth](release-v1.5.md) supersedes conflicting historical text below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only). Stage 1 accepted by the owner on 2026-11-26 (local, synthetic data only; see verification.md); Stage 2 not authorized. (Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started; see verification.md.) (Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized; see verification.md.) (Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally; see verification.md.) (Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized; see verification.md.) (Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized; see verification.md.) (Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized; see verification.md.) (Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized; see verification.md.) (Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized; see verification.md.) (Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized; see verification.md.) (Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started; see verification.md.) (Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized; see verification.md.) (Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized; see verification.md.) (Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress; see verification.md.)


Status: proposed, Stage 0 only. No deployed components or API implementation.

```mermaid
flowchart TD
  Customer[Customer browser: untrusted] --> Edge[CDN / WAF / HTTPS]
  Staff[Staff browser: untrusted, MFA] --> Edge
  Edge --> Store[React storefront Arabic / English]
  Edge --> Admin[React staff interface]
  Store --> API[NestJS modular API]
  Admin --> API
  Provider[External hosted provider / bank / 3DS] --> Hook[HTTPS signed webhook ingress]
  Hook --> API
  API --> DB[(Private PostgreSQL)]
  API --> Redis[(Private Redis: cache / rate limits)]
  API --> Objects[Private object storage]
  API --> Secrets[Secrets Manager]
  API --> Provider
  Worker[Worker / scheduler: same domain rules] --> DB
  Worker --> Provider
  Worker --> Notify[Invoice / notification delivery]
  Worker --> Objects
  Worker --> Supplier[Supplier adapter: manual required, API optional]
  Supplier --> Evidence[Validated confirmations / status evidence]
  Evidence --> API
  Worker --> Carrier[External delivery / structured reports]
```

The provider page is a separate browser destination. Card input stays there. Both public and admin applications call protected backend routes; hiding an admin URL offers no authorization. The webhook has provider authentication rather than customer-session authentication. Local isolation/recovery belongs to Stage 1 after authorization. The edge/TLS/WAF and production Secrets Manager model applies to separately authorized hosted environments, not paid local prerequisites. None is asserted to exist.

## Domain ownership

| Module | Owns | Must not trust |
|---|---|---|
| Identity | Google/Apple external customer identities, anonymous cart capabilities, secure sessions, staff credentials/MFA, role/permission assignments | Client role, raw resource ID as authorization |
| Catalog | Categories, products, variants, translations, images, country prices, cost access | Client price, MIME alone, public cost visibility |
| Cart/Checkout | Anonymous cart validation/ownership transfer after Google or Apple authentication, expiring display/USD FX quote, checkout/session/idempotency, order snapshot orchestration | Stale cart totals or unsigned quotes |
| Inventory | Warehouse/location balances, atomic reservations, movements and controlled restock | Redis counters, arbitrary admin quantity overwrite |
| Orders | Order identity, items, addresses, policy transitions, warehouse configuration and external delivery reports | Browser success/cancellation as money evidence |
| Payments | Provider adapter, attempts, event inbox, status verification, refunds, reconciliation | Event without verified origin and matching amount/currency/account/order |
| Finance | Immutable postings, fees, snapshots, currency-separated reporting | Mutable catalog values applied to old sales |
| Promotions | Rules, eligibility, quota allocation and redemption | Client-calculated discounts |
| Audit/Security | Allowlisted events, correlation and protected access | Raw provider bodies, session secrets or arbitrary before/after blobs |
| Worker | Outbox delivery, reconciliation, reservation processing and retries | Delivery being unique or arriving in order |

Orchestrated settlement runs in one PostgreSQL transaction across module-owned tables through internal services. No provider network call is performed while inventory/order rows are locked. Parameterized SQL may be needed for explicit locks/partial indexes; review and migration tests are mandatory. Prisma by itself does not prove the invariants.

## Proposed API boundaries

Route names are illustrative contracts, not implemented endpoints. Use `/api/v1`; validate input schema, size and rate budgets; return stable problem codes with correlation ID and no internals. Use 401 for missing identity, 403 or non-enumerating 404 for forbidden resources, 409 for state/idempotency conflicts, 422 for invalid business input, and 429 for throttling.

| Boundary / representative route | Caller and enforcement | Authority / effects |
|---|---|---|
| GET /catalog, /products/:id | Public, limited | Public active fields only, localized; no cost/private image metadata |
| GET /auth/:provider/start; GET /auth/:provider/callback; DELETE /sessions/current | Google or Apple customer identity after cart confirmation; state/nonce/PKCE checks, login limits; separate staff auth | Rotate/revoke server session; staff MFA before protected work |
| GET/PUT /cart/items/:variantId | Anonymous capability or authenticated session-bound owner, CSRF on changes | Resolve variant/product association, quantity and current DB price; zero inventory effects |
| POST /checkouts | Owner, CSRF, Idempotency-Key | Require Google/Apple and customer-confirmed unexpired FX quote; validate display and USD amounts, approved manual tax/shipping/promotions; atomically reserve warehouse allocations, persist supplier groups/PO intents and create pending order |
| POST /orders/:id/payment-attempts | Owner, CSRF, idempotency, state check | At most one unresolved attempt; provider/account chosen by backend; return allowed hosted URL |
| GET /orders/:id; /orders/:id/invoice | Owner or specifically scoped staff | Persisted server state/private document authorization; client cannot mark paid |
| POST /orders/:id/remedy-requests | Owner or scoped staff, CSRF, idempotency | Mandatory legal/payment remedy only; no voluntary returns or exchanges or customer cancellation (BD09); no automatic money/stock effects; merchant unavailable-item resolution separately authorized; reconcile payment before release |
| POST /webhooks/:provider | HTTPS, exact versioned signature verification, body limits | Durable verified event inbox; worker verifies provider state and applies guarded effects |
| GET/POST/PATCH /admin/products | Scoped staff, MFA, CSRF | Validate/scan upload; archive historical products; audit nonsecret changes |
| POST /admin/inventory-adjustments | Inventory permission, MFA, CSRF, idempotency and reason | Balance locks + movement + audit; cannot take on-hand below reserved |
| POST /admin/refunds; /:id/approve | Finance permission, MFA, recent reauthentication, policy approval | Cumulative refund lock, provider execution outside DB lock, verified finalization |
| POST /admin/role-assignments | Privileged permission, MFA, reauthentication | Prevent self-escalation; invalidate affected sessions; audit |
| GET /admin/finance, /admin/audit, /admin/security | Separate permissions and pagination/export limits | Currency separation and PII minimization; no generic all-role access |

Idempotency keys are scoped by principal, operation and endpoint version, stored durably with canonical request hash and outcome reference. Same key/same payload returns the same result; different payload returns conflict. In-flight requests return pending/conflict, not a second operation. Retention must exceed possible retries and preserve financial deduplication references; Q09 determines data-retention periods.

Prefer same-origin browser/API routing per interface to simplify cookies/CSRF. Proposed host-only HttpOnly/Secure/SameSite cookies and separate admin/customer session audiences; exact domain and 3DS return behavior need E2E verification. Never use permissive credentialed CORS. CSRF/origin checks cover cookie-authenticated writes; webhook authentication is separate. Callback parameters are untrusted hints; retrieve owner order state from the backend.

## Runtime and operating constraints

Separate development, staging and production accounts/credentials/data; synthetic fixtures only outside production. Private DB/Redis, runtime roles without schema administration, migrations via separately scoped identity, TLS in transit and encrypted backups. Application containers run non-root. Only approved public image derivatives are published; originals/private invoices remain access controlled.

Rate limits and abuse limits apply to login, cart, checkout, provider creation, webhook and exports. Cache/catalog reads may degrade; loss of authoritative session access or DB integrity must deny sensitive writes. Reconciliation backlog, reservation age, dead letters, payment mismatches, stock conflicts and backup failures require alerts. Recovery objectives and actual capacity remain Q10, not invented SLA claims. Exact versions/dependencies and compatibility checks occur only after approval.

## Revised trust and operational boundaries

Physical products only. External delivery company fulfills orders; structured delivery reports are generated by Orders/fulfillment and exposed only to scoped staff. Proposed routes: `GET/PATCH /admin/warehouses/:id`, `POST /admin/delivery-reports`, and `GET /admin/delivery-reports/:id/export` with backend permission, MFA, CSRF on writes, field validation, audit and expiring private downloads. Export a minimal CSV/JSON schema as defined in requirements.md; escape CSV formula cells, prevent duplicate dispatch and reconcile quantities. No automatic carrier integration is assumed.

A server FX adapter supplies timestamped quotes; it is not a payment provider and cannot authorize payments. `POST /checkout-quotes` requires Google or Apple after cart confirmation, resolves server totals and creates the expiring quote. `POST /checkouts` binds that consented quote atomically to order/reservation/attempt. Display JOD for Jordan / KWD for Kuwait; charge USD. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules. No fixed exchange rate; no frontend rate or USD override. Hosted provider accepts Visa and Mastercard only; a generic card method must prove other brands and wallet methods can be excluded for this merchant.

Require Google or Apple authentication after cart confirmation and before checkout/payment. This is identity, not Apple Pay or Google Pay acceptance. Validate identity server-side and issue the merchant session. Anonymous cart capability grants cart access only; merge/transfer under a transaction after authentication and explicit conflict handling, rotate the capability and reprice/reconfirm before checkout. Never merge by a client-supplied user ID or automatically link users by matching email.

Warehouse address/location, contact phone and contact email are required independently of hosting before active warehouse fulfillment readiness. Hosting provider optional during local development; local DB/Redis/worker design does not require cloud selection. Review data regions/processors before hosted staging/production. Automated tax module deferred; legal tax obligations remain with an approved manual invoicing/tax process. No voluntary returns or exchanges; keep legally required remedies, payment error refunds and chargeback handling.

## Hybrid orchestration and supplier trust boundaries

Release one includes Warehouse fulfillment and Dropshipping fulfillment, multiple warehouses, multiple suppliers, multi-supplier orders, mixed-source orders and multiple shipments. Catalog owns shared product/variant identity and fulfillment mode; Inventory owns only warehouse/location stock. Sourcing owns versioned offers, supplier availability and routing policy. Procurement owns supplier purchase orders, manual confirmations, supplier costs and failure/cancellation evidence. Fulfillment owns groups, allocations, shipments, tracking and structured delivery reports. Orders orchestrates these modules with Payments/Finance through the same PostgreSQL domain services, not distributed transactions across external suppliers.

Supplier-reported availability is not guaranteed reserved stock. Remote network calls and manual waiting occur after durable transaction commits and outside locks. Transactional outbox creates a stable procurement intent; supplier acknowledgment is validated into a separate inbox or staff-evidence command. Partial/unknown remote effects use reconciliation and compensation, never pretend that a local rollback cancelled an external PO. Worker retries preserve the same business identity. Routing applies BD03 configurable rules and BD02 domestic eligibility; revalidate region, offer freshness, cost and commitment deadlines; the client cannot choose a cheaper supplier cost or assert a confirmation.

| Proposed boundary | Backend caller / authority |
|---|---|
| GET/POST/PATCH /admin/suppliers; /admin/supplier-offers | Supplier Operations scoped grants, staff MFA, CSRF on writes; validate source identity/variant mapping, region, cost and freshness; cost writes require explicit cost authority |
| GET/PATCH /admin/warehouses/:id/locations | Assigned warehouse permission and backend resource checks; movements remain journaled; no cross-warehouse grant through a submitted location ID |
| POST /admin/supplier-orders/:id/confirmations | Assigned PO and confirmation permission; evidence, quantity/cost/expiry validation, optimistic version/idempotency, append audit; cannot mark customer paid |
| POST /admin/supplier-orders/:id/cancellation-requests | Scoped procurement grant; durable request and external reconciliation; request is not supplier acknowledgment |
| POST /supplier-webhooks/:adapter | Only configured optional adapter, sender-specific authentication/signature/replay checks and limits; supplier evidence cannot authorize payment settlement |
| POST /admin/fulfillment-groups/:id/shipments; /shipments/:id/tracking-events | Source/group-scoped staff or approved authenticated carrier adapter; bounded allocation quantities, verified capture and source commitment; audited status transitions |
| GET /orders/:id/fulfillment-groups | Owner or scoped staff; public response excludes supplier costs, secret IDs and other customers' group/tracking data |

No supplier portal is required. Manual procurement is a controlled backend workflow with actor/evidence/deadline and conflict detection; optional APIs implement the same commands. Supplier endpoint configuration is privileged, allowlisted and protected against SSRF, unsafe redirects, private-network targets, oversized/malicious responses and spreadsheet injection. Credentials are secret references in Secrets Manager, isolated by supplier and environment, rotated and never sent to React/logs.

Local/sandbox readiness allows synthetic source configuration, stub suppliers/FX and payment adapter fixtures; no owned warehouse, commercial registration or production merchant account needed. Real sandbox calls require authorized provider access, not production activation. Production readiness separately records merchant legal/provider approval and active dispatch source origin/contact data. Hosting remains optional locally. Alerts cover supplier confirmation/cancellation deadlines, unknown PO outcomes, price drift, aged authorization/warehouse holds, failed fulfillment, delivery mismatch and unmatched supplier invoice/credit. Ownership/SLAs remain Q16/Q20.

## v1.3 orchestration and action contracts

BD08 selects conditional immediate capture before supplier confirmation. Payment activation requires provider-specific validation (PG02–PG11), original-USD full/partial refunds, applicable legal approval and explicit activation authorization. Collection disabled until gates pass; no implementation or provider support claimed. Orders persists source plan and supplier intents at checkout, Payments verifies capture with signature plus server inquiry, Finance records money/exposure once, then Procurement submits supplier confirmation work from the committed outbox. Fulfillment gates dispatch per paid, confirmed, consent/legal-ready group, never all supplier confirmation as a collection prerequisite.

Sourcing is a configurable rule-based engine with availability, total fulfillment cost, delivery time, supplier reliability, source eligibility/service region and deterministic versioned rules; no AI/ML dependency. BD01 actual suppliers are unselected and manual/API adapters remain supplier-neutral. BD02 hard-filters domestic Jordan/Kuwait routes before ranking; no cross-market or international customer delivery fallback. BD07 real warehouses/counts remain unknown; synthetic fixtures suffice locally.

Quotes owns BD10 shipping inputs: delivery company, origin, destination region, weight, fulfillment source and shipment count, shown before payment. Finance owns original USD payment allocation and BD11 partial/full refund capacity. Procurement triggers alternatives on rejection; Order Management coordinates required consent/notification and available-item continuation. BD12 supplier-specific SLA and global maximum drive inquiry/escalation, never timeout-as-cancellation. BD13 Loss Approval compares cumulative cost exposure with configured authority before absorption/approval; no extra customer charge.

| Proposed command | Backend enforcement |
|---|---|
| POST /admin/orders/:id/source-replacements | Order Management proposal grant plus assigned source/order scope, canonical idempotency/version, domestic eligibility, old-obligation reconciliation, material-change consent and financial capacity |
| POST /admin/supplier-orders/:id/loss-approvals | Separate loss approval grant, recent authentication, configured cumulative threshold/authority, append evidence; supplier confirmation permission alone insufficient |
| POST /admin/orders/:id/fulfillment-resolutions | Merchant unavailable-item resolution only; alternatives first, bounded quantities, consent/legal gate and original-USD refund request; no implicit finance execution |
| POST /orders/:id/material-change-consents | Authenticated order owner, CSRF, exact disclosure/allocation revision and decision scope; notification delivery cannot substitute |
| PUT /admin/suppliers/:id/sla-policy | Explicit supplier configuration grant/resource scope, valid supplier duration bounded by approved global maximum; versioned audit, no invented defaults |

BD06 Store Owner / Super Admin, Product Management, Warehouse Operations, Supplier Operations, Order Management, Finance and Security and Audit are role families, not permission bypasses. Apply action-level and resource-level authorization to all HTTP, bulk/export, worker and manual paths; supplier callback cannot approve refunds or mark customer paid. Finance request/approve/execute and loss override remain separate grants with configured thresholds. No voluntary customer cancellation API; remedy requests preserve legal/payment rights (BD09).

## v1.4 approved technology responsibilities and local boundaries

BD17 approves the core stack and retains the modular monolith. Customer storefront and administrative interface remain logically separate; backend action/resource authorization applies regardless of which UI sends a request. A separately runnable worker shares domain services and PostgreSQL invariants, not independently authoritative services. BD16 fewer than 100 products supports a simple extensible relational catalog and ordinary PostgreSQL queries/indexes; no unnecessary distributed infrastructure or specialized search service. Product count does not determine traffic, concurrency, uptime or capacity. Measure those separately before scaling.

| Approved technology | Responsibility | Relevant tradeoff / review before Stage 1 implementation |
|---|---|---|
| React | Separate customer/admin UI composition; Arabic/English RTL/LTR | UI state cannot authorize payment, price or permissions; avoid unnecessary frontend complexity |
| TypeScript | Typed UI/API/domain code and shared contracts | Compile-time types do not validate untrusted runtime input; backend validation still required |
| NestJS | Modular monolith API, domain boundaries, guards and orchestration | Framework conventions help organization but do not prove resource authorization or transactional correctness |
| PostgreSQL | Authoritative relational catalog, warehouse reservation, payment/finance/audit state and transactions | Locks, indexes, constraints, persistent storage and tested restore remain essential even with a small catalog |
| Prisma | Typed database access and reviewed migrations in Stage 2 | Explicit SQL/locks/constraints may be required; ORM alone does not prevent concurrency bugs |
| Redis | Cache/rate-limit acceleration where justified | Adds a local service; cache loss must not release stock, authorize money or destroy financial truth. Recoverability must be tested independently |
| Docker | Reproducible local service packaging/isolation | Containers share host trust boundaries; daemon/socket privileges, mounts, image provenance and secret leakage require review |
| Ubuntu + Docker Engine + Docker Compose | BD18-approved local OS, container runtime and multi-service configuration | Host/version compatibility and resource use need Stage 1 review. No dependency versions are locked in Stage 0 |

BD15 minimum-cost local development uses free tools wherever practical; no paid hosting, production environment, commercial provider subscription or production merchant account is required. Production operating costs remain undecided; real provider sandbox use still needs authorized access. The production edge/storage/Secrets Manager diagram is a later deployment model, not a list of paid local prerequisites. Tailwind/test tools/CI configuration and future hosting remain proposals where not independently approved.

Local network design: only services that need PostgreSQL/Redis join the appropriate isolated Compose network. Database and Redis have no unnecessary host-published ports; if a later approved debugging need requires access, scope it to loopback, least privilege and temporary exposure, then test it. Service-to-service connections use service identities/DNS and scoped credentials, not a browser's direct DB connection. Restrict outbound access where practical without preventing necessary authorized development operations. A network label alone is not proof of host isolation.

Use a named PostgreSQL volume with a reviewed lifecycle; restarting/recreating a container must preserve data. A volume is not a backup: approve backup location, access/encryption, retention, schedule, restore compatibility and recovery objectives, then test restoration into separate disposable local storage with synthetic records before destructive actions. Redis remains disposable or recoverable under its approved cache/rate-limit policy, never a financial authority. Stage 2 owns application schema/migrations; local readiness checks in Stage 1 do not authorize those migrations.

BD14 Payments/Finance separates refund request, Finance approval, additional Store Owner approval for large refunds and execution. Backend verifies current policy/approval evidence and held refundable capacity under order/payment locks immediately before creating the idempotent provider operation. Supplier/order staff cannot bypass it; Store Owner role alone is not an unrestricted execution grant. Workflow details preserve original USD allocation, UNKNOWN reconciliation, immutable audit and timely statutory refunds.

## Active v1.5 system design and API overlay

[Authoritative Kuwait-first order design](release-v1.5.md) retains React/TypeScript/NestJS modular monolith/PostgreSQL/Prisma/Redis/Docker Compose. Release one uses KWD fils and manual wallet verification instead of card provider APIs. Backend Orders atomically persists checkout snapshot and warehouse holds; Finance inbox is notified immediately; storefront shows greeting and prepared WhatsApp Finance link (customer manually presses Send). Finance staff manually matches received message and verifies actual wallet credit, then internal event moves order to Sales queue. Optional staff-opened prepared WhatsApp to a distinct Sales number does not gate internal handoff. Sales verifies supplier/warehouse sourcing and arranges office pickup or delivery. Proposed scoped endpoints: POST /checkout/orders, POST /admin/orders/:id/finance-whatsapp-receipts, POST /admin/orders/:id/wallet-verifications, POST /admin/orders/:id/sales-handoff, POST /admin/orders/:id/reservation-extensions, POST /admin/orders/:id/wallet-refunds. All writes require backend roles, ownership, idempotency, audit and exact KWD amounts. Preserve independent payment/communication/inventory/supplier/fulfillment states. No production WhatsApp API, card checkout or wallet API assumed.
