---
id: GOAL-005
title: wesep-js 自带本地 Node Web demo：上传 mixture+reference，浏览器播放目标音频
status: achieved
kind: goal
origin: 2026-12-22 人裁定：本项目自己应提供 TSE web demo；选择先 Node
  本地服务（复用已验证运行时）。docs/PLAN.md §3 目标 7、§8 Phase E、§11。
activatedAt: 2026-12-22T03:36:26.270Z
statusLog:
  - at: 2026-12-22T06:01:37.872Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 背景

CLI 之外需要一个可交互的本地 demo，便于人工试听与验收；复用已验证的 onnxruntime-node 运行时，不引入第二套推理绑定。

## 范围

`demo/web/`：小 HTTP 服务（默认 127.0.0.1，端口 0 由内核分配并打印）+ 静态页面；`GET /api/info` 返回模型身份；`POST /api/extract` 接收 mixture + reference（16 kHz mono WAV）并返回 target WAV；上传上限取 metadata `maxInputSeconds`；错误按 §5 code 返回 4xx/5xx；不存用户数据、不写用户目录、不联网；demo 不入 npm 包。

## 非目标

不做生产部署/多用户/权限、不做模型下载、不做音频格式转换或重采样、不引入前端框架或构建链、不承诺并发吞吐。

## 退出条件

AC-009、AC-010 与 AC-014 通过——e2e 证据显示上传两段音频得到可播放 WAV 且模型身份与 metadata 一致；服务默认仅 127.0.0.1，超限返回 InputTooLong，错误不伪装成功；AC-014 要求响应体可解码、两段输入哈希与同进程 /api/info 身份可核对。