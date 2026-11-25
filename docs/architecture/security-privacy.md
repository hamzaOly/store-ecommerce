# Threat model and privacy requirements

> **CURRENT v1.5 RELEASE RULES:** [Kuwait-only KWD manual-wallet and WhatsApp click-to-chat source of truth](release-v1.5.md) supersedes conflicting historical text below. Stage 0 accepted by the owner on 2026-11-25 (see verification.md); earlier FAIL statements below are dated historical records. Stage 1 authorized 2026-11-25 and started (local environment setup only).


Status: Stage 0 design review only. No service has been scanned or security control implemented. Severity is design/business risk, not a discovered exploitable code vulnerability. Required framework mapping follows master Stage 13 (OWASP ASVS 5.0 / API Security Top 10); a control-by-control implementation assessment remains future work.

Assets: credentials/MFA, session secrets, customer/contact/address data, inventory availability, payment identity and money, cost/profit records, private invoices, audit evidence, signing/API keys and backups. Actors: anonymous attacker, malicious customer, compromised staff account, overprivileged insider, compromised dependency/provider, accidental operator and infrastructure failure.

Trust boundaries: untrusted browser → edge/API; public webhook → verification; API/worker → private DB/Redis/storage; merchant backend → external provider; staff browser → privileged actions; CI/deployment → production secrets/runtime. Browser inputs and external notifications are never financial authority by themselves.

## Threats, safeguards and evidence required

| ID / severity | Threat | Required controls | Future proof / residual risk |
|---|---|---|---|
| T01 Critical | Forged payment, replay, duplicate capture/stock sale | Signature + authenticated inquiry + exact amount/currency/order/account checks; inbox and settlement unique guards; reconciliation | Stage 7 forged/duplicate/unordered/mismatch tests and crash recovery; provider outage remains possible |
| T02 High | Overselling, double release, malicious stock changes | Row locks, all-or-nothing reservation, guarded movements and balance checks; safe expiry | Stages 2/5/6 concurrency/rollback; locks require actual DB proof |
| T03 High | IDOR/BOLA, role escalation, cross-user invoice/refund access | Ownership and action scope on every backend route, deny by default, scoped exports, reauthentication | Stages 3/9 all roles × endpoint × owner tests; UI hiding insufficient |
| T04 High | Session theft, brute force, CSRF, credential compromise | Google/Apple issuer/audience/signature/nonce/state/PKCE validation, staff credential policy, high-entropy revocable sessions, rotation, HttpOnly/Secure/SameSite, CSRF/origin checks, MFA and rate limits | Stage 3 expiry/reset/replay/CSRF/MFA tests; 3DS return cookie behavior tested end to end |
| T05 High | Injection/XSS/malicious uploads | Validated DTOs, parameterized queries, contextual output escaping, CSP, allowlisted file content/type/size, quarantine/scan/re-encode | Stages 2/4/5 SQLi/XSS/polyglot/oversize tests; no active user SVG/HTML served from app origin |
| T06 High | Secret or PII disclosure in frontend/logs/backups/provider payload | Secrets Manager, minimal DTOs, log allowlists, encryption/TLS, private storage, scoped signed URLs, scan repository/builds | Stages 1/12 canary secret/log tests and access review; exact key management and retention unresolved |
| T07 High | Insider refund abuse, evidence alteration, history destruction | Separate finance grant, MFA/reverification, refund capacity locks, append-only postings, controlled audit retention | Stages 7/9/10/12 permission/concurrency tests; approval threshold and break-glass remain Q07 |
| T08 High | CI/supply-chain compromise or public DB | Environment/identity separation, minimal tokens, pinned reviewed dependencies, SCA/container/static scans, protected deployment, private services | Stage 1 reachability/secret/container/restore checks; no dependencies to scan in Stage 0 |
| T09 High | Checkout/hold abuse, webhook flood, resource exhaustion | Principal/IP limits, per-account outstanding hold caps, request/body budgets, queue/backlog alerts, reconciled cancellation | Stages 6/8/13 abuse/load tests; safe long payment holds can reduce availability, Q06/Q10 required |
| T10 High | Lost events/backups, unreconciled captured money or stuck refund | Durable inbox/outbox, retry leases, alerts, independent provider reconciliation, encrypted backups and restoration drills | Stages 7/13/14 recovery tests; RPO/RTO and escalation owners unresolved |
| T11 Medium | Tracking misuse, indefinite IP/device retention, VPN discrimination | Minimal checkout events, purpose/retention rules, access review, proportionate step-up; no screen recording by default | Stage 8 privacy review; legal basis/jurisdiction and policy approval still required |
| T12 Medium | FX/tax/rounding/fee misstatement | Exact display/USD decimals, timestamped FX provenance/expiry, immutable snapshots, distinct settlement reports; automated tax module deferred, legal duties retained, approved allocation policies | Stage 10 reference/partial-refund tests; commercial/finance rules remain open |

No automatic control proves zero vulnerabilities. Public product images can be copied once displayed. The site cannot enumerate or close all client programs or reliably detect every VPN; such guarantees are excluded by the master.

## Data inventory and policy decisions

| Data | Purpose and proposed handling | Retention / approval |
|---|---|---|
| Login identifiers and password/MFA credentials | Google or Apple customer identity; store unique issuer/subject, no customer password; staff-only password hashing if approved; hash reset tokens and encrypt recoverable MFA secrets; prohibit log exposure | Lifecycle/reset expiry to approve; restrict identity-module access |
| Session secret vs checkout record ID | Raw session secret only in secure cookie/in-memory handling; server stores hash. Nonsecret checkout ID correlates purchase events | Session expiry and audit retention set independently; Q08/Q09 |
| Name/contact/address snapshots | Delivery, customer service and required invoice records; least fields, encryption and permission scopes | Country-specific lawful retention/deletion and processor locations require owner/legal advice, Q09 |
| IP/browser/risk metadata | Fraud/security monitoring; truncate/hash where suitable, no persistent device fingerprint by default | Minimize retention; approve lawful basis, notice, access and review process before Stage 8 |
| Payment references/status/amount/currency | Reconciliation, refunds and audit; allowlisted facts only | Financial retention policy pending; no PAN/CVV or reusable card credentials anywhere in merchant app |
| Invoice/cost/financial history | Accounting and immutable historical evidence | Controlled archive/retention and compensating corrections; do not erase financial history arbitrarily |
| Audit/security records | Accountability and incident response; redact before/after details using allowlists | Restricted append/read identities; retention/possible WORM requirements pending |
| Images/private files/backups | Catalog or customer documents; validated derivatives public, invoices private | Time-limited signed access, encrypted backups, deletion/restore consistency under approved policy |

Cookies, logs, analytics, cross-border processors, incident notification, data-subject requests and legal holds require an approved privacy policy and appropriate specialist input. No legal compliance conclusion is made here. Essential session/checkout functionality does not authorize screen recording or broader analytics. Never log complete provider payloads merely for debugging: they may contain unnecessary customer/card metadata even on hosted integration.

Stage 0 security conclusion: controls and verification obligations are specified; residual commercial/privacy risks are open. Critical/High runtime findings cannot be assessed before implementation and actual scans. The acceptance gate remains closed; this is not a clean security certification.

## Revision-specific review

Physical products only; external delivery company receives structured delivery reports with minimum recipient/address/contact/quantity fields through scoped private export, never finance/card/session data. Audit export access, limit retention, prevent CSV formula injection and confirm processor/handoff responsibilities. Warehouse address/location, contact phone and contact email are operational configuration independently of hosting, restricted to authorized staff and dispatch recipients. Hosting provider optional during local development; actual processor regions and transfer safeguards are reviewed before hosted deployment.

Require Google or Apple authentication after cart confirmation and before checkout/payment. Verify issuer, audience, signature, token expiry and nonce server-side using trusted provider metadata/keys; bind state/PKCE and exact redirect URI, rotate session and anonymous cart capability. Deny replay, login CSRF, forged/mismatched issuer/audience and cross-user cart merge. Provider subject is identity; matching or relay email does not authorize automatic account linking. Recovery/link/unlink must preserve verified ownership. Do not log OAuth codes, ID/access/refresh tokens or anonymous cart capabilities. Staff MFA remains separate. Google/Apple login does not enable wallet payment methods.

Display JOD for Jordan / KWD for Kuwait; charge USD via hosted Visa and Mastercard only. Preserve display currency and amount, exchange rate and source, exchange rate timestamp, USD payment amount, conversion and rounding rules. No fixed exchange rate. FX quote poisoning, stale/future rates, expiry races and client USD overrides are T01/T12 review scenarios; deny invalid quotes and hold unknown attempts. Never compare a provider's display or net settlement amount as capture authority.

No voluntary returns or exchanges; preserve legally required remedies, payment error refunds and chargeback handling, with finance permission and legal review. Automated tax module deferred; legal tax obligations remain. Tax/manual invoicing and lawful rights need qualified review before live commerce; this document does not decide jurisdiction-specific legal obligations.

## Hybrid supplier and warehouse threat review

Warehouse fulfillment and Dropshipping fulfillment add external supplier trust boundaries. Multiple warehouses, multiple suppliers, multi-supplier orders and mixed-source orders require action plus source/resource grants throughout the backend. Supplier-reported availability is not guaranteed reserved stock. Manual confirmations are evidence-bearing commands, not a staff bypass of payment/stock invariants. Optional supplier APIs have the same domain guards.

| ID / severity | Threat | Required controls | Future proof / residual risk |
|---|---|---|---|
| T13 High | Cross-supplier or cross-warehouse IDOR; supplier learns other orders/costs | Deny by default; scope offers, POs, locations, groups, shipments, reports and exports by assigned supplier/warehouse and action; order owner checks; no supplier portal grant by default | Stage 3/9 supplier A vs B, warehouse A vs B, parent/child ID swapping and bulk/export tests; staff collusion remains possible |
| T14 High | Supplier API credential theft, forged callback, SSRF/exfiltration | Secrets Manager per supplier/environment; least-scope credentials, rotation/revocation, TLS, privileged allowlisted endpoints, private-address/redirect denial, response budgets and sender-specific signature/replay controls; manually verify identity if authenticated callbacks unavailable | Stage 1/6/9 SSRF, wrong sender/key, replay, timeout/size, log-redaction tests; suppliers lacking trustworthy evidence need manual reconciliation |
| T15 High | False/stale availability, malicious price/SKU/quantity, forged manual confirmation | Strict mapping/schema/currency/decimal/quantity validation, observation timestamp/version/TTL, confirmation quantity/cost/expiry evidence and actor; no client prices or automatic higher customer charge | Stage 5/6 stale/future/out-of-order/negative/overflow/mismapped offers, supplier rejection and price-change tests; confirmed supplier may still breach |
| T16 Critical | Duplicate supplier PO/capture, stock corruption, cancellation/dispatch races | Stable business idempotency, inbox/outbox and unique operations, common transaction lock order, warehouse-only sale movements, capability-gated capture and UNKNOWN reconciliation; preserve money and supplier liabilities separately | Stage 2/6/7 crash-after-submit, duplicate operator actions, concurrent warehouse reservations, supplier timeout, late acceptance, refund/dispute overlap tests; no distributed exactly-once guarantee |
| T17 High | Sensitive delivery information leaked to excess suppliers/carriers | Minimum recipient fields only for assigned shipment when required by approved supplier contract; no whole mixed order, card/session/identity tokens or other suppliers' costs; encrypted private evidence/reports, expiring exports, CSV escaping, access audit and processor/retention agreement | Stage 9/12 report/source authorization/redaction/access expiry and formula-injection tests; processor misuse and cross-border legal duties require Q20 review |

Source scope cannot be inferred merely from user-supplied supplier_id or warehouse_id. Composite child/parent relationships and backend checks must both pass, including imported files and async workers. Supplier confirmation authority is separate from cost approval, payment verification, capture/void and refund grants; staff need MFA and sensitive finance actions need reauthentication/approved separation of duties. Credential rotation, PO edits, manual confirmation/cancellation evidence, allocation replacement, dispatch/tracking corrections, supplier price changes/failures and refund outcomes all generate allowlisted audit events with actor/time/source/business reference, without raw supplier payloads or secrets.

Inventory integrity separates physical balances from remote availability/commitment records. Concurrent warehouse reservations have per-location lock/check and journal invariants; a supplier-only allocation has no warehouse movement. Payment integrity keeps verified authorization, capture, refund, supplier payable and delivery facts separate. A supplier event cannot mark a customer paid or increase refund capacity. Paid supplier failure creates exception/compensation evidence, never hides capture or marks the entire mixed order delivered.

Delivery PII sharing occurs only at the minimum stage required by approved quote/confirmation/dispatch contracts: use coarse service region before a full recipient address is necessary. Supplier rejects/failed routes do not gain unrelated customer data. Define legal basis, retention/deletion, encrypted evidence access, cross-border processing and incident handling in Q20; this revision makes no legal or security certification. Local fixtures remain synthetic and require no real warehouse, business registration or production credentials. Production legal/provider approval and active-source readiness gates remain closed.

## v1.3 pre-confirmation collection risk review

BD08 is owner-selected commercial risk, not implemented/provider-approved collection. No activation until provider-specific hosted Visa/Mastercard + 3DS/USD verification/refund evidence, applicable legal approval and explicit activation authorization. Current business direction does not waive T01–T17 or any original-USD/FX/security requirement.

| ID / severity | Scenario | Required controls / future verification |
|---|---|---|
| T18 High | Immediate capture with supplier rejection/complete failure creates refund liquidity and customer harm | Pre-payment pending-supplier disclosure/consent, configurable paid-unconfirmed exposure caps and collection circuit breaker, funded original-USD partial/full refunds independent of supplier credit, aging/manual escalation and separate financial/source statuses; runtime Not run |
| T19 High | Alternative source silently changes price, quantities, material delivery terms or crosses market | BD02 domestic hard filter, BD03 deterministic rules/rejection evidence, backend revision/ownership guards, required material-change consent and scoped dispatch; runtime Not run |
| T20 High | Timeout/late acknowledgment or price drift creates duplicate obligations, loss-limit bypass or extra charge | Stable PO deduplication, unknown reconciliation, supplier SLA/global maximum, cancellation evidence, cumulative locked loss budget and separate approval authority; never auto-charge more; runtime Not run |
| T21 High | Concurrent partial refunds or shipping allocation abuse overcompensates or under-refunds | Original immutable USD payment allocation, component/quantity locks including pending/unknown/dispute capacity, approved shipping/tax/discount rules, secure refund approval and unique execution, final remainder equals remaining capture; runtime Not run |

BD06 authorization uses named role families with action and source/resource checks, deny by default, MFA and finance reauthentication. Supplier/order/warehouse staff cannot approve/execute refunds without explicit finance grants; Security and Audit has scoped review, no financial history erasure. BD09 no voluntary cancellation cannot waive mandatory legal rights, payment-error remedies or chargebacks. BD11 partial delivery is gated by legally valid consent and notification procedure; notification alone does not prove consent. Actual refund thresholds/deadlines, exposure/funding limits, SLA durations, loss authorities and customer procedures remain open. Legal consumer/tax obligations need qualified review before production; technical documentation makes no legal certification.

## v1.4 local container and refund security review

BD14 retains T07/T21: Finance handles authorized refunds; large refunds require additional Store Owner approval with unselected configurable monetary thresholds. Separate request/approval/execution permissions and bind approvals to exact payload/policy/amount. Test wrong-role/resource, missing owner approval, stale/changed approval, concurrent/split requests, duplicate/UNKNOWN provider execution and excessive refunds in later stages. Internal approval must not prevent legally required refunds within applicable deadlines; approve coverage/escalation rather than inventing a bypass or waiting indefinitely.

BD18 approves Ubuntu, Docker Engine and Docker Compose locally, not their installation/configuration now. BD15 minimum cost does not waive least privilege, backups, dependency/image review or synthetic-data rules. Production Secrets Manager remains required at production readiness; local development can use restricted untracked development configuration or appropriate local secret files, never production credentials or real customer/payment fixtures.

| ID / severity | Local design risk | Required review and later evidence |
|---|---|---|
| T22 High | Docker socket/daemon access enables host control, excessive privileges or malicious mounts | Treat Docker socket and docker-group membership as privileged host access. Evaluate compatible rootless operation where practical; otherwise restrict/administer daemon access. No application socket mount, privileged container, host networking or broad host filesystem mount by default; review users/capabilities, read-only paths and narrowly scoped writable data mounts. Test denied access and inspect effective settings in Stage 1 |
| T23 High | Database/Redis published unnecessarily, secret/image/supply-chain leakage | Isolated service networks, minimal ports, no unnecessary PostgreSQL/Redis publication; any justified loopback debug mapping reviewed/tested. Exclude secrets from Git, build context, image layers/history and logs, including Dockerfile ARG/ENV/COPY paths and mounts. Review .dockerignore, configuration and trusted image provenance/updates; choose compatible versions/digests only in Stage 1 and scan then |
| T24 High | Disposable container mistaken for persistent database or backup | Persistent PostgreSQL volume plus approved backup/restore strategy; a volume is not a backup. Approve retention/access/encryption/recovery targets; restore synthetic data into separate disposable storage, test recreation persistence and prevent accidental volume deletion. No real customer or payment data; local access, backup and log review still required |

Threat ratings are design risks, not findings from executed scans. Stage 1 later verifies actual network reachability, mounts/privileges/socket access, secret exclusion, images and restore behavior with recorded commands/results. No Docker service, image, network, volume, backup, infrastructure or migration is created by this documentation revision. Runtime security remains Not run.

## Active v1.5 Kuwait wallet/WhatsApp/OTP threat overlay

[Current release security authority](release-v1.5.md) adds risks: payment screenshot forgery, wrong/reused wallet reference, impersonation by public order number, WhatsApp click mislabeled as message receipt, late funds after inventory release, malicious wallet payee edits, staff role bypass, duplicate refunds, unsafe residential address exposure and OTP brute force. Mitigations: actual wallet-credit Finance check and immutable audit, unique transfer reference and reconciliation, backend RBAC with order ownership, deny chat-link event as proof of message reception, Finance-to-Sales routing only after verified funds, KWD refund outgoing-transfer proof and Store Owner threshold grant, bounded/locked hold release and safe late transfer action, OTP rate limits/replay protection, minimum customer data in prepared WhatsApp text. No real payment, WhatsApp API subscription, OTP vendor or secrets during local development. Historical hosted-card-specific threat cases remain deferred, not current launch acceptance.

### v1.5 threat review — 2026-11-25

Documentary review of the owner decisions recorded on 2026-11-23 to 2026-11-25. It adds threats to the overlay above; the paragraph above is unchanged. No new T-number is assigned.

| Threat | Required mitigation |
|---|---|
| Customer edits the prefilled WhatsApp text (amount, items or reference) | Finance relies only on the recorded order in the database (CR08, CR10); the prefilled text is never authoritative |
| A sender quotes another customer's order reference to Finance | The sending WhatsApp number must match the order's verified phone; on mismatch Finance stops and sends no wallet instructions |
| Order-reference guessing or enumeration | Short random CSPRNG reference, non-sequential and separate from the internal ID (CR07); a public reference is not authorization (CR17) |
| A fake WhatsApp number impersonates Finance and sends a different wallet | The website shows the official Finance number; the customer transfers only to the wallet sent from that official number (owner decision 2026-11-25) |
| Sales sees full customer data before payment (owner-selected trade-off, supplier operations 2026-11-25) | Limited to orders with supplier items; no wallet data; every view recorded in the audit log; backend RBAC |
| Staff send customer data to a supplier during manual communication | Supplier request template carries only SKU, quantity and a store reference; suppliers receive no customer data (related to T17) |
| Order-version replacement used to change the amount | Every order version is immutable; a new version requires recorded customer consent; after PAID_VERIFIED no new version is created, only alternatives with consent or refunds |
| Inventory denial through many unpaid orders, prolonged by the 24-hour underpayment window | Bounded holds (CR15) and a configurable maximum of open orders per account; the value remains open |
| T18 (payment before supplier confirmation) | Accepted by the owner on 2026-11-24 for release one; a Kuwait legal review is required before real payment collection |
