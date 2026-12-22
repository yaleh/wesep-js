---
id: wesep-web-runtime
title: onnxruntime-web 独立绑定与独立 parity
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - wesep-b2-extractor
goal_ac: AC-011
---
## Proposal

实现 `src/runtime/web.ts`：满足 `src/runtime/types.ts` 的 Runtime 接口，使用 `onnxruntime-web`（WASM）创建 InferenceSession；输入/输出名与 shape 从模型包 metadata 读取；不联网、不自动下载模型或 WASM。新增独立子路径导出（`package.json` `exports["./web"]` → `./src/index.web.ts`），主入口 `wesep-js` 的 Node 语义不变。新增 web 侧 parity 运行器：在冻结样本上跑同一 ONNX 与同一 criteria，与 Node 输出比较 `maxAbsDiff`/`meanAbsDiff`/`sisdrDelta`/`orderChanged`，写 `evidence/demo/browser-parity.json`。线程/内存限制如实记录（不承诺与 Node 相同）。

## AC

- [ ] `npm test -- --test-name-pattern 'web-runtime'` 退出 0（接口形状、metadata 读取、错误映射；onnxruntime-web 用 shim）
- [ ] `node -e 'const p=require("./package.json");if(!p.exports||!p.exports["./web"])throw new Error("CAUSE=web-export-subpath-missing — package.json 缺 exports[\"./web\"]")'` 退出 0
- [ ] `grep -q "onnxruntime-web" src/runtime/web.ts` 退出 0，且 `grep -q "executionProviders" src/runtime/web.ts` 退出 0
- [ ] `node tools/parity/web_parity.mjs --onnx "$WESEP_ONNX" --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json --out evidence/demo/browser-parity.json` 退出 0（待外部：需冻结样本与 ONNX）
- [ ] 证据检查：`node -e 'const b=require("./evidence/demo/browser-parity.json"),c=require("./evidence/parity/parity-criteria.json");if(b.runtime!=="onnxruntime-web"||b.sampleSetId!==c.sampleSetId||b.orderChanged!==false||!(b.maxAbsDiff<=c.thresholds.maxAbsDiff))throw new Error("CAUSE=web-parity-not-met")'` 退出 0（待外部）

## DoD

web 绑定在浏览器/WASM 环境实际跑通一次推理；在冻结样本上的 parity 报告与 criteria 同身份、差值在阈值内且不改变模型排序；主入口 Node 测试不受影响；`evidence/demo/browser-parity.json` 入库可复跑；如 parity 不达标，如实记录并保持目标 active，不沿用 Node 结论。

## Touches

- `src/runtime/web.ts` (new)
- `src/index.web.ts` (new)
- `test/web-runtime.test.ts` (new)
- `tools/parity/web_parity.mjs` (new)
- `evidence/demo/browser-parity.json` (new)
- `package.json`
- `tasks/wesep-web-runtime.md`
