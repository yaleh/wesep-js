---
id: GOAL-003
title: wesep-js 消费方落地：claudecodeui Voice Input 用本库替换 Python sidecar（对端裁定）
status: active
kind: goal
origin: docs/PLAN.md §10：claudecodeui 是第一个消费方。对端 2026-12-22
  说明接入任务由其登记（待其用户确认）；本库只引用其 task id 并读取 status，不代替该裁定。
activatedAt: 2026-12-22T02:02:41.064Z
---
背景：claudecodeui 的 Voice Input 是第一个消费方，当前用 Python/PyTorch 过滤。范围：只裁定接入结果，即消费方自己的 task 已完成、源码使用 wesep-js、证据文件存在。非目标：本库不替消费方登记/关闭任务、不写消费方源码、不代替其用户授权。退出条件：AC-005 通过——本库仅按对端 task id 读取其 status=done 并核对证据；未 done 时保持 active，且不作为本库已完成的证据。