"""Stage 0 documentary checks, standard library only; never runtime proof.

Run: python3 docs/architecture/verify_docs.py [--self-test]
Checks explicit wording/known contradictions, not arbitrary semantic equivalence.
"""
from pathlib import Path
import re
import sys
import subprocess
from decimal import Decimal, ROUND_HALF_UP, localcontext
from tempfile import TemporaryDirectory

BASE = Path(__file__).resolve().parent
ROOT = BASE.parent.parent
REQUIRED = (
    "README.md", "requirements.md", "system-design.md", "domain-model.md",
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
    "../../ECOMMERCE_MASTER_REFERENCE.md": ("**Version:** 1.3", "multiple warehouses", "supplier-reported availability is not guaranteed reserved stock", "authorization/capture versus immediate capture", "supplier_purchase_orders", "fulfillment_allocations", "Stage 0 remains FAIL", "Production merchant registration/account approval is not a local-development gate"),
    "requirements.md": ("one product/variant record", "Manual supplier operations are mandatory", "supplier API integrations are optional", "No owned physical warehouse, commercial registration or configured merchant account", "Supplier-reported availability is not guaranteed reserved stock", "Q17", "Supplier Operations staff"),
    "domain-model.md": ("unique (variant_id, inventory_location_id)", "supplier_product_offers", "supplier_availability", "supplier_purchase_orders", "supplier_confirmations", "supplier_costs", "supplier_failures", "supplier_cancellations", "fulfillment_allocations", "order_fulfillment_groups", "shipment_items", "tracking_events", "inventory_id XOR offer_id", "same order", "operation_key UNIQUE", "payment_operations", "warehouse_id XOR supplier_id", "Authorization alone leaves reservations ACTIVE", "PARTIALLY_FULFILLED_CLOSED", "Supplier-reported availability is not guaranteed reserved stock"),
    "system-design.md": ("Procurement owns", "Supplier-reported availability is not guaranteed reserved stock", "POST /admin/supplier-orders/:id/confirmations", "POST /supplier-webhooks/:adapter", "outside locks", "Secrets Manager", "no owned warehouse, commercial registration or production merchant account needed"),
    "workflows.md": ("supplier stock rejection", "supplier timeout", "supplier price changes", "Supplier-reported availability is not guaranteed reserved stock", "unique (supplier, merchant_reference)", "all required supplier allocations confirmed", "Supplier failure after payment", "Supplier allocations never decrement warehouse inventory", "authorization alone", "PARTIALLY_FULFILLED_CLOSED", "customer refund must not wait for supplier reimbursement", "A cancellation request is not acknowledgment"),
    "payment-feasibility.md": ("PG11", "Authorization/capture", "Confirm-first immediate capture", "Immediate capture before confirmation", "Actual collection disabled", "No option is assumed supported", "authorization is not PAID", "No second customer charge", "Supplier reimbursements cannot delay owed customer refunds", "Stage 0 approves selection criteria, conditional flows and the evidence plan"),
    "security-privacy.md": ("Cross-supplier or cross-warehouse IDOR", "SSRF", "Supplier-reported availability is not guaranteed reserved stock", "Stable business idempotency", "Sensitive delivery information", "actor/time/source/business reference"),
    "stage-plan.md": ("manual supplier PO/confirmation/cancellation backend", "PG11", "supplier API integrations are optional", "Stages 0–14 are retained", "Supplier-reported availability is not guaranteed reserved stock", "No physical warehouse ownership, commercial registration or production merchant configuration"),
    "README.md": ("master version 1.3", "Supplier-reported availability is not guaranteed reserved stock", "multiple shipments", "PG11", "V27–V42", "commercial registration/account approval is not a prerequisite for local development"),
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


def check_hybrid(base=BASE):
    errors = []
    for filename, tokens in HYBRID_CONTRACTS.items():
        path = base / filename
        if not path.is_file():
            continue
        content = re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))
        for token in tokens:
            if token.casefold() not in content.casefold():
                errors.append(f"missing hybrid contract {token}: {filename}")
    for filename in REQUIRED:
        path = base / filename
        if not path.is_file():
            continue
        content = re.sub(r"\s+", " ", path.read_text(encoding="utf-8")).casefold()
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
        ("../../ECOMMERCE_MASTER_REFERENCE.md", "BD", 13),
        ("requirements.md", "R", 20), ("requirements.md", "D", 14),
        ("requirements.md", "Q", 20), ("security-privacy.md", "T", 21),
        ("payment-feasibility.md", "PG", 11), ("verification.md", "V", 55),
        ("../../ECOMMERCE_MASTER_REFERENCE.md", "H", 10),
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
        content = re.sub(r"\s+", " ", path.read_text(encoding="utf-8"))
        if filename in FULL_BASELINE:
            for identifier, pattern in POLICIES.items():
                if not re.search(pattern, content, re.IGNORECASE):
                    errors.append(f"missing policy {identifier}: {filename}")
        for token in SPECIFIC.get(filename, ()):
            if token.casefold() not in content.casefold():
                errors.append(f"missing contract {token}: {filename}")
        for pattern in CONTRADICTIONS:
            # Do not flag the explicit prohibition 'Do not assume ...'.
            cleaned = re.sub(r"(?:do not|never) (?:assume|use) a fixed exchange rate", "", content, flags=re.I)
            if re.search(pattern, cleaned, re.I):
                errors.append(f"obsolete/conflicting policy {pattern}: {filename}")
    return errors


# v1.3 bounded business contracts; no runtime or general semantic proof.
V13_CONTRACTS = {'../../AGENTS.md': ('BD01–BD13',
                     'BD08 supersedes',
                     'explicit activation authorization',
                     'Technical repository documentation must be English'),
 '../../ECOMMERCE_MASTER_REFERENCE.md': ('**Version:** 1.3',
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
 'README.md': ('master version 1.3', 'BD01–BD13', 'customer Arabic/English RTL/LTR is preserved'),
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
        content = re.sub(r"\s+", " ", path.read_text(encoding="utf-8")) if path.is_file() else ""
        for token in tokens:
            if token.casefold() not in content.casefold():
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
        normalized = re.sub(r"\s+", " ", content).casefold()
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
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base) + check_v13(base)), "valid fixture rejected"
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
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base) + check_v13(base)), "fixture restoration failed"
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
    print(f"PASS: {checks} self-checks (structure, policy/contract removal, contradictions, traceability, hybrid contracts/scenarios, v1.3 decision/removal/negative/English fixtures, synthetic decimal examples)")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif sys.argv[1:] == ["--scan-arabic"]:
        sys.exit(scan_tracked_arabic())
    elif sys.argv[1:]:
        print("Usage: verify_docs.py [--self-test | --scan-arabic]")
        sys.exit(2)
    else:
        failures = check_documents() + check_traceability() + check_consistency() + check_hybrid() + check_v13()
        if failures:
            for failure in failures:
                print(f"FAIL: {failure}")
            sys.exit(1)
        print("PASS: 11 documents; titles, local file links, balanced fences and NUL checks")
        print("PASS: B01–B08, H01–H10, R01–R20, D01–D14, Q01–Q20, T01–T21, PG01–PG11, V01–V55; BD01–BD13; stages 0–14")
        print("PASS: approved policy wording, domain/provider contracts and hybrid contracts/scenarios and v1.3 decision/negative-consistency/English-script checks")
        print("LIMIT: bounded textual checks only; no runtime, legal, external-link, anchor or Mermaid rendering proof")
