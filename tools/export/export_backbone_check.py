#!/usr/bin/env python3
"""Check the export fallback ladder and each split-graph boundary.

Two jobs, both about *evidence a reviewer can reproduce*:

1. ``--fallback-report evidence/parity/export-fallback.json``
   Validate the recorded ladder (see ``fallback.py``): every level's attempt
   and conclusion, a decision that follows from those attempts, and -- when the
   decision is ``split`` -- a parity result for every graph boundary.

2. ``--graph <stage> --samples DIR --criteria FILE``
   Run one boundary parity case: feed the stage's ONNX graph and the equivalent
   PyTorch stage the same inputs and compare the boundary tensors against
   pre-registered per-stage thresholds.  Stages: ``frontend``, ``encoder``,
   ``separator``.

``--run-ladder`` regenerates the whole report from a real export attempt:
it tries the naive full graph first (which fails on upstream ops), then the
multi-graph split, checks every boundary, and writes the report.  Run it with a
build-time Python environment (torch/torchaudio/onnx/onnxruntime) as documented
in ``tools/export/requirements.txt``.

Exit codes: 0 = checked/passed, 1 = failed, 2 = bad usage.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

SCRIPT_DIR = Path(__file__).resolve().parent
REPO_ROOT = SCRIPT_DIR.parents[1]
if str(SCRIPT_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPT_DIR))

import fallback  # noqa: E402  (same directory)

STAGES = ("frontend", "encoder", "separator")
DEFAULT_SPLIT_DIR = "/tmp/wesep-export-split"
DEFAULT_GRAPH_CRITERIA = REPO_ROOT / "evidence" / "parity" / "graph-parity-criteria.json"

#: Pre-registered per-stage thresholds, mirrored in graph-parity-criteria.json.
#: The frontend boundary is a log-mel tensor, so its float32 noise floor is
#: larger than a waveform's; the waveform boundaries are held to a2's 1e-4/1e-6.
DEFAULT_THRESHOLDS = {
    "frontend": {"maxAbsDiff": 1e-3, "meanAbsDiff": 1e-5},
    "encoder": {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-5},
    "separator": {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-6},
}

FIXTURE = {
    "id": "wesep-split-parity-speechlike@1",
    "seed": 20261222,
    "mixtureSeconds": 2.0,
    "referenceSeconds": 4.0,
    "sampleRate": 16000,
    "generator": (
        "deterministic pseudo-speech: fixed sinusoid bank (120/240/360/800/"
        "1250/2400 Hz) + 3.1 Hz syllabic envelope + seeded 0.01 white noise, "
        "peaked to 0.12; mixture and reference use separate seeds"
    ),
}


# ---------------------------------------------------------------------------
# report check
# ---------------------------------------------------------------------------
def check_report(report_path, *, split_dir=None, require_artifacts=False) -> dict:
    report = fallback.load_report(report_path)
    errors = list(fallback.validate_report(report))

    split_level = next((a for a in report.get("levels", [])
                        if a.get("level") == "split"), None)
    if require_artifacts and split_level and split_level.get("status") == "ok":
        base = Path(split_dir or DEFAULT_SPLIT_DIR)
        for g in split_level.get("graphs", []):
            path = base / g.get("file", "")
            if not path.is_file():
                errors.append("missing split graph %s" % path)
                continue
            import hashlib
            h = hashlib.sha256()
            with open(path, "rb") as fh:
                for chunk in iter(lambda: fh.read(1 << 20), b""):
                    h.update(chunk)
            if h.hexdigest() != g.get("sha256"):
                errors.append("split graph %s sha256 mismatch" % path)

    result = {
        "report": str(report_path),
        "decision": report.get("decision"),
        "levels": [{"level": a.get("level"), "status": a.get("status")}
                   for a in report.get("levels", [])],
        "unsupportedOps": report.get("unsupportedOps", []),
        "boundaries": [
            {"stage": b.get("stage"), "status": b.get("status"),
             "maxAbsDiff": b.get("maxAbsDiff"),
             "meanAbsDiff": b.get("meanAbsDiff")}
            for a in report.get("levels", []) if a.get("level") == "split"
            for b in (a.get("artifacts") or {}).get("boundaries", [])
        ],
        "ok": not errors,
        "errors": errors,
    }
    return result


# ---------------------------------------------------------------------------
# boundary parity
# ---------------------------------------------------------------------------
def _fixture(seed, mixture_seconds, reference_seconds):
    import numpy as np

    def speechlike(n, s):
        rng = np.random.default_rng(s)
        t = np.arange(n) / FIXTURE["sampleRate"]
        sig = np.zeros(n)
        for freq, amp in ((120, 1.0), (240, 0.6), (360, 0.4),
                          (800, 0.25), (1250, 0.15), (2400, 0.08)):
            sig += amp * np.sin(2 * np.pi * freq * t + rng.uniform(0, 2 * np.pi))
        env = 0.55 + 0.45 * np.sin(2 * np.pi * 3.1 * t + rng.uniform(0, 2 * np.pi)) ** 2
        sig = sig * env + rng.normal(0, 0.01, n)
        sig = 0.12 * sig / np.max(np.abs(sig))
        return sig.astype(np.float32)[None, :]

    return (speechlike(int(16000 * mixture_seconds), seed),
            speechlike(int(16000 * reference_seconds), seed + 1))


def load_inputs(samples_dir, *, mixture_seconds, reference_seconds):
    """Return ``(mixture, reference, provenance)``.

    A ``--samples`` directory may provide frozen ``mixture.npy`` /
    ``reference.npy`` (shape ``[1,N]``, 16 kHz float32).  When those files are
    absent the deterministic generator recorded in ``FIXTURE`` is used, so the
    parity case is still reproducible without shipping private audio.
    """
    import numpy as np

    if samples_dir:
        base = Path(samples_dir)
        mix_p, ref_p = base / "mixture.npy", base / "reference.npy"
        if mix_p.is_file() and ref_p.is_file():
            mix = np.load(mix_p).astype(np.float32)
            ref = np.load(ref_p).astype(np.float32)
            if mix.ndim == 1:
                mix = mix[None, :]
            if ref.ndim == 1:
                ref = ref[None, :]
            return mix, ref, {"kind": "samples", "dir": str(base)}
    mix, ref = _fixture(FIXTURE["seed"], mixture_seconds, reference_seconds)
    return mix, ref, {"kind": "deterministic-synthetic", **FIXTURE}


def _display_path(path) -> str:
    """Repo-relative when the path lives in the repo (evidence must not pin a worktree)."""
    try:
        return str(Path(path).resolve().relative_to(REPO_ROOT))
    except Exception:
        return str(path)


def resolve_thresholds(criteria_path):
    """Return ``(per_stage_thresholds, source_path)``.

    A pre-registered criteria file may carry a ``graphThresholds`` section with
    one entry per stage.  If it does not (e.g. the waveform-level
    ``parity-criteria.json``), the a3 graph criteria next to the repo is used
    instead and its path is reported, so a reader can see exactly which
    thresholds judged the run.
    """
    def graph_section(path):
        try:
            with open(path, "r", encoding="utf-8") as fh:
                data = json.load(fh)
        except FileNotFoundError:
            return None
        if not isinstance(data, dict):
            return None
        section = data.get("graphThresholds")
        return section if isinstance(section, dict) and section else None

    if criteria_path:
        section = graph_section(criteria_path)
        if section:
            return section, _display_path(criteria_path)
    section = graph_section(DEFAULT_GRAPH_CRITERIA)
    if section:
        return section, _display_path(DEFAULT_GRAPH_CRITERIA)
    return dict(DEFAULT_THRESHOLDS), "builtin-defaults"


def _load_reference(checkpoint, source_dir):
    """Build the PyTorch reference model and its exportable boundary ops."""
    import export_wesep_onnx as E
    import torch
    import yaml

    checkpoint = str(Path(checkpoint).resolve())
    if Path(checkpoint).is_dir():
        checkpoint = str((Path(checkpoint) / "avg_model.pt").resolve())
    cfg_path = Path(checkpoint).parent / "config.yaml"
    if not Path(checkpoint).is_file():
        raise SystemExit("CAUSE=checkpoint-missing — %s" % checkpoint)
    if not cfg_path.is_file():
        raise SystemExit("CAUSE=config-missing — expected %s" % cfg_path)
    cfg = yaml.safe_load(open(cfg_path, "r", encoding="utf-8"))
    model_args = dict(cfg["model_args"]["tse_model"])
    model_args["spk_model_init"] = False
    E._prepare_source(source_dir)
    torch.manual_seed(0)
    return E._build_model(model_args, checkpoint)


def run_boundary(stage, *, split_dir, mixture, reference, model, ops,
                 thresholds) -> dict:
    """Run one boundary parity case against its pre-registered thresholds."""
    import numpy as np
    import onnxruntime as ort
    import torch

    if stage not in STAGES:
        raise SystemExit("unknown stage %r (expected one of %s)"
                         % (stage, ", ".join(STAGES)))
    graph = Path(split_dir) / ("%s.onnx" % stage)
    if not graph.is_file():
        raise SystemExit("CAUSE=split-graph-missing — %s (run --mode split)"
                         % graph)

    with torch.no_grad():
        feats = ops["exportable_fbank"](torch.from_numpy(reference))
        feats = (feats - feats.mean(0)).unsqueeze(0)
        embedding = model._encode(feats)[0]
        target = model._separate(torch.from_numpy(mixture), embedding)

    session = ort.InferenceSession(str(graph), providers=["CPUExecutionProvider"])
    if stage == "frontend":
        feed = {"reference": reference}
        got, want = session.run(None, feed)[0], feats.numpy()
    elif stage == "encoder":
        feed = {"features": feats.numpy()}
        got, want = session.run(None, feed)[0], embedding.numpy()
    else:  # separator
        feed = {"mixture": mixture, "spk_embedding": embedding.numpy()}
        got, want = session.run(None, feed)[0], target.numpy()

    delta = np.abs(np.asarray(got) - np.asarray(want))
    max_abs = float(delta.max()) if delta.size else 0.0
    mean_abs = float(delta.mean()) if delta.size else 0.0
    th = thresholds.get(stage) or thresholds.get("default") or DEFAULT_THRESHOLDS[stage]
    ok = max_abs <= float(th["maxAbsDiff"]) and mean_abs <= float(th["meanAbsDiff"])
    return {
        "stage": stage,
        "status": "ok" if ok else "red",
        "maxAbsDiff": max_abs,
        "meanAbsDiff": mean_abs,
        "thresholds": {"maxAbsDiff": float(th["maxAbsDiff"]),
                       "meanAbsDiff": float(th["meanAbsDiff"])},
        "inputShapes": {"mixture": list(np.shape(mixture)),
                        "reference": list(np.shape(reference))},
        "graph": graph.name,
        "graphSha256": _sha256(graph),
    }


def _sha256(path) -> str:
    import hashlib
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# ladder run
# ---------------------------------------------------------------------------
def attempt_full_naive(checkpoint, source_dir, out_dir) -> dict:
    """Try the unmodified upstream single graph; record the real failure.

    Two probes are recorded because the first failing op stops torch.onnx
    before the next one is reached: (a) the untouched wrapper (kaldi fbank ->
    ``torch.fft.rfft``), (b) the wrapper with the fbank made exportable but the
    upstream ``BSRNN.forward`` (``torch.stft``/``torch.istft``).  Together they
    name every op that blocks the full graph.
    """
    import export_wesep_onnx as E
    import torch
    import torchaudio
    import yaml

    E._prepare_source(source_dir)
    from wesep.models.bsrnn import BSRNN
    from wesep.utils.checkpoint import load_pretrained_model

    checkpoint = str(Path(checkpoint).resolve())
    if Path(checkpoint).is_dir():
        checkpoint = str((Path(checkpoint) / "avg_model.pt").resolve())
    cfg = yaml.safe_load(open(Path(checkpoint).parent / "config.yaml", "r",
                              encoding="utf-8"))
    model_args = dict(cfg["model_args"]["tse_model"])
    model_args["spk_model_init"] = False
    Path(out_dir).mkdir(parents=True, exist_ok=True)

    def load_raw():
        model = BSRNN(**model_args)
        load_pretrained_model(model, checkpoint)
        return model.eval()

    details = []
    ops = set()

    class NaiveFbank(torch.nn.Module):
        def __init__(self, m):
            super().__init__()
            self.model = m

        def forward(self, mixture, reference):
            feats = torchaudio.compliance.kaldi.fbank(
                reference, num_mel_bins=80, dither=0.0,
                sample_frequency=E.SAMPLE_RATE)
            feats = feats - feats.mean(0)
            out = self.model(mixture, feats.unsqueeze(0))
            return out[0] if isinstance(out, (tuple, list)) else out

    try:
        torch.onnx.export(
            NaiveFbank(load_raw()).eval(),
            (torch.zeros(1, 16000), torch.zeros(1, 48000)),
            str(Path(out_dir) / "naive-full.onnx"),
            input_names=["mixture", "reference"], output_names=["target"],
            opset_version=E.OPSET, do_constant_folding=True,
        )
    except Exception as exc:
        ops.update(fallback.classify_unsupported_ops(exc))
        details.append("probe-1 (raw fbank): %s: %s"
                       % (type(exc).__name__, fallback._stringify(exc)[:1000]))

    exportable_fbank = E._torch_ops()["exportable_fbank"]

    class NaiveSeparator(torch.nn.Module):
        """Exportable fbank, but upstream BSRNN.forward (torch.stft/istft)."""

        def __init__(self, m):
            super().__init__()
            self.model = m

        def forward(self, mixture, reference):
            feats = exportable_fbank(reference)
            feats = feats - feats.mean(0)
            out = self.model(mixture, feats.unsqueeze(0))
            return out[0] if isinstance(out, (tuple, list)) else out

    try:
        torch.onnx.export(
            NaiveSeparator(load_raw()).eval(),
            (torch.zeros(1, 16000), torch.zeros(1, 48000)),
            str(Path(out_dir) / "naive-separator.onnx"),
            input_names=["mixture", "reference"], output_names=["target"],
            opset_version=E.OPSET, do_constant_folding=True,
        )
    except Exception as exc:
        ops.update(fallback.classify_unsupported_ops(exc))
        details.append("probe-2 (exportable fbank, upstream BSRNN): %s: %s"
                       % (type(exc).__name__, fallback._stringify(exc)[:1000]))

    if not details:
        return fallback.make_attempt("full", "ok")
    return fallback.make_attempt("full", "failed", unsupported_ops=sorted(ops),
                                 detail="\n".join(details))


def run_ladder(checkpoint, split_out, report_out, *, source_dir=None,
               samples_dir=None, mixture_seconds=2.0,
               reference_seconds=4.0) -> dict:
    """Attempt the ladder for real and write the evidence report."""
    import export_wesep_onnx as E

    attempts = []
    full = attempt_full_naive(checkpoint, source_dir, str(Path(split_out) / "naive"))
    attempts.append(full)

    # Level 2: split.  Export then check every boundary before calling it ok.
    split_meta = E.export_split(
        checkpoint, split_out, source_dir=source_dir,
        target_max_input_seconds=E.TARGET_MAX_INPUT_SECONDS,
    )
    thresholds, criteria_source = resolve_thresholds(str(DEFAULT_GRAPH_CRITERIA))
    mixture, reference, fixture = load_inputs(
        samples_dir, mixture_seconds=mixture_seconds,
        reference_seconds=reference_seconds)
    model, ops = _load_reference(checkpoint, source_dir)
    boundaries = [
        run_boundary(stage, split_dir=split_out, mixture=mixture,
                     reference=reference, model=model, ops=ops,
                     thresholds=thresholds)
        for stage in STAGES
    ]
    graphs = [{"stage": g["stage"], "file": g["file"], "sha256": g["sha256"],
               "bytes": g["bytes"]} for g in split_meta["graphs"]]
    split_ok = all(b["status"] == "ok" for b in boundaries)
    split_artifacts = {
        "graphs": graphs,
        "boundaries": boundaries,
        "criteria": criteria_source,
        "fixture": fixture,
        "splitDir": str(split_out),
    }
    if split_ok:
        attempts.append(fallback.make_attempt(
            "split", "ok", artifacts=split_artifacts))
        attempts.append(fallback.make_attempt(
            "explicit-prepost", "skipped",
            detail="split graph and every boundary passed parity; no further "
                   "degradation needed"))
    else:
        attempts.append(fallback.make_attempt(
            "split", "failed",
            detail="boundary parity failed: %s"
                   % [b["stage"] for b in boundaries if b["status"] != "ok"],
            artifacts=split_artifacts))

    report = fallback.build_report(
        attempts,
        checkpoint_sha256=E.sha256_file(
            str((Path(checkpoint) / "avg_model.pt")
                if Path(checkpoint).is_dir() else checkpoint)),
        source_revision=split_meta["sourceRevision"],
        opset=split_meta["opset"],
        host={"python": sys.version.split()[0],
              **split_meta.get("runtime", {})},
        extra={"splitMetadata": {"graphs": graphs, "criteria": criteria_source,
                                 "fixture": fixture}},
    )
    fallback.write_report(report_out, report)
    return report


# ---------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--fallback-report", help="validate this export-fallback.json")
    ap.add_argument("--graph", choices=STAGES,
                    help="run one split-graph boundary parity case")
    ap.add_argument("--samples", default=os.environ.get("WESEP_SAMPLES"),
                    help="sample dir with mixture.npy/reference.npy "
                         "(default $WESEP_SAMPLES; may be absent)")
    ap.add_argument("--criteria", default=str(DEFAULT_GRAPH_CRITERIA),
                    help="pre-registered criteria with graphThresholds")
    ap.add_argument("--split-dir", default=os.environ.get("WESEP_SPLIT_DIR",
                                                          DEFAULT_SPLIT_DIR))
    ap.add_argument("--checkpoint", default=os.environ.get("WESEP_CHECKPOINT"))
    ap.add_argument("--source-dir", default=os.environ.get("WESEP_SRC"))
    ap.add_argument("--mix-seconds", type=float, default=FIXTURE["mixtureSeconds"])
    ap.add_argument("--ref-seconds", type=float, default=FIXTURE["referenceSeconds"])
    ap.add_argument("--require-artifacts", action="store_true",
                    help="with --fallback-report: verify split graph files/sha")
    ap.add_argument("--run-ladder", action="store_true",
                    help="attempt the ladder for real and write --fallback-report")
    ap.add_argument("--out", help="split export dir for --run-ladder "
                                  "(default $WESEP_SPLIT_DIR)")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args(argv)

    if args.run_ladder:
        if not args.checkpoint or not args.fallback_report:
            ap.error("--run-ladder requires --checkpoint (or $WESEP_CHECKPOINT) "
                     "and --fallback-report")
        report = run_ladder(args.checkpoint, args.out or args.split_dir,
                            args.fallback_report, source_dir=args.source_dir,
                            samples_dir=args.samples,
                            mixture_seconds=args.mix_seconds,
                            reference_seconds=args.ref_seconds)
        print(json.dumps({"decision": report["decision"],
                          "levels": [(a["level"], a["status"])
                                     for a in report["levels"]],
                          "report": args.fallback_report}, indent=2))
        return 0

    if args.graph:
        if not args.checkpoint:
            ap.error("--graph requires --checkpoint (or $WESEP_CHECKPOINT)")
        thresholds, criteria_source = resolve_thresholds(args.criteria)
        mixture, reference, fixture = load_inputs(
            args.samples, mixture_seconds=args.mix_seconds,
            reference_seconds=args.ref_seconds)
        model, ops = _load_reference(args.checkpoint, args.source_dir)
        result = run_boundary(args.graph, split_dir=args.split_dir,
                              mixture=mixture, reference=reference,
                              model=model, ops=ops, thresholds=thresholds)
        result["criteria"] = criteria_source
        result["fixture"] = fixture
        if args.json:
            print(json.dumps(result, indent=2, sort_keys=True))
        else:
            print("graph=%s status=%s maxAbsDiff=%.3e meanAbsDiff=%.3e "
                  "thresholds=%s criteria=%s"
                  % (result["stage"], result["status"], result["maxAbsDiff"],
                     result["meanAbsDiff"], result["thresholds"], criteria_source))
        return 0 if result["status"] == "ok" else 1

    if args.fallback_report:
        result = check_report(args.fallback_report, split_dir=args.split_dir,
                              require_artifacts=args.require_artifacts)
        if args.json:
            print(json.dumps(result, indent=2, sort_keys=True))
        else:
            print("decision=%s ok=%s levels=%s unsupportedOps=%s"
                  % (result["decision"], result["ok"], result["levels"],
                     result["unsupportedOps"]))
            for b in result["boundaries"]:
                print("  boundary %-9s status=%s maxAbsDiff=%.3e meanAbsDiff=%.3e"
                      % (b["stage"], b["status"], b.get("maxAbsDiff") or 0.0,
                         b.get("meanAbsDiff") or 0.0))
            for e in result["errors"]:
                print("ERROR: " + e, file=sys.stderr)
        return 0 if result["ok"] else 1

    ap.error("one of --fallback-report, --graph, or --run-ladder is required")
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
