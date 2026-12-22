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
- [ ] 人授权后在干净目录执行 `npm install wesep-js@0.1.0` 并成功 `info()`（待外部：npm 2FA 一次性密码只能由账户持有人提供）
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

- 复核日期 2026-12-22（第二轮续做）；分支 `task/wesep-b6-npm-release`，merge develop `42be316` 后 head 提交 `d9b05d7`（包内 tarball shasum `5f44823a43787f71deeabf0df68579d4f91c9ba8`）。
- 合并冲突（`package.json` / `package-lock.json`）按语义并集解决：`"."` 入口保留本分支的 `dist/index.js` + `dist/index.d.ts`（types/import/default），同时保留 develop 的 `"./web": "./src/index.web.ts"`、`bin.wesep-js`、`cli`/`demo:web` 等脚本与 `playwright-core` devDependency；新增 `build:cli` 把 `src/cli.ts` 构建为 `dist/cli.js`，使声明的 `bin` 目标真实存在。`npm install` 重算 lockfile。`docs/LICENSE-AUDIT.md`、`evidence/license-signoff.json`、`tools/export/license_check.py` 由 develop 干净合入。
- 发布门：`python3 tools/export/license_check.py --gate` → **exit 0** `license-audit-gate: OK by explicit human risk acceptance; 1 component(s) remain unconfirmed` / `approved by Yale Huang on 2026-12-22T06:50:10Z`。B5 的发布阻塞由记录在案的项目所有者风险接受解除（`voxceleb1-checkpoint` 仍为 `unconfirmed`，风险已书面接受）；G1 依赖 `wesep-a2-parity-thresholds` 已完成且 parity `overall.pass=true`。故任务 DoD 的「B5 有阻塞不得发布」不再成立。
- AC1 `npm test` → exit 0；合并后 98 tests / 0 fail / 0 skip。
- AC2 原命令逐字执行 → 输出 `pack ok`，exit 0。tarball 14 files：`dist/index.js`、`dist/index.d.ts`、`dist/cli.js`、6 个 `dist/**/*.d.ts`、`README.md`、`CHANGELOG.md`、`MODEL_ASSETS.md`、`THIRD_PARTY_NOTICES`、`package.json`；无 `*.onnx|*.pt|*.bin|*.safetensors`。
- AC3 `npm publish --dry-run` → exit 0（`+ wesep-js@0.1.0`，total files: 14，仅 dry-run）。
- AC4 未满足（待外部）：真实 `npm publish` → exit 1 `npm error code EOTP — This operation requires a one-time password`。npm 账户（`npm whoami` = `yalehwang`）对发布强制 2FA，OTP 只能由账户持有人提供，执行者无法代替。已确认包名未被占用：`npm view wesep-js` → E404（可用）。
- AC5 未满足：因未真实发布，未创建 `v0.1.0` tag（不把 tag 指向未发布提交）。
- 仓库地址绑定：`package.json` 新增 `repository`=`git+https://github.com/yaleh/wesep-js.git`、`homepage`、`bugs`；`git remote -v` 已有 origin `https://github.com/yaleh/wesep-js`。README「发布状态」与 CHANGELOG 更新为 0.1.0 发布形态并写明风险接受依据。
- 预合并闸：`registry-bare-filename-scan --check --root <wt>` → exit 1，输出 `known-sample supervisor-bus-identity.sh not found by scan (carrier plugin/scripts/quay-deliver.ts ...)`：本仓无 `plugin/scripts/quay-deliver.ts`，属 known-sample carrier 缺失的自检红，非本任务 bare-pin（与上轮一致）。`anti-drift-touches-check --task wesep-b6-npm-release --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`。

## 发布阻塞（needs-human）

### npm 2FA（EOTP）——发布动作需账户持有人执行

- 发布门已绿、包名可用、凭据已配置，唯一剩余阻塞是 npm 对 `publish` 强制的一次性密码：`npm publish` 返回 `EOTP`，需账户持有人在浏览器/认证器上生成 OTP。执行者（worker）无法代取 OTP，且不得伪造。该阻塞不改变任务定义，也不得据此勾选 AC4/AC5。
- 解阻塞由人执行（在 `/data/home/yale/work/wesep-js-worktrees/wesep-b6-npm-release`，head `d9b05d7`）：
  1. `npm publish`（输入 OTP）——发布 14 文件、tarball shasum `5f44823a43787f71deeabf0df68579d4f91c9ba8`；
  2. 干净临时目录 `npm install wesep-js@0.1.0`，加载 `loadModelPackage()` + `WeSepExtractor.load()` 后调用 `info()` 成功（AC4）；
  3. `git tag v0.1.0` 指向发布提交 `d9b05d7`（AC5）。
- 完成后经 task ABI 勾选 AC4/AC5 并附上真实安装/`info()` 输出与 tag 读数；发布失败则保留未勾并更新本段。

### ADR-007 暗轴记录

该轴仍暗,理由:本任务只调整 npm 包元数据/构建产物/忽略清单、README/CHANGELOG 与包契约测试，未改动 src/ 模块图或依赖方向，未运行 ArchGuard 图轴测量。

## Blocker

**2026-12-22T09:00:00Z — worker 未落地（needs-human）**

- 阻塞原因：真实 `npm publish` 被 npm 账户 2FA 拦截（`EOTP`），一次性密码只能由账户持有人提供；AC4（干净目录 registry 安装 + `info()`）与 AC5（`v0.1.0` tag）因此无法由执行者完成。
- 已完成并可复用：merge develop（`d9b05d7`）、发布门绿（owner risk acceptance）、`npm test` 98/98、`npm pack` 无权重、`npm publish --dry-run` 绿、仓库地址绑定。
- run_id：wk-prod-anchor
