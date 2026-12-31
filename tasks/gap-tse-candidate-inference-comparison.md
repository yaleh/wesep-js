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

在已批准六样本 frozen pilot 上真实比较 WeSep、USEF-TSE、LauraTSE，交付私有可试听音频和公开 JSON/MD 实测表，不以工具、fixture 或拒绝报告代替运行。机制查重 USEF 未见本库同交付任务，合并候选 none found（ABI 定点查询，非全库粒度脚本）。旧跨库比较仅线索，不算本轮证据；REAL/MTSE 训练不是前提。

<!-- dedup-ref --> separate：gap-target-activity-gate-calibration 负责活动门，本任务负责三候选分离音频与同素材比较，独立验收、源码路径分离；gap-real-diarization-tse-cascade 消费本任务预定 calibration 选择结果，不在本任务重复实现路由。

## Plan

复用 WeSep 基线/runtime；优先核验 `/home/yale/.local/share/claudecodeui/voice-tse-model-compare/{src/usef,weights/usef,same-corpus-v1/usef}` 的明确 architecture/checkpoint。Laura 使用官方 `https://github.com/Beilong-Tang/lauraTSE_code`、`https://huggingface.co/Beilong/LauraTSE` 与 `https://huggingface.co/alibaba-damo/audio_codec-encodec-zh_en-general-16k-nq32ds640-pytorch`，核验资源后适配 recipes/inference.sh 离线执行。逐模型记录整文件 SHA、checkpoint/config/source revision、runtime 和代码/权重各自许可，主动核对，不硬编码 missing 拒跑。

WESEP_PILOT_MANIFEST 使用 `/home/yale/.local/share/wesep-continuous-private/exploratory-pilot-final-20261231-cc4901/manifest.json`；WESEP_APPROVED_PILOT_SPEC 使用 `/home/yale/.local/share/wesep-continuous-private/source-policy-review-a6auxzbt/approved-pilot-spec.json`，全文件 SHA `41e0aa1dbc3300b0d3ef0a32899969b6ea645a8ca5bb47a7fd5367db1fdb9be0`、contract `afb48e189155034cb525555446d0c621d89c7c90f1e283f31d1a6d9aada6d9d4`。消费既有 schema、批准与冻结分组，不重审六项、不重哈希整个560池；同 primary reference，sensitivity 单列。source1 calibration、source2及同祖先B/C5/6 heldout，reference3 primary/reference4预指定 sensitivity；不以受评模型输出作唯一身份真值。

每模型先 P0/P1/P2/0dB-P3 四条 smoke，只检查原生采样率、输入/runtime、时间轴/latency、输出和资源；效果差不能跳 full。完整执行已有 SNR/P4/silence/return 矩阵，可按模型 resume，单臂硬缺口不阻挡其他独立臂；必需臂缺失仍不能完成。声明重采样、块处理、长度和延迟对齐，不暗截断、不重复 loop 喂友好样本、不失败回退 mixture。calibration 预定 selection/fallback 规则先固定并锁，heldout 不挑 winner 或回调参数；稳定 metrics 与易变 timing 分开，checker 绑定原始收据、私有文件 hash 和实际分组指标。

公开只存脱敏 JSON/MD；音频、embedding、逐字稿及试听路径索引留仓外0700目录/0600文件，raw float/WAV 与播放 gain 版分开。允许必要官方公开模型/代码/许可证下载，不向外发私人信息；每份下载独立新空目录、自写 scripts 另目录，Python -I。默认本地推理，不上传音频、不新采媒体、不付费服务/算力、不申请云 runtime、不训练、不改 src 生产/npm 流式接口。

## Acceptance Criteria

- [ ] `node --import tsx --test test/tse-candidates.test.ts` exit 0；保存具名红先行/绿读数，覆盖三适配器、原生sr/长度/延迟、同reference、resume、缺模型/许可和隐私正负控，具名子测实际执行而非空过滤。
- [x] `node tools/experiments/candidates/run-tse-candidates.mjs --manifest "$WESEP_PILOT_MANIFEST" --pilot-contract "$WESEP_APPROVED_PILOT_SPEC" --models "$WESEP_CANDIDATE_MODELS" --private-out "$WESEP_PRIVATE_CANDIDATE_RUN" --out evidence/candidates/tse-comparison.json --stage smoke` exit 0；三个核心模型各四条真实 WAV 与输入/runtime收据齐全，准入不按质量选样。
- [ ] 上条命令改为 `--stage full` exit 0；全部三候选完整 pilot 实跑、同输入/reference/分组的稳定指标与成本比较齐全，允许各自 NoGo；私有 raw/监听版试听索引存在，公开 `docs/experiments/tse-candidate-comparison.md` 与 JSON 逐实际模型版本一致。
- [ ] `node tools/experiments/candidates/check-tse-comparison.mjs --report evidence/candidates/tse-comparison.json` exit 0；实质校验所有三核心候选 WAV/原始收据hash、采样轴、分场景指标、selection锁与完整覆盖，拒绝缺臂、空输出、仅fixture、not_evaluable、旧结果冒充和仅字段存在。
- [ ] full 命令加 `--rebuild` exit 0，稳定 metrics/结论摘要相同且无推理/重发或第二次heldout评分；`node --import tsx --test --test-name-pattern='rebuild|tamper|selection-lock' test/tse-candidates.test.ts` exit 0，具名篡改原始runs/hash/指标/heldout选择负控确被 checker 非零拒绝，真结果正控通过。
- [x] `npm run typecheck` exit 0；专用测试的 scope-and-privacy 正负控实际通过，已提交公开产物不含私有音频/embedding/逐字稿，下载隔离与Python -I边界可审计，无生产接口变更。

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

## Needs-Human

2026-12-31 停泊原因：已批准的必需Laura silence/return单元在官方模型EOS路径不产生可合成codec，8项无有效音频，且任务明文禁止把空输出或not_evaluable作为完成。需要负责人裁定：提供可覆盖这些单元的明确官方checkpoint/预注册推理修复；或另行授权并预注册EOS/空输出的处理契约与测试，再独立执行。不得由执行者改seed抽到成功、伪造零WAV、弱化原AC/DoD或消费heldout挑winner。建议保留本轮完整失败与88条真输出作为基线，后续以明确的模型/推理修复任务承载，不自动重派同一未变模型。

## Blocker

**2026-12-31T05:22:36.429Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 2/6，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：90ba68ba-6adc-428c-89a4-e32b9bafb46b
