---
id: wesep-b6-npm-release
title: B6 发布 wesep-js 0.1.0（不含权重，G1 达标后）
status: needs-human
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

- [x] `npm test` 退出 0
- [x] `npm pack --dry-run --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const bad=j[0].files.filter(f=>/\\.(onnx|pt|bin|safetensors)$/.test(f.path));if(bad.length)throw new Error("CAUSE=weights-in-package — "+bad.map(f=>f.path).join(","));console.log("pack ok")})'` 输出 `pack ok`
- [x] `npm publish --dry-run` 退出 0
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

## 验证记录

- 复核日期 2026-12-22；实现提交 `36e3ef2e724b649f86f7b833cf75fd1a3fb56c74`（`task/wesep-b6-npm-release`）；worktree 内 `git merge --no-edit develop` → `Already up to date.`（develop 6ff0b20）。
- AC1 `npm test` → exit 0；44 tests / 0 fail（新增 `test/package.test.ts` 4 条：publishable manifest、entry points 已构建、tarball 无权重/开发树、tarball 含 dist/notices/docs）。
- AC2 原命令逐字执行 → 输出 `pack ok`，exit 0。`npm pack --dry-run --json` 共 12 个文件：`dist/index.js`、`dist/index.d.ts`、6 个 `dist/**/*.d.ts`、`README.md`、`CHANGELOG.md`、`THIRD_PARTY_NOTICES`、`package.json`；无 `*.onnx|*.pt|*.bin|*.safetensors`。测试夹具 `test/fixtures/**/*.onnx` 因 `.npmignore` 排除 `test/` 而不入包。
- AC3 `npm publish --dry-run` → exit 0（`+ wesep-js@0.1.0`，total files: 12；仅 dry-run，未向 registry 写入）。
- AC4 未满足（待外部）：包未发布，无法从 registry 执行 `npm install wesep-js@0.1.0`。本地等价预检（≠ AC4）：`npm pack` 出 tarball 后在干净目录安装，Node 22.18.0 与 24.21.0 均 `import('wesep-js')` + `loadModelPackage()` + `WeSepExtractor.load({ runtime: stub })` + `info()` 成功（family=wesep-bsrnn-ecapa、threads=2、opset=17、modelSha256=`e5852d4eda90155a18b46222042bc36f1752daaf881dd06c9cb483535057add5`）；类型侧由独立 TS 消费者 `tsc --noEmit`（skipLibCheck=false）通过。
- AC5 未满足：无发布提交，未创建 `v0.1.0` tag（不把 tag 指向未发布提交）。
- 构建契约：Node 不允许在 `node_modules` 内剥离类型（实测 `ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`），故 `prepack` 产出 `dist/index.js`（esbuild ESM bundle，外部化 `onnxruntime-node`）+ `dist/index.d.ts`（tsc `emitDeclarationOnly` 后把 `.ts` 说明符重写为 `.js`）。
- 预合并闸：`registry-bare-filename-scan --check --root <wt>` → exit 1；`--scan` → `0 script(s) referenced by bare filename in 12 carrier(s) (universe 0)`，exit 1 是 known-sample carrier 缺失（本仓无 `plugin/scripts/quay-deliver.ts`），非本任务 bare-pin。`anti-drift-touches-check --task wesep-b6-npm-release --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`。
- 迭代验证：`worker-driver --verify-run` → `classification=not-evaluated, reason=no-scoped-command-declared, mustFix=[]`；`--verify-rerun` → `state=not-evaluated`（无 must-fix）。

## 发布阻塞（needs-human）

### 1. 许可门仍为红（B5 阻塞，任务 DoD 禁止发布）

- 2026-12-22 在本任务 worktree 实跑 `python3 tools/export/license_check.py --gate` → exit 1：`license-audit-gate: BLOCKED (1 component(s) unconfirmed)`；`voxceleb1-checkpoint` 的再分发许可原文缺失（出版方仅 ModelScope 数据集卡声明，归档内无 LICENSE；上游 VoxCeleb1 两处表述不一致且 VGG 音频已下架）。`docs/LICENSE-AUDIT.md` 的发布门为 `release_blocked: true`。
- 该阻塞只能由人或法务裁定后更新许可原文与审计记录；执行者不得放宽 DoD 或代勾 AC4。

### 2. 发布授权与仓库地址（待外部）

- 发布动作需人授权与 npm 凭据（AC4 原文即「待外部」）。
- 本仓库未配置 git remote，`package.json` 未写 `repository`（不臆造地址）；需先建立公开仓库再补字段并重新打包。
- 上述两项解除后，由人执行：`npm publish` → 干净目录 `npm install wesep-js@0.1.0` 验证 `load()` + `info()` → `git tag v0.1.0` 指向发布提交，然后重跑本任务 AC4/AC5。

### ADR-007 暗轴记录

该轴仍暗,理由:本任务只调整 npm 包元数据/构建产物/忽略清单、README/CHANGELOG 与包契约测试，未改动 src/ 模块图或依赖方向，未运行 ArchGuard 图轴测量。

## Blocker

**2026-12-22T03:30:24.802Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/5，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：a78f1ae8-b1cc-494c-994a-04f7c9d429d6
