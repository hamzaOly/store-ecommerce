# Components, boundaries and API proposal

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
```

The provider page is a separate browser destination. Card input stays there. Both public and admin applications call protected backend routes; hiding an admin URL offers no authorization. The webhook has provider authentication rather than customer-session authentication. Network exposure, TLS, WAF, isolation and recovery implementation belong to Stage 1 and are not asserted to exist.

## Domain ownership

| Module | Owns | Must not trust |
|---|---|---|
| Identity | Users, credentials, sessions, MFA, role/permission assignments | Client role, raw resource ID as authorization |
| Catalog | Categories, products, variants, translations, images, country prices, cost access | Client price, MIME alone, public cost visibility |
| Cart/Checkout | Cart validation, server quote, checkout/session/idempotency, order snapshot orchestration | Stale cart totals or unsigned quotes |
| Inventory | Balances, reservations, movements and controlled restock | Redis counters, arbitrary admin quantity overwrite |
| Orders | Order identity, items, addresses, policy transitions and fulfillment | Browser success/cancellation as money evidence |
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
| POST /sessions; DELETE /sessions/current | Identity, login limits, CSRF where applicable | Rotate/revoke server session; staff MFA before protected work |
| GET/PUT /cart/items/:variantId | Session-bound owner, CSRF on changes | Resolve variant/product association, quantity and current DB price; zero inventory effects |
| POST /checkouts | Owner, CSRF, Idempotency-Key | Reprice country/currency/tax/shipping/promotions; atomically reserve and create pending order |
| POST /orders/:id/payment-attempts | Owner, CSRF, idempotency, state check | At most one unresolved attempt; provider/account chosen by backend; return allowed hosted URL |
| GET /orders/:id; /orders/:id/invoice | Owner or specifically scoped staff | Persisted server state/private document authorization; client cannot mark paid |
| POST /orders/:id/cancellation-requests | Owner or scoped staff, CSRF, idempotency | Policy check; reconcile payment before release, refund path if captured |
| POST /orders/:id/return-requests | Owner, policy/ownership | Record request; no money/stock effect until approved processes |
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
