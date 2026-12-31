import { createHash } from 'node:crypto';
import { lstat, mkdir, readFile, realpath, writeFile, rename, unlink } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, resolve, isAbsolute, relative, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const schema = 'wesep-activity-evidence-root@1';
const repo = fileURLToPath(new URL('../../../', import.meta.url));
const artifactNames = ['invocation.json', 'calibration-inference.json', 'policy-lock.json', 'heldout-reservation.json', 'heldout-inference.json', 'heldout-scores.json', 'evaluation-receipt.json'];
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = cause => { const error = new Error(`CAUSE=${cause}`); error.causeCode = cause; throw error; };
export const defaultLocatorPath = () => resolve(homedir(), '.local/share/wesep-continuous-private/activity-gate-evidence-root.json');

async function secureRegularFile(path, cause) {
  const info = await lstat(path).catch(() => null);
  if (!info || !info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || (info.mode & 0o077)) fail(cause);
  return info;
}

async function outsideWorktrees(actual, cause) {
  const git = spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' });
  if (git.status !== 0) fail('activity-private-location');
  for (const item of git.stdout.split('\0').filter(value => value.startsWith('worktree '))) {
    const worktree = await realpath(item.slice(9));
    const rel = relative(worktree, actual);
    if (!rel || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) fail(cause);
  }
}

async function secureLocatorPath(path, create = false) {
  const locator = resolve(path), parent = dirname(locator);
  // Resolve even not-yet-created destinations before mkdir, including aliases
  // through an existing ancestor. Private path indexes never belong in Git trees.
  let ancestor = parent;
  while (!await lstat(ancestor).catch(error => {
    if (error.code !== 'ENOENT') fail('activity-locator-permissions');
    return null;
  })) ancestor = dirname(ancestor);
  await outsideWorktrees(resolve(await realpath(ancestor), relative(ancestor, locator)), 'activity-locator-in-repo');
  if (create) await mkdir(parent, { recursive: true, mode: 0o700 });
  const info = await lstat(parent).catch(() => null);
  if (!info || !info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077)) fail('activity-locator-permissions');
  return locator;
}

async function securePrivateRoot(path) {
  const absolute = resolve(path);
  const info = await lstat(absolute).catch(() => null);
  if (!info || !info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077)) fail('activity-private-permissions');
  const actual = await realpath(absolute);
  await outsideWorktrees(actual, 'activity-private-output-in-repo');
  for (const name of artifactNames) await secureRegularFile(resolve(actual, name), 'activity-cache-permissions');
  return actual;
}

function sameHashes(a, b) {
  return a && typeof a === 'object' && artifactNames.every(name => typeof a[name] === 'string' && a[name] === b[name]) && Object.keys(a).length === artifactNames.length;
}

export async function registerActivityEvidenceRoot({ reportPath, privateRoot, locatorPath = defaultLocatorPath() }) {
  const reportBytes = await readFile(resolve(reportPath)).catch(() => fail('activity-report-unreadable'));
  let report;
  try { report = JSON.parse(reportBytes); } catch { fail('activity-report-unreadable'); }
  if (report?.experimentStatus !== 'complete' || report?.finalHeldoutEvaluations !== 1 ||
      JSON.stringify(report.executedArms) !== JSON.stringify(['vad-all', 'sv', 'diarization'])) fail('activity-report-incomplete');
  const root = await securePrivateRoot(privateRoot);
  const artifactHashes = {};
  for (const name of artifactNames) artifactHashes[name] = sha256(await readFile(resolve(root, name)));
  if (!sameHashes(report.artifactHashes, artifactHashes)) fail('activity-cache-hash');
  const locator = await secureLocatorPath(locatorPath, true);
  const existing = await lstat(locator).catch(() => null);
  if (existing && (!existing.isFile() || existing.isSymbolicLink() || existing.nlink !== 1 || (existing.mode & 0o077))) fail('activity-locator-permissions');
  const body = { schema, reportSha256: sha256(reportBytes), artifactHashes, privateRoot: root };
  const temp = `${locator}.tmp-${process.pid}`;
  try {
    await writeFile(temp, JSON.stringify(body) + '\n', { flag: 'wx', mode: 0o600 });
    await rename(temp, locator);
  } finally { await unlink(temp).catch(() => {}); }
  return { ok: true, reportSha256: body.reportSha256, artifactHashes };
}

export async function resolveActivityEvidenceRoot({ reportPath, locatorPath = defaultLocatorPath() }) {
  const locator = await secureLocatorPath(locatorPath);
  await secureRegularFile(locator, 'activity-locator-permissions');
  let record;
  try { record = JSON.parse(await readFile(locator, 'utf8')); } catch { fail('activity-locator-unreadable'); }
  if (!record || record.schema !== schema || !isAbsolute(record.privateRoot) || !/^[a-f0-9]{64}$/.test(record.reportSha256)) fail('activity-locator-unreadable');
  const reportBytes = await readFile(resolve(reportPath)).catch(() => fail('activity-report-unreadable'));
  if (sha256(reportBytes) !== record.reportSha256) fail('activity-locator-report-mismatch');
  const root = await securePrivateRoot(record.privateRoot);
  const actual = {};
  for (const name of artifactNames) actual[name] = sha256(await readFile(resolve(root, name)));
  if (!sameHashes(record.artifactHashes, actual)) fail('activity-locator-cache-mismatch');
  let report;
  try { report = JSON.parse(reportBytes); } catch { fail('activity-report-unreadable'); }
  if (!sameHashes(report.artifactHashes, actual)) fail('activity-locator-cache-mismatch');
  return root;
}

export async function revokeActivityEvidenceRoot({ locatorPath = defaultLocatorPath() } = {}) {
  const locator = await secureLocatorPath(locatorPath);
  await secureRegularFile(locator, 'activity-locator-permissions');
  await unlink(locator);
  return { ok: true, revoked: true };
}
