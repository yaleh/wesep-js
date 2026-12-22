#!/usr/bin/env python3
"""Unit tests for the export fallback ladder and its checker.

These tests deliberately import no torch/onnx: the decision logic, the report
schema and the boundary-parity bookkeeping must be testable from a plain
checkout.  A separate real-export run produces

    evidence/parity/export-fallback.json

and ``evidence/parity/graph-parity-criteria.json`` pre-registers the per-stage
thresholds; these tests assert the report those runs must satisfy.
"""

import copy
import json
import sys
from pathlib import Path

import pytest

EXPORT_DIR = Path(__file__).resolve().parents[1]
if str(EXPORT_DIR) not in sys.path:
    sys.path.insert(0, str(EXPORT_DIR))

import export_backbone_check as backbone  # noqa: E402
import fallback  # noqa: E402


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def split_boundary(stage, max_abs=1e-6, mean_abs=1e-9):
    return {
        "stage": stage,
        "status": "ok",
        "maxAbsDiff": max_abs,
        "meanAbsDiff": mean_abs,
        "thresholds": {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-6},
    }


def ok_split_attempt():
    return fallback.make_attempt(
        "split", "ok",
        artifacts={
            "graphs": [
                {"stage": "frontend", "file": "frontend.onnx", "sha256": "0" * 64},
                {"stage": "separator", "file": "separator.onnx", "sha256": "1" * 64},
            ],
            "boundaries": [split_boundary(s) for s in backbone.STAGES],
        },
    )


def valid_split_report():
    attempts = [
        fallback.make_attempt("full", "failed",
                              unsupported_ops=["aten::fft_rfft", "aten::stft"],
                              detail="UnsupportedOperatorError: nope"),
        ok_split_attempt(),
        fallback.make_attempt("explicit-prepost", "skipped",
                              detail="split passed parity"),
    ]
    return fallback.build_report(attempts, checkpoint_sha256="a" * 64,
                                 source_revision="b" * 40, opset=17)


# ---------------------------------------------------------------------------
# op classification
# ---------------------------------------------------------------------------
def test_classify_fft_rfft():
    assert fallback.classify_unsupported_ops(
        "UnsupportedOperatorError: Exporting the operator 'aten::fft_rfft' "
        "to ONNX opset version 17 is not supported.") == ["aten::fft_rfft"]


def test_classify_stft_complex_message():
    msg = ("SymbolicValueError: STFT does not currently support complex types "
           "[Caused by the value ...]")
    assert fallback.classify_unsupported_ops(msg) == ["aten::stft"]


def test_classify_istft():
    assert fallback.classify_unsupported_ops(
        "torch.istft is not supported") == ["aten::istft"]


def test_classify_exception_chain():
    try:
        try:
            raise ValueError("aten::stft boom")
        except ValueError as exc:
            raise RuntimeError("wrapped") from exc
    except RuntimeError as exc:
        assert "aten::stft" in fallback.classify_unsupported_ops(exc)


def test_classify_unknown_is_empty():
    assert fallback.classify_unsupported_ops("checkpoint file missing") == []


# ---------------------------------------------------------------------------
# decision logic
# ---------------------------------------------------------------------------
def test_decide_first_success_wins():
    attempts = [
        fallback.make_attempt("full", "failed", detail="x", unsupported_ops=["a"]),
        fallback.make_attempt("split", "ok", artifacts={"graphs": [], "boundaries": []}),
        fallback.make_attempt("explicit-prepost", "skipped", detail="not needed"),
    ]
    assert fallback.decide(attempts) == "split"


def test_decide_block_only_when_all_three_failed():
    attempts = [
        fallback.make_attempt(lvl, "failed", detail="boom")
        for lvl in fallback.LEVELS
    ]
    assert fallback.decide(attempts) == "block"


def test_decide_incomplete_ladder_raises():
    attempts = [
        fallback.make_attempt("full", "failed", detail="boom"),
        fallback.make_attempt("split", "failed", detail="boom"),
        # explicit-prepost never attempted
    ]
    with pytest.raises(ValueError):
        fallback.decide(attempts)


def test_decide_refuses_block_when_a_level_was_skipped():
    attempts = [
        fallback.make_attempt("full", "failed", detail="boom"),
        fallback.make_attempt("split", "failed", detail="boom"),
        fallback.make_attempt("explicit-prepost", "skipped", detail="gave up"),
    ]
    with pytest.raises(ValueError):
        fallback.decide(attempts)


def test_make_attempt_rejects_unknown_level_and_status():
    with pytest.raises(ValueError):
        fallback.make_attempt("nonsense", "ok")
    with pytest.raises(ValueError):
        fallback.make_attempt("full", "probably")


# ---------------------------------------------------------------------------
# report validation
# ---------------------------------------------------------------------------
def test_valid_split_report_passes():
    assert fallback.validate_report(valid_split_report()) == []


def test_block_report_lists_ops_and_sidecar():
    attempts = [fallback.make_attempt(lvl, "failed", detail="boom",
                                      unsupported_ops=["aten::fft_rfft"])
                for lvl in fallback.LEVELS]
    report = fallback.build_report(attempts)
    assert report["decision"] == "block"
    assert fallback.validate_report(report) == []
    assert "sidecar" in report["sidecarConclusion"].lower()


def test_block_without_ops_fails():
    attempts = [fallback.make_attempt(lvl, "failed", detail="boom")
                for lvl in fallback.LEVELS]
    report = fallback.build_report(attempts)
    report["sidecarConclusion"] = "保留 sidecar"
    errors = fallback.validate_report(report)
    assert any("list the unexportable ops" in e for e in errors)


def test_decision_contradiction_is_caught():
    report = valid_split_report()
    report["decision"] = "block"
    errors = fallback.validate_report(report)
    assert any("contradicts recorded attempts" in e for e in errors)


def test_split_success_without_boundaries_is_caught():
    report = valid_split_report()
    split = next(a for a in report["levels"] if a["level"] == "split")
    split["artifacts"]["boundaries"] = []
    errors = fallback.validate_report(report)
    assert any("without parity boundaries" in e for e in errors)


def test_red_boundary_is_caught():
    report = valid_split_report()
    split = next(a for a in report["levels"] if a["level"] == "split")
    split["artifacts"]["boundaries"][0]["status"] = "red"
    errors = fallback.validate_report(report)
    assert any("parity did not pass" in e for e in errors)


def test_attempt_after_success_is_caught():
    report = valid_split_report()
    split = next(a for a in report["levels"] if a["level"] == "split")
    # the ladder must stop at the first success: expost must be skipped, not run
    report["levels"][2] = fallback.make_attempt("explicit-prepost", "ok")
    errors = fallback.validate_report(report)
    assert any("must stop at the first success" in e for e in errors)


def test_failed_level_needs_detail():
    report = valid_split_report()
    report["levels"][0].pop("detail", None)
    errors = fallback.validate_report(report)
    assert any("failed without a detail" in e for e in errors)


def test_skipped_level_needs_reason():
    report = valid_split_report()
    report["levels"][2].pop("detail", None)
    errors = fallback.validate_report(report)
    assert any("skipped without a reason" in e for e in errors)


def test_write_and_load_roundtrip(tmp_path):
    report = valid_split_report()
    path = tmp_path / "export-fallback.json"
    fallback.write_report(path, report)
    assert fallback.load_report(path) == report
    assert fallback.validate_report(fallback.load_report(path)) == []


# ---------------------------------------------------------------------------
# backbone checker
# ---------------------------------------------------------------------------
def test_check_report_passes_for_committed_evidence():
    """The committed evidence (produced by --run-ladder) must validate."""
    evidence = EXPORT_DIR.parents[1] / "evidence" / "parity" / "export-fallback.json"
    assert evidence.is_file(), "run export_backbone_check.py --run-ladder first"
    result = backbone.check_report(evidence)
    assert result["ok"], result["errors"]
    if result["decision"] == "split":
        assert {b["stage"] for b in result["boundaries"]} == set(backbone.STAGES)
        assert all(b["status"] == "ok" for b in result["boundaries"])


def test_check_report_flags_tampered_decision(tmp_path):
    report = valid_split_report()
    report["decision"] = "block"
    path = tmp_path / "tampered.json"
    fallback.write_report(path, report)
    result = backbone.check_report(path)
    assert not result["ok"]
    assert result["errors"]


# ---------------------------------------------------------------------------
# pre-registered graph thresholds
# ---------------------------------------------------------------------------
def test_graph_criteria_are_preregistered_and_cover_every_stage():
    path = (EXPORT_DIR.parents[1] / "evidence" / "parity"
            / "graph-parity-criteria.json")
    data = json.loads(path.read_text(encoding="utf-8"))
    thresholds = data["graphThresholds"]
    for stage in backbone.STAGES:
        assert stage in thresholds
        assert thresholds[stage]["maxAbsDiff"] > 0
        assert thresholds[stage]["meanAbsDiff"] > 0
    assert data["checkpointSha256"] == (
        "3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5")


def test_resolve_thresholds_prefers_graph_section(tmp_path):
    criteria = tmp_path / "criteria.json"
    criteria.write_text(json.dumps({
        "graphThresholds": {"frontend": {"maxAbsDiff": 7.0, "meanAbsDiff": 6.0}}
    }), encoding="utf-8")
    thresholds, source = backbone.resolve_thresholds(str(criteria))
    assert thresholds["frontend"]["maxAbsDiff"] == 7.0
    assert source == str(criteria)


def test_resolve_thresholds_falls_back_to_a3_criteria(tmp_path):
    # A waveform-level criteria file has no graphThresholds section.
    criteria = tmp_path / "parity-criteria.json"
    criteria.write_text(json.dumps({"thresholds": {"maxAbsDiff": 1e-4,
                                                    "meanAbsDiff": 1e-6}}),
                        encoding="utf-8")
    thresholds, source = backbone.resolve_thresholds(str(criteria))
    assert "frontend" in thresholds
    assert source.endswith("graph-parity-criteria.json")
