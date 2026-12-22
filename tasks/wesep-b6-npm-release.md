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

- [x] `npm test` 退出 0
- [x] `npm pack --dry-run --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const bad=j[0].files.filter(f=>/\\.(onnx|pt|bin|safetensors)$/.test(f.path));if(bad.length)throw new Error("CAUSE=weights-in-package — "+bad.map(f=>f.path).join(","));console.log("pack ok")})'` 输出 `pack ok`
- [x] `npm publish --dry-run` 退出 0
- [x] 干净目录 `npm install wesep-js@0.1.0` 成功，并通过 `loadModelPackage()` + `WeSepExtractor.load()` 调用 `info()`（发布已由账户持有人完成，2FA 阻塞解除）
- [x] `git tag v0.1.0` 存在且指向发布提交 `d9b05d7`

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

- 复核日期 2026-12-22（第二轮续做）；分支 `task/wesep-b6-npm-release`，merge develop `42be316` 后 head 提交 `d9b05d7`（包内 tarball shasum `5f44823a43787f71deeabf0df68579d4f91c9ba8`）。
- 合并冲突（`package.json` / `package-lock.json`）按语义并集解决：`"."` 入口保留本分支的 `dist/index.js` + `dist/index.d.ts`（types/import/default），同时保留 develop 的 `"./web": "./src/index.web.ts"`、`bin.wesep-js`、`cli`/`demo:web` 等脚本与 `playwright-core` devDependency；新增 `build:cli` 把 `src/cli.ts` 构建为 `dist/cli.js`，使声明的 `bin` 目标真实存在。`npm install` 重算 lockfile。`docs/LICENSE-AUDIT.md`、`evidence/license-signoff.json`、`tools/export/license_check.py` 由 develop 干净合入。
- 发布门：`python3 tools/export/license_check.py --gate` → **exit 0** `license-audit-gate: OK by explicit human risk acceptance; 1 component(s) remain unconfirmed` / `approved by Yale Huang on 2026-12-22T06:50:10Z`。B5 的发布阻塞由记录在案的项目所有者风险接受解除（`voxceleb1-checkpoint` 仍为 `unconfirmed`，风险已书面接受）；G1 依赖 `wesep-a2-parity-thresholds` 已完成且 parity `overall.pass=true`。故任务 DoD 的「B5 有阻塞不得发布」不再成立。
- AC1 `npm test` → exit 0；合并后 98 tests / 0 fail / 0 skip。
- AC2 原命令逐字执行 → 输出 `pack ok`，exit 0。tarball 14 files：`dist/index.js`、`dist/index.d.ts`、`dist/cli.js`、6 个 `dist/**/*.d.ts`、`README.md`、`CHANGELOG.md`、`MODEL_ASSETS.md`、`THIRD_PARTY_NOTICES`、`package.json`；无 `*.onnx|*.pt|*.bin|*.safetensors`。
- AC3 `npm publish --dry-run` → exit 0（`+ wesep-js@0.1.0`，total files: 14，仅 dry-run）。
- AC4/AC5 已在第三轮（2026-12-22）真实发布后完成，见下「发布完成记录」。

### 发布完成记录（2026-12-22 第三轮）

- 发布事实（registry 读数）：`npm view wesep-js@0.1.0 version dist.tarball dist.shasum time` → `version=0.1.0`、`dist.tarball=https://registry.npmjs.org/wesep-js/-/wesep-js-0.1.0.tgz`、`dist.shasum=c8169ecf083ee0702d9b18ab5857f711426414be`、`time['0.1.0']=2026-12-22T09:55:31.448Z`。发布由 npm 账户持有人（`yalehwang`，发布强制 2FA）完成，上轮 EOTP 阻塞解除。
- 发布提交对应：registry tarball 解包后 14 个文件与工作树 head `d9b05d7` 的 `npm pack` 结果**逐文件 sha256 完全一致**（`diff -r` 无差异）；两 tarball 的 gzip 字节长度不同（registry 29880 B vs local 30122 B）仅为压缩元数据差异，内容相同。故发布提交 = `d9b05d7ef10771285a883f3b85eb9c37ca6d5a35`。
- AC4：新建空目录执行 `npm install --no-audit --no-fund wesep-js@0.1.0` → **exit 0**（added 26 packages），解析入口为 `<install>/node_modules/wesep-js/dist/index.js`；随后对 `test/fixtures/model-pkg` 执行 `loadModelPackage()`（4 个文件哈希校验通过）+ `WeSepExtractor.load()` + `info()` → **exit 0**，`info()` 返回 `{"family":"wesep-bsrnn-ecapa","sourceRevision":"fixture-b1-0001","modelSha256":"e5852d4eda90155a18b46222042bc36f1752daaf881dd06c9cb483535057add5","opset":17,"outputNormalization":"raw","threads":1,"requestedThreads":1,"runtime":{"name":"onnxruntime-node","version":"1.20.1"},"limits":{"referenceMinSeconds":3,"referenceMaxSeconds":10,"maxInputSeconds":60}}`。模型包为仓库测试夹具（权重本不在 npm 包内，符合包契约），加载/校验/`info()` 路径均走真实安装产物。
- AC5：`git tag -a v0.1.0 d9b05d7` 创建于发布提交；`git rev-parse v0.1.0^{commit}` = `d9b05d7ef10771285a883f3b85eb9c37ca6d5a35`，`git tag -l v0.1.0` 输出 `v0.1.0`。tag 仅存在于本地仓库（未推送到 origin；本轮未执行 push）。
- 仓库地址绑定：`package.json` 新增 `repository`=`git+https://github.com/yaleh/wesep-js.git`、`homepage`、`bugs`；`git remote -v` 已有 origin `https://github.com/yaleh/wesep-js`。README「发布状态」与 CHANGELOG 更新为 0.1.0 发布形态并写明风险接受依据。
- 预合并闸（第二轮读数）：`registry-bare-filename-scan --check --root <wt>` → exit 1，输出 `known-sample supervisor-bus-identity.sh not found by scan (carrier plugin/scripts/quay-deliver.ts ...)`：本仓无 `plugin/scripts/quay-deliver.ts`，属 known-sample carrier 缺失的自检红，非本任务 bare-pin；`anti-drift-touches-check --task wesep-b6-npm-release --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`。
- 预合并闸（第三轮复跑）：merge develop（`741b42d`）→ 干净合并，head `79cfbe3`；`registry-bare-filename-scan --check` 仍 exit 1（同上 known-sample carrier 缺失，非本仓 predicate 红）；`--check-delta develop` → exit 3 `NOT-EVALUATED: ... no plugin/scripts universe under <wt>`；`anti-drift-touches-check --merge-target develop` → exit 0 `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`；合并后 `npm test` → exit 0，98/98 pass。

## 发布阻塞（原 needs-human，现已解除）

### npm 2FA（EOTP）——已由账户持有人完成发布

- 上轮 `npm publish` 返回 `EOTP`（强制 2FA），worker 无法代取 OTP，故未勾选 AC4/AC5。
- 本轮 registry 显示 `wesep-js@0.1.0` 已于 `2026-12-22T09:55:31.448Z` 发布；发布内容与 `d9b05d7` 逐文件一致。AC4（干净安装 + `info()`）与 AC5（`v0.1.0` tag）均已按上事实验证并勾选。

### ADR-007 暗轴记录

该轴仍暗,理由:本任务只调整 npm 包元数据/构建产物/忽略清单、README/CHANGELOG 与包契约测试，未改动 src/ 模块图或依赖方向，未运行 ArchGuard 图轴测量。

## Blocker

无。上轮「worker 未落地（AC 未全勾 3/5）」记录已解除：AC 5/5 均已按 registry/tag/干净安装的真实读数验证；`task_check` 返回 `ok:true, acChecked:5/5`。
