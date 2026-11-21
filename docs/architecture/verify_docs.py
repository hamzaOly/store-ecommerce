"""Stage 0 documentary checks, standard library only; never runtime proof.

Run: python3 docs/architecture/verify_docs.py [--self-test]
Checks explicit wording/known contradictions, not arbitrary semantic equivalence.
"""
from pathlib import Path
import re
import sys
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
    "../../ECOMMERCE_MASTER_REFERENCE.md": ("**الإصدار:** 1.2", "multiple warehouses", "supplier-reported availability is not guaranteed reserved stock", "authorization/capture versus immediate capture", "supplier_purchase_orders", "fulfillment_allocations", "Stage 0 remains FAIL", "Production merchant registration/account approval is not a local-development gate"),
    "requirements.md": ("one product/variant record", "Manual supplier operations are mandatory", "supplier API integrations are optional", "No owned physical warehouse, commercial registration or configured merchant account", "Supplier-reported availability is not guaranteed reserved stock", "Q17", "Supplier Operations staff"),
    "domain-model.md": ("unique (variant_id, inventory_location_id)", "supplier_product_offers", "supplier_availability", "supplier_purchase_orders", "supplier_confirmations", "supplier_costs", "supplier_failures", "supplier_cancellations", "fulfillment_allocations", "order_fulfillment_groups", "shipment_items", "tracking_events", "inventory_id XOR offer_id", "same order", "operation_key UNIQUE", "payment_operations", "warehouse_id XOR supplier_id", "Authorization alone leaves reservations ACTIVE", "PARTIALLY_FULFILLED_CLOSED", "Supplier-reported availability is not guaranteed reserved stock"),
    "system-design.md": ("Procurement owns", "Supplier-reported availability is not guaranteed reserved stock", "POST /admin/supplier-orders/:id/confirmations", "POST /supplier-webhooks/:adapter", "outside locks", "Secrets Manager", "no owned warehouse, commercial registration or production merchant account needed"),
    "workflows.md": ("supplier stock rejection", "supplier timeout", "supplier price changes", "Supplier-reported availability is not guaranteed reserved stock", "unique (supplier, merchant_reference)", "all required supplier allocations confirmed", "Supplier failure after payment", "Supplier allocations never decrement warehouse inventory", "authorization alone", "PARTIALLY_FULFILLED_CLOSED", "customer refund must not wait for supplier reimbursement", "A cancellation request is not acknowledgment"),
    "payment-feasibility.md": ("PG11", "Authorization/capture", "Confirm-first immediate capture", "Immediate capture before confirmation", "Disabled by default", "No option is assumed supported", "authorization is not PAID", "No second customer charge", "Supplier reimbursements cannot delay owed customer refunds", "Stage 0 approves selection criteria, conditional flows and the evidence plan"),
    "security-privacy.md": ("Cross-supplier or cross-warehouse IDOR", "SSRF", "Supplier-reported availability is not guaranteed reserved stock", "Stable business idempotency", "Sensitive delivery information", "actor/time/source/business reference"),
    "stage-plan.md": ("manual supplier PO/confirmation/cancellation backend", "PG11", "supplier API integrations are optional", "Stages 0–14 are retained", "Supplier-reported availability is not guaranteed reserved stock", "No physical warehouse ownership, commercial registration or production merchant configuration"),
    "README.md": ("master version 1.2", "Supplier-reported availability is not guaranteed reserved stock", "multiple shipments", "PG11", "V27–V42", "commercial registration/account approval is not a prerequisite for local development"),
    "verification.md": ("V27–V42", "H01–H10", "Acceptance gate: FAIL", "runtime Not run"),
}
# Topic and outcome belong in the same traceable scenario row.
HYBRID_SCENARIOS = {
    "V27": ("Warehouse fulfillment", "atomic reservation"),
    "V28": ("Dropshipping fulfillment", "supplier confirmation/PO"),
    "V29": ("Multi-supplier orders", "each PO/group scoped"),
    "V30": ("Multi-warehouse inventory", "independent location balances"),
    "V31": ("Mixed-source orders", "all required sources gate"),
    "V32": ("Supplier stock rejection", "block collection/capture"),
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
        ("requirements.md", "R", 20), ("requirements.md", "D", 14),
        ("requirements.md", "Q", 20), ("security-privacy.md", "T", 17),
        ("payment-feasibility.md", "PG", 11), ("verification.md", "V", 42),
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
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base)), "valid fixture rejected"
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
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base) + check_hybrid(base)), "fixture restoration failed"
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
    print(f"PASS: {checks} self-checks (structure, policy/contract removal, contradictions, traceability, hybrid contracts/scenarios, synthetic decimal examples)")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif sys.argv[1:]:
        print("Usage: verify_docs.py [--self-test]")
        sys.exit(2)
    else:
        failures = check_documents() + check_traceability() + check_consistency() + check_hybrid()
        if failures:
            for failure in failures:
                print(f"FAIL: {failure}")
            sys.exit(1)
        print("PASS: 11 documents; titles, local file links, balanced fences and NUL checks")
        print("PASS: B01–B08, H01–H10, R01–R20, D01–D14, Q01–Q20, T01–T17, PG01–PG11, V01–V42; stages 0–14")
        print("PASS: approved policy wording, domain/provider contracts and hybrid contracts/scenarios and known contradiction checks")
        print("LIMIT: bounded textual checks only; no runtime, legal, external-link, anchor or Mermaid rendering proof")
