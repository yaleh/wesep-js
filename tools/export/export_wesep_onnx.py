#!/usr/bin/env python3
"""Export the complete WeSep (BSRNN + ECAPA) inference wrapper to ONNX.

The exported graph is a *complete* wrapper, matching the upstream Python
``wesep.cli.extractor.Extractor`` pipeline for the fixed BSRNN/ECAPA VoxCeleb1
model configured in ``config.yaml``:

    mixture   Float32[1, N]   (16 kHz mono)
    reference Float32[1, M]   (16 kHz mono, 3..10 s)
    -> target Float32[1, N]

Internally the graph performs: kaldi-compatible log-mel fbank over the
reference (with CMN), the ECAPA speaker encoder, the BSRNN separator, and the
ISTFT with raw output (no peak normalization).

Why this file exists (and why it does not simply call ``torch.stft``): the two
upstream ops that torch.onnx cannot export are ``torch.fft.rfft`` (inside
``torchaudio.compliance.kaldi.fbank``) and ``torch.istft``.  Both are
re-expressed here as elementary, ONNX-exportable tensor ops while keeping the
arithmetic identical to PyTorch:

* STFT  -> a strided Conv1d whose weights fold the Hann window and the real
  DFT basis; reflect padding reproduces ``torch.stft(center=True)``.
* fbank -> a strided identity conv for framing (``snip_edges=True``), then the
  exact kaldi DC-removal / pre-emphasis / Povey-window / mel-filterbank steps,
  with the rfft replaced by a real DFT matmul.
* ISTFT -> real inverse DFT matmul, windowed overlap-add (4 strided slice-adds)
  and the same per-sample window-envelope normalization as ``torch.istft``.

The resulting wrapper matches the upstream ``BSRNN.forward`` to ~1e-8 on
identical inputs (see ``tools/export/tests/test_export.py``).

Environment
-----------
Export is a build-time Python step; it is not part of the npm package.  It
needs a Python environment with the pinned ``tools/export/requirements.txt``
and the upstream WeSep checkout importable::

    export WESEP_SRC=/path/to/wesep        # WeSep repo root (contains wesep/)
    PYTHONPATH=$WESEP_SRC:$WESEP_SRC/../wespeaker:... \
        python3 tools/export/export_wesep_onnx.py \
            --checkpoint /path/to/avg_model.pt \
            --out /tmp/wesep-export

``config.yaml`` must sit next to the checkpoint (as in the released
``bsrnn_ecapa_vox1`` tarball).  Use ``--source-dir`` instead of WESEP_SRC if
preferred.  ``--source-revision`` defaults to ``git -C $WESEP_SRC rev-parse HEAD``.

After export, run ``tools/export/check_max_input.py`` to measure the real
supported mixture length; it updates ``metadata.json`` (``degraded`` becomes
false only when 60 s has actually been measured).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

import numpy as np

SCHEMA_VERSION = 1
N_FFT = 512
HOP = 128
SAMPLE_RATE = 16000
CHANNELS = 1
REFERENCE_MIN_SECONDS = 3
REFERENCE_MAX_SECONDS = 10
TARGET_MAX_INPUT_SECONDS = 60
OPSET = 17

SCRIPT_DIR = Path(__file__).resolve().parent
SCHEMA_PATH = SCRIPT_DIR / "metadata.schema.json"


# --------------------------------------------------------------------------
# generic helpers (importable without torch so the test suite stays cheap)
# --------------------------------------------------------------------------
def sha256_file(path: str | os.PathLike) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()


def read_json(path: str | os.PathLike) -> dict:
    with open(path, "r", encoding="utf-8") as f:
        return json.load(f)


def write_json_atomic(path: str | os.PathLike, data: dict) -> None:
    path = Path(path)
    tmp = path.with_suffix(path.suffix + ".tmp")
    tmp.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
    os.replace(tmp, path)


def load_metadata(path_or_dir: str | os.PathLike) -> dict:
    p = Path(path_or_dir)
    if p.is_dir():
        p = p / "metadata.json"
    return read_json(p)


def resolve_metadata_path(path_or_dir: str | os.PathLike) -> Path:
    p = Path(path_or_dir)
    return p / "metadata.json" if p.is_dir() else p


def validate_metadata(meta: dict, schema_path: str | os.PathLike | None = None) -> None:
    """Validate metadata against the committed JSON schema."""
    import jsonschema

    schema = read_json(schema_path or SCHEMA_PATH)
    jsonschema.validate(instance=meta, schema=schema)


def apply_measurement(meta: dict, supported_seconds: int) -> dict:
    """Return a copy of *meta* updated with a measured supported length.

    ``maxInputSeconds`` is the real measured limit, never a hard-written 60:
    it is ``min(target, supported)`` and ``degraded`` is true exactly when the
    measured limit is below the target.
    """
    if supported_seconds < 1:
        raise ValueError("supported_seconds must be >= 1")
    target = int(meta.get("targetMaxInputSeconds", TARGET_MAX_INPUT_SECONDS))
    supported = min(int(supported_seconds), target)
    out = dict(meta)
    out["supportedSeconds"] = supported
    out["maxInputSeconds"] = supported
    out["degraded"] = supported < target
    out["measurementStatus"] = "measured"
    return out


def extract_graph_facts(model) -> dict:
    """Read opset/input/output identity from an onnx.ModelProto (no torch)."""
    opsets = {}
    for o in model.opset_import:
        opsets[o.domain or "ai.onnx"] = o.version

    def dims_of(value_info):
        dims = []
        for d in value_info.type.tensor_type.shape.dim:
            if d.dim_param:
                dims.append(d.dim_param)
            else:
                dims.append(int(d.dim_value))
        return dims

    inputs = {i.name: dims_of(i) for i in model.graph.input}
    outputs = {o.name: dims_of(o) for o in model.graph.output}
    dynamic = {
        name: {str(idx): d for idx, d in enumerate(dims) if isinstance(d, str)}
        for name, dims in {**inputs, **outputs}.items()
    }
    # drop entries without dynamic dims to keep metadata small
    dynamic = {k: v for k, v in dynamic.items() if v}
    return {"opsets": opsets, "inputs": inputs, "outputs": outputs,
            "dynamicAxes": dynamic}


# --------------------------------------------------------------------------
# export (torch / upstream WeSep are imported lazily)
# --------------------------------------------------------------------------
def _prepare_source(source_dir: str | None) -> str:
    """Make ``import wesep`` / ``import wespeaker`` work; return WeSep root."""
    candidates = []
    if source_dir:
        candidates.append(Path(source_dir).resolve())
    env = os.environ.get("WESEP_SRC")
    if env:
        candidates.append(Path(env).resolve())
    if not candidates:
        # maybe the caller already put it on PYTHONPATH
        try:
            import wesep  # noqa: F401

            return str(Path(wesep.__file__).resolve().parent.parent)
        except Exception as exc:  # pragma: no cover - error path
            raise SystemExit(
                "CAUSE=wesep-source-not-found — set WESEP_SRC/--source-dir to the "
                "WeSep repo root or add it to PYTHONPATH: %s" % exc
            )
    root = candidates[0]
    if not (root / "wesep").is_dir():
        raise SystemExit(
            "CAUSE=wesep-source-invalid — %s does not contain a wesep/ package" % root
        )
    sys.path.insert(0, str(root))
    # WeSep imports `wespeaker`; it usually lives as a sibling checkout.
    for sib in (root.parent / "wespeaker", root / "wespeaker"):
        if (sib / "wespeaker").is_dir():
            sys.path.insert(0, str(sib))
            break
    return str(root)


def _source_revision(source_root: str, explicit: str | None) -> str:
    if explicit:
        return explicit
    try:
        return subprocess.check_output(
            ["git", "-C", source_root, "rev-parse", "HEAD"], text=True
        ).strip()
    except Exception:
        return "unknown"


def _torch_ops():
    """Build the exportable STFT / ISTFT / fbank ops as plain closures.

    Tensors are created here (never at import time) so this module stays
    importable without torch.  The closures are pure functions of their inputs
    and are shared by the full-graph export and the split-graph export so the
    two produce identical arithmetic at every boundary.
    """
    import torch
    import torch.nn.functional as F

    # ---- DFT bases (computed in float64, stored float32) -----------------
    def dft_bases():
        n = torch.arange(N_FFT, dtype=torch.float64)
        k = torch.arange(N_FFT // 2 + 1, dtype=torch.float64)
        ang = 2.0 * torch.pi * torch.outer(n, k) / N_FFT
        return torch.cos(ang).float(), torch.sin(ang).float()

    cos_m, sin_m = dft_bases()
    win = torch.hann_window(N_FFT)
    # window+DFT folded into strided conv weights, [F, 1, n_fft]
    stft_real_w = (win.view(1, N_FFT) * cos_m.T).unsqueeze(1).contiguous()
    stft_imag_w = (-win.view(1, N_FFT) * sin_m.T).unsqueeze(1).contiguous()

    # kaldi framing: snip_edges=True, frame_length=25 ms -> 400 samples
    fb_win_size = int(SAMPLE_RATE * 25 * 0.001)
    fb_win_shift = int(SAMPLE_RATE * 10 * 0.001)
    frame_w = torch.zeros(fb_win_size, 1, fb_win_size)
    frame_w[torch.arange(fb_win_size), 0, torch.arange(fb_win_size)] = 1.0
    povey = torch.hann_window(fb_win_size, periodic=False).pow(0.85)

    mel_banks, _ = __import__("torchaudio.compliance.kaldi", fromlist=["x"]).get_mel_banks(
        80, N_FFT, float(SAMPLE_RATE), 20.0, 0.0, 100.0, -500.0, 1.0
    )
    mel_banks = F.pad(mel_banks, (0, 1), mode="constant", value=0)  # [80, 257]

    def stft_ri(x):
        """x [B, N] -> real/imag [B, 257, 1+N//hop] (matches torch.stft)."""
        xp = F.pad(x.unsqueeze(1), (N_FFT // 2, N_FFT // 2), mode="reflect")
        return F.conv1d(xp, stft_real_w, stride=HOP), F.conv1d(
            xp, stft_imag_w, stride=HOP
        )

    def istft_ri(real, imag, length):
        """real/imag [B, 257, T] -> waveform [B, length] (matches torch.istft)."""
        bsz, freq, frames = real.shape
        q = N_FFT // HOP
        even = (-1.0) ** torch.arange(N_FFT)
        sig = real[:, 0:1, :].transpose(1, 2)  # DC
        sig = sig + real[:, freq - 1:freq, :].transpose(1, 2) * even.view(1, 1, N_FFT)
        # k = 1 .. freq-2, both real and imaginary parts
        blo = real[:, 1:freq - 1, :].transpose(1, 2)  # [B, T, F-2]
        bhi = imag[:, 1:freq - 1, :].transpose(1, 2)
        cos_in = cos_m[:, 1:freq - 1].transpose(0, 1)  # [F-2, N]
        sin_in = sin_m[:, 1:freq - 1].transpose(0, 1)
        sig = sig + 2.0 * (blo @ cos_in - bhi @ sin_in)
        sig = sig / N_FFT
        sig = sig * win  # analysis window applied on synthesis
        acc = sig.new_zeros(bsz, frames + q - 1, HOP)
        fr = sig.view(bsz, frames, q, HOP)
        for i in range(q):
            acc[:, i:i + frames, :] = acc[:, i:i + frames, :] + fr[:, :, i, :]
        y = acc.reshape(bsz, (frames + q - 1) * HOP)
        w2 = win.pow(2).view(q, HOP)
        env = sig.new_zeros(1, frames + q - 1, HOP)
        for i in range(q):
            env[:, i:i + frames, :] = env[:, i:i + frames, :] + w2[i].view(1, 1, HOP)
        y = y / env.reshape(1, (frames + q - 1) * HOP)
        return y[:, N_FFT // 2:N_FFT // 2 + length]

    def exportable_fbank(wave):
        """wave [1, M] -> [T, 80] log-mel, matching torchaudio kaldi.fbank."""
        wav = wave[0] if wave.dim() == 2 else wave
        frames = F.conv1d(
            wav.view(1, 1, -1), frame_w, stride=fb_win_shift
        ).squeeze(0).transpose(0, 1)  # [T, 400]
        frames = frames - frames.mean(dim=1, keepdim=True)
        off = F.pad(frames.unsqueeze(0), (1, 0), mode="replicate").squeeze(0)
        frames = frames - 0.97 * off[:, :-1]
        frames = frames * povey
        frames = F.pad(frames, (0, N_FFT - fb_win_size))
        real = frames @ cos_m
        imag = -(frames @ sin_m)
        spectrum = real.pow(2) + imag.pow(2)
        energies = torch.mm(spectrum, mel_banks.T)
        eps = torch.tensor(torch.finfo(torch.float32).eps)
        return torch.max(energies, eps).log()

    return {
        "cos_m": cos_m,
        "sin_m": sin_m,
        "win": win,
        "stft_ri": stft_ri,
        "istft_ri": istft_ri,
        "exportable_fbank": exportable_fbank,
    }


def _build_model(model_args: dict, checkpoint: str):
    """Instantiate an ONNX-exportable BSRNN subclass and load the checkpoint.

    Returns ``(model, ops)``.  Exposing the ops lets the split export reuse the
    exact same STFT/ISTFT/fbank arithmetic at its boundaries.
    """
    import torch
    from wesep.utils.checkpoint import load_pretrained_model

    ops = _torch_ops()
    stft_ri, istft_ri = ops["stft_ri"], ops["istft_ri"]

    from wesep.models.bsrnn import BSRNN

    class ExportableBSRNN(BSRNN):
        """BSRNN.forward with torch.stft/istft replaced by exportable ops.

        This is a line-for-line copy of ``wesep.models.bsrnn.BSRNN.forward``;
        only the STFT/ISTFT boundary is substituted.  All learned modules and
        state-dict keys are inherited unchanged.  ``_encode`` / ``_separate``
        are the two halves the split export exposes as separate graphs.
        """

        def _encode(self, spk_emb_input):
            """fbank features [B,T,80] -> spk embedding [B,1,D,1] (+ dummy label)."""
            predict_speaker_lable = torch.tensor(0.0).to(spk_emb_input.device)
            if self.joint_training:
                if not self.spk_feat:
                    if self.feat_type == "consistent":
                        with torch.no_grad():
                            spk_emb_input = self.preEmphasis(spk_emb_input)
                            spk_emb_input = self.spk_encoder(spk_emb_input) + 1e-8
                            spk_emb_input = spk_emb_input.log()
                            spk_emb_input = spk_emb_input - torch.mean(
                                spk_emb_input, dim=-1, keepdim=True)
                            spk_emb_input = spk_emb_input.permute(0, 2, 1)
                tmp = self.spk_model(spk_emb_input)
                spk_emb_input = tmp[-1] if isinstance(tmp, tuple) else tmp
                predict_speaker_lable = self.pred_linear(spk_emb_input)
            spk_embedding = self.spk_transform(spk_emb_input)
            return spk_embedding.unsqueeze(1).unsqueeze(3), predict_speaker_lable

        def _separate(self, wav_input, spk_embedding):
            """mixture [B,N] + embedding [B,1,D,1] -> target [B,N]."""
            batch_size, nsample = wav_input.shape
            nch = 1

            real, imag = stft_ri(wav_input)
            spec_ri = torch.stack([real, imag], 1)  # B,2,F,T
            subband_spec = []
            subband_mix_ri = []
            band_idx = 0
            for i in range(len(self.band_width)):
                subband_spec.append(
                    spec_ri[:, :, band_idx:band_idx + self.band_width[i]].contiguous()
                )
                subband_mix_ri.append(
                    (real[:, band_idx:band_idx + self.band_width[i]],
                     imag[:, band_idx:band_idx + self.band_width[i]])
                )
                band_idx += self.band_width[i]

            subband_feature = []
            for i, bn_func in enumerate(self.BN):
                subband_feature.append(
                    bn_func(subband_spec[i].view(
                        batch_size * nch, self.band_width[i] * 2, -1))
                )
            subband_feature = torch.stack(subband_feature, 1)

            sep_output = self.separator(
                subband_feature, spk_embedding, torch.tensor(nch))

            est_real_parts = []
            est_imag_parts = []
            for i, mask_func in enumerate(self.mask):
                this_output = mask_func(sep_output[:, i]).view(
                    batch_size * nch, 2, 2, self.band_width[i], -1)
                this_mask = this_output[:, 0] * torch.sigmoid(this_output[:, 1])
                mask_real = this_mask[:, 0]
                mask_imag = this_mask[:, 1]
                mix_real, mix_imag = subband_mix_ri[i]
                est_real_parts.append(mix_real * mask_real - mix_imag * mask_imag)
                est_imag_parts.append(mix_real * mask_imag + mix_imag * mask_real)
            est_real = torch.cat(est_real_parts, 1)
            est_imag = torch.cat(est_imag_parts, 1)

            output = istft_ri(est_real, est_imag, nsample)
            output = output.view(batch_size, nch, -1)
            return torch.squeeze(output, dim=1)

        def forward(self, input, embeddings):
            # Kept as the original line-for-line inline body (same op order as
            # the a1 export, so the full graph's onnxSha256 is unchanged).
            # ``_encode``/``_separate`` below are the split-export halves; the
            # boundary parity check asserts they chain to this same output.
            wav_input = input
            spk_emb_input = embeddings
            batch_size, nsample = wav_input.shape
            nch = 1

            real, imag = stft_ri(wav_input)
            spec_ri = torch.stack([real, imag], 1)  # B,2,F,T
            subband_spec = []
            subband_mix_ri = []
            band_idx = 0
            for i in range(len(self.band_width)):
                subband_spec.append(
                    spec_ri[:, :, band_idx:band_idx + self.band_width[i]].contiguous()
                )
                subband_mix_ri.append(
                    (real[:, band_idx:band_idx + self.band_width[i]],
                     imag[:, band_idx:band_idx + self.band_width[i]])
                )
                band_idx += self.band_width[i]

            subband_feature = []
            for i, bn_func in enumerate(self.BN):
                subband_feature.append(
                    bn_func(subband_spec[i].view(
                        batch_size * nch, self.band_width[i] * 2, -1))
                )
            subband_feature = torch.stack(subband_feature, 1)

            predict_speaker_lable = torch.tensor(0.0).to(spk_emb_input.device)
            if self.joint_training:
                if not self.spk_feat:
                    if self.feat_type == "consistent":
                        with torch.no_grad():
                            spk_emb_input = self.preEmphasis(spk_emb_input)
                            spk_emb_input = self.spk_encoder(spk_emb_input) + 1e-8
                            spk_emb_input = spk_emb_input.log()
                            spk_emb_input = spk_emb_input - torch.mean(
                                spk_emb_input, dim=-1, keepdim=True)
                            spk_emb_input = spk_emb_input.permute(0, 2, 1)
                tmp = self.spk_model(spk_emb_input)
                spk_emb_input = tmp[-1] if isinstance(tmp, tuple) else tmp
                predict_speaker_lable = self.pred_linear(spk_emb_input)

            spk_embedding = self.spk_transform(spk_emb_input)
            spk_embedding = spk_embedding.unsqueeze(1).unsqueeze(3)
            sep_output = self.separator(
                subband_feature, spk_embedding, torch.tensor(nch))

            est_real_parts = []
            est_imag_parts = []
            for i, mask_func in enumerate(self.mask):
                this_output = mask_func(sep_output[:, i]).view(
                    batch_size * nch, 2, 2, self.band_width[i], -1)
                this_mask = this_output[:, 0] * torch.sigmoid(this_output[:, 1])
                mask_real = this_mask[:, 0]
                mask_imag = this_mask[:, 1]
                mix_real, mix_imag = subband_mix_ri[i]
                est_real_parts.append(mix_real * mask_real - mix_imag * mask_imag)
                est_imag_parts.append(mix_real * mask_imag + mix_imag * mask_real)
            est_real = torch.cat(est_real_parts, 1)
            est_imag = torch.cat(est_imag_parts, 1)

            output = istft_ri(est_real, est_imag, nsample)
            output = output.view(batch_size, nch, -1)
            return torch.squeeze(output, dim=1), predict_speaker_lable

    model = ExportableBSRNN(**model_args)
    load_pretrained_model(model, checkpoint)
    model.eval()
    return model, ops


def _build_wrapper(model_args: dict, checkpoint: str):
    import torch

    model, ops = _build_model(model_args, checkpoint)
    exportable_fbank = ops["exportable_fbank"]

    class ExportWrapper(torch.nn.Module):
        def __init__(self, model):
            super().__init__()
            self.model = model

        def forward(self, mixture, reference):
            feats = exportable_fbank(reference)
            feats = feats - feats.mean(0)  # CMN, as in Extractor.compute_fbank
            out = self.model(mixture, feats.unsqueeze(0))
            return out[0] if isinstance(out, (tuple, list)) else out

    return ExportWrapper(model).eval()


# --------------------------------------------------------------------------
# split export: several graphs joined at explicit tensor boundaries
# --------------------------------------------------------------------------
def _make_split_modules(model, ops):
    """Build the three split graphs (classes are defined lazily, torch-free import)."""
    import torch

    class _Frontend(torch.nn.Module):
        """reference [1,M] -> CMN'd log-mel features [1,T,80]."""

        def __init__(self, ops):
            super().__init__()
            self._ops = ops

        def forward(self, reference):
            feats = self._ops["exportable_fbank"](reference)  # [T,80]
            feats = feats - feats.mean(0)                      # CMN
            return feats.unsqueeze(0)                          # [1,T,80]

    class _Encoder(torch.nn.Module):
        """features [1,T,80] -> speaker embedding [1,1,D,1]."""

        def __init__(self, model):
            super().__init__()
            self.model = model

        def forward(self, features):
            embedding, _ = self.model._encode(features)
            return embedding

    class _Separator(torch.nn.Module):
        """mixture [1,N] + embedding [1,1,D,1] -> target [1,N]."""

        def __init__(self, model):
            super().__init__()
            self.model = model

        def forward(self, mixture, spk_embedding):
            return self.model._separate(mixture, spk_embedding)

    return {
        "frontend": _Frontend(ops).eval(),
        "encoder": _Encoder(model).eval(),
        "separator": _Separator(model).eval(),
    }


def _export_graph(module, args, path, input_names, output_names, dynamic_axes,
                  opset):
    import torch
    import onnx

    torch.onnx.export(
        module,
        args,
        str(path),
        input_names=input_names,
        output_names=output_names,
        dynamic_axes=dynamic_axes,
        opset_version=opset,
        do_constant_folding=True,
    )
    onnx.checker.check_model(str(path))
    return extract_graph_facts(onnx.load(str(path)))


def export_split(
    checkpoint: str,
    out_dir: str,
    *,
    source_dir: str | None = None,
    source_revision: str | None = None,
    opset: int = OPSET,
    target_max_input_seconds: int = TARGET_MAX_INPUT_SECONDS,
    dummy_mixture_seconds: float = 2.0,
    dummy_reference_seconds: float = 4.0,
) -> dict:
    """Export the wrapper as three graphs joined at explicit tensor boundaries.

    ``frontend``  reference [1,M]                -> features [1,T,80]
    ``encoder``   features  [1,T,80]             -> embedding [1,1,192,1]
    ``separator`` mixture [1,N] + embedding      -> target [1,N]

    The chain computes exactly the same thing as the single full graph; the
    split exists so each boundary can be parity-checked independently and so a
    future checkpoint that breaks one stage does not force a sidecar for the
    whole model.
    """
    checkpoint = str(Path(checkpoint).resolve())
    if Path(checkpoint).is_dir():
        checkpoint = str((Path(checkpoint) / "avg_model.pt").resolve())
    model_dir = Path(checkpoint).parent
    config_path = model_dir / "config.yaml"
    if not Path(checkpoint).is_file():
        raise SystemExit("CAUSE=checkpoint-missing — %s" % checkpoint)
    if not config_path.is_file():
        raise SystemExit("CAUSE=config-missing — expected %s next to checkpoint" % config_path)

    source_root = _prepare_source(source_dir)
    import yaml
    import torch

    cfg = yaml.safe_load(open(config_path, "r", encoding="utf-8"))
    model_args = dict(cfg["model_args"]["tse_model"])
    model_args["spk_model_init"] = False  # checkpoint already carries the speaker encoder

    torch.manual_seed(0)
    model, ops = _build_model(model_args, checkpoint)
    modules = _make_split_modules(model, ops)

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    dummy_mix = torch.zeros(1, int(SAMPLE_RATE * dummy_mixture_seconds))
    dummy_ref = torch.zeros(1, int(SAMPLE_RATE * dummy_reference_seconds))

    graphs = [
        {
            "stage": "frontend",
            "file": "frontend.onnx",
            "module": modules["frontend"],
            "args": (dummy_ref,),
            "input_names": ["reference"],
            "output_names": ["features"],
            "dynamic_axes": {"reference": {1: "reference_len"},
                             "features": {1: "frames"}},
        },
        {
            "stage": "encoder",
            "file": "encoder.onnx",
            "module": modules["encoder"],
            "args": (torch.zeros(1, 300, 80),),
            "input_names": ["features"],
            "output_names": ["embedding"],
            "dynamic_axes": {"features": {1: "frames"}},
        },
        {
            "stage": "separator",
            "file": "separator.onnx",
            "module": modules["separator"],
            "args": (dummy_mix, torch.zeros(1, 1, 192, 1)),
            "input_names": ["mixture", "spk_embedding"],
            "output_names": ["target"],
            "dynamic_axes": {"mixture": {1: "mixture_len"},
                             "target": {1: "target_len"}},
        },
    ]

    facts_by_stage = {}
    graph_records = []
    for g in graphs:
        path = out / g["file"]
        facts = _export_graph(
            g["module"], g["args"], path, g["input_names"], g["output_names"],
            g["dynamic_axes"], opset,
        )
        facts_by_stage[g["stage"]] = facts
        graph_records.append({
            "stage": g["stage"],
            "file": g["file"],
            "sha256": sha256_file(path),
            "bytes": os.path.getsize(path),
            "inputNames": list(g["input_names"]),
            "outputNames": list(g["output_names"]),
            "inputs": facts["inputs"],
            "outputs": facts["outputs"],
            "dynamicAxes": facts["dynamicAxes"],
        })

    # A boundary is the tensor handed from one graph to the next.  Each one is
    # a parity case: the split export is only accepted when every boundary has
    # been checked against the Python reference (recorded by boundary_parity).
    boundaries = [
        {
            "stage": "frontend",
            "between": "reference -> features",
            "tensor": "features",
            "parityCase": "frontend",
            "criteria": "maxAbsDiff/meanAbsDiff",
        },
        {
            "stage": "encoder",
            "between": "features -> embedding",
            "tensor": "embedding",
            "parityCase": "encoder",
            "criteria": "maxAbsDiff/meanAbsDiff",
        },
        {
            "stage": "separator",
            "between": "mixture+embedding -> target",
            "tensor": "target",
            "parityCase": "separator",
            "criteria": "maxAbsDiff/meanAbsDiff",
        },
    ]

    runtime = {
        "torch": torch.__version__,
        "torchaudio": __import__("torchaudio").__version__,
        "onnx": __import__("onnx").__version__,
        "onnxruntime": _ort_version(),
        "python": sys.version.split()[0],
    }
    metadata = {
        "schemaVersion": SCHEMA_VERSION,
        "family": "wesep-bsrnn-ecapa",
        "exportMode": "split",
        "sourceRevision": _source_revision(source_root, source_revision),
        "checkpointSha256": sha256_file(checkpoint),
        "checkpointBytes": os.path.getsize(checkpoint),
        "opset": opset,
        "sampleRate": SAMPLE_RATE,
        "channels": CHANNELS,
        "referenceRequired": True,
        "referenceMinSeconds": REFERENCE_MIN_SECONDS,
        "referenceMaxSeconds": REFERENCE_MAX_SECONDS,
        "targetMaxInputSeconds": int(target_max_input_seconds),
        "maxInputSeconds": int(target_max_input_seconds),
        "supportedSeconds": None,
        "degraded": True,
        "measurementStatus": "unmeasured",
        "outputNormalization": "raw",
        "outputLengthRule": "target length equals mixture length",
        "graphs": graph_records,
        "boundaries": boundaries,
        "runtime": runtime,
        "notes": (
            "Split export: frontend (kaldi log-mel fbank + CMN), encoder "
            "(ECAPA), separator (BSRNN + ISTFT).  Chaining the three graphs "
            "reproduces the full wrapper; each boundary is a parity case "
            "checked by tools/export/boundary_parity.py.  STFT/ISTFT and the "
            "fbank rfft are realised as exportable conv/DFT ops."
        ),
    }
    write_json_atomic(out / "metadata.json", metadata)
    return metadata


def export_model(
    checkpoint: str,
    out_dir: str,
    *,
    source_dir: str | None = None,
    source_revision: str | None = None,
    opset: int = OPSET,
    target_max_input_seconds: int = TARGET_MAX_INPUT_SECONDS,
    dummy_mixture_seconds: float = 2.0,
    dummy_reference_seconds: float = 4.0,
) -> dict:
    checkpoint = str(Path(checkpoint).resolve())
    if Path(checkpoint).is_dir():
        checkpoint = str((Path(checkpoint) / "avg_model.pt").resolve())
    model_dir = Path(checkpoint).parent
    config_path = model_dir / "config.yaml"
    if not Path(checkpoint).is_file():
        raise SystemExit("CAUSE=checkpoint-missing — %s" % checkpoint)
    if not config_path.is_file():
        raise SystemExit("CAUSE=config-missing — expected %s next to checkpoint" % config_path)

    source_root = _prepare_source(source_dir)
    import yaml
    import torch
    import onnx

    cfg = yaml.safe_load(open(config_path, "r", encoding="utf-8"))
    model_args = dict(cfg["model_args"]["tse_model"])
    model_args["spk_model_init"] = False  # checkpoint already carries the speaker encoder

    torch.manual_seed(0)
    wrapper = _build_wrapper(model_args, checkpoint)

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    onnx_path = out / "model.onnx"
    dummy_mix = torch.zeros(1, int(SAMPLE_RATE * dummy_mixture_seconds))
    dummy_ref = torch.zeros(1, int(SAMPLE_RATE * dummy_reference_seconds))

    torch.onnx.export(
        wrapper,
        (dummy_mix, dummy_ref),
        str(onnx_path),
        input_names=["mixture", "reference"],
        output_names=["target"],
        dynamic_axes={
            "mixture": {1: "mixture_len"},
            "reference": {1: "reference_len"},
            "target": {1: "target_len"},
        },
        opset_version=opset,
        do_constant_folding=True,
    )
    onnx.checker.check_model(str(onnx_path))
    graph = onnx.load(str(onnx_path))
    facts = extract_graph_facts(graph)

    runtime = {
        "torch": torch.__version__,
        "torchaudio": __import__("torchaudio").__version__,
        "onnx": onnx.__version__,
        "onnxruntime": _ort_version(),
        "python": sys.version.split()[0],
    }
    metadata = {
        "schemaVersion": SCHEMA_VERSION,
        "family": "wesep-bsrnn-ecapa",
        "sourceRevision": _source_revision(source_root, source_revision),
        "checkpointSha256": sha256_file(checkpoint),
        "onnxSha256": sha256_file(onnx_path),
        "checkpointBytes": os.path.getsize(checkpoint),
        "onnxBytes": os.path.getsize(onnx_path),
        "opset": facts["opsets"].get("ai.onnx", opset),
        "sampleRate": SAMPLE_RATE,
        "channels": CHANNELS,
        "referenceRequired": True,
        "referenceMinSeconds": REFERENCE_MIN_SECONDS,
        "referenceMaxSeconds": REFERENCE_MAX_SECONDS,
        "targetMaxInputSeconds": int(target_max_input_seconds),
        "maxInputSeconds": int(target_max_input_seconds),
        "supportedSeconds": None,
        "degraded": True,
        "measurementStatus": "unmeasured",
        "outputNormalization": "raw",
        "inputNames": {"mixture": "mixture", "reference": "reference"},
        "outputName": "target",
        "inputShapes": {k: v for k, v in facts["inputs"].items()},
        "outputShapes": {k: v for k, v in facts["outputs"].items()},
        "dynamicAxes": facts["dynamicAxes"],
        "outputLengthRule": "target length equals mixture length",
        "exportMode": "full",
        "runtime": runtime,
        "notes": (
            "Complete wrapper: kaldi log-mel fbank + CMN, ECAPA encoder, BSRNN "
            "separator, ISTFT, raw output. STFT/ISTFT are realised as "
            "exportable conv/DFT ops (torch.fft.rfft and torch.istft have no "
            "ONNX symbolic). degraded=true until check_max_input.py measures "
            "the real supported length."
        ),
    }
    validate_metadata(metadata)
    write_json_atomic(out / "metadata.json", metadata)
    return metadata


def _ort_version() -> str:
    try:
        import onnxruntime

        return onnxruntime.__version__
    except Exception:  # pragma: no cover
        return "unavailable"


# --------------------------------------------------------------------------
# self-check: everything is read back from the graph and the files
# --------------------------------------------------------------------------
def self_check(out_dir: str) -> dict:
    import onnx

    out = Path(out_dir)
    meta_path = out / "metadata.json"
    onnx_path = out / "model.onnx"
    if not meta_path.is_file():
        raise SystemExit("CAUSE=metadata-missing — %s" % meta_path)
    if not onnx_path.is_file():
        raise SystemExit("CAUSE=onnx-missing — %s" % onnx_path)

    meta = load_metadata(meta_path)
    validate_metadata(meta)

    # Hash first: a tampered file must be reported as a hash mismatch, not as
    # an opaque protobuf parse error from a truncated/corrupt graph.
    actual_sha = sha256_file(onnx_path)
    if meta["onnxSha256"] != actual_sha:
        print("SELF-CHECK FAIL: onnxSha256 mismatch: metadata=%s file=%s"
              % (meta["onnxSha256"], actual_sha), file=sys.stderr)
        raise SystemExit(1)

    try:
        graph = onnx.load(str(onnx_path))
        onnx.checker.check_model(graph)
    except Exception as exc:
        print("SELF-CHECK FAIL: graph unreadable: %s" % exc, file=sys.stderr)
        raise SystemExit(1)
    facts = extract_graph_facts(graph)

    errors = []
    if meta["opset"] != facts["opsets"].get("ai.onnx"):
        errors.append("opset mismatch: metadata=%s graph=%s"
                      % (meta["opset"], facts["opsets"].get("ai.onnx")))
    for role in ("mixture", "reference"):
        name = meta["inputNames"][role]
        if name not in facts["inputs"]:
            errors.append("input %r declared in metadata is absent from graph" % name)
    if meta["outputName"] not in facts["outputs"]:
        errors.append("output %r declared in metadata is absent from graph" % meta["outputName"])
    if meta["dynamicAxes"] != facts["dynamicAxes"]:
        errors.append("dynamicAxes mismatch: metadata=%s graph=%s"
                      % (meta["dynamicAxes"], facts["dynamicAxes"]))
    if meta["sampleRate"] != SAMPLE_RATE or meta["channels"] != CHANNELS:
        errors.append("sampleRate/channels must be %s/%s" % (SAMPLE_RATE, CHANNELS))
    if not (1 <= int(meta["maxInputSeconds"]) <= int(meta["targetMaxInputSeconds"])):
        errors.append("maxInputSeconds out of range")
    if meta["measurementStatus"] == "measured":
        expect_degraded = int(meta["supportedSeconds"]) < int(meta["targetMaxInputSeconds"])
        if bool(meta["degraded"]) != expect_degraded:
            errors.append("degraded flag inconsistent with supportedSeconds")
        if int(meta["maxInputSeconds"]) != min(int(meta["supportedSeconds"]),
                                               int(meta["targetMaxInputSeconds"])):
            errors.append("maxInputSeconds is not the measured supported length")
    if errors:
        for e in errors:
            print("SELF-CHECK FAIL: " + e, file=sys.stderr)
        raise SystemExit(1)

    print("self-check ok: onnxSha256=%s opset=%s inputs=%s outputs=%s maxInputSeconds=%s degraded=%s"
          % (actual_sha, meta["opset"], facts["inputs"], facts["outputs"],
             meta["maxInputSeconds"], meta["degraded"]))
    return {"metadata": meta, "facts": facts}


# --------------------------------------------------------------------------
def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--checkpoint", help="path to avg_model.pt (config.yaml must be a sibling)")
    ap.add_argument("--out", help="output directory")
    ap.add_argument("--source-dir", default=None,
                    help="WeSep repo root (or set WESEP_SRC)")
    ap.add_argument("--source-revision", default=None,
                    help="upstream WeSep git revision (default: git -C source-dir HEAD)")
    ap.add_argument("--opset", type=int, default=OPSET)
    ap.add_argument("--max-input-seconds", type=int, default=TARGET_MAX_INPUT_SECONDS)
    ap.add_argument("--mode", default="full", choices=["full", "split"],
                    help="full = single wrapper graph; split is owned by task wesep-a3")
    ap.add_argument("--self-check", metavar="DIR",
                    help="only re-verify an existing export directory")
    args = ap.parse_args(argv)

    if args.self_check:
        self_check(args.self_check)
        return 0
    # The documented AC invocation omits --checkpoint/--source-dir: fall back to
    # the same environment names the rest of the toolchain uses.
    checkpoint = args.checkpoint or os.environ.get("WESEP_CHECKPOINT")
    source_dir = args.source_dir or os.environ.get("WESEP_SRC")
    if not checkpoint or not args.out:
        ap.error("--checkpoint (or WESEP_CHECKPOINT) and --out are required "
                 "unless --self-check is used")

    if args.mode == "split":
        meta = export_split(
            checkpoint,
            args.out,
            source_dir=source_dir,
            source_revision=args.source_revision,
            opset=args.opset,
            target_max_input_seconds=args.max_input_seconds,
        )
        print(json.dumps({
            "exportMode": meta["exportMode"],
            "checkpointSha256": meta["checkpointSha256"],
            "sourceRevision": meta["sourceRevision"],
            "opset": meta["opset"],
            "graphs": [{"stage": g["stage"], "file": g["file"], "sha256": g["sha256"]}
                       for g in meta["graphs"]],
            "boundaries": [b["stage"] for b in meta["boundaries"]],
        }, indent=2))
        return 0

    meta = export_model(
        checkpoint,
        args.out,
        source_dir=source_dir,
        source_revision=args.source_revision,
        opset=args.opset,
        target_max_input_seconds=args.max_input_seconds,
    )
    print(json.dumps({k: meta[k] for k in (
        "onnxSha256", "checkpointSha256", "sourceRevision", "opset",
        "inputNames", "outputName", "maxInputSeconds", "degraded")}, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
