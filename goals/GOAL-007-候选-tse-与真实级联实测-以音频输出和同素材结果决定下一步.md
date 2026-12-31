---
id: GOAL-007
title: 候选 TSE 与真实级联实测：以音频输出和同素材结果决定下一步
status: active
kind: goal
origin: 用户于本会话2026-12-31批准优先候选TSE与真实级联，明确要求创建并激活goal和tasks；沿用已确认六样本、探索性pilot预算和冻结素材，不重新铺设数据审核。
activatedAt: 2026-12-31T03:08:50.800Z
statusLog:
  - at: 2026-12-31T03:08:50.800Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
---
## 背景

当前本项目只完成WeSep的Oracle分流上限，不能回答USEF-TSE、LauraTSE或真实Diarization+TSE是否改善效果。现有活动门尚停在许可/资源拒绝，executedArms为空。优先获得实际模型波形、实际检测器路由和可复核结果，避免再次将工具完成当模型已测。

## 范围

AC-016：WeSep基线、本地USEF-TSE明确架构/checkpoint、LauraTSE+FunCodec，先P0/P1/P2/0dB-P3真实smoke，再对正确可运行候选执行同一完整frozen exploratory pilot。效果差不跳过；输出原始WAV与试听索引、分组指标、错人案例、实际资源与运行回执。

AC-017：复用gap-target-activity-gate-calibration，补齐精确模型身份和权重许可、真实VAD/SV/diarization三臂、calibration锁后固定heldout和结果rebuild。禁止只有拒绝报告就称完成。

AC-018：真实diarization/目标身份匹配/overlap detection驱动级联，先WeSep再按预定calibration规则接候选TSE，对照全程TSE、SV门和既有Oracle上限，交付统一结果表及可听音频。必须区分真实检测器和Oracle，缺自然覆盖明确披露。

## 实验边界

复用已批准六样本、inventory和已冻结pilot，不重复索要身份确认，不因未知早期DSP或小样本阻止机制实验，但保留同祖先/hash split隔离，不夸大独立性。未运行模型不能标tested。正式公开代码/权重/许可证只按必要范围获取，推理在本地；私人媒体不上传、不入仓库，不调用付费托管，不申请外部付费算力或训练，不改生产应用或npm流式承诺。设备需求先小样本实测；不具备时给具体可执行缺口，其他独立臂继续。

## 非目标

本轮不复现完整REAL-T/REAL-TSE-Challenge、不进行MTSE训练、不做生产集成或长期在线安全声明；这些未测项目不得借名算覆盖。USEF/LauraTSE的代码与权重许可分别核对。量化标准沿用用户批准的exploratory pilot，不要求必有胜出模型，不因一次NoGo调低预算。

## 退出条件

AC-016、AC-017、AC-018均取得真实执行证据并通过各自checker：有实际推理/音频、实际检测器级联、固定素材/参考/参数身份、分场景指标与严重失败案例、资源读数、试听索引和可重建报告。完整评估可以得出no_go，goal表示研究覆盖与决策证据完成，不表示模型质量或生产已达标。not_evaluable、空输出、缺候选/臂或仅基础设施完成不能达成。若有真实资产/许可阻碍只限制对应臂且保持相关AC未满足，不把计划或转述作为实测。

## 验收激活

三个AC先draft；criterion引用的实质checker由对应任务交付。Goal可先激活以驱动任务；AC须在checker真实落地后经能力闸激活，禁止创建恒绿占位checker或借既有suite提前achieved。所有任务状态和goal达成独立裁定。