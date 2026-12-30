#!/usr/bin/env node
// Local metadata/byte-identity audit only. Never decodes audio or scores candidates.
import { readFile, writeFile, mkdir, realpath, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { mergeIntervals } from './metrics.mjs';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export function fail(cause) { throw Object.assign(new Error(`CAUSE=${cause}`), { causeCode: cause }); }
// Closed, deliberately small JSON Schema interpreter. Only the vocabulary in
// our two checked-in schemas is used. Unknown keywords fail, never silently pass.
export function validateShape(value, schema, cause = 'manifest-shape') {
  const known = new Set(['$schema', 'title', 'description', 'type', 'const', 'enum', 'properties', 'required', 'additionalProperties',
    'items', 'minItems', 'maxItems', 'uniqueItems', 'minLength', 'pattern', 'minimum', 'maximum']);
  if (Object.keys(schema).some(key => !known.has(key))) fail(cause);
  const type = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
  const types = Array.isArray(schema.type) ? schema.type : [schema.type];
  if (schema.type && !types.some(t => t === type || (t === 'integer' && Number.isSafeInteger(value)))) fail(cause);
  if ('const' in schema && value !== schema.const) fail(cause);
  if (schema.enum && !schema.enum.includes(value)) fail(cause);
  if (type === 'number' && (!Number.isFinite(value) || value < (schema.minimum ?? -Infinity) || value > (schema.maximum ?? Infinity))) fail(cause);
  if (type === 'string' && (value.length < (schema.minLength ?? 0) || (schema.pattern && !new RegExp(schema.pattern).test(value)))) fail(cause);
  if (type === 'array') {
    if (value.length < (schema.minItems ?? 0) || value.length > (schema.maxItems ?? Infinity) ||
      (schema.uniqueItems && new Set(value.map(item => JSON.stringify(item))).size !== value.length)) fail(cause);
    if (schema.items) for (const item of value) validateShape(item, schema.items, cause);
  }
  if (type === 'object') {
    if ((schema.required ?? []).some(key => !Object.hasOwn(value, key))) fail(cause);
    for (const [key, entry] of Object.entries(value)) {
      if (schema.properties && Object.hasOwn(schema.properties, key)) validateShape(entry, schema.properties[key], cause);
      else if (schema.additionalProperties === false) fail(cause);
    }
  }
}
const shared = (left, right) => left.some(value => right.includes(value));
function checkLineage(records, byId) {
  const visiting = new Set(), visited = new Set();
  function visit(row) {
    if (visiting.has(row.id)) fail('manifest-ancestry');
    if (visited.has(row.id)) return;
    visiting.add(row.id);
    for (const id of row.parents) {
      const parent = byId.get(id);
      if (!parent) fail('manifest-ancestry');
      visit(parent);
      if (parent.ancestorRecordingIds.some(a => !row.ancestorRecordingIds.includes(a)) ||
          parent.originalSessionIds.some(s => !row.originalSessionIds.includes(s))) fail('manifest-ancestry');
      if (row.role === 'derived' && parent.role === 'processed') fail('manifest-role');
    }
    visiting.delete(row.id); visited.add(row.id);
  }
  records.forEach(visit);
}
export async function validateManifest(manifest, { baseDir } = {}) {
  const schema = JSON.parse(await readFile(new URL('./manifest.schema.json', import.meta.url), 'utf8'));
  validateShape(manifest, schema);
  const rows = manifest.records, byId = new Map(rows.map(row => [row.id, row]));
  if (byId.size !== rows.length) fail('manifest-identity');
  checkLineage(rows, byId);
  for (const row of rows) {
    if (row.range.start >= row.range.end || row.range.end > row.totalSamples) fail('manifest-range');
    if (row.role === 'raw' ? row.parents.length !== 0 || row.transform !== null : row.parents.length === 0 || row.transform === null) fail('manifest-role');
    if (row.role === 'derived' && !['crop', 'resample', 'mix', 'gain'].includes(row.transform)) fail('manifest-role');
    if (row.transform === 'mix' && row.scenario !== 'synthetic') fail('manifest-role');
    if (!row.identityConfirmed) fail('manifest-identity');
    if (row.split === 'enrollment') {
      if (row.role === 'processed' || row.enrollmentSourceIds.length !== 0 || !row.speakerIds.includes(row.targetId)) fail('manifest-enrollment');
    } else if (row.enrollmentSourceIds.length === 0) fail('manifest-enrollment');
    for (const id of row.enrollmentSourceIds) {
      const reference = byId.get(id);
      if (!reference || reference.split !== 'enrollment' || reference.targetId !== row.targetId || !reference.identityConfirmed) fail('manifest-enrollment');
    }
    for (const id of row.independentSourceIds) {
      const source = byId.get(id);
      if (!source || source.id === row.id || source.role === 'processed' || source.split !== row.split || !source.identityConfirmed) fail('manifest-independent-source');
    }
    try {
      const target = mergeIntervals(row.annotations.target), nonTarget = mergeIntervals(row.annotations.nonTarget);
      const duration = (row.range.end - row.range.start) / row.sampleRate;
      if ([...target, ...nonTarget].some(([, end]) => end > duration) ||
          target.some(([a, b]) => nonTarget.some(([c, d]) => Math.max(a, c) < Math.min(b, d))) ||
          (target.length > 0 && !row.speakerIds.includes(row.targetId))) fail('manifest-annotations');
    } catch { fail('manifest-annotations'); }
  }
  // All windows/derivatives of a recording and original session stay together.
  // Byte identity also catches relabelled duplicate assets, independent of IDs.
  for (let i = 0; i < rows.length; i += 1) for (let j = i + 1; j < rows.length; j += 1) {
    const a = rows[i], b = rows[j];
    if (a.split !== b.split && (shared(a.ancestorRecordingIds, b.ancestorRecordingIds) ||
        shared(a.originalSessionIds, b.originalSessionIds) || a.sha256 === b.sha256)) fail('manifest-split-leakage');
  }
  if (typeof baseDir !== 'string') fail('manifest-unreadable');
  for (const row of rows) {
    let bytes;
    try { bytes = await readFile(resolve(baseDir, row.path)); } catch { fail('manifest-asset-unreadable'); }
    if (sha256(bytes) !== row.sha256) fail('manifest-sha-mismatch');
  }
  const support = {
    records: rows.length, roles: { raw: 0, derived: 0, processed: 0 },
    splits: { enrollment: 0, calibration: 0, test: 0 }, scenarios: { natural: 0, synthetic: 0 },
    originalSessions: new Set(rows.flatMap(row => row.originalSessionIds)).size,
    ancestorRecordings: new Set(rows.flatMap(row => row.ancestorRecordingIds)).size,
    rawListeningSeconds: 0, targetSeconds: 0, nonTargetSeconds: 0,
  };
  // Do not inflate support by counting derived/processed copies or overlapping raw windows.
  const windows = new Map();
  for (const row of rows) {
    support.roles[row.role] += 1; support.splits[row.split] += 1; support.scenarios[row.scenario] += 1;
    if (row.role === 'raw') {
      const group = windows.get(row.sha256) ?? { listening: [], target: [], nonTarget: [] };
      const start = row.range.start / row.sampleRate;
      group.listening.push([start, row.range.end / row.sampleRate]);
      for (const key of ['target', 'nonTarget']) group[key].push(...row.annotations[key].map(([a, b]) => [a + start, b + start]));
      windows.set(row.sha256, group);
    }
  }
  for (const group of windows.values()) for (const [key, field] of [['listening', 'rawListeningSeconds'], ['target', 'targetSeconds'], ['nonTarget', 'nonTargetSeconds']]) {
    support[field] += mergeIntervals(group[key]).reduce((sum, [a, b]) => sum + b - a, 0);
  }
  return { metadataValid: true, corpusSufficient: false, support,
    gaps: ['approved-sufficiency-budget-missing', ...(['natural', 'synthetic'].filter(s => support.scenarios[s] === 0).map(s => `scenario-${s}-missing`))] };
}

// Output is a closed aggregate schema, not a recursive copy/filter of a private manifest.
export function assertPublicAudit(value) {
  const number = { type: 'number', minimum: 0 }, bool = { type: 'boolean' };
  const obj = properties => ({ type: 'object', additionalProperties: false, properties });
  const counters = keys => obj(Object.fromEntries(keys.map(key => [key, number])));
  const schema = obj({
    schema: { const: 'wesep-continuous/protocol-audit@1' }, metadataValid: bool, corpusSufficient: bool,
    policyStatus: { const: 'pending_review' }, scoringStarted: { const: false }, testAudioRead: { const: false },
    // Hashing test assets for identity is not decoding them for scoring.
    assetBytesHashed: bool, manifestSha256: { type: ['string', 'null'], pattern: '^[0-9a-f]{64}$' },
    cause: { type: ['string', 'null'], pattern: '^manifest-[a-z-]+$' }, exitCode: { enum: [0, 1] },
    gaps: { type: 'array', items: { enum: ['approved-sufficiency-budget-missing', 'scenario-natural-missing', 'scenario-synthetic-missing',
      'continuous-schema-required', 'record-roles-required', 'whole-file-identities-required', 'sample-ranges-required',
      'original-session-ancestry-required', 'confirmed-target-enrollment-required', 'split-assignments-required', 'metadata-invalid'] } },
    support: { ...obj({ records: number, roles: counters(['raw', 'derived', 'processed']), splits: counters(['enrollment', 'calibration', 'test']),
      scenarios: counters(['natural', 'synthetic']), originalSessions: number, ancestorRecordings: number,
      rawListeningSeconds: number, targetSeconds: number, nonTargetSeconds: number }), type: ['object', 'null'] },
  });
  validateShape(value, schema, 'public-audit-private-payload');
}
async function outputPath(path) {
  try { return await realpath(path); } catch { return resolve(await realpath(dirname(path)), path.split('/').at(-1)); }
}
async function aliases(left, right) {
  const a = await outputPath(resolve(left)).catch(() => resolve(left));
  const b = await realpath(right).catch(() => resolve(right));
  if (a === b) return true;
  const [sa, sb] = await Promise.all([stat(left).catch(() => null), stat(right).catch(() => null)]);
  return sa !== null && sb !== null && sa.dev === sb.dev && sa.ino === sb.ino;
}
export async function main(args = process.argv.slice(2)) {
  let options, manifestPath, manifestBytes, out;
  let result = { schema: 'wesep-continuous/protocol-audit@1', metadataValid: false, corpusSufficient: false,
    policyStatus: 'pending_review', scoringStarted: false, testAudioRead: false, assetBytesHashed: false,
    manifestSha256: null, support: null, cause: null, gaps: [], exitCode: 1 };
  try {
    try { options = parseArgs({ args, options: { manifest: { type: 'string' }, out: { type: 'string' } }, strict: true }).values; }
    catch { fail('manifest-arguments'); }
    if (!options.manifest) fail('manifest-unreadable');
    manifestPath = resolve(options.manifest); out = options.out;
    // Never overwrite an input, including through symlinks. Parent creation comes later.
    if (out && await aliases(out, manifestPath)) { out = undefined; fail('manifest-output-alias'); }
    try { manifestBytes = await readFile(manifestPath); } catch { fail('manifest-unreadable'); }
    result.manifestSha256 = sha256(manifestBytes);
    let manifest;
    try { manifest = JSON.parse(manifestBytes.toString('utf8')); } catch { fail('manifest-unreadable'); }
    if (out) {
      // Resolve existing destinations and parents; an absent output parent cannot alias an input.
      const inputs = Array.isArray(manifest?.records) ? manifest.records.filter(r => typeof r?.path === 'string').map(r => resolve(dirname(manifestPath), r.path)) : [];
      for (const input of inputs) if (await aliases(out, input)) { out = undefined; fail('manifest-output-alias'); }
    }
    result = { ...result, ...await validateManifest(manifest, { baseDir: dirname(manifestPath) }), assetBytesHashed: true, exitCode: 0 };
  } catch (error) {
    result.cause = error.causeCode ?? 'manifest-unreadable';
    result.gaps = result.cause === 'manifest-shape' ? ['continuous-schema-required', 'record-roles-required', 'whole-file-identities-required',
      'sample-ranges-required', 'original-session-ancestry-required', 'confirmed-target-enrollment-required', 'split-assignments-required'] : ['metadata-invalid'];
    process.stderr.write(`CAUSE=${result.cause}\n`);
  }
  assertPublicAudit(result);
  const text = JSON.stringify(result, null, 2) + '\n';
  if (out) {
    try { await mkdir(dirname(resolve(out)), { recursive: true }); await writeFile(resolve(out), text); }
    catch { process.stderr.write('CAUSE=manifest-output-unwritable\n'); return 1; }
  }
  process.stdout.write(text);
  return result.exitCode;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = await main();
