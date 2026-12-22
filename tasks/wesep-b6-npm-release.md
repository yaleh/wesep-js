---
id: wesep-b6-npm-release
title: B6 发布 wesep-js 0.1.0（不含权重，G1 达标后）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-a2-parity-thresholds
  - wesep-b2-extractor
  - wesep-b3-audio-errors
  - wesep-b4-failure-tests
  - wesep-b5-license-audit
---
## Proposal

发布 `wesep-js@0.1.0` 到 npm：`package.json` 提供正确的 `main`/`types`/`exports`，包内不含任何模型权重（`*.onnx`、`*.pt`、`*.bin`），并绑定仓库地址与文档。发布前必须 `npm test` 全绿且 G1 的 parity 达标（G1 未达标不发布）；发布动作本身需人授权后执行。发布后用干净目录 `npm install wesep-js` 实际加载并调用 `info()` 验证可安装性，再打 `v0.1.0` tag。

## AC

- [ ] `npm test` 退出 0
- [ ] `npm pack --dry-run --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const bad=j[0].files.filter(f=>/\\.(onnx|pt|bin|safetensors)$/.test(f.path));if(bad.length)throw new Error("CAUSE=weights-in-package — "+bad.map(f=>f.path).join(","));console.log("pack ok")})'` 输出 `pack ok`
- [ ] `npm publish --dry-run` 退出 0
- [ ] 人授权后在干净目录执行 `npm install wesep-js@0.1.0` 并成功 `info()`（待外部：发布凭据与对外发布需人确认）
- [ ] `git tag v0.1.0` 存在且指向发布提交

## DoD

`0.1.0` 真实发布到 npm；干净目录安装后可 `load()` + `info()`；npm 包不含权重；README/仓库地址绑定；tag 与发布提交一致。G1 未达标或 B5 有阻塞时不得发布。

## Touches

- `package.json`
- `package-lock.json`
- `.npmignore`
- `README.md`
- `CHANGELOG.md`
- `test/package.test.ts`
- `tasks/wesep-b6-npm-release.md`
