# Miss-first 主判据前沿（第三版合同）

## 评分前冻结协议

任务作者在首次扫描前经Provider ABI修订合同：去除不可执行的B2′扫描、calibration选点、
heldout一次选点评估；不创建split，不给出选定工作点。第三版再修正hangover可越过VAD
边界的覆盖前提，禁止使用路由集合子集论证，并冻结10%排除底线。原默认审计仍有效。

本任务只复用已落地的activityGates、gateWindows、makeRoutes、measureCaliber，不改臂。
B0固定；B1的阈值网格为[-1,0,0.1,0.3,0.5,0.7,1]，窗口1.5s、迟滞0.05、hangover0.2s；
B2为同七阈值×迟滞[0,0.05]×hangover[0,0.2]。合计36行（1+7+28），不追加网格。
阈值-1是最宽松的有限余弦门，但仍保留原始unknown/VAD/segmentation约束，不是假想oracle。
默认B0/B2保持原策略1.5s/0.3/0.05/0.2；B1没有长池自有输出，全部作为反事实扫描点。
本协议和实现先提交，随后才扫；报告绑定该冻结提交、协议SHA和文档本节前缀SHA。

## 指标与预算

主读数严格调用已落地measureCaliber的boundaryOnlyForgiveness：首尾各1s的target-active
ordinal窗口并集、**每段共用1s总宽恕上限**，超限仍计入counted interior。不是每端独立
给1s信用。几何段内/边界漏、宽恕另列。默认点以29.66s/21.22s对账，容差0.02s。
固定采用前作全池默认gain：B0/B1=0.17797129749134313，B2=1；不在每个阈值点重新
归一化，以免整体衰减随调参被抵消。这是描述性、能量交付代理，不是身份或可懂度真值。

duty=validModelSamples/evaluatedListeningSamples；另列含padding的contextDuty和
routedSampleFraction，不把路由掩码占比冒充模型计算。modelCalls为反事实需要的已覆盖
模型上下文数，真实新增推理始终0。预算常数固定为单次2s、10s/600s；仅用于历史pilot
泄漏描述，不参与主判据裁决。长池exclusive-other支持为0，泄漏为not-evaluable/null。

## 覆盖与缓存身份

默认点全用自身输出：B0的296个块，B2的10个块加直通；默认替代/排除均须0。
扫描点优先自身缓存，否则只用B0同offset块替代，显式假定“TSE输出是相同mixture/context
与相同enrollment/model的函数、与臂无关”。这不是新测得的等价性；逐点报ownOutputWindows、
substitutedB0Windows、excludedWindows，并列每个排除窗口。

缓存认证链：原始input整文件SHA→固定起点和有效长度→完整2s右补零float32上下文SHA；
旧receipt按原路由调用顺序绑定每个output SHA，receipt/selection/嵌入和模型源绑定再由
前作重放器逐项认证。B0/B2各自的调用序号不冒充时间线offset。所有306个块逐文件重读。
用B0替代前也必须通过输入/上下文哈希、offset、有效长度身份检查。

hangover可延伸到VAD-false；不存在“其它臂必是B0子集”的假设。任何请求的2s上下文无
相符缓存就排除，既不插值也不补推理。排除比例excluded/routed严格>10%时该点
not_computable，**不报段内/边界漏或duty等测量，只报覆盖计数与排除清单**；恰好10%可报。
<=10%缺失点只描述保留下来的支持：排除整段不可用上下文，若触及目标段则整个目标段
不参与计量，避免截短run后把内部缺口变成首尾宽恕；额外报excludedTargetRuns。

## 裁决权限

只判主指标，不选择工作点、不按pilot泄漏排序、不合成双池分数。完整支持下任一点为0
才允许primary_reachable，报告零漏点所需最低duty/modelCalls；所有完整点均>0则
requirement_unreachable。若部分点缺支持，无法对整个预注册网格排除“缺失部分可达”，
总体保守记not_computable，同时明确给出可计算点的最低段内漏和每臂读数，不偷换成
分离质量已被证明不可能。缺逐窗输入也记not_computable并具名工件，不调用模型。

operatingPointNotSelectable必须为true：calibration无独占他人泄漏支持，长池无
calibration/heldout划分。补齐同输入身份的calibration负类canonical输出、按录音组
预注册划分和后续独立heldout评估后，才可另立选点任务。已有池已暴露，不能冒充盲测。

pilot只复用前作真实canonical输出派生的heldout历史聚合，每臂一行，不扫描，不假称
新raw replay；calibration泄漏必须not-evaluable/null。已有固定B2′ overlay诊断的
margin<2不可参数化，完整臂还需要缺失的分离输出CAM++回验，因此不参与本扫描，也不
将它降级为targetScore门。新rejection calibration并无相同mixture上下文TSE输出。

## 复算接口

```sh
node tools/experiments/cascade/miss-first-operating-point.mjs --replay --long-private "$LONG_CACHE"
node tools/experiments/cascade/check-miss-first-operating-point.mjs
node tools/experiments/cascade/check-miss-first-operating-point.mjs --long-private "$LONG_CACHE"
node tools/experiments/cascade/check-miss-first-operating-point.mjs --mutate
node --import tsx --test test/miss-first-operating-point.test.ts
npm run typecheck
```

producer写固定公共JSON；默认checker重算已封存的逐文件充分统计量和完整表/裁决/源绑定，
诚实标rawReplay=false。显式提供缓存才重读PCM并全表重放；坏件/缺件不降级。不加载模型，
不写私有源缓存。首次旧默认审计存入本工作树ignored私有checkpoint；公共报告为完整第三版。
所有公共路径为repo-relative，音频/嵌入/逐帧分数/私有绝对路径不提交。
