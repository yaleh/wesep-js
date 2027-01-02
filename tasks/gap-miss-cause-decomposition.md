---
id: gap-miss-cause-decomposition
title: miss 成因分解：未检出 / 判丢 / 路由后低于阈值 / 未分类，四桶逐样本恒等于原始 miss
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

### 问题：一个秒数里混了三种完全不同的失败

今天拿到的 `interiorMissSeconds`（长池 B0 **29.66 s**、B2 **21.22 s**、B2 最低点 **13.78 s**）分不清成因。`gap-miss-first-operating-point` 的瓶颈归因写的是「VAD/unknown/segmentation **与分离器能量损失**」，四个词并列，**没有分解**。

后果是具体的：任何新方案（换 VAD、换 diarization、换分离模型）上马后，miss 秒数变好还是变坏都归因不到组件——分不清是「这段根本没检出」「检出了但判定为静音/未知」「送进分离器了但输出太弱」。

本任务把同一个 miss 拆成互斥的桶，并**保持总和恒等**。

### 四个桶（预注册，看结果前冻结）

对每个未被交付的目标样本，按下列**互斥**顺序判一次：

| 桶 | 判定 |
|---|---|
| `undetected` | 该样本不在任何 VAD 区间内 |
| `dropped-by-decision` | 在 VAD 区间内，但该窗口的路由码为 **0（静音）或 3（未知）** |
| `routed-below-threshold` | 在 VAD 区间内，路由码为 **2（送分离器）**，但该样本所在帧的 `output / gain < 0.01` |
| `unclassified` | 其余（例如路由码 1 直通却仍低于阈值，或任何不自洽情形） |

**命名纪律**：`routed-below-threshold` 是**描述性**的——「送进了分离器，但输出低于交付判据」。它**不是**对分离器的因果归因：同一条低输出也可能来自该窗口的参考/注册不匹配。报告不得把它写成「分离器损伤 X 秒」。用户口语里的"路由后分离损伤"指的就是这个桶，但正文口径以本定义为准。

### 恒等式（本任务唯一的硬验收）

对**每条记录 × 每个点**：

```
undetected + dropped-by-decision + routed-below-threshold + unclassified
  ==  geometricInteriorMissSamples + geometricBoundaryMissSamples
```

即四个桶之和必须**逐样本等于**未宽恕前的原始 miss 总量（`miss-first-operating-point.json` 的 `facts.points[].records[]` 里已有该字段）。任一记录不等即 fail —— 否则这就不是分解，而是另立了一套指标。

### 宽恕额度不分配（预注册）

`1 s / 连续段` 的宽恕是**对总量**的，不对应任何具体样本位置。因此：

- 四个桶一律报**原始（未宽恕）**的在秒数与占比；
- 宽恕额度单独一行列出，**不摊到任何桶上**；
- 不得按比例、按最大值或任何规则把宽恕「分配」给桶——那会制造出不存在的精度。

### 覆盖的点（限定，不铺开）

四个点：`B0-default`、`B1-t0`（B1 网格最小点，28.56 s）、`B2-default`、`B2-min`（`t=-1, h=0, o=0.2`，13.78 s）。

**B1 必须标注为纯替代**：长池没有 b1 缓存输出，B1 的全部窗口都是 `substitutedB0Windows`（实测 `own=0`）。所以 B1 的分解描述的是「B1 的路由 + B0 的分离输出」，报告必须写明，不得当作 B1 端到端表现。

### 零新推理

只用已落地缓存：`long-target-outputs/` 的 306 个 block、`detectors.json` 的逐窗 `vad`/`embedding`/`vadRegions`、以及 `miss-first-operating-point.mjs` 已有的路由与交付计算。断言 `newInferenceCalls = 0` 且**复用同一套路由/交付实现**，不另写一套（防止口径漂移）。

### 非目标

- 不改 `miss-first-operating-point.json`、`miss-forgiveness-caliber.json`、`turn-taking-wrong-person.json` 任何字节。
- 不重新裁决臂的优劣；只分解已有 miss。
- 不引入新阈值、不改 priority 契约的任何常数。
- 不对分离器或 VAD 做因果归因，只报分解后的量。

<!-- dedup-ref -->
`gap-miss-first-operating-point` 产出的是阈值前沿（总量），`gap-metric-caliber-alignment` 裁的是两族口径谁权威；本任务把已落地的 miss **按成因拆开**，不重做前沿、不重裁口径。

## Acceptance Criteria

- [ ] `node --import tsx --test test/miss-cause-decomposition.test.ts` 退出 0，**六个具名子测**实际执行、0 skip：(a) `undetected` 仅在该样本无 VAD 覆盖时为真；(b) `dropped-by-decision` 仅在路由码 0/3 时为真；(c) `routed-below-threshold` 仅在路由码 2 且 `output/gain < 0.01` 时为真；(d) `unclassified` 单列且**永不被并入其它桶**；(e) 四桶之和逐记录等于 `geometricInterior + geometricBoundary`（样本级误差必须为 0）；(f) 宽恕额度不出现在任何桶里（试图把额度摊进桶即 fail）。
- [ ] 分解命令退出 0，写出 `evidence/cascade/miss-cause-decomposition.json`；断言 `newInferenceCalls = 0`；对 306 个 block 逐文件核 hash；**默认点总量必须复现已落地的 B0 29.66 s / B2 21.22 s（±0.02 s）**，不等即 fail。
- [ ] 报告给出 4 个点 × 4 个桶的在秒数与占比表，并对每点单列宽恕额度（不分配）；`B1` 行必须标注 `substitutedB0Windows` 占比与"非 B1 端到端表现"。
- [ ] 报告给出**瓶颈结论的更新**：原先「VAD/unknown/segmentation 与分离器能量损失」并列的说法，现在必须替换为按桶量化的陈述；若某一桶占主导，明确写出，并说明 `routed-below-threshold` 不是因果归因。
- [ ] checker `check-miss-cause-decomposition.mjs` 退出 0；对四类篡改非零拒绝：把 `unclassified` 并入任一桶、把宽恕额度摊进桶、改动某桶使总和不再等于原始 miss、把 `routed-below-threshold` 改写成"分离器损伤"的因果表述。
- [ ] **不改动断言**：`git diff --exit-code develop -- evidence/cascade/miss-first-operating-point.json evidence/cascade/miss-forgiveness-caliber.json evidence/cascade/turn-taking-wrong-person.json` 退出 0（三份报告字节不变）。
- [ ] `npm run typecheck` 退出 0；`scope-and-privacy` 子测退出 0，仓内无音频/嵌入/逐帧分数/私有绝对路径。

## DoD

报告合入 develop，给出**每个点、每个臂的四桶分解**，且四桶之和逐记录等于原始 miss（样本级恒等），宽恕额度单列不分配；并把瓶颈结论从「四个原因并列」替换成按桶量化的陈述。

只给百分比不给样本级恒等不算落地；把宽恕摊进桶不算落地；把 `routed-below-threshold` 写成因果结论不算落地。

## Touches

- `tools/experiments/cascade/miss-cause-decomposition.mjs` (new)
- `tools/experiments/cascade/check-miss-cause-decomposition.mjs` (new)
- `test/miss-cause-decomposition.test.ts` (new)
- `docs/experiments/miss-cause-decomposition.md` (new)
- `evidence/cascade/miss-cause-decomposition.json` (new)
- `tasks/gap-miss-cause-decomposition.md`
