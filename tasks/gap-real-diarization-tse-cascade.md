---
id: gap-real-diarization-tse-cascade
title: 真实说话人及重叠检测驱动的TSE级联实测
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-target-activity-gate-calibration
  - gap-tse-candidate-inference-comparison
goal_ac: AC-018
---
## Proposal

在已批准六样本 frozen pilot 上真实执行 VAD/SV/diarization+overlap 驱动的 TSE 级联，交付私有可试听音频与公开 JSON/MD 对照。diarization 机制查重仅见既有活动门；主会话提供粒度 instrument 结果 peers=[]、mentions=[]，新源码合并候选 none found。本任务不重做 schema、批准或数据审核，不把未运行 Laura/USEF/REAL/MTSE 写成已测。

<!-- dedup-ref --> separate：gap-target-activity-gate-calibration 交付三臂活动预测，gap-tse-candidate-inference-comparison 交付候选比较及 calibration 选择锁，本任务消费两者并独立验收真实 overlap 路由和最终音频；gap-oracle-overlap-routing-eval 及 evidence/continuous/oracle-routing-evaluation.json 仅上限，不替代预测。

## Plan

实际跑 B0 VAD 所有语音送 WeSep、B1 真实 SV 活动门送 WeSep、B2 真实 diarization 匿名 speaker cluster+注册身份匹配，另用实际独立或联合 overlap detector。B2 单人目标直通、非目标 mute、overlap 送 WeSep、unknown 有限缓存/拒绝；不能单阈值窗口冒充完整 diarization，不能用 oracle overlap/标签或空 detector 冒充预测。先固定 WeSep 做路由归因，再接 A 按预定 calibration 规则锁定的候选；全部候选 NoGo 时依预定 fallback 选诊断候选，不看 heldout 优选或强求正效应。

WESEP_PILOT_MANIFEST 使用 `/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；WESEP_APPROVED_PILOT_SPEC 使用 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，SHA `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contract `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。复用原分组/参考，primary相同、sensitivity单列，不重哈希560池。所有策略 calibration→lock→一次 fixed heldout→缓存 rebuild，禁止 heldout 反调参；自然环境/自然重叠缺证据列未验证，不挡批准 synthetic 机制。

记录每个实际模型/detector的整文件 SHA、checkpoint/config/source/runtime、代码与权重各自许可和同ref/input provenance；主动复用本地资产/许可，必要允许官方公开模型/代码/许可证下载，不发私人信息。下载各放新空目录、自写scripts另目录，Python -I。默认本地，不上传音频、不付费算力/服务、不申请云runtime、不训练、不改src生产/npm流式。独立臂可继续，缺必需资源或真实检测/执行则任务不能完成。

分场景报告误收、目标保留、onset/offset cuts P95、源可用时分离/残留、成本与占空比；noOp/polarity不是通用failure，target-absent SI-SDRi=null，自然无stem相关值=null并写原因。公平声明sr/长度/延迟/块处理，不截断或重复loop，不失败fallback mixture；稳定指标与timing分离。仓内仅脱敏JSON/MD统一逐模型版本表，原始float/WAV、gain监听版、embedding/转录和试听路径索引放仓外0700/0600，raw与gain分别标识。

## Acceptance Criteria

- [ ] `node --import tsx --test test/real-cascade.test.ts` exit 0；具名红先行/绿读数覆盖真实detector适配、匿名簇匹配、overlap分支、unknown、锁和参考隔离、sr/延迟/长度以及隐私，不以fixture证明真实实验完成。
- [ ] `node tools/experiments/cascade/run-real-cascade.mjs --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --candidate-report evidence/candidates/tse-comparison.json --private-out "$WESEP_PRIVATE_CASCADE_RUN" --out evidence/cascade/real-cascade-evaluation.json` exit 0；B0/B1/B2先固定WeSep再接锁定候选的完整pilot音频、真实预测/路由收据和逐场景读数齐全，公开 docs/experiments/real-cascade-comparison.md 与JSON一致，私有试听索引可访问。
- [ ] `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json` exit 0；实质绑定所有必需臂真实WAV/hash/采样时间轴、speaker/overlap detector身份与预测、上游锁和分组指标，不接受仅字段存在、oracle替代、缺臂、空输出或not_evaluable。
- [ ] 实跑 runner 同参数加 `--rebuild` exit 0，稳定指标/结论摘要不变且不推理、不重新评分heldout；`node --import tsx --test --test-name-pattern='rebuild|selection-lock' test/real-cascade.test.ts` exit 0，实际缓存/锁漂移和缺失拒绝负控、真缓存正控通过。
- [ ] `node --import tsx --test --test-name-pattern='oracle-substitute|empty-detector|hash-tamper|timeline-pass-through' test/real-cascade.test.ts` exit 0且具名子测实际执行；逐个变异真实收据的oracle替代、空detector、重哈希后指标篡改、错时间轴被实质checker非零拒绝，合法单人目标直通正控通过，不把合法noOp当失败。
- [ ] `npm run typecheck` exit 0；scope-and-privacy 正负控通过，公开提交无私有音频/embedding/逐字稿，raw/gain边界与实际运行资源可审计，无生产/API/训练/云runtime变更。

## DoD

必须真实运行说话人及重叠检测并产生级联音频和同素材实测比较；专用测试和CLI、oracle上限、只拒绝报告均不足。checker可从原始预测/音频收据复核，rebuild不新推理；完整实跑 NoGo 可以 done，表示覆盖完成非质量达标，缺必需模型/许可/真实执行、not_evaluable或空输出不能完成。不伪称自然场景已验证或生产可部署。

## Touches

- tools/experiments/cascade/run-real-cascade.mjs (new)
- tools/experiments/cascade/real-detectors.mjs (new)
- tools/experiments/cascade/check-real-cascade.mjs (new)
- test/real-cascade.test.ts (new)
- evidence/cascade/real-cascade-evaluation.json (new)
- docs/experiments/real-cascade-comparison.md (new)
- tasks/gap-real-diarization-tse-cascade.md
