---
id: AC-018
title: 真实 diarization 与 overlap 检测驱动 WeSep 级联首阶段实测
status: achieved
kind: criterion
goal: GOAL-007
criterion: node tools/experiments/cascade/check-real-cascade.mjs --report
  evidence/cascade/real-cascade-evaluation.json
expect: 首阶段在同一批准pilot实际比较全语音WeSep、真实SV活动门+WeSep、真实diarization/目标簇匹配/实际独立或联合overlap
  detector驱动的单人直通/非目标静音/重叠WeSep级联，与既有Oracle上限分列。该阶段只硬依赖真实活动门，不依赖候选TSE比较完成或winner/selection锁；runner允许
  --phase wesep-baseline 不提供candidate
  report。候选替换为后续有界独立阶段，资源就绪时按预定calibration规则执行，未执行须写未执行，不能因Laura一项失败阻止首阶段完成。不得看heldout挑最好模型/参考。必须有真实检测器分段、匿名簇到目标身份匹配、overlap事件、unknown处理及实际输出WAV回执；Oracle/真值标签和单阈值窗口不能冒充完整级联。报告P0/P1/P2/P3/P4/return目标保留/干扰残留/误收/边界p95/耗时/占空比和试听索引、严重错人案例及raw音频身份。checker验证完整WeSep三臂、原时间轴/单人直通不变、活动与路由/模型/输入/输出绑定、错误不回退混合，具名伪Oracle/空检测/缺臂/篡改负控；完整实测NoGo可以完成首阶段，不代表生产Go，not_evaluable或没有真实detector结果不能满足。统一结果表逐模型/阶段标明tested/blocked/not-run；自然无stem时SI-SDRi为null，缺自然环境/重叠明确披露、不虚构CI。2026-12-31用户明确批准首阶段不等候选，以结果再细化。
origin: 用户2026-12-31批准更新任务和重发：真实级联先固定WeSep不再等待候选完成；候选替换第二阶段独立有界，保留真实检测器及音频完整验收。本次是用户批准的阶段重定，不声称旧任务已通过。
activatedAt: 2026-12-31T10:47:34.884Z
statusLog:
  - at: 2026-12-31T10:47:34.884Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-31T10:48:19.990Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-31T10:47:34.884Z
---
