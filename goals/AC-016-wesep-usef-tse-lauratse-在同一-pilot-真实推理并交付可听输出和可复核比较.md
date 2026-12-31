---
id: AC-016
title: WeSep、USEF-TSE、LauraTSE 在同一 pilot 真实推理并交付可听输出和可复核比较
status: draft
kind: criterion
goal: GOAL-007
criterion: node tools/experiments/candidates/check-tse-comparison.mjs --report
  evidence/candidates/tse-comparison.json
expect: 必须实际运行 WeSep 基线、本地 USEF-TSE 的明确架构/checkpoint、LauraTSE+FunCodec
  明确版本：P0/P1/P2/0dB-P3 四条 smoke 均有真实输出/运行回执，输入正确的候选不因效果差而跳过完整
  frozen-pilot。完整评估包含已有 SNR 与
  P4/静音/return，按候选/场景报告指标、失败案例、资源读数、采样率/延迟/长度处理及可复核的私有 raw WAV
  身份和试听索引；同一主参考，敏感性参考单列。checker
  必须验证报告实质内容、候选身份和非空实际执行/音频回执，并拒绝缺模型、伪执行、只提供旧round1结果、损坏回执/指标/输出哈希或将not_evaluable包装complete；公开报告不得含私有音频/embedding/转录。完整实验可no_go，不强求更好，不代表生产可用；某一模型真被资源/许可阻塞时保持本AC未满足但其他模型继续运行。
origin: 用户2026-12-31同意优先覆盖候选TSE模型与真实级联、结果出来再细化，并明确要求创建及激活goal/tasks。沿用六样本和exploratory-pilot已确认预算，参照本地既有WeSep/USEF资源及LauraTSE官方推理入口。
---
