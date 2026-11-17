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
        ("requirements.md", "R", 14), ("requirements.md", "D", 10),
        ("requirements.md", "Q", 14), ("security-privacy.md", "T", 12),
        ("payment-feasibility.md", "PG", 10), ("verification.md", "V", 26),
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
        assert not (check_documents(base) + check_traceability(base) + check_consistency(base)), "valid fixture rejected"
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
        plan.write_text(plan.read_text().replace("| 14 |", "| REMOVED |", 1))
        assert any("missing stage 14" in e for e in check_traceability(base))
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
    print(f"PASS: {checks} self-checks (structure, policy/contract removal, contradictions, traceability, synthetic decimal examples)")


if __name__ == "__main__":
    if sys.argv[1:] == ["--self-test"]:
        self_test()
    elif sys.argv[1:]:
        print("Usage: verify_docs.py [--self-test]")
        sys.exit(2)
    else:
        failures = check_documents() + check_traceability() + check_consistency()
        if failures:
            for failure in failures:
                print(f"FAIL: {failure}")
            sys.exit(1)
        print("PASS: 11 documents; titles, local file links, balanced fences and NUL checks")
        print("PASS: B01–B08, R01–R14, D01–D10, Q01–Q14, T01–T12, PG01–PG10, V01–V26; stages 0–14")
        print("PASS: approved policy wording, domain/provider contracts and known contradiction checks")
        print("LIMIT: bounded textual checks only; no runtime, legal, external-link, anchor or Mermaid rendering proof")
