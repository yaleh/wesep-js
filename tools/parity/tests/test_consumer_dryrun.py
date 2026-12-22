"""Tests for the consumer dry-run tool (pure NumPy + stdlib WAV; no ONNX model).

The real run executes ONNX Runtime; these tests inject a fake backend so the
report assembly, the ranking judgement, the criteria binding and the schema can
be exercised without a model file or onnxruntime.
"""

import hashlib
import json
import sys
import wave
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import consumer_dryrun as cd  # noqa: E402

RATE = cd.SAMPLE_RATE
LENGTH = 480
REFERENCE_LENGTH = 1600


# ---------------------------------------------------------------------------
# fixtures / helpers
# ---------------------------------------------------------------------------
def _write_pcm16_wav(path: Path, signal) -> None:
    pcm = np.clip(np.round(np.asarray(signal, dtype=np.float64) * 32767.0), -32768, 32767)
    path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(path), "wb") as fh:
        fh.setnchannels(1)
        fh.setsampwidth(2)
        fh.setframerate(RATE)
        fh.writeframes(pcm.astype("<i2").tobytes())


def _tone(freq: float, amp: float, length: int = LENGTH) -> np.ndarray:
    t = np.arange(length, dtype=np.float64) / RATE
    return amp * np.sin(2.0 * np.pi * freq * t)


class FakeBackend:
    """Return a pre-computed ONNX estimate keyed by the mixture's float32 bytes."""

    version = "fake-1.0"
    threads = 1

    def __init__(self, estimates):
        self.estimates = estimates

    def extract(self, mixture, reference):
        key = hashlib.sha256(
            np.asarray(mixture, dtype=np.float32).tobytes()
        ).hexdigest()
        return np.asarray(self.estimates[key], dtype=np.float64)


def _build_root(tmp_path, *, count=8, cross=True, reverse_onnx=False, seed=0):
    """Create a sample root and return (root, criteria_path, onnx_path, estimates)."""
    root = tmp_path / "root"
    (root / "audio").mkdir(parents=True)
    (root / "python").mkdir(parents=True)
    rng = np.random.default_rng(seed)

    samples = []
    estimates = {}
    for index in range(count):
        sample_id = f"user-{index:02d}"
        target = _tone(100.0 + 10 * index, 0.10)
        interferer = _tone(300.0 + 7 * index, 0.05)
        mixture = target + 0.30 * interferer
        reference = _tone(100.0 + 10 * index, 0.10, REFERENCE_LENGTH)

        # SI-SDRi ordering in the Python arm is by increasing noise; the ONNX
        # arm reverses it when asked, which must flip ``orderChanged``.
        py_level = 0.0005 * (2 ** index)
        onnx_index = (count - 1 - index) if reverse_onnx else index
        onnx_level = 0.0005 * (2 ** onnx_index)
        python_estimate = target + rng.normal(0.0, py_level, LENGTH)
        if reverse_onnx:
            onnx_estimate = target + rng.normal(0.0, onnx_level, LENGTH)
        else:
            # The green path must be a genuine no-op: same estimate both sides.
            onnx_estimate = python_estimate

        mix_rel = f"audio/{sample_id}.mixture.wav"
        ref_rel = f"audio/{sample_id}.reference.wav"
        target_rel = f"audio/{sample_id}.target.npy"
        interferer_rel = f"audio/{sample_id}.interferer.npy"
        python_rel = f"python/{sample_id}.npy"

        _write_pcm16_wav(root / mix_rel, mixture)
        _write_pcm16_wav(root / ref_rel, reference)
        np.save(root / target_rel, target)
        np.save(root / interferer_rel, interferer)
        np.save(root / python_rel, python_estimate)

        # ONNX receives the WAV-quantised mixture, so key on the read-back bytes.
        readback = cd.read_pcm16_wav(root / mix_rel)
        key = hashlib.sha256(readback.astype(np.float32).tobytes()).hexdigest()
        estimates[key] = onnx_estimate

        py_score = cd.metrics.score_estimate(python_estimate, target, interferer)
        mix_score = cd.metrics.score_estimate(mixture, target, interferer)
        samples.append(
            {
                "id": sample_id,
                "group": "user",
                "referenceMode": (
                    "voice_store_reference" if cross else "same_recording"
                ),
                "mixture": mix_rel,
                "reference": ref_rel,
                "target": target_rel,
                "interferer": interferer_rel,
                "pythonEstimate": python_rel,
                "pythonMetrics": {
                    "si_sdri_db": round(py_score["siSdrDb"] - mix_score["siSdrDb"], 6),
                    "target_retention_db": py_score["targetRetentionDb"],
                    "interference_leakage_db": py_score["interferenceLeakageDb"],
                },
            }
        )

    onnx_path = tmp_path / "model.onnx"
    onnx_path.write_bytes(b"not-a-real-onnx-graph")
    onnx_sha = hashlib.sha256(onnx_path.read_bytes()).hexdigest()
    sample_set_id = "a" * 64
    criteria = {
        "schemaVersion": 1,
        "lockedAt": "2026-12-22T00:00:00Z",
        "commit": "b" * 40,
        "sampleSetId": sample_set_id,
        "checkpointSha256": "c" * 64,
        "onnxSha256": onnx_sha,
        "thresholds": {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-6, "sisdrDelta": 0.1},
        "buckets": ["ref3s", "ref5s", "ref10s", "inputLong"],
    }
    criteria_path = tmp_path / "criteria.json"
    criteria_path.write_text(json.dumps(criteria), encoding="utf-8")

    manifest = {
        "schema": cd.SAMPLES_SCHEMA,
        "createdAt": "2026-12-22T00:00:00Z",
        "criteriaSampleSetId": sample_set_id,
        "referenceCondition": "cross_recording" if cross else "same_recording",
        "source": {"consumerRunId": "same-corpus-v1", "contractSha256": "d" * 64},
        "samples": samples,
    }
    (root / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")
    return root, criteria_path, onnx_path, estimates


def _argv(root, criteria_path, onnx_path, out):
    return [
        "--samples",
        str(root),
        "--onnx",
        str(onnx_path),
        "--criteria",
        str(criteria_path),
        "--out",
        str(out),
    ]


def _run(root, criteria_path, onnx_path, out, estimates):
    return cd.main(
        _argv(root, criteria_path, onnx_path, out),
        backend_factory=lambda _path: FakeBackend(estimates),
    )


# ---------------------------------------------------------------------------
# tests
# ---------------------------------------------------------------------------
def test_green_run_reports_cross_recording_and_schema(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    out = tmp_path / "consumer-dry-run.json"

    assert _run(root, criteria_path, onnx_path, out, estimates) == 0

    report = json.loads(out.read_text(encoding="utf-8"))
    cd.validate_report(report)
    criteria = json.loads(criteria_path.read_text(encoding="utf-8"))
    assert report["sampleSetId"] == criteria["sampleSetId"]
    assert report["referenceSamples"] == 8
    assert report["crossRecording"] is True
    assert report["orderChanged"] is False
    assert report["sisdrDelta"] == pytest.approx(0.0, abs=1e-6)
    assert report["overall"]["pass"] is True
    for field in ("host", "runAt", "runtimeVersion", "modelSha256"):
        assert report[field]
    assert report["modelSha256"] == criteria["onnxSha256"]
    assert len(report["dryRunSampleSetId"]) == 64


def test_reversed_onnx_ranking_is_red(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(
        tmp_path, reverse_onnx=True
    )
    out = tmp_path / "consumer-dry-run.json"

    assert _run(root, criteria_path, onnx_path, out, estimates) == 1

    report = json.loads(out.read_text(encoding="utf-8"))
    assert report["orderChanged"] is True
    assert "model-order-changed" in report["overall"]["failures"]
    assert report["overall"]["pass"] is False
    assert report["rankings"]["python"] != report["rankings"]["onnx"]


def test_same_recording_reference_is_red(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path, cross=False)
    out = tmp_path / "consumer-dry-run.json"

    assert _run(root, criteria_path, onnx_path, out, estimates) == 1

    report = json.loads(out.read_text(encoding="utf-8"))
    assert report["crossRecording"] is False
    assert "not-cross-recording" in report["overall"]["failures"]


def test_fewer_than_eight_references_is_red(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path, count=7)
    out = tmp_path / "consumer-dry-run.json"

    assert _run(root, criteria_path, onnx_path, out, estimates) == 1

    report = json.loads(out.read_text(encoding="utf-8"))
    assert report["referenceSamples"] == 7
    assert any(
        failure.startswith("reference-samples-below-minimum")
        for failure in report["overall"]["failures"]
    )


def test_criteria_binding_mismatch_is_refused(tmp_path, capsys):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    manifest = json.loads((root / "samples.json").read_text(encoding="utf-8"))
    manifest["criteriaSampleSetId"] = "e" * 64
    (root / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")

    assert _run(root, criteria_path, onnx_path, tmp_path / "out.json", estimates) == 2
    assert "not bound to this criteria" in capsys.readouterr().err


def test_onnx_hash_must_match_criteria(tmp_path, capsys):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    criteria = json.loads(criteria_path.read_text(encoding="utf-8"))
    criteria["onnxSha256"] = "f" * 64
    criteria_path.write_text(json.dumps(criteria), encoding="utf-8")

    assert _run(root, criteria_path, onnx_path, tmp_path / "out.json", estimates) == 2
    assert "ONNX model hash mismatch" in capsys.readouterr().err


def test_absolute_and_parent_paths_are_refused(tmp_path, capsys):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    manifest = json.loads((root / "samples.json").read_text(encoding="utf-8"))
    manifest["samples"][0]["mixture"] = "../escape.wav"
    (root / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")

    assert _run(root, criteria_path, onnx_path, tmp_path / "out.json", estimates) == 2
    assert "must stay inside the sample root" in capsys.readouterr().err


def test_declared_python_metric_mismatch_is_red(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    manifest = json.loads((root / "samples.json").read_text(encoding="utf-8"))
    manifest["samples"][0]["pythonMetrics"]["si_sdri_db"] += 1.0
    (root / "samples.json").write_text(json.dumps(manifest), encoding="utf-8")
    out = tmp_path / "consumer-dry-run.json"

    assert _run(root, criteria_path, onnx_path, out, estimates) == 1

    report = json.loads(out.read_text(encoding="utf-8"))
    assert any(
        "python-metric-mismatch:si_sdri_db" in failure
        for failure in report["overall"]["failures"]
    )


def test_validate_report_rejects_missing_required_field(tmp_path):
    root, criteria_path, onnx_path, estimates = _build_root(tmp_path)
    out = tmp_path / "consumer-dry-run.json"
    assert _run(root, criteria_path, onnx_path, out, estimates) == 0

    report = json.loads(out.read_text(encoding="utf-8"))
    report.pop("host")
    with pytest.raises(cd.InputError, match="report schema violation"):
        cd.validate_report(report)
