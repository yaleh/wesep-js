# 同录音输出域预检：matched negatives v2

## 评分前协议

本任务是新的只读复算，不改写前作任何字节、规则或 done 状态。不实现条件门。
协议以本任务模块的 `PROTOCOL` 为准：C1 是 `target+other` 对同录音、同中文语言的
`only-other`，C2 是换人边界的目标支持/无目标支持两侧，C3 是 `only-target` 对
`only-other`。层只提供构成，不是自足 AUROC 总体，`target+other` 定义上只有正类。
极性一律由 targetSupportRatio>0 决定，不按层名猜测。

负类选择在任何 cosine 计算前冻结。先按 natural 优先、record ordinal/start 稳定顺序清点，
以原始录音 SHA 对应的区间贪心去重（任意原始区间重叠的负块只保留先到者），不以输出、
cosine、AUROC 或预期难度选择。只用已有 owner pilot/长目标池与完整 2s、已知归属块。
配对要求原始录音 SHA 和语言相同；合成输入若跨多个录音则不能冒充一个同录音单元。
0.8–0.9 仅为披露目标，不是筛选条件。选择列表、顺序、源绑定与协议整体 SHA 一起冻结。
冻结后增删、重排或改变配对规则都记 protocol-violation，禁止裁决。

C1 先检查两侧各 n>=30 与同语料负类总 n>=30。不足时不计算 AUROC，也不得杜撰
`headroom`；它为 null，计算式仍明确为 `1 - AUROC(cos_in)`。这不是 headroom=0，
也不是 criterion_inapplicable。充分支持下才先检查 headroom<0.05，并仅将该状态解释为
「固定增量判据在饱和输入分数上不可测」。充分余量下，输出 AUC>=0.80 且分组配对
bootstrap 差值 CI 下界>0 才满足 go 的分数条件。不存在再要求固定 +0.05 增量的规则。

CI 按共享录音 SHA **或**说话人身份的连通分量整组重采样（2,000 次，seed 20270102），
同一组的两个域/两侧一起抽样，不把块当独立对象。组数<10 的 CI 仅描述、禁止用于裁决；
本协议将组支持不足归为 data_insufficient，而不是将描述性 CI 当反证。完整分量的
calibration/heldout 在评分前按 `SHA256(split-v2|component)` 的首字节奇偶固定。
继承的 calibration/heldout 单列；同一人的跨录音不能被称为独立说话人留出。

20ms 主读数是已绑定 canonical B0 的逐样本能量交付代理。全臂 input-active 帧
RMS(output)/RMS(input) 的中位数作一个 gain，outputRms/gain>=0.01 计能量交付；
目标归属帧未交付计潜在漏听，他人独占归属帧交付计潜在误放。unknown 单列。
它不是身份/可懂度真值，尤其重叠输出无法靠能量证明留下了谁。无工作点收益判定。
近静音标记沿用块 RMS 比<0.01；不从成本中移除，按方向披露。zero/zero 静音也明确计数。
部分末块不进入完整 2s 对比，但它的全部有效样本仍计入成本及构成披露。

本次 runner 专门支持「先清点即可证明不足」的停止分支：若任一对比两侧均达 n=30，
它拒绝进入未经这次审查的评分执行路径，而不是编造分数或自动调用模型。
统计核的八个具名夹具覆盖四种裁决、C1/C2/C3、分组 CI 与冻结变更。
没有真实充分支持时，夹具 go 不等于实测 go。

## 复算接口

私有 config 仅含 manifest、baseline、longTarget 三个只读位置；不提交到仓库。

```sh
node tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs --inventory --config "$PRIVATE_CONFIG" --private-out "$PRIVATE_RUN"
node tools/experiments/cascade/output-domain-precheck-matched-negatives.mjs --rebuild --config "$PRIVATE_CONFIG" --private-out "$PRIVATE_RUN"
node tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs --config "$PRIVATE_CONFIG" --private-out "$PRIVATE_RUN"
node tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs
node tools/experiments/cascade/check-output-domain-precheck-matched-negatives.mjs --mutate
node --import tsx --test test/output-domain-precheck-matched-negatives.test.ts
npm run typecheck
```

inventory 建立独占的私有 0700 目录，写入 0600 冻结清单；不计算 cosine。
rebuild 先重新认证原始输入、manifest 的完整内容/标签/配方/选择、两份 pilot cache、
长目标 selection/receipt、逐文件 canonical 输出 SHA，再核对冻结清单。
模型不被加载，输出从已有缓存读取；所有新写入只允许在本 task checkout。
公共报告用 repo-relative 源引用，留存聚合归属直方图、不留音频/嵌入/逐帧分数/私有路径。
默认 checker 对聚合充分统计量重算，并核对文档 seal 与源绑定；它不冒充原始媒体复放。
只有显式提供 config 和 private-out 才能逐字节重读 PCM；显式缺件/坏件不降级。

## 本任务未回答的问题

- 任一域是否已足够做 miss-first 判定：需要工作点目标保留率与误放代价，本任务不回答。
- 输出域门/拒绝门的收益、训练路线及生产可用性：本任务不回答或授权。
- 在其他数据上的等效性/信息不存在：CI 含 0 不是等效性证明，不能据此作结。

## 实测清点与裁决

**裁决：data_insufficient，不是 no_go，也不是 criterion_inapplicable。**
在这份已授权数据与评分条件下未观察到可作裁决的稳定增量证据；原因是预注册对比
缺同录音负类与独立分组，不是已经证明没有增量。没有作等效性/无信息/路线封死推断。

协议/实现先提交为 `48b337f`，随后才清点冻结；cosine 在整个实测停止分支中均未调用。
清点退出 0：32 条 canonical B0 播放记录（pilot 16、长目标 16），396 个完整时间线块、
31 个部分末块。该计数包括原先不走模型的静音/路由块，不是前作只数 model block 的
393。长目标目录的 338 个 WAV 是 306 个缓存 model block + 32 个两臂全文件输出，
不是 338 个独立 block；本次只读 B0 的 16 个全文件输出，逐个核对历史 outputSha256。
所有 pilot B0 cache/输入/输出、长目标输入/selection/receipt/输出均认证。

符合中文、已知归属、完整 only-other 的负类候选 **13** 块。按冻结的原始区间去重去掉
9 个重叠/复用块后，实际 **4** 块，全部来自一个原始录音 SHA：
`f5deaad910f24be8caefd74578c99fab2f6044a766757b82d90a11cc37e202f5`。
其来源为 pilot 自有非目标 B 段，原始样本区间依次为 [40000,72000)、[72000,104000)、
[104000,136000)、[136000,168000)，共 8 秒、4 个完整 2s 块；中间停顿允许，
target 支持为 0、other 支持分别占 0.46/0.37/0.59/0.28。
没有从 falcon、英文辅助源或长目标 owner-only 录音借负类。

冻结选择内容 SHA256：`430955566b114e50b944bbded82ba5d42349ebbd5f6540e26861092578509788`。
冻结容器整文件 SHA256：`3a84f8c159db073d756be35dc31b13f33efbffa1fb9e477cef9e85e15ad11f99`。
完整清单包含来源文件的匿名 record ID、input/output/source SHA、原始他人段范围、
完整块数、组与 split；在 ignored 私有目录内保留，公共报告保留 sourceFiles 绑定及聚合。
冻结之后没有挑选、补数或重排。0.8–0.9 **未用于挑样本**。

| 对比对 | 正侧层、n | 负侧层、n | 分组 | 输入/输出 AUROC、差值、CI | 缺口 |
| --- | --- | --- | ---: | --- | --- |
| C1 主判据 | target+other: 8 | only-other: 4 | 1 | 全部 null；insufficient-n | 正侧缺22，负侧缺26 |
| C2 并列 | 换人后有目标支持: 0 matched（匹配前8） | 全程无目标支持的换人: 0 | 0 | 全部 null；insufficient-n | 匹配后两侧各缺30 |
| C3 参照 | only-target: 4 matched（匹配前346） | only-other: 4 | 1 | 全部 null；insufficient-n | 两侧各缺26 |

C1 负侧是**结构性语料缺失**：同录音只有 4 个可用、互不重叠的他人独立块，
不是采样偶然漏抽；不允许放宽标签/扩大数据范围。C2 没有带非目标间身份切换标注的
负侧，不能拿 VAD 停顿冒充他人换人，也不能说这证明目标判断不可能。
`target+other` 的 8 块都是正类；不索取或杜撰该层内部负类。

**实际 C1 cos_in=null，是否在预期0.8–0.9=null（insufficient-n）**。
`headroom = 1 - AUROC(cos_in) = 1 - undefined = undefined (JSON null)`。
DoD 要求披露数值，但同一合同禁止任一侧 n<30 时报告 AUROC；此处遵守后者，
明确记不可计算，绝不将历史或小样本 AUC 代入伪造 headroom。未执行 headroom<0.05
的数值比较，也没有把此缺数冒充 criterion_inapplicable。

全部时间线有两个连通分量：一个归属说话人/录音分量（含 A/B），另一个是零说话人的
纯数字静音分量。冻结 split 是 calibration=1（仅静音）、heldout=1（说话人分量）；
有效对比只有一个分组，独立 calibration 说话人组=0。
继承时间线块数是 calibration=60、heldout=66、long-target未分配=301；这不是新的
独立说话人划分，不把同一 A 在两侧重复出现称作独立留出。
所有实测对比的 CI 为 null、标注 descriptive-not-for-decision，绝不算块独立 CI。

## 分层构成（不是层内 AUROC）

下表含完整与部分时间线，含路由静音、复用合成素材及 unknown；这与上表只允许
完整、已知归属、同录音匹配的对比支持不同。详细 min/p05/median/p95/max 分布在 JSON。

| 层 | 块数 | 正类 | 负类 | targetSupportRatio 中位数 [min,max] | otherSupportRatio 中位数 [min,max] |
| --- | ---: | ---: | ---: | --- | --- |
| only-target | 364 | 364 | 0 | .44 [.01,1] | 0 [0,0] |
| only-other | 17 | 0 | 17 | 0 [0,0] | .44 [.20,.89] |
| target+other | 8 | 8 | 0 | .29 [.29,.92] | .20 [.20,.38] |
| turn-boundary：有目标支持 | 8 | 8 | 0 | .29 [.29,.92] | .20 [.20,.38] |
| turn-boundary：全程无目标支持 | 0 | 0 | 0 | null | null |
| near-silent（跨层） | 48 | 9 | 39 | 0 [0,.857143] | 0 [0,.88] |

near-silent 39 个无目标块中包含纯静音，不能把它们全部算 only-other。
换人谓词只识别已标注的目标/他人独占身份转移；不会从非目标声音能量猜测两位他人身份。

## 20ms 主读数与近静音方向

全臂 median gain=**0.17932114753447212**。目标归属支持 **325.76 s**，gain-normalized
能量交付率 **0.7690938114**，潜在漏听 **75.22 s**，其中 exact-zero 目标支持 **16.48 s**。
他人独占支持 **16.14 s**，潜在误放 **7.16 s**；unknown **1.50 s** 单列。
这些分母是暴露播放时间线（包含重复合成来源与部分末块），不是独立语料时长，
也不是目标身份/语音可懂度的验证结论。近静音成本没有被滤掉。

- 目标支持上的近静音：9 块，目标支持 **7.90 s**，均为潜在漏听；按主能量代理
  实测其中 **7.86 s** 未交付。不能把输出幅度变小直接等价于听不懂。
- 他人独占支持上的近静音：6 个无目标他人块，跨全部近静音块的他人独占支持
  **4.60 s**，潜在正确拒绝；按主能量代理仍有 **0.04 s** 潜在误放。
- 近静音没有从逐样本分母或成本中移除；所有部分末块亦保留有效样本权重。

本次新增 **positiveTseCalls=0、negativeTseCalls=0、newEmbeddingCalls=0**；
provider=cpu、threads=1、uploads=0、trainingSteps=0、paidCalls=0。
既有同语料负类已有 canonical B0 输出，因此无需新增负类推理；这不是用跨语料缓存替代。

## 外部压力测试：不进主判据

falcon 前作历史结果仅作压力背景，**不进主判据、不参与任何裁决**：
pooled 输入/输出 AUROC=0.982430/0.985552，差=0.003122，描述性块 bootstrap
差 CI=[-0.002950,0.009388]；zh=0.966182/0.975032，en=0.994959/0.993279。
其替换注册 pooled=0.671361/0.696079。前作报告 SHA 与规则保持原样。
这些跨语言/信道/语料/采录条件的混淆不支持单独归因于语言；配对差也不保证抵消混淆。
本次没有复放已丢失的 falcon 私有原始输出，更没有把其历史 137 负类计入 C1。

## 逐项验证记录

1. Red-first：具名测试首次退出 1，原因是新模块不存在；随后实现统计/清点/复放，
   在第一次 inventory 之前提交完整协议。八个具名机制实际执行，0 skip。
2. 负类 inventory 退出 0，写出私有完整清单与冻结 SHA，13→4，先清点后决策；
   没有调用任何 cosine，实际输入 AUC/预期区间标记按 insufficient-n 抑制。
3. rebuild 退出 0，写出新 JSON；预算断言 positiveTseCalls=negativeTseCalls=0，
   uploads=trainingSteps=paidCalls=0、CPU threads=1。
4. JSON 同时包含各层构成分布与 C1/C2/C3 两侧计数/缺口/分组/空 AUC 与空 CI；
   空值是 mandatory n 闸生效，不是成功的分数或 CI。
5. C1 明确 data_insufficient；headroom 计算式及不可计算原因具名披露，未越过前置支持门。
6. 20ms 主能量代理和近静音双方向的样本权重/秒数均复放测得，未删除代价。
7. 录音+说话人连通分量与冻结 split 已核对；未按块独立重采样，未把一组说成多组。
8. 外部压力单列历史数值并标 inMain=false/inAnyDecision=false；混入主判据的变异被拒绝。
9. 完整定向测试 **11/11 pass、0 skip**；显式原始源复放 checker 退出 0，
   mode=authenticated-canonical-source-replay、rawReplay=true、newInferenceCalls=0。
   默认 checker 退出 0，仅 sealed-aggregate-rederivation、rawReplay=false。
   提交树导出到另一干净根（无私有缓存）后，同一 checker 亦退出 0，并诚实保持 rawReplay=false。
   六个独立篡改文件经真实 CLI 各退出 **1**，命中 analysis-rederivation：headroom 夸大、
   单类层自足 AUC、单类层伪造负类、外部混入、块 CI 冒充分组、小样本仍报 AUC。
10. `git diff --exit-code develop --` 三个受保护前作文件退出 0。
11. `npm run typecheck` 退出 0；scope-and-privacy 子测通过，无新增媒体/嵌入/逐帧分数或私有路径。

要求的 worker `--verify-run` 已后台执行，进程退出 0 但 classification=not-evaluated，
原因 no-scoped-command-declared；`--verify-rerun` 退出 0 但 verify-state-missing、
state=not-evaluated。两者**不冒充门通过**，未写绿缓存。

要求的 registry bare-filename `--check` 退出 1：非 Quay-shaped 项目缺少
`plugin/scripts/quay-deliver.ts` 的 known-sample 校准载体，不是任务新增的 bare pin。
`--scan` 实测 universe=0、refs=0；`--check-delta develop` 退出 3、not-evaluated。
在本 worktree 私有目录导出的 pristine develop 上，`--check` 同样退出 1、同一 known-sample 错误。
未向本项目添加 Quay stub，也未修改插件或添加 waiver。这不是通过的 scan。
完整 suite、done 翻转和最终 fan-in 均留给 worker-driver，本 worker 不自行执行。

## 独立复核后的只读修正

独立复核发现初版将正侧缺口一律归为 sampling-shortfall，未区分匹配损失。
现已明确：C3 正侧匹配前346、匹配后4，丢失342块，属于同录音匹配支持的结构性缺失；
C2 正侧匹配前8、匹配后0，匹配损失8且匹配前仍缺22；C2 负侧缺身份切换标注。
C1 正侧8块仍属采样支持不足，负侧4块属结构性语料支持不足。两侧 n、成本和裁决未变。

修正未重新冻结或改动负类清单：冻结容器 SHA 仍为上述
`3a84f8c159db073d756be35dc31b13f33efbffa1fb9e477cef9e85e15ad11f99`。
显式 `--rebuild --refresh-report` 仅允许已知原始报告，或 facts/sourceFiles/freeze 全等的
后续报告刷新，并按旧报告内容 SHA 留私有 checkpoint；不重新推理或打分。
报告分别记录原始 inventory producer SHA 与当前 reader SHA；兼容比较只允许这个已钉住
producer 的实现身份差异，协议、每行、顺序、源 SHA、原始区间、分组、负类选择仍逐字比对。
原始公共报告 SHA 为 `1764ea057c83bc8203035aa27fd6fa4b8e42164652deff72671d3096718d03e3`，
其字节保留在私有 checkpoint 和历史提交中。修正后再次裸 `--rebuild` 退出0且不改报告。
外部混入负控现在真实将历史137个负类注入 C1 负侧/主计数，而非只翻一个说明 flag。

主能量成本覆盖全部暴露时间线，包括 pilot 英文辅助/多语言记录，仅为已披露的诊断分母；
它们不进入同中文同录音 C1 的 AUROC 支持或裁决。没有将此能量读数声称为工作点通过。
C2 的统计夹具验证两侧聚合，不声称现有 target/nonTarget 标签能识别他人之间的换人。

独立 fresh-context 复核覆盖提交 `d045b5e`，最终报告无剩余正确性阻断：独立跑过
11/11 定向测试、0 skip、最终两种 checker 均退出0、六个真实 CLI 变异各退出1；
独立验证冻结清单 SHA、四段负类原始区间、C1成员与同录音/说话人同组同split不变量。
另用独立循环从原始缓存重算20ms读数，gain/目标325.76s/潜在漏听75.22s/
他人16.14s/潜在误放7.16s/unknown1.50s均一致；typecheck仅由本 worker 执行（退出0）。
审阅明确：合成 go 只证明统计核，真实 runner 遇充分支持会停止等待另次审查，不冒充真实 go。
测试的 git 隐私差集依赖历史提交 `fa5c085`，浅克隆缺该提交时不可运行；默认 portable checker
无此依赖。未把这项已披露的测试可移植性限制包装为完全无依赖验收。

Report SHA256: acf1c21e7fb38ced5cbcccf90a949d1eb1ea9551bdb168dd6babe5301e901733
