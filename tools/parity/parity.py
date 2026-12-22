#!/usr/bin/env python3
"""Parity tool: Python WeSep inference vs the exported ONNX wrapper.

The comparison is pinned to a *frozen* private sample set and a *pre-registered*
criteria file.  Nothing here may invent a threshold after seeing a result:

* ``evidence/parity/parity-criteria.json`` is committed first and carries
  ``lockedAt`` / ``commit`` / ``sampleSetId`` / ``checkpointSha256`` and the
  waveform-level thresholds;
* this tool refuses to run when the criteria fail their schema, when the
  sample manifest's recomputed ``sampleSetId`` differs from the criteria, or
  when the checkpoint / ONNX metadata identity differs;
* the report is written to ``evidence/parity/parity-report.json`` with four
  buckets (``ref3s`` / ``ref5s`` / ``ref10s`` / ``inputLong``) and an explicit
  per-bucket pass/fail.  A violation is reported as red (exit 1); thresholds
  are never relaxed here.

Reproduce (build-time environment, no network):

    export WESEP_SRC=/path/to/wesep                  # upstream checkout
    export WESEP_MODEL_DIR=/path/to/extracted        # config.yaml + avg_model.pt
    export WESEP_SAMPLES=/private/frozen-samples     # audio never enters the repo
    PYTHONPATH=/path/to/site python3 tools/parity/parity.py \
        --samples "$WESEP_SAMPLES" \
        --onnx /tmp/wesep-export/model.onnx \
        --criteria evidence/parity/parity-criteria.json \
        --out evidence/parity/parity-report.json

The Python side follows ``wesep/cli/extractor.py`` exactly for the pinned
config (kaldi 80-bin fbank of the reference + CMN, then the joint BSRNN/ECAPA
forward) with -- importantly -- ``output_norm=False``: the exported wrapper is
raw, and peak normalization is the consumer's choice.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path

# Thread pinning must happen BEFORE NumPy / torch / OpenBLAS are imported:
# thread count changes float32 byte output (see the repo's shared lessons).
for _thread_var in (
    "OMP_NUM_THREADS",
    "MKL_NUM_THREADS",
    "OPENBLAS_NUM_THREADS",
    "NUMEXPR_NUM_THREADS",
    "VECLIB_MAXIMUM_THREADS",
):
    os.environ.setdefault(_thread_var, "1")

import numpy as np  # noqa: E402  (after thread env)
import soundfile as sf  # noqa: E402

import metrics  # noqa: E402  (same directory)

PACKAGE_DIR = Path(__file__).resolve().parent
CRITERIA_SCHEMA_PATH = PACKAGE_DIR / "criteria.schema.json"
SAMPLE_RATE = 16000
SAMPLE_MANIFEST_NAME = "samples.json"
SAMPLE_SET_SCHEMA = "wesep-parity-samples@1"
REPORT_SCHEMA_VERSION = 1

#: Fields of a sample entry that define its identity.  ``createdAt``,
#: ``generator`` and other provenance metadata are deliberately excluded so
#: rebuilding the same audio yields the same ``sampleSetId``.
SAMPLE_ID_FIELDS = (
    "id",
    "bucket",
    "mixtureSeconds",
    "referenceSeconds",
    "snrDb",
    "mixtureSha256",
    "referenceSha256",
    "targetSha256",
    "interfererSha256",
)


class CriteriaError(ValueError):
    """Pre-registered criteria are missing / malformed / inconsistent."""


class SamplesError(ValueError):
    """The frozen sample manifest is missing, tampered or inconsistent."""


# ---------------------------------------------------------------------------
# small IO helpers
# ---------------------------------------------------------------------------
def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path) -> dict:
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
    except FileNotFoundError as exc:
        raise FileNotFoundError(f"{path} does not exist") from exc
    if not isinstance(data, dict):
        raise ValueError(f"{path} is not a JSON object")
    return data


def write_json_atomic(path, data) -> None:
    path = Path(path)
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def git_head(repo_root) -> str:
    out = subprocess.check_output(
        ["git", "-C", str(repo_root), "rev-parse", "HEAD"], text=True
    ).strip()
    if len(out) != 40:
        raise ValueError(f"git rev-parse HEAD returned {out!r}")
    return out


# ---------------------------------------------------------------------------
# pre-registered criteria
# ---------------------------------------------------------------------------
def validate_criteria(criteria: dict) -> dict:
    """Validate against the committed schema; raise :class:`CriteriaError`."""
    try:
        import jsonschema
    except ImportError as exc:  # pragma: no cover - environment guard
        raise CriteriaError("jsonschema is required to validate criteria") from exc

    schema = read_json(CRITERIA_SCHEMA_PATH)
    try:
        jsonschema.validate(instance=criteria, schema=schema)
    except jsonschema.ValidationError as exc:
        location = ".".join(str(p) for p in exc.absolute_path) or "<root>"
        raise CriteriaError(f"criteria schema violation at {location}: {exc.message}") from exc

    thresholds = criteria["thresholds"]
    for name in ("maxAbsDiff", "meanAbsDiff", "sisdrDelta"):
        value = thresholds[name]
        if not isinstance(value, (int, float)) or isinstance(value, bool) or value <= 0:
            raise CriteriaError(f"threshold {name} must be a positive number, got {value!r}")
    declared = criteria.get("buckets")
    if declared is not None and list(declared) != list(metrics.BUCKETS):
        raise CriteriaError(
            f"criteria buckets must be {list(metrics.BUCKETS)}, got {declared!r}"
        )
    return criteria


def load_criteria(path) -> dict:
    criteria = read_json(path)
    return validate_criteria(criteria)


# ---------------------------------------------------------------------------
# frozen sample manifest
# ---------------------------------------------------------------------------
def canonical_sample_set_id(entries) -> str:
    """SHA-256 of the identity fields of all samples (order-independent)."""
    canonical = []
    for entry in sorted(entries, key=lambda e: str(e["id"])):
        canonical.append({field: entry[field] for field in SAMPLE_ID_FIELDS})
    blob = json.dumps(canonical, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(blob.encode("utf-8")).hexdigest()


def _check_entry(entry: dict, root: Path, verify_hashes: bool) -> None:
    for field in SAMPLE_ID_FIELDS + ("mixture", "reference", "target", "interferer"):
        if field not in entry:
            raise SamplesError(f"sample {entry.get('id')!r} is missing {field!r}")
    for field in ("mixture", "reference", "target", "interferer"):
        rel = entry[field]
        if Path(rel).is_absolute() or ".." in Path(rel).parts:
            raise SamplesError(f"sample {entry['id']!r}: {field} must be a relative path")
        path = root / rel
        if not path.is_file():
            raise SamplesError(f"sample {entry['id']!r}: missing {field} file {path}")
        if verify_hashes:
            actual = sha256_file(path)
            expected = entry[f"{field}Sha256"]
            if actual != expected:
                raise SamplesError(
                    f"sample {entry['id']!r}: {field} hash mismatch "
                    f"({actual} != {expected})"
                )
    if entry["bucket"] not in metrics.BUCKETS:
        raise SamplesError(f"sample {entry['id']!r}: unknown bucket {entry['bucket']!r}")
    if entry["mixtureSeconds"] <= 0 or entry["referenceSeconds"] <= 0:
        raise SamplesError(f"sample {entry['id']!r}: non-positive duration")
    if entry["bucket"] == "inputLong":
        if entry["mixtureSeconds"] < 50.0:
            raise SamplesError(
                f"sample {entry['id']!r}: inputLong must be a long input "
                f"(>=50 s), got {entry['mixtureSeconds']}"
            )
    else:
        expected = {"ref3s": 3.0, "ref5s": 5.0, "ref10s": 10.0}[entry["bucket"]]
        if abs(float(entry["referenceSeconds"]) - expected) > 1e-6:
            raise SamplesError(
                f"sample {entry['id']!r}: bucket {entry['bucket']} requires a "
                f"{expected} s reference, got {entry['referenceSeconds']}"
            )


def load_samples(root, verify_hashes: bool = True) -> dict:
    """Load and freeze-check ``<root>/samples.json``.

    The recomputed ``sampleSetId`` must equal the value stored in the manifest;
    all four buckets must be present with at least one sample each.
    """
    root = Path(root)
    manifest_path = root / SAMPLE_MANIFEST_NAME
    manifest = read_json(manifest_path)
    if manifest.get("schema") != SAMPLE_SET_SCHEMA:
        raise SamplesError(
            f"sample manifest schema must be {SAMPLE_SET_SCHEMA!r}, "
            f"got {manifest.get('schema')!r}"
        )
    samples = manifest.get("samples")
    if not isinstance(samples, list) or not samples:
        raise SamplesError("sample manifest has no samples")

    ids = set()
    for entry in samples:
        if entry.get("id") in ids:
            raise SamplesError(f"duplicate sample id {entry.get('id')!r}")
        ids.add(entry.get("id"))
        _check_entry(entry, root, verify_hashes)

    recomputed = canonical_sample_set_id(samples)
    declared = manifest.get("sampleSetId")
    if recomputed != declared:
        raise SamplesError(
            f"sampleSetId mismatch: manifest says {declared}, recomputed {recomputed}"
        )

    for bucket in metrics.BUCKETS:
        if not any(s["bucket"] == bucket for s in samples):
            raise SamplesError(f"sample set has no {bucket} samples")

    manifest["path"] = str(manifest_path)
    manifest["sha256"] = sha256_file(manifest_path)
    return manifest


# ---------------------------------------------------------------------------
# model identity
# ---------------------------------------------------------------------------
def load_onnx_metadata(onnx_path) -> dict:
    onnx_path = Path(onnx_path)
    meta_path = onnx_path.parent / "metadata.json"
    if not meta_path.is_file():
        raise FileNotFoundError(f"{meta_path} does not exist (export metadata)")
    meta = read_json(meta_path)
    for field in ("checkpointSha256", "inputNames", "outputName", "sampleRate"):
        if field not in meta:
            raise ValueError(f"{meta_path} is missing {field!r}")
    if meta["sampleRate"] != SAMPLE_RATE:
        raise ValueError(f"metadata sampleRate must be {SAMPLE_RATE}, got {meta['sampleRate']}")
    return meta


def check_identity(criteria: dict, manifest: dict, onnx_meta: dict, checkpoint: Path) -> None:
    """Fail closed on any sample-set / checkpoint identity drift."""
    if criteria["sampleSetId"] != manifest["sampleSetId"]:
        raise CriteriaError(
            "sample-set mismatch: criteria "
            f"{criteria['sampleSetId']} vs manifest {manifest['sampleSetId']}"
        )
    if criteria["checkpointSha256"] != onnx_meta["checkpointSha256"]:
        raise CriteriaError(
            "checkpoint mismatch: criteria "
            f"{criteria['checkpointSha256']} vs ONNX metadata "
            f"{onnx_meta['checkpointSha256']}"
        )
    actual = sha256_file(checkpoint)
    if actual != criteria["checkpointSha256"]:
        raise CriteriaError(
            f"checkpoint file hash mismatch: {checkpoint} is {actual}, "
            f"criteria pin {criteria['checkpointSha256']}"
        )


# ---------------------------------------------------------------------------
# audio
# ---------------------------------------------------------------------------
def read_audio(path, expected_seconds: float | None = None) -> np.ndarray:
    data, rate = sf.read(str(path), dtype="float32", always_2d=False)
    if rate != SAMPLE_RATE:
        raise ValueError(f"{path}: sample rate {rate} != {SAMPLE_RATE}")
    if getattr(data, "ndim", 1) > 1:
        raise ValueError(f"{path}: expected mono audio")
    samples = np.asarray(data, dtype=np.float32).reshape(-1)
    if not np.all(np.isfinite(samples)):
        raise ValueError(f"{path}: non-finite samples")
    if expected_seconds is not None:
        expected = int(round(float(expected_seconds) * SAMPLE_RATE))
        if samples.size != expected:
            raise ValueError(
                f"{path}: {samples.size} samples != {expected} "
                f"({expected_seconds} s at {SAMPLE_RATE} Hz)"
            )
    return samples


# ---------------------------------------------------------------------------
# backends
# ---------------------------------------------------------------------------
class PythonWeSepBackend:
    """Upstream Python WeSep forward, pinned to the exported model's config."""

    name = "python"

    def __init__(self, wesep_src: Path, model_dir: Path, checkpoint: Path):
        import torch
        import yaml

        self.torch = torch
        torch.set_num_threads(1)
        torch.manual_seed(0)

        # The upstream checkout is imported from source, not installed: put it
        # (and the sibling wespeaker checkout) on sys.path *before* importing.
        src = Path(wesep_src).resolve()
        for extra in (src.parent / "wespeaker", src):
            if str(extra) not in sys.path:
                sys.path.insert(0, str(extra))

        # Python 3.12 dropped stdlib distutils and upstream imports
        # ``distutils.util.strtobool``; importing setuptools installs its shim.
        try:
            import distutils.util  # noqa: F401
        except ModuleNotFoundError:
            import setuptools  # noqa: F401

        from wesep.models import get_model
        from wesep.utils.checkpoint import load_pretrained_model

        model_dir = Path(model_dir)
        config = yaml.safe_load((model_dir / "config.yaml").read_text(encoding="utf-8"))
        model_args = dict(config["model_args"]["tse_model"])
        if "spk_model_init" in model_args:
            model_args["spk_model_init"] = False
        self.architecture = str(config.get("model", {}).get("tse_model", "BSRNN"))
        self.model = get_model(self.architecture)(**model_args)
        load_pretrained_model(self.model, str(checkpoint))
        self.model.eval()
        self.threads = int(torch.get_num_threads())

    def extract(self, mixture: np.ndarray, reference: np.ndarray) -> np.ndarray:
        import torchaudio.compliance.kaldi as kaldi

        torch = self.torch
        with torch.no_grad():
            # kaldi.fbank expects (channel, time); the upstream Extractor passes
            # the (1, M) tensor returned by torchaudio.load.  Its output is
            # (frames, 80), so mean(dim=0) is the upstream CMN over time.
            ref = torch.from_numpy(reference[None, :].astype(np.float32))
            feat = kaldi.fbank(
                ref,
                num_mel_bins=80,
                frame_length=25,
                frame_shift=10,
                sample_frequency=SAMPLE_RATE,
            )
            feat = feat - feat.mean(dim=0)
            mix = torch.from_numpy(mixture[None, :].astype(np.float32))
            out = self.model(mix, feat.unsqueeze(0))
            if isinstance(out, (list, tuple)):
                out = out[0]
            arr = out.detach().cpu().numpy().reshape(-1)
        if not np.all(np.isfinite(arr)):
            raise ValueError("Python WeSep produced non-finite output")
        return arr.astype(np.float32, copy=False)


class OnnxBackend:
    """ONNX Runtime execution with the same one-thread pin as the export."""

    name = "onnx"

    def __init__(self, onnx_path: Path, metadata: dict):
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.intra_op_num_threads = 1
        so.inter_op_num_threads = 1
        so.log_severity_level = 3
        self.session = ort.InferenceSession(
            str(onnx_path), so, providers=["CPUExecutionProvider"]
        )
        self.mixture_input = metadata["inputNames"]["mixture"]
        self.reference_input = metadata["inputNames"]["reference"]
        self.output_name = metadata["outputName"]
        self.version = ort.__version__
        self.threads = 1

    def extract(self, mixture: np.ndarray, reference: np.ndarray) -> np.ndarray:
        feeds = {
            self.mixture_input: mixture[None, :].astype(np.float32),
            self.reference_input: reference[None, :].astype(np.float32),
        }
        out = self.session.run([self.output_name], feeds)[0]
        arr = np.asarray(out, dtype=np.float32).reshape(-1)
        if not np.all(np.isfinite(arr)):
            raise ValueError("ONNX Runtime produced non-finite output")
        return arr


# ---------------------------------------------------------------------------
# per-sample reading + report assembly
# ---------------------------------------------------------------------------
def read_sample(py_backend, onnx_backend, root: Path, entry: dict) -> dict:
    mixture = read_audio(root / entry["mixture"], entry["mixtureSeconds"])
    reference = read_audio(root / entry["reference"], entry["referenceSeconds"])
    target = read_audio(root / entry["target"], entry["mixtureSeconds"])
    interferer = read_audio(root / entry["interferer"], entry["mixtureSeconds"])

    py_out = py_backend.extract(mixture, reference)
    onnx_out = onnx_backend.extract(mixture, reference)

    if py_out.size != onnx_out.size:
        raise ValueError(
            f"sample {entry['id']!r}: output length mismatch "
            f"python={py_out.size} onnx={onnx_out.size}"
        )
    diff = metrics.waveform_diff(py_out, onnx_out)

    py_score = metrics.score_estimate(py_out, target, interferer=interferer)
    onnx_score = metrics.score_estimate(onnx_out, target, interferer=interferer)

    return {
        "id": entry["id"],
        "bucket": entry["bucket"],
        "mixtureSeconds": float(entry["mixtureSeconds"]),
        "referenceSeconds": float(entry["referenceSeconds"]),
        "mixtureSha256": entry["mixtureSha256"],
        "referenceSha256": entry["referenceSha256"],
        "outputLength": int(py_out.size),
        "maxAbsDiff": diff["maxAbsDiff"],
        "meanAbsDiff": diff["meanAbsDiff"],
        "sumAbsDiff": diff["sumAbsDiff"],
        "elementCount": diff["elementCount"],
        "siSdrPy": py_score["siSdrDb"],
        "siSdrOnnx": onnx_score["siSdrDb"],
        "sisdrDelta": round(onnx_score["siSdrDb"] - py_score["siSdrDb"], 6),
        "targetRetentionPy": py_score["targetRetentionDb"],
        "targetRetentionOnnx": onnx_score["targetRetentionDb"],
        "interferenceLeakagePy": py_score["interferenceLeakageDb"],
        "interferenceLeakageOnnx": onnx_score["interferenceLeakageDb"],
    }


def build_report(
    *,
    criteria: dict,
    manifest: dict,
    sample_readings,
    onnx_metadata: dict,
    onnx_sha256: str,
    runtime: dict,
    commit: str,
    generated_at: str,
    criteria_path: str,
    samples_root: str,
) -> dict:
    """Assemble the four-bucket report from per-sample readings (pure)."""
    thresholds = criteria["thresholds"]
    buckets = {}
    overall_failures = []
    for bucket in metrics.BUCKETS:
        readings = [r for r in sample_readings if r["bucket"] == bucket]
        aggregate = metrics.aggregate_bucket(readings, thresholds)
        bucket_report = {"count": aggregate["count"], **aggregate}
        if bucket == "inputLong" and readings:
            seconds = [float(r["mixtureSeconds"]) for r in readings]
            bucket_report["lengthHistogram"] = metrics.length_histogram(seconds)
            bucket_report["maxInputSeconds"] = float(max(seconds))
            bucket_report["minInputSeconds"] = float(min(seconds))
        buckets[bucket] = bucket_report
        if not aggregate["pass"]:
            overall_failures.extend(f"{bucket}: {f}" for f in aggregate["failures"])

    if any(buckets[b]["count"] == 0 for b in metrics.BUCKETS):
        overall_failures.append("missing-bucket")

    return {
        "schemaVersion": REPORT_SCHEMA_VERSION,
        "task": "wesep-a2-parity-thresholds",
        "generatedAt": generated_at,
        "commit": commit,
        "sampleSetId": manifest["sampleSetId"],
        "sampleSetManifestSha256": manifest["sha256"],
        "samplesRoot": samples_root,
        "checkpointSha256": criteria["checkpointSha256"],
        "onnxSha256": onnx_sha256,
        "onnxMetadata": {
            "sourceRevision": onnx_metadata.get("sourceRevision"),
            "opset": onnx_metadata.get("opset"),
            "maxInputSeconds": onnx_metadata.get("maxInputSeconds"),
            "outputNormalization": onnx_metadata.get("outputNormalization"),
            "inputNames": onnx_metadata["inputNames"],
            "outputName": onnx_metadata["outputName"],
        },
        "runtime": runtime,
        "criteria": {
            "path": criteria_path,
            "lockedAt": criteria["lockedAt"],
            "commit": criteria["commit"],
            "thresholds": thresholds,
        },
        "thresholds": thresholds,
        "buckets": buckets,
        "samples": sample_readings,
        "overall": {
            "pass": not overall_failures,
            "failures": overall_failures,
            "red": bool(overall_failures),
        },
        "howToReproduce": [
            "export WESEP_SRC=<upstream wesep checkout>",
            "export WESEP_MODEL_DIR=<dir with config.yaml + avg_model.pt>",
            "export WESEP_SAMPLES=<private frozen sample root>",
            "python3 tools/parity/parity.py --samples \"$WESEP_SAMPLES\" "
            "--onnx /tmp/wesep-export/model.onnx "
            "--criteria evidence/parity/parity-criteria.json "
            "--out evidence/parity/parity-report.json",
        ],
    }


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------
def _env_path(name: str) -> Path | None:
    value = os.environ.get(name)
    return Path(value) if value else None


def resolve_python_environment(args) -> tuple[Path, Path, Path]:
    wesep_src = Path(args.wesep_src) if args.wesep_src else _env_path("WESEP_SRC")
    if wesep_src is None:
        raise SystemExit(
            "parity: --wesep-src or $WESEP_SRC is required for the Python backend"
        )
    if not (wesep_src / "wesep").is_dir():
        raise SystemExit(f"parity: {wesep_src} does not contain the wesep package")
    model_dir = Path(args.model_dir) if args.model_dir else _env_path("WESEP_MODEL_DIR")
    if model_dir is None:
        raise SystemExit(
            "parity: --model-dir or $WESEP_MODEL_DIR (config.yaml + avg_model.pt) is required"
        )
    checkpoint = Path(args.checkpoint) if args.checkpoint else model_dir / "avg_model.pt"
    if not checkpoint.is_file():
        raise SystemExit(f"parity: checkpoint not found at {checkpoint}")
    return wesep_src, model_dir, checkpoint


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--samples", required=False, help="frozen sample-set root (with samples.json)")
    parser.add_argument("--onnx", required=False, help="exported model.onnx")
    parser.add_argument("--criteria", required=False, help="pre-registered parity-criteria.json")
    parser.add_argument("--out", required=False, help="parity-report.json output path")
    parser.add_argument("--wesep-src", help="upstream wesep checkout (default $WESEP_SRC)")
    parser.add_argument("--model-dir", help="dir with config.yaml + avg_model.pt (default $WESEP_MODEL_DIR)")
    parser.add_argument("--checkpoint", help="override checkpoint path")
    parser.add_argument("--commit", help="git commit to record (default: HEAD)")
    parser.add_argument(
        "--validate-only",
        action="store_true",
        help="validate criteria / samples / model identity and exit without inference",
    )
    parser.add_argument(
        "--skip-sample-hash-check",
        action="store_true",
        help="do not re-verify per-file sample hashes (not used by the committed run)",
    )
    parser.add_argument(
        "--graph",
        choices=["frontend", "encoder", "separator"],
        help="run one split-graph boundary parity case (A3 fallback ladder) "
             "instead of whole-model parity",
    )
    parser.add_argument(
        "--split-dir",
        default=os.environ.get("WESEP_SPLIT_DIR", "/tmp/wesep-export-split"),
        help="split export dir produced by 'export_wesep_onnx.py --mode split'",
    )
    return parser.parse_args(argv)


def _run_graph_parity(args) -> int:
    """Delegate one split-graph boundary case to the A3 checker.

    Whole-model parity is this tool's job; per-boundary parity lives with the
    export fallback tooling (task wesep-a3-export-fallback), which owns the
    split graphs and the pre-registered per-stage thresholds.  This mode is a
    thin, additive entry point so the AC can name one tool for both.
    """
    export_dir = Path(__file__).resolve().parents[1] / "export"
    if str(export_dir) not in sys.path:
        sys.path.insert(0, str(export_dir))
    import export_backbone_check as backbone

    checkpoint = args.checkpoint
    if not checkpoint and args.model_dir:
        checkpoint = str(Path(args.model_dir) / "avg_model.pt")
    if not checkpoint:
        checkpoint = os.environ.get("WESEP_CHECKPOINT")
    source_dir = args.wesep_src or os.environ.get("WESEP_SRC")
    criteria = args.criteria or str(
        Path(__file__).resolve().parents[2]
        / "evidence" / "parity" / "graph-parity-criteria.json")

    argv = ["--graph", args.graph, "--split-dir", args.split_dir,
            "--criteria", criteria]
    if args.samples:
        argv += ["--samples", args.samples]
    if checkpoint:
        argv += ["--checkpoint", checkpoint]
    if source_dir:
        argv += ["--source-dir", source_dir]
    return backbone.main(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    if args.graph:
        return _run_graph_parity(args)
    missing = [
        flag
        for flag, value in (
            ("--samples", args.samples),
            ("--onnx", args.onnx),
            ("--criteria", args.criteria),
            ("--out", args.out),
        )
        if not value
    ]
    if missing:
        print(f"parity: missing required option(s): {', '.join(missing)}", file=sys.stderr)
        return 2

    try:
        criteria = load_criteria(args.criteria)
        manifest = load_samples(args.samples, verify_hashes=not args.skip_sample_hash_check)
        onnx_meta = load_onnx_metadata(args.onnx)
        wesep_src, model_dir, checkpoint = resolve_python_environment(args)
        check_identity(criteria, manifest, onnx_meta, checkpoint)
    except (CriteriaError, SamplesError, FileNotFoundError, ValueError) as exc:
        print(f"parity: {exc}", file=sys.stderr)
        return 2

    if args.validate_only:
        print(
            "parity: inputs valid — "
            f"sampleSetId={manifest['sampleSetId'][:12]}… "
            f"checkpoint={criteria['checkpointSha256'][:12]}… "
            f"buckets={ {b: sum(1 for s in manifest['samples'] if s['bucket'] == b) for b in metrics.BUCKETS} }"
        )
        return 0

    try:
        commit = args.commit or git_head(Path.cwd())
    except (subprocess.CalledProcessError, ValueError) as exc:
        print(f"parity: cannot resolve git commit: {exc}", file=sys.stderr)
        return 2

    try:
        py_backend = PythonWeSepBackend(wesep_src, model_dir, checkpoint)
        onnx_backend = OnnxBackend(Path(args.onnx), onnx_meta)
    except Exception as exc:  # heavy deps / checkpoint load: report, do not mask
        print(f"parity: backend initialisation failed: {type(exc).__name__}: {exc}", file=sys.stderr)
        return 2

    readings = []
    errors = []
    for entry in sorted(manifest["samples"], key=lambda e: e["id"]):
        try:
            reading = read_sample(py_backend, onnx_backend, Path(args.samples), entry)
        except Exception as exc:  # one broken sample must not hide the rest
            errors.append(f"{entry['id']}: {type(exc).__name__}: {exc}")
            continue
        readings.append(reading)
        print(
            f"parity: {entry['id']} [{entry['bucket']}] "
            f"maxAbsDiff={reading['maxAbsDiff']:.3e} "
            f"meanAbsDiff={reading['meanAbsDiff']:.3e} "
            f"sisdrDelta={reading['sisdrDelta']:+.3e} dB",
            flush=True,
        )

    runtime = {
        "python": sys.version.split()[0],
        "numpy": np.__version__,
        "torch": getattr(py_backend.torch, "__version__", "unknown"),
        "torchThreads": int(py_backend.threads),
        "onnxruntime": onnx_backend.version,
        "onnxThreads": int(onnx_backend.threads),
        "device": "cpu",
        "architecture": py_backend.architecture,
        "sampleRate": SAMPLE_RATE,
    }

    report = build_report(
        criteria=criteria,
        manifest=manifest,
        sample_readings=readings,
        onnx_metadata=onnx_meta,
        onnx_sha256=sha256_file(args.onnx),
        runtime=runtime,
        commit=commit,
        generated_at=utc_now(),
        criteria_path=str(args.criteria),
        samples_root=str(Path(args.samples).resolve()),
    )
    if errors:
        report["sampleErrors"] = errors
        report["overall"]["pass"] = False
        report["overall"]["red"] = True
        report["overall"]["failures"].extend(f"sample-error: {e}" for e in errors)

    write_json_atomic(args.out, report)
    summary = ", ".join(
        f"{b}:n={report['buckets'][b]['count']},max={report['buckets'][b]['maxAbsDiff']}"
        for b in metrics.BUCKETS
    )
    print(f"parity: {summary}")
    print(f"parity: overall.pass={report['overall']['pass']} -> {args.out}")
    for failure in report["overall"]["failures"]:
        print(f"parity: RED {failure}", file=sys.stderr)
    return 0 if report["overall"]["pass"] else 1


if __name__ == "__main__":
    sys.exit(main())
