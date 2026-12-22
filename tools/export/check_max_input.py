#!/usr/bin/env python3
"""Measure the real supported input length of an exported WeSep ONNX wrapper.

This is the *measurement* step that follows ``export_wesep_onnx.py``.  It runs
the exported graph on a synthetic mixture of the requested length (``--seconds``)
with a fixed 5 s reference, checks that the output is finite and has exactly the
mixture length, and records the measured inference latency and peak RSS.

It then:

* updates ``metadata.json`` next to the ONNX file so ``maxInputSeconds`` is the
  measured limit and ``degraded`` is true exactly when that limit is below the
  target (60 s) — never a hard-written 60;
* merges the reading into ``evidence/model/export-run.json`` (repo-relative,
  committed) so the numbers are reproducible from the recorded commands.

The 60 s case is the contract boundary: Voice Input caps segments at 60 s.
If it does not actually run, the honest outcome is ``degraded: true`` with the
measured limit, not a claimed 60.
"""

from __future__ import annotations

import argparse
import json
import os
import resource
import sys
import time
from pathlib import Path

import numpy as np

from export_wesep_onnx import (
    TARGET_MAX_INPUT_SECONDS,
    apply_measurement,
    load_metadata,
    read_json,
    resolve_metadata_path,
    sha256_file,
    validate_metadata,
    write_json_atomic,
)

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
DEFAULT_EVIDENCE = REPO_ROOT / "evidence" / "model" / "export-run.json"
SAMPLE_RATE = 16000
REFERENCE_SECONDS = 5.0


def _peak_rss_bytes() -> int:
    # ru_maxrss is KiB on Linux
    return int(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss) * 1024


def run_case(onnx_path: Path, seconds: float, threads: int, seed: int = 20261222):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = threads
    options.inter_op_num_threads = 1
    options.graph_optimization_level = ort.GraphOptimizationLevel.ORT_ENABLE_ALL

    t0 = time.perf_counter()
    session = ort.InferenceSession(str(onnx_path), options,
                                   providers=["CPUExecutionProvider"])
    session_init = time.perf_counter() - t0

    rng = np.random.RandomState(seed)
    mix = (rng.randn(1, int(SAMPLE_RATE * seconds)) * 0.05).astype(np.float32)
    ref = (rng.randn(1, int(SAMPLE_RATE * REFERENCE_SECONDS)) * 0.05).astype(np.float32)

    t0 = time.perf_counter()
    out = session.run(["target"], {"mixture": mix, "reference": ref})[0]
    inference = time.perf_counter() - t0

    expected = mix.shape[1]
    ok = True
    problems = []
    if tuple(out.shape) != (1, expected):
        ok = False
        problems.append("output shape %s != (1, %d)" % (tuple(out.shape), expected))
    if not np.isfinite(out).all():
        ok = False
        problems.append("output contains non-finite values")
    max_abs = float(np.max(np.abs(out))) if out.size else 0.0
    rms = float(np.sqrt(np.mean(out.astype(np.float64) ** 2))) if out.size else 0.0
    return {
        "seconds": seconds,
        "status": "ok" if ok else "error",
        "problems": problems,
        "outputSamples": int(out.shape[1]) if out.ndim == 2 else None,
        "outputMaxAbs": max_abs,
        "outputRms": rms,
        "inferenceSeconds": round(inference, 3),
        "sessionInitSeconds": round(session_init, 3),
        "peakRssBytes": _peak_rss_bytes(),
    }


def update_metadata(metadata_path: Path, case: dict) -> dict:
    meta = load_metadata(metadata_path)
    supported = int(meta.get("supportedSeconds") or 0)
    if case["status"] == "ok":
        supported = max(supported, int(round(case["seconds"])))
    if supported > 0:
        meta = apply_measurement(meta, supported)
    else:
        meta["measurementStatus"] = "measured-unsupported"
        meta["degraded"] = True
    meta["lastMeasurement"] = case
    validate_metadata(meta)
    write_json_atomic(metadata_path, meta)
    return meta


def merge_evidence(evidence_path: Path, onnx_path: Path, meta: dict, case: dict,
                   threads: int) -> dict:
    evidence = {}
    if evidence_path.is_file():
        try:
            evidence = read_json(evidence_path)
        except Exception:
            evidence = {}
    cases = {c["seconds"]: c for c in evidence.get("cases", [])}
    # drop legacy entries whose shape did not carry a full reading
    cases = {k: v for k, v in cases.items() if isinstance(v, dict) and "seconds" in v}
    cases[case["seconds"]] = case
    ordered = [cases[k] for k in sorted(cases)]

    ok_seconds = [c["seconds"] for c in ordered if c.get("status") == "ok"]
    supported = max(ok_seconds) if ok_seconds else None
    target = int(meta.get("targetMaxInputSeconds", TARGET_MAX_INPUT_SECONDS))
    degraded = supported is None or supported < target

    evidence = {
        "schemaVersion": 1,
        "task": "wesep-a1-export-wrapper",
        "onnx": {
            "path": str(onnx_path.resolve()),
            "sha256": meta["onnxSha256"],
            "bytes": int(meta["onnxBytes"]),
        },
        "checkpointSha256": meta["checkpointSha256"],
        "sourceRevision": meta["sourceRevision"],
        "targetMaxInputSeconds": target,
        "supportedSeconds": supported,
        "degraded": degraded,
        "measurementStatus": meta.get("measurementStatus"),
        "host": {
            "device": "cpu",
            "threads": threads,
            "python": sys.version.split()[0],
            "onnxruntime": _ort_version(),
            "numpy": np.__version__,
            "peakRssSource": "resource.getrusage(RUSAGE_SELF).ru_maxrss (process high-water)",
        },
        "cases": ordered,
        "howToReproduce": [
            "python3 tools/export/export_wesep_onnx.py --checkpoint \"$WESEP_CHECKPOINT\" --out /tmp/wesep-export",
            "python3 tools/export/check_max_input.py --onnx /tmp/wesep-export/model.onnx --seconds 60",
            "python3 tools/export/check_max_input.py --onnx /tmp/wesep-export/model.onnx --seconds 20",
        ],
        "note": (
            "Latency/RSS are measured on synthetic 16 kHz input with a 5 s "
            "reference, CPUExecutionProvider; peak RSS is the whole process "
            "high-water mark for that single-case invocation."
        ),
    }
    evidence_path.parent.mkdir(parents=True, exist_ok=True)
    write_json_atomic(evidence_path, evidence)
    return evidence


def _ort_version() -> str:
    try:
        import onnxruntime

        return onnxruntime.__version__
    except Exception:  # pragma: no cover
        return "unavailable"


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--onnx", required=True, help="path to exported model.onnx")
    ap.add_argument("--seconds", type=float, action="append", required=True,
                    help="mixture length to run (repeatable)")
    ap.add_argument("--threads", type=int, default=1,
                    help="ORT intra-op threads (default 1, recorded)")
    ap.add_argument("--out", default=str(DEFAULT_EVIDENCE),
                    help="evidence JSON to update (default: repo evidence/model/export-run.json)")
    ap.add_argument("--no-update-metadata", action="store_true")
    args = ap.parse_args(argv)

    onnx_path = Path(args.onnx).resolve()
    if not onnx_path.is_file():
        print("CAUSE=onnx-missing — %s" % onnx_path, file=sys.stderr)
        return 1
    metadata_path = resolve_metadata_path(onnx_path.parent)

    rc = 0
    last_meta = None
    for seconds in args.seconds:
        try:
            case = run_case(onnx_path, float(seconds), args.threads)
        except Exception as exc:  # record an honest unsupported result
            case = {
                "seconds": float(seconds),
                "status": "error",
                "problems": ["%s: %s" % (type(exc).__name__, exc)],
                "inferenceSeconds": None,
                "peakRssBytes": _peak_rss_bytes(),
            }
        if case["status"] != "ok":
            rc = 1
        if metadata_path.is_file() and not args.no_update_metadata:
            last_meta = update_metadata(metadata_path, case)
        else:
            last_meta = last_meta or {
                "onnxSha256": sha256_file(onnx_path),
                "onnxBytes": os.path.getsize(onnx_path),
                "checkpointSha256": "unknown",
                "sourceRevision": "unknown",
            }
        evidence = merge_evidence(Path(args.out), onnx_path, last_meta, case, args.threads)
        print(json.dumps({
            "seconds": case["seconds"],
            "status": case["status"],
            "outputSamples": case.get("outputSamples"),
            "inferenceSeconds": case.get("inferenceSeconds"),
            "peakRssMiB": round(case.get("peakRssBytes", 0) / 1048576.0, 1),
            "problems": case.get("problems", []),
            "supportedSeconds": evidence.get("supportedSeconds"),
            "degraded": evidence.get("degraded"),
        }, indent=2))
    return rc


if __name__ == "__main__":
    raise SystemExit(main())
