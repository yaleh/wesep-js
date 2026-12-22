#!/usr/bin/env python3
"""Build the *private* frozen sample set used by the parity report.

Audio never enters the repository.  This script is the committed, reproducible
recipe: it reads real 16 kHz mono recordings named on the command line and
writes a frozen sample root (``samples.json`` + ``audio/*.wav``) whose identity
is ``sampleSetId`` = SHA-256 of the canonical per-sample identity fields.

Construction (deterministic, no randomness):

* short buckets ``ref3s`` / ``ref5s`` / ``ref10s``: the target component is a
  clean recording (full length, 6.9-8.0 s).  The interferer is a fixed window
  of a real recording from a different speaker, scaled to 0 dB SNR.  The
  reference is the first N seconds of the target speaker's clean audio (for
  10 s, the real 3 s reference recording of the same speaker is appended).
* ``inputLong``: the target component is the first N seconds of a long real
  recording (55/58/60 s), the interferer is another long real recording (also
  a different speaker) at 0 dB SNR, and the reference is the target's first
  3 s.

Every component is peak-normalised once (ceiling 0.9) and quantised to 16-bit
PCM, so ``target + interferer`` reconstructs the stored mixture to within one
LSB.  The parity metrics use those stored components.

Example (host-specific source roots; the output root is private and never
committed)::

    python3 tools/parity/make_frozen_samples.py \
        --clean-dir  ~/.local/share/claudecodeui/voice-tse-round1/audio/clean \
        --reference-dir ~/.local/share/claudecodeui/voice-tse-model-compare/same-corpus-v1/references \
        --long-dir   ~/work/claudecodeui/experiments/voice-turn-detection-compare/worst-cases-replay/data/eot-bench-audio \
        --out        ~/.local/share/wesep-js-parity/samples-v1
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
import soundfile as sf

# Reuse the single source of truth for sample-set identity.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from parity import SAMPLE_SET_SCHEMA, canonical_sample_set_id  # noqa: E402

SAMPLE_RATE = 16000
DEFAULT_SNR_DB = 0.0
PEAK_CEILING = 0.9
SHORT_INTERFERER_OFFSET_SECONDS = 1.0

#: (bucket, clean basename, reference seconds, interferer basename)
SHORT_SPECS = (
    ("ref3s", "librispeech-001.wav", 3.0, "en__447_20__user_turn_000.wav"),
    ("ref3s", "0524db17-921e-4ce3-9644-fb7be5af4857-0.wav", 3.0,
     "en__447_20__user_turn_000.wav"),
    ("ref5s", "librispeech-003.wav", 5.0, "en__447_20__user_turn_000.wav"),
    ("ref5s", "02e8fa2d-c2be-40db-8f02-80240d3fd87a-0.wav", 5.0,
     "en__447_20__user_turn_000.wav"),
    ("ref10s", "librispeech-004.wav", 10.0, "en__447_20__user_turn_000.wav"),
    ("ref10s", "librispeech-001.wav", 10.0, "en__447_20__user_turn_000.wav"),
)

#: (target basename, interferer basename, mixture seconds)
LONG_SPECS = (
    ("en__460_78__user_turn_000.wav", "en__671_55__user_turn_000.wav", 55.0),
    ("en__671_55__user_turn_000.wav", "en__376_36__user_turn_002.wav", 58.0),
    ("en__294_96__user_turn_000.wav", "en__460_78__user_turn_000.wav", 60.0),
)

LONG_REFERENCE_SECONDS = 3.0


def sha256_file(path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def read_audio(path) -> np.ndarray:
    data, rate = sf.read(str(path), dtype="float32", always_2d=False)
    if rate != SAMPLE_RATE:
        raise SystemExit(f"{path}: sample rate {rate} != {SAMPLE_RATE}")
    arr = np.asarray(data, dtype=np.float64)
    if arr.ndim > 1:
        raise SystemExit(f"{path}: expected mono, got {arr.shape[1]} channels")
    arr = arr.reshape(-1)
    if not np.all(np.isfinite(arr)):
        raise SystemExit(f"{path}: non-finite samples")
    return arr


def write_pcm16(path, signal) -> None:
    pcm = np.clip(np.round(np.asarray(signal) * 32767.0), -32768, 32767).astype(np.int16)
    path.parent.mkdir(parents=True, exist_ok=True)
    sf.write(str(path), pcm, SAMPLE_RATE, subtype="PCM_16")


def _take(signal: np.ndarray, samples: int, what: str) -> np.ndarray:
    if signal.size < samples:
        raise SystemExit(f"{what}: only {signal.size} samples, need {samples}")
    return signal[:samples]


def mix_components(target, interferer, snr_db: float, peak_ceiling: float = PEAK_CEILING):
    """Return (mixture, target_component, interferer_component) as mixed.

    ``target`` and ``interferer`` are equal-length float64 arrays.  The
    interferer is scaled so that ``20 log10(rms_t / rms_i_scaled) == snr_db``;
    the mixture is then scaled once so its peak is at most ``peak_ceiling``.
    """
    target = np.asarray(target, dtype=np.float64)
    interferer = np.asarray(interferer, dtype=np.float64)
    if target.shape != interferer.shape:
        raise ValueError("target/interferer length mismatch")
    e_t = float(np.dot(target, target))
    e_i = float(np.dot(interferer, interferer))
    if e_t <= 1e-12 or e_i <= 1e-12:
        raise ValueError("target or interferer has no usable energy")
    gain = float(np.sqrt(e_t / (e_i * 10.0 ** (snr_db / 10.0))))
    raw = target + gain * interferer
    peak = float(np.max(np.abs(raw))) if raw.size else 0.0
    norm = min(1.0, peak_ceiling / peak) if peak > 0 else 1.0
    return raw * norm, target * norm, gain * interferer * norm


def _job_target(job: dict) -> np.ndarray:
    audio = read_audio(job["target"])
    if job.get("mixture_seconds") is not None:
        return _take(
            audio,
            int(round(float(job["mixture_seconds"]) * SAMPLE_RATE)),
            f"{job['id']} target",
        )
    return audio


def _job_reference(job: dict) -> np.ndarray:
    parts = [read_audio(p) for p in job["reference_parts"]]
    combined = np.concatenate(parts) if parts else np.array([], dtype=np.float64)
    return _take(
        combined,
        int(round(float(job["reference_seconds"]) * SAMPLE_RATE)),
        f"{job['id']} reference",
    )


def _job_interferer(job: dict, samples: int) -> np.ndarray:
    audio = read_audio(job["interferer"])
    offset = int(round(float(job.get("interferer_offset_seconds", 0.0)) * SAMPLE_RATE))
    window = audio[offset:]
    return _take(window, samples, f"{job['id']} interferer")


def build_sample_set(jobs, out_dir, *, frozen_at: str | None = None) -> dict:
    """Build every job into ``out_dir`` and write ``samples.json``.

    ``jobs`` are fully resolved dicts (paths, not names) so the builder is
    testable without the host-specific source roots.
    """
    out_dir = Path(out_dir)
    audio_dir = out_dir / "audio"
    entries = []
    sources: dict[str, str] = {}

    for job in jobs:
        target = _job_target(job)
        samples = target.size
        reference = _job_reference(job)
        interferer = _job_interferer(job, samples)
        mixture, target_comp, interferer_comp = mix_components(
            target, interferer, float(job.get("snr_db", DEFAULT_SNR_DB))
        )

        ident = job["id"]
        paths = {
            "mixture": audio_dir / f"{ident}.mixture.wav",
            "reference": audio_dir / f"{ident}.reference.wav",
            "target": audio_dir / f"{ident}.target.wav",
            "interferer": audio_dir / f"{ident}.interferer.wav",
        }
        write_pcm16(paths["mixture"], mixture)
        write_pcm16(paths["reference"], reference)
        write_pcm16(paths["target"], target_comp)
        write_pcm16(paths["interferer"], interferer_comp)

        for source in (job["target"], job["interferer"], *job.get("reference_parts", ())):
            sources[str(Path(source))] = sha256_file(source)

        entry = {
            "id": ident,
            "bucket": job["bucket"],
            "mixtureSeconds": round(samples / SAMPLE_RATE, 6),
            "referenceSeconds": round(reference.size / SAMPLE_RATE, 6),
            "snrDb": float(job.get("snr_db", DEFAULT_SNR_DB)),
            "mixture": str(paths["mixture"].relative_to(out_dir)),
            "reference": str(paths["reference"].relative_to(out_dir)),
            "target": str(paths["target"].relative_to(out_dir)),
            "interferer": str(paths["interferer"].relative_to(out_dir)),
            "mixtureSha256": sha256_file(paths["mixture"]),
            "referenceSha256": sha256_file(paths["reference"]),
            "targetSha256": sha256_file(paths["target"]),
            "interfererSha256": sha256_file(paths["interferer"]),
            "sources": [str(p) for p in job["reference_parts"]]
            + [str(job["target"]), str(job["interferer"])],
        }
        entries.append(entry)

    entries.sort(key=lambda e: e["id"])
    buckets = {b: [e["id"] for e in entries if e["bucket"] == b]
               for b in ("ref3s", "ref5s", "ref10s", "inputLong")}
    manifest = {
        "schema": SAMPLE_SET_SCHEMA,
        "createdAt": frozen_at or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "generator": {
            "name": "tools/parity/make_frozen_samples.py",
            "sha256": sha256_file(__file__),
        },
        "parameters": {
            "sampleRate": SAMPLE_RATE,
            "snrDb": DEFAULT_SNR_DB,
            "peakCeiling": PEAK_CEILING,
            "shortInterfererOffsetSeconds": SHORT_INTERFERER_OFFSET_SECONDS,
        },
        "sampleSetId": canonical_sample_set_id(entries),
        "buckets": buckets,
        "samples": entries,
        "sources": dict(sorted(sources.items())),
    }
    manifest_path = out_dir / "samples.json"
    tmp = manifest_path.with_suffix(".json.tmp")
    tmp.write_text(json.dumps(manifest, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, manifest_path)
    return manifest


def _resolve(clean_dir: Path, reference_dir: Path, long_dir: Path):
    jobs = []
    counters = {"ref3s": 0, "ref5s": 0, "ref10s": 0, "inputLong": 0}
    for bucket, clean_name, ref_seconds, interferer_name in SHORT_SPECS:
        clean = clean_dir / clean_name
        ref_parts = [clean]
        if ref_seconds > _duration(clean):
            # Extend the reference with the real 3 s reference recording of the
            # same speaker instead of repeating / synthesising audio.
            ref_parts.append(reference_dir / clean_name)
        counters[bucket] += 1
        jobs.append({
            "id": f"{bucket}-{counters[bucket]:02d}",
            "bucket": bucket,
            "target": clean,
            "reference_parts": ref_parts,
            "reference_seconds": ref_seconds,
            "interferer": long_dir / interferer_name,
            "interferer_offset_seconds": SHORT_INTERFERER_OFFSET_SECONDS,
            "snr_db": DEFAULT_SNR_DB,
        })
    for target_name, interferer_name, seconds in LONG_SPECS:
        counters["inputLong"] += 1
        target = long_dir / target_name
        jobs.append({
            "id": f"inputLong-{counters['inputLong']:02d}",
            "bucket": "inputLong",
            "target": target,
            "reference_parts": [target],
            "reference_seconds": LONG_REFERENCE_SECONDS,
            "interferer": long_dir / interferer_name,
            "interferer_offset_seconds": 0.0,
            "mixture_seconds": seconds,
            "snr_db": DEFAULT_SNR_DB,
        })
    return jobs


def _duration(path) -> float:
    return sf.info(str(path)).frames / SAMPLE_RATE


def main(argv=None) -> int:
    parser = argparse.ArgumentParser(description="build the private frozen parity sample set")
    parser.add_argument("--clean-dir", required=True)
    parser.add_argument("--reference-dir", required=True)
    parser.add_argument("--long-dir", required=True)
    parser.add_argument("--out", required=True)
    parser.add_argument("--frozen-at", help="override createdAt (for deterministic rebuilds)")
    args = parser.parse_args(argv)

    out_dir = Path(args.out)
    jobs = _resolve(Path(args.clean_dir), Path(args.reference_dir), Path(args.long_dir))
    manifest = build_sample_set(jobs, out_dir, frozen_at=args.frozen_at)
    counts = {b: len(v) for b, v in manifest["buckets"].items()}
    print(f"sample-set root: {out_dir}")
    print(f"sampleSetId: {manifest['sampleSetId']}")
    print(f"buckets: {counts}")
    print(f"manifest: {out_dir / 'samples.json'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
