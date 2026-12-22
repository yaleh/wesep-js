# `model-pkg` fixture

Synthetic model package with the same on-disk shape as an installed WeSep
package (`docs/PLAN.md` §4.3):

```text
model.onnx
metadata.json
LICENSE
THIRD_PARTY_NOTICES
sha256sums
```

`sha256sums` is the package's only identity: it pins `model.onnx`,
`metadata.json`, `LICENSE` and `THIRD_PARTY_NOTICES`, and loading re-hashes every
listed file. `metadata.json` additionally records `onnxSha256`, which must equal
the pinned hash of `model.onnx`.

The bytes are synthetic. `model.onnx` is a placeholder that is never passed to
ONNX Runtime, and `LICENSE` / `THIRD_PARTY_NOTICES` contain no upstream text.

Tests copy this directory to a temporary location before tampering. Do not edit
a pinned file without regenerating `sha256sums` (and, for `model.onnx`, the
`onnxSha256` field in `metadata.json`).
