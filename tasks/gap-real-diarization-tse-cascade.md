---
id: gap-real-diarization-tse-cascade
title: 真实说话人及重叠检测驱动的TSE级联实测
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-target-activity-gate-calibration
goal_ac: AC-018
---
## Proposal

在已批准六样本 frozen pilot 上真实执行 VAD/SV/diarization+overlap 驱动的 TSE 级联，交付私有可试听音频与公开 JSON/MD 对照。diarization 机制查重仅见既有活动门；主会话提供粒度 instrument 结果 peers=[]、mentions=[]，新源码合并候选 none found。本任务不重做 schema、批准或数据审核，不把未运行 Laura/USEF/REAL/MTSE 写成已测。当前任务及 AC-018 的 required 完成范围是固定 WeSep 的首阶段真实 B0/B1/B2，不等候选完整结果或 winner 锁；完整实跑 NoGo 也可完成机制实验，非 production go。

<!-- dedup-ref --> separate：gap-target-activity-gate-calibration 提供三臂活动预测，是本任务唯一硬依赖；gap-tse-candidate-inference-comparison 仅供未来 phase2 candidate conditional/non-gating 扩展，不是本任务首阶段前置或完成门。gap-oracle-overlap-routing-eval 及 evidence/continuous/oracle-routing-evaluation.json 仅上限，不替代实际 speaker/overlap 预测。

## Plan

1. 首阶段 `--phase wesep-baseline` 固定同一 WeSep 实际模型，真实跑 B0 VAD 所有语音送 WeSep、B1 真实 SV 活动门送 WeSep、B2 真实 diarization 匿名 speaker clustering+target identity match，并用实际独立或联合 overlap detector 路由。B2 单人目标直通、非目标 mute、overlap 送 WeSep、unknown 有限缓存/拒绝；不得用单阈值窗、oracle overlap/GT标签、空detector或合成路由收据冒实际预测。保存真实detector输出、WAV与采样时间轴，直通段按原样本逐段校验。
2. runner 首阶段只消费 activity-report/活动策略锁及自己的路由锁，不读取、不要求 candidateReport/candidate selection lock；候选缺失/Laura失败/selection=null均不得阻止WeSep首阶段。`--candidate-report` 仅 `--phase candidate` 可选参数；phase2待资源可用时才接候选，conditional/non-gating、单独结果/版本与calibration选择锁，不成为本任务/AC-018的首阶段验收条件。phase2可用时遵守预定calibration selection/fallback，heldout不挑winner；未执行则显式not_run，不冒充已测。
3. WESEP_PILOT_MANIFEST 使用 `/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；WESEP_APPROVED_PILOT_SPEC 使用 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，SHA `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contract `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。复用原分组/参考/确认身份，source1 calibration、source2及同祖先B/C5/6 heldout，reference3 primary/reference4预指定sensitivity，不重哈希560池或反复审核六项。路由/event/metric规则 calibration→固定strategy lock→一次 final fixed heldout→cache rebuild；不以heldout回调阈值/参考，不以受评模型作唯一身份真值。
4. 沿用批准误收≤0.5s/非目标独占active minute、≤6 events/listening hour、overall recall≥0.90/P0≥0.95/P3≥0.85、onsetCutP95≤0.25s/offsetCutP95≤0.30s的点估计预算，逐场景/最差source-group及severe错人单列；unknown报告不加新gate。silence/environment/P0/P1/P2/P3 -5/0/5/10dB/P4/return覆盖原pilot；natural/synthetic分开，自然环境/自然overlap缺证据标unverified，不挡批准synthetic机制。未知DSP/粗标签/小样本/CI局限明确，不冒production充分性；target-absent SI-SDRi=null，自然无stems的源依赖指标null并说明。
5. 记录每个实际WeSep/speaker/overlap detector整文件SHA、checkpoint/config/source/runtime及代码/weights各自适用许可，主动查既有资产、官方docs/历史pins/转换证据，必要允许官方公开模型/code/license定点获取，不发私人信息，不拿runtime许可替weights许可或写license-missing stub拒绝全部工程。真实禁止/缺资产/模型错误按affected arm给精确receipt，独立臂继续；缺首阶段required实际detector/输出仍不能完成，但候选资源缺口不阻止首阶段。下载各放新空目录、自写scripts另目录、Python -I；本地不上传音频、不新采媒体、不付费服务/算力、不申请云runtime、不训练、不改src/npm。
6. 公平记录native sr、length/delay、generation lengths及实际chunk/context，canonical sample-preserving，不做GT alignment fit/crosscorr优化、暗截断、循环音频或失败fallback mixture；合法单人目标直通/noOp不当通用failure。分场景报告误收/目标保留/onset-offset P95/可用stems下分离残留/成本占空比。稳定metrics与timing分层，公开仅脱敏JSON/MD；raw float/WAV、gain监听版、embedding/转录/试听路径索引留仓外0700/0600。checker从真实预测/音频重算，正控与missing-real-overlap/oracle替代/未知拒绝/时间轴篡改等负控确实可达，--rebuild不新推理或二次heldout评分。

## Acceptance Criteria

- [x] `node --import tsx --test test/real-cascade.test.ts` exit 0；具名红/绿覆盖真实detector适配、speaker clustering+target match、独立或联合overlap路由、unknown有限缓存/拒绝、活动/路由锁与参考隔离、canonical sr/长度/delay及隐私；wesep-baseline在candidateReport缺失或selection=null时仍通过真实首阶段正控，不能要求候选锁才run，不以fixture代替实验。
- [x] `node tools/experiments/cascade/run-real-cascade.mjs --phase wesep-baseline --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --activity-report evidence/continuous/activity-gate-evaluation.json --private-out "$WESEP_PRIVATE_CASCADE_RUN" --out evidence/cascade/real-cascade-evaluation.json` exit 0；固定WeSep的B0全语音/B1真实SV/B2实际diarization+target match+真实overlap detector在批准pilot完整实跑，WAV/采样轴/路由receipt及逐场景预算读数齐全；私有试听索引可访问，公开 `docs/experiments/real-cascade-comparison.md` 与JSON一致，complete/no_go合法。无需candidate report/完整结果/selection锁，phase2 not_run不妨碍本项。
- [x] `node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json` exit 0；按report.phase实质绑定首阶段三必需臂真实WAV/hash/采样时间轴、speaker/overlap detector身份与实际预测、target匹配、活动及路由锁和分组指标；缺首阶段required臂/真实overlap、oracle替代、空输出/not_evaluable/仅字段存在均拒绝，不以缺候选或其锁误拒wesep-baseline，phase2独立标记不混版本冒完成。
- [x] 上述首阶段runner同参数加 `--rebuild` exit 0，稳定指标/结论摘要不变，不推理、不重评分heldout；`node --import tsx --test --test-name-pattern='rebuild|selection-lock|phase-wesep-baseline' test/real-cascade.test.ts` exit 0且具名实际执行，真缓存/活动及路由锁正控与漂移/缺失负控通过；没有candidateReport也可rebuild首阶段，不能因phase2缺失触发新推理或停车。
- [x] `node --import tsx --test --test-name-pattern='oracle-substitute|missing-real-overlap|empty-detector|hash-tamper|timeline-pass-through|unknown-rejection' test/real-cascade.test.ts` exit 0且具名实际执行；逐个变异真实收据的oracle替代、missing真实overlap/空detector、重哈希后指标篡改、错时间轴被实质checker非零拒绝；合法单人目标直通逐样本正控、非目标mute/unknown有限缓存拒绝及可听输出检查通过，不把合法noOp当失败，不把oracle上限当实际预测。
- [x] `npm run typecheck` exit 0；scope-and-privacy正负控通过，公开提交无私有音频/embedding/逐字稿，raw/gain、实际模型/资源/许可receipt可审计，本地无音频上传/付费/生产API/npm/训练/云runtime变更；官方定点资源核验不外发私人信息。

## DoD

首阶段固定WeSep的真实B0/B1/B2在批准frozen pilot完整执行，实际speaker clustering+target match与独立或联合overlap detector驱动真实路由，WAV/时间轴/直通逐样本校验/unknown拒绝/私有可听输出/分场景预算及局限全部有证据。checker绑定实际预测和音频，rebuild不新推理；完整实跑NoGo可完成机制实验，非production go。仅CLI/tests、oracle上限、只拒绝、缺首阶段required detector/许可/执行/空输出或not_evaluable不能完成。唯一硬依赖活动门；candidate phase2为conditional/non-gating，本任务/AC-018不等待候选完整结果或selection锁，不能以任何一required candidate missing阻止WeSep首阶段。自然/合成、未知DSP、粗标签及统计支持界限透明，不重复审核素材、不扩全suite、不伪称生产可部署。

## Touches

- tools/experiments/cascade/run-real-cascade.mjs (new)
- tools/experiments/cascade/real-detectors.mjs (new)
- tools/experiments/cascade/check-real-cascade.mjs (new)
- test/real-cascade.test.ts (new)
- evidence/cascade/real-cascade-evaluation.json (new)
- docs/experiments/real-cascade-comparison.md (new)
- tasks/gap-real-diarization-tse-cascade.md

## ApprovalChangeLog

2026-12-31 / real-cascade-wesep-phase1-v2：按用户本轮指导更新body与depends_on，唯一硬依赖改为 `[gap-target-activity-gate-calibration]`，移除候选完成硬依赖；status仍todo、goal_ac仍AC-018、六AC全未勾，未执行/恢复/晋升。本版required完成范围为WeSep首阶段，不等candidate结果；候选替换保留phase2 conditional/non-gating，不能从散文或runner读取重新引入隐式前置。原AC2命令含 `--candidate-report evidence/candidates/tse-comparison.json` 并要求“B0/B1/B2先固定WeSep再接锁定候选”的整体完成条款已superseded，改为 `--phase wesep-baseline` 且无candidate-report；原Plan“先固定WeSep做路由归因，再接A按预定calibration规则锁定的候选”中的候选步骤仅phase2。原AC3/4的上游锁在首阶段仅指活动/路由锁，不指候选selection锁。以上旧要求仅本日志历史文字，不是活动checkbox；真实detector/WAV/时间轴/直通/unknown/可听输出/场景指标及NoGo非production等证据门保持，不用oracle或缺口报告冒成功。GOAL007/AC016/AC018由主会话编辑，本事务不调用goal。

## Evidence

### 2026-12-31 — wesep-baseline v4 执行证据登记

本节按本轮提供的 coordinator 实际执行及独立 reviewer 复核记录登记；ABI 更新者未重跑实验。源码提交 `aaf8536`、`c96dcb5`、`48ccd82`；真实 evidence/docs 提交 `4e085f5b6b4d41ca9c69a690379a9d46098ef8bc`，执行 worktree `/data/home/yale/work/wesep-js-worktrees/gap-real-diarization-tse-cascade`。六项原有 AC 命令各自实际完成 exit 0；只变更既有六个勾选，不改 AC 定义及任何契约文字，不作 status transition，不修改 goal/deps。

1. AC1：`node --import tsx --test test/real-cascade.test.ts` exit 0，13 pass / 0 fail / 0 skip。
2. AC2：原 AC 的 `--phase wesep-baseline` runner exit 0，complete/no_go。实际参数：`WESEP_PILOT_MANIFEST=/data/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；`WESEP_APPROVED_PILOT_SPEC=/data/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`；`WESEP_PRIVATE_CASCADE_RUN=/data/home/yale/.local/share/wesep-cascade-private/wesep-baseline-20261231-v4`；`--activity-report evidence/continuous/activity-gate-evaluation.json`；`--out evidence/cascade/real-cascade-evaluation.json`。公开对照 `docs/experiments/real-cascade-comparison.md`；canonical/public source/report 路径保持 repo-relative。
3. AC3：原 AC 的 checker exit 0，绑定真实 96 canonical WAVs / 96 listening WAVs，3 calibration records / 13 heldout records，B0/B1/B2 及两个 references，phase-local final heldout evaluation 仅一次。稳定 SHA `35c8a7e92c0f1df33f511ff6629cfd8f7f05dcda59e5546e10b8978b0e5b19f8`。
4. AC4：相同 runner 参数加 `--rebuild` exit 0，稳定 SHA 同上，无 inference/rescoring、无 cache changes。原 AC 的 filtered pattern tests 实际执行 2 pass / 0 fail / 0 skip；rehashed cached-report-metric mutation 被拒绝，lock/missing drift 负控通过。
5. AC5：原 AC 的 required filtered patterns 实际执行 7 pass / 0 fail / 0 skip。真实 cache 的 oracle substitute、missing overlap、empty detector、rebound metric tamper、timeline mismatch mutations 均被实质拒绝；true solo / unknown ring 正控及 startup/output failure controls 通过。
6. AC6：`npm run typecheck` exit 0，dedicated scope/privacy 正负控通过。公开提交无私有媒体、embedding、逐字稿；code/weights provenance/license caveats 在公开 JSON/docs 与实际本地 model receipts 中保留。本地无 uploads/paid/cloud/training/src/npm changes。

独立 separate reviewer 最终 checker + 13 tests 也 exit 0，稳定 SHA 同上；未跑 full suite。

私有试听索引可访问：`/data/home/yale/.local/share/wesep-cascade-private/wesep-baseline-20261231-v4/listening-index.md`。574 个私有文件 group/other permissions 均为 0，root 0700 / files 0600，约 213 MiB。raw/gain 与实际模型/资源/许可 receipts 留私有根，不提交私有媒体。

实际模型整文件 SHA：WeSep `257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712`；独立 Pyannote overlap `220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079`，实际 14 calibration + 18 heldout calls。

Primary B2：3 TSE calls；677110 exact passthrough samples；610 target-gated unknown rejected samples。falseKeepSec/min=19.479553903345714；events/hour=237.6237623762376；overall recall=0.9156232988568318；P0=0.9711751662971175；P3=0.7747933884297521；onsetP95=0.10000000000000009；offsetP95=0.3799999999999999；severe proxy cases=11。所有 arms 均 no_go，productionGo=false；完整机制实跑不代表批准预算通过或 production go。severe conservative sample-domain spans 11 与批准 interval event counter 8 分别披露，不等同。natural overlap/environment 仍 unverified；coarse labels、unknown DSP、CI 局限保留。

phase2=not_run，conditional/non-gating；首阶段从未读取 candidate report/selection。先前 v1/v2/v3 均在 calibration 停止，无 heldout reservation/prediction；历史尝试保留、不覆盖。最终 v4 wall=463.631s，local CPU 1 thread。

请求的迭代验证另记而不算 pass：`--verify-run` 进程 exit 0，但 classification=not-evaluated，reason=no-scoped-command-declared，mustFix=[]；`--verify-rerun` 进程 exit 0，但 not-evaluated，reason=verify-state-missing，使用 scoped fallback。Registry `--check` exit 1：known-sample `plugin/scripts/quay-deliver.ts` 不存在；`--scan` zero refs / universe=0；`--check-delta develop` exit 3，not-evaluated，无 plugin/scripts universe。未打 scanner patch、未造 fake carrier、未加 waiver。

本次仅 ABI 正文更新。Touches final hard gate 与 develop merge 尚待此写入后执行，不声称已完成；full suite、final done/fan-in 留给 driver，不据测试数量冒称架构量测或生产批准。

该轴仍暗,理由:本次未采集有效 L_D/L_G 架构量测；不把测试通过数量冒充架构轴读数。
