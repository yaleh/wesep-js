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

## Results

### 明确裁决与边界

**requirement_unreachable（仅限本次冻结网格与缓存管线），operatingPointNotSelectable=true。**
全部36点请求的上下文覆盖率都是100%，排除0，10%覆盖底线没有砍掉点；没有缺逐窗输入。
没有一个点达到段内漏0。最低为B2的**13.78s**，对应阈值-1或0、hangover0.2s、迟滞0或0.05，
modelCalls=17，valid-context duty=**0.0577113409**（5.7711%）。这些是描述性极值，**不是选定工作点**。
B1最低28.56s，B0固定29.66s。不能将该有限网格结论外推成其它模型/所有阈值都不可能。

冻结协议及实现先提交为 `dee9d0ace97072afa508b7cfe961803d62c5f86b`，再执行首次扫描。
报告的registration保存该提交、文档Results前缀SHA与协议SHA。第三版合同来自Provider ABI，
初版的不可执行条件在扫描前由作者修订；worker没有自行改AC或阈值放宽。
306块逐文件SHA认证（B0=296、B2=10），32个完整默认输出重建、292段对账一致；新增推理0。
默认B0=29.66s/B2=21.22s，误差0，默认替代0/排除0。

### 全部扫描表

下表边界漏均为已继承合同的counted boundary=0（cap overflow计interior）；这**不表示**
原始首尾没有丢失。几何首尾漏与宽恕、每文件整数充分统计量、输入/上下文/输出SHA都在JSON。
所有行coverage=100%、excludedWindows=0。O/S/E依次为自身输出/B0替代/排除上下文数。

| 点（B2的h=迟滞，o=hangover秒） | 段内漏s | 首尾计数漏s | duty | modelCalls | O/S/E |
| --- | ---: | ---: | ---: | ---: | --- |
| B0-default | 29.66 | 0 | .990342 | 296 | 296/0/0 |
| B1-t-1 | 28.56 | 0 | .990342 | 296 | 0/296/0 |
| B1-t0 | 28.56 | 0 | .990342 | 296 | 0/296/0 |
| B1-t0.1 | 30.04 | 0 | .990342 | 296 | 0/296/0 |
| B1-t0.3 | 42.06 | 0 | .979455 | 292 | 0/292/0 |
| B1-t0.5 | 119.82 | 0 | .428757 | 127 | 0/127/0 |
| B1-t0.7 | 159.92 | 0 | .027303 | 8 | 0/8/0 |
| B1-t1 | 161.84 | 0 | 0 | 0 | 0/0/0 |
| B2-t-1-h0-o0 | 14.44 | 0 | .057711 | 17 | 10/7/0 |
| B2-t-1-h0-o0.2 | 13.78 | 0 | .057711 | 17 | 10/7/0 |
| B2-t-1-h0.05-o0 | 14.44 | 0 | .057711 | 17 | 10/7/0 |
| B2-t-1-h0.05-o0.2 | 13.78 | 0 | .057711 | 17 | 10/7/0 |
| B2-t0-h0-o0 | 14.44 | 0 | .057711 | 17 | 10/7/0 |
| B2-t0-h0-o0.2 | 13.78 | 0 | .057711 | 17 | 10/7/0 |
| B2-t0-h0.05-o0 | 14.44 | 0 | .057711 | 17 | 10/7/0 |
| B2-t0-h0.05-o0.2 | 13.78 | 0 | .057711 | 17 | 10/7/0 |
| B2-t0.1-h0-o0 | 16.12 | 0 | .054606 | 16 | 10/6/0 |
| B2-t0.1-h0-o0.2 | 15.06 | 0 | .054606 | 16 | 10/6/0 |
| B2-t0.1-h0.05-o0 | 14.62 | 0 | .054606 | 16 | 10/6/0 |
| B2-t0.1-h0.05-o0.2 | 13.96 | 0 | .054606 | 16 | 10/6/0 |
| B2-t0.3-h0-o0 | 24.64 | 0 | .034129 | 10 | 10/0/0 |
| B2-t0.3-h0-o0.2 | 22.78 | 0 | .034129 | 10 | 10/0/0 |
| B2-t0.3-h0.05-o0 | 24.36 | 0 | .034129 | 10 | 10/0/0 |
| B2-default | 21.22 | 0 | .034129 | 10 | 10/0/0 |
| B2-t0.5-h0-o0 | 88.46 | 0 | .023890 | 7 | 7/0/0 |
| B2-t0.5-h0-o0.2 | 86.10 | 0 | .023890 | 7 | 7/0/0 |
| B2-t0.5-h0.05-o0 | 87.24 | 0 | .023890 | 7 | 7/0/0 |
| B2-t0.5-h0.05-o0.2 | 84.20 | 0 | .023890 | 7 | 7/0/0 |
| B2-t0.7-h0-o0 | 146.06 | 0 | .006826 | 2 | 2/0/0 |
| B2-t0.7-h0-o0.2 | 146.00 | 0 | .006826 | 2 | 2/0/0 |
| B2-t0.7-h0.05-o0 | 145.34 | 0 | .010239 | 3 | 3/0/0 |
| B2-t0.7-h0.05-o0.2 | 145.22 | 0 | .010239 | 3 | 3/0/0 |
| B2-t1-h0-o0 | 161.84 | 0 | 0 | 0 | 0/0/0 |
| B2-t1-h0-o0.2 | 161.84 | 0 | 0 | 0 | 0/0/0 |
| B2-t1-h0.05-o0 | 161.84 | 0 | 0 | 0 | 0/0/0 |
| B2-t1-h0.05-o0.2 | 161.84 | 0 | 0 | 0 | 0/0/0 |

B2的非支配主漏/duty前沿依次包括（低duty→低漏）：161.84/.0、146/.006826、
145.22/.010239、84.20/.023890、21.22/.034129、13.96/.054606、13.78/.057711。
JSON保留等值点id，不靠人工选取一行代表“校准结果”。

### 瓶颈定位（不把所有残差归咎分离器）

放宽B2门限可从默认21.22s降到13.78s，表明阈值确有7.44s可回收；但最宽松余弦门仍
留下几何段内漏12.34s和边界cap溢出1.44s，阈值并不能消除继承的VAD/unknown/
segmentation约束或TSE的能量损失。B0没有目标SV拒绝门仍漏29.66s，故瓶颈不是
“仅把目标门限再调松”就能消除的；固定管线的路由/分离交付地板仍在。现有总量不能把
13.78s全归因于分离器，也不能分离VAD、unknown、segmentation各自的因果份额。
没有作oracle分离上限实验；后续应另立归因/路由任务，而不是把本报告当作训练路线授权。

### 泄漏：仅历史heldout描述，不参与裁决

| 臂 | pilot listening s | exclusive-other s | leak s | 最大单次s | 按10s/600s允许s |
| --- | ---: | ---: | ---: | ---: | ---: |
| B0 | 121.2 | 16.14 | 9.0 | 1.96 | 2.02 |
| B1 | 121.2 | 16.14 | 6.3 | 1.96 | 2.02 |
| B2 | 121.2 | 16.14 | 7.0 | 1.96 | 2.02 |

这是前作真实canonical输出派生的历史heldout单行读数，没有重新扫描、没有校准，也没有
纳入本任务主判据。三臂总量都超过该描述性总预算。calibration支持为0，泄漏不可评，
不是0；长池泄漏也不可评。不存在可用工作点选择，缺口与所需资产在JSON具名列出。

### 逐项验收与执行门读数

1. 定向测试9/9 pass、0 skip：七个AC机制子测(a–g)、五类CLI篡改拒绝子测、scope-and-privacy。
   首轮Red-first退出1（新模块不存在），继承口径/缓存身份/10%边界在首次扫描前先做具名机械验证。
2. 正式`--replay`退出0，36点、306块、100%覆盖、newInferenceCalls=0；默认替代/排除均0。
3. 默认对账B0=29.66、B2=21.22，与前作误差0；未改一份前作报告。
4. 全表和主裁决requirement_unreachable、最小13.78s及代价已报告；无选定点。
5. operatingPointNotSelectable=true、两条原因与补齐资产具名；pilot heldout仅描述，calibration/长池泄漏null。
6. 默认checker退出0（sealed aggregate、rawReplay=false）；显式原始缓存checker退出0
   （authenticated source replay、rawReplay=true），后者再次逐字节认证并重算全表。
   五个真实CLI篡改各退出1，全部命中analysis-rederivation：段内漏变小、不可评泄漏变0、
   声称已选工作点、声称已校准泄漏、覆盖不达底线仍报数值。
7. 三份受保护报告的`git diff --exit-code develop -- ...`退出0。
8. `npm run typecheck`退出0；scope-and-privacy通过，未提交私有媒体或逐帧/嵌入数据。

要求的worker `--verify-run`已后台执行并退出0，但classification=not-evaluated，
原因no-scoped-command-declared；`--verify-rerun`也退出0，但verify-state-missing、
state=not-evaluated。**两者不是门通过**，未写任何绿缓存。项目未声明scoped gate；
完整suite、done翻转与最终fan-in交由worker-driver，本worker不自行执行。

要求的registry `--check`退出1，原因非Quay-shaped项目没有known-sample carrier；
本工作树私有目录导出的pristine develop同命令也退出1、同一错误。`--scan --json`
实测scriptCount=0、refs=[]、exit0；不是将失败的校准检查冒充通过，未加stub或waiver。
已提交差集的anti-drift Touches检查退出0：5个实际文件均在6条声明内。

### 独立复核与读面修正

独立fresh-context复核实际重跑初版9/9定向测试和默认checker，发现两处正确性问题：
缺失JSON时从最新文档提交推断注册提交会漂移；部分支持的零漏点不能与完整支持点比较Pareto。
修复提交6bdcec1：固定原始dee9d0a注册身份，认证原始producer哈希、冻结协议哈希/网格正文、
文档前缀；当前reader哈希另由sourceBindings绑定。Pareto只比较完整支持点，补两条回归。
独立复核随后检查该修复diff并核对原始producer哈希，确认两项已修复、无新阻断；
没有冒称独立复核重跑了私有PCM。最终11项定向测试与原始复放由本worker实跑。

真实移走公共JSON到ignored checkpoint后，按相同命令从“缺失报告”重新生成成功：注册提交
仍dee9d0a。对新旧JSON的registration/protocol/facts/analysis/blockVerification/
privateBindings/execution/limitations逐项deepStrictEqual，全部相同；改变仅是当前reader
源码绑定。初版完整扫描报告SHA为56725b33d3e0175333cdad8ea31956aca1c6e04d9030b8dfb9fb19345946d934，
其字节在Git历史与私有checkpoint保留。没有改网格、阈值、覆盖底线或任何测量结果。

Report SHA256: 973288cc137b09e2c670eac6bfa11c77c0ab579bb2dc6cc0c105e8207d8e258b
