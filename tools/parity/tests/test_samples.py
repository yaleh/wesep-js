"""Tests for the frozen-sample-set builder (deterministic, no real audio)."""

import sys
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import make_frozen_samples as mk  # noqa: E402
import parity  # noqa: E402

RATE = 16000


def _tone(path, seconds, freq, amp=0.1):
    n = int(round(seconds * RATE))
    t = np.arange(n, dtype=np.float64) / RATE
    signal = amp * np.sin(2.0 * np.pi * freq * t) + 0.01 * amp * np.sin(
        2.0 * np.pi * (freq + 37.0) * t
    )
    sf.write(str(path), np.round(signal * 32767).astype(np.int16), RATE, subtype="PCM_16")
    return Path(path)


def _jobs(tmp_path):
    clean_a = _tone(tmp_path / "clean_a.wav", 8.0, 180.0)
    clean_b = _tone(tmp_path / "clean_b.wav", 7.0, 220.0)
    clean_c = _tone(tmp_path / "clean_c.wav", 8.0, 260.0)
    ref3 = _tone(tmp_path / "ref3.wav", 3.0, 181.0)
    long_a = _tone(tmp_path / "long_a.wav", 56.0, 140.0)
    long_b = _tone(tmp_path / "long_b.wav", 56.0, 300.0)

    return [
        {
            "id": "ref3s-01",
            "bucket": "ref3s",
            "target": clean_a,
            "reference_parts": [clean_a],
            "reference_seconds": 3.0,
            "interferer": long_a,
            "interferer_offset_seconds": 1.0,
        },
        {
            "id": "ref5s-01",
            "bucket": "ref5s",
            "target": clean_b,
            "reference_parts": [clean_b],
            "reference_seconds": 5.0,
            "interferer": long_a,
            "interferer_offset_seconds": 1.0,
        },
        {
            "id": "ref10s-01",
            "bucket": "ref10s",
            "target": clean_c,
            "reference_parts": [clean_c, ref3],
            "reference_seconds": 10.0,
            "interferer": long_a,
            "interferer_offset_seconds": 1.0,
        },
        {
            "id": "inputLong-01",
            "bucket": "inputLong",
            "target": long_a,
            "reference_parts": [long_a],
            "reference_seconds": 3.0,
            "interferer": long_b,
            "interferer_offset_seconds": 0.0,
            "mixture_seconds": 55.0,
        },
    ]


def test_mix_components_hits_snr_and_peak_ceiling():
    rng = np.random.default_rng(7)
    target = rng.normal(0.0, 0.05, 48000)
    interferer = rng.normal(0.0, 0.2, 48000)
    mixture, t_comp, i_comp = mk.mix_components(target, interferer, snr_db=0.0)
    assert np.max(np.abs(mixture)) <= mk.PEAK_CEILING + 1e-12
    rms_t = np.sqrt(np.mean(t_comp**2))
    rms_i = np.sqrt(np.mean(i_comp**2))
    assert 20.0 * np.log10(rms_t / rms_i) == pytest.approx(0.0, abs=1e-6)
    assert np.max(np.abs(mixture - (t_comp + i_comp))) < 1e-12


def test_builder_is_deterministic_and_loadable(tmp_path):
    out_a = tmp_path / "set_a"
    out_b = tmp_path / "set_b"
    jobs = _jobs(tmp_path)
    frozen_at = "2026-12-22T00:00:00Z"

    manifest_a = mk.build_sample_set(jobs, out_a, frozen_at=frozen_at)
    manifest_b = mk.build_sample_set(jobs, out_b, frozen_at=frozen_at)

    assert manifest_a["sampleSetId"] == manifest_b["sampleSetId"]
    assert {b: len(v) for b, v in manifest_a["buckets"].items()} == {
        "ref3s": 1,
        "ref5s": 1,
        "ref10s": 1,
        "inputLong": 1,
    }
    ids = {e["id"]: e for e in manifest_a["samples"]}
    assert ids["ref10s-01"]["referenceSeconds"] == 10.0
    assert ids["inputLong-01"]["mixtureSeconds"] == 55.0

    loaded = parity.load_samples(out_a)
    assert loaded["sampleSetId"] == manifest_a["sampleSetId"]
    assert len(loaded["samples"]) == len(manifest_a["samples"])
    for entry in loaded["samples"]:
        assert (out_a / entry["mixture"]).is_file()


def test_loaded_sample_set_detects_tampered_audio(tmp_path):
    out = tmp_path / "set"
    manifest = mk.build_sample_set(_jobs(tmp_path), out, frozen_at="2026-12-22T00:00:00Z")
    parity.load_samples(out)

    victim = out / manifest["samples"][0]["mixture"]
    sf.write(str(victim), np.zeros(16000, dtype=np.int16), RATE, subtype="PCM_16")
    with pytest.raises(parity.SamplesError, match="hash mismatch"):
        parity.load_samples(out)


def test_sample_set_id_ignores_provenance_but_not_audio(tmp_path):
    jobs = _jobs(tmp_path)
    out = tmp_path / "set"
    manifest = mk.build_sample_set(jobs, out, frozen_at="2026-12-22T00:00:00Z")
    entries = manifest["samples"]
    baseline = parity.canonical_sample_set_id(entries)

    # Provenance-only fields are outside the identity set.
    provenance_only = [dict(e) for e in entries]
    provenance_only[0]["sources"] = ["/elsewhere/other.wav"]
    assert parity.canonical_sample_set_id(provenance_only) == baseline

    # One audio hash changes the identity.
    tampered = [dict(e) for e in entries]
    tampered[0]["mixtureSha256"] = "0" * 64
    assert parity.canonical_sample_set_id(tampered) != baseline
