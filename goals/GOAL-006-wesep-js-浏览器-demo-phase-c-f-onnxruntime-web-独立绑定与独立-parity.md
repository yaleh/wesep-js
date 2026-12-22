---
id: GOAL-006
title: wesep-js 浏览器 demo（Phase C/F）：onnxruntime-web 独立绑定与独立 parity
status: achieved
kind: goal
origin: 2026-12-22 人选择『两者都做（先 Node 后浏览器）』；docs/PLAN.md §3 目标 8、§8 Phase C/F、§11。
activatedAt: 2026-12-22T03:36:26.619Z
statusLog:
  - at: 2026-12-22T06:02:25.892Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 背景

用户要求浏览器端 demo（Phase C）。浏览器需要独立的 onnxruntime-web 绑定与独立 parity，不能默认沿用 Node 侧结论。

## 范围

`src/runtime/web.ts` 与独立子路径导出（如 `wesep-js/web`）；`demo/browser/` 静态页面：用户本地选择 `model.onnx` + `metadata.json` + 两段 WAV，浏览器内推理并播放/下载；不下载模型、不联网；显示实际线程/内存限制；在冻结样本上与 Node 输出做 parity（同一 criteria）。

## 非目标

不改变主入口 Node 语义、不承诺与 Node 相同吞吐/线程、不做流式、不做模型分发/托管、不做移动端适配。

## 退出条件

AC-011、AC-012 与 AC-015 通过——web 绑定在冻结样本上与 Node 输出在预注册容差内且不改变排序；静态 demo 在 headless 浏览器中完成一次真实推理并产出可播放音频，证据可复跑；AC-015 要求落盘可解码 WAV 与两次运行逐样本一致。