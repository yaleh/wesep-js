---
id: gap-tse-candidate-inference-comparison
title: 候选TSE同素材实跑：WeSep、USEF-TSE、LauraTSE
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-continuous-target-frozen-corpus
goal_ac: AC-016
---
## Proposal

在已批准六样本 frozen pilot 上真实比较 WeSep、USEF-TSE、LauraTSE，交付私有可试听音频和公开 JSON/MD 实测表，不以工具、fixture 或拒绝报告代替运行。机制查重 USEF 未见本库同交付任务，合并候选 none found（ABI 定点查询，非全库粒度脚本）。旧跨库比较仅线索，不算本轮证据；REAL/MTSE 训练不是前提。

<!-- dedup-ref --> separate：gap-target-activity-gate-calibration 负责活动门，本任务负责三候选分离音频与同素材比较，独立验收、源码路径分离；gap-real-diarization-tse-cascade 消费本任务预定 calibration 选择结果，不在本任务重复实现路由。

## Plan

复用 WeSep 基线/runtime；优先核验 `/home/yale/.local/share/claudecodeui/voice-tse-model-compare/{src/usef,weights/usef,same-corpus-v1/usef}` 的明确 architecture/checkpoint。Laura 使用官方 `https://github.com/Beilong-Tang/lauraTSE_code`、`https://huggingface.co/Beilong/LauraTSE` 与 `https://huggingface.co/alibaba-damo/audio_codec-encodec-zh_en-general-16k-nq32ds640-pytorch`，核验资源后适配 recipes/inference.sh 离线执行。逐模型记录整文件 SHA、checkpoint/config/source revision、runtime 和代码/权重各自许可，主动核对，不硬编码 missing 拒跑。

WESEP_PILOT_MANIFEST 使用 `/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；WESEP_APPROVED_PILOT_SPEC 使用 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，全文件 SHA `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contract `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。消费既有 schema、批准与冻结分组，不重审六项、不重哈希整个560池；同 primary reference，sensitivity 单列。source1 calibration、source2及同祖先B/C5/6 heldout，reference3 primary/reference4预指定 sensitivity；不以受评模型输出作唯一身份真值。

每模型先 P0/P1/P2/0dB-P3 四条 smoke，只检查原生采样率、输入/runtime、时间轴/latency、输出和资源；效果差不能跳 full。完整执行已有 SNR/P4/silence/return 矩阵，可按模型 resume，单臂硬缺口不阻挡其他独立臂；必需臂缺失仍不能完成。声明重采样、块处理、长度和延迟对齐，不暗截断、不重复 loop 喂友好样本、不失败回退 mixture。calibration 预定 selection/fallback 规则先固定并锁，heldout 不挑 winner 或回调参数；稳定 metrics 与易变 timing 分开，checker 绑定原始收据、私有文件 hash 和实际分组指标。

公开只存脱敏 JSON/MD；音频、embedding、逐字稿及试听路径索引留仓外0700目录/0600文件，raw float/WAV 与播放 gain 版分开。允许必要官方公开模型/代码/许可证下载，不向外发私人信息；每份下载独立新空目录、自写 scripts 另目录，Python -I。默认本地推理，不上传音频、不新采媒体、不付费服务/算力、不申请云 runtime、不训练、不改 src 生产/npm 流式接口。

## Acceptance Criteria

- [ ] `node --import tsx --test test/tse-candidates.test.ts` exit 0；保存具名红先行/绿读数，覆盖三适配器、原生sr/长度/延迟、同reference、resume、缺模型/许可和隐私正负控，具名子测实际执行而非空过滤。
- [ ] `node tools/experiments/candidates/run-tse-candidates.mjs --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --models "$WESEP_CANDIDATE_MODELS" --private-out "$WESEP_PRIVATE_CANDIDATE_RUN" --out evidence/candidates/tse-comparison.json --stage smoke` exit 0；三个核心模型各四条真实 WAV 与输入/runtime收据齐全，准入不按质量选样。
- [ ] 上条命令改为 `--stage full` exit 0；全部三候选完整 pilot 实跑、同输入/reference/分组的稳定指标与成本比较齐全，允许各自 NoGo；私有 raw/监听版试听索引存在，公开 `docs/experiments/tse-candidate-comparison.md` 与 JSON 逐实际模型版本一致。
- [ ] `node tools/experiments/candidates/check-tse-comparison.mjs --report evidence/candidates/tse-comparison.json` exit 0；实质校验所有三核心候选 WAV/原始收据hash、采样轴、分场景指标、selection锁与完整覆盖，拒绝缺臂、空输出、仅fixture、not_evaluable、旧结果冒充和仅字段存在。
- [ ] full 命令加 `--rebuild` exit 0，稳定 metrics/结论摘要相同且无推理/重发或第二次heldout评分；`node --import tsx --test --test-name-pattern='rebuild|tamper|selection-lock' test/tse-candidates.test.ts` exit 0，具名篡改原始runs/hash/指标/heldout选择负控确被 checker 非零拒绝，真结果正控通过。
- [ ] `npm run typecheck` exit 0；专用测试的 scope-and-privacy 正负控实际通过，已提交公开产物不含私有音频/embedding/逐字稿，下载隔离与Python -I边界可审计，无生产接口变更。

## DoD

三候选必须实际输出音频并跑完批准覆盖，报告提供实测比较而非只包 CLI/tests 或拒绝收据；checker 与缓存 rebuild 可复核原始文件和指标。完成表示实验覆盖完备，完整实跑 NoGo 可以 done，但缺必需模型/许可/真实执行、空输出或 not_evaluable 不能 done。保留失败/资源限制，不伪称质量达标、实时或生产可部署，不以 heldout 优选候选。

## Touches

- tools/experiments/candidates/run-tse-candidates.mjs (new)
- tools/experiments/candidates/check-tse-comparison.mjs (new)
- tools/experiments/candidates/adapters/usef.py (new)
- tools/experiments/candidates/adapters/lauratse.py (new)
- test/tse-candidates.test.ts (new)
- evidence/candidates/tse-comparison.json (new)
- docs/experiments/tse-candidate-comparison.md (new)
- tasks/gap-tse-candidate-inference-comparison.md
