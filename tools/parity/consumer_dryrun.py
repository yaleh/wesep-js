#!/usr/bin/env python3
"""Consumer dry run: the consumer's Python sidecar vs the exported ONNX graph.

Purpose
-------
Phase A of ``docs/PLAN.md`` must answer one question *before* replacing the
consumer's Python/PyTorch sidecar: on the consumer's own frozen samples, does
running the exported ONNX graph instead of the Python forward change the
quality ordering?  This tool computes, per sample and for both sides,

* SI-SDRi   = SI-SDR(estimate, target) - SI-SDR(mixture, target),
* target retention (``20 log10 |a|``), and
* interferer projection leakage (``20 log10 |<x,i> / <i,i>|``),

then compares the two per-sample rankings and the mean SI-SDRi delta.

What is *not* recomputed here
-----------------------------
The Python side is the consumer sidecar's own stored output (the exact signal
that is being replaced), never a re-implementation of the consumer pipeline.
ONNX is executed here on the same mixture/reference arrays.  This keeps the
dry run honest: both sides are scored by the same pure-NumPy arithmetic in
``tools/parity/metrics.py``, which reproduces the consumer's five
sufficient-statistic formula bit-for-bit at the reported (6 decimal) precision.

Sample root (``$WESEP_SAMPLES``)
-------------------------------
Audio never enters this repository.  The injected root contains
``samples.json`` (schema ``wesep-consumer-dryrun-samples@1``) plus the files
it names, relative to the root:

    <root>/samples.json
    <root>/audio/<id>.mixture.wav       # PCM16 mono 16 kHz
    <root>/audio/<id>.reference.wav     # PCM16 mono 16 kHz, the registered reference
    <root>/audio/<id>.target.npy        # exact target component
    <root>/audio/<id>.interferer.npy    # exact interferer component
    <root>/python/<id>.npy              # the Python sidecar's output (raw, float32/64)

``*.wav`` must be PCM16 (the consumer's frozen artefacts are PCM16) and
``*.npy`` is a 1-D float array.  Each sample entry declares ``referenceMode``;
only ``cross_recording`` / ``voice_store_reference`` count as the registered
cross-recording condition the goal pins (``AC-002``).

The manifest must also carry ``criteriaSampleSetId``.  It has to equal the
``sampleSetId`` of ``--criteria``: the dry run is bound to the pre-registered
frozen parity sample set, and the report records that identity as
``sampleSetId``.  The identity of the *dry-run* sample root itself is recorded
separately as ``dryRunSampleSetId`` (a hash over the per-sample file hashes),
so the binding is explicit rather than implied.

Reproduce (consumer private host):

    export WESEP_SAMPLES=<private consumer dry-run sample root>
    python3 tools/parity/consumer_dryrun.py \
        --samples "$WESEP_SAMPLES" \
        --onnx /tmp/wesep-export/model.onnx \
        --criteria evidence/parity/parity-criteria.json \
        --out evidence/parity/consumer-dry-run.json

Exit codes: ``0`` all gates pass, ``1`` computed but red (order changed /
threshold exceeded / fewer than 8 cross-recording references), ``2`` bad
inputs or identity drift.  A red run is recorded, never rounded up to pass.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform
import socket
import sys
import wave
from datetime import datetime, timezone
from pathlib import Path

# Thread pinning must happen BEFORE NumPy / onnxruntime are imported: thread
# count changes float32 byte output.  The consumer sidecar output is fixed;
# ONNX must use the same one-thread arithmetic as the parity report.
for _thread_var in (
    "OMP_NUM_THREADS",
    "MKL_NUM_THREADS",
    "OPENBLAS_NUM_THREADS",
    "NUMEXPR_NUM_THREADS",
    "VECLIB_MAXIMUM_THREADS",
):
    os.environ.setdefault(_thread_var, "1")

import numpy as np  # noqa: E402  (after thread env)

PACKAGE_DIR = Path(__file__).resolve().parent
if str(PACKAGE_DIR) not in sys.path:
    sys.path.insert(0, str(PACKAGE_DIR))

import metrics  # noqa: E402  (same directory)

SAMPLE_RATE = 16000
SAMPLES_SCHEMA = "wesep-consumer-dryrun-samples@1"
REPORT_SCHEMA = "wesep-consumer-dry-run@1"
REPORT_SCHEMA_VERSION = 1
REPORT_SCHEMA_PATH = PACKAGE_DIR / "consumer-dryrun.schema.json"
GOAL_AC = "AC-002"
MIN_REFERENCE_SAMPLES = 8
CROSS_RECORDING_MODES = frozenset({"cross_recording", "voice_store_reference"})
REFERENCE_CONDITIONS = frozenset({"cross_recording", "same_recording"})
#: The consumer's stored metrics are rounded to 6 decimals; anything above this
#: is a real disagreement between the sidecar and this tool, not rounding.
PYTHON_METRIC_TOLERANCE_DB = 1e-3


class InputError(ValueError):
    """The sample root, criteria file or ONNX model is missing / inconsistent."""


# ---------------------------------------------------------------------------
# small IO helpers
# ---------------------------------------------------------------------------
def sha256_file(path) -> str:
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def read_json(path) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError as exc:
        raise InputError(f"{path} does not exist") from exc
    if not isinstance(data, dict):
        raise InputError(f"{path} is not a JSON object")
    return data


def write_json_atomic(path, data) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(
        json.dumps(data, indent=2, sort_keys=True, ensure_ascii=False) + "\n",
        encoding="utf-8",
    )
    os.replace(tmp, path)


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _require_sha256(value, name: str) -> str:
    if (
        not isinstance(value, str)
        or len(value) != 64
        or any(ch not in "0123456789abcdef" for ch in value)
    ):
        raise InputError(f"{name} must be a lowercase 64-character SHA-256")
    return value


def _relative_inside(root: Path, rel, name: str) -> Path:
    if not isinstance(rel, str) or not rel:
        raise InputError(f"{name} must be a non-empty relative path")
    candidate = Path(rel)
    if candidate.is_absolute() or ".." in candidate.parts:
        raise InputError(f"{name} must stay inside the sample root: {rel!r}")
    path = root / candidate
    if not path.is_file():
        raise InputError(f"{name} does not exist: {path}")
    return path


# ---------------------------------------------------------------------------
# audio
# ---------------------------------------------------------------------------
def _finite(signal, name: str) -> np.ndarray:
    arr = np.asarray(signal, dtype=np.float64).reshape(-1)
    if arr.size == 0:
        raise InputError(f"{name} is empty")
    if not np.all(np.isfinite(arr)):
        raise InputError(f"{name} contains non-finite samples")
    return arr


def read_pcm16_wav(path) -> np.ndarray:
    """Read a mono 16 kHz PCM16 WAV as float64 (int16 / 32768)."""
    with wave.open(str(path), "rb") as fh:
        channels = fh.getnchannels()
        width = fh.getsampwidth()
        rate = fh.getframerate()
        frames = fh.getnframes()
        raw = fh.readframes(frames)
    if channels != 1:
        raise InputError(f"{path}: expected mono, got {channels} channels")
    if width != 2:
        raise InputError(f"{path}: expected PCM16, got {width * 8}-bit samples")
    if rate != SAMPLE_RATE:
        raise InputError(f"{path}: sample rate {rate} != {SAMPLE_RATE}")
    pcm = np.frombuffer(raw, dtype="<i2")
    return _finite(pcm.astype(np.float64) / 32768.0, str(path))


def _read_signal_path(path: Path, name: str) -> np.ndarray:
    suffix = path.suffix.lower()
    if suffix == ".wav":
        return read_pcm16_wav(path)
    if suffix == ".npy":
        try:
            data = np.load(path, allow_pickle=False)
        except Exception as exc:  # noqa: BLE001 - surface the file name
            raise InputError(f"{path}: cannot load .npy: {exc}") from exc
        return _finite(data, str(path))
    raise InputError(f"{name} must be a .wav or .npy file, got {path}")


def read_signal(root: Path, rel, name: str) -> np.ndarray:
    return _read_signal_path(_relative_inside(root, rel, name), name)


# ---------------------------------------------------------------------------
# criteria + sample manifest
# ---------------------------------------------------------------------------
def load_criteria(path) -> dict:
    criteria = read_json(path)
    _require_sha256(criteria.get("sampleSetId"), "criteria.sampleSetId")
    _require_sha256(criteria.get("onnxSha256"), "criteria.onnxSha256")
    _require_sha256(criteria.get("checkpointSha256"), "criteria.checkpointSha256")
    thresholds = criteria.get("thresholds")
    if not isinstance(thresholds, dict):
        raise InputError("criteria.thresholds must be an object")
    value = thresholds.get("sisdrDelta")
    if (
        not isinstance(value, (int, float))
        or isinstance(value, bool)
        or not value > 0
    ):
        raise InputError(
            f"criteria.thresholds.sisdrDelta must be a positive number, got {value!r}"
        )
    return criteria


SAMPLE_FILE_FIELDS = ("mixture", "reference", "target", "interferer", "pythonEstimate")


def load_sample_root(root) -> dict:
    """Load ``<root>/samples.json`` and freeze-check every named file."""
    root = Path(root)
    manifest_path = root / "samples.json"
    manifest = read_json(manifest_path)
    if manifest.get("schema") != SAMPLES_SCHEMA:
        raise InputError(
            f"sample manifest schema must be {SAMPLES_SCHEMA!r}, "
            f"got {manifest.get('schema')!r}"
        )
    _require_sha256(manifest.get("criteriaSampleSetId"), "manifest.criteriaSampleSetId")

    condition = manifest.get("referenceCondition")
    if condition is not None and condition not in REFERENCE_CONDITIONS:
        raise InputError(
            f"manifest.referenceCondition must be one of "
            f"{sorted(REFERENCE_CONDITIONS)}, got {condition!r}"
        )

    samples = manifest.get("samples")
    if not isinstance(samples, list) or not samples:
        raise InputError("sample manifest has no samples")

    seen = set()
    entries = []
    for raw in samples:
        if not isinstance(raw, dict):
            raise InputError("every sample entry must be an object")
        sample_id = raw.get("id")
        if not isinstance(sample_id, str) or not sample_id:
            raise InputError("every sample entry needs a non-empty string id")
        if sample_id in seen:
            raise InputError(f"duplicate sample id {sample_id!r}")
        seen.add(sample_id)
        mode = raw.get("referenceMode")
        if not isinstance(mode, str) or not mode:
            raise InputError(f"sample {sample_id!r}: referenceMode is required")

        paths = {}
        for field in SAMPLE_FILE_FIELDS:
            paths[field] = _relative_inside(root, raw.get(field), f"{sample_id}.{field}")

        declared = raw.get("sha256")
        hashes = {}
        if declared is not None:
            if not isinstance(declared, dict):
                raise InputError(f"sample {sample_id!r}: sha256 must be an object")
            for field, rel in (
                ("mixture", raw["mixture"]),
                ("reference", raw["reference"]),
                ("target", raw["target"]),
                ("interferer", raw["interferer"]),
                ("pythonEstimate", raw["pythonEstimate"]),
            ):
                expected = declared.get(field)
                if expected is None:
                    continue
                _require_sha256(expected, f"{sample_id}.sha256.{field}")
                actual = sha256_file(root / rel)
                if actual != expected:
                    raise InputError(
                        f"sample {sample_id!r}: {field} hash mismatch "
                        f"({actual} != {expected})"
                    )

        for field, path in paths.items():
            hashes[field] = sha256_file(path)

        python_metrics = raw.get("pythonMetrics")
        if python_metrics is not None and not isinstance(python_metrics, dict):
            raise InputError(f"sample {sample_id!r}: pythonMetrics must be an object")

        entries.append(
            {
                "id": sample_id,
                "group": raw.get("group"),
                "referenceMode": mode,
                "paths": paths,
                "sha256": hashes,
                "pythonMetrics": python_metrics,
            }
        )

    entries.sort(key=lambda item: item["id"])
    all_cross = all(e["referenceMode"] in CROSS_RECORDING_MODES for e in entries)
    cross_recording = all_cross and condition != "same_recording"
    if condition == "cross_recording" and not all_cross:
        raise InputError(
            "manifest declares cross_recording but at least one sample has a "
            "different referenceMode"
        )

    manifest["path"] = str(manifest_path)
    manifest["sha256"] = sha256_file(manifest_path)
    manifest["entries"] = entries
    manifest["crossRecording"] = cross_recording
    return manifest


def dry_run_sample_set_id(entries) -> str:
    """Identity of the dry-run sample root: hash over ids + per-file hashes."""
    canonical = [
        {
            "id": entry["id"],
            "referenceMode": entry["referenceMode"],
            **{f"{field}Sha256": value for field, value in entry["sha256"].items()},
        }
        for entry in entries
    ]
    blob = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


# ---------------------------------------------------------------------------
# ONNX backend
# ---------------------------------------------------------------------------
class OnnxBackend:
    """One-thread ONNX Runtime execution, input names from export metadata."""

    name = "onnx"

    def __init__(self, onnx_path):
        try:
            import onnxruntime as ort
        except ImportError as exc:  # pragma: no cover - environment guard
            raise InputError(
                "onnxruntime is required to execute --onnx (requirements.txt pins it)"
            ) from exc

        onnx_path = Path(onnx_path)
        session_options = ort.SessionOptions()
        session_options.intra_op_num_threads = 1
        session_options.inter_op_num_threads = 1
        session_options.log_severity_level = 3
        self.session = ort.InferenceSession(
            str(onnx_path), session_options, providers=["CPUExecutionProvider"]
        )
        self.version = ort.__version__
        self.threads = 1

        mixture_name, reference_name, output_name = self._names(onnx_path)
        self.mixture_input = mixture_name
        self.reference_input = reference_name
        self.output_name = output_name

    def _names(self, onnx_path: Path):
        meta_path = onnx_path.parent / "metadata.json"
        if meta_path.is_file():
            meta = read_json(meta_path)
            names = meta.get("inputNames")
            if isinstance(names, dict) and {"mixture", "reference"} <= set(names):
                output = meta.get("outputName")
                if isinstance(output, str) and output:
                    return names["mixture"], names["reference"], output
        inputs = [item.name for item in self.session.get_inputs()]
        outputs = [item.name for item in self.session.get_outputs()]
        if len(inputs) != 2:
            raise InputError(
                f"{onnx_path}: expected 2 inputs (mixture, reference), got {inputs}"
            )
        mixture = next((n for n in inputs if "mix" in n.lower()), inputs[0])
        reference = next(n for n in inputs if n != mixture)
        if not outputs:
            raise InputError(f"{onnx_path}: graph has no outputs")
        return mixture, reference, outputs[0]

    def extract(self, mixture: np.ndarray, reference: np.ndarray) -> np.ndarray:
        feeds = {
            self.mixture_input: np.asarray(mixture, dtype=np.float32)[None, :],
            self.reference_input: np.asarray(reference, dtype=np.float32)[None, :],
        }
        out = self.session.run([self.output_name], feeds)[0]
        arr = np.asarray(out, dtype=np.float64).reshape(-1)
        if not np.all(np.isfinite(arr)):
            raise InputError("ONNX Runtime produced non-finite output")
        return arr


# ---------------------------------------------------------------------------
# per-sample reading + report assembly
# ---------------------------------------------------------------------------
def _check_metric_agreement(sample_id: str, recomputed: dict, declared: dict) -> list:
    """Compare this tool's Python-side reading with the consumer's stored one."""
    failures = []
    pairs = (
        ("siSdriDb", "si_sdri_db"),
        ("targetRetentionDb", "target_retention_db"),
        ("interferenceLeakageDb", "interference_leakage_db"),
    )
    for ours, theirs in pairs:
        actual = recomputed.get(ours)
        expected = declared.get(theirs)
        if expected is None and actual is None:
            continue
        if expected is None or actual is None:
            failures.append(f"{sample_id}: python-metric-missing:{theirs}")
            continue
        delta = abs(float(actual) - float(expected))
        if delta > PYTHON_METRIC_TOLERANCE_DB:
            failures.append(
                f"{sample_id}: python-metric-mismatch:{theirs} "
                f"({actual} vs {expected}, delta={delta:.6g} dB)"
            )
    return failures


def evaluate_sample(entry, backend) -> dict:
    mixture = _read_signal_path(entry["paths"]["mixture"], f"{entry['id']}.mixture")
    reference = _read_signal_path(entry["paths"]["reference"], f"{entry['id']}.reference")
    target = _read_signal_path(entry["paths"]["target"], f"{entry['id']}.target")
    interferer = _read_signal_path(entry["paths"]["interferer"], f"{entry['id']}.interferer")
    python_estimate = _read_signal_path(
        entry["paths"]["pythonEstimate"], f"{entry['id']}.pythonEstimate"
    )

    length = mixture.size
    if not (target.size == interferer.size == length):
        raise InputError(
            f"sample {entry['id']!r}: target/interferer/mixture lengths differ "
            f"({target.size}/{interferer.size}/{length})"
        )
    if python_estimate.size != length:
        raise InputError(
            f"sample {entry['id']!r}: python estimate has {python_estimate.size} "
            f"samples, mixture has {length}"
        )

    onnx_estimate = np.asarray(backend.extract(mixture, reference), dtype=np.float64)
    if onnx_estimate.size != length:
        raise InputError(
            f"sample {entry['id']!r}: ONNX estimate has {onnx_estimate.size} "
            f"samples, mixture has {length}"
        )

    py_score = metrics.score_estimate(python_estimate, target, interferer=interferer)
    onnx_score = metrics.score_estimate(onnx_estimate, target, interferer=interferer)
    mix_score = metrics.score_estimate(mixture, target, interferer=interferer)

    py_sisdri = round(py_score["siSdrDb"] - mix_score["siSdrDb"], 6)
    onnx_sisdri = round(onnx_score["siSdrDb"] - mix_score["siSdrDb"], 6)

    reading = {
        "id": entry["id"],
        "group": entry.get("group"),
        "referenceMode": entry["referenceMode"],
        "length": int(length),
        "mixtureSiSdrDb": mix_score["siSdrDb"],
        "siSdrPy": py_score["siSdrDb"],
        "siSdrOnnx": onnx_score["siSdrDb"],
        "siSdriPy": py_sisdri,
        "siSdriOnnx": onnx_sisdri,
        "sisdrDelta": round(onnx_sisdri - py_sisdri, 6),
        "targetRetentionPy": py_score["targetRetentionDb"],
        "targetRetentionOnnx": onnx_score["targetRetentionDb"],
        "retentionDeltaDb": round(
            onnx_score["targetRetentionDb"] - py_score["targetRetentionDb"], 6
        ),
        "interferenceLeakagePy": py_score["interferenceLeakageDb"],
        "interferenceLeakageOnnx": onnx_score["interferenceLeakageDb"],
        "leakageDeltaDb": (
            None
            if py_score["interferenceLeakageDb"] is None
            or onnx_score["interferenceLeakageDb"] is None
            else round(
                onnx_score["interferenceLeakageDb"]
                - py_score["interferenceLeakageDb"],
                6,
            )
        ),
    }

    failures = []
    if entry.get("pythonMetrics"):
        py_recomputed = {
            "siSdriDb": py_sisdri,
            "targetRetentionDb": py_score["targetRetentionDb"],
            "interferenceLeakageDb": py_score["interferenceLeakageDb"],
        }
        failures.extend(
            _check_metric_agreement(entry["id"], py_recomputed, entry["pythonMetrics"])
        )
    return reading, failures


def _mean(values) -> float | None:
    values = [float(v) for v in values if v is not None]
    if not values:
        return None
    return round(sum(values) / len(values), 6)


def build_report(
    *,
    criteria,
    manifest,
    readings,
    sample_errors,
    metric_failures,
    model_sha256,
    onnx_metadata,
    host,
    run_at,
    runtime_version,
    samples_root,
    criteria_path,
) -> dict:
    """Assemble the dry-run report (pure)."""
    failures = list(metric_failures)
    failures.extend(f"sample-error: {error}" for error in sample_errors)

    py_rank_scores = {r["id"]: float(r["siSdriPy"]) for r in readings}
    onnx_rank_scores = {r["id"]: float(r["siSdriOnnx"]) for r in readings}
    order_changed = (
        metrics.ranking_changed(py_rank_scores, onnx_rank_scores)
        if readings
        else False
    )

    sisdr_delta = _mean([r["sisdrDelta"] for r in readings])
    reference_samples = len(manifest["entries"])
    cross_recording = bool(manifest["crossRecording"])
    threshold = float(criteria["thresholds"]["sisdrDelta"])

    if reference_samples < MIN_REFERENCE_SAMPLES:
        failures.append(
            f"reference-samples-below-minimum: {reference_samples} < "
            f"{MIN_REFERENCE_SAMPLES}"
        )
    if not cross_recording:
        failures.append("not-cross-recording")
    if order_changed:
        failures.append("model-order-changed")
    if sisdr_delta is not None and abs(sisdr_delta) > threshold:
        failures.append(
            f"sisdr-delta-over-threshold: {abs(sisdr_delta):.12g} > {threshold:.12g}"
        )
    if len(readings) != reference_samples:
        failures.append(
            f"incomplete-sample-set: {len(readings)} of {reference_samples} scored"
        )

    return {
        "schema": REPORT_SCHEMA,
        "schemaVersion": REPORT_SCHEMA_VERSION,
        "task": "wesep-a4-consumer-dryrun",
        "goalAc": GOAL_AC,
        "runAt": run_at,
        "host": host,
        "hostDetails": {
            "hostname": socket.gethostname(),
            "platform": platform.platform(),
            "machine": platform.machine(),
            "processor": platform.processor() or None,
            "cpuCount": os.cpu_count(),
        },
        "runtimeVersion": runtime_version,
        "modelSha256": model_sha256,
        "checkpointSha256": criteria["checkpointSha256"],
        "onnxMetadata": onnx_metadata,
        "sampleSetId": criteria["sampleSetId"],
        "dryRunSampleSetId": dry_run_sample_set_id(manifest["entries"]),
        "sampleRoot": str(Path(samples_root).resolve()),
        "sampleRootManifestSha256": manifest["sha256"],
        "referenceSamples": reference_samples,
        "crossRecording": cross_recording,
        "referenceCondition": manifest.get("referenceCondition"),
        "referenceModes": _mode_counts(manifest["entries"]),
        "sampleCount": len(readings),
        "samples": readings,
        "sisdrDelta": sisdr_delta,
        "retentionDeltaDb": _mean([r["retentionDeltaDb"] for r in readings]),
        "leakageDeltaDb": _mean([r["leakageDeltaDb"] for r in readings]),
        "orderChanged": order_changed,
        "rankings": {
            "metric": "siSdri",
            "python": metrics.ranking(py_rank_scores),
            "onnx": metrics.ranking(onnx_rank_scores),
        },
        "criteria": {
            "path": str(criteria_path),
            "sampleSetId": criteria["sampleSetId"],
            "lockedAt": criteria.get("lockedAt"),
            "commit": criteria.get("commit"),
            "thresholds": criteria["thresholds"],
        },
        "thresholds": criteria["thresholds"],
        "provenance": manifest.get("source"),
        "overall": {
            "pass": not failures,
            "red": bool(failures),
            "failures": failures,
        },
        "howToReproduce": [
            "export WESEP_SAMPLES=<private consumer dry-run sample root>",
            "python3 tools/parity/consumer_dryrun.py "
            '--samples "$WESEP_SAMPLES" '
            "--onnx /tmp/wesep-export/model.onnx "
            "--criteria evidence/parity/parity-criteria.json "
            "--out evidence/parity/consumer-dry-run.json",
        ],
    }


def _mode_counts(entries) -> dict:
    counts: dict[str, int] = {}
    for entry in entries:
        counts[entry["referenceMode"]] = counts.get(entry["referenceMode"], 0) + 1
    return dict(sorted(counts.items()))


# ---------------------------------------------------------------------------
# report schema validation
# ---------------------------------------------------------------------------
def validate_report(report: dict) -> None:
    try:
        import jsonschema
    except ImportError as exc:  # pragma: no cover - environment guard
        raise InputError("jsonschema is required to validate the report") from exc
    try:
        jsonschema.validate(instance=report, schema=read_json(REPORT_SCHEMA_PATH))
    except jsonschema.ValidationError as exc:
        location = ".".join(str(part) for part in exc.absolute_path) or "<root>"
        raise InputError(f"report schema violation at {location}: {exc.message}") from exc


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--samples", required=True, help="consumer dry-run sample root")
    parser.add_argument("--onnx", required=True, help="exported model.onnx")
    parser.add_argument("--criteria", required=True, help="pre-registered parity-criteria.json")
    parser.add_argument("--out", required=True, help="consumer-dry-run.json output path")
    parser.add_argument(
        "--host",
        help="host identifier recorded in the report (default: socket hostname)",
    )
    return parser.parse_args(argv)


def execute(args, *, backend_factory=None) -> int:
    criteria = load_criteria(args.criteria)
    manifest = load_sample_root(args.samples)

    if manifest["criteriaSampleSetId"] != criteria["sampleSetId"]:
        raise InputError(
            "sample root is not bound to this criteria: "
            f"manifest {manifest['criteriaSampleSetId']} vs criteria "
            f"{criteria['sampleSetId']}"
        )

    onnx_path = Path(args.onnx)
    if not onnx_path.is_file():
        raise InputError(f"ONNX model not found at {onnx_path}")
    model_sha256 = sha256_file(onnx_path)
    if model_sha256 != criteria["onnxSha256"]:
        raise InputError(
            f"ONNX model hash mismatch: {onnx_path} is {model_sha256}, "
            f"criteria pins {criteria['onnxSha256']}"
        )

    onnx_metadata = None
    meta_path = onnx_path.parent / "metadata.json"
    if meta_path.is_file():
        meta = read_json(meta_path)
        onnx_metadata = {
            "sourceRevision": meta.get("sourceRevision"),
            "opset": meta.get("opset"),
            "maxInputSeconds": meta.get("maxInputSeconds"),
            "outputNormalization": meta.get("outputNormalization"),
        }

    backend = (backend_factory or OnnxBackend)(onnx_path)

    readings = []
    sample_errors = []
    metric_failures = []
    for entry in manifest["entries"]:
        try:
            reading, failures = evaluate_sample(entry, backend)
        except Exception as exc:  # one broken sample must not hide the rest
            sample_errors.append(f"{entry['id']}: {type(exc).__name__}: {exc}")
            continue
        readings.append(reading)
        metric_failures.extend(failures)
        print(
            f"consumer-dryrun: {entry['id']} [{entry['referenceMode']}] "
            f"siSdri py={reading['siSdriPy']:+.3f} onnx={reading['siSdriOnnx']:+.3f} "
            f"delta={reading['sisdrDelta']:+.3e} dB",
            flush=True,
        )

    runtime_version = (
        f"python {sys.version.split()[0]}; numpy {np.__version__}; "
        f"onnxruntime {backend.version}"
    )
    report = build_report(
        criteria=criteria,
        manifest=manifest,
        readings=readings,
        sample_errors=sample_errors,
        metric_failures=metric_failures,
        model_sha256=model_sha256,
        onnx_metadata=onnx_metadata,
        host=args.host or socket.gethostname(),
        run_at=utc_now(),
        runtime_version=runtime_version,
        samples_root=args.samples,
        criteria_path=args.criteria,
    )
    validate_report(report)
    write_json_atomic(args.out, report)

    print(
        f"consumer-dryrun: referenceSamples={report['referenceSamples']} "
        f"crossRecording={report['crossRecording']} "
        f"orderChanged={report['orderChanged']} "
        f"sisdrDelta={report['sisdrDelta']} dB"
    )
    print(
        f"consumer-dryrun: overall.pass={report['overall']['pass']} -> {args.out}"
    )
    for failure in report["overall"]["failures"]:
        print(f"consumer-dryrun: RED {failure}", file=sys.stderr)
    return 0 if report["overall"]["pass"] else 1


def main(argv=None, *, backend_factory=None) -> int:
    args = parse_args(argv)
    try:
        return execute(args, backend_factory=backend_factory)
    except InputError as exc:
        print(f"consumer-dryrun: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    sys.exit(main())
