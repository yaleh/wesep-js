---
id: GOAL-001
title: wesep-js 数值对等（硬门）：ONNX 与 Python 推理在冻结样本上波形级一致
status: achieved
kind: goal
origin: docs/PLAN.md §6 与消费方 2026-12-22 集成契约（ea5e477）。G1 是替换 Python sidecar
  的硬门：parity 未达标不替换；阈值必须在 Phase A 开始前入库，先注册后出结果。
activatedAt: 2026-12-22T02:02:40.464Z
statusLog:
  - at: 2026-12-22T03:18:22.900Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 背景

现状是 Python/PyTorch sidecar，本库要用 ONNX Runtime 在 Node 中复现同一推理。

## 范围

WeSep 2024 BSRNN + ECAPA（VoxCeleb1 checkpoint），输入为显式 mixture + reference 两段 16 kHz mono 波形。

## 非目标

不训练/不微调/不量化、不做自动 enrollment、不做流式、不做 speaker verification。

## 退出条件

AC-001 与 AC-002 全部通过——阈值在结果前预注册，分桶覆盖参考 3/5/10 s 与长输入；未通过则保持 active、明确记录差距，且不得替换 Python sidecar。