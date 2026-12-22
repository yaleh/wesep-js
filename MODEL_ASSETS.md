# Model assets

`wesep-js` is the **runtime library**. The npm package contains loading and
validation code only; it intentionally contains **no model weights**
(`*.onnx`, `*.pt`, `*.bin`, `*.safetensors`).

The model asset is released from the separate project:

```text
../wesep-model-release      # local scaffold; its source.json pins this repo
```

The model is publicly available from Hugging Face:
[`yaleh/wesep-bsrnn-ecapa-onnx`](https://huggingface.co/yaleh/wesep-bsrnn-ecapa-onnx).
Pin revision `53aff5334daee94489e2982e290b00a1a9380fa5` for reproducible
installs and verify the package with `sha256sum -c sha256sums`. The model card
uses `license: other`; an owner risk-acceptance record is published, while the
VoxCeleb1 checkpoint's exact redistribution license remains **unconfirmed**.
See [`docs/LICENSE-AUDIT.md`](docs/LICENSE-AUDIT.md) and the model repository's
[`THIRD_PARTY_NOTICES`](https://huggingface.co/yaleh/wesep-bsrnn-ecapa-onnx/blob/main/THIRD_PARTY_NOTICES).

## Model package

The runtime consumes a local model package, installed by the caller:

```text
wesep-bsrnn-ecapa-onnx/
  model.onnx
  metadata.json
  LICENSE
  THIRD_PARTY_NOTICES
  sha256sums
```

`modelDir` must be an absolute path. `WeSepExtractor.load()` verifies every
file listed in `sha256sums`; `metadata.json.onnxSha256` must equal the actual
`model.onnx` SHA-256. The library does not download weights and accepts no
relative path.

## Release provenance

The release project pins the exact `wesep-js` commit, exporter checksum,
checkpoint checksum, ONNX/metadata checksums, and parity criteria/report
checksums in its `source.json`. The current release candidate is
`model-v1.0.0`:

| Artifact | SHA-256 |
|---|---|
| `model.onnx` (115,077,333 bytes) | `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712` |
| checkpoint `avg_model.pt` | `3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5` |

The release project owns `model-card/README.md`, `LICENSE`,
`THIRD_PARTY_NOTICES`, `CHANGES.md`, staging/verification scripts, and the
`evidence/` records. Model weights stay outside git; staging lives under
`~/.local/share/wesep-model-release/staging/`.

See [`docs/PLAN.md`](docs/PLAN.md) §4.3 for the model-package contract.
