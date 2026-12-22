"""Unit tests for the parity CLI's pure layers (criteria, identity, report)."""

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import metrics  # noqa: E402
import parity  # noqa: E402


def _valid_criteria(**overrides):
    criteria = {
        "schemaVersion": 1,
        "lockedAt": "2026-12-22T00:00:00Z",
        "commit": "a" * 40,
        "sampleSetId": "b" * 64,
        "checkpointSha256": "c" * 64,
        "thresholds": {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-6, "sisdrDelta": 0.1},
        "buckets": ["ref3s", "ref5s", "ref10s", "inputLong"],
    }
    criteria.update(overrides)
    return criteria


def _write(tmp_path, name, data):
    path = tmp_path / name
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def _entry(sample_id="ref3s-01", bucket="ref3s", **overrides):
    entry = {
        "id": sample_id,
        "bucket": bucket,
        "mixtureSeconds": 8.0,
        "referenceSeconds": 3.0,
        "snrDb": 0.0,
        "mixtureSha256": "1" * 64,
        "referenceSha256": "2" * 64,
        "targetSha256": "3" * 64,
        "interfererSha256": "4" * 64,
    }
    entry.update(overrides)
    return entry


# ---------------------------------------------------------------------------
# criteria
# ---------------------------------------------------------------------------
def test_load_criteria_accepts_valid_file(tmp_path):
    path = _write(tmp_path, "criteria.json", _valid_criteria())
    assert parity.load_criteria(path)["thresholds"]["maxAbsDiff"] == 1e-4


@pytest.mark.parametrize(
    "mutate, message",
    [
        (lambda c: c.pop("lockedAt"), "lockedAt"),
        (lambda c: c.pop("commit"), "commit"),
        (lambda c: c.update(commit="not-a-sha"), "commit"),
        (lambda c: c["thresholds"].update(maxAbsDiff=0), "maxAbsDiff"),
        (lambda c: c["thresholds"].pop("sisdrDelta"), "sisdrDelta"),
        (lambda c: c.update(sampleSetId="short"), "sampleSetId"),
        (lambda c: c.update(buckets=["ref3s"]), "buckets"),
    ],
)
def test_load_criteria_rejects_malformed_preregistration(tmp_path, mutate, message):
    criteria = _valid_criteria()
    mutate(criteria)
    path = _write(tmp_path, "criteria.json", criteria)
    with pytest.raises(parity.CriteriaError) as excinfo:
        parity.load_criteria(path)
    assert message in str(excinfo.value)


# ---------------------------------------------------------------------------
# sample-set identity
# ---------------------------------------------------------------------------
def test_sample_set_id_is_order_independent_and_tamper_evident():
    a = _entry("a")
    b = _entry("b", bucket="ref5s", referenceSeconds=5.0)
    first = parity.canonical_sample_set_id([a, b])
    assert first == parity.canonical_sample_set_id([b, a])

    tampered = _entry("a", mixtureSha256="9" * 64)
    assert parity.canonical_sample_set_id([tampered, b]) != first


# ---------------------------------------------------------------------------
# identity binding
# ---------------------------------------------------------------------------
def test_check_identity_rejects_sample_set_and_checkpoint_drift(tmp_path):
    checkpoint = tmp_path / "avg_model.pt"
    checkpoint.write_bytes(b"checkpoint")
    import hashlib

    digest = hashlib.sha256(b"checkpoint").hexdigest()
    criteria = _valid_criteria(sampleSetId="b" * 64, checkpointSha256=digest)
    manifest = {"sampleSetId": "b" * 64}
    meta = {"checkpointSha256": digest}
    parity.check_identity(criteria, manifest, meta, checkpoint)

    with pytest.raises(parity.CriteriaError):
        parity.check_identity(
            _valid_criteria(sampleSetId="d" * 64, checkpointSha256=digest),
            manifest,
            meta,
            checkpoint,
        )
    with pytest.raises(parity.CriteriaError):
        parity.check_identity(
            _valid_criteria(sampleSetId="b" * 64, checkpointSha256=digest),
            manifest,
            {"checkpointSha256": "e" * 64},
            checkpoint,
        )
    checkpoint.write_bytes(b"tampered")
    with pytest.raises(parity.CriteriaError):
        parity.check_identity(criteria, manifest, meta, checkpoint)


# ---------------------------------------------------------------------------
# report assembly
# ---------------------------------------------------------------------------
def _reading(sample_id, bucket, *, max_abs=1e-8, mean_abs=1e-9,
             sisdr_py=10.0, sisdr_onnx=None, mixture_seconds=8.0):
    if sisdr_onnx is None:
        sisdr_onnx = sisdr_py
    return {
        "id": sample_id,
        "bucket": bucket,
        "mixtureSeconds": mixture_seconds,
        "referenceSeconds": 3.0,
        "mixtureSha256": "0" * 64,
        "referenceSha256": "0" * 64,
        "outputLength": int(mixture_seconds * 16000),
        "maxAbsDiff": max_abs,
        "meanAbsDiff": mean_abs,
        "sumAbsDiff": mean_abs * 1000,
        "elementCount": 1000,
        "siSdrPy": sisdr_py,
        "siSdrOnnx": sisdr_onnx,
        "sisdrDelta": sisdr_onnx - sisdr_py,
        "targetRetentionPy": -2.0,
        "targetRetentionOnnx": -2.0,
        "interferenceLeakagePy": -30.0,
        "interferenceLeakageOnnx": -30.0,
    }


def _report(readings, criteria=None):
    criteria = criteria or _valid_criteria()
    manifest = {"sampleSetId": criteria["sampleSetId"], "sha256": "f" * 64}
    onnx_meta = {
        "sourceRevision": "4c899c49c300a83f9cfd0d06a4acde7894abae0c",
        "opset": 17,
        "maxInputSeconds": 60,
        "outputNormalization": "raw",
        "inputNames": {"mixture": "mixture", "reference": "reference"},
        "outputName": "target",
    }
    return parity.build_report(
        criteria=criteria,
        manifest=manifest,
        sample_readings=readings,
        onnx_metadata=onnx_meta,
        onnx_sha256="e" * 64,
        runtime={"python": "3.12.3"},
        commit="d" * 40,
        generated_at="2026-12-22T00:00:00Z",
        criteria_path="evidence/parity/parity-criteria.json",
        samples_root="/private/samples",
    )


def test_build_report_carries_four_buckets_and_long_histogram():
    readings = [
        _reading("r3", "ref3s", mixture_seconds=8.0),
        _reading("r5", "ref5s", mixture_seconds=8.0),
        _reading("r10", "ref10s", mixture_seconds=8.0),
        _reading("lng55", "inputLong", mixture_seconds=55.0),
        _reading("lng60", "inputLong", mixture_seconds=60.0),
    ]
    report = _report(readings)
    assert set(report["buckets"]) == set(metrics.BUCKETS)
    assert report["buckets"]["inputLong"]["lengthHistogram"] == {"55.0": 1, "60.0": 1}
    assert report["buckets"]["inputLong"]["maxInputSeconds"] == 60.0
    assert report["overall"]["pass"] is True
    assert report["sampleSetId"] == _valid_criteria()["sampleSetId"]
    assert report["checkpointSha256"] == _valid_criteria()["checkpointSha256"]


def test_build_report_reds_a_bucket_over_threshold():
    readings = [
        _reading("r3", "ref3s", max_abs=5e-4),
        _reading("r5", "ref5s"),
        _reading("r10", "ref10s"),
        _reading("lng", "inputLong", mixture_seconds=60.0),
    ]
    report = _report(readings)
    assert report["buckets"]["ref3s"]["pass"] is False
    assert report["buckets"]["ref5s"]["pass"] is True
    assert report["overall"]["pass"] is False
    assert any("ref3s" in f for f in report["overall"]["failures"])


def test_build_report_reds_missing_bucket():
    readings = [
        _reading("r3", "ref3s"),
        _reading("r5", "ref5s"),
        _reading("r10", "ref10s"),
    ]
    report = _report(readings)
    assert report["buckets"]["inputLong"]["count"] == 0
    assert report["overall"]["pass"] is False
    assert "missing-bucket" in report["overall"]["failures"]


# ---------------------------------------------------------------------------
# load_samples fail-closed checks
# ---------------------------------------------------------------------------
def _materialize(tmp_path, entries):
    """Create placeholder component files so load_samples can check existence."""
    for entry in entries:
        for field in ("mixture", "reference", "target", "interferer"):
            rel = f"audio/{entry['id']}.{field}.wav"
            path = tmp_path / rel
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(b"placeholder")
            entry[field] = rel
    return entries


def test_load_samples_rejects_unknown_schema(tmp_path):
    (tmp_path / "samples.json").write_text(
        json.dumps({"schema": "nope", "samples": [_entry()]}), encoding="utf-8"
    )
    with pytest.raises(parity.SamplesError):
        parity.load_samples(tmp_path, verify_hashes=False)


def test_load_samples_rejects_bucket_without_samples(tmp_path):
    entries = _materialize(tmp_path, [_entry("r", "ref3s")])
    manifest = {
        "schema": parity.SAMPLE_SET_SCHEMA,
        "sampleSetId": parity.canonical_sample_set_id(entries),
        "samples": entries,
    }
    (tmp_path / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(parity.SamplesError):
        parity.load_samples(tmp_path, verify_hashes=False)


def test_load_samples_rejects_tampered_sample_set_id(tmp_path):
    entries = [
        _entry("a", "ref3s"),
        _entry("b", "ref5s", referenceSeconds=5.0),
        _entry("c", "ref10s", referenceSeconds=10.0),
        _entry("d", "inputLong", mixtureSeconds=60.0, referenceSeconds=3.0),
    ]
    _materialize(tmp_path, entries)
    manifest = {
        "schema": parity.SAMPLE_SET_SCHEMA,
        "sampleSetId": "0" * 64,
        "samples": entries,
    }
    (tmp_path / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")
    with pytest.raises(parity.SamplesError, match="sampleSetId mismatch"):
        parity.load_samples(tmp_path, verify_hashes=False)
