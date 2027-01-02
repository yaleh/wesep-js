#!/usr/bin/env node
// Additive offline measurement: existing immutable PCM only; never construct a model.
import { readFile, writeFile, realpath, lstat, rename, unlink } from 'node:fs/promises';
import { resolve, dirname, join } from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { readWav } from './real-detectors.mjs';
import { decodePcm16 } from '../continuous/pilot-contract.mjs';

export const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
export const PUBLIC = 'evidence/cascade/turn-taking-wrong-person.json';
export const DOC = 'docs/experiments/turn-taking-wrong-person.md';
export const BASE = 'e4bd50d9880d6f21362396bc32790bd3762b1709';
export const REGISTRATION = '726ceb1';
const ARMS = ['B0', 'B1', 'B2'], RATE = 16000, FRAME = 320;
const SELF = 'tools/experiments/cascade/turn-taking-wrong-person.mjs';
const CHECKER = 'tools/experiments/cascade/check-turn-taking-wrong-person.mjs';
export const CONTRACT = Object.freeze({ registeredAt: '2027-01-02T02:36:07Z',
  primaryMetric: 'gainNormalizedWrongPersonSeconds', sampleRate: RATE, frameSamples: FRAME,
  primaryRms: .01, sensitivityDb: [-6, 0, 6], rawRms: .01, relativeRatio: .5, mergeGapSamples: 3200,
  gain: 'sqrt(pooled target-exclusive output energy / pooled target-exclusive input energy); zero outputs included; one gain per arm',
  scoring: 'all confirmed nonTarget minus target minus unknown samples, not only historical events',
  seconds: 'sum of merged event envelope samples / 16000; gaps included for legacy compatibility',
  activeSeconds: 'qualifying exclusive non-target samples / 16000; gaps excluded',
  rawCompatibility: 'raw uses frozen decimal-second gap comparison; rawSampleExact uses integer gaps, separating historical floating-point split artifacts from gain effects',
  emptyGain: 'null with invalid-target-gain; never zero leakage',
  exposure: 'retrospective exposed heldout pilot, not blind or prospective',
  evidence: 'energy and inherited ownership proxy, not human identity or intelligibility verification' });
export const fail = cause => { throw new Error(`CAUSE=turn-taking-${cause}`); };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const same = (a, b, cause) => { if (!isDeepStrictEqual(a, b)) fail(cause); };
const git = args => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
const json = async p => JSON.parse(await readFile(p, 'utf8'));
const round = x => Math.round(x * 1e12) / 1e12;
export const defaultPrivate = () => join(homedir(), '.local', 'share', 'wesep-cascade-private', 'wesep-baseline-20261231-v4');
const groupFor = scene => scene === 'P3' ? 'overlap' : scene === 'P4' ? 'two-source' : ['P1', 'P2', 'return'].includes(scene) ? 'turnTaking' : 'other';
function mask(intervals, n) {
  if (!Array.isArray(intervals)) fail('interval');
  const m = new Uint8Array(n);
  for (const p of intervals) {
    if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isSafeInteger) || p[0] < 0 || p[0] >= p[1] || p[1] > n) fail('interval');
    m.fill(1, p[0], p[1]);
  }
  return m;
}
function prepare(f) {
  const { input, output, target, nonTarget, unknown = [] } = f || {};
  if (!(input instanceof Float32Array) || !(output instanceof Float32Array) || !input.length || input.length !== output.length ||
      !input.every(Number.isFinite) || !output.every(Number.isFinite)) fail('samples');
  return { input, output, target: mask(target, input.length), other: mask(nonTarget, input.length), unknown: mask(unknown, input.length) };
}
export function gainEnergy(f) {
  const p = prepare(f); let inputEnergy = 0, outputEnergy = 0, samples = 0;
  for (let i = 0; i < p.input.length; i++) if (p.target[i] && !p.other[i] && !p.unknown[i]) {
    inputEnergy += p.input[i] ** 2; outputEnergy += p.output[i] ** 2; samples++;
  }
  return { inputEnergy, outputEnergy, samples };
}
export function poolGain(rows) {
  const input = rows.reduce((n, r) => n + r.inputEnergy, 0), output = rows.reduce((n, r) => n + r.outputEnergy, 0);
  const gain = Math.sqrt(output / input);
  return input > 0 && output > 0 && Number.isFinite(gain) && gain > 0 ? gain : null;
}
function eventsFor(m, legacy = false) {
  const fragments = []; let start = null;
  for (let i = 0; i <= m.length; i++) {
    if (m[i] && start === null) start = i;
    if (!m[i] && start !== null) {
      const previous = fragments.at(-1), size = i - start;
      // Reproduce the frozen decimal-second comparison ONLY in the legacy raw column.
      const joins = previous && (legacy ? start / RATE - previous.endSample / RATE <= .2 : start - previous.endSample <= CONTRACT.mergeGapSamples);
      if (joins) {
        previous.endSample = i; previous.activeSamples += size;
      } else fragments.push({ startSample: start, endSample: i, activeSamples: size });
      start = null;
    }
  }
  return fragments;
}
export function measure(f, gain, threshold = CONTRACT.primaryRms) {
  if (!Number.isFinite(threshold) || threshold <= 0) fail('threshold');
  const p = prepare(f), n = p.input.length, valid = typeof gain === 'number' && Number.isFinite(gain) && gain > 0;
  const raw = new Uint8Array(n), normalized = new Uint8Array(n), relative = new Uint8Array(n);
  for (let a = 0; a < n; a += FRAME) {
    const b = Math.min(a + FRAME, n);
    // Split each fixed frame at ownership boundaries BEFORE measuring energy.
    // Neither target nor unknown samples may activate silent non-target support.
    for (let i = a; i < b;) {
      if (!p.other[i] || p.target[i] || p.unknown[i]) { i++; continue; }
      const start = i; let ix = 0, oy = 0;
      while (i < b && p.other[i] && !p.target[i] && !p.unknown[i]) {
        ix += p.input[i] ** 2; oy += p.output[i] ** 2; i++;
      }
      const inputRms = Math.sqrt(ix / (i - start)), outputRms = Math.sqrt(oy / (i - start));
      raw.fill(Number(outputRms >= CONTRACT.rawRms), start, i);
      normalized.fill(Number(valid && outputRms / gain >= threshold), start, i);
      relative.fill(Number(inputRms > 0 && outputRms / inputRms >= CONTRACT.relativeRatio), start, i);
    }
  }
  const events = { raw: eventsFor(raw, true), gainNormalized: valid ? eventsFor(normalized) : null, relativeToInput: eventsFor(relative) };
  const spans = e => e === null ? null : e.reduce((n, x) => n + x.endSample - x.startSample, 0) / RATE;
  const active = e => e === null ? null : e.reduce((n, x) => n + x.activeSamples, 0);
  return { rawWrongPersonSeconds: spans(events.raw), gainNormalizedWrongPersonSeconds: spans(events.gainNormalized),
    relativeToInputWrongPersonSeconds: spans(events.relativeToInput),
    rawEvents: events.raw.length, gainNormalizedEvents: valid ? events.gainNormalized.length : null,
    relativeToInputEvents: events.relativeToInput.length,
    rawActiveSamples: active(events.raw), gainNormalizedActiveSamples: active(events.gainNormalized), relativeToInputActiveSamples: active(events.relativeToInput),
    rawSampleExactWrongPersonSeconds: spans(eventsFor(raw)), rawSampleExactEvents: eventsFor(raw).length,
    gainNormalizedReason: valid ? null : 'invalid-target-gain', events };
}
const columns = m => Object.fromEntries(Object.entries(m).filter(([key]) => key !== 'events'));
function aggregate(rows) {
  const keys = ['rawWrongPersonSeconds', 'gainNormalizedWrongPersonSeconds', 'relativeToInputWrongPersonSeconds', 'rawEvents',
    'gainNormalizedEvents', 'relativeToInputEvents', 'rawActiveSamples', 'gainNormalizedActiveSamples', 'relativeToInputActiveSamples',
    'rawSampleExactWrongPersonSeconds', 'rawSampleExactEvents'];
  return Object.fromEntries(keys.map(k => [k, rows.some(r => r[k] === null) ? null : round(rows.reduce((n, r) => n + r[k], 0))]));
}
const db = x => x > 0 ? 20 * Math.log10(x) : null;
function levels(input, output, a, b, gain) {
  let ix = 0, oy = 0;
  for (let i = a; i < b; i++) { ix += input[i] ** 2; oy += output[i] ** 2; }
  const inputRms = Math.sqrt(ix / (b - a)), outputRms = Math.sqrt(oy / (b - a));
  return { inputRms, outputRms, inputDbfs: db(inputRms), outputDbfs: db(outputRms),
    outputToInputDb: inputRms > 0 ? db(outputRms / inputRms) : null,
    gainNormalizedOutputDbfs: gain === null ? null : db(outputRms / gain) };
}
const secondsIntervals = intervals => intervals.map(p => {
  if (!Array.isArray(p) || p.length !== 2 || !p.every(Number.isFinite) || p.some(x => Math.abs(x * RATE - Math.round(x * RATE)) > 1e-6)) fail('label');
  return p.map(x => Math.round(x * RATE));
});
export async function protectedHashes() {
  const reader = await json(resolve(ROOT, 'evidence/cascade/activity-root-reader-derivation.json'));
  const v2 = await json(resolve(ROOT, 'evidence/cascade/cascade-v2-evaluation.json'));
  const evidence = git(['ls-tree', '-rz', '--name-only', BASE, '--', 'evidence']).split('\0').filter(Boolean);
  const paths = [...new Set([...evidence, ...Object.keys(reader.reader.implementation), ...Object.keys(v2.stable.bindings.implementation)])].sort();
  const result = {};
  for (const path of paths) {
    const expected = sha(execFileSync('git', ['show', `${BASE}:${path}`], { cwd: ROOT, maxBuffer: 16 * 1024 * 1024 }));
    if (sha(await readFile(resolve(ROOT, path))) !== expected) fail('protected-bytes');
    result[path] = expected;
  }
  return result;
}
export async function checkPrivacy() {
  const paths = git(['ls-files', '--cached', '--others', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  const before = new Set(git(['ls-tree', '-rz', '--name-only', BASE]).split('\0').filter(Boolean));
  for (const p of paths) if (!before.has(p)) {
    if (/\.(wav|flac|mp3|ogg|mp4|m4a|webm|npy|npz|bin)$/i.test(p) ||
        /(?:embeddings?|frame[-_]?scores?)[^/]*\.(json|jsonl)$/i.test(p)) fail('privacy-added-sensitive-file');
    if (/^(?:evidence|docs)\//.test(p) && /\.(?:json|md)$/.test(p) && /(?:\/home\/|\/data\/|file:\/)/.test(await readFile(resolve(ROOT, p), 'utf8'))) fail('privacy-public-location');
  }
  return true;
}
export async function deriveReport(privateOut = defaultPrivate()) {
  const protectedFiles = await protectedHashes();
  const registration = git(['show', `${REGISTRATION}:${DOC}`]);
  if (!(await readFile(resolve(ROOT, DOC), 'utf8')).startsWith(registration.split('## Results')[0])) fail('preregistration-drift');
  const canonical = await json(resolve(ROOT, 'evidence/cascade/real-cascade-evaluation.json'));
  const cacheRaw = await readFile(resolve(privateOut, 'heldout-outputs.json'));
  if (sha(cacheRaw) !== canonical.cacheHashes['heldout-outputs.json']) fail('cache-sha');
  const invocationRaw = await readFile(resolve(privateOut, 'invocation.json'));
  if (sha(invocationRaw) !== canonical.cacheHashes['invocation.json']) fail('invocation-sha');
  const invocation = JSON.parse(invocationRaw), manifestRaw = await readFile(invocation.options.manifestPath);
  if (sha(manifestRaw) !== 'bfc16ce6865062b77d552ccbb7e9315f74474c16623e7018b4ac4c4b5c963139') fail('manifest-sha');
  const frozen = JSON.parse(manifestRaw), records = frozen.content.manifest.filter(r => r.split === 'heldout');
  const cache = JSON.parse(cacheRaw), oldRows = cache.rows.filter(r => r.referenceRole === 'primary');
  if (records.length !== 13 || oldRows.length !== 39 || new Set(oldRows.map(r => `${r.recordOrdinal}:${r.arm}`)).size !== 39) fail('coverage');
  const privateRows = [];
  for (const [ordinal, record] of records.entries()) {
    const inputRaw = await readFile(resolve(frozen.locations.assetRoot, record.asset));
    if (sha(inputRaw) !== record.sha256) fail('input-sha');
    const input = Float32Array.from(decodePcm16(inputRaw));
    if (input.length !== record.durationSamples) fail('input-length');
    const label = frozen.content.labels.find(l => l.recordId === record.id);
    if (!label || label.assumptionBased !== true || label.reliableFrameTruth !== false) fail('label');
    for (const arm of ARMS) {
      const old = oldRows.find(r => r.recordOrdinal === ordinal && r.arm === arm);
      const receipt = cache.receipts.find(r => r.recordOrdinal === ordinal && r.arm === arm && r.referenceRole === 'primary');
      const file = `heldout-primary-${ordinal}-${arm}.wav`, outputRaw = await readFile(resolve(privateOut, file));
      if (old.scene !== record.scene || old.split !== 'heldout' || receipt.file !== file || receipt.inputSha256 !== record.sha256 ||
          sha(outputRaw) !== receipt.canonicalWavSha256 || sha(outputRaw) !== canonical.cacheHashes[file]) fail('output-binding');
      const f = { input, output: readWav(outputRaw), target: secondsIntervals(label.target), nonTarget: secondsIntervals(label.nonTarget), unknown: secondsIntervals(label.unknown) };
      privateRows.push({ f, old, gainEnergy: gainEnergy(f), record: record.id, recordOrdinal: ordinal, arm, scene: record.scene,
        group: groupFor(record.scene), inputSha256: record.sha256, outputSha256: sha(outputRaw) });
    }
  }
  const measurements = summarizeRows(privateRows), { groups } = measurements;
  const report = { schema: 'turn-taking-wrong-person@1', status: 'complete', newInferenceCalls: 0, productionGo: false,
    contract: CONTRACT, bindings: { baselineCommit: BASE, registrationCommit: REGISTRATION, registrationSha256: sha(registration),
      heldoutRowsSha256: sha(cacheRaw), invocationSha256: sha(invocationRaw), manifestSha256: sha(manifestRaw),
      implementation: Object.fromEntries(await Promise.all([SELF, CHECKER].map(async p => [p, sha(await readFile(resolve(ROOT, p)))]))), protected: protectedFiles },
    privacy: { addedSensitiveFiles: 0, verified: await checkPrivacy() }, ...measurements,
    distribution: { b0TurnTakingEvents: groups.find(g => g.arm === 'B0' && g.group === 'turnTaking').rawEvents,
      b0TwoSourceEvents: groups.find(g => g.arm === 'B0' && g.group === 'two-source').rawEvents,
      b0OverlapEvents: groups.find(g => g.arm === 'B0' && g.group === 'overlap').rawEvents,
      interpretation: '14 P1/P2 turnTaking plus 1 P4 two-source; all 15 outside P3. P4 is NOT relabelled turnTaking. constructed-B-then-C has 6, not the proposal narrative count 5.' },
    limitations: ['exposed small nonindependent pilot; no population or deployment inference',
      'ownership and energy proxies are not human listening truth', 'target-calibrated arm-global gain cannot remove time-varying gain or routing losses',
      'legacy envelopes include bridging gaps; active support is separately disclosed', 'secondary input ratio is output-gain-sensitive',
      'target-only injection may change gain estimation; target exclusion is conditional on frozen calibration',
      'P3 zero exclusive-nontarget events does not establish successful overlap separation'] };
  assertReport(report); return report;
}
// Shared measurement/aggregation path for canonical PCM and portable synthetic WAVs.
export function summarizeRows(privateRows) {
  const gainByArm = Object.fromEntries(ARMS.map(arm => [arm, poolGain(privateRows.filter(r => r.arm === arm).map(r => r.gainEnergy))]));
  const historicalEvents = [], metricEvents = [], measured = [];
  for (const r of privateRows) {
    const { f, old, gainEnergy: calibration, ...key } = r, gain = gainByArm[r.arm], m = measure(f, gain);
    const rawSpans = m.events.raw.map(e => [e.startSample, e.endSample]);
    same(rawSpans, old.wrongPerson.map(e => [Math.round(e.startSeconds * RATE), Math.round(e.endSeconds * RATE)]), 'historical-events');
    if (Math.abs(m.rawWrongPersonSeconds - old.wrongPerson.reduce((n, e) => n + e.spanSeconds, 0)) > 1e-8 ||
        Math.abs(m.rawActiveSamples / RATE - old.metrics.support.falseKeepSeconds) > 1e-8) fail('historical-seconds');
    measured.push({ ...key, ...columns(m), targetCalibration: calibration });
    for (const [metric, events] of Object.entries(m.events)) for (const [eventOrdinal, e] of (events || []).entries()) {
      metricEvents.push({ ...key, metric, eventOrdinal, ...e, startSeconds: e.startSample / RATE, endSeconds: e.endSample / RATE,
        spanSeconds: (e.endSample - e.startSample) / RATE, ...levels(f.input, f.output, e.startSample, e.endSample, gain) });
    }
    for (const [eventOrdinal, e] of old.wrongPerson.entries()) {
      const a = Math.round(e.startSeconds * RATE), b = Math.round(e.endSeconds * RATE);
      const intersection = ranges => ranges.map(([c, d]) => [Math.max(c, a), Math.min(d, b)]).filter(([c, d]) => c < d);
      const within = measure({ ...f, nonTarget: intersection(f.nonTarget) }, gain);
      historicalEvents.push({ ...key, eventOrdinal, startSeconds: a / RATE, endSeconds: b / RATE, durationSeconds: (b - a) / RATE,
        ...columns(within), ...levels(f.input, f.output, a, b, gain) });
    }
  }
  const arms = ARMS.map(arm => ({ arm, ...aggregate(measured.filter(r => r.arm === arm)), gain: gainByArm[arm],
    gainDb: db(gainByArm[arm]), targetCalibration: privateRows.filter(r => r.arm === arm).reduce((a, r) => ({ samples: a.samples + r.gainEnergy.samples,
      inputEnergy: a.inputEnergy + r.gainEnergy.inputEnergy, outputEnergy: a.outputEnergy + r.gainEnergy.outputEnergy }), { samples: 0, inputEnergy: 0, outputEnergy: 0 }) }));
  const groups = ARMS.flatMap(arm => ['turnTaking', 'overlap', 'two-source', 'other'].map(group => {
    const rows = measured.filter(r => r.arm === arm && r.group === group);
    return { arm, group, records: rows.length, ...aggregate(rows) };
  }));
  const sensitivityRows = CONTRACT.sensitivityDb.flatMap(offsetDb => privateRows.map(r => ({ offsetDb, threshold: .01 * 10 ** (offsetDb / 20),
    arm: r.arm, group: r.group, ...columns(measure(r.f, gainByArm[r.arm], .01 * 10 ** (offsetDb / 20))) })));
  const sensitivity = CONTRACT.sensitivityDb.flatMap(offsetDb => ARMS.map(arm => ({ offsetDb, threshold: .01 * 10 ** (offsetDb / 20), arm,
    ...aggregate(sensitivityRows.filter(r => r.offsetDb === offsetDb && r.arm === arm)) })));
  const sensitivityGroups = CONTRACT.sensitivityDb.flatMap(offsetDb => ARMS.flatMap(arm => ['turnTaking', 'overlap', 'two-source', 'other'].map(group => ({
    offsetDb, threshold: .01 * 10 ** (offsetDb / 20), arm, group,
    ...aggregate(sensitivityRows.filter(r => r.offsetDb === offsetDb && r.arm === arm && r.group === group)) }))));
  const fields = ['rawWrongPersonSeconds', 'gainNormalizedWrongPersonSeconds', 'relativeToInputWrongPersonSeconds'];
  const comparisons = ['all', 'turnTaking', 'overlap', 'two-source'].map(group => {
    const rows = group === 'all' ? arms : groups.filter(r => r.group === group), b0 = rows.find(r => r.arm === 'B0'), b2 = rows.find(r => r.arm === 'B2');
    return { group, rankings: Object.fromEntries(fields.map(k => [k, [...rows].sort((a, b) => (a[k] ?? Infinity) - (b[k] ?? Infinity) || a.arm.localeCompare(b.arm)).map(r => r.arm)])),
      b0MinusB2Seconds: Object.fromEntries(fields.map(k => [k, b0[k] === null || b2[k] === null ? null : round(b0[k] - b2[k])])),
      b0NormalizationIncreaseSeconds: b0.gainNormalizedWrongPersonSeconds === null ? null : round(b0.gainNormalizedWrongPersonSeconds - b0.rawWrongPersonSeconds),
      b2NormalizationIncreaseSeconds: b2.gainNormalizedWrongPersonSeconds === null ? null : round(b2.gainNormalizedWrongPersonSeconds - b2.rawWrongPersonSeconds) };
  });
  const scenes = ARMS.flatMap(arm => [...new Set(measured.map(r => r.scene))].sort().map(scene => {
    const rows = measured.filter(r => r.arm === arm && r.scene === scene);
    return { arm, scene, records: rows.length, ...aggregate(rows) };
  }));
  return { arms, groups, scenes, sensitivity, sensitivityGroups, comparisons, records: measured, historicalEvents, metricEvents };
}
// Explicit portable input source. Its report schema cannot certify the pilot:
// default verification still requires every canonical/private binding above.
export async function deriveFixtureReport(fixturePath) {
  const bytes = await readFile(fixturePath), fixture = JSON.parse(bytes), rows = [], seen = new Set();
  if (fixture?.schema !== 'turn-taking-synthetic-wavs@1' || !Array.isArray(fixture.rows) || !fixture.rows.length) fail('fixture');
  const wav = async name => {
    if (typeof name !== 'string' || !/^[A-Za-z0-9_-]+\.wav$/.test(name)) fail('fixture-wav-name');
    const bytes = await readFile(resolve(dirname(fixturePath), name));
    return { samples: readWav(bytes), hash: sha(bytes) };
  };
  for (const r of fixture.rows) {
    if (!ARMS.includes(r.arm) || typeof r.record !== 'string' || !r.record || typeof r.scene !== 'string' ||
        !Number.isSafeInteger(r.recordOrdinal) || r.recordOrdinal < 0 || seen.has(`${r.recordOrdinal}:${r.arm}`)) fail('fixture-row');
    seen.add(`${r.recordOrdinal}:${r.arm}`);
    const input = await wav(r.input), output = await wav(r.output);
    const f = { input: input.samples, output: output.samples, target: r.target, nonTarget: r.nonTarget, unknown: r.unknown };
    prepare(f); mask(r.rawEvents, f.input.length);
    if (!Number.isSafeInteger(r.rawActiveSamples) || r.rawActiveSamples < 0 || r.rawActiveSamples > f.input.length) fail('fixture-support');
    rows.push({ f, gainEnergy: gainEnergy(f), record: r.record, recordOrdinal: r.recordOrdinal, arm: r.arm, scene: r.scene,
      group: groupFor(r.scene), inputSha256: input.hash, outputSha256: output.hash,
      old: { wrongPerson: r.rawEvents.map(([a, b]) => ({ startSeconds: a / RATE, endSeconds: b / RATE, spanSeconds: (b - a) / RATE })),
        metrics: { support: { falseKeepSeconds: r.rawActiveSamples / RATE } } } });
  }
  for (const ordinal of new Set(rows.map(r => r.recordOrdinal))) for (const arm of ARMS) {
    if (!seen.has(`${ordinal}:${arm}`)) fail('fixture-arm-coverage');
  }
  const result = { schema: 'turn-taking-wrong-person-fixture@1', source: 'synthetic-wavs', newInferenceCalls: 0,
    productionGo: false, contract: CONTRACT, fixtureSha256: sha(bytes), ...summarizeRows(rows) };
  assertPublicPayload(result); return result;
}
export function assertReport(r) {
  if (r?.schema !== 'turn-taking-wrong-person@1' || r.status !== 'complete' || r.newInferenceCalls !== 0 || r.productionGo !== false) fail('schema');
  same(r.contract, CONTRACT, 'contract');
  if (r.arms?.length !== 3 || r.records?.length !== 39 || r.historicalEvents?.length !== 37 || r.groups?.length !== 12 || r.sensitivity?.length !== 9) fail('coverage');
  for (const [i, arm] of r.arms.entries()) {
    if (arm.arm !== ARMS[i] || arm.rawEvents !== [15, 11, 11][i] || Math.abs(arm.rawWrongPersonSeconds - [4.36, 2.54, 6.4][i]) > .02) fail('historical-baseline');
    if (arm.gain === null || !Number.isFinite(arm.gain) || arm.gain <= 0) fail('unavailable-target-gain');
  }
  assertPublicPayload(r);
}
export function assertPublicPayload(r) {
  const walk = v => {
    if (Array.isArray(v)) return v.forEach(walk);
    if (v && typeof v === 'object') return Object.entries(v).forEach(([k, value]) => {
      if (/^(frames|embeddings?|frame[-_]?scores?|audio|samples|path|privateOut)$/i.test(k) && k !== 'samples') fail('privacy');
      if (k === 'samples' && typeof value !== 'number') fail('privacy'); walk(value);
    });
    if (typeof v === 'string' && /(?:\/home\/|\/data\/|file:\/|PRIVATE_SENTINEL)/.test(v)) fail('privacy');
    if (typeof v === 'number' && !Number.isFinite(v)) fail('schema');
  };
  walk(r);
}
export const compareReport = (actual, expected) => same(actual, expected, 'rederivation');
export async function verifyReport(reportPath, privateOut, fixturePath) {
  if (privateOut && fixturePath) fail('source-conflict');
  const actual = await json(reportPath);
  if (fixturePath) {
    if (actual?.schema !== 'turn-taking-wrong-person-fixture@1') fail('fixture-report-schema');
    assertPublicPayload(actual);
    compareReport(actual, await deriveFixtureReport(fixturePath));
  } else {
    assertReport(actual);
    compareReport(actual, await deriveReport(privateOut));
  }
  return { ok: true, mode: fixturePath ? 'synthetic-wav-rederivation' : 'canonical-cache-rederivation',
    newInferenceCalls: 0, historicalEvents: actual.historicalEvents.length };
}
export async function main(args = process.argv.slice(2)) {
  try {
    const { values: v } = parseArgs({ args, strict: true, options: { out: { type: 'string' }, 'private-out': { type: 'string' } } });
    const out = resolve(v.out || resolve(ROOT, PUBLIC));
    if (out !== resolve(ROOT, PUBLIC) || await realpath(dirname(out)) !== dirname(out)) fail('public-location');
    const st = await lstat(out).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
    if (st && (!st.isFile() || st.isSymbolicLink() || st.nlink !== 1)) fail('public-location');
    const r = await deriveReport(v['private-out']), temp = `${out}.${randomUUID()}.tmp`;
    try { await writeFile(temp, JSON.stringify(r, null, 2) + '\n', { flag: 'wx' }); await rename(temp, out); }
    finally { await unlink(temp).catch(e => { if (e.code !== 'ENOENT') throw e; }); }
    process.stdout.write(JSON.stringify({ ok: true, newInferenceCalls: 0, arms: r.arms }) + '\n'); return 0;
  } catch (e) { process.stderr.write((e.message?.startsWith('CAUSE=turn-taking-') ? e.message : 'CAUSE=turn-taking-input-or-runtime') + '\n'); return 1; }
}
if (process.argv[1] && await realpath(resolve(process.argv[1])).catch(() => null) === fileURLToPath(import.meta.url)) process.exitCode = await main();
