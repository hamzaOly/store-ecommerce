# Threat model and privacy requirements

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
