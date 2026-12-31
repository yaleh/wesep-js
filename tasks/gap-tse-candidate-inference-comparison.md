---
id: gap-tse-candidate-inference-comparison
title: 候选TSE同素材实跑：WeSep、USEF-TSE、LauraTSE
status: needs-human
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

在已批准六样本 frozen pilot 上真实比较 WeSep、USEF-TSE、LauraTSE，交付私有可试听音频和公开 JSON/MD 实测表，不以工具、fixture 或拒绝报告代替运行。机制查重 USEF 未见本库同交付任务，合并候选 none found（ABI 定点查询，非全库粒度脚本）。旧跨库比较仅线索，不算本轮证据；REAL/MTSE 训练不是前提。本轮延续已有24条 smoke、96/96 attempted及88/96有效 full 输出，不推翻、不重复成功推理；有界增量修复 Laura 8项 silence/return 失败，另做少量 WeSep/USEF 完整离线上下文配对诊断。

<!-- dedup-ref --> separate：gap-target-activity-gate-calibration 负责活动门，本任务负责三候选分离音频与同素材比较，独立验收、源码路径分离；gap-real-diarization-tse-cascade 的 WeSep 首阶段不依赖本任务完成，候选接入仅 phase2 conditional/non-gating，本任务不重复实现路由。

## Plan

1. 从现有 worktree `/data/home/yale/work/wesep-js-worktrees/gap-tse-candidate-inference-comparison` 与 `evidence/candidates/tse-comparison.json` 续做；私有 root `/home/yale/.local/share/wesep-candidates-private/comparison-20261231-v2-final` 的 listening-index.json/runs/scored/逐cell收据是基线。先记录完整性摘要，保留 WeSep32/32、USEF TFGridNet WHAMR! 8k32/32、Laura24/32、96/96均attempted和8个原生失败；不新建总框架，不重跑已成功输出，derivation修正从cache rebuild。复用既有模型/code/weights许可与身份锁，必要查 Laura 官方 `https://github.com/Beilong-Tang/lauraTSE_code`、`https://huggingface.co/Beilong/LauraTSE` 及官方 codec 语义；不改 source repo 做训练或顺手扩范围。
2. 实现 `--resume --only-failed` 与 `--diagnostic` 或等价有界增量入口，明确cell IDs、最大尝试数、原始/新版本输出位置与receipt，不按质量/seed/top-k挑成功。先独立 decode/unit 和最少 calibration silent/voiced 控制：保存原始codec/EOS、shape=[1,0]、IndexError、原生 delay/generation lengths，按官方语义版本化 native-empty 与修复output契约。用户授权软件空codec/长度/对齐修复，不是强迫模型有声；不得任意填零、mixture fallback、丢frame或循环音频冒有效输出。native-empty诚实单列，不自动计作有效WAV或放宽原三核心有效full覆盖门。
3. voiced guard parity 实证通过后只补失败8项，successful outputs不重新推理。记录 adapter/code/weights/config/output-contract 的逐cell provenance；只改derivation从cache重建。若推理语义/weights/config改变影响旧cells，旧版本另名保留，新旧不得mix冒充一个同版本完整96；用最小范围配对控制量化差异，不默认重跑整96，也不因不重跑而宣称同版本覆盖完成。已接触heldout的失败重试明确标 repair/exposed，不称新blindtest，不据它选参数/winner；一次最终评分与持久化score intents按version区分，不暗重评分旧heldout。
4. 增加少量 WeSep/USEF 完整离线上下文 P0/P2/P3 对照，`--diagnostic full-context` 明确只运行这两模型及预声明片段，与同输入/reference的2s blocks成 paired experiment；记录实际chunk边界/上下文、native sr/resampling/lengths/delay，避免把chunk差异称骨干差异。P0用已有natural calibration；P2/P3固定诊断片段和数量在运行前声明，优先calibration。若calibration无overlap只能用heldout，透明标 exposed diagnostic、non-selection，不回写selection/fallback锁或扩大效果结论。对齐全程 canonical sample-preserving，不用GT做alignment fit、cross-correlation优化或输出驱动time warp；长度缺损/原生delay单列，raw与监听gain分开。
5. WESEP_PILOT_MANIFEST 使用 `/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；WESEP_APPROVED_PILOT_SPEC 使用 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，全文件 SHA `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contract `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。消费既有 schema、批准与冻结分组，不重审六项、不重哈希整个560池；source1 calibration、source2及同祖先B/C5/6 heldout，reference3 primary/reference4预指定 sensitivity，不以受评输出作唯一身份真值。冻结原pilot预算与calibration selection/fallback规则；缺核心calibration有效结果仍 selection=null，不从heldout挑winner。silence/environment/P0/P1/P2/P3 SNR/P4/return全覆盖不删，natural/synthetic、unknown DSP/粗标签/小样本局限分开报告。
6. checker绑定真实收据、文件hash、版本链、canonical采样轴和分组指标，真结果正控与缺输出/伪造native-empty/混版本/GT拟合/篡改负控；完整实跑 NoGo 可完成，required missing不是完整评分。公开仅脱敏JSON/MD，音频/embedding/逐字稿/试听路径索引留仓外0700/0600。必要官方公开模型/code/license定点获取已授权，原文与weights/runtime许可分开核对、真实禁止只阻断affected arm，独立臂继续；下载独立新空目录、自写scripts另目录、Python -I，不向外发私人信息。默认本地，不上传音频、不新采媒体、不付费服务/算力、不申请云runtime、不训练、不改src/npm。

## Acceptance Criteria

- [ ] `node --import tsx --test test/tse-candidates.test.ts` 及 `python3 -I -m unittest discover -s test -p 'test_lauratse_output_contract.py'` 均 exit 0；保存具名红/绿，实际覆盖三适配器、bounded resume/only-failed/diagnostic、独立decode/EOS/native-empty输出契约、最少calibration silent/voiced控制与voiced guard parity、版本链、canonical长度/delay/同reference、禁止GT拟合及隐私正负控。真实完整结果正控不可跳过后称全部通过，missingasset给具体receipt。
- [x] `node tools/experiments/candidates/run-tse-candidates.mjs --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --models "$WESEP_CANDIDATE_MODELS" --private-out "$WESEP_PRIVATE_CANDIDATE_RUN" --out evidence/candidates/tse-comparison.json --stage smoke` exit 0；三个核心模型各四条真实 WAV 与输入/runtime收据齐全，准入不按质量选样。
- [ ] 上条命令改为 `--stage full --resume --only-failed` exit 0；保留88个成功输出的原始bytes/hash，不重推理，voiced guard parity通过后只补失败8项。三核心原要求的有效full覆盖与同输入/reference/分组的稳定指标/成本仍须满足；native-empty不是有效WAV，模型无需强制发声，仍缺覆盖时本项不勾。语义/weights/config改变影响旧cells不得混拼同版本96，旧版另名与小范围配对控制如实列出，不能以本编辑降低完成门。同参数 `--stage diagnostic --diagnostic full-context` exit 0，交付预声明的小量WeSep/USEF P0/P2/P3 full-context对2sblocks配对音频/指标，exposed heldout仅诊断非选择；私有试听索引、公开JSON及 `docs/experiments/tse-candidate-comparison.md` 逐版本一致。
- [ ] `node tools/experiments/candidates/check-tse-comparison.mjs --report evidence/candidates/tse-comparison.json` exit 0；实质核验三核心有效full覆盖、所有WAV/原始收据hash、逐cell版本与复用链、native delay/generation lengths及canonical采样轴、分场景指标、原selection锁/明确无winner状态、full-context paired诊断非选择标记。拒绝空输出/伪造零WAV、mixture回退、混版本完整96、GT alignment/crosscorr拟合、缺臂、fixture/not_evaluable及旧结果冒充；完整NoGo不等production go。
- [ ] full 命令加 `--rebuild` exit 0，稳定 metrics/结论摘要相同，无推理/重发/第二次旧heldout评分，derivation修正从原cache重算；`node --import tsx --test --test-name-pattern='rebuild|tamper|selection-lock|resume|diagnostic|native-empty|provenance|alignment' test/tse-candidates.test.ts` exit 0且具名实际执行，真实结果正控及篡改runs/hash/指标/版本链、扩大重试集合、用heldout诊断选winner等负控被checker非零拒绝，88条基线不被覆盖。
- [x] `npm run typecheck` exit 0；专用测试的 scope-and-privacy 正负控实际通过，已提交公开产物不含私有音频/embedding/逐字稿，下载隔离与Python -I边界可审计，无生产接口变更。

## DoD

保留已有24 smoke与88有效full、96 attempted及原失败数据，完成有界增量软件修复和小量full-context配对诊断，checker/cache rebuild可复核真实文件、指标与版本。原三核心有效full覆盖要求不默默放宽；native-empty可以是诚实模型行为，不强迫有声，但不能填零/回退mix算成功，仍缺必需有效输出或同版本覆盖证据则保持未完成并精确报告。新旧推理语义不兼容时分版本，不mix provenance凑96、不默认重跑整96，成功outputs不重新推理。完整有效实验NoGo可完成，非质量达标/实时/production；heldout诊断不用于选择，canonical sample-preserving、无GT alignment fit/crosscorr优化，统计及自然/合成局限透明，不新增全suite或审核任务。

## Touches

- tools/experiments/candidates/run-tse-candidates.mjs (new)
- tools/experiments/candidates/check-tse-comparison.mjs (new)
- tools/experiments/candidates/adapters/usef.py (new)
- tools/experiments/candidates/adapters/lauratse.py (new)
- tools/experiments/candidates/adapters/laura-output-contract.py (new)
- test/tse-candidates.test.ts (new)
- test/test_lauratse_output_contract.py (new)
- evidence/candidates/tse-comparison.json (new)
- docs/experiments/tse-candidate-comparison.md (new)
- tasks/gap-tse-candidate-inference-comparison.md

## ApprovalChangeLog

2026-12-31 / candidate-incremental-repair-v3：用户明确要求按建议更新并重发，授权软件空codec/长度/对齐修复和小量配对诊断，不授权强迫模型有声。本轮只改body，六AC数量、AC2/AC6两勾、needs-human、AC-016及冻结语料依赖不变；既有勾选仅历史证据，不认证新增实现已通过。原“先全smoke再full”已由24 smoke/96 attempted执行，本版改续做88成功+失败8的bounded增量；旧Need-Human中“另立修复任务/再等EOS契约授权”已由本版原位修复替代，不创建新任务。原AC3三核心有效full覆盖、AC4缺空输出不得通过继续有效，native-empty不自动解除完成门；新增paired full-context不成为另一套全suite。旧“延迟对齐”仅允许canonical样本轴，禁止GT拟合/crosscorr优化。下方Evidence和Blocker是历史读数，不因编辑改为成功；Blocker“只需验证并勾选”为模板，不是完成证明。级联WeSep phase1独立，候选仅phase2 conditional/non-gating。

## Evidence

2026-12-31 实施分支 `task/gap-tse-candidate-inference-comparison`，worktree `/data/home/yale/work/wesep-js-worktrees/gap-tse-candidate-inference-comparison`。实现提交 83b675e、665327b、2cfb4e4、039ca29；补回归测试 40c3049；真实比较证据提交 6e1e36c。未改原 AC/DoD 要求，仅勾选实际已满足的 AC2/AC6；未完成 DoD，未申请 done。

### 逐项 AC 读数

1. 初次红先行：`test/tse-candidates.test.ts` 因 runner 尚未存在而 ERR_MODULE_NOT_FOUND，exit=1。独立审计找出的 explicit-error-receipt 与 stderr-log-destination 两条红先行分别 Missing expected exception / uncaught ENOENT，修复后具名正负控通过。最终带真实 USEF descriptor、不带完整结果 locator 时测试 15 passed / 1 skipped / exit=0；该 skipped 是完整结果正控。带真实 report+private locator 全部执行时为 15 passed / 1 failed / 0 skipped / exit=1，失败 `comparison-required-complete-real-runs`。因此 AC1 保守留空，不能拿跳过完整正控的绿读数充作全部验收。
2. 最终 smoke 2026-12-31T03:51:45Z→04:17:32Z，exit=0；WeSep/USEF/Laura 各 P0/P1/P2/0dB-P3，primary3 与预指定 sensitivity4 分开，共24个真实 raw FLOAT WAV、监听gain版与原始runtime/input/reference收据。smoke不做质量评分，无质量筛选。私有 `stage-smoke.json` 与 `smoke-report.json` 绑定；smoke report SHA256 `e4f22583bd14fec64c64b52c54fcc5664fb9285d40512c583cdfb367800591b7`。
3. full 04:17:32Z→05:12:30Z，exit=1；首次收获84个有效输出。六个因其他job原生失败而未尝试的Laura heldout job另作独立单job调用，4成功/2原生失败，不重复已完成或已失败heldout评分/推理。最终96/96必需模型×reference×record单元均真实尝试：WeSep32/32、USEF32/32、Laura24/32，合计88/96有效WAV；8个Laura silence/return必需臂无有效音频。公开JSON/MD为真实部分实测，status=incomplete，不声称完成。所有完整模型及可评分部分均得到NoGo描述性读数；Laura分母缺臂，不能拿其部分均值与完整模型挑winner。calibration核心不全 ⇒ selection=null、无winner锁、下游不得消费winner。
4. 最终 checker command exit=1，`comparison-required-complete-real-runs`。正确拒绝缺必需输出；不是模型缺资源的预设拒跑。AC4留空。
5. 最终 full --rebuild exit=1，88个原始WAV完整字节SHA/mtime、runs与scored摘要前后完全相同；不启动推理、不重发、不第二次heldout评分。具名过滤测试实际执行4条：3 passed / 1 failed / exit=1，完整真实结果正控仍因缺臂拒绝，不能声称原始runs/hash/metrics/heldout-selection四项真实结果篡改正负控全部通过。AC5留空。
6. `npm run typecheck` exit=0；scope-and-privacy、ignored-import/dependency-symlink、显式失败收据与日志失败正负控6/6 passed、0 skipped；git追踪变更中的私有媒体=0，production src路径变更=0。公开JSON/MD经assertPublic通过。音频/路径索引/原始stderr全部留仓外0700目录、0600文件；无私人数据外发、云runtime、付费服务、新采样或训练。

### 实测原生阻塞与数值适配

USEF核验为官方TFGridNet/WHAMR! checkpoint，SHA256 `2ef45e026de5248f43ef5c0585c5b94a724ab1b67307e693805d1e35ce7bf99f`，source `bdaeb3609735b3a9dbedd1b0625343826f2cb5fe`，native8000Hz、显式16k↔8k resample_poly。原始实现全零块std除零产生非有限值；适配器明确加std floor=1e-8，所有learned算子/模型调用保留。真实checkpoint对照实跑证明非零随机输入输出torch.equal、原始零输入nonfinite、加floor后finite；不是mixture/silence fallback。v1中断exit143，早期v2为补齐ignored源码锁而停止；两轮旧收据保留但不进入最终分数。

Laura官方source `838ff81ac5dce44809918968f5727a172b48f7d3`，weights revision `769a1317352e98b1ea046ea22e635a468bbb54a0`，checkpoint SHA256 `976517ef71f07b5f6c29922792a42e2c1e92194f3d7258b00061b26597703ecc`；codec SHA256 `11ae436b4a7b7fb089467fac539474787093581f889e433088f2487de4aae9f7`。原始float全保留；<=10秒独立离线块的变长输出显式记missing/discarded，不做输出驱动时间扭曲。纯零与return间隔触发首步EOS，官方decode_codec返回shape=[1,0]，syn_audio在 `codec[:, :, :self.predict_nq]` 抛 `IndexError: too many indices for tensor of dimension 2`。独立第二路径直接观测decode_codec，elements=0，原生合成无frame，已复现；未调整seed/top-k以挑成功，未补零伪造模型输出。原生失败与独立诊断SHA列于公开executionAudit。

许可逐份原文/声明与整文件SHA已记录：Laura源码CC-BY-NC-SA-4.0，HF权重card明确CC-BY-NC-4.0但仓库无LICENSE，另存canonical完整legalcode及声明caveat；codec/FunCodec MIT；USEF官方work声明CC-BY-NC-4.0、权重仓无独立LICENSE；WeSep沿用既有风险签收。仅本地研究，不据此授权商用/分发。Python模型源码实际tracked字节、revision、ignored/untracked import拒绝、dependency .py/.so/METADATA/RECORD摘要与symlink拒绝均锁定，WeSep实际加载身份和所执行src字节绑定。

### 资源与工件定位

最终私有根 `WESEP_PRIVATE_CANDIDATE_RUN=/home/yale/.local/share/wesep-candidates-private/comparison-20261231-v2-final`；models `/home/yale/.local/share/wesep-candidates-private/models-20261231.json`。`listening-index.json`、`runs.json`、`scored.json`、逐cell `.receipt.json`/`.run.json`/`.raw.wav`/`.listen.wav`、score-intents、stage收据与独立未尝试job收据均在该根。私有资源不在worktree，不受fan-in worktree清理影响。公开最终 `evidence/candidates/tse-comparison.json` SHA256 `b302e89d7e5f44d653c201a879c923cdd1e050259fe0756e49b27415a896bc14`；文档 `docs/experiments/tse-candidate-comparison.md`。

实际CPU推理：每Python进程torch线程=1，最多4个Laura并行worker；采样窗口最大合计RSS约10.685GB。宿主anchor实读MemoryMax=27917287424、MemoryHigh=infinity、CPUQuota=infinity，未把计划值充作实测。单条wall/RTF取原始收据，WeSep首job含lazy ONNX session启动，Python模型load另列，不能作严格同启动开销或实时延迟比较。FLOAT WAV的PEAK元数据带时间戳：独立重复Laura生成82560个float样本逐字节一致，仅PEAK chunk不同；文件完整性仍按实际整文件SHA，非把整文件差异当模型不确定。

### 独立审计与退出门

独立fresh-context只读审计识别并复核修复resume、失败收据、stderr写入错误、实际checkpoint身份、源码/依赖锁、score-once持久化、费用/索引/协议字段校验及启动成本披露。追加ignored-import/dependency-symlink具名负控实际通过。完整模型结果正控尚无成功证据，审计不替代该AC。

`--verify-run` exit=0但classification=not-evaluated、reason=no-scoped-command-declared；`--verify-rerun` exit=0但state=not-evaluated、reason=verify-state-missing，均不记测试pass。registry --check exit=1：本非quay-shaped仓缺其known-sample carrier `plugin/scripts/quay-deliver.ts`，--scan实读refs=0、carriers=26、universe=0；不是任务delta新增bare-pin，不加假carrier/waiver、不称pass。merge develop已执行无冲突；anti-drift已对提交历史检查，7 actual files均在8条Touches内。未运行全量suite、未调用fan-in workflow、未改develop。

该轴仍暗,理由:本任务交付离线声学实验与证据，未运行适用的ArchGuard结构量测；不以WAV数或单测数冒充L_D/L_G读数。

### v3 incremental preregistration (current worker)

2026-12-31. Preregistration only; implementation, tests, controls and results are pending, not pass. All six AC texts/ticks remain unchanged (2/6 checked: AC2 and AC6); status and all existing sections, including Blocker and the ADR007 dark-axis declaration above, are preserved. This subsection records the bounded v3 execution plan, not completion evidence.

Frozen baseline public SHA256: `b302e89d7e5f44d653c201a879c923cdd1e050259fe0756e49b27415a896bc14`. The 88 successful raw/listening/run/score entries are read-only; retain all original eight failure receipts. Retain the private root `/home/yale/.local/share/wesep-candidates-private/comparison-20261231-v2-final` and keep the `native-empty-repair-v3` version ledger under that root. Do not mingle legacy and repair outputs as a same-version complete 96.

Repair set exactly: Laura primary+sensitivity × `digital-silence-calibration`, `digital-silence-heldout`, `return-source-1`, `return-source-2` (eight cells). Maximum one v3 invocation per cell, with an exclusive persisted pre-inference claim. Native-empty is not valid output; no silence or mixture fallback. Keep seed1234/top25/beam1 unchanged.

Calibration control preregistered before repair: `source-window-source-1` prefix [0,160000) and `digital-silence-calibration` [0,80000), full primary source3 reference, original versus guard with the same seed. Both waveform AND codec must be `torch.equal` on the voiced control before running the failed eight. No parity result is claimed here.

Full-context fixed paired diagnostic exactly: WeSep+USEF × `source-window-source-1` (P0 natural calibration), `constructed-B-then-C` (P2 exposed heldout), `overlap-snr-0` (P3 exposed heldout), primary ref3 only (six model×input pairs). One full input per model call; for USEF, deterministic right pad to256 samples for native STFT, then trim only the documented rightpad. Pair with cached2s outputs for the same complete input/reference; no baseline inference or re-score. No GT/crosscorr/timewarp fitting. Diagnostics are non-selection: no diagnostic selection or winner.

### v3 execution results — required coverage still incomplete (2026-12-31)

Recorded from the current worker/coordinator's verified final execution report; this ABI recording agent did not rerun inference or tests. Task-branch code commits: `95a4263`, `2ddecd3`, `5cfc3c7`, `23756f9`, `f7a291a`; evidence commit: `b2318f5`. The authorized v3 software contract repair and paired diagnostics ARE implemented and executed. Required valid full coverage remains incomplete; no AC text/tick or completion requirement is changed by this evidence update.

Bounded full `--resume --only-failed` exited 1. Exactly eight repair cells were exclusively claimed and attempted once each, yielding zero valid repairs: four `native-empty` and four `partial-native-empty`. No WAV was produced for any of the eight failed cells. Both primary and sensitivity `digital-silence-calibration` and `digital-silence-heldout` cells generated 0 samples, with notAttempted/unattempted=0. Return-cell readings:

| Cell | Generated samples | Not attempted samples | Wall seconds |
| --- | ---: | ---: | ---: |
| primary return-source-1 | 271360 | 504960 | 862.1776276528835 |
| sensitivity return-source-1 | 146560 | 504960 | 872.7084263577126 |
| primary return-source-2 | 1280 | 316800 | 8.652551349718124 |
| sensitivity return-source-2 | 6400 | 316800 | 37.889083398040384 |

All repairs used original seed1234/top25/beam1 and original weights/config. No forced sound, mixture/zero fallback, seed search, or successful-cell reruns. Original 88 raw/listening/run/cache/score-intent chains and original eight error receipts are byte/hash preserved, including original raw mtimes. Core valid coverage remains WeSep32/32, USEF32/32, Laura24/32 = 88/96; selection=null, no winner, sameVersionFullCoverage=false. Legacy and repair versions are not represented as one same-version complete 96.

Calibration controls comprised four actual calls: original versus guard on source1 prefix160000 and silence80000, complete primary ref3 reference. Waveform AND codec were `torch.equal`, with saved binary hash equality; immediate EOS shape [1,0] was observed. `controls.raw.json` SHA256: `fab292075da24c045312f3432f1ff75748e2a054e9caef137dca476e57dc474e`. The initial control validator rejected physical path aliases `/home` versus `/data`; only the realpath reader was fixed. `pre-control-lock.json`, the exclusive claim and version link were retained, and the same raw controls were adopted without re-inference.

`--stage diagnostic --diagnostic full-context` exited 0, producing six of six real paired outputs and a private listening index. Exact preregistered set: WeSep+USEF × P0 `source-window-source-1`, P2 `constructed-B-then-C`, P3 `overlap-snr-0`, primary ref3 only, one continuous call versus frozen2s cached outputs for the same complete inputs/references. P2/P3 are exposed-heldout, non-selection diagnostics; full-context differences are not backbone-only attribution or streaming evidence. USEF used 64/128/128 right-padding samples respectively and trimmed only those documented pads. P3 full-context SI-SDRi: WeSep 10.783980337722673 dB; USEF -10.393460280351464 dB. These are diagnostic readings only, not a winner selection. No GT/crosscorr/timewarp fitting or baseline inference/re-score.

Final independent partial audit `node tools/experiments/candidates/check-tse-comparison.mjs --report evidence/candidates/tse-comparison.json --audit-incremental` exited 0, returning evidenceValid=true, complete=false, baselineRuns=88, repairs=8, validRepairs=0, diagnosticPairs=6. The default complete checker exited 1, `comparison-required-complete-real-runs`; the passing partial-evidence audit does not satisfy the complete-result AC.

Final Node scoped tests with real descriptor+report+locator: 24 tests, 23 passed, 1 failed, 0 skipped, exit 1. The failed full real-result positive control is `comparison-required-complete-real-runs`, actually executed, not skipped. Required Python unittest: 19 passed, exit 0. Exact AC regex filtered Node tests: 12 tests, 11 passed, 1 failed, 0 skipped, exit 1, with the same complete-positive failure. Partial real-ledger positive control and seven tamper negatives passed: version, metrics, heldout-selection, mixed96, retry-expansion, fake-valid, hash. `npm run typecheck` exited 0; privacy tests actually passed. New private media=0 and production src changes=0. The repository's two existing tracked WAVs are pre-existing synthetic test/fixtures, not new private outputs from this task. AC1/3/4/5 remain unchecked; existing AC2/6 ticks stay historical and unchanged.

Final public JSON SHA256: `d4d02be20e8862abe61d1cf168ee81579a608852e6905e58b09c703b26ac84fc`. Final public MD SHA256: `5b716ad24a395f80840a4e8a68ce1fe62e21eca1c848b0170fe4129dbe51eb50`. Final full `--resume --only-failed --rebuild` exited 1 (incomplete); public JSON/MD bytes were exactly stable and baseline88 plus eight original receipts unchanged, without inference or rescore. Presentation SI-SDRi field access was corrected from `score.siSdriDb` to `score.source.siSdriDb` using a separate terminal-only, read-only `derivation-lock.json`. Sealed inference lock and scores were untouched; derivation inferenceAllowed=false. This derivation-only correction was independently reviewed.

Final `--verify-run` exited 0 but classification=not-evaluated, reason=no-scoped-command-declared. `--verify-rerun` exited 0 but state=not-evaluated, reason=verify-state-missing. Neither is a test pass. Registry check exited 1 because the non-quay repository lacks the known-sample carrier; scan reported refs=0, carriers=27, universe=0, not pass. Anti-drift found nine actual files within ten Touches; merge develop had no conflict. No full suite or fan-in workflow was run.

Actual execution cgroup: memory.max=27917287424, memory.high=max, cpu.max=`max 100000`. Two single-thread Laura children had sampled RSS 2121884+2436852 kB; this was not a controlled benchmark. Independent fresh-context audit passed ten fake-contract tests plus thirteen in-memory producer/checker controls. Final added derivation four-call read-only review found no issue; that narrow audit is not represented as independently establishing the actual real-run counts. The existing ADR007 dark-axis declaration remains unchanged.

## Needs-Human

当前最终阻塞（2026-12-31，v3 execution 后）：v3软件输出契约修复与预声明的full-context配对诊断已经实现并实际执行，不再等待此前的工程授权。八个必需Laura单元在有界一次修复后仍为native-empty/partial-native-empty，无有效WAV；有效full覆盖仍为88/96，原AC1/3/4/5未满足，AC2/6两勾保持原样。本轮证据正文写回后，以独立status-only CAS停泊needs-human，不申请done；下列历史ready/recover/待授权措辞不是当前状态依据。

- 阻碍原因：已授权的软件修复执行完毕后，必需有效full覆盖仍缺八个Laura单元（88/96）；这是模型输出行为与现行完成契约之间的未决裁定，不是缺资源、未运行或等待旧授权。负责人须决定模型/checkpoint/推理行为层面的补救，或明确另行批准未来AC契约重写；执行者不得自行放宽覆盖、把native-empty计作有效输出、换seed重抽、重复成功推理或消费heldout挑winner。当前default完整checker仍以comparison-required-complete-real-runs拒绝，partial evidenceValid=true不等于complete=true。

### 历史叙述（v3执行前，保留原文；不代表当前状态）

当前仍needs-human，主会话另行recover，本轮不恢复。candidate-incremental-repair-v3已授权本任务内软件修复与预声明小量full-context诊断；不再等待另立修复任务/同一EOS契约重复授权。先独立decode/unit与calibration silent/voiced、voiced guard parity，再有界补失败8；native-empty如实记录，不强迫有声、不填零/mixture冒成功，仍无法满足原有效full覆盖则AC1/3/4/5保持未满足并给精确receipt，不自降门或挑seed/heldout winner。旧输出/失败与下方驱动记录均保留历史。

历史停泊原因（2026-12-31，现已由v3原位工程授权替代“等待另立/授权”部分）：已批准的必需Laura silence/return单元在官方模型EOS路径不产生可合成codec，8项无有效音频，且任务明文禁止把空输出或not_evaluable作为完成。需要负责人裁定：提供可覆盖这些单元的明确官方checkpoint/预注册推理修复；或另行授权并预注册EOS/空输出的处理契约与测试，再独立执行。不得由执行者改seed抽到成功、伪造零WAV、弱化原AC/DoD或消费heldout挑winner。建议保留本轮完整失败与88条真输出作为基线，后续以明确的模型/推理修复任务承载，不自动重派同一未变模型。

## Blocker

**2026-12-31T05:22:36.429Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/6，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：90ba68ba-6adc-428c-89a4-e32b9bafb46b

## Human Decision — Laura coverage deferred (2026-12-31)

用户在被问及「8 个 Laura 单元 native-empty 如何收口」时明确选择**先搁置**：本任务不在真实级联的关键路径上（`gap-real-diarization-tse-cascade` 只硬依赖活动门任务），先把活动门与固定 WeSep 的真实级联跑出结果，再回来决定 Laura 的契约处理。

- 该裁定不改变本任务任何 AC/DoD、不勾选、不 done、不放宽有效 full 覆盖要求；88/96 与 8 个 native-empty 维持原样记录，AC1/3/4/5 仍未满足。
- 在本任务再次被要求续做之前，不得把「暂缓」解释为「可以把 native-empty 计作有效输出」或「可以挑 seed/checkpoint 凑数」。
- 将来续做时的合法方向只有两类，且都需新的明确裁定：(a) 版本化契约修正，把 native-empty 记为模型不支持、单列且不计入有效覆盖，checker 相应版本化；(b) 降为两模型完整对比、Laura 仅作附带观察。二者都不是本裁定已批准的现已可执行动作。
