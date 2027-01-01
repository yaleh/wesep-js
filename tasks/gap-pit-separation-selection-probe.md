---
id: gap-pit-separation-selection-probe
title: 分离-再选择(PIT)在 4 条合成重叠上的探针对比
status: done
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

现有三个按注册提取的模型在同一个 2 s 分块、同一参考下的合成重叠读数：WeSep **+4.277 dB**、USEF-TSE −9.286 dB、LauraTSE −24.041 dB（后两者同时伴随更高 severe 与更大失真）。只有 WeSep 真正提高了信干比，但它的已知失败模式正是"目标缺席时原样输出"——按注册提取的模型都必须额外学"没人时输出静音"，而这恰是最不可靠的部分。

本任务用一个**很小的探针**回答一个问题：换成"分离-再选择"（说话人无关的 PIT 分离 + 按嵌入选轨，两轨都不匹配则静音）在重叠上是否明显更好。只在 4 条已知 stem 的合成重叠（-5/0/5/10 dB）上做，不碰 heldout 的自然录音，不做整轮级联。

候选优先 `alibabasglab/MossFormer2_SS_16K`（16 kHz，本机 HF cache 只有 ref、无权重，需定点获取并核许可）。若该权重不可得或不可用，本任务按 `pit-model-unavailable` 具名停泊，不用其它模型替代充数。

## Plan

1. 权重与许可：按官方来源取权重（独立新空目录，脚本另放），记录 URL、revision、整文件 SHA-256、许可证原文与整文件 SHA；代码与权重许可分别核对，真实禁止即停泊，不绕过。
2. 新增 `tools/experiments/pit/run-pit-probe.mjs` 与适配器 `tools/experiments/pit/adapters/mossformer.py`：读既有 4 条 P3 输入与已知 placement，按固定分块跑分离，得到两轨；对每轨做 CAM++ 嵌入并与 ref3 比对，选 cos 更高且超过 τ 的轨，否则输出静音。
3. 先写 `test/pit-probe.test.ts` 具名红先行：两轨选择、双双不匹配时静音、以及"静音不算有效输出""混入 heldout 自然录音""用真值 stem 选轨"三条负控。
4. 复用既有评分口径计算 SI-SDRi、severe、耗时，与 WeSep 的 +4.277 dB 同表比较；τ 与选轨规则在运行前冻结并写入收据。
5. 只输出探针结论：是否值得把 PIT 引入级联的重叠通路；不实现级联改造（那是另一条任务）。

## Acceptance Criteria

- [x] 权重获取收据存在且可复核：官方 URL、revision、整文件 SHA-256、许可证原文及其 SHA-256 均记录在私有根，代码/权重许可分别标注；若不可得则在报告写明 `pit-model-unavailable` 并停泊（不得用其它模型顶替）。
- [x] `node --import tsx --test test/pit-probe.test.ts` 退出 0；两轨选择、双双不匹配即静音两类正控通过，"静音计为有效输出""混入 heldout 自然录音""用真值 stem 选轨"三条负控非零拒绝。
- [x] `node tools/experiments/pit/run-pit-probe.mjs --inputs "$WESEP_P3_INPUTS" --placement "$WESEP_P3_PLACEMENT" --private-out "$WESEP_PIT_PRIVATE" --out evidence/pit/pit-probe.json` 退出 0；4 条合成重叠各跑一次，给出两轨 SI-SDRi、选轨结果、severe、单条耗时与 RTF。
- [x] `evidence/pit/pit-probe.json` 与既有 WeSep 同素材读数同表呈现，并给出预注册判定：选轨后 SI-SDRi 是否比 WeSep 的 +4.277 dB 高出 ≥3 dB，或 severe 是否降到 0 且 recall 不降；结论落到 go/no-go 二选一并给数字。
- [x] `node tools/experiments/pit/check-pit-probe.mjs --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE"` 退出 0；checker 从私有产物重算 SI-SDRi 与选轨，拒绝只回读公开件数字，并对篡改选轨结果负控非零拒绝。
- [x] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/pit-probe.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引，无上传、无付费服务与云 runtime。

## DoD

在 4 条已知 stem 的合成重叠上真实跑通分离-再选择，权重身份与许可可复核，选轨规则运行前冻结，SI-SDRi 与 WeSep 同口径可比较，判定按预注册门槛给出。允许结论是 no-go；那时应写明"PIT 在本批材料上不优于 WeSep"，而不是把它写成模型普遍结论。不实现级联改造，不把本探针包装成级联可用。

## Touches

- tools/experiments/pit/run-pit-probe.mjs (new)
- tools/experiments/pit/check-pit-probe.mjs (new)
- tools/experiments/pit/adapters/mossformer.py (new)
- test/pit-probe.test.ts (new)
- evidence/pit/pit-probe.json (new)
- evidence/pit/read-derivation.json (new)
- docs/experiments/pit-probe.md (new)
- tasks/gap-pit-separation-selection-probe.md

## Audit note

Independent audit found provenance-hardening gaps; original successful inference lock/raw outputs remain immutable, terminal-only read-derivation evidence binds exact old producer source hashes to full current reader dependency closure; no separation rerun.

## Verification evidence

本节记录 assigned worker 提供的真实执行/独立审计证据，并与 `docs/experiments/pit-probe.md` 的已记录验证结果对照；本次 task ABI 操作只更新正文与原六条 AC 的勾选，不重新执行推理、测试或 full suite，不改任何 AC 原文或预注册门槛。任务保持 ready，full-suite/fan-in 与最终完成判断仍归 driver。

### Implementation identity and immutable inference

- 实现提交：`7fd2f8e3b1dcec9f0000c96e8a06ebafc00e649f`；独立审计后的 hardening 提交：`e832a2a`。
- Worker worktree：`/data/home/yale/work/wesep-js/.claude/worktrees/gap-pit-separation-selection-probe`；分支：`task/gap-pit-separation-selection-probe`。
- 原始成功的 `pre-run-lock.json`、推理产物与 raw tracks 保持不可变。单次 locked CPU run，四条冻结合成混合（−5/0/5/10 dB）各跑一次，三块/条，共 12 次 learned graph calls；没有重跑分离、替换样本、调阈值挑结果或实现级联。
- 运行前冻结：ref3、2 s/32,000-sample blocks、16 kHz、τ=0.35；按 CAM++ 与 ref3 的余弦严格大于阈值选较高轨，双双不匹配则静音。真值 stems/placement 只用于评分，不用于选轨。

### AC1 — acquisition, model identity and separate license evidence

- 私有 warehouse：`/home/yale/.local/share/wesep-pit-private`；保留 `acquisition.json`、`models.json`、原始 license/model card/checkpoint/source 的整文件哈希与官方 URL/revision 收据；本次不获取或上传外部材料。
- 官方候选 `alibabasglab/MossFormer2_SS_16K`，HF revision `407cb030cd66340918ebb6c8cc63b18f8592cdbe`；checkpoint `last_best_checkpoint.pt`，670,353,271 bytes，SHA-256 `00a3a48bda492db1e829b85dd443f8f43a43039a3e90f1a24962ea9caf14a11a`。
- 官方 checkpoint URL：`https://huggingface.co/alibabasglab/MossFormer2_SS_16K/resolve/407cb030cd66340918ebb6c8cc63b18f8592cdbe/last_best_checkpoint.pt`；模型卡 URL：`https://huggingface.co/alibabasglab/MossFormer2_SS_16K/raw/407cb030cd66340918ebb6c8cc63b18f8592cdbe/README.md`。
- 官方 ClearerVoice-Studio source revision `6b3774dc79c46ae8bed2a4fa5f706f0ac8c75c61`；代码原始完整 Apache-2.0 文本 URL：`https://raw.githubusercontent.com/modelscope/ClearerVoice-Studio/6b3774dc79c46ae8bed2a4fa5f706f0ac8c75c61/LICENSE`；完整文本 SHA-256 `c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4`。
- 权重许可单独标注为发布者 pinned model card 的明确 weights / `license: apache-2.0` 声明，模型卡 SHA-256 `f43ca6b52db24028a287e44f38525929ec97bce7c0036af9ef9e836d9c9b90a1`。明确披露仓库没有 standalone weight LICENSE；不把代码 LICENSE 冒充独立权重 LICENSE，不声称训练数据权利审计或再分发批准。
- Checkpoint strict loading：1099/1099 keys 匹配，CPU、`weights_only=True`、`strict=True`，无 partial-load fallback 或其它 separator 顶替。

### AC2 — red-first and focused positive/negative controls

- 红先行：新增具名测试在 PIT runner 尚未实现时退出 1，`ERR_MODULE_NOT_FOUND`。
- `node --import tsx --test test/pit-probe.test.ts`：退出 0，9/9 通过。两轨选择、双双不匹配即静音正控通过；原 AC 三条 CLI 负控（静音计为有效输出、混入 heldout 自然录音、用真值 stem 选轨）均非零拒绝。
- 其余覆盖包含 invalid embeddings 与私有目标别名进入已登记 checkout 的拒绝；没有以空跑、跳过或更改原断言替代验收。

### AC3 — exact runner and four complete rows

Worker 已真实执行原 AC 命令并退出 0：

```sh
node tools/experiments/pit/run-pit-probe.mjs --inputs "$WESEP_P3_INPUTS" --placement "$WESEP_P3_PLACEMENT" --private-out "$WESEP_PIT_PRIVATE" --out evidence/pit/pit-probe.json
```

`WESEP_P3_INPUTS` 指向既有 frozen pilot manifest，`WESEP_P3_PLACEMENT` 指向原 placement recipe；`WESEP_PIT_PRIVATE=/home/yale/.local/share/wesep-pit-private/probe-20270101-v1`，私有模型 registry 为 warehouse 中的 `models.json`。没有编造 manifest/recipe 的未提供绝对路径。公开 `evidence/pit/pit-probe.json` 四行均保留两轨 SI-SDRi、选轨结果、selected SI-SDRi、severe、timing、RTF 与同素材 WeSep 对照；PIT effective=4/4。

| Input SNR | Track 0 SI-SDRi | Track 1 SI-SDRi | Selected SI-SDRi | WeSep SI-SDRi | PIT severe | PIT recall | Seconds | RTF |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| −5 dB | +10.256 | −6.061 | +10.256 | +3.986 | 2 | 1.0000 | 48.123 | 9.625 |
| 0 dB | +5.492 | −9.304 | +5.492 | +4.334 | 2 | 0.9917 | 46.287 | 9.257 |
| 5 dB | +0.312 | −12.961 | +0.312 | +4.739 | 1 | 0.9835 | 46.367 | 9.273 |
| 10 dB | −4.611 | −17.528 | −4.611 | +4.050 | 1 | 1.0000 | 49.153 | 9.831 |

表中仅展示舍入读数，完整精度以公开 JSON 与私有重算为准。每条前两块选 track 0，最后静音块两轨均拒绝；单条 wall/RTF 不包括共同模型启动/下载，不代表 streaming latency 或生产实时性。

### AC4 — preregistered numerical no-go

- 结论：**no-go；PIT 在本批材料上不优于 WeSep。** 仅限本 pinned raw-graph adapter、冻结阈值和四条相关 exposed mixtures，不推广到所有 PIT/MossFormer2 解码方案或级联。
- Mean selected SI-SDRi：PIT `2.862131553234775` dB，WeSep `4.277150719387619` dB，delta `-1.415019166152844` dB，未达到原定 ≥3 dB 改善。
- Severe：PIT `6` vs WeSep `1`，未降至 0；recall：PIT `0.9938016528925622` vs WeSep `0.6694214876033059`。Recall 改善不能豁免前述门槛；没有用 post-hoc level diagnostic 替代原 frozen/raw 判定。
- PIT effective `4/4`；保留 WeSep 原四条比较口径，不删掉其 whole-record RMS diagnostic 无效的一行来改变均值。

### AC5 — private recomputation, tamper rejection and audit closure

```sh
node tools/experiments/pit/check-pit-probe.mjs --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE"
node tools/experiments/pit/check-pit-probe.mjs --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE" --tamper-selected
```

- 真 checker 退出 0，records=4，separationReruns=0。从原始私有 stems/placement、raw tracks 与 baseline 产物出发，重新提取 CAM++/ref3、reselect、重算 selected waveform 与 SI-SDRi/severe/recall，并对照整个公开报告；不是只回读公开数字。
- `--tamper-selected` 退出 1，`CAUSE=pit-report-recompute`，负控非零拒绝。
- 独立 fresh-context audit 独立取得 focused tests 9/9、checker 0、tamper 1，并核实实际模型身份和隐私边界；审计指出的 hardening 问题已修复：certifying checker 强制 CAM++ 重提取、实际 consumed checkpoint/source locator 与 acquisition 绑定、完整 reader dependency closure、privacy 扫描包含非忽略 untracked 文件并有 media fixture。
- `evidence/pit/read-derivation.json` 绑定原始 producer map/source hashes、terminal receipt 与完整当前 reader map，`inferenceAllowed=false`；只认可这次受审计的 terminal read-only migration，不改写旧推理锁或 raw outputs，不允许任意新 reader 代码冒充旧运行。硬化没有触发新分离运行，也没有修改公开分数。

### AC6 — typecheck, committed privacy subset and service boundary

- `npm run typecheck`：退出 0。
- `node --import tsx --test --test-name-pattern='scope-and-privacy' test/pit-probe.test.ts`：在 implementation/evidence 已提交后退出 0，1/1 通过；隐私检查包含非忽略 untracked paths，避免仅 tracked 清单的空洞通过。
- 仓内无音频、embeddings、逐帧分数或私有路径索引；媒体、模型原件、私有 manifest/index 与重算原料保留在仓外私有根。无上传、无付费服务、无云 runtime。

### Non-passing external gate readings and driver handoff

- Driver `--verify-run`：`classification=not-evaluated`，`reason=no-scoped-command-declared`；`--verify-rerun`：`state=not-evaluated`，`reason=verify-state-missing`。两者均不是 scoped gate pass，本任务没有声明 scoped command。
- Mandatory registry `--check`：退出 1；built-in known-sample carrier `plugin/scripts/quay-deliver.ts` 在该非 quay consumer 中不存在。`--scan` 为 universe=0、refs=0；`--check-delta` 为 not-evaluated。明确不是 pass，未伪造 carrier、未加 waiver、未改插件缓存。
- 审计硬化后的 anti-drift：退出 0；七个实际 implementation/evidence/doc/test 文件，均在原八条 Touches 内。该读数发生在本次 task-file 正文写入之前，不冒充写后 anti-drift 重跑。
- 原六条 AC 只改 checkbox，措辞、Proposal、Plan、DoD、Touches、原 Audit note 全部保留。该分支准备交 driver-owned full-suite/fan-in；worker 没跑 full suite，本次 ABI 操作不宣称 full suite 通过、不设置 done 或任何其它 status。

该轴仍暗,理由:本任务仅四条合成混合的离线分离选轨探针,没有形成可复核的L_D/L_G架构轴数值读数。

## Blocker

**2026-12-31T16:47:05.835Z — worker 未落地（exited-not-landed）**

- 未落地原因：leftover worktree task/gap-pit-separation-selection-probe still present
- run_id：wk-prod-anchor
- session_id：af9d43e4-ecef-4398-a1ba-18c2ae23854f
