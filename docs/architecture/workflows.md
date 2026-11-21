# Reservation, payment and recovery design

Status: proposed Stage 0 behavior. Physical products only. Provider semantics, timeout and commercial policies remain approval blockers. PostgreSQL row locks protect competing writers until transaction completion; consistent lock ordering reduces deadlocks. These are documented mechanisms, not tested project behavior ([PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html), reviewed 2026-11-16).

The baseline payment sequence below includes the hybrid readiness gate: supplier commitment must precede collection unless an explicitly approved risk policy permits otherwise. Authorization is not captured money. Warehouse reservations and supplier commitments are distinct throughout.

## State boundaries

| Entity | Proposed transitions and guards |
|---|---|
| Reservation | ACTIVE → CONFIRMED on atomic paid settlement; ACTIVE → RELEASED on verified safe cancellation; ACTIVE → EXPIRED only after provider reconciliation proves safe expiry. Terminal states do not return to ACTIVE. |
| Payment attempt | CREATED → SUBMITTED → PENDING → SUCCEEDED (verified capture) / FAILED / CANCELLED; optional verified authorization/capture adds AUTHORIZED → CAPTURE_PENDING → SUCCEEDED or VOID_PENDING → VOIDED; any ambiguous submission/status becomes UNKNOWN and enters reconciliation. Authenticated provider success may correct an earlier failure observation; never downgrade a successful capture on an older event. A new attempt is a new record. |
| Order payment | PENDING → PAID only by verified settlement; PENDING → CANCELLED only once no capture can occur under documented provider rules; PAID → PARTIALLY_REFUNDED → REFUNDED after verified refunds. PAYMENT_EXCEPTION explicitly holds mismatches, late captures or duplicate captures pending action. Preserve actual payment records in all cases. |
| Fulfillment | Per group: UNFULFILLED → AWAITING_SOURCE → READY → PROCESSING → SHIPPED → DELIVERED, with PARTIALLY_SHIPPED, PARTIALLY_DELIVERED, EXCEPTION and authorized cancellation. Order aggregation follows the hybrid quantity rules below. Never ship PENDING or PAYMENT_EXCEPTION orders. Paid does not mean shipped. |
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
  A->>W: Durable supplier PO intents; verify manual/API commitments
  W->>D: Persist confirmation evidence or rejection/unknown
  A->>P: Hosted payment only under approved readiness/timing gate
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
2. **Checkout transaction:** bind owner and idempotency request/hash, aggregate variants, validate country/display currency/addresses and confirmed unexpired FX quote (including freshness/source/policy), persist immutable USD charge and FX snapshot, plan eligible source allocations/groups and supplier PO intents, lock warehouse inventory rows in sorted (warehouse, location, variant) key order, recheck availability and applicable prices/promotion quotas, create pending order/items/checkout record and CREATED attempt, increment warehouse reserved only, persist supplier intents/outbox without counting availability as reserved, and journal reservation/audit. Persist the same response reference. A failure on any item rolls back all items. No provider request before this commit.
3. **Provider creation:** enforce source readiness and payment timing gate specified below; mark an attempt durably before sending; use provider idempotency/merchant reference if supported and verified. Persist reference afterwards. A timeout, worker crash or lost response is UNKNOWN, not failed. Query by merchant reference and reconcile before another submission. If the provider cannot support safe lookup or retry, require manual resolution and block new attempts. No blind retry that can create two chargeable invoices.
4. **Event acceptance:** verify versioned signature exactly as documented, account/environment, accepted event type and size before durable inbox storage. Do not invent raw-body HMAC rules. Acknowledge duplicates only after finding existing durable acceptance. If persistence fails, return retryable failure; forged events produce no business effect. The inbox permits asynchronous provider inquiry and recovery after acknowledgment.
5. **Verification:** use authenticated server inquiry; compare terminal success, merchant account/environment, attempt/order reference, exact USD charge_amount and charge_currency=USD against the immutable attempt in provider charge fields (not display/settlement fields). Mismatch → PAYMENT_EXCEPTION, alert and hold fulfillment. Save allowlisted facts, not raw card/customer payloads. Browser redirects never satisfy these checks. Missing webhook recovery uses authenticated scheduled inquiry of locally known attempts through the same effect guards, with verification origin recorded.
6. **Settlement transaction:** lock order first, then groups/allocations, attempt and PO/reservations, then inventory in sorted order, consistently across cancellation/expiry/settlement paths. Recheck verified immutable facts and current states. Insert unique order settlement/provider transaction guard; if already applied, return prior result. For each eligible ACTIVE warehouse reservation subtract quantity from both on_hand and reserved, mark CONFIRMED, append stock sale movements. Set PAID, write immutable finance postings, audit and unique outbox invoice/fulfillment events. Commit all together. If DB fails, no partial sale; retry from durable inbox. A second distinct capture does not get discarded as a duplicate event: record it and compensate without a second stock sale.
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
| Verified success arrives after quote expiry | Verify exact originally submitted USD amount/account/order/transaction; apply the hybrid source-readiness and settlement rules below (warehouse reservations ACTIVE and supplier commitments valid). Released-stock or failed-source capture becomes PAYMENT_EXCEPTION and controlled refund review. |
| Full/partial refund | Refund original USD capture, never today's FX rate. Allocate against original USD component cents/display snapshot; final full remainder equals remaining captured USD. Pending/unknown refunds and chargeback compensation hold capacity; prohibit over-refund. |
| Reconciliation | Match capture/refund/dispute USD gross independently from provider payout currency, FX, fees/reserves and bank net. Missing or mismatching records remain exceptions; do not force equality across currencies. |

After verified payment and fulfillment checks, authorized staff generate a versioned structured delivery report for the external delivery company. Snapshot warehouse address/location, contact phone and contact email independently of hosting for warehouse dispatch, or validated supplier dispatch origin/contact for supplier-to-customer delivery; include recipient/address/contact, SKU quantities, instructions and tracking/status. Validate complete dispatch data, exclude pending/exception orders, enforce unique dispatch keys and record handoff acknowledgment. Carrier status updates require authorized evidence; report generation alone does not mean shipped or delivered. Hosting provider optional during local development.

Automated tax module deferred; legal tax obligations remain. Use only approved manual tax/invoice treatment, captured before quote confirmation; preserve credit-note/refund allocations. Legally required remedies, payment error refunds and chargeback handling remain available despite no voluntary returns or exchanges.

## Hybrid checkout and supplier commitment saga

These are proposed design contracts, not implemented behavior. Warehouse fulfillment, Dropshipping fulfillment, multiple warehouses, multiple suppliers, multi-supplier orders, mixed-source orders and multiple shipments are required. Supplier-reported availability is not guaranteed reserved stock. The fixed lock order is order → groups/allocations → PO/reservations → inventory sorted by (warehouse, location, variant). Every mutating path uses the same order; network calls/manual waits occur outside PostgreSQL transactions.

1. After cart confirmation and Google/Apple authentication, validate delivery eligibility for each origin. Resolve one shared variant identity to approved warehouse locations and/or supplier offers using a versioned routing policy. Check supplier freshness, SKU mapping, cost, quantity bounds and lead times; show split-delivery estimates/charges and obtain customer consent. Do not promise unconfirmed supplier stock. Anonymous cart still creates no reservations or POs.
2. In one local checkout transaction, lock the order/idempotency scope and sorted warehouse rows, atomically reserve all warehouse allocations, create immutable order/items/display/USD/FX snapshots, fulfillment groups/allocations and stable supplier PO intents/outbox. All local changes roll back together on any warehouse shortage. Dropshipping allocations record `AWAITING_CONFIRMATION`, never warehouse reserved quantities. Emit supplier requests only after commit; warehouse-only orders can proceed directly to the payment gate.
3. Worker or scoped staff submits one PO intent per supplier group via the same domain operation. Unique (supplier, merchant_reference) and operation key bind retries to the existing PO/payload. Manual mode records reference, operator, requested quantity/cost, evidence and deadline; optional API mode requires verified idempotency/status lookup. Lost response, crash or ambiguous manual entry becomes UNKNOWN; reconcile using the existing reference or contact evidence, never blindly create another order. New keys cannot bypass business deduplication. Supplier acceptance must be a conditional hold/commitment whose release rules are recorded; do not instruct irreversible dispatch before captured payment.
4. Confirm each PO line's exact accepted quantity, locked cost/currency, commitment expiry and dispatch promise. Partial acceptance, stale confirmation, supplier stock rejection, supplier timeout or supplier price changes place affected allocations in EXCEPTION. Supplier-reported availability alone cannot open the gate. Recheck commitment remains valid at payment submission/capture and at dispatch; monitor expiry while the customer is on the hosted page. Price changes cannot alter customer immutable display/USD amounts. Absorb cost only within approved loss authority; otherwise cancel/requote with customer consent after safely closing the old payment/PO chain.
5. The source readiness predicate is all required warehouse reservations ACTIVE and sufficient, all required supplier allocations confirmed for full quantity/cost with enforceable commitment window, no unresolved cancellation or source exception, valid consented quote for new payment submission, and serviceable delivery. Confirm-first immediate capture opens the hosted page only after this predicate holds. Optional authorization-first mode may authorize while supplier confirmations are pending, then recheck this predicate before capture. A deadline alone never proves payment, authorization or supplier cancellation succeeded.
6. On verified capture, record the money fact once even if readiness has since failed. Under the common locks, healthy source allocations proceed and eligible warehouse reservations convert once into stock sale movements. Failed/released allocations cannot be sold or dispatched; record PAYMENT_EXCEPTION and original-USD compensation liability. Supplier allocations never decrement warehouse inventory. Preserve one order settlement and per-allocation sale uniqueness, and post immutable finance/audit/outbox facts in the same local transaction. Global exceptions block automatic dispatch until scoped resolution; no lost captured money. Authorization alone leaves warehouse reservations ACTIVE and creates no sale/revenue.
7. Dispatch only approved captured, source-confirmed quantities. Record warehouse-to-customer or supplier-to-customer origin, group, shipment items, external delivery company, tracking and structured delivery report/handoff evidence. Supplier payment/deposit is a separate authorized procurement obligation; customer payment is neither automatically split nor transferred by an assumed provider feature.

The preceding atomic baseline steps apply to warehouse allocations. If verified capture arrives after a supplier commitment expires or rejects, truthful PAID/capture facts coexist with fulfillment exception/refund liability; never fabricate a supplier confirmation or take another customer payment to fix it. Mixed-source work is a saga of local atomic effects and external evidence/compensation, not one distributed ACID transaction.

## Supplier failure, cancellation and compensation

| Event / race | Required response and reconciliation |
|---|---|
| Supplier stock rejection before collection | Block payment gate; record rejected quantities/evidence. Proposed whole-order default: reconcile/cancel other supplier commitments, close payment chargeability/void authorization if any, then release warehouse holds. Partial cancellation or alternate source needs Q18 consent/policy; no silent lower quantity. |
| Supplier timeout / UNKNOWN PO | Mark exception, retain operation reference, reconcile and alert owner. Do not infer no supplier order, resubmit with a new key, collect payment, or silently release an unknown commercial obligation. Escalation and maximum holds require Q16. |
| Supplier price changes | Snapshot revised supplier cost as new evidence; never overwrite accepted customer charge or old cost. Finance-approved loss absorption or safe cancel/replacement order/quote with consent; no extra card charge or automatic provider repricing. |
| One supplier accepts, another rejects | No all-order readiness until every required group is committed. Compensate accepted PO with acknowledged cancellation/expiry; track fees/liability. A local rollback cannot cancel remote acceptance. |
| Commitment or authorization expires during 3DS/capture | Stop new dispatch/capture where controllable; inquire both systems. Verified capture without commitments becomes fulfillment/payment exception and refund/recovery, never ordinary success. No capture retry while outcome UNKNOWN. |
| Capture fails / customer abandons after supplier confirmation | Prove hosted session non-payable (and void/expire any authorization with evidence), cancel supplier commitments and confirm cancellation; release warehouse holds under locks once safe. Track non-cancellable supplier cost separately; do not invoice the customer a second time. |
| Supplier failure after payment | Freeze affected group and global automatic dispatch pending review, record failure/quantities and customer communication. Approved alternative source needs fresh availability, locked new allocation revision, cancellation of old obligation and consent where delivery changes. Otherwise refund affected original USD components or whole order under Q18; customer refund must not wait for supplier reimbursement. |
| Failure while another group has shipped | Preserve shipped/delivered quantities and payments; never restock them from a supplier rejection. Cancel/refund only eligible undelivered components with approved shipping/discount/tax allocations; compensate supplier payable separately. Do not mark fully fulfilled. |
| Cancellation races shipment or late supplier acceptance | Serialize local transitions by order/group version. Late acceptance after cancel cannot reactivate allocation; record evidence and request supplier cancellation/intercept. A cancellation request is not acknowledgment. Dispatched unknown quantities remain exceptions pending carrier/supplier evidence. |
| Refund timeout / duplicate capture / supplier credit | Preserve separate refund/PO/credit identities, held refund capacity and immutable liabilities. Inquire original references before retry; one customer refund effect per approved operation, reconcile supplier credit independently. Refund/dispute overlaps cannot cause double compensation. |

No new attempt in an order/replacement chain while prior payment/capture is unresolved or still chargeable. Replacing sources never reuses a consumed warehouse reservation or changes original financial snapshots. New warehouse allocations require fresh atomic availability checks. For an already captured order, an approved replacement allocation converts its new reservation once under order/allocation locks only after matching remaining captured, unrefunded customer component capacity and recording predecessor replacement; it creates no second order settlement, revenue or capture. Its unique sale movement guards retries. Consumed stock needs a separate approved unique restock movement, not a refund-triggered balance reversal.

## Fulfillment aggregation and delivery evidence

Each allocation tracks ordered, confirmed, shipped, delivered, cancelled and exception quantities without double-counting. A group can have multiple shipments; a shipment belongs to one group/source and may carry bounded partial quantities from several allocations in that group. Tracking numbers/status updates belong to shipments, not just orders. Validate manual/API evidence, sender, ownership and event ordering; duplicates are no-ops and older tracking cannot regress delivered state. Corrections require explicit audited exception handling.

A group is DELIVERED only when every originally required quantity is delivered with evidence and no cancellation/exception remains. Any cancellation yields CANCELLED or PARTIALLY_DELIVERED_CANCELLED as appropriate. Order FULLY_FULFILLED requires every originally required group fully DELIVERED. One delivered group with others pending means PARTIALLY_FULFILLED; unresolved failures remain EXCEPTION. Delivered plus cancelled groups closes PARTIALLY_FULFILLED_CLOSED, never FULLY_FULFILLED; all cancelled closes CANCELLED. Financial PAID/REFUNDED and fulfillment closure remain independent facts. Report generation/label creation does not count as shipment handoff/delivery.

Structured delivery reports snapshot the correct warehouse or supplier dispatch origin/contact, carrier, recipient, group/shipment IDs, allocation/SKU quantities, tracking/status and handoff acknowledgment with unique dispatch keys. Generate only for permitted captured and committed quantities; exclude costs/card/session data and escape formula cells in CSV. Multiple reports for the same customer order are allowed for different shipments; re-export cannot create another dispatch. No owned warehouse is required locally; active warehouse configuration and supplier origin readiness apply independently before actual dispatch.

## Supplier and group lifecycle contracts

| Entity | Proposed states and transition evidence |
|---|---|
| Supplier availability | OBSERVED / STALE / UNAVAILABLE / INVALID, derived from validated observation/freshness; none constitutes a reservation |
| Supplier PO | DRAFT → SUBMITTING → AWAITING_CONFIRMATION → CONFIRMED / PARTIALLY_CONFIRMED / REJECTED; ambiguous submit becomes UNKNOWN, deadline becomes TIMED_OUT_RECONCILIATION, never inferred cancellation |
| Supplier cancellation | REQUESTED → SUBMITTED → ACKNOWLEDGED / REJECTED / UNKNOWN; only verified acknowledgment or enforceable expiry resolves obligation; late acceptance enters exception |
| Supplier execution | CONFIRMED → READY_FOR_DISPATCH (verified captured allocation) → PARTIALLY_SHIPPED / SHIPPED → DELIVERED; failures at any point record quantities/evidence and EXCEPTION, not erased prior effects |
| Fulfillment allocation | AWAITING_SOURCE → COMMITTED → PAID_READY → PARTIALLY_SHIPPED / SHIPPED → DELIVERED; cancellation/exception/supersession are explicit versioned transitions with quantity guards |

Supplier PO status is aggregated from item confirmation/execution quantities: partial confirmation cannot imply CONFIRMED for the whole PO. Group progress aggregates its allocations/shipments; payment status remains an independent axis. A timeout can be followed by a late authoritative acceptance/rejection without deleting timeout history, but cannot silently revive cancelled customer allocations.
