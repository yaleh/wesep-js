---
id: GOAL-002
title: wesep-js 运行时可用：合法模型包确定输出，六类错误 fail-closed，info() 返回实测身份
status: achieved
kind: goal
origin: docs/PLAN.md §4.2/§5 与契约 §5.1.6。消费方过滤开启时
  fail-closed：本库任何错误都不得被当作已过滤；不吞错、不静默截断、不回退原音频。
activatedAt: 2026-12-22T02:02:40.758Z
statusLog:
  - at: 2026-12-22T08:31:44.345Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 背景

消费方 Voice Input 在过滤开启时 fail-closed，任何库错误都不得被当成已过滤。

## 范围

模型包完整性/哈希校验、六类结构化错误（ModelIntegrity/UnsupportedModel/InvalidAudio/ReferenceLength/InputTooLong/Inference）、info() 实测身份、inference session 按 revision 懒加载、同一合法模型包与同一输入两次输出确定一致。

## 非目标

不做 profile 存储/权限、不联网、不写用户目录以外文件、不做自动回退。

## 退出条件

AC-003、AC-004 与 AC-006 通过——套件全绿且六类错误均有覆盖，info() 字段与模型包 metadata 一致或为实测值；AC-006 要求同一合法模型包与同一输入两次输出逐元素完全相同，且同一 revision 的连续调用只创建 1 个 session、不同 revision 各自新建 session。