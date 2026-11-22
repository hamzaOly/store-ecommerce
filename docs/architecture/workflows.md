# Reservation, payment and recovery design

Status: proposed Stage 0 behavior. Physical products only. Provider semantics, timeout and commercial policies remain approval blockers. PostgreSQL row locks protect competing writers until transaction completion; consistent lock ordering reduces deadlocks. These are documented mechanisms, not tested project behavior ([PostgreSQL locking](https://www.postgresql.org/docs/current/explicit-locking.html), reviewed 2026-11-16).

The baseline payment sequence below includes the hybrid readiness gate: BD08 selects conditional immediate capture before supplier confirmation, superseding the previous commitment-first default. Authorization is not captured money. Warehouse reservations and supplier commitments are distinct throughout.

## State boundaries

| Entity | Proposed transitions and guards |
|---|---|
| Reservation | ACTIVE → CONFIRMED on atomic paid settlement; ACTIVE → RELEASED on verified safe cancellation; ACTIVE → EXPIRED only after provider reconciliation proves safe expiry. Terminal states do not return to ACTIVE. |
| Payment attempt | CREATED → SUBMITTED → PENDING → SUCCEEDED (verified capture) / FAILED / CANCELLED; optional verified authorization/capture adds AUTHORIZED → CAPTURE_PENDING → SUCCEEDED or VOID_PENDING → VOIDED; any ambiguous submission/status becomes UNKNOWN and enters reconciliation. Authenticated provider success may correct an earlier failure observation; never downgrade a successful capture on an older event. A new attempt is a new record. |
| Order payment | PENDING → PAID only by verified settlement; PENDING → CANCELLED only once no capture can occur under documented provider rules; PAID → PARTIALLY_REFUNDED → REFUNDED after verified refunds. PAYMENT_EXCEPTION explicitly holds mismatches, late captures or duplicate captures pending action. Preserve actual payment records in all cases. |
| Fulfillment | Per group: UNFULFILLED → AWAITING_SOURCE → READY → PROCESSING → SHIPPED → DELIVERED, with PARTIALLY_SHIPPED, PARTIALLY_DELIVERED, EXCEPTION and authorized cancellation. Order aggregation follows the hybrid quantity rules below. Never ship unpaid quantities; block mismatched/unknown-capture scopes and affected source exceptions. A pending supplier group does not block healthy paid groups once their consent/legal and source gates pass. Paid does not mean shipped. |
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
  A->>D: Durable supplier intents only; no supplier submission yet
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
  W->>W: Submit supplier intents only after verified capture
  W->>D: Persist confirmation/rejection/UNKNOWN, source alternatives/refund liability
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

No voluntary customer cancellation is offered (BD09); customer requests enter the mandatory legal/payment-remedy path only. Merchant-initiated unavailable-item resolution is a separate scoped command. An authorized resolution first locks/checks order state and provider attempt resolution. An unpaid order can release reserved quantity only when chargeability is safely closed; paid orders follow refund policy. A timeout is not a cancellation acknowledgment.

Refund approval checks ownership/request origin, finance permission, MFA/recent authentication and the approved no-voluntary-returns/exchanges scope and remaining legal/allocation policy (Q05/Q07). Under order/payment locks allocate refund capacity including pending/unknown requests, write approved request/outbox/audit, then call provider outside DB locks. Reconcile uncertain submission using provider refund reference before retry. Only verified provider completion posts compensating finance entries and adjusts order refund state. Full/partial tax, shipping and promotion allocation need approved policy.

No voluntary returns or exchanges. Exceptional legally required physical remedies require separate quantity tracking, inspection and approved restock disposition. Restock is a unique stock movement, cannot exceed eligible returned quantities, and cannot occur merely because refund succeeded. Chargeback/dispute handling is required; provider deadlines, evidence format and operational ownership remain Q14. Record notices, deadlines, submitted evidence, provisional/final debits and reversals; finance reconciles overlaps with refunds to prevent double compensation. A dispute is not assumed equivalent to a refund or physical return.

## FX lifetime, refund and external delivery revision

Display JOD for Jordan / KWD for Kuwait; charge USD with Visa and Mastercard only. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, currency conversion and rounding rules. Proposed rounding/precision and allocations are in domain-model.md; never assume a fixed exchange rate.

| Event | Required behavior |
|---|---|
| Quote stale, expired, source unavailable, zero/negative/future-dated rate, or cart/country changed before submission | Reject checkout/provider creation; obtain fresh validated quote and explicit consent. No silently higher USD charge. FX-source outage blocks new quotes; never fabricate or use an unapproved stale rate. |
| Quote expires after order creation but before provider submission | Gate submission on quote validity. Safely close old unsubmitted attempt/order, release its reservation transactionally, then replace quote/order with consent and fresh availability check; do not mutate snapshots. |
| Quote expires while provider attempt is SUBMITTED/PENDING/UNKNOWN | Keep original USD amount and reservation; reconcile that attempt. Quote expiry cannot cancel chargeability, trigger a second attempt or reprice a capture. |
| Definitively non-payable prior attempt and retry requested | Reuse immutable order quote only if still valid; otherwise create linked replacement quote/order after safe cancellation. At most one unresolved chargeable attempt per order chain. |
| Verified success arrives after quote expiry | Verify exact originally submitted USD amount/account/order/transaction; apply verified financial settlement below: warehouse reservations must be ACTIVE; supplier commitments may still be pending under BD08 and only gate their dispatch. Released-stock or failed-source capture becomes PAYMENT_EXCEPTION and controlled refund review. |
| Full/partial refund | Refund original USD capture, never today's FX rate. Allocate against original USD component cents/display snapshot; final full remainder equals remaining captured USD. Pending/unknown refunds and chargeback compensation hold capacity; prohibit over-refund. |
| Reconciliation | Match capture/refund/dispute USD gross independently from provider payout currency, FX, fees/reserves and bank net. Missing or mismatching records remain exceptions; do not force equality across currencies. |

After verified payment and fulfillment checks, authorized staff generate a versioned structured delivery report for the external delivery company. Snapshot warehouse address/location, contact phone and contact email independently of hosting for warehouse dispatch, or validated supplier dispatch origin/contact for supplier-to-customer delivery; include recipient/address/contact, SKU quantities, instructions and tracking/status. Validate complete dispatch data, exclude pending/exception orders, enforce unique dispatch keys and record handoff acknowledgment. Carrier status updates require authorized evidence; report generation alone does not mean shipped or delivered. Hosting provider optional during local development.

Automated tax module deferred; legal tax obligations remain. Use only approved manual tax/invoice treatment, captured before quote confirmation; preserve credit-note/refund allocations. Legally required remedies, payment error refunds and chargeback handling remain available despite no voluntary returns or exchanges.

## Hybrid checkout and supplier commitment saga

These are proposed design contracts, not implemented behavior. Warehouse fulfillment, Dropshipping fulfillment, multiple warehouses, multiple suppliers, multi-supplier orders, mixed-source orders and multiple shipments are required. Supplier-reported availability is not guaranteed reserved stock. The fixed lock order is order → groups/allocations → PO/reservations → inventory sorted by (warehouse, location, variant). Every mutating path uses the same order; network calls/manual waits occur outside PostgreSQL transactions.

1. After cart confirmation and Google/Apple authentication, validate delivery eligibility for each origin. Resolve one shared variant identity to approved warehouse locations and/or supplier offers using a versioned routing policy. Check supplier freshness, SKU mapping, cost, quantity bounds and lead times; show split-delivery estimates/charges and obtain customer consent. Do not promise unconfirmed supplier stock. Anonymous cart still creates no reservations or POs.
2. In one local checkout transaction, lock the order/idempotency scope and sorted warehouse rows, atomically reserve all warehouse allocations, create immutable order/items/display/USD/FX snapshots, fulfillment groups/allocations and stable supplier PO intents/outbox. All local changes roll back together on any warehouse shortage. Dropshipping allocations record `AWAITING_CONFIRMATION`, never warehouse reserved quantities. Emit supplier requests only after commit; warehouse-only orders can proceed directly to the payment gate.
3. Payment submission gate: enforce owner-confirmed original display/USD/FX and dynamic shipping quote, serviceable domestic source plan, ACTIVE warehouse holds, recorded pre-payment pending-supplier disclosure and consent, lawful tax/remedy policy and operational refund readiness. Reserve approved paid-unconfirmed exposure/refund funding capacity transactionally before provider submission; pending/UNKNOWN attempts hold capacity until reconciled. Missing/full exposure budgets or aging breaches block new collection via a scoped circuit breaker, while refunds and reconciliation continue. Never free exposure on timeout alone. PG02–PG11 and applicable legal validation plus explicit activation authorization must pass before actual collection. All required supplier allocations confirmed is a **dispatch** predicate for those allocations, never the BD08 collection predicate. If any gate is absent, block collection; do not silently change timing/currency/provider. Do not submit supplier fulfillment POs until verified capture. A durable intent is not an external commitment.
4. On verified immediate capture, preserve the money fact once under common locks even if supplier confirmation is pending. Eligible warehouse reservations convert once to stock sale; supplier allocations become PAID_AWAITING_CONFIRMATION, without warehouse movements. Create immutable finance/audit/outbox and one order settlement. Released warehouse allocations or money mismatches enter scoped PAYMENT_EXCEPTION and compensation; supplier pending alone is expected, not payment failure. Authorization alone leaves reservations ACTIVE and creates no sale/revenue. Duplicate distinct captures remain visible liabilities and receive controlled excess-payment resolution, never a second stock sale.
5. After capture commit, worker or Supplier Operations staff submits one PO intent per supplier group. Enforce unique (supplier, merchant_reference), operation key and canonical payload hash. Manual mode records operator, reference, quantity/cost, evidence and supplier-specific deadline; optional API mode requires validated adapter semantics and status lookup. Network/manual waits stay outside locks. UNKNOWN submission reuses the existing reference for inquiry/manual reconciliation, never a blind new PO. New keys cannot evade business deduplication. Payment is not supplier acknowledgment.
6. Record line-level accepted quantity, cost/currency, valid commitment/dispatch promise and evidence. Partial acceptance cannot confirm all quantities. Supplier stock rejection or supplier timeout affects only relevant quantities. Supplier price changes append cost evidence without overwriting customer or historical supplier snapshots. Apply the loss controls below. Confirmation may follow timeout but cannot silently revive cancelled/superseded allocations. Dispatch requires capture coverage, confirmed source quantity, active source origin/contact data and applicable consent/legal approval, independently for each group.
7. On rejection or inability to fulfill, search eligible alternative sources first using the same domestic rule engine. Preserve customer price/quantity and material delivery terms; obtain consent before material changes. Freeze affected quantities, reconcile old commitment/cancellation and prevent overlapping shipment obligations before activating a replacement. Unknown acknowledgment does not authorize competing dispatch. Healthy captured, committed groups may continue after consent/legal checks. A replacement warehouse allocation needs fresh atomic stock checks, predecessor link, remaining captured/unrefunded capacity and unique sale movement, never another capture/revenue posting. Supplier allocations never decrement warehouse inventory.
8. If alternatives fail, continue available items subject to required consent/legal/notification controls and approve an appropriate partial refund of unavailable items and associated charges. Full refund when no items can be fulfilled or required by law. Do not assume a partial shipment satisfies consent or legal obligations. Refunds use original USD allocations, never a new FX rate; owed customer refund must not wait for supplier reimbursement. Unknown supplier obligations remain separate liabilities for manual reconciliation even after customer refund. Supplier deposit/payable is separately approved procurement, never an assumed provider split-payment feature.

The preceding atomic baseline applies to warehouse allocations; mixed-source operation is a saga of local transactions and remote evidence/compensation, never distributed ACID. Financial PAID, supplier commitment and fulfillment remain independent axes. No new payment attempt while prior chargeability is unresolved; an already paid order is never charged again to replace a failed source.

## Supplier failure, cancellation and compensation

| Event / race | Required response and reconciliation |
|---|---|
| Supplier stock rejection after capture | Preserve PAID; freeze affected quantities and try eligible alternative sourcing first. If no alternative, continue eligible available groups with consent/legal controls and partial original-USD refund; full refund if none can fulfill or law requires. Notify without silent changed price/quantity/material terms. |
| Supplier timeout / UNKNOWN PO | Deadline is configurable per supplier, bounded by configurable global maximum (actual durations open). Mark TIMED_OUT_RECONCILIATION, retain reference/unknown obligation, inquire and escalate manually. Timeout never proves cancellation or authorizes duplicate PO/competing dispatch. Financial reconciliation and owed refunds proceed independently. |
| Supplier price changes | Merchant absorbs only within approved configurable loss threshold. Above threshold attempt alternative sourcing, require appropriate approval, then approved partial/full refund if fulfillment cannot proceed. No automatic extra charge or silent material change. Unconfigured threshold or unknown authority blocks automatic absorption/override. |
| One supplier accepts, another rejects | Continue eligible confirmed/paid groups only after consent/legal controls. Search replacement for rejected quantities, reconcile accepted obligations/cancellation evidence and record separate fees/liability; local rollback cannot undo remote acceptance. |
| Confirmation arrives during refund or replacement | Serialize order/group/allocation revisions and financial capacity. Refunded/cancelled/superseded quantities cannot ship or be revived; record late acceptance and obtain cancellation/intercept evidence. A cancellation request is not acknowledgment. |
| Capture fails or remains UNKNOWN | No supplier fulfillment PO submission; reconcile hosted session before retry/release. No blind second charge. For any preexisting external obligation obtain cancellation evidence separately. |
| Supplier failure after payment | Preserve capture and failure evidence; affected dispatch freezes. Eligible alternatives first, then partial/full original-USD refunds with notification/consent/legal review. Warehouse and other supplier groups continue only if safe. No refund dependency on supplier credit. |
| Failure while another group shipped | Preserve shipped/delivered quantities, never automatic restock. Refund eligible unavailable components and approved associated charges; if law requires broader refund/remedy handle explicitly. Supplier payable and customer refund remain separate. |
| Complete fulfillment failure | No item may ship; full original-USD refund including remaining captured associated charges, with held-capacity/dispute checks. Reconcile unknown supplier liabilities independently and notify customer. |
| Refund timeout / duplicate capture / supplier credit | Preserve unique refund/credit/PO identities and held capacity. Inquire original references before retry; one customer effect per operation and no refund/chargeback double compensation. |

## Rule-based sourcing and domestic shipping

BD01 actual suppliers are not selected; manual operations are mandatory and API integrations optional. BD02 release one permits domestic fulfillment in Jordan and Kuwait only. A Jordan order uses eligible Jordan origins serving its destination, Kuwait uses eligible Kuwait origins. Reject cross-market origins and international direct-to-customer routes before scoring; missing/unknown origin or service coverage is ineligible. Keep extensible market/route configuration for a future separately approved international scope.

BD03 configurable rule-based sourcing evaluates product availability/freshness, total fulfillment cost (including shipping/splits), delivery time, supplier reliability, source eligibility and service region. Version weights, priorities, deterministic tie-breaks, split limits, currency-aware cost comparisons and rejection reasons. No AI/ML dependency. Revalidate under locks for warehouse allocation and at supplier confirmation/dispatch; observed supplier availability is not a reservation. Do not treat unknown reliability/cost as a favorable default. If required policy/configuration is missing, block automated routing and escalate; actual weights/scores remain unselected.

BD10 shipping quote uses delivery company, shipment origin, destination region, weight, fulfillment source and number of shipments. Persist versioned tariff/input/source/weight/region/carrier, planned shipments, per-component display/USD cents and total before payment. Reprice/reconfirm pre-payment cart changes. After capture a reroute/extra split cannot automatically increase the customer's charge; record merchant incremental cost and require consent for material delivery changes. Do not invent free shipping, a flat rate or allocation values.

BD11 refunds use original immutable USD payment allocation for item, discount, approved tax/manual fees and associated shipping. Shipping allocation rules (including shared shipment cost, already-dispatched versus cancelled components and carrier fee treatment) remain open; absence blocks automated calculation/activation until approved. Allocate integer cents deterministically with stored policy/version and stable tie-break; partial allocations plus final remainder equal original capture, capped by remaining refundable capacity including pending/unknown refunds and disputes. Preserve approved before/after resolution and credit-note evidence. A new FX rate or actual replacement supplier cost never recalculates the customer's refund.

## Supplier SLA, price-loss and customer controls

BD12 snapshot supplier-specific confirmation duration, applicable global maximum, effective deadline, configuration version, owner/escalation and request/submission timestamps. Validate positive bounded durations; effective deadline cannot exceed the approved global maximum and must fit disclosed delivery promises. Actual SLA durations/global maximum remain open. UNKNOWN acknowledgment is distinct from rejected/timed-out/cancelled; timestamp expiry triggers inquiry/escalation/manual reconciliation, not assumed remote cancellation. Persist late evidence and audited resolution. Do not keep paid customers indefinitely waiting; approved notification/refund deadlines and escalation procedures are activation prerequisites, with legal deadlines prevailing.

BD13 compare revised supplier landed cost with original cost and approved loss budget using exact decimals and approved cost-currency FX provenance, separately from immutable customer FX. Threshold scope (line/group/order), cumulative loss/reserved approvals, currency, approver and version remain open. Lock aggregate budget/approval consumption against concurrent revisions; splitting changes cannot bypass the limit. Within configured approved loss threshold merchant absorbs increase; above it alternatives first, appropriate approval, then partial/full refund if fulfillment cannot proceed. Missing values never imply unlimited authority. Never charge the customer an additional amount automatically.

Before payment show pending supplier confirmation, shipment plan/estimates, all shipping charges, USD charge and FX disclosure, unavailable-item alternative/partial/full-refund resolution and no voluntary customer cancellation, preserving statutory rights. Record disclosure/policy version, language, quote revision and consent timestamp. Notify capture with pending status, confirmation, rejection/timeout, material replacement proposals, partial/full refund progress/failure and shipment/tracking separately. Use durable outbox and notification deduplication; record delivery attempts and manual escalation, never claim notification delivery proves consent. Actual channels, responsible staff, response/refund deadlines and legally valid consent procedures remain owner/legal decisions. A required consent pending/declined blocks affected changed dispatch; resolve owed refund under law/policy rather than silently shipping.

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
| Fulfillment allocation | AWAITING_SOURCE → PAID_AWAITING_CONFIRMATION after verified capture → COMMITTED → PAID_READY → PARTIALLY_SHIPPED / SHIPPED → DELIVERED; cancellation/exception/supersession are explicit versioned transitions with quantity guards |

Supplier PO status is aggregated from item confirmation/execution quantities: partial confirmation cannot imply CONFIRMED for the whole PO. Group progress aggregates its allocations/shipments; payment status remains an independent axis. A timeout can be followed by a late authoritative acceptance/rejection without deleting timeout history, but cannot silently revive cancelled customer allocations.
