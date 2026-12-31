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

本项目已完成WeSep Oracle分流上限和批准的探索性pilot。候选WeSep/USEF/Laura全部96单元已尝试，88个有效输出；Laura在静音/return上有首EOS、空codec导致8个缺项。活动门尚停在许可拒绝，无真实三臂；真实级联应先固定WeSep获得结果，不再等全部候选修复。

## 范围

AC-016：保留既有真实88输出和完整attempt回执，补Laura官方EOS/empty codec语义与版本化修复，增量补失败单元；少量固定P0/P2/P3完整上下文与原2秒块对照，记录模型/采样率/生成长度/对齐/资源和局限，不默认重跑全量，不混不同版本充同版本完成。核心候选完整有效覆盖仍须实际证据，缺项不达成；效果差可NoGo。

AC-017：复用gap-target-activity-gate-calibration，主动补权重精确字节适用的官方许可来源、正确CAM++模型、真实VAD/SV/diarization三臂校准→策略锁→固定heldout→rebuild，不能只交拒绝report。必要公开文档/模型取得已授权，本地推理且隐私不外传。

AC-018：第一阶段真实diarization/目标匹配/实际overlap detector驱动WeSep级联，比较全语音WeSep、SV门WeSep、单人直通/非目标静音/重叠WeSep，与Oracle分列；只硬依赖活动门，不依赖候选完成或winner锁。候选替换留作后续有界独立阶段，未运行要明示，不因Laura失败挡住第一阶段真实检测器实验。

## 实验边界

沿用六样本/来源假设、冻结pilot和已批准预算，不重复身份审核，不因未知早期DSP或小样本阻止机制测试；已知ancestor/hash隔离、原音与processed角色真实，合成不增独立会话。不得按heldout调阈值/挑参考或拟合输出时间轴。实际WAV/试听索引/分场景指标/资源/严重错人案例优先，不新增总验收框架。必要官方公开代码、权重与许可证按范围获取，代码和权重许可分别核对；私有媒体不上传/不入仓库，不付费托管/云算力、不训练、不改生产或npm流式承诺。

## 非目标

不复现完整REAL-T/REAL-TSE-Challenge或MTSE训练；不把其名称当本轮覆盖，不做生产集成或总体长期可靠性承诺。空输出/伪静音/回退混合不能当有效结果。缺自然环境或重叠明示未验证，源指标无独立stem记null，NoOp/幅度/极性不作通用成功或失败规则。

## 退出条件

AC-016、AC-017、AC-018各自真实执行证据及checker通过：三候选完整有效覆盖、真实活动门三臂和固定WeSep真实级联第一阶段。完整实测可NoGo，goal表示研究覆盖与决策证据而非生产Go；某模型真实阻碍只保持对应AC未满足，不阻碍独立活动门/WeSep级联。候选替换第二阶段的未执行不冒充完成，也不是AC-018第一阶段先决条件。not_evaluable、空输出、缺必需臂、仅基础设施或测试绿不达成。

## 执行与验收

用户2026-12-31明确批准以上任务更新并重发。已有两个needs-human任务经正式recover-dispatch进行fresh authoring/promotion后交现有driver，不能直接done或在恢复中勾AC。三个AC当前draft，真实checker落地后经能力闸激活，不造恒绿占位，不因缺checker反复扩大总验收工作。