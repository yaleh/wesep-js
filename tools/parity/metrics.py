"""Pure-NumPy scoring primitives for the WeSep Python-vs-ONNX parity report.

Why this module exists
----------------------
The parity report has to answer two questions with the *same* arithmetic for
every backend (Python WeSep and ONNX Runtime):

1. how far apart are the two waveforms (``max_abs_diff`` / ``mean_abs_diff``);
2. do they change the separation conclusion (SI-SDR, target retention,
   interference leakage, ranking).

The scoring formulas are the closed-form ones already used by the consumer
experiment (``claudecodeui`` ``experiments/voice-tse-model-compare/backends.py``
and the frozen Round-1 experiment), so the parity report and the consumer dry
run speak the same language::

    a         = <estimate, target> / <target, target>
    retention = 20 log10 |a|                       (dB)
    leakage   = 20 log10 |<estimate, interferer> / <interferer, interferer>|
    SI-SDR    = 10 log10( ||a s||^2 / ||x - a s||^2 )

All functions are NumPy-only and importable without torch / onnxruntime /
soundfile so the unit suite stays cheap (``python3 -m pytest tools/parity/tests``).
Heavy imports live in ``parity.py`` and ``make_frozen_samples.py``.
"""

from __future__ import annotations

import math
from typing import Mapping, Sequence

import numpy as np

#: Floor that keeps the logarithms finite when a term is exactly zero.  It is
#: far below float32 resolution, so it never changes a reported reading.
EPS = 1e-30

#: Minimum meaningful energy.  A clean target (or interferer) below this is a
#: broken fixture, not a 0 dB reading.
MIN_ENERGY = 1e-12


class MetricError(ValueError):
    """A fixture / reading is malformed (wrong shape, non-finite, no energy)."""


def _signal(value, name: str) -> np.ndarray:
    arr = np.asarray(value, dtype=np.float64)
    if arr.ndim != 1:
        arr = arr.reshape(-1)
    if arr.size == 0:
        raise MetricError(f"{name} is empty")
    if not np.all(np.isfinite(arr)):
        raise MetricError(f"{name} contains non-finite samples")
    return arr


def _pair(estimate, reference, e_name: str = "estimate", r_name: str = "reference"):
    x = _signal(estimate, e_name)
    s = _signal(reference, r_name)
    if x.shape != s.shape:
        raise MetricError(
            f"{e_name}/{r_name} length mismatch: {x.size} vs {s.size} samples"
        )
    return x, s


# ---------------------------------------------------------------------------
# waveform-level difference
# ---------------------------------------------------------------------------
def waveform_diff(reference, estimate) -> dict:
    """Element-wise difference of two same-length waveforms.

    ``mean_abs_diff`` is the mean absolute difference over the whole signal;
    ``sumAbsDiff``/``elementCount`` are returned so a multi-sample bucket can
    aggregate an *element-weighted* mean instead of averaging means.
    """
    r, e = _pair(reference, estimate, "reference", "estimate")
    diff = np.abs(e - r)
    return {
        "samples": int(r.size),
        "maxAbsDiff": float(diff.max()),
        "meanAbsDiff": float(diff.mean()),
        "sumAbsDiff": float(diff.sum()),
        "elementCount": int(diff.size),
    }


# ---------------------------------------------------------------------------
# SI-SDR / retention / leakage
# ---------------------------------------------------------------------------
def stats_for(estimate, target, interferer=None) -> dict:
    """Sufficient statistics of one estimate against target (+ interferer)."""
    x, s = _pair(estimate, target, "estimate", "target")
    stats = {
        "ss": float(np.dot(s, s)),
        "xx": float(np.dot(x, x)),
        "xs": float(np.dot(x, s)),
        "dot_xi": 0.0,
        "ii": 0.0,
    }
    if stats["ss"] <= MIN_ENERGY:
        raise MetricError("clean target has no usable energy")
    if interferer is not None:
        i = _signal(interferer, "interferer")
        if i.shape != s.shape:
            raise MetricError(
                f"interferer/target length mismatch: {i.size} vs {s.size} samples"
            )
        stats["dot_xi"] = float(np.dot(x, i))
        stats["ii"] = float(np.dot(i, i))
    return stats


def metrics_from_stats(st: Mapping[str, float]) -> dict:
    """Closed-form SI-SDR / retention / leakage from sufficient statistics."""
    ss = float(st["ss"])
    xx = float(st["xx"])
    xs = float(st["xs"])
    ii = float(st["ii"])
    xi = float(st["dot_xi"])
    if ss <= MIN_ENERGY:
        raise MetricError("clean target has no usable energy")

    a = xs / ss
    proj = a * a * ss
    residual = max(xx - proj, EPS)
    si_sdr = 10.0 * math.log10(max(proj, EPS) / residual)

    # Plain SNR treats the whole estimate as "target + error".
    plain_residual = max(xx - 2.0 * xs + ss, EPS)
    snr = 10.0 * math.log10(max(ss, EPS) / plain_residual)

    retention = 20.0 * math.log10(max(abs(a), EPS))

    leakage = None
    if ii > MIN_ENERGY:
        leakage = 20.0 * math.log10(max(abs(xi / ii), EPS))

    return {
        "siSdrDb": round(si_sdr, 6),
        "snrDb": round(snr, 6),
        "targetRetentionDb": round(retention, 6),
        "interferenceLeakageDb": None if leakage is None else round(leakage, 6),
    }


def score_estimate(estimate, target, interferer=None) -> dict:
    return metrics_from_stats(stats_for(estimate, target, interferer=interferer))


def si_sdr_improvement(mixture, estimate, target, interferer=None) -> float:
    """SI-SDR of ``estimate`` minus SI-SDR of the unprocessed ``mixture``."""
    out = score_estimate(estimate, target, interferer=interferer)["siSdrDb"]
    mix = score_estimate(mixture, target, interferer=interferer)["siSdrDb"]
    return round(out - mix, 6)


# ---------------------------------------------------------------------------
# ranking ("does ONNX change the model ordering?")
# ---------------------------------------------------------------------------
def ranking(scores: Mapping[str, float]) -> list:
    """Total order of ids by score (descending), ties broken by id."""
    return [k for k, _ in sorted(scores.items(), key=lambda kv: (-float(kv[1]), kv[0]))]


def ranking_changed(reference: Mapping[str, float], estimate: Mapping[str, float]) -> bool:
    """True when the two score maps induce a different total order.

    The comparison is a *strict rank* comparison, not a tolerance test: parity
    wants to know whether ONNX reorders the samples at all.  With the pinned
    one-thread arithmetic the two backends agree well below the 1e-3 dB
    reporting resolution, so only genuine inversions can flip this flag.
    """
    if set(reference) != set(estimate):
        raise MetricError("ranking maps cover different sample ids")
    return ranking(reference) != ranking(estimate)


# ---------------------------------------------------------------------------
# bucket aggregation
# ---------------------------------------------------------------------------
#: The four buckets the pre-registered parity report must carry.
BUCKETS = ("ref3s", "ref5s", "ref10s", "inputLong")


def _mean(values: Sequence[float]) -> float:
    return float(sum(values) / len(values)) if values else 0.0


def length_histogram(seconds: Sequence[float], step: float = 0.1) -> dict:
    """Exact-length histogram of the actual mixture durations.

    ``step`` only controls how the key is rounded for display; the samples are
    recorded with their measured length, so a 55.0 s clip is never bucketed as
    54.9 s or 55.1 s.
    """
    counts: dict[str, int] = {}
    for value in seconds:
        key = f"{round(float(value) / step) * step:.1f}"
        counts[key] = counts.get(key, 0) + 1
    return {k: counts[k] for k in sorted(counts, key=float)}


def aggregate_bucket(readings: Sequence[Mapping], thresholds: Mapping[str, float]) -> dict:
    """Aggregate per-sample readings for one bucket and judge the thresholds.

    A reading is the dict produced by :func:`parity.read_sample`; the fields
    consumed here are ``maxAbsDiff``, ``sumAbsDiff``, ``elementCount``,
    ``siSdrPy``, ``siSdrOnnx``, ``targetRetentionPy`` /
    ``targetRetentionOnnx`` and ``interferenceLeakagePy`` /
    ``interferenceLeakageOnnx`` (the last two may be ``None``).
    """
    readings = list(readings)
    failures: list[str] = []
    if not readings:
        return {
            "count": 0,
            "maxAbsDiff": None,
            "meanAbsDiff": None,
            "sisdrDelta": None,
            "orderChanged": False,
            "targetRetentionDeltaDb": None,
            "interferenceLeakageDeltaDb": None,
            "pass": False,
            "failures": ["empty-bucket"],
        }

    max_abs = max(float(r["maxAbsDiff"]) for r in readings)
    total_abs = sum(float(r["sumAbsDiff"]) for r in readings)
    total_elems = sum(int(r["elementCount"]) for r in readings)
    mean_abs = total_abs / total_elems if total_elems else float("nan")

    sisdr_delta = _mean(
        [float(r["siSdrOnnx"]) - float(r["siSdrPy"]) for r in readings]
    )
    retention_delta = _mean(
        [float(r["targetRetentionOnnx"]) - float(r["targetRetentionPy"]) for r in readings]
    )
    leakage_pairs = [
        float(r["interferenceLeakageOnnx"]) - float(r["interferenceLeakagePy"])
        for r in readings
        if r.get("interferenceLeakageOnnx") is not None
        and r.get("interferenceLeakagePy") is not None
    ]
    leakage_delta = _mean(leakage_pairs) if leakage_pairs else None

    order_changed = ranking_changed(
        {str(r["id"]): float(r["siSdrPy"]) for r in readings},
        {str(r["id"]): float(r["siSdrOnnx"]) for r in readings},
    )

    max_threshold = float(thresholds["maxAbsDiff"])
    mean_threshold = float(thresholds["meanAbsDiff"])
    sisdr_threshold = float(thresholds["sisdrDelta"])

    if not (max_abs <= max_threshold):
        failures.append(
            f"max-abs-diff-over-threshold: {max_abs:.12g} > {max_threshold:.12g}"
        )
    if not (mean_abs <= mean_threshold):
        failures.append(
            f"mean-abs-diff-over-threshold: {mean_abs:.12g} > {mean_threshold:.12g}"
        )
    if not (abs(sisdr_delta) <= sisdr_threshold):
        failures.append(
            f"sisdr-delta-over-threshold: {abs(sisdr_delta):.12g} > {sisdr_threshold:.12g}"
        )
    if order_changed:
        failures.append("model-order-changed")

    return {
        "count": len(readings),
        "maxAbsDiff": max_abs,
        "meanAbsDiff": mean_abs,
        "sisdrDelta": sisdr_delta,
        "orderChanged": order_changed,
        "targetRetentionDeltaDb": retention_delta,
        "interferenceLeakageDeltaDb": leakage_delta,
        "pass": not failures,
        "failures": failures,
    }
