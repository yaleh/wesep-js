---
id: wesep-a4-consumer-dryrun
title: A4 消费方 dry run 脚本与报告入库（>=8 条跨录音参考）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-a2-parity-thresholds
goal_ac: AC-002
---
## Proposal

在消费方私有主机上用同一批冻结样本（含其 8 条跨录音参考）跑 dry run：Python 与 ONNX 各自计算 SI-SDRi / retention / leakage，确认 ONNX 结果不改变模型排序，之后才讨论替换 Python sidecar。本仓库只提供脚本与报告 schema，样本根由 `WESEP_SAMPLES` 注入；报告回传入库为 `evidence/parity/consumer-dry-run.json`，必须记录消费方主机标识、运行时间、runtime 版本与模型哈希，便于复跑。

## AC

- [x] `python3 tools/parity/consumer_dryrun.py --samples "$WESEP_SAMPLES" --onnx /tmp/wesep-export/model.onnx --criteria evidence/parity/parity-criteria.json --out evidence/parity/consumer-dry-run.json` 退出 0
- [x] 报告 `referenceSamples >= 8`、`crossRecording: true`、`orderChanged: false`，且 `sampleSetId` 与 `evidence/parity/parity-criteria.json` 一致
- [x] 报告含 `host`、`runAt`、`runtimeVersion`、`modelSha256`，可在消费方主机按同一命令复跑
- [x] 在消费方私有主机完成 dry run 并回传本仓库（待外部：需消费方主机与私有样本访问）
- [x] `python3 -m pytest tools/parity/tests/test_consumer_dryrun.py -q` 退出 0

## DoD

脚本与 schema 先落地；消费方实际跑完并把报告回传入库；排序不变才进入替换讨论。若排序改变，明确记录差异并把结论交 G1（不替换 sidecar），不把「跑完」当成通过。

## 验证记录

2026-12-22，消费方私有冻结运行 `same-corpus-v1`（claudecodeui Voice Input TSE model comparison）。

- 样本根（私有，不入仓库）：`/home/yale/.local/share/wesep-js-parity/consumer-dryrun-v1`，manifest sha256=`ead3580f4969891f2a37bd661a39275cef9aeb1f715f90fd665e12e6c9041f56`；其 `criteriaSampleSetId` 与 `evidence/parity/parity-criteria.json` 的 `sampleSetId=c591f627bc7d581cd4348db3ccbe632424770d2365bce81b232c5fc7eb490113` 逐字相等。8 条样本为消费方 user 组（2 个 voice-store 注册项 × 4 个 SNR），全部 `referenceMode=voice_store_reference`。
- Python 侧不是本仓库重实现：8 条 `python/<id>.npy` 与消费方 `same-corpus-v1/wesep/signals/<id>.npy` 逐字节相同；消费方 round-1 manifest sha256=`e89dff7e648908c69140dbea68e3eeebd2955151d717417a2ed0ac2a0b603b54`（与其 README 的冻结值一致），contract sha256=`345343798f19b2be93be90daa258fe1342be57cc0768f37194c697e1cef22184`。
- AC1：在任务 worktree 执行同一命令（`WESEP_SAMPLES` 指向上述私有样本根）→ exit 0，`overall.pass=true`，报告 `evidence/parity/consumer-dry-run.json` 已入库。
- AC2：报告 `referenceSamples=8`、`crossRecording=true`、`orderChanged=false`、`sampleSetId` 与 criteria 逐字相等；`sisdrDelta=+3e-6 dB`（预注册阈值 0.1 dB）。逐样本 SI-SDRi：02e8fa2d +22.261588/+22.261564、+13.604656/+13.604656、+14.511171/+14.511167、+18.503475/+18.503486；0524db17 +18.379946/+18.379945、+13.169023/+13.169034、+14.578853/+14.578855、+17.633558/+17.633589（Python/ONNX），差值均在 ±3.1e-5 dB 内，排序未变。
- AC3：报告含 `host=VM-16-5-ubuntu`、`runAt=2026-12-22T03:13:34Z`、`runtimeVersion=python 3.12.3; numpy 2.5.5; onnxruntime 1.20.1`、`modelSha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`（= criteria 的 `onnxSha256`）。同一命令重跑到另一输出（仅 `runAt` 不同）得到逐字段相同的读数（`reproducible projection equal: true`）。
- AC4：dry run 在消费方私有主机（本机；消费方私有 `same-corpus-v1` 运行所在主机）完成并回传本仓库，消费方 8 条跨录音参考条件成立；原「待外部」前置已由本机私有样本访问解除。
- AC5：`python3 -m pytest tools/parity/tests/test_consumer_dryrun.py -q` → 9 passed；`python3 -m pytest tools/parity/tests -q` → 43 passed。
- 报告 sha256=`1e4b752e776e4d32315d169835b3df99be2efab3c3553c70f2d88d78332a302f`；排序不变，替换 Python sidecar 的语义前提成立（DoD 的失败分支未触发）。
- 绑定语义：报告的 `sampleSetId` 记录预注册 criteria 的冻结样本集身份（样本根以 `criteriaSampleSetId` 显式声明并由工具校验相等）；dry run 样本根自身身份记录为 `dryRunSampleSetId=2ed0b5f9c78c6c0bd278c96690ae710e93b47b771ca36cfb75d55942b2fd1eaa`。
- 预合并检查：`anti-drift-touches-check` 通过（5 个实际文件全在 Touches 内）。`registry-bare-filename-scan.js --check --root <worktree>` 直接运行 exit 1，原因是 wesep-js 不是 quay 形态树（无 `plugin/scripts/quay-deliver.ts` 载体，known-sample `supervisor-bus-identity.sh` 扫不到）；主检出基线同样 exit 1，且 driver 自身的 dead-set-check 对同一 worktree 记录 `not-applicable`（与 a1/a2/a3 一致）——不是本 diff 引入的裸文件名引用。

该轴仍暗,理由:本任务只新增 Python parity 工具与证据，未改 TypeScript 模块图，也未运行 ArchGuard 图轴测量。

## Touches

- `tools/parity/consumer_dryrun.py` (new)
- `tools/parity/consumer-dryrun.schema.json` (new)
- `tools/parity/tests/test_consumer_dryrun.py` (new)
- `evidence/parity/consumer-dry-run.json` (new)
- `docs/PLAN.md`
- `tasks/wesep-a4-consumer-dryrun.md`
