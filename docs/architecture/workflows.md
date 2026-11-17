# Reservation, payment and recovery design

Status: proposed Stage 0 behavior. Physical products only. Provider semantics, timeout and commercial policies remain approval blockers. PostgreSQL row locks protect competing writers until transaction completion; consistent lock ordering reduces deadlocks. These are documented mechanisms, not tested project behavior ([PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html), reviewed 2026-11-16).

## State boundaries

| Entity | Proposed transitions and guards |
|---|---|
| Reservation | ACTIVE → CONFIRMED on atomic paid settlement; ACTIVE → RELEASED on verified safe cancellation; ACTIVE → EXPIRED only after provider reconciliation proves safe expiry. Terminal states do not return to ACTIVE. |
| Payment attempt | CREATED → SUBMITTED → PENDING → SUCCEEDED / FAILED / CANCELLED; any ambiguous submission/status becomes UNKNOWN and enters reconciliation. Authenticated provider success may correct an earlier failure observation; never downgrade a successful capture on an older event. A new attempt is a new record. |
| Order payment | PENDING → PAID only by verified settlement; PENDING → CANCELLED only once no capture can occur under documented provider rules; PAID → PARTIALLY_REFUNDED → REFUNDED after verified refunds. PAYMENT_EXCEPTION explicitly holds mismatches, late captures or duplicate captures pending action. Preserve actual payment records in all cases. |
| Fulfillment | UNFULFILLED → PROCESSING → SHIPPED → DELIVERED, with separately authorized cancellation/return handling. Never ship PENDING or PAYMENT_EXCEPTION orders. Paid does not mean shipped. |
| Refund | REQUESTED → APPROVED → SUBMITTED → SUCCEEDED / FAILED; UNKNOWN retains held refund capacity and requires reconciliation. Failure can be retried using controlled request identity, without hiding old attempts. |

Reservation resolution metadata can indicate reconciliation required while status remains ACTIVE. Expiration time is a trigger to check, not a terminal state. Only a documented non-payable provider invoice/session outcome permits release; a failed transaction may still leave its hosted invoice payable. Financial success and fulfillability are different facts.

```mermaid
sequenceDiagram
  participant C as Customer
  participant A as API
  participant D as PostgreSQL
  participant P as Hosted provider / 3DS
  participant W as Worker
  C->>A: Browse and prepare anonymous cart, then confirm cart
  C->>A: Google or Apple authentication
  C->>A: Request and confirm expiring display/USD FX quote
  C->>A: Begin checkout (quote, country, idempotency key)
  A->>D: Transaction: validate + lock + reserve + pending order + attempt
  D-->>A: Commit
  A->>P: Create hosted payment outside transaction
  P-->>A: Provider reference / hosted URL (or unknown outcome)
  A->>D: Persist reference or UNKNOWN state
  A-->>C: Hosted URL or pending recovery
  C->>P: Pay on provider site
  P->>A: Signed webhook
  A->>D: Durable verified inbox
  A-->>P: Acknowledge after durable acceptance
  W->>P: Authenticated status inquiry
  P-->>W: Authoritative transaction / amount / currency
  W->>D: Transaction: dedup + PAID + stock + finance + audit + outbox
  W->>D: Read committed outbox
  W-->>C: Invoice / notification with consumer dedup
  C->>A: Read own order state (redirect is only a hint)
```

## Atomic boundaries and retry rules

1. **Cart:** anonymous browsing/preparation is allowed without login; after cart confirmation require Google or Apple authentication before checkout/payment. Securely transfer/merge cart ownership, rotate capability and revalidate. The server resolves variant/product relationship, active state, positive bounded quantities and authoritative prices. Cart additions do not reserve stock. A change in price/shipping/tax requires clear customer reconfirmation before creating the immutable order quote; never silently charge a higher amount.
2. **Checkout transaction:** bind owner and idempotency request/hash, aggregate variants, validate country/display currency/addresses and confirmed unexpired FX quote (including freshness/source/policy), persist immutable USD charge and FX snapshot, lock inventory rows in sorted key order, recheck availability and applicable prices/promotion quotas, create pending order/items/checkout record and CREATED attempt, increment reserved only, and journal reservation/audit. Persist the same response reference. A failure on any item rolls back all items. No provider request before this commit.
3. **Provider creation:** mark an attempt durably before sending; use provider idempotency/merchant reference if supported and verified. Persist reference afterwards. A timeout, worker crash or lost response is UNKNOWN, not failed. Query by merchant reference and reconcile before another submission. If the provider cannot support safe lookup or retry, require manual resolution and block new attempts. No blind retry that can create two chargeable invoices.
4. **Event acceptance:** verify versioned signature exactly as documented, account/environment, accepted event type and size before durable inbox storage. Do not invent raw-body HMAC rules. Acknowledge duplicates only after finding existing durable acceptance. If persistence fails, return retryable failure; forged events produce no business effect. The inbox permits asynchronous provider inquiry and recovery after acknowledgment.
5. **Verification:** use authenticated server inquiry; compare terminal success, merchant account/environment, attempt/order reference, exact USD charge_amount and charge_currency=USD against the immutable attempt in provider charge fields (not display/settlement fields). Mismatch → PAYMENT_EXCEPTION, alert and hold fulfillment. Save allowlisted facts, not raw card/customer payloads. Browser redirects never satisfy these checks. Missing webhook recovery uses authenticated scheduled inquiry of locally known attempts through the same effect guards, with verification origin recorded.
6. **Settlement transaction:** lock order first, then attempt/reservations, then inventory in sorted order, consistently across cancellation/expiry/settlement paths. Recheck verified immutable facts and current states. Insert unique order settlement/provider transaction guard; if already applied, return prior result. For each ACTIVE reservation subtract quantity from both on_hand and reserved, mark CONFIRMED, append stock sale movements. Set PAID, write immutable finance postings, audit and unique outbox invoice/fulfillment events. Commit all together. If DB fails, no partial sale; retry from durable inbox. A second distinct capture does not get discarded as a duplicate event: record it and compensate without a second stock sale.
7. **After commit:** outbox consumer creates one invoice per order using a DB uniqueness guard and delivers via deduplication keys. Retries may redeliver notifications if the external channel lacks idempotency; record attempts and reconcile rather than promising exactly-once email. Invoice numbering remains subject to Q03.

Use bounded retries with jitter on deadlock/serialization errors and worker lease recovery. Re-read the complete transaction state on each retry; never replay only part of a financial operation. Orders serialize against cancellation and refunds; all paths acquire locks in the same order. Final lock/query plan must be tested against real PostgreSQL.

## Failure and recovery policy

| Situation | Required outcome |
|---|---|
| Last unit raced / multi-item stock shortage | Exactly one eligible reservation wins; others get stock conflict; no partial reserved cart/order. |
| Customer loses connection or repeats checkout | Same scoped request returns existing order; authenticated order polling recovers state. Changed payload with same key is conflict. |
| Browser closes or forged success URL | No effect on settlement. Webhook/inquiry resolve status and owner can return later. |
| 3DS decline, abandoned or failed transaction | Resolve attempt but keep reservation while provider invoice may still be payable. Cancel/expire provider session where supported, then prove safe release. |
| 15-minute deadline with PENDING/UNKNOWN payment | Keep ACTIVE reservation; reconcile, alert on age, and escalate under agreed maximum hold/provider cancellation policy. No unconditional cleanup job. |
| Expiry races settlement | Same order/reservation locks serialize; paid wins if verified before safe expiry. Cannot subtract reserved twice or allow released stock to be sold without a new availability check. |
| Late success after safe release/cancel | Record external success and PAYMENT_EXCEPTION; proposed policy is verified compensating refund, no automatic stock sale/shipment. If owner later authorizes re-reservation, lock/check availability and define customer consent; never create negative stock. |
| Duplicate/unordered event | Event identity guard plus settlement guard; repeated success is no-op; older failure cannot undo sale. Refunds are distinct effects. |
| Amount/currency/order/account mismatch | Quarantine and alert; do not mark order paid or expose other-user payment. |
| Provider API unavailable or creation outcome unknown | Pending/unknown retained with backoff and reconciliation; no new charge attempt until old session is terminal/non-payable. Staff can escalate, not fabricate success. |
| Two distinct successful captures for same order | Preserve both money facts; one inventory/financial sale effect, excess capture liability and controlled refund; alert finance. |
| Crash after provider capture / before DB commit | Retry durable event or reconcile attempts; entire settlement retried once guarded by business uniqueness. |
| Worker dies after DB commit / before notification | Outbox remains retryable; no repeat stock/finance posting or invoice record. |
| Stock discrepancy/manual adjustment during hold | Reject adjustment below reserved; alert and investigate journal. No direct balance overwrite. |

## Cancellation, legal remedies, refund and chargeback

Cancellation request first locks/checks order state and provider attempt resolution. An unpaid order can release reserved quantity only when chargeability is safely closed; paid orders follow refund policy. A timeout is not a cancellation acknowledgment.

Refund approval checks ownership/request origin, finance permission, MFA/recent authentication and the approved no-voluntary-returns/exchanges scope and remaining legal/cancellation/allocation policy (Q05/Q07). Under order/payment locks allocate refund capacity including pending/unknown requests, write approved request/outbox/audit, then call provider outside DB locks. Reconcile uncertain submission using provider refund reference before retry. Only verified provider completion posts compensating finance entries and adjusts order refund state. Full/partial tax, shipping and promotion allocation need approved policy.

No voluntary returns or exchanges. Exceptional legally required physical remedies require separate quantity tracking, inspection and approved restock disposition. Restock is a unique stock movement, cannot exceed eligible returned quantities, and cannot occur merely because refund succeeded. Chargeback/dispute handling is required; provider deadlines, evidence format and operational ownership remain Q14. Record notices, deadlines, submitted evidence, provisional/final debits and reversals; finance reconciles overlaps with refunds to prevent double compensation. A dispute is not assumed equivalent to a refund or physical return.

## FX lifetime, refund and external delivery revision

Display JOD for Jordan / KWD for Kuwait; charge USD with Visa and Mastercard only. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, currency conversion and rounding rules. Proposed rounding/precision and allocations are in domain-model.md; never assume a fixed exchange rate.

| Event | Required behavior |
|---|---|
| Quote stale, expired, source unavailable, zero/negative/future-dated rate, or cart/country changed before submission | Reject checkout/provider creation; obtain fresh validated quote and explicit consent. No silently higher USD charge. FX-source outage blocks new quotes; never fabricate or use an unapproved stale rate. |
| Quote expires after order creation but before provider submission | Gate submission on quote validity. Safely close old unsubmitted attempt/order, release its reservation transactionally, then replace quote/order with consent and fresh availability check; do not mutate snapshots. |
| Quote expires while provider attempt is SUBMITTED/PENDING/UNKNOWN | Keep original USD amount and reservation; reconcile that attempt. Quote expiry cannot cancel chargeability, trigger a second attempt or reprice a capture. |
| Definitively non-payable prior attempt and retry requested | Reuse immutable order quote only if still valid; otherwise create linked replacement quote/order after safe cancellation. At most one unresolved chargeable attempt per order chain. |
| Verified success arrives after quote expiry | Verify exact originally submitted USD amount/account/order/transaction; settle if reservation remains ACTIVE. Released-stock capture becomes PAYMENT_EXCEPTION and controlled refund review. |
| Full/partial refund | Refund original USD capture, never today's FX rate. Allocate against original USD component cents/display snapshot; final full remainder equals remaining captured USD. Pending/unknown refunds and chargeback compensation hold capacity; prohibit over-refund. |
| Reconciliation | Match capture/refund/dispute USD gross independently from provider payout currency, FX, fees/reserves and bank net. Missing or mismatching records remain exceptions; do not force equality across currencies. |

After verified payment and fulfillment checks, authorized staff generate a versioned structured delivery report for the external delivery company. Snapshot warehouse address/location, contact phone and contact email independently of hosting; include recipient/address/contact, SKU quantities, instructions and tracking/status. Validate complete dispatch data, exclude pending/exception orders, enforce unique dispatch keys and record handoff acknowledgment. Carrier status updates require authorized evidence; report generation alone does not mean shipped or delivered. Hosting provider optional during local development.

Automated tax module deferred; legal tax obligations remain. Use only approved manual tax/invoice treatment, captured before quote confirmation; preserve credit-note/refund allocations. Legally required remedies, payment error refunds and chargeback handling remain available despite no voluntary returns or exchanges.
