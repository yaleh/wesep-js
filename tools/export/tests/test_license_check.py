"""Tests for tools/export/license_check.py.

Run with: python3 -m pytest tools/export/tests/test_license_check.py -q
"""

from __future__ import annotations

import copy
import importlib.util
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

TESTS_DIR = Path(__file__).resolve().parent
EXPORT_DIR = TESTS_DIR.parent
REPO_ROOT = EXPORT_DIR.parents[1]
SCRIPT = EXPORT_DIR / "license_check.py"
LICENSE_DIR = REPO_ROOT / "third_party" / "licenses"

ORIGINAL_TEXTS = (
    "wesep-LICENSE.txt",
    "wespeaker-LICENSE.txt",
    "voxceleb1-checkpoint-modelscope-README.md",
    "voxceleb1-dataset-terms.txt",
)


def load_module():
    spec = importlib.util.spec_from_file_location("license_check_under_test", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def make_fake_root(tmp_path: Path) -> Path:
    """Create an isolated root with the real original texts and an empty docs/."""
    license_dir = tmp_path / "third_party" / "licenses"
    license_dir.mkdir(parents=True)
    for name in ORIGINAL_TEXTS:
        shutil.copyfile(LICENSE_DIR / name, license_dir / name)
    (tmp_path / "docs").mkdir()
    return tmp_path


def run_cli(*args, cwd=None) -> subprocess.CompletedProcess:
    return subprocess.run(
        [sys.executable, str(SCRIPT)] + [str(arg) for arg in args],
        capture_output=True,
        text=True,
        cwd=str(cwd) if cwd is not None else None,
    )


def generate_report(root: Path, report: Path) -> None:
    result = run_cli("--root", root, "--report", report)
    assert result.returncode == 0, result.stderr
    assert report.is_file()


def test_report_prints_components_and_text_paths(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"

    result = run_cli("--root", root, "--report", report)

    assert result.returncode == 0, result.stderr
    for token in ("WeSep", "ECAPA-TDNN", "VoxCeleb1 checkpoint"):
        assert token in result.stdout
    for name in ORIGINAL_TEXTS:
        assert "third_party/licenses/{}".format(name) in result.stdout
    document = report.read_text(encoding="utf-8")
    assert "复核日期: 2026-12-22" in document
    assert "Apache-2.0" in document
    assert "release_blocked: true" in document


def test_verify_passes_on_generated_report(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)

    result = run_cli("--root", root, "--verify", "--report-path", report)

    assert result.returncode == 0, result.stderr
    assert "OK (3 components)" in result.stdout


def test_verify_rejects_tampered_original_text(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    target = root / "third_party" / "licenses" / "wesep-LICENSE.txt"
    target.write_text(target.read_text(encoding="utf-8") + "\nTAMPERED\n", encoding="utf-8")

    result = run_cli("--root", root, "--verify", "--report-path", report)

    assert result.returncode == 1
    assert "SHA-256 mismatch" in result.stderr
    assert "wesep" in result.stderr


def test_verify_rejects_tampered_recorded_hash(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    document = report.read_text(encoding="utf-8")
    original_hash = "b43ecd386de1bca9ecc2c6a565ade5271d6fb4498669687875696bc37c119d05"
    assert original_hash in document
    report.write_text(document.replace(original_hash, "0" * 64), encoding="utf-8")

    result = run_cli("--root", root, "--verify", "--report-path", report)

    assert result.returncode == 1
    assert "SHA-256 mismatch" in result.stderr


def test_verify_rejects_missing_component(tmp_path):
    module = load_module()
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    payload = module.extract_payload(report.read_text(encoding="utf-8"))
    payload["components"] = [
        component for component in payload["components"] if component["key"] != "wesep"
    ]
    report.write_text(
        "# tampered\n\n{}\n```json\n{}\n```\n{}\n".format(
            module.JSON_BEGIN,
            json.dumps(payload, ensure_ascii=False, indent=2),
            module.JSON_END,
        ),
        encoding="utf-8",
    )

    result = run_cli("--root", root, "--verify", "--report-path", report)

    assert result.returncode == 1
    assert "missing from report" in result.stderr


def test_verify_rejects_missing_original_text_file(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    (root / "third_party" / "licenses" / "wespeaker-LICENSE.txt").unlink()

    result = run_cli("--root", root, "--verify", "--report-path", report)

    assert result.returncode == 1
    assert "missing file" in result.stderr


def test_release_gate_blocks_unconfirmed_component(tmp_path):
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)

    result = run_cli("--root", root, "--gate", "--report-path", report)

    assert result.returncode == 1
    assert "BLOCKED" in result.stdout
    assert "voxceleb1-checkpoint" in result.stdout


def test_release_gate_passes_when_all_components_confirmed(tmp_path):
    module = load_module()
    root = make_fake_root(tmp_path)
    components = copy.deepcopy(module.COMPONENTS)
    for component in components:
        component["status"] = "confirmed"
        component.pop("blocker", None)
    records, errors = module.component_records(root, components)
    assert not errors
    report = root / "docs" / "LICENSE-AUDIT.md"
    report.write_text(module.render_report(records), encoding="utf-8")

    assert module.verify(root, report, components) == 0
    assert module.release_gate(root, report, components) == 0


def test_release_gate_accepts_explicit_risk_acceptance_without_confirming_component(tmp_path):
    module = load_module()
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    audit_sha = module.sha256_file(report)
    signoff = root / "evidence" / "license-signoff.json"
    signoff.parent.mkdir(parents=True)
    signoff.write_text(
        json.dumps(
            {
                "schemaVersion": 1,
                "signer": "Yale Huang",
                "signedAt": "2026-12-22T12:00:00Z",
                "scope": "npm-package-code and public HF model package weights",
                "decision": "approved",
                "licenseText": "Weights: VoxCeleb1 CC BY 4.0 attribution; conversion code: Apache-2.0. The checkpoint redistribution license remains unconfirmed; residual risk accepted.",
                "auditCommit": "a" * 40,
                "auditSha256": audit_sha,
                "residualRisksAccepted": True,
                "residualRisks": ["VoxCeleb1 checkpoint redistribution permission remains unconfirmed."],
                "voxCelebStatus": "unconfirmed",
            },
            indent=2,
        )
        + "\n",
        encoding="utf-8",
    )

    assert module.release_gate(root, report) == 0
    payload = module.extract_payload(report.read_text(encoding="utf-8"))
    checkpoint = next(c for c in payload["components"] if c["key"] == "voxceleb1-checkpoint")
    assert checkpoint["status"] == "unconfirmed"


def test_release_gate_rejects_signoff_for_changed_audit(tmp_path):
    module = load_module()
    root = make_fake_root(tmp_path)
    report = root / "docs" / "LICENSE-AUDIT.md"
    generate_report(root, report)
    signoff = root / "evidence" / "license-signoff.json"
    signoff.parent.mkdir(parents=True)
    signoff.write_text(
        json.dumps(
            {
                "signer": "Yale Huang",
                "signedAt": "2026-12-22T12:00:00Z",
                "scope": "public HF model package weights",
                "decision": "approved",
                "licenseText": "CC BY 4.0 with residual-risk acceptance.",
                "auditCommit": "a" * 40,
                "auditSha256": "0" * 64,
                "residualRisksAccepted": True,
                "residualRisks": ["VoxCeleb1 remains unconfirmed."],
                "voxCelebStatus": "unconfirmed",
            }
        ),
        encoding="utf-8",
    )
    result = module.release_gate(root, report)
    assert result == 1


def test_third_party_notices_covers_all_components():
    notices = (REPO_ROOT / "THIRD_PARTY_NOTICES").read_text(encoding="utf-8")
    matching_lines = [
        line
        for line in notices.splitlines()
        if re.search(r"WeSep|ECAPA|VoxCeleb1", line)
    ]
    assert len(matching_lines) >= 3
    sections = re.split(r"^## ", notices, flags=re.MULTILINE)[1:]
    assert len(sections) >= 3
    for section in sections[:3]:
        assert re.search(r"许可证\s*[:：]", section), section.splitlines()[0]


def test_manifest_text_paths_are_repo_relative():
    module = load_module()
    assert module.COMPONENTS
    for component in module.COMPONENTS:
        assert component["texts"], component["key"]
        for text in component["texts"]:
            path = Path(text["path"])
            assert not path.is_absolute()
            assert ".." not in path.parts
            assert text["path"].startswith("third_party/licenses/")
            assert text["url"].startswith("https://")
            assert text["role"]


def test_manifest_pins_upstream_revisions():
    module = load_module()
    by_key = {component["key"]: component for component in module.COMPONENTS}
    assert set(by_key) == {"wesep", "ecapa-tdnn", "voxceleb1-checkpoint"}

    wesep = by_key["wesep"]
    assert "4c899c49c300a83f9cfd0d06a4acde7894abae0c" in wesep["version"]
    assert "f628dfb5cc7b3839bb0e7502fde51d23d9d2dd25" in wesep["texts"][0]["url"]

    ecapa = by_key["ecapa-tdnn"]
    assert "58071902625ae6b072befda2932a38e9b38d5f26" in ecapa["version"]
    assert "58071902625ae6b072befda2932a38e9b38d5f26" in ecapa["texts"][0]["url"]

    checkpoint = by_key["voxceleb1-checkpoint"]
    assert (
        "3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5"
        in checkpoint["version"]
    )
    assert checkpoint["status"] == "unconfirmed"
    assert checkpoint.get("blocker")


def test_report_is_deterministic(tmp_path):
    root = make_fake_root(tmp_path)
    first = tmp_path / "first.md"
    second = tmp_path / "second.md"

    assert run_cli("--root", root, "--report", first).returncode == 0
    assert run_cli("--root", root, "--report", second).returncode == 0

    assert first.read_bytes() == second.read_bytes()


def test_verify_from_unrelated_cwd_uses_script_root():
    result = subprocess.run(
        [sys.executable, str(SCRIPT), "--verify"],
        capture_output=True,
        text=True,
        cwd="/tmp",
    )
    assert result.returncode == 0, result.stderr
    assert "OK (3 components)" in result.stdout
