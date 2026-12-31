---
id: AC-017
title: 真实 VAD、短窗 SV、diarization 活动门完成校准和固定 heldout 评估
status: achieved
kind: criterion
goal: GOAL-007
criterion: node tools/experiments/continuous/check-activity-gates.mjs --report
  evidence/continuous/activity-gate-evaluation.json
expect: 复用现有gap-target-activity-gate-calibration任务，必须真实执行vad-all、sv、diarization三臂，而非executedArms=[]或仅许可拒绝；选定模型精确字节、来源和权重适用许可可追溯，优先正确既有CAM++
  aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2。在同一批准冻结pilot上calibration选策略/参数并锁定后执行一次固定heldout；报告分场景/最差组、误收/目标保留/切断p95、身份/不确定与数据假设，实际结果可rebuild且不重新推理或重复heldout。checker有具名mutation负控并验证实质推理收据、模型/输入/参数/输出绑定；缺臂、not_evaluable、空输出、伪造完成、篡改或只有测试绿均不能满足。no_go可为完整实验结论，不承诺生产或Oracle级效果，不把帧相似阈值等同真实重叠分离。
origin: 用户批准优先真实级联与候选模型实测；现有活动门尚needs-human且无推理，复用既有任务补许可证据、实际adapters、校准和rebuild，不重复立案。
activatedAt: 2026-12-31T10:08:42.367Z
statusLog:
  - at: 2026-12-31T10:08:42.367Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-31T11:05:35.572Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-31T10:08:42.366Z
---
