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

- [ ] `python3 tools/parity/consumer_dryrun.py --samples "$WESEP_SAMPLES" --onnx /tmp/wesep-export/model.onnx --criteria evidence/parity/parity-criteria.json --out evidence/parity/consumer-dry-run.json` 退出 0
- [ ] 报告 `referenceSamples >= 8`、`crossRecording: true`、`orderChanged: false`，且 `sampleSetId` 与 `evidence/parity/parity-criteria.json` 一致
- [ ] 报告含 `host`、`runAt`、`runtimeVersion`、`modelSha256`，可在消费方主机按同一命令复跑
- [ ] 在消费方私有主机完成 dry run 并回传本仓库（待外部：需消费方主机与私有样本访问）
- [ ] `python3 -m pytest tools/parity/tests/test_consumer_dryrun.py -q` 退出 0

## DoD

脚本与 schema 先落地；消费方实际跑完并把报告回传入库；排序不变才进入替换讨论。若排序改变，明确记录差异并把结论交 G1（不替换 sidecar），不把「跑完」当成通过。

## Touches

- `tools/parity/consumer_dryrun.py` (new)
- `tools/parity/consumer-dryrun.schema.json` (new)
- `tools/parity/tests/test_consumer_dryrun.py` (new)
- `evidence/parity/consumer-dry-run.json` (new)
- `docs/PLAN.md`
- `tasks/wesep-a4-consumer-dryrun.md`
