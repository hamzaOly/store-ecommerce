"""Stage 0 documentation checks only; no claim about runtime correctness.

Run from repository root: python3 docs/architecture/verify_docs.py
Uses only the Python standard library and performs no network requests.
Default mode reads files; --self-test creates and cleans temporary fixtures.
"""

from pathlib import Path
import re
import sys
from decimal import Decimal
from tempfile import TemporaryDirectory


BASE = Path(__file__).resolve().parent
ROOT = BASE.parent.parent
REQUIRED = (
    "README.md", "requirements.md", "system-design.md", "domain-model.md",
    "workflows.md", "security-privacy.md", "payment-feasibility.md",
    "stage-plan.md", "verification.md",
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
        fences = re.findall(r"^```.*$", content, re.MULTILINE)
        if len(fences) % 2:
            errors.append(f"unclosed code fence: {filename}")
        for target in re.findall(r"\[[^\]]+\]\(([^)]+)\)", content):
            if target.startswith(("https://", "http://", "#")):
                continue
            relative = target.split("#", 1)[0]
            if not (base / relative).is_file():
                errors.append(f"broken local link: {filename} -> {target}")
        if "\x00" in content:
            errors.append(f"NUL byte: {filename}")
    return errors


def check_traceability():
    errors = []
    for filename, prefix, count in (
        ("requirements.md", "R", 14),
        ("requirements.md", "D", 10),
        ("requirements.md", "Q", 14),
        ("security-privacy.md", "T", 12),
        ("payment-feasibility.md", "PG", 10),
        ("verification.md", "V", 18),
    ):
        path = BASE / filename
        content = path.read_text(encoding="utf-8") if path.is_file() else ""
        for number in range(1, count + 1):
            identifier = f"{prefix}{number:02d}"
            if not re.search(rf"^\| {identifier}(?:\s|\s*\|)", content, re.MULTILINE):
                errors.append(f"missing table row {identifier}: {filename}")
    plan = BASE / "stage-plan.md"
    content = plan.read_text(encoding="utf-8") if plan.is_file() else ""
    for stage in range(15):
        if not re.search(rf"^\| {stage} \|", content, re.MULTILINE):
            errors.append(f"missing stage {stage}")
    return errors


def self_test():
    with TemporaryDirectory(prefix="ecommerce-stage0-") as directory:
        base = Path(directory)
        for filename in REQUIRED:
            (base / filename).write_text("# Fixture\n", encoding="utf-8")
        assert not check_documents(base), "valid fixture rejected"
        target = base / REQUIRED[0]
        target.unlink()
        assert any("missing document" in e for e in check_documents(base))
        target.write_text("# Fixture\n[Missing](absent.md)\n", encoding="utf-8")
        assert any("broken local link" in e for e in check_documents(base))
        target.write_text("# Fixture\n```mermaid\ngraph TD\n", encoding="utf-8")
        assert any("unclosed code fence" in e for e in check_documents(base))
    profit = Decimal("20.000") - sum(map(Decimal, ["10.000", "2.000", "1.000", "0.500"]))
    assert profit == Decimal("6.500")
    print("PASS: 5 checks (valid fixture, missing file, broken link, unclosed fence, reference decimal profit)")


if __name__ == "__main__" and sys.argv[1:] == ["--self-test"]:
    self_test()
elif __name__ == "__main__":
    failures = check_documents() + check_traceability()
    if failures:
        for failure in failures:
            print(f"FAIL: {failure}")
        sys.exit(1)
    print("PASS: 9 documents; titles, local file links, balanced fences and NUL checks")
    print("PASS: R01–R14, D01–D10, Q01–Q14, T01–T12, PG01–PG10, V01–V18")
    print("PASS: all 15 stage rows (0–14) present")
    print("LIMIT: no runtime, semantic, external-link or Mermaid rendering verification")
