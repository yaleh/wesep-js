---
id: AC-018
title: 真实 diarization 与 overlap 检测驱动级联，并与 Oracle 和候选 TSE 对照
status: draft
kind: criterion
goal: GOAL-007
criterion: node tools/experiments/cascade/check-real-cascade.mjs --report
  evidence/cascade/real-cascade-evaluation.json
expect: 同一批准pilot实际比较全语音WeSep、真实SV活动门+WeSep、真实diarization/目标簇匹配/独立或联合overlap
  detector驱动的单人直通/非目标静音/重叠TSE级联，与既有Oracle上限分列。先固定WeSep定位检测损失，再根据预先声明的calibration选择规则加入候选TSE；不得看heldout挑最好模型/参考。必须有实际检测器分段、匿名簇到目标身份匹配、overlap事件及unknown行为的私有回执，不能用Oracle/真值重叠标签或单阈值窗口冒充真实完整级联。报告P0/P1/P2/P3/P4/return的目标保留/干扰残留/误收/边界/耗时/占空比和试听索引、严重错人案例与raw音频身份。checker验证原音时间轴和直通不变、模型/输入/活动/路由/输出绑定、错误不回退原混合，具名伪Oracle/空检测/缺臂/篡改负控；NoGo允许诚实完成实测，not_evaluable或尚无真实detector结果不满足。公开统一表逐模型标明tested/blocked，REAL-T等未运行项目不得写已测；自然环境或自然重叠无覆盖时明示，不虚构CI或生产承诺。
origin: 用户明确将真实Diarization+TSE级联列为优先方向；现有done的gap-oracle-overlap-routing-eval只有Oracle上限，不替代本AC。用户同意先WeSep真实级联、再接候选模型，结果出来再细化。
---
