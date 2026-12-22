---
id: GOAL-004
title: wesep-js 自带 Node.js TSE 命令行：info/extract 可脚本化、错误 fail-closed
status: achieved
kind: goal
origin: 2026-12-22 人裁定：本项目自己应提供基于 Node.js 的 TSE 命令行；docs/PLAN.md §3 目标 6、§8
  Phase D、§11。
activatedAt: 2026-12-22T03:36:25.955Z
statusLog:
  - at: 2026-12-22T05:33:53.612Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 背景

库 API 已可用（A1–B5 已落地），但用户仍需自己写脚本加载模型、读 WAV、调用 extract。项目应自带 CLI，便于本机或 CI 直接对一段 mixture + reference 产出目标 WAV。

## 范围

`src/cli.ts` 提供 `info` 与 `extract`：`--model`（绝对路径）、`--mixture`、`--reference`、`--out`、`--threads`、`--json`；输入输出均为 16 kHz mono WAV；复用 `src/audio.ts` 与 `src/extractor.ts`，不复制推理逻辑；错误按 §5 六类映射为稳定 code 与非零退出码，失败不写输出文件；开发期 `npm run cli --` 可运行，发布期 `bin` 由 B6 构建提供。

## 非目标

不做批量服务/守护进程、不做音频采集、不做重采样或非 WAV 格式、不联网、不下载模型、不改变库主入口语义。

## 退出条件

AC-007、AC-008 与 AC-013 通过——CLI 的 info 与一次真实 extract 产出可播放 WAV 且证据 JSON 可复跑；错误路径映射六类 code、非零退出且不产生输出文件；AC-013 要求 info/extract 的 --json stdout 机器可读且 --threads 实测报告。