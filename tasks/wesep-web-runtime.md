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

- [x] `npm test -- --test-name-pattern 'web-runtime'` 退出 0（接口形状、metadata 读取、错误映射；onnxruntime-web 用 shim）
- [x] `node -e 'const p=require("./package.json");if(!p.exports||!p.exports["./web"])throw new Error("CAUSE=web-export-subpath-missing — package.json 缺 exports[\"./web\"]")'` 退出 0
- [x] `grep -q "onnxruntime-web" src/runtime/web.ts` 退出 0，且 `grep -q "executionProviders" src/runtime/web.ts` 退出 0
- [x] `node tools/parity/web_parity.mjs --onnx "$WESEP_ONNX" --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json --out evidence/demo/browser-parity.json` 退出 0（待外部：需冻结样本与 ONNX）
- [x] 证据检查：`node -e 'const b=require("./evidence/demo/browser-parity.json"),c=require("./evidence/parity/parity-criteria.json");if(b.runtime!=="onnxruntime-web"||b.sampleSetId!==c.sampleSetId||b.orderChanged!==false||!(b.maxAbsDiff<=c.thresholds.maxAbsDiff))throw new Error("CAUSE=web-parity-not-met")'` 退出 0（待外部）

## DoD

web 绑定在浏览器/WASM 环境实际跑通一次推理；在冻结样本上的 parity 报告与 criteria 同身份、差值在阈值内且不改变模型排序；主入口 Node 测试不受影响；`evidence/demo/browser-parity.json` 入库可复跑；如 parity 不达标，如实记录并保持目标 active，不沿用 Node 结论。

## Touches

- `src/runtime/web.ts` (new)
- `src/index.web.ts` (new)
- `test/web-runtime.test.ts` (new)
- `tools/parity/web_parity.mjs` (new)
- `evidence/demo/browser-parity.json` (new)
- `package.json`
- `package-lock.json`
- `tasks/wesep-web-runtime.md`

## Verification

2026-12-22 实现会话内逐条执行（worktree 分支 `task/wesep-web-runtime`，基线 develop 26f2e34；冻结样本与 ONNX 本轮可用）：

- AC1 `npm test -- --test-name-pattern 'web-runtime'` → exit 0；套件 74/74 通过（该 flag 位于文件 glob 之后，Node 照跑全量套件——同样 exit 0；其中 `web-runtime` 15 条用例全绿：懒创建/revision 缓存、metadata tensor 名、错误映射、caller-supplied bytes、线程配置、浏览器入口无 node 依赖）。
- AC2 `node -e` exports 检查 → exit 0；`exports["./web"] = "./src/index.web.ts"`。
- AC3 `grep -q "onnxruntime-web" src/runtime/web.ts` → 0；`grep -q "executionProviders" src/runtime/web.ts` → 0。
- AC4 `WESEP_ONNX=/tmp/wesep-a3-full/model.onnx WESEP_SAMPLES=/data/home/yale/.local/share/wesep-js-parity/samples-v1 node tools/parity/web_parity.mjs --onnx "$WESEP_ONNX" --samples "$WESEP_SAMPLES" --criteria evidence/parity/parity-criteria.json --out evidence/demo/browser-parity.json` → exit 0；9 个冻结样本、四个桶全部 pass；样本身份由 `samples.json` 重算（sampleSetId 与 criteria 相同），每个 mixture/reference/target/interferer 文件 SHA-256 复算通过。
- AC5 证据检查 → exit 0；`evidence/demo/browser-parity.json`（sha256 67174b6c15313ea0cae28e9704cfa7f11068b5b3c16dc5170ec936cdd5380796）读数：runtime 字符串 `onnxruntime-web`、版本 1.20.1（WASM，threads=1，proxy=false，wasmPaths=package-default）；maxAbsDiff=4.146993160247803e-5（≤1e-4）；element-weighted meanAbsDiff=2.728364097623233e-7（≤1e-6）；sisdrDelta=-1.944444444430044e-5 dB（|.|≤0.1）；orderChanged=false；ONNX sha256=257d6c0c990fd833d2fa6b19a8e020c9f2ced38deb9bc087401b8a83a7600712、checkpoint sha256=3d0502171eab31b7cf25835f35d1969b415bb95f2ac52e2c5e2a743ebd8f90e5，均与 criteria 一致。
- 目标 AC-011 的读数条件在同一次运行中全部成立：`runtime === "onnxruntime-web"`、sampleSetId 相同、`samples = 9`（正整数）、maxAbsDiff/|sisdrDelta| 在阈值内、orderChanged=false。
- 线程/内存：报告 `runtimeInfo.limits` 如实记录 WASM 单线程、wasm32 线性内存，并明确不承诺与 Node 资源等价；运行期无网络访问，模型字节与冻结样本均由调用方本地提供（binding 自身不下载模型/WASM）。
- 该轴仍暗,理由:本任务只新增浏览器 WASM 绑定与 web↔Node parity 采样，未改变训练/评测数据选择或依赖图，本轮未产出任何 L_D/L_G 轴读数。