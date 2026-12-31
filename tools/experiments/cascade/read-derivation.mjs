// Read-only migration receipt: frozen producer identity is never rewritten.
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';

export const DERIVATION = 'evidence/cascade/activity-root-reader-derivation.json';
const schema = 'real-cascade-read-derivation@1';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = () => { const error = new Error('CAUSE=cascade-read-derivation'); error.causeCode = 'cascade-read-derivation'; throw error; };
const exact = (value, keys) => value && typeof value === 'object' && !Array.isArray(value) &&
  isDeepStrictEqual(Object.keys(value).sort(), [...keys].sort());
const hashMap = value => value && typeof value === 'object' && !Array.isArray(value) &&
  Object.keys(value).length > 0 && Object.values(value).every(hash => typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash));

// Only the root-binding CLI and read-validation plumbing changed. This is not
// permission to migrate a detector, model, score, route or inference program.
const changedSources = ['tools/experiments/cascade/run-real-cascade.mjs',
  'tools/experiments/continuous/check-activity-gates.mjs'];
const addedSources = ['tools/experiments/cascade/read-derivation.mjs',
  'tools/experiments/continuous/activity-evidence-root.mjs'];

export function verifyReadDerivation(record, { producer, invocationSha256, lockSha256, current, verifierSha256 }) {
  if (!exact(record, ['schema', 'purpose', 'inferenceAllowed', 'producer', 'reader']) || record.schema !== schema ||
      record.purpose !== 'activity-root-binding-read-only' || record.inferenceAllowed !== false ||
      !exact(record.producer, ['implementation', 'invocationSha256', 'lockSha256']) ||
      !exact(record.reader, ['implementation', 'verifierSha256']) ||
      !hashMap(record.producer.implementation) || !hashMap(record.reader.implementation)) fail();
  if (!isDeepStrictEqual(record.producer.implementation, producer) ||
      record.producer.invocationSha256 !== invocationSha256 || record.producer.lockSha256 !== lockSha256 ||
      !isDeepStrictEqual(record.reader.implementation, current) || record.reader.verifierSha256 !== verifierSha256) fail();
  const changed = Object.keys(producer).filter(path => producer[path] !== current[path]).sort();
  const added = Object.keys(current).filter(path => !Object.hasOwn(producer, path)).sort();
  if (!isDeepStrictEqual(changed, [...changedSources].sort()) || !isDeepStrictEqual(added, addedSources) ||
      Object.keys(producer).some(path => !Object.hasOwn(current, path))) fail();
  return { ok: true, schema };
}

export async function validateReadDerivation({ root, dest, producer, current }) {
  if (isDeepStrictEqual(producer, current)) return { ok: true, schema: 'exact-producer' };
  let record;
  try { record = JSON.parse(await readFile(resolve(root, DERIVATION), 'utf8')); } catch { fail(); }
  return verifyReadDerivation(record, {
    producer, current,
    invocationSha256: sha256(await readFile(resolve(dest, 'invocation.json'))),
    lockSha256: sha256(await readFile(resolve(dest, 'route-lock.json'))),
    verifierSha256: sha256(await readFile(resolve(root, 'tools/experiments/cascade/check-real-cascade.mjs'))),
  });
}
