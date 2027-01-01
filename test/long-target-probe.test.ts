import { test } from 'node:test';
import assert from 'node:assert/strict';

const RATE = 16000;
const audio = (...parts: [number, number][]) => {
  const x = new Float32Array(Math.round(parts.reduce((n, [seconds]) => n + seconds, 0) * RATE));
  let start = 0;
  for (const [seconds, value] of parts) { const end = start + Math.round(seconds * RATE); x.fill(value, start, end); start = end; }
  return x;
};
// @ts-ignore Offline module supplies runtime guards rather than a public TS API.
const probe = () => import('../tools/experiments/cascade/long-target-probe.mjs');

test('0.5 s gap merges at the exact boundary', async () => {
  const { targetSupport } = await probe();
  const r = targetSupport(audio([10, .25], [.5, 0], [10, .25]));
  assert.equal(r.longestTargetRunSeconds, 20.5);
  assert.equal(r.targetSeconds, 20);
});
test('0.6 s gap splits a continuous run', async () => {
  const { targetSupport } = await probe();
  assert.equal(targetSupport(audio([10, .25], [.6, 0], [10, .25])).longestTargetRunSeconds, 10);
});
test('all-silence contributes no target support', async () => {
  const { targetSupport, deliveryMetrics } = await probe();
  const x = audio([30, 0]);
  assert.equal(targetSupport(x).longestTargetRunSeconds, 0);
  assert.equal(targetSupport(x).targetSeconds, 0);
  assert.equal(deliveryMetrics(x, x, 0).deliveryRate, null);
});
test('maximum continuous run is per-file, not the sum of runs', async () => {
  const { targetSupport } = await probe();
  const r = targetSupport(audio([5, .25], [1, 0], [20, .25], [.5, 0], [1, .25]));
  assert.equal(r.longestTargetRunSeconds, 21.5);
  assert.equal(r.targetSeconds, 26);
});
test('delivery requires output 20 ms RMS >= 0.01 on energy-supported target frames', async () => {
  const { deliveryMetrics } = await probe();
  const input = audio([1, .25], [.5, 0], [1, .25]);
  const output = audio([1, .02], [.5, .25], [1, .001]);
  const r = deliveryMetrics(input, output, RATE);
  assert.equal(r.targetSeconds, 2); assert.equal(r.deliveredSeconds, 1);
  assert.equal(r.droppedSeconds, 1); assert.equal(r.deliveryRate, .5);
  assert.equal(r.tseDuty, 1 / 2.5);
});
