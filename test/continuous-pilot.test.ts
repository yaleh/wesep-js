import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
const root = fileURLToPath(new URL('../', import.meta.url));
const tool = (name: string) => join(root, 'tools/experiments/continuous', name + '.mjs');
const cli = (name: string, args: string[]) => spawnSync(process.execPath, [tool(name), ...args], {cwd: root, encoding: 'utf8'});
const load = (name: string): Promise<any> => import(tool(name));

test('pilot-approval-and-scope: explicit separate versioned pilot contract exists', async () => {
  const text = await readFile(tool('pilot-contract'), 'utf8').catch(() => '');
  assert.match(text, /export async function checkPilotApproval/, 'fixed exact approved pilot authority must exist');
  assert.equal(typeof (await load('pilot-contract')).auditPilot, 'function');
});

test('pilot-metric-controls: nearest-rank p95 is not a legacy total or mean', async () => {
  const {quantileNearestRank, evaluatePilotMetrics} = await load('pilot-metrics');
  assert.equal(quantileNearestRank([0, 0, 0, 1], .95), 1);
  const v = evaluatePilotMetrics({targetIntervals:[[1,3]],nonTargetIntervals:[[0,2],[4,5]],keptIntervals:[[0,5]],listeningSeconds:6,
    onsetCutsSeconds:[0,0,0,1],offsetCutsSeconds:[0,.3],p0TargetIntervals:[[1,3]],p3TargetIntervals:[],wrongPersonEvents:[{id:'severe'}]});
  assert.equal(v.targetDurationRecallOverall, 1);
  assert.equal(v.falseKeepSecondsPerNonTargetActiveMinute, 60);
  assert.equal(v.onsetCutP95Seconds, 1);
  assert.equal(v.overlapP3DurationRecall, null);
  assert.equal(v.severeWrongPersonEvents.length, 1);
});

test('signed-legacy-controls: pending production policy remains rejected without pilot flag', async () => {
  const v = cli('build-corpus', ['--profile','not-approved','--manifest','absent','--private-out','absent']);
  assert.equal(v.status, 1);
  assert.match(v.stderr, /CAUSE=/);
  const legacy = spawnSync(process.execPath,['--import','tsx','--test','--test-name-pattern=corpus-negative-controls|policy-and-privacy',join(root,'test/continuous-corpus.test.ts')],
    {cwd:root,encoding:'utf8',env:{...process.env,NODE_TEST_CONTEXT:''}});
  assert.equal(legacy.status,0,legacy.stdout+legacy.stderr);
  assert.match(legacy.stdout,/positive: signed fixture policy/);
  assert.match(legacy.stdout,/pending review permits private draft only/);
});
