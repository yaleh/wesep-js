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
