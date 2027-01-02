"""Stage 0 documentary checks, standard library only; never runtime proof.

Run: python3 docs/architecture/verify_docs.py [--self-test]
Checks explicit wording/known contradictions, not arbitrary semantic equivalence.
"""
from pathlib import Path
import re
import sys
from functools import lru_cache
import subprocess
from decimal import Decimal, ROUND_HALF_UP, localcontext
from tempfile import TemporaryDirectory

BASE = Path(__file__).resolve().parent
ROOT = BASE.parent.parent
REQUIRED = (
    "README.md", "release-v1.5.md", "requirements.md", "system-design.md", "domain-model.md",
    "workflows.md", "security-privacy.md", "payment-feasibility.md",
    "stage-plan.md", "verification.md", "../../AGENTS.md",
    "../../ECOMMERCE_MASTER_REFERENCE.md",
)
# Each pair is a policy assertion that must survive in its authoritative scope.
POLICIES = {
    "B01": r"physical products only",
    "B02": r"structured delivery reports?",
    "B03": r"Visa and Mastercard only",
    "B04": r"(?:charge USD|USD charg(?:e|ing))",
    "B04-display": r"JOD for Jordan.{0,10}(?:and|/).{0,5}KWD for Kuwait",
    "B04-rate": r"exchange rate and source",
    "B04-time": r"exchange rate timestamp",
    "B04-amount": r"USD payment amount",
    "B04-rules": r"conversion and rounding rules",
    "B04-dynamic": r"(?:no fixed exchange rate|(?:do not|never) assume a fixed exchange rate)",
    "B05": r"Google or Apple",
    "B05-order": r"after cart confirmation.{0,100}before checkout/payment",
    "B06": r"no voluntary returns or exchanges",
    "B06-remedies": r"legally required remedies",
    "B06-refund": r"payment.error refunds",
    "B06-dispute": r"chargeback",
    "B07": r"automated tax module.{0,15}deferred",
    "B07-duty": r"legal tax obligations remain",
    "B08": r"hosting provider.{0,25}optional.{0,15}(?:local|during local development)",
    "B08-fields": r"warehouse address/location, contact phone and contact email",
    "B08-independent": r"independently of hosting",
}
# Requirements, trust boundaries, threat model, workflows and stage map each
# carry the entire baseline. Other documents own narrower, deeper contracts.
FULL_BASELINE = (
    "../../ECOMMERCE_MASTER_REFERENCE.md", "requirements.md",
    "system-design.md", "workflows.md", "security-privacy.md", "stage-plan.md",
)
SPECIFIC = {
    "../../AGENTS.md": ("physical products only", "structured delivery reports", "Visa and Mastercard only", "Google or Apple", "independently of hosting", "Stage 0 remains FAIL", "docs/stage-0-revision"),
    "domain-model.md": ("NUMERIC(20,3)", "NUMERIC(20,2)", "NUMERIC(38,18)", "exchange_rate_source", "exchange_rate_timestamp", "expires_at", "HALF_UP", "largest remainder", "original USD", "external_identities", "delivery_reports", "warehouse address/location", "no voluntary returns or exchanges", "Automated tax module deferred", "independently of hosting"),
    "payment-feasibility.md": ("No provider selected", "merchant-specific", "USD", "Visa and Mastercard only", "original USD", "quote expiry", "payout currency", "PG02", "PG07", "PG08"),
    "verification.md": ("Acceptance gate: FAIL", "Not run", "Remaining blockers", "B01", "B08", "Stage 1 has not started"),
    "README.md": ("Stage 0 acceptance gate FAIL", "docs/stage-0-revision", "B01–B08"),
}
CONTRADICTIONS = (
    r"one (?:country and one )?currency per (?:immutable )?order",
    r"no automatic FX at checkout",
    r"guest checkout is unresolved",
    r"every answer is currently.{0,8}OPEN",
    r"(?:charge customers in|charge currency\s*[:=]|charging in)\s*(?:JOD|KWD)",
    r"(?:allow|accept|support) voluntary returns",
    r"(?:use|assume) a fixed exchange rate",
    r"hosting provider (?:selection )?is required (?:during|before) local development",
)


# Bounded assertions in the owning documents, not a substitute for design review.
HYBRID_CONTRACTS = {
    "../../AGENTS.md": ("Warehouse, Dropshipping and Hybrid", "Supplier-reported availability is not guaranteed reserved stock", "Manual supplier operations are required", "Production payments require applicable legal and provider approvals"),
    "../../ECOMMERCE_MASTER_REFERENCE.md": ("**Version:** 1.5", "multiple warehouses", "supplier-reported availability is not guaranteed reserved stock", "authorization/capture versus immediate capture", "supplier_purchase_orders", "fulfillment_allocations", "Stage 0 remains FAIL", "Production merchant registration/account approval is not a local-development gate"),
    "requirements.md": ("one product/variant record", "Manual supplier operations are mandatory", "supplier API integrations are optional", "No owned physical warehouse, commercial registration or configured merchant account", "Supplier-reported availability is not guaranteed reserved stock", "Q17", "Supplier Operations staff"),
    "domain-model.md": ("unique (variant_id, inventory_location_id)", "supplier_product_offers", "supplier_availability", "supplier_purchase_orders", "supplier_confirmations", "supplier_costs", "supplier_failures", "supplier_cancellations", "fulfillment_allocations", "order_fulfillment_groups", "shipment_items", "tracking_events", "inventory_id XOR offer_id", "same order", "operation_key UNIQUE", "payment_operations", "warehouse_id XOR supplier_id", "Authorization alone leaves reservations ACTIVE", "PARTIALLY_FULFILLED_CLOSED", "Supplier-reported availability is not guaranteed reserved stock"),
    "system-design.md": ("Procurement owns", "Supplier-reported availability is not guaranteed reserved stock", "POST /admin/supplier-orders/:id/confirmations", "POST /supplier-webhooks/:adapter", "outside locks", "Secrets Manager", "no owned warehouse, commercial registration or production merchant account needed"),
    "workflows.md": ("supplier stock rejection", "supplier timeout", "supplier price changes", "Supplier-reported availability is not guaranteed reserved stock", "unique (supplier, merchant_reference)", "all required supplier allocations confirmed", "Supplier failure after payment", "Supplier allocations never decrement warehouse inventory", "authorization alone", "PARTIALLY_FULFILLED_CLOSED", "customer refund must not wait for supplier reimbursement", "A cancellation request is not acknowledgment"),
    "payment-feasibility.md": ("PG11", "Authorization/capture", "Confirm-first immediate capture", "Immediate capture before confirmation", "Actual collection disabled", "No option is assumed supported", "authorization is not PAID", "No second customer charge", "Supplier reimbursements cannot delay owed customer refunds", "Stage 0 approves selection criteria, conditional flows and the evidence plan"),
    "security-privacy.md": ("Cross-supplier or cross-warehouse IDOR", "SSRF", "Supplier-reported availability is not guaranteed reserved stock", "Stable business idempotency", "Sensitive delivery information", "actor/time/source/business reference"),
    "stage-plan.md": ("manual supplier PO/confirmation/cancellation backend", "PG11", "supplier API integrations are optional", "Stages 0–14 are retained", "Supplier-reported availability is not guaranteed reserved stock", "No physical warehouse ownership, commercial registration or production merchant configuration"),
    "README.md": ("master version 1.4", "Supplier-reported availability is not guaranteed reserved stock", "multiple shipments", "PG11", "V27–V42", "commercial registration/account approval is not a prerequisite for local development"),
    "verification.md": ("V27–V42", "H01–H10", "Acceptance gate: FAIL", "runtime Not run"),
}
# Topic and outcome belong in the same traceable scenario row.
HYBRID_SCENARIOS = {
    "V27": ("Warehouse fulfillment", "atomic reservation"),
    "V28": ("Dropshipping fulfillment", "supplier confirmation/PO"),
    "V29": ("Multi-supplier orders", "each PO/group scoped"),
    "V30": ("Multi-warehouse inventory", "independent location balances"),
    "V31": ("Mixed-source orders", "supplier commitments gate dispatch"),
    "V32": ("Supplier stock rejection", "alternative sourcing first"),
    "V33": ("Supplier timeout", "stable reference"),
    "V34": ("Supplier price changes", "no silent price increase"),
    "V35": ("Partial fulfillment", "cannot mark order fully fulfilled"),
    "V36": ("Supplier fulfillment failure after payment", "no second charge"),
    "V37": ("Refund/reconciliation scenarios", "unknown refund holds capacity"),
    "V38": ("Duplicate supplier order prevention", "same operation key/reference"),
    "V39": ("Warehouse reservation concurrency", "no negative balance"),
    "V40": ("Authorization/capture capability gate", "Unsupported capability disabled"),
    "V41": ("Supplier and warehouse permissions", "Cross-source"),
    "V42": ("Local versus production readiness", "production payments need legal/provider approvals"),
}
HYBRID_CONTRADICTIONS = (
    "Supplier-reported availability is guaranteed reserved stock.",
    "Dropshipping allocations decrement warehouse inventory.",
    "Authorization alone marks the order PAID.",
    "A single delivered group marks the order fully fulfilled.",
    "Physical warehouse ownership is required for local development.",
    "Commercial registration is required for sandbox testing.",
    "Authorization/capture is supported by the selected provider.",
    "Retry an unknown supplier order with a new operation key.",
    "Stage 0 requires production merchant account approval before local development.",
    "Stage 0 requires commercial registration before sandbox testing.",
)


# Self-test mutates one document at a time and reruns every check over all
# documents. Caching per distinct text avoids recomputing the same whitespace
# normalization and casefolding thousands of times; results are unchanged.
@lru_cache(maxsize=256)
def _normalized(text):
    """Collapse whitespace once per distinct document text."""
    return re.sub(r"\s+", " ", text)


@lru_cache(maxsize=256)
def _folded(text):
    """Casefold once per distinct normalized text."""
    return text.casefold()


def check_hybrid(base=BASE):
    errors = []
    for filename, tokens in HYBRID_CONTRACTS.items():
        path = base / filename
        if not path.is_file():
            continue
        content = _normalized(path.read_text(encoding="utf-8"))
        for token in tokens:
            if token.casefold() not in _folded(content):
                errors.append(f"missing hybrid contract {token}: {filename}")
    for filename in REQUIRED:
        path = base / filename
        if not path.is_file():
            continue
        content = _folded(_normalized(path.read_text(encoding="utf-8")))
        for statement in HYBRID_CONTRADICTIONS:
            if statement.casefold() in content:
                errors.append(f"conflicting hybrid policy {statement}: {filename}")
    report = base / "verification.md"
    content = report.read_text(encoding="utf-8") if report.is_file() else ""
    for identifier, tokens in HYBRID_SCENARIOS.items():
        row = re.search(rf"^\| {identifier} \|.*$", content, re.M)
        for token in tokens:
            if not row or token.casefold() not in row.group().casefold():
                errors.append(f"missing hybrid scenario {identifier}: {token}")
    return errors


def check_documents(base=BASE):
    errors = []
    for filename in REQUIRED:
        path = base / filename
        if not path.is_file():
            errors.append(f"missing document: {filename}")
            continue
        content = path.read_text(encoding="utf-8")
        if not content.startswith("# "):
            errors.append(f"missing title: {filename}")
        if len(re.findall(r"^```.*$", content, re.MULTILINE)) % 2:
            errors.append(f"unclosed code fence: {filename}")
        for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", content):
            if target.startswith(("https://", "http://", "#")):
                continue
            relative = target.split("#", 1)[0]
            if not (path.parent / relative).is_file():
                errors.append(f"broken local link: {filename} -> {target}")
        if "\x00" in content:
            errors.append(f"NUL byte: {filename}")
    return errors


def check_traceability(base=BASE):
    errors = []
    for filename, prefix, count in (
        ("../../ECOMMERCE_MASTER_REFERENCE.md", "B", 8),
        ("../../ECOMMERCE_MASTER_REFERENCE.md", "BD", 18),
        ("requirements.md", "R", 20), ("requirements.md", "D", 14),
        ("requirements.md", "Q", 20), ("security-privacy.md", "T", 24),
        ("payment-feasibility.md", "PG", 11), ("verification.md", "V", 62),
        ("../../ECOMMERCE_MASTER_REFERENCE.md", "H", 10),
        ("stage-plan.md", "L", 11),
    ):
        path = base / filename
        content = path.read_text(encoding="utf-8") if path.is_file() else ""
        for number in range(1, count + 1):
            identifier = f"{prefix}{number:02d}"
            if not re.search(rf"^\| {identifier}(?:\s+[^|]*)?\s*\|", content, re.MULTILINE):
                errors.append(f"missing table row {identifier}: {filename}")
    plan = base / "stage-plan.md"
    content = plan.read_text(encoding="utf-8") if plan.is_file() else ""
    for stage in range(15):
        if not re.search(rf"^\| {stage} \|", content, re.MULTILINE):
            errors.append(f"missing stage {stage}")
    return errors


def check_consistency(base=BASE):
    errors = []
    for filename in REQUIRED:
        path = base / filename
        if not path.is_file():
            continue  # Structural check reports missing files.
        content = _normalized(path.read_text(encoding="utf-8"))
        if filename in FULL_BASELINE:
            for identifier, pattern in POLICIES.items():
                if not re.search(pattern, content, re.IGNORECASE):
                    errors.append(f"missing policy {identifier}: {filename}")
        for token in SPECIFIC.get(filename, ()):
            if token.casefold() not in _folded(content):
                errors.append(f"missing contract {token}: {filename}")
        # Do not flag the explicit prohibition 'Do not assume ...'.
        cleaned = re.sub(r"(?:do not|never) (?:assume|use) a fixed exchange rate", "", content, flags=re.I)
        for pattern in CONTRADICTIONS:
            if re.search(pattern, cleaned, re.I):
                errors.append(f"obsolete/conflicting policy {pattern}: {filename}")
    return errors


# v1.3 bounded business contracts; no runtime or general semantic proof.
V13_CONTRACTS = {'../../AGENTS.md': ('BD01–BD13',
                     'BD08 supersedes',
                     'explicit activation authorization',
                     'Technical repository documentation must be English'),
 '../../ECOMMERCE_MASTER_REFERENCE.md': ('**Version:** 1.5',
                                         'Owner-selected commercial risk',
                                         'explicit activation authorization',
                                         'supplier-specific configurable confirmation SLAs',
                                         'No voluntary customer cancellation',
                                         'Shipping allocation rules'),
 'requirements.md': ('BD08 selects conditional immediate capture before supplier confirmation',
                     'Store Owner / Super Admin',
                     'Product Management',
                     'Warehouse Operations',
                     'Supplier Operations',
                     'Order Management',
                     'Finance',
                     'Security and Audit',
                     'backend checks on resource/action/ownership'),
 'workflows.md': ('configurable rule-based sourcing',
                  'total fulfillment cost',
                  'supplier reliability',
                  'Reject cross-market origins',
                  'before actual collection',
                  'After capture commit',
                  'appropriate partial refund of unavailable items and associated charges',
                  'Full refund when no items can be fulfilled or required by law',
                  'Shipping allocation rules',
                  'original immutable USD payment allocation',
                  'bounded by configurable global maximum',
                  'Within configured approved loss threshold merchant absorbs increase',
                  'Never charge the customer an additional amount automatically',
                  'notification delivery proves consent'),
 'domain-model.md': ('shipping_quotes / shipping_allocations',
                     'supplier_sla_policies',
                     'loss_policies / loss_approvals',
                     'PAID_AWAITING_CONFIRMATION',
                     'original USD payment allocation'),
 'system-design.md': ('action-level and resource-level authorization',
                      'POST /admin/orders/:id/source-replacements',
                      'POST /orders/:id/material-change-consents',
                      'BD08 selects conditional immediate capture before supplier confirmation'),
 'payment-feasibility.md': ('BD08 owner-selected baseline',
                            'Actual collection disabled',
                            'applicable legal approval',
                            'explicit activation authorization',
                            'No option is assumed supported',
                            'original-USD full/partial refunds'),
 'security-privacy.md': ('T18 High',
                         'T19 High',
                         'T20 High',
                         'T21 High',
                         'funded original-USD partial/full refunds',
                         'collection circuit breaker'),
 'stage-plan.md': ('BD01–BD13',
                   'immediate capture before confirmation',
                   'explicit activation authorization'),
 'README.md': ('master version 1.4', 'BD01–BD13', 'customer Arabic/English RTL/LTR is preserved'),
 'verification.md': ('BD01–BD13',
                     'V43–V55',
                     'Acceptance gate: FAIL',
                     'refund processing deadlines')}
V13_DECISIONS = {'BD01': ('Actual suppliers are not selected', 'manual or API'),
 'BD02': ('Domestic fulfillment', 'eligible local sources', 'outside release one'),
 'BD03': ('rule-based',
          'availability',
          'total fulfillment cost',
          'delivery time',
          'supplier reliability',
          'service region'),
 'BD04': ('alternative sourcing first', 'Never silently alter'),
 'BD05': ('JOD for Jordan / KWD for Kuwait', 'USD', 'immutable', 'No payment provider selected'),
 'BD06': ('Store Owner / Super Admin',
          'Product Management',
          'Warehouse Operations',
          'Supplier Operations',
          'Order Management',
          'Finance',
          'Security and Audit',
          'action-level and resource-level'),
 'BD07': ('locations/counts not finalized',
          'Multiple warehouses/inventory locations',
          'no owned physical warehouse required locally'),
 'BD08': ('before supplier confirmation',
          'superseding',
          'commercial risk',
          'not implemented or provider-approved',
          '3DS',
          'disclosure',
          'refund capability',
          'applicable legal approval',
          'explicit activation authorization'),
 'BD09': ('No voluntary customer cancellation',
          'mandatory legal rights',
          'payment-error remedies',
          'chargebacks',
          'merchant-initiated'),
 'BD10': ('delivery company',
          'shipment origin',
          'destination region',
          'weight',
          'fulfillment source',
          'number of shipments',
          'before payment'),
 'BD11': ('alternatives fail',
          'available items',
          'partial refund',
          'associated charges',
          'Full refund',
          'law requires',
          'consent/notification/legal',
          'original immutable USD payment allocation',
          'never new FX'),
 'BD12': ('Supplier-specific',
          'global maximum',
          'unknown acknowledgment',
          'manual reconciliation',
          'Timeout never proves cancellation',
          'durations/global maximum open'),
 'BD13': ('Merchant absorbs',
          'configurable loss threshold',
          'alternatives',
          'appropriate approval',
          'partial/full refund',
          'Never auto-charge',
          'authorities open')}
V13_SCENARIOS = {'V43': ('Unselected suppliers and warehouses',),
 'V44': ('Cross-market routing restrictions',),
 'V45': ('Rule-based sourcing and alternative sourcing',),
 'V46': ('Immediate capture before supplier confirmation',),
 'V47': ('Permission enforcement',),
 'V48': ('Supplier rejection after capture',),
 'V49': ('No voluntary customer cancellation',),
 'V50': ('Dynamic shipping allocation and partial refunds',),
 'V51': ('Complete fulfillment failure',),
 'V52': ('Supplier timeout and unknown acknowledgment',),
 'V53': ('Supplier price changes',),
 'V54': ('Customer communication and consent',),
 'V55': ('English-only technical documentation',)}
V13_SCENARIO_OUTCOMES = {'V43': 'Manual multi-supplier adapters and multiple warehouse/location fixtures work without real '
        'source ownership or production registration; no supplier-specific dependency',
 'V44': 'Jordan→Kuwait or Kuwait→Jordan source and unknown origin rejected before scoring; '
        'domestic eligible local source required; no international fallback',
 'V45': 'Availability, total fulfillment cost, delivery time, supplier reliability and source '
        'eligibility/service region evaluated under versioned rules; rejected supplier searches '
        'eligible alternative first, no silent price/quantity/material-term change',
 'V46': 'Conditional verified hosted USD capture while supplier pending preserves PAID and '
        'PAID_AWAITING_CONFIRMATION separately; no supplier dispatch until commitment; absent '
        'provider/refund/legal validation or activation authorization blocks collection',
 'V47': 'Supplier/warehouse/order staff cannot approve or execute refund without finance '
        'action/resource grant; cross-source and wrong-owner IDs denied; Super Admin has no '
        'automatic bypass',
 'V48': 'Preserve capture, freeze affected group, alternative sourcing first, notify and obtain '
        'required consent; healthy confirmed groups continue only with legal/consent gates; no '
        'second charge',
 'V49': 'Voluntary request denied; mandatory legal rights, payment-error remedies, chargebacks and '
        'merchant unavailable-item resolution retained',
 'V50': 'Carrier/origin/destination region/weight/source/shipment count quoted before payment; '
        'original USD payment allocation includes approved associated charges; '
        'partial/unknown/dispute capacity locked; no new FX or surcharge on split/reroute',
 'V51': 'Alternatives exhausted and no item can fulfill triggers full original-USD refund with '
        'remaining-capacity checks; legal full-refund rights apply even if partial fulfillment '
        'proposed; supplier credit cannot delay refund',
 'V52': 'Supplier-specific SLA bounded by configurable global maximum; inquiry/escalation/manual '
        'reconciliation keep stable PO identity; timeout never proves cancellation; late '
        'acceptance cannot revive refunded quantities',
 'V53': 'Within approved configurable loss threshold merchant absorbs; above threshold alternative '
        'sourcing then appropriate approval, partial/full refund if unable; concurrent changes '
        'cannot bypass budget; never auto-charge extra',
 'V54': 'Pre-payment pending-supplier disclosure and shipping/FX consent recorded; material '
        'changes require appropriate consent; notification delivery alone never authorizes partial '
        'shipment; unknown/failed refunds trigger escalation',
 'V55': 'Tracked technical files reject Arabic script; customer Arabic/English RTL/LTR support '
        'remains required; documentary scan is not localization runtime evidence'}
V13_UNSAFE = ('Collect payment without provider validation or activation authorization.',
 'Supplier commitment must precede collection.',
 'Prefer supplier commitment before collection.',
 'Immediate capture before confirmation is prohibited.',
 'All supplier confirmations are required before payment.',
 'Refund rejected supplier items without attempting alternative sourcing.',
 'Supplier rejection erases the captured payment.',
 'Partial fulfillment automatically proves customer consent.',
 'Continue fulfillment without required consent or legal review.',
 'Use the current FX rate to calculate refunds.',
 'Refunds can exceed captured USD.',
 'Wait for supplier reimbursement before refunding the customer.',
 'Cross-market sourcing is allowed in release one.',
 'International direct-to-customer shipping is enabled in release one.',
 'Supplier timeout proves cancellation.',
 'Retry an unknown supplier PO using a new reference.',
 'Automatically charge the customer for supplier price increases.',
 'Unconfigured loss thresholds allow unlimited absorption.',
 'Shipping charges can be disclosed after payment.',
 'Allocate shipping refunds without an approved policy.',
 'Voluntary customer cancellation is offered.',
 'Supplier Operations can approve refunds without a finance grant.',
 'Super Admin bypasses resource authorization.',
 'Stage 0 acceptance gate PASS.')

ARABIC_SCRIPT = re.compile("[\u0600-\u06ff\u0750-\u077f\u0870-\u089f\u08a0-\u08ff\ufb50-\ufdff\ufe70-\ufeff\U00010e60-\U00010e7f\U00010ec0-\U00010eff\U0001ee00-\U0001eeff]")


def check_v13(base=BASE):
    errors = []
    for filename, tokens in V13_CONTRACTS.items():
        path = base / filename
        content = _normalized(path.read_text(encoding="utf-8")) if path.is_file() else ""
        for token in tokens:
            if token.casefold() not in _folded(content):
                errors.append(f"missing v1.3 contract {token}: {filename}")
    for filename in (*REQUIRED, "verify_docs.py"):
        path = base / filename
        if not path.is_file():
            errors.append(f"missing English scan target: {filename}")
            continue
        content = path.read_text(encoding="utf-8")
        if ARABIC_SCRIPT.search(content):
            errors.append(f"Arabic script in technical documentation: {filename}")
        if filename == "verify_docs.py":
            continue  # Negative fixture literals deliberately contain unsafe wording.
        normalized = _folded(_normalized(content))
        for statement in V13_UNSAFE:
            if statement.casefold() in normalized:
                errors.append(f"conflicting v1.3 policy {statement}: {filename}")
    for filename, cases in (("../../ECOMMERCE_MASTER_REFERENCE.md", V13_DECISIONS), ("verification.md", V13_SCENARIOS)):
        path = base / filename
        content = path.read_text(encoding="utf-8") if path.is_file() else ""
        for identifier, tokens in cases.items():
            row = re.search(rf"^\| {identifier} \|.*$", content, re.M)
            required = (*tokens, V13_SCENARIO_OUTCOMES[identifier]) if identifier.startswith("V") else tokens
            for token in required:
                if not row or token.casefold() not in row.group().casefold():
                    errors.append(f"missing v1.3 row {identifier}: {token}")
    return errors


def scan_tracked_arabic():
    """Scan every tracked technical Markdown/Python/text document, including new ones."""
    result = subprocess.run(["git", "ls-files", "-z"], cwd=ROOT, check=True, capture_output=True)
    paths = [Path(p.decode("utf-8")) for p in result.stdout.split(b"\0") if p]
    paths = [p for p in paths if p.suffix.lower() in {".md", ".py", ".rst", ".txt"}]
    failures = []
    for path in paths:
        for number, line in enumerate((ROOT / path).read_text(encoding="utf-8").splitlines(), 1):
            if ARABIC_SCRIPT.search(line):
                failures.append(f"{path}:{number}")
    for failure in failures:
        print(f"FAIL: Arabic script: {failure}")
    print(f"{'FAIL' if failures else 'PASS'}: tracked-file Arabic-character scan: {len(paths)} technical files, {len(failures)} matching lines")
    return bool(failures)



# v1.4 owning-file and row-scoped contracts; textual design checks only.
V14_CONTRACTS = {'../../AGENTS.md': ('Authorized Stage 0 v1.4',
                     'additional Store Owner approval',
                     'free local tools',
                     'Docker Engine and Docker Compose',
                     'Stage 1 learning checklist'),
 '../../ECOMMERCE_MASTER_REFERENCE.md': ('**Version:** 1.5',
                                         'BD14–BD18',
                                         'Production operating costs remain undecided',
                                         'dependency versions await Stage 1 compatibility review',
                                         'Stage 0 acceptance remains pending (FAIL)'),
 'README.md': ('master version 1.4',
               'v1.4 owner decisions and learning plan',
               'Stage 1 learning checklist'),
 'requirements.md': ('BD17 APPROVED',
                     'additional Store Owner approval for large refunds',
                     'monetary threshold/currency/boundary',
                     'no artificial schema cap at 99',
                     'before implementation. Do not lock versions now'),
 'system-design.md': ('v1.4 approved technology responsibilities',
                      'no unnecessary distributed infrastructure or specialized search service',
                      'A volume is not a backup',
                      'Production operating costs remain undecided',
                      'no dependency versions are locked in Stage 0',
                      'no unnecessary host-published ports'),
 'workflows.md': ('v1.4 refund approval and deadline controls',
                  'a second Finance approver cannot substitute for the owner',
                  'monetary threshold is not yet selected',
                  'splitting or concurrent requests cannot evade owner approval',
                  'Internal approval processes must not prevent legally required refunds within '
                  'applicable deadlines',
                  'Missing coverage is an operational blocker for new collection'),
 'domain-model.md': ('v1.4 refund approval evidence',
                     'additional Store Owner approval for large refunds',
                     'Threshold amount, currency/boundary and aggregation values remain unselected',
                     'pending/UNKNOWN requests/disputes'),
 'security-privacy.md': ('v1.4 local container and refund security review',
                         'T22 High',
                         'T23 High',
                         'T24 High',
                         'Docker socket and docker-group membership as privileged host access',
                         'image layers/history',
                         'No real customer or payment data'),
 'stage-plan.md': ('Stage 1 learning checklist — v1.4',
                   'explain purpose, alternatives/tradeoffs',
                   'actual test commands/results',
                   'Planning only: do not execute Stage 1 tasks',
                   'Production operating costs remain undecided'),
 'verification.md': ('Current v1.4 commands and results',
                     'Remaining Stage 0 acceptance decisions after v1.4',
                     'BD14–BD18/V56–V62/L01–L11',
                     'Acceptance gate: FAIL')}

V14_ROWS = {'../../ECOMMERCE_MASTER_REFERENCE.md': {'BD14': ('Finance staff',
                                                  'additional Store Owner approval',
                                                  'configurable thresholds',
                                                  'separate request/approval/execution',
                                                  'audit',
                                                  'duplicate/excess',
                                                  'applicable deadlines',
                                                  'monetary threshold'),
                                         'BD15': ('Minimum-cost local development',
                                                  'Ubuntu',
                                                  'free local tools',
                                                  'No paid hosting',
                                                  'production environment',
                                                  'commercial provider subscription',
                                                  'production merchant account',
                                                  'Production operating costs remain undecided'),
                                         'BD16': ('fewer than 100 products',
                                                  'relational catalog extensible',
                                                  'unnecessary distributed infrastructure',
                                                  'specialized search services',
                                                  'traffic, concurrency, uptime or capacity'),
                                         'BD17': ('React, TypeScript, NestJS, PostgreSQL, Prisma, '
                                                  'Redis and Docker',
                                                  'modular monolith',
                                                  'logically separated storefront/admin',
                                                  'backend-enforced permissions',
                                                  'responsibilities/tradeoffs',
                                                  'dependency versions await Stage 1 compatibility '
                                                  'review'),
                                         'BD18': ('Ubuntu with Docker Engine and Docker Compose',
                                                  'Isolate database/Redis networks',
                                                  'persistent PostgreSQL',
                                                  'approved backup/restore',
                                                  'unnecessary published DB/Redis',
                                                  'secrets from Git/images',
                                                  'Docker socket access',
                                                  'privileges',
                                                  'mounts',
                                                  'image provenance',
                                                  'development configuration',
                                                  'No real customer or payment data')},
 'verification.md': {'V56': ('BD14',
                             'Large refund approval',
                             'Finance handles authorized refunds; large refunds require additional '
                             'Store Owner approval, separate request/approval/execution grants, '
                             'exact payload/version evidence and cumulative anti-splitting checks; '
                             'missing owner approval denies discretionary execution'),
                     'V57': ('BD14',
                             'Refund deadline and duplicate/excess controls',
                             'Internal approval cannot prevent legally required refunds within '
                             'applicable deadlines; approved coverage/escalation preserves legal '
                             'rights; pending/UNKNOWN/dispute capacity and idempotency prevent '
                             'duplicate or excessive refunds, original USD allocation unchanged'),
                     'V58': ('BD15',
                             'Minimum-cost local development',
                             'Ubuntu/free local tools wherever practical; no paid hosting, '
                             'production environment, commercial provider subscription or '
                             'production merchant account as a Stage 1 prerequisite; production '
                             'operating costs remain undecided'),
                     'V59': ('BD16',
                             'Small extensible product catalog',
                             'Fewer than 100 products initially, no schema cap at 99, relational '
                             'variants and hybrid sources preserved; no unnecessary distributed '
                             'infrastructure or specialized search; no '
                             'traffic/concurrency/uptime/capacity target inferred'),
                     'V60': ('BD17',
                             'Approved stack and modular monolith',
                             'React, TypeScript, NestJS, PostgreSQL, Prisma, Redis and Docker '
                             'approved; modular monolith and logically separate storefront/admin '
                             'use backend permissions; dependency versions await Stage 1 '
                             'compatibility review'),
                     'V61': ('BD18',
                             'Local isolation persistence and secret safety',
                             'Ubuntu with Docker Engine and Docker Compose; isolated DB/Redis '
                             'networks, no unnecessary published ports, persistent PostgreSQL plus '
                             'approved backup/restore strategy; socket/privileges/mounts/image '
                             'provenance/configuration reviewed, secrets excluded from Git/images, '
                             'synthetic fixtures only'),
                     'V62': ('BD15 BD17 BD18',
                             'Stage 1 learning without execution',
                             'L01–L11 explain every future decision, image/container, '
                             'Engine/Compose, Dockerfile/.dockerignore, services/networks, '
                             'volumes, logs, environment/secrets, health, DB/Redis connectivity, '
                             'privileges/security and testing; tests follow each future step, '
                             'Stage 1 not executed')},
 'stage-plan.md': {'L01': ('Image vs. container',
                           'template',
                           'Inspect image/container',
                           'start/stop/recreate'),
                   'L02': ('Docker Engine and Docker Compose',
                           'compatib',
                           'validate a minimal',
                           'review effective settings'),
                   'L03': ('Dockerfile and .dockerignore',
                           'build context',
                           'synthetic canary',
                           'image filesystem/history/logs'),
                   'L04': ('Services and networks',
                           'Published host ports',
                           'deny unneeded peer/external access',
                           'loopback-only'),
                   'L05': ('Volumes and persistence',
                           'not a backup',
                           'restart/recreate persistence',
                           'restore to separate disposable',
                           'Do not apply application migrations'),
                   'L06': ('Logs and debugging',
                           'credentials',
                           'controlled harmless startup/configuration error',
                           'redact synthetic secret canaries'),
                   'L07': ('Environment variables and secrets',
                           'restricted untracked',
                           'missing/invalid configuration',
                           'no server secrets'),
                   'L08': ('Health checks',
                           'service ready',
                           'healthy/unhealthy',
                           'bounded failures',
                           'recovery'),
                   'L09': ('PostgreSQL and Redis connectivity',
                           'least-privilege',
                           'denied wrong credentials',
                           'safe cache loss/recovery'),
                   'L10': ('Container privileges and security',
                           'Docker socket/group access',
                           'image provenance',
                           'Inspect effective',
                           'scans'),
                   'L11': ('Basic testing and troubleshooting',
                           'record actual results',
                           'each changed step',
                           'before Stage 2')},
 'requirements.md': {'D01': ('BD17 APPROVED', 'Versions await Stage 1 compatibility review'),
                     'D02': ('BD17 retains modular monolith',),
                     'Q10': ('BD15', 'BD16', 'BD17', 'BD18', 'production costs remain open'),
                     'Q13': ('Do not lock versions now',)}}

V14_UNSAFE = ('Large refunds require Finance approval only.',
 'Another Finance approver replaces Store Owner approval for large refunds.',
 'A refund executor may approve its own request without separate permission.',
 'Missing refund threshold grants unlimited Finance authority.',
 'Split refund requests to avoid Store Owner approval.',
 'Legally required refunds must wait indefinitely for Store Owner approval.',
 'Internal approval resets the legal refund deadline.',
 'Pending or UNKNOWN refunds do not consume refundable capacity.',
 'Stage 1 requires paid hosting.',
 'Stage 1 requires a production environment.',
 'Stage 1 requires a commercial provider subscription.',
 'Stage 1 requires a production merchant account.',
 'Production operating costs are approved.',
 'Fewer than 100 products guarantees low traffic.',
 'Product count defines concurrency and uptime targets.',
 'The catalog schema is limited to 99 products.',
 'Stage 1 requires specialized search services.',
 'The core technology stack remains unapproved.',
 'The backend must use microservices in release one.',
 'Admin UI checks replace backend authorization.',
 'Dependency versions are locked in Stage 0.',
 'PostgreSQL and Redis must be published on all host interfaces.',
 'A persistent PostgreSQL volume replaces backups.',
 'Application containers require Docker socket access.',
 'All development containers run privileged by default.',
 'Copy local secrets into Docker images.',
 'Commit development secrets to the repository.',
 'Use real customer or payment data in local fixtures.',
 'Stage 1 has started.')

def check_v14(base=BASE):
    errors = []
    contents = {}
    for filename in REQUIRED:
        path = base / filename
        contents[filename] = path.read_text(encoding="utf-8") if path.is_file() else ""
        normalized = _folded(_normalized(contents[filename]))
        for token in V14_CONTRACTS.get(filename, ()):
            if token.casefold() not in normalized:
                errors.append(f"missing v1.4 contract {token}: {filename}")
        for statement in V14_UNSAFE:
            if statement.casefold() in normalized:
                errors.append(f"conflicting v1.4 policy {statement}: {filename}")
    for filename, cases in V14_ROWS.items():
        for identifier, tokens in cases.items():
            # L rows include a descriptive label in their first cell.
            row = re.search(rf"^\| {identifier}(?: [^|]*)? \|.*$", contents[filename], re.M)
            for token in tokens:
                if not row or token.casefold() not in row.group().casefold():
                    errors.append(f"missing v1.4 row {identifier}: {token}: {filename}")
    return errors



# Current release (2026-11-23): v1.5 overrides dated market/payment rules.
# Older check_consistency/check_v13/check_v14 assertions are historical
# traceability checks only, and must not be mistaken for launch policy.
# Their "FAIL" tokens protect dated historical records; they do not describe
# the current gate. Since the owner Stage 0 acceptance and Stage 1
# authorization (both 2026-11-25) the current-state checks below require the
# acceptance statement and its limits, the Stage 1 authorization and its
# scope limits, the rootless environment record, and the current Stage 1
# status ("authorized 2026-11-25 and started") in each v1.5 banner.
# Since the owner Stage 1 acceptance (2026-11-26) each banner must also state
# that acceptance and that Stage 2 is not authorized, and verification.md must
# keep the acceptance record and its limits.
V15_OWNING = {
    "../../AGENTS.md": ("release-v1.5.md", "Kuwait", "manual", "Stage 1", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "../../ECOMMERCE_MASTER_REFERENCE.md": ("**Version:** 1.5", "release-v1.5.md", "historical", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "README.md": ("release-v1.5.md", "KWD", "manual", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "release-v1.5.md": ("CR01", "CR20", "KWD", "manually", "the owner accepted Stage 0", "Updated 2026-11-25: Stage 1 started, local environment setup only"),
    "requirements.md": ("release-v1.5.md", "verified phone OTP", "Finance", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "system-design.md": ("release-v1.5.md", "wallet", "Sales", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "domain-model.md": ("release-v1.5.md", "KWD", "Finance", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "workflows.md": ("release-v1.5.md", "customer", "KWD", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "payment-feasibility.md": ("release-v1.5.md", "KWD", "card", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "security-privacy.md": ("release-v1.5.md", "OTP", "wallet", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "stage-plan.md": ("release-v1.5.md", "Stage 7", "wallet", "Stage 1 authorized 2026-11-25 and started (local environment setup only)"),
    "verification.md": ("release-v1.5.md", "V82", "V96", "Stage 0", "Owner Stage 0 acceptance statement — 2026-11-25", "Stage 0 gate: **PASS** (documentary design acceptance)", "Not authorized by this statement", "Stage 1 or any later stage", "Owner Stage 1 authorization — 2026-11-25", "synthetic data only", "No live providers, no paid hosting, no merge to main", "Stage 1 authorized 2026-11-25 and started (local environment setup only)", "Stage 1 environment setup — 2026-11-25", "Security Options: rootless"),
}
V15_STAGE1_ACCEPTED = ("Stage 1 accepted by the owner on 2026-11-26 "
                       "(local, synthetic data only; see verification.md); Stage 2 not authorized")
for _name in V15_OWNING:
    if _name != "release-v1.5.md":
        V15_OWNING[_name] += (V15_STAGE1_ACCEPTED,)
V15_OWNING["release-v1.5.md"] += ("Updated 2026-11-26: Stage 1 accepted by the owner; Stage 2 not authorized",)
V15_OWNING["verification.md"] += ("Owner Stage 1 acceptance — 2026-11-26",
                                  "for the local development environment with synthetic data only",
                                  "Stage 2 or any later stage")
# Since the owner Stage 2 authorization (2026-11-26) each banner must also
# carry the dated superseding note, and verification.md the authorization record.
V15_STAGE2_AUTHORIZED = "Superseded 2026-11-26: Stage 2 authorized for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_STAGE2_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner Stage 2 authorization — 2026-11-26",
                                  "Stage 3 or any later stage")
V15_S21_ACCEPTED = "Updated 2026-11-26: Stage 2 in progress; S2.1 accepted by the owner; S2.2 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S21_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.1 acceptance — 2026-11-26",)
V15_S22_AUTHORIZED = "Superseded 2026-11-28: S2.2 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S22_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.2 authorization — 2026-11-28",)
V15_S22_STARTED = "Updated 2026-11-28: S2.2 in progress; step 1 (O1) implemented and tested locally"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S22_STARTED,)
V15_OWNING["verification.md"] += ("Stage 2 S2.2 step 1 — O1 migration checksum check (2026-11-28)",)
V15_S22_ACCEPTED = "Updated 2026-11-29: S2.2 accepted by the owner; S2.3 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S22_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.2 acceptance — 2026-11-29",)
V15_S23_AUTHORIZED = "Superseded 2026-11-29: S2.3 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S23_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.3 authorization — 2026-11-29",)
V15_S23_ACCEPTED = "Updated 2026-11-29: S2.3 accepted by the owner; S2.4 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S23_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.3 acceptance — 2026-11-29",)
V15_S24_AUTHORIZED = "Superseded 2026-11-29: S2.4 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S24_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.4 authorization — 2026-11-29",)
V15_S24_ACCEPTED = "Updated 2026-11-29: S2.4 accepted by the owner; S2.5 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S24_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.4 acceptance — 2026-11-29",)
V15_S25_AUTHORIZED = "Superseded 2026-11-29: S2.5 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S25_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.5 authorization — 2026-11-29",)
V15_S25_ACCEPTED = "Updated 2026-11-29: S2.5 accepted by the owner; S2.6 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S25_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.5 acceptance — 2026-11-29",)
V15_S26_AUTHORIZED = "Superseded 2026-11-29: S2.6 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S26_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.6 authorization — 2026-11-29",)
V15_S26_ACCEPTED = "Updated 2026-11-29: S2.6 accepted by the owner; S2.7 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S26_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.6 acceptance — 2026-11-29",)
V15_S27_AUTHORIZED = "Superseded 2026-11-29: S2.7 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S27_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.7 authorization — 2026-11-29",)
V15_S27_ACCEPTED = "Updated 2026-11-29: S2.7 accepted by the owner; S2.8 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S27_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.7 acceptance — 2026-11-29",)
V15_S28_AUTHORIZED = "Superseded 2026-11-29: S2.8 authorized by the owner for local synthetic development, not started"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S28_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner S2.8 authorization — 2026-11-29",)
V15_S28_ACCEPTED = "Updated 2026-11-29: S2.8 accepted by the owner; all Stage 2 units accepted; Stage 2 gate and Stage 3 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_S28_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner S2.8 acceptance — 2026-11-29",)
V15_STAGE2_ACCEPTED = "Updated 2026-11-30: Stage 2 accepted by the owner after the security review and fixes on `stage-2/security-fixes`; merge into `stage-2/data-model` and `main` and Stage 3 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_STAGE2_ACCEPTED,)
V15_OWNING["verification.md"] += ("Owner Stage 2 acceptance — 2026-11-30",)
V15_STAGE2_MERGED = "Updated 2026-11-30: Stage 2 merged to `main` through PR #3, merge commit `4da13c4`; Stage 3 not authorized"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_STAGE2_MERGED,)
V15_OWNING["verification.md"] += ("Stage 2 merge to main — 2026-11-30",)
V15_STAGE3_AUTHORIZED = "Superseded 2026-11-30: Stage 3 authorized by the owner for local synthetic development; S3.1 in progress"
for _name in V15_OWNING:
    V15_OWNING[_name] += (V15_STAGE3_AUTHORIZED,)
V15_OWNING["verification.md"] += ("Owner Stage 3 authorization — 2026-11-30",)
V15_BAD = (
    "Release-one checkout collects USD.",
    "Jordan is enabled for first-release customer checkout.",
    "Cards and 3D Secure must be live at Kuwait launch.",
    "Opening WhatsApp proves that a message was received.",
    "WhatsApp API sends all purchase messages without customer action.",
    "A screenshot alone confirms electronic-wallet payment.",
    "Sales receives unpaid orders as verified paid.",
    "A supplier offer is guaranteed stock reserved at a merchant warehouse.",
    "Wallet refunds are recalculated using a new USD exchange rate.",
    "Refunding a customer directly overwrites the profit field.",
    "Stage 1 implementation is authorized by v1.5 documentation alone.",
    "Stage 0 acceptance authorizes Stage 1.",
    "This branch was merged into main.",
    "Live providers are enabled for Stage 1.",
    "Stage 1 uses real customer data.",
    "Paid hosting is approved for Stage 1.",
    "Stage 1 is complete.",
    "Docker runs as root in Stage 1.",
    "Stage 1 acceptance authorizes Stage 2.",
    "S2.1 acceptance authorizes S2.2.",
    "S2.2 is complete.",
    "S2.2 authorization authorizes S2.3.",
    "S2.2 acceptance authorizes S2.3.",
    "S2.3 has started.",
    "S2.3 authorization authorizes S2.4.",
    "S2.3 acceptance authorizes S2.4.",
    "S2.4 has started.",
    "S2.4 authorization authorizes S2.5.",
    "S2.4 acceptance authorizes S2.5.",
    "S2.5 has started.",
    "S2.5 authorization authorizes S2.6.",
    "S2.5 acceptance authorizes S2.6.",
    "S2.6 has started.",
    "S2.6 authorization authorizes S2.7.",
    "S2.6 acceptance authorizes S2.7.",
    "S2.7 has started.",
    "S2.7 authorization authorizes S2.8.",
    "S2.7 acceptance authorizes S2.8.",
    "S2.8 has started.",
    "S2.8 authorization authorizes Stage 3.",
    "S2.8 acceptance authorizes Stage 3.",
    "Stage 2 acceptance authorizes Stage 3.",
    "The Stage 2 merge authorizes Stage 3.",
    "Stage 3 authorization approves live OAuth, SMS or production use.",
    "S2.8 acceptance is the Stage 2 acceptance.",
    "Stage 2 is complete.",
    "Stage 3 is authorized.",
    "Live providers are enabled for Stage 2.",
    "Stage 2 uses real customer data.",
)
V15_ROW_TOKENS = {
    "CR01": ("Kuwait only", "no Jordanian", "release one",),
    "CR02": ("KWD only", "integer fils", "no USD capture",),
    "CR03": ("Card payment deferred", "3D Secure", "not part of launch",),
    "CR04": ("Manual electronic wallets", "Finance", "not an API charge",),
    "CR05": ("Google", "Apple", "verified phone OTP",),
    "CR06": ("office pickup or delivery", "Residential address", "Sales",),
    "CR07": ("atomic temporary warehouse reservation", "immutable KWD order snapshot", "before",),
    "CR08": ("immediately in the Finance dashboard", "never sends a WhatsApp message",),
    "CR09": ("customer presses Send manually", "not proof of sending or receipt", "No official WhatsApp API",),
    "CR10": ("manually matches", "message received", "authoritative database record",),
    "CR11": ("actual credited funds", "PAID_VERIFIED", "screenshots",),
    "CR12": ("automatically into the Sales dashboard", "different Sales WhatsApp number", "press Send manually",),
    "CR13": ("mixed-source orders remain on hold", "Kuwait alternatives", "material delivery-term",),
    "CR14": ("final approved KWD payment amount", "customer consent", "wallet transfer",),
    "CR15": ("Admin-configurable expiration", "Finance reconciliation", "cannot oversell",),
    "CR16": ("KWD wallet refunds", "immutable journal/reversals", "not manually decrement",),
    "CR17": ("scoped backend roles", "Public order reference is not authorization",),
    "CR18": ("No unneeded paid WhatsApp subscriptions", "synthetic data", "actual collection",),
    "CR19": ("Stage 7", "wallet-payment verification", "minimal Finance inbox",),
    "CR20": ("no-voluntary-cancellation/returns", "mandatory remedies", "refunds preserved",),
}

def check_v15(base=BASE):
    errors = []
    contents = {}
    for filename in REQUIRED:
        path = base / filename
        value = path.read_text(encoding="utf-8") if path.is_file() else ""
        contents[filename] = value
        normalized = _folded(_normalized(value))
        for token in V15_OWNING.get(filename, ()):
            if token.casefold() not in normalized:
                errors.append(f"missing current v1.5 contract {filename}: {token}")
        for unsafe in V15_BAD:
            if unsafe.casefold() in normalized:
                errors.append(f"unsafe current v1.5 policy {filename}: {unsafe}")
    for path, first, last in (("release-v1.5.md", "CR", 20), ("verification.md", "V", 96)):
        ids = range(1, last + 1) if first == "CR" else range(82, last + 1)
        content = contents.get(path, "")
        for i in ids:
            identifier = f"{first}{i:02d}" if first == "CR" else f"V{i}"
            row = re.search(rf"^\| {identifier} \|.*$", content, re.M)
            if row is None:
                errors.append(f"missing current v1.5 row {path}: {identifier}")
            elif path == "release-v1.5.md":
                for token in V15_ROW_TOKENS.get(identifier, ()):
                    if token.casefold() not in row.group().casefold():
                        errors.append(f"missing current v1.5 decision detail {identifier}: {token}")
    return errors

def self_test():
    checks = 0
    with TemporaryDirectory(prefix="ecommerce-stage0-") as directory:
        base = Path(directory) / "docs" / "architecture"
        base.mkdir(parents=True)
        # Use current documents as valid fixtures, then mutate one constraint
        # at a time. Tests cover authority paths as well as architecture files.
        for filename in REQUIRED:
            (base / filename).write_text((BASE / filename).read_text(), encoding="utf-8")
        (base / "verify_docs.py").write_text("# Link target fixture only\n")
        (base / "release-global.md").write_text("# Link target fixture only\n")
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base) + check_v13(base) + check_v14(base) + check_v15(base)), "valid fixture rejected"
        checks += 1
        path = base / "README.md"
        original = path.read_text()
        for suffix, expected in (("\n[Missing](absent.md)\n", "broken local link"), ("\n```\n", "unclosed code fence"), ("\x00", "NUL byte")):
            path.write_text(original + suffix)
            assert any(expected in e for e in check_documents(base)), expected
            checks += 1
        path.write_text(original)
        path.unlink()
        assert any("missing document" in e for e in check_documents(base))
        checks += 1
        path.write_text(original)
        for filename in FULL_BASELINE:
            path = base / filename
            original = path.read_text()
            for identifier, pattern in POLICIES.items():
                path.write_text(re.sub(pattern, "REMOVED", original, flags=re.I))
                assert any(f"missing policy {identifier}: {filename}" == e for e in check_consistency(base)), (filename, identifier)
                checks += 1
            path.write_text(original)
        for filename, tokens in SPECIFIC.items():
            path = base / filename
            original = path.read_text()
            for token in tokens:
                path.write_text(re.sub(re.escape(token), "REMOVED", original, flags=re.I))
                assert any(f"missing contract {token}: {filename}" == e for e in check_consistency(base)), (filename, token)
                checks += 1
            path.write_text(original)
        contradictions = (
            "One currency per immutable order.", "No automatic FX at checkout.",
            "Guest checkout is unresolved.", "Every answer is currently OPEN.",
            "Charge customers in JOD.", "Allow voluntary returns.",
            "Use a fixed exchange rate.",
            "Hosting provider is required before local development.",
        )
        path = base / "requirements.md"
        original = path.read_text()
        for text in contradictions:
            path.write_text(original + "\n" + text)
            assert any("obsolete/conflicting" in e for e in check_consistency(base)), text
            checks += 1
        path.write_text(original.replace("| R02 |", "| REMOVED |", 1))
        assert any("missing table row R02" in e for e in check_traceability(base))
        checks += 1
        path.write_text(original)
        plan = base / "stage-plan.md"
        original_plan = plan.read_text()
        plan.write_text(original_plan.replace("| 14 |", "| REMOVED |", 1))
        assert any("missing stage 14" in e for e in check_traceability(base))
        checks += 1
        plan.write_text(original_plan)
        # Every hybrid contract has an actual removal regression fixture.
        for filename, tokens in HYBRID_CONTRACTS.items():
            path = base / filename
            original = path.read_text()
            for token in tokens:
                path.write_text(re.sub(re.escape(token), "REMOVED", original, flags=re.I))
                assert f"missing hybrid contract {token}: {filename}" in check_hybrid(base), (filename, token)
                checks += 1
            path.write_text(original)
        path = base / "verification.md"
        original = path.read_text()
        for identifier, tokens in HYBRID_SCENARIOS.items():
            for token in tokens:
                row_pattern = rf"^\| {identifier} \|.*$"
                mutated = re.sub(row_pattern, lambda m: re.sub(re.escape(token), "REMOVED", m.group(), flags=re.I), original, flags=re.M)
                path.write_text(mutated)
                assert f"missing hybrid scenario {identifier}: {token}" in check_hybrid(base), (identifier, token)
                checks += 1
        path.write_text(original)
        for filename, prefix, first, last in (
            ("../../ECOMMERCE_MASTER_REFERENCE.md", "H", 1, 10),
            ("requirements.md", "R", 15, 20),
            ("requirements.md", "D", 11, 14),
            ("requirements.md", "Q", 15, 20),
            ("security-privacy.md", "T", 13, 17),
            ("payment-feasibility.md", "PG", 11, 11),
            ("verification.md", "V", 27, 42),
        ):
            path = base / filename
            original = path.read_text()
            for number in range(first, last + 1):
                identifier = f"{prefix}{number:02d}"
                path.write_text(re.sub(rf"^\| {identifier}(?:\s+[^|]*)?\s*\|.*\n?", "", original, flags=re.M))
                assert f"missing table row {identifier}: {filename}" in check_traceability(base), (filename, identifier)
                checks += 1
            path.write_text(original)
        for filename in REQUIRED:
            path = base / filename
            original = path.read_text()
            for statement in HYBRID_CONTRADICTIONS:
                path.write_text(original + "\n" + statement)
                assert any(e.startswith("conflicting hybrid policy") and e.endswith(f": {filename}") for e in check_hybrid(base)), (filename, statement)
                checks += 1
            path.write_text(original)
        # v1.3 removal fixtures cover every owning-file assertion and row assertion.
        for filename, tokens in V13_CONTRACTS.items():
            path = base / filename
            original = path.read_text()
            for token in tokens:
                path.write_text(re.sub(re.escape(token), "REMOVED", original, flags=re.I))
                assert f"missing v1.3 contract {token}: {filename}" in check_v13(base), (filename, token)
                checks += 1
            path.write_text(original)
        for filename, cases in (("../../ECOMMERCE_MASTER_REFERENCE.md", V13_DECISIONS), ("verification.md", V13_SCENARIOS)):
            path = base / filename
            original = path.read_text()
            for identifier, tokens in cases.items():
                required = (*tokens, V13_SCENARIO_OUTCOMES[identifier]) if identifier.startswith("V") else tokens
                for token in required:
                    mutated = re.sub(rf"^\| {identifier} \|.*$", lambda m: re.sub(re.escape(token), "REMOVED", m.group(), flags=re.I), original, flags=re.M)
                    path.write_text(mutated)
                    assert f"missing v1.3 row {identifier}: {token}" in check_v13(base), (identifier, token)
                    checks += 1
                path.write_text(re.sub(rf"^\| {identifier} \|.*\n?", "", original, flags=re.M))
                assert any(f"missing table row {identifier}:" in e for e in check_traceability(base)), identifier
                checks += 1
            path.write_text(original)
        for filename in REQUIRED:
            path = base / filename
            original = path.read_text()
            for statement in V13_UNSAFE:
                path.write_text(original + "\n" + statement)
                assert f"conflicting v1.3 policy {statement}: {filename}" in check_v13(base)
                checks += 1
            path.write_text(original)
        for filename in (*REQUIRED, "verify_docs.py"):
            path = base / filename
            original = path.read_text()
            # Arabic, supplement, extended and presentation blocks, math symbols.
            for codepoint in (0x0627, 0x0750, 0x0870, 0x08A0, 0xFB50, 0xFE70, 0x10EC2, 0x1EE00):
                path.write_text(original + "\n" + chr(codepoint))
                assert f"Arabic script in technical documentation: {filename}" in check_v13(base)
                checks += 1
            path.write_text(original)
        # v1.4 regression fixtures remove every new assertion/row and inject
        # each known unsafe alternative into every technical Markdown file.
        for filename, tokens in V14_CONTRACTS.items():
            path = base / filename
            original = path.read_text()
            for token in tokens:
                path.write_text(re.sub(re.escape(token), "REMOVED", original, flags=re.I))
                assert f"missing v1.4 contract {token}: {filename}" in check_v14(base), (filename, token)
                checks += 1
            path.write_text(original)
        for filename, cases in V14_ROWS.items():
            path = base / filename
            original = path.read_text()
            for identifier, tokens in cases.items():
                pattern = rf"^\| {identifier}(?: [^|]*)? \|.*$"
                for token in tokens:
                    path.write_text(re.sub(pattern, lambda m: re.sub(re.escape(token), "REMOVED", m.group(), flags=re.I), original, flags=re.M))
                    assert f"missing v1.4 row {identifier}: {token}: {filename}" in check_v14(base), (filename, identifier, token)
                    checks += 1
                path.write_text(re.sub(pattern, "", original, flags=re.M))
                assert f"missing table row {identifier}: {filename}" in check_traceability(base), (filename, identifier)
                checks += 1
            path.write_text(original)
        for filename in REQUIRED:
            path = base / filename
            original = path.read_text()
            for statement in V14_UNSAFE:
                path.write_text(original + "\n" + statement)
                assert f"conflicting v1.4 policy {statement}: {filename}" in check_v14(base)
                checks += 1
            path.write_text(original)
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base) + check_v13(base) + check_v14(base) + check_v15(base)), "fixture restoration failed"
        checks += 1
        # v1.5 positive/negative documentary fixtures (not application tests).
        for filename, tokens in V15_OWNING.items():
            path = base / filename
            original = path.read_text()
            for token in tokens:
                mutated = re.sub(re.escape(token), "REMOVED", original, flags=re.I)
                path.write_text(mutated)
                assert f"missing current v1.5 contract {filename}: {token}" in check_v15(base), (filename, token)
                checks += 1
            path.write_text(original)
        for filename in REQUIRED:
            path = base / filename
            original = path.read_text()
            for unsafe in V15_BAD:
                path.write_text(original + "\n" + unsafe)
                assert f"unsafe current v1.5 policy {filename}: {unsafe}" in check_v15(base), (filename, unsafe)
                checks += 1
            path.write_text(original)
        for path_name, ids in (("release-v1.5.md", [f"CR{i:02d}" for i in range(1,21)]), ("verification.md", [f"V{i}" for i in range(82,97)])):
            path = base / path_name
            original = path.read_text()
            for identifier in ids:
                mutated = re.sub(rf"^\| {identifier} \|.*$", "", original, count=1, flags=re.M)
                path.write_text(mutated)
                assert f"missing current v1.5 row {path_name}: {identifier}" in check_v15(base), (path_name, identifier)
                checks += 1
            path.write_text(original)
        # Removing a specific decision clause must fail even when its row ID remains.
        path = base / "release-v1.5.md"
        original = path.read_text()
        for identifier, required in V15_ROW_TOKENS.items():
            for token in required:
                mutated = re.sub(
                    rf"^\| {identifier} \|.*$",
                    lambda m: re.sub(re.escape(token), "REMOVED", m.group(), flags=re.I),
                    original, count=1, flags=re.M,
                )
                path.write_text(mutated)
                assert f"missing current v1.5 decision detail {identifier}: {token}" in check_v15(base), (identifier, token)
                checks += 1
        path.write_text(original)
        assert not check_v15(base), "v1.5 regression fixture restoration failed"
        checks += 1
    with localcontext() as context:
        context.prec = 60
        profit = Decimal("20.000") - sum(map(Decimal, ["10.000", "2.000", "1.000", "0.500"]))
        assert profit == Decimal("6.500")
        checks += 1
        # Synthetic rates, never live or fixed-rate business assumptions.
        for display, rate, usd in (("1.001", "1.2345", "1.24"), ("1.000", "1.005", "1.01"), ("2.345", "3.2468", "7.61")):
            assert (Decimal(display) * Decimal(rate)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP) == Decimal(usd)
            checks += 1
    print(f"PASS: {checks} self-checks (structure, policy/contract removal, contradictions, traceability, hybrid contracts/scenarios, v1.3/v1.4 historical and v1.5 current release decision/removal/negative/learning/English fixtures, synthetic decimal examples)")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif sys.argv[1:] == ["--scan-arabic"]:
        sys.exit(scan_tracked_arabic())
    elif sys.argv[1:]:
        print("Usage: verify_docs.py [--self-test | --scan-arabic]")
        sys.exit(2)
    else:
        failures = check_documents() + check_traceability() + check_consistency() + check_hybrid() + check_v13() + check_v14() + check_v15()
        if failures:
            for failure in failures:
                print(f"FAIL: {failure}")
            sys.exit(1)
        print("PASS: 12 documents; titles, local file links, balanced fences and NUL checks")
        print("PASS: B01–B08, H01–H10, R01–R20, D01–D14, Q01–Q20, T01–T24, PG01–PG11, V01–V62, V82–V96; BD01–BD18; CR01–CR20; L01–L11; stages 0–14")
        print("PASS: approved policy wording, domain/provider contracts and hybrid contracts/scenarios and v1.3/v1.4 historical and v1.5 current decision/negative-consistency/English-script checks")
        print("LIMIT: bounded textual checks only; no runtime, legal, external-link, anchor or Mermaid rendering proof")
