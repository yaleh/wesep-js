"""Tests for the WeSep ONNX export toolchain.

Deliberately cheap: no torch, no checkpoint, no upstream WeSep import.  They
cover the pieces that fan-in and the ``--self-check`` gate rely on:

* metadata schema validation (the recorded contract),
* graph-derived dynamic axes / input-output identity,
* file-hash verification (tamper detection),
* the measured-vs-target rule that prevents hard-writing 60 s.
"""

import json
import sys
from pathlib import Path

import onnx
import pytest
from onnx import TensorProto, helper

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import export_wesep_onnx as ex  # noqa: E402


def _tiny_onnx(path: Path) -> Path:
    """A minimal dynamic-length graph with the exported graph's I/O names."""
    inputs = [
        helper.make_tensor_value_info("mixture", TensorProto.FLOAT, [1, "mixture_len"]),
        helper.make_tensor_value_info("reference", TensorProto.FLOAT, [1, "reference_len"]),
    ]
    outputs = [
        helper.make_tensor_value_info("target", TensorProto.FLOAT, [1, "target_len"]),
    ]
    nodes = [
        # target = mixture * 1.0 ; reference stays a declared (unused) input
        helper.make_node("Identity", ["mixture"], ["target"], name="id"),
    ]
    graph = helper.make_graph(nodes, "tiny", inputs, outputs)
    model = helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)])
    model.ir_version = 8
    onnx.checker.check_model(model)
    onnx.save(model, str(path))
    return path


def _sample_meta(onnx_path: Path, **overrides) -> dict:
    meta = {
        "schemaVersion": 1,
        "family": "wesep-bsrnn-ecapa",
        "sourceRevision": "4c899c49c300a83f9cfd0d06a4acde7894abae0c",
        "checkpointSha256": "3d" * 32,
        "onnxSha256": ex.sha256_file(onnx_path),
        "opset": 17,
        "sampleRate": 16000,
        "channels": 1,
        "referenceRequired": True,
        "referenceMinSeconds": 3,
        "referenceMaxSeconds": 10,
        "targetMaxInputSeconds": 60,
        "maxInputSeconds": 60,
        "supportedSeconds": None,
        "degraded": True,
        "measurementStatus": "unmeasured",
        "outputNormalization": "raw",
        "inputNames": {"mixture": "mixture", "reference": "reference"},
        "outputName": "target",
        "dynamicAxes": {
            "mixture": {"1": "mixture_len"},
            "reference": {"1": "reference_len"},
            "target": {"1": "target_len"},
        },
    }
    meta.update(overrides)
    return meta


def test_sha256_file_detects_change(tmp_path):
    p = tmp_path / "blob.bin"
    p.write_bytes(b"hello world")
    first = ex.sha256_file(p)
    assert first == "b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9"
    p.write_bytes(b"hello worlD")
    assert ex.sha256_file(p) != first


def test_metadata_schema_accepts_valid_and_rejects_invalid(tmp_path):
    onnx_path = _tiny_onnx(tmp_path / "model.onnx")
    ex.validate_metadata(_sample_meta(onnx_path))  # does not raise

    for broken in (
        {"onnxSha256": "not-a-sha"},
        {"degraded": "no"},
        {"measurementStatus": "maybe"},
        {"inputNames": {"mixture": "mixture"}},
        {"opset": 0},
    ):
        meta = _sample_meta(onnx_path, **broken)
        with pytest.raises(Exception):
            ex.validate_metadata(meta)


def test_graph_facts_extracts_dynamic_axes(tmp_path):
    onnx_path = _tiny_onnx(tmp_path / "model.onnx")
    facts = ex.extract_graph_facts(onnx.load(str(onnx_path)))
    assert facts["opsets"]["ai.onnx"] == 17
    assert facts["dynamicAxes"] == {
        "mixture": {"1": "mixture_len"},
        "reference": {"1": "reference_len"},
        "target": {"1": "target_len"},
    }
    assert facts["inputs"]["mixture"] == [1, "mixture_len"]


def test_apply_measurement_never_exceeds_target():
    meta = {"targetMaxInputSeconds": 60}  # pure helper: no file access
    full = ex.apply_measurement(meta, 60)
    assert full["maxInputSeconds"] == 60
    assert full["supportedSeconds"] == 60
    assert full["degraded"] is False
    assert full["measurementStatus"] == "measured"

    partial = ex.apply_measurement(meta, 20)
    assert partial["maxInputSeconds"] == 20
    assert partial["supportedSeconds"] == 20
    assert partial["degraded"] is True

    capped = ex.apply_measurement(meta, 90)
    assert capped["maxInputSeconds"] == 60  # real measured limit is never > target
    assert capped["degraded"] is False


def test_self_check_passes_then_detects_tamper(tmp_path):
    onnx_path = _tiny_onnx(tmp_path / "model.onnx")
    ex.write_json_atomic(tmp_path / "metadata.json", _sample_meta(onnx_path))

    result = ex.self_check(str(tmp_path))
    assert result["metadata"]["opset"] == 17

    # flip one byte of the graph: the recorded hash must no longer match
    with open(onnx_path, "ab") as f:
        f.write(b"\x00")
    with pytest.raises(SystemExit):
        ex.self_check(str(tmp_path))


def test_self_check_rejects_dynamic_axis_drift(tmp_path):
    onnx_path = _tiny_onnx(tmp_path / "model.onnx")
    meta = _sample_meta(onnx_path)
    meta["dynamicAxes"] = {"mixture": {"1": "mixture_len"}}  # missing two
    ex.write_json_atomic(tmp_path / "metadata.json", meta)
    with pytest.raises(SystemExit):
        ex.self_check(str(tmp_path))
