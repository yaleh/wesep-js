# 级联度量修正（离线；2027-01-01）

消费入口：[`metric-corrections.json`](../../evidence/cascade/metric-corrections.json)。下游级联研究（包括 `gap-overlap-routing-decision-uncertainty`）应消费这个文件，不应把旧报告的无干扰 SI-SDRi 或电平敏感 retention 解释成内容损失。

## 不变的实验边界

本次仅重新读取既有 canonical float WAV、冻结的 pilot 标签/源信号与 run receipts；不运行 WeSep、SV 或 overlap 模型，不训练、不新增样本、不改路由、不拟合时间对齐、不做响度归一化。96 个记录臂覆盖 calibration/heldout、primary/sensitivity、B0/B1/B2。`execution.newInferenceCalls=0`。这是已暴露 pilot 的描述性重算，不改变原 no-go/证据不足结论，不是新盲测或生产放行。

原报告 `evidence/cascade/real-cascade-evaluation.json` 的字节不变。离线命令在同一次运行中核对其前后 SHA-256：

```text
964951f93c6d577f1f5ca50ca2e62c228bc34de08abe2620c00ef529f000922d
```

原始缓存仍经旧 checker 验证全部 SHA、预测、路由重建、输出与旧分数。producer、invocation、route-lock 与既有 `activity-root-reader-derivation.json` 均不改。既有 runner、checker、`continuous/metrics.mjs` 完整字节（包括所有导出语义）保持不变；新算术在旁边的 `windowed-source-metrics.mjs`，新报告编排在独立 `cascade/metric-corrections.mjs`，新断言入口为独立 `cascade/check-metric-corrections.mjs`。不另造迁移 receipt，也不进入 V2 report-only verification 任务拥有的迁移面。

独立复核发现原先修改 runner 会触发 V2 的整文件 codeBindings；最终已撤回该中间方案。恢复判据同时满足：`git diff develop -- <以下路径>` 为空，且工作树与 develop 字节 SHA-256 相等（同样核对 V2 runner/checker 与旧 metrics 六个文件均无 delta）。三个关键恢复哈希为：

```text
df19ce3a3b623f33e1fe4c1273104501671a2034b6dcf04fd929efc9e48e8903  tools/experiments/cascade/run-real-cascade.mjs
5975d3ff70bdeeed28fbe7bc58290c97762f9516ab11b44ab5aafa5b4fe8b5ab  tools/experiments/cascade/check-real-cascade.mjs
ed808543b1cc1746fa50b4ac188149c7965df3e7bfc88ccaabfabc62f7dc6e44  evidence/cascade/activity-root-reader-derivation.json
```

## 三个缺陷与新口径

1. **没有干扰时，SI-SDRi 不是有效“增益”。** 源重建与 PCM16 混合之间的量化差已足以改变几乎无噪声的 baseline SI-SDR；减去这个高 baseline 会制造巨大负数。新报告对无 nonTarget 支撑的记录输出 `siSdriDb:null, exclusionReason:"no-interferer"`，而不是把负差叫作质量损失。目标缺席、无同时重叠、无独立干净 stem、零/完美投影的退化情况也有各自显式原因。自然记录不凭混合信号虚构 clean target。
2. **旧 retention=输出总能量/目标总能量，对整体电平敏感。** 新字段 `retentionScaleInvariant=(y·s)^2/(||y||²||s||²)` 只在 GT target 支撑上计算，等于平方余弦；对任意非零常数增益/极性不变，整段静音输出为 0，缺 clean target 为 null。它仍会惩罚局部静音或相对包络损失。它是波形相干程度而非“保留语音百分比”，也不能证明语义/说话人正确。**纯整体衰减在定义上不可同时被这个指标视为损失**，所以另报 `outputInputRmsRatio`，不隐藏音量变化。
3. **重叠只在 GT 同时支撑内计算。** 将冻结标签 `target ∩ nonTarget` 转为整数样本并集，拼接这些样本后计算 uncentered least-squares SI-SDR(output,target) − SI-SDR(mixture,target)。不是对静音/solo/整条记录均值，也不是平均每个短窗的 dB。每条 overlap-snr 记录恰为 15,680 samples / 0.98 s（整条长 5 s）。这些 GT 仍是 20 ms 能量/ownership 代理标签，不是人工逐帧真值。

另外，`keptTargetSeconds` / `mutedWithinTargetSeconds` 在半开整数样本并集上计数。muted 指 canonical 输出**精确为零**，kept 是其补集；不使用会随增益改变的绝对 RMS 门槛。两个整数计数恰好分割 target 支撑，浮点秒只在最终除以 16000。非零噪声也会算 kept，因此不能单独当可听性或说话人质量；自然零交叉也可能算一个 muted 样本。

## 同段并列旧值与修正实测

下表来自新报告 primary、heldout、`return-source-2`，没有删除或覆盖任何旧值。三臂新 SI-SDRi 均为 null，原因均为 `no-interferer`。**旧 −50.43 / −73.57 dB 明确是无干扰差分伪影，不是相同大小的质量下降。**

| 臂 | 旧整条 SI-SDRi dB（伪影） | 旧 retention（电平敏感） | 新平方相干 retention | 输出/输入 RMS | SI-SDR(output,mixture) dB | kept / muted within target 秒 |
|---|---:|---:|---:|---:|---:|---:|
| B0 | −73.565390 | 0.03173709 | 0.95564735 | 0.17814907 | 13.333222 | 13.2000 / 0 |
| B1 | −73.565009 | 0.03173718 | 0.95564735 | 0.17814932 | 13.333603 | 13.2000 / 0 |
| B2 | −50.431475 | 0.99977436 | 0.99978817 | 0.99988723 | 36.467123 | 12.9925 / 0.2075 |

B2 muted=0.2075≤0.25 s、SI-SDR(output,mixture)=36.467≥30 dB；B0/B1 RMS 均位于 0.085–0.20。这里的双精度无绝对 epsilon 算术与早先临时复算约 36.02 dB 不完全相同，检查的是预定阈值而不是强行匹配临时小数；没有延迟搜索或输出增益拟合。

重叠窗 SI-SDRi（dB；primary；每格 0.98 s）：

| SNR | B0 旧整条 → 新重叠 | B1 旧整条 → 新重叠 | B2 旧整条 → 新重叠 |
|---|---:|---:|---:|
| −5 | 4.1292 → 3.4283 | 3.2392 → 1.2028 | −3.7398 → −7.5160 |
| 0 | 4.9888 → 4.3584 | 4.7685 → 4.2802 | −0.7568 → −2.4514 |
| 5 | 5.1812 → 4.7767 | 4.5414 → 4.6359 | −0.1688 → −0.4334 |
| 10 | 4.1032 → 4.2019 | 2.9194 → 4.0158 | 0.2991 → −0.0534 |

这揭示 B2 在真正同时重叠支撑上的劣势；不能用 return 的“近似直通”结果替 B2 的 overlap 质量背书。sensitivity 读数也完整保存在 JSON。

## 可复现命令与验证

从当前 checkout 运行，默认私有 run 位置由既有 `defaultPrivateOut()` 提供，也可显式 `--private-out`。私有路径和媒体不写入公开报告。

```sh
node tools/experiments/cascade/metric-corrections.mjs --all
node tools/experiments/cascade/check-metric-corrections.mjs --report evidence/cascade/metric-corrections.json
node tools/experiments/cascade/check-real-cascade.mjs --report evidence/cascade/real-cascade-evaluation.json
node --import tsx --test test/cascade-metrics.test.ts
node --import tsx --test --test-name-pattern='scope-and-privacy' test/cascade-metrics.test.ts
npm run typecheck
```

新 checker 不只验自报 hash：先做封闭位置 schema 与无干扰/重叠语义断言，再从原始缓存重算**整份**新报告并严格比较，包括旧值、新值、源文件绑定、原报告前后 SHA。删 exclusionReason、无干扰塞数值 SI-SDRi、或改 schema 合法的 SI-SDR diagnostic 数值的 fixture 都必须非零拒绝。缺缓存不降级为新推理；拒绝把 `--out` 指向原报告或任意其他目的地；独立离线脚本的参数解析不接受任何 inference 模式参数。

四个红先行具名算术测试涵盖：无干扰排除、构造重叠值 20 dB 且不受额外静音/solo padding 影响、常数增益正控与局部真实缺失负控、1 样本半开边界。另有真实复算/CLI 篡改反例、缺输入/互斥参数/输出别名失败路径、仓库媒体与嵌入/逐帧分数隐私守卫。全量 suite 与最终 develop 上的 checker 由 worker-driver 的机械 fan-in 执行；本 worker 不自行宣称已合入或已 done。
