---
id: gap-pit-separation-selection-probe
title: 分离-再选择(PIT)在 4 条合成重叠上的探针对比
status: ready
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

- [ ] 权重获取收据存在且可复核：官方 URL、revision、整文件 SHA-256、许可证原文及其 SHA-256 均记录在私有根，代码/权重许可分别标注；若不可得则在报告写明 `pit-model-unavailable` 并停泊（不得用其它模型顶替）。
- [ ] `node --import tsx --test test/pit-probe.test.ts` 退出 0；两轨选择、双双不匹配即静音两类正控通过，"静音计为有效输出""混入 heldout 自然录音""用真值 stem 选轨"三条负控非零拒绝。
- [ ] `node tools/experiments/pit/run-pit-probe.mjs --inputs "$WESEP_P3_INPUTS" --placement "$WESEP_P3_PLACEMENT" --private-out "$WESEP_PIT_PRIVATE" --out evidence/pit/pit-probe.json` 退出 0；4 条合成重叠各跑一次，给出两轨 SI-SDRi、选轨结果、severe、单条耗时与 RTF。
- [ ] `evidence/pit/pit-probe.json` 与既有 WeSep 同素材读数同表呈现，并给出预注册判定：选轨后 SI-SDRi 是否比 WeSep 的 +4.277 dB 高出 ≥3 dB，或 severe 是否降到 0 且 recall 不降；结论落到 go/no-go 二选一并给数字。
- [ ] `node tools/experiments/pit/check-pit-probe.mjs --report evidence/pit/pit-probe.json --private "$WESEP_PIT_PRIVATE"` 退出 0；checker 从私有产物重算 SI-SDRi 与选轨，拒绝只回读公开件数字，并对篡改选轨结果负控非零拒绝。
- [ ] `npm run typecheck` 退出 0；`node --import tsx --test --test-name-pattern='scope-and-privacy' test/pit-probe.test.ts` 退出 0；仓内无音频/embedding/逐帧分数/私有路径索引，无上传、无付费服务与云 runtime。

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
