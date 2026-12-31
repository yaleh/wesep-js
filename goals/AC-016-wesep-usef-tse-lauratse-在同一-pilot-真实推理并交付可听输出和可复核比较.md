---
id: AC-016
title: WeSep、USEF-TSE、LauraTSE 在同一 pilot 真实推理并交付可听输出和可复核比较
status: draft
kind: criterion
goal: GOAL-007
criterion: node tools/experiments/candidates/check-tse-comparison.mjs --report
  evidence/candidates/tse-comparison.json
expect: 必须实际运行WeSep、本地USEF-TSE明确架构/checkpoint、LauraTSE+FunCodec：P0/P1/P2/0dB-P3真实smoke和完整frozen-pilot的SNR/P4/静音/return，真实raw
  WAV与运行回执、同主参考/单列敏感性、资源和分组指标可复核。当前88/96有效输出和全部96attempt回执须保留；本次补Laura首EOS/空codec诊断与版本化官方语义修复，先少量calibration
  silent/voiced控制，仅增量重跑失败单元，不默认重跑全部模型/成功输出。禁止任意补零、回退混合或将native-empty包装有效WAV；若推理语义/配置/权重改变影响旧输出，另记版本和最小配对控制，不混合不同版本充完整同版本结果。另做预先固定的少量P0/P2/P3完整离线上下文对照，区分2秒切块、生成长度/对齐与模型差异；不利用真值对输出拟合时间轴或用heldout结果调门/选参考。指标文案修正从缓存rebuild，不重复推理。checker验证所有核心候选的必需有效覆盖、版本/模型/输入/参考/输出/原始回执与指标实质绑定，拒绝只旧结果/空输出/伪执行/篡改；缺Laura有效结果时该AC仍不满足但不阻塞活动门及WeSep真实级联首阶段。完整实测可NoGo，不强求模型胜出或生产可用，公开证据不含私人媒体/embedding/逐字转录。
origin: 用户2026-12-31批准按进展建议更新重发：保留已完成88输出，只补Laura EOS/empty
  codec和小量full-context归因，避免约两小时全量重跑；核心候选真实输出验收不因方便放宽。
---
