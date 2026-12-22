"""Unit tests for the pure-NumPy parity scoring primitives."""

import math
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import metrics  # noqa: E402


def _orthogonal_pair(n=8000, periods=8):
    t = np.linspace(0.0, 2.0 * math.pi * periods, n, endpoint=False)
    return np.cos(t), np.sin(t)


def test_waveform_diff_reports_exact_offsets():
    reference = np.array([0.0, 0.5, -1.0, 0.25], dtype=np.float32)
    estimate = reference + np.array([0.0, 0.0, 0.5, -0.25], dtype=np.float32)
    diff = metrics.waveform_diff(reference, estimate)
    assert diff["samples"] == 4
    assert diff["elementCount"] == 4
    assert diff["maxAbsDiff"] == pytest.approx(0.5)
    assert diff["meanAbsDiff"] == pytest.approx(0.1875)
    assert diff["sumAbsDiff"] == pytest.approx(0.75)


def test_waveform_diff_rejects_length_mismatch():
    with pytest.raises(metrics.MetricError):
        metrics.waveform_diff(np.zeros(4), np.zeros(5))


def test_waveform_diff_rejects_non_finite():
    with pytest.raises(metrics.MetricError):
        metrics.waveform_diff(np.array([0.0, np.nan]), np.zeros(2))


def test_si_sdr_exact_reconstruction_is_effectively_perfect():
    s = np.sin(np.linspace(0.0, 2.0 * math.pi * 4, 4000, endpoint=False))
    score = metrics.score_estimate(s, s)
    assert score["siSdrDb"] > 90.0
    assert score["targetRetentionDb"] == pytest.approx(0.0, abs=1e-9)


def test_si_sdr_of_equal_energy_orthogonal_noise_is_zero_db():
    s, n = _orthogonal_pair()
    x = s + n
    assert abs(float(np.dot(s, n))) < 1e-9
    score = metrics.score_estimate(x, s)
    assert abs(score["siSdrDb"]) < 1e-3


def test_retention_is_six_db_per_doubling():
    s, _ = _orthogonal_pair()
    score = metrics.score_estimate(2.0 * s, s)
    # 20 log10(2) = 6.0206 dB
    assert score["targetRetentionDb"] == pytest.approx(6.0206, abs=1e-3)


def test_leakage_reads_interferer_projection():
    # An estimate that is an exact interferer copy leaks at 0 dB; halving it
    # reads -6.02 dB.  The target here is the orthogonal speaker.
    s, i = _orthogonal_pair()
    score = metrics.score_estimate(i, s, interferer=i)
    assert score["interferenceLeakageDb"] == pytest.approx(0.0, abs=1e-6)
    half = metrics.score_estimate(0.5 * i, s, interferer=i)
    assert half["interferenceLeakageDb"] == pytest.approx(-6.0206, abs=1e-3)
    no_interferer = metrics.score_estimate(i, s)
    assert no_interferer["interferenceLeakageDb"] is None


def test_si_sdr_improvement_uses_mixture_baseline():
    s, n = _orthogonal_pair()
    mixture = s + n
    assert metrics.si_sdr_improvement(mixture, s, s) > 90.0
    assert metrics.si_sdr_improvement(mixture, mixture, s) == pytest.approx(0.0, abs=1e-6)


def test_ranking_and_ranking_changed():
    py = {"a": 1.0, "b": 2.0, "c": 3.0}
    assert metrics.ranking(py) == ["c", "b", "a"]
    assert not metrics.ranking_changed(py, dict(py))
    assert metrics.ranking_changed(py, {"a": 3.0, "b": 2.0, "c": 1.0})
    with pytest.raises(metrics.MetricError):
        metrics.ranking_changed(py, {"a": 1.0})


def test_length_histogram_uses_measured_lengths():
    assert metrics.length_histogram([55.0, 60.0, 55.0]) == {"55.0": 2, "60.0": 1}
    assert metrics.length_histogram([7.98, 6.9]) == {"6.9": 1, "8.0": 1}


def _reading(sample_id, *, max_abs=1e-8, mean_abs=1e-9, sisdr_py=10.0,
             sisdr_onnx=None, bucket="ref3s"):
    if sisdr_onnx is None:
        sisdr_onnx = sisdr_py + 1e-7
    return {
        "id": sample_id,
        "bucket": bucket,
        "maxAbsDiff": max_abs,
        "sumAbsDiff": mean_abs * 1000,
        "elementCount": 1000,
        "meanAbsDiff": mean_abs,
        "siSdrPy": sisdr_py,
        "siSdrOnnx": sisdr_onnx,
        "targetRetentionPy": -2.0,
        "targetRetentionOnnx": -2.0 + 1e-7,
        "interferenceLeakagePy": -30.0,
        "interferenceLeakageOnnx": -30.0 + 1e-7,
    }


THRESHOLDS = {"maxAbsDiff": 1e-4, "meanAbsDiff": 1e-6, "sisdrDelta": 0.1}


def test_aggregate_bucket_passes_within_thresholds():
    readings = [_reading("s1"), _reading("s2", max_abs=5e-8, mean_abs=2e-9)]
    result = metrics.aggregate_bucket(readings, THRESHOLDS)
    assert result["count"] == 2
    assert result["maxAbsDiff"] == pytest.approx(5e-8)
    assert result["meanAbsDiff"] == pytest.approx(1.5e-9)
    assert result["sisdrDelta"] == pytest.approx(1e-7)
    assert result["orderChanged"] is False
    assert result["pass"] is True
    assert result["failures"] == []


def test_aggregate_bucket_reds_above_threshold():
    readings = [_reading("s1", max_abs=2e-4)]
    result = metrics.aggregate_bucket(readings, THRESHOLDS)
    assert result["pass"] is False
    assert any("max-abs-diff-over-threshold" in f for f in result["failures"])


def test_aggregate_bucket_reds_on_sisdr_delta_and_order():
    readings = [
        _reading("s1", sisdr_py=10.0, sisdr_onnx=12.0),
        _reading("s2", sisdr_py=20.0, sisdr_onnx=1.0),
        _reading("s3", sisdr_py=30.0, sisdr_onnx=31.0),
    ]
    result = metrics.aggregate_bucket(readings, THRESHOLDS)
    assert result["pass"] is False
    assert result["orderChanged"] is True
    assert any("sisdr-delta-over-threshold" in f for f in result["failures"])
    assert "model-order-changed" in result["failures"]


def test_aggregate_bucket_empty_is_fail_closed():
    result = metrics.aggregate_bucket([], THRESHOLDS)
    assert result["count"] == 0
    assert result["pass"] is False
    assert result["failures"] == ["empty-bucket"]
