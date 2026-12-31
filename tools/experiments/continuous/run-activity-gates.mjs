#!/usr/bin/env node
// Offline exploratory experiment. No production API, network client or media upload.
import { readFile, writeFile, lstat, realpath, rename, unlink, mkdir, copyFile } from 'node:fs/promises';
import { resolve, dirname, relative, isAbsolute } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { parseArgs } from 'node:util';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { auditPilot, checkPilotApproval, PROFILE } from './pilot-contract.mjs';
import { checkPolicyLock } from './check-policy-lock.mjs';
import { fail, sha256 } from './validate-manifest.mjs';
import { digest, ARMS, CONVENTIONS, assertLock, assertOrder, selectPolicy, applyPolicy, applyBaseline, annotateScores, summarizeScores } from './activity-policy.mjs';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
export const MODEL_IDENTITIES = Object.freeze({
  vad: { id: 'silero-vad-local-onnx', version: 'sha256:1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3', sha256: '1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3', languages: ['language-independent-vad'] },
  sv: { id: '3dspeaker-campplus-zh-en-16k-common-advanced', version: 'sha256:aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2', sha256: 'aa3cfc16963a10586a9393f5035d6d6b57e98d358b347f80c2a30bf4f00ceba2', languages: ['zh', 'en'] },
});
// Exact evidence pins, not registry-supplied approvals or runtime-license inheritance.
// CAM++ uses the task's explicitly approved publisher-declaration standard; this
// is not a claim that its model repository contains a standalone LICENSE file.
export const MODEL_GRANTS = Object.freeze({
  vad: { spdx: 'MIT', sha256: '2e63e9a38b6e8fc0c7bc37ce174caca1862870856c6daf5697cfb785e925520b',
    source: 'https://raw.githubusercontent.com/snakers4/silero-vad/bfdc0193023f121ea5b3cc7b176dbed570a68a59/LICENSE',
    upstreamRevision: 'bfdc0193023f121ea5b3cc7b176dbed570a68a59', conversionRevision: 'bfdc0193023f121ea5b3cc7b176dbed570a68a59' },
  sv: { spdx: 'Apache-2.0', sha256: 'c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4',
    source: 'https://raw.githubusercontent.com/modelscope/3D-Speaker/065629c313eaf1a01c65c640c46d77e61e9607b4/LICENSE',
    upstreamRevision: '8f015938038d619e4e94227f320c6c78e5321315',
    artifactRevision: '8be2a75c9ed7a590538b268e46fbb65e1aa9d208',
    conversionRevision: '0743f301363dec56491a490f6d6cbc9d67f9a3bf',
    evidenceKind: 'publisher-model-declaration+upstream-license+exact-conversion',
    reason: 'no-standalone-license-file', use: 'local-research-no-redistribution-no-commercial-no-publication',
    declaration: { modelId: 'iic/speech_campplus_sv_zh_en_16k-common_advanced',
      source: 'https://www.modelscope.cn/api/v1/models/iic/speech_campplus_sv_zh_en_16k-common_advanced',
      sha256: 'aa291d6795a220479d3291d531d58be6cf31342dcecc85df68a5ba59450fd134',
      license: 'Apache License 2.0', licenseName: '', licenseLink: '', lastUpdatedTime: 1719208861 } },
});
export const ARTIFACTS = ['invocation.json', 'calibration-inference.json', 'policy-lock.json', 'heldout-reservation.json', 'heldout-inference.json', 'heldout-scores.json', 'evaluation-receipt.json'];
const codeFiles = ['run-activity-gates.mjs', 'activity-policy.mjs', 'pilot-contract.mjs', 'pilot-metrics.mjs', 'metrics.mjs', 'check-policy-lock.mjs', 'validate-manifest.mjs'];
export const defaultPrivateOut = () => process.env.WESEP_PRIVATE_RESULTS || resolve(homedir(), '.local/share/wesep-continuous-private/activity-gate-calibration-20261231');
export const json = async (p, cause = 'activity-input') => { try { return JSON.parse(await readFile(p, 'utf8')); } catch { fail(cause); } };
const raw = async (p, cause) => { try { return await readFile(p); } catch { fail(cause); } };
const put = (p, v) => writeFile(p, JSON.stringify(v) + '\n', { flag: 'wx', mode: 0o600 });
export async function codeBindings() {
  return Object.fromEntries(await Promise.all(codeFiles.map(async name => [name, sha256(await readFile(new URL(name, import.meta.url)))])));
}
export async function admitPilotInputs({ specPath, manifestPath, strategyPath }) {
  const approval = await checkPilotApproval(specPath), audit = await auditPilot({ specPath, manifestPath });
  const frozen = await json(manifestPath);
  const bindings = { ...audit.bindings, conventions: digest(CONVENTIONS), models: digest(MODEL_IDENTITIES) };
  if (strategyPath) assertLock(await json(strategyPath, 'activity-lock-drift'), bindings);
  return { approval, audit, frozen, bindings };
}
export async function inspectModels(modelsPath) {
  const models = await json(modelsPath, 'activity-model');
  if (models?.schema !== 'activity-models@1' || models.diarization !== 'sv-window-clustering') fail('activity-model');
  const admitted = [], blocked = [];
  for (const key of ['vad', 'sv']) {
    try {
      const actual = models[key], expected = MODEL_IDENTITIES[key], grant = MODEL_GRANTS[key];
      if (!actual || actual.id !== expected.id || actual.version !== expected.version || actual.sha256 !== expected.sha256 ||
          digest(actual.languages) !== digest(expected.languages) || sha256(await raw(actual.path, 'activity-model')) !== expected.sha256) fail('activity-model');
      if (!grant || actual.license?.status !== 'verified' || actual.license.scope !== 'model-weights' ||
          actual.license.spdx !== grant.spdx || actual.license.sha256 !== grant.sha256 || actual.license.source !== grant.source ||
          actual.license.upstreamRevision !== grant.upstreamRevision || actual.license.conversionRevision !== grant.conversionRevision ||
          sha256(await raw(actual.license.path, 'activity-model-license-missing')) !== grant.sha256) fail(actual.license?.status === 'missing' ? 'activity-model-license-missing' : 'activity-model-license-unverified');
      if (key === 'sv') {
        for (const field of ['evidenceKind', 'artifactRevision', 'reason', 'use']) {
          if (actual.license[field] !== grant[field]) fail('activity-model-license-unverified');
        }
        const declaration = actual.license.declaration;
        if (!declaration || Object.entries(grant.declaration).some(([name, value]) => declaration[name] !== value) ||
            sha256(await raw(declaration.path, 'activity-model-license-missing')) !== grant.declaration.sha256) fail('activity-model-license-unverified');
        const publisher = await json(declaration.path, 'activity-model-license-unverified');
        if (publisher.Success !== true || publisher.Data?.License !== grant.declaration.license ||
            publisher.Data.LicenseLink !== '' || publisher.Data.LicenseName !== '' ||
            publisher.Data.Name !== grant.declaration.modelId.split('/')[1] || publisher.Data.LastUpdatedTime !== grant.declaration.lastUpdatedTime) fail('activity-model-license-unverified');
      }
      admitted.push(key);
    } catch (e) { blocked.push({ model: key, cause: e.causeCode || 'activity-model', affectedArms: key === 'vad' ? [...ARMS] : ['sv', 'diarization'] }); }
  }
  return { models, admitted, blocked };
}
export async function checkModels(modelsPath) {
  const result = await inspectModels(modelsPath);
  if (result.blocked.length) {
    const e = new Error('required model not admitted'); e.causeCode = result.blocked[0].cause;
    e.blocked = result.blocked; e.admittedModels = result.admitted; throw e;
  }
  return result.models;
}
const inside = (p, root) => { const r = relative(root, p); return !r || (!r.startsWith('..') && !isAbsolute(r)); };
export async function privateDirectory(dest, create = true) {
  const absolute = resolve(dest);
  const parent = await realpath(dirname(absolute));
  const info = await lstat(absolute).catch(e => { if (e.code !== 'ENOENT') throw e; return null; });
  const actual = info ? await realpath(absolute) : resolve(parent, absolute.split('/').at(-1));
  const git = spawnSync('git', ['-C', repo, 'worktree', 'list', '--porcelain', '-z'], { encoding: 'utf8' });
  if (git.status !== 0) fail('activity-private-location');
  for (const item of git.stdout.split('\0').filter(s => s.startsWith('worktree '))) {
    if (inside(actual, await realpath(item.slice(9)))) fail('activity-private-output-in-repo');
  }
  if (info && (!info.isDirectory() || info.isSymbolicLink() || (info.mode & 0o077))) fail('activity-private-permissions');
  if (!info && create) await mkdir(absolute, { mode: 0o700 });
  if (!info && !create) fail('activity-rebuild-missing');
  return absolute;
}

// The installed sherpa runtime performs actual Silero and CAM++ inference. Only local
// paths enter this isolated child; neither Python's cwd nor downloaded code is imported.
export const INFERENCE_PROGRAM = String.raw`
import sys,json,os,hashlib,wave,time,collections
os.environ['OMP_NUM_THREADS']='1'
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['MKL_NUM_THREADS']='1'
import numpy as np
import sherpa_onnx as so
p=json.load(sys.stdin); started=time.time_ns(); calls=0; hits=0
models=p['models']; cache=collections.OrderedDict()
def load(r):
    b=open(r['path'],'rb').read()
    if hashlib.sha256(b).hexdigest()!=r['sha256']: raise ValueError('input-byte-drift')
    with wave.open(r['path'],'rb') as f:
        if (f.getnchannels(),f.getframerate(),f.getsampwidth())!=(1,16000,2): raise ValueError('audio-format')
        x=np.frombuffer(f.readframes(f.getnframes()),dtype='<i2').astype(np.float32)/32768
    return x
cfg=so.VadModelConfig(); cfg.silero_vad.model=models['vad']['path']; cfg.sample_rate=16000
cfg.num_threads=1; cfg.provider='cpu'; cfg.silero_vad.threshold=0.5
cfg.silero_vad.min_silence_duration=0.1; cfg.silero_vad.min_speech_duration=0.1
cfg.silero_vad.max_speech_duration=600
sv=None
if p['withSv']:
    ec=so.SpeakerEmbeddingExtractorConfig(model=models['sv']['path'],num_threads=1,provider='cpu')
    sv=so.SpeakerEmbeddingExtractor(ec)
def emb(x,key):
    global calls,hits
    if key in cache:
        hits+=1; cache.move_to_end(key); return cache[key]
    stream=sv.create_stream(); stream.accept_waveform(16000,x); stream.input_finished()
    if not sv.is_ready(stream): raise ValueError('embedding-not-ready')
    a=np.asarray(sv.compute(stream),dtype=np.float64).reshape(-1)
    if len(a)!=192 or not np.isfinite(a).all() or np.linalg.norm(a)==0: raise ValueError('embedding-invalid')
    calls+=1; out=(a/np.linalg.norm(a)).tolist(); cache[key]=out
    if len(cache)>128: cache.popitem(last=False)
    return out
refs=p.get('references')
if refs is None:
    refs={'primaryId':'source-3','sensitivityId':'source-4'}
    if sv:
        for tag,r in p['enrollment'].items(): refs[tag]=emb(load(r),r['sha256'])
rows=[]; inputs=[]; vadCalls=0
for r in p['records']:
    x=load(r); detector=so.VoiceActivityDetector(cfg,buffer_size_in_seconds=max(60,len(x)/16000+1))
    for start in range(0,len(x),512):
        z=x[start:start+512]
        if len(z)<512: z=np.pad(z,(0,512-len(z)))
        detector.accept_waveform(z); vadCalls+=1
    detector.flush(); regions=[]
    while not detector.empty():
        s=detector.front; regions.append([s.start/16000,min(len(x),s.start+len(s.samples))/16000]); detector.pop()
    wins=[]
    for width in p['widths']:
        size=round(width*16000)
        for start in range(0,len(x),1600):
            end=min(start+1600,len(x)); active=any(a<end/16000 and b>start/16000 for a,b in regions)
            v=None
            if active and sv:
                z=x[start:min(start+size,len(x))]
                if len(z)<size: z=np.pad(z,(0,size-len(z)))
                v=emb(z,r['sha256']+':'+str(start)+':'+str(size))
            wins.append({'start':start/16000,'end':end/16000,'windowSeconds':width,'vad':active,'embedding':v})
    rows.append({'id':r['id'],'windows':wins,'vadRegions':regions})
    inputs.append({'id':r['id'],'sha256':r['sha256'],'durationSamples':len(x)})
print(json.dumps({'split':p['split'],'references':refs,'records':rows,'inference':{
    'runtime':'sherpa-onnx','runtimeVersion':so.__version__,'python':sys.executable,
    'provider':'cpu','threads':1,'startedNs':str(started),'finishedNs':str(time.time_ns()),
    'svCalls':calls,'vadCalls':vadCalls,'cacheHits':hits,'cacheLimit':128,'inputs':inputs,
    'modelSha256':{k:v['sha256'] for k,v in models.items() if k in ('vad','sv')},
    'programSha256':hashlib.sha256(p['program'].encode()).hexdigest()}},allow_nan=False))
`;
export function inferStage({ frozen, models, split, widths, references, withSv = true }) {
  const records = frozen.content.manifest.filter(r => r.split === split).map(r => ({ ...r, path: resolve(frozen.locations.assetRoot, r.asset) }));
  const enrollment = Object.fromEntries([['primary', 'source-3'], ['sensitivity', 'source-4']].map(([tag, id]) => {
    const r = frozen.content.manifest.find(v => v.id === `source-window-${id}`);
    return [tag, { ...r, path: resolve(frozen.locations.assetRoot, r.asset) }];
  }));
  const interpreter = models.python || '/data/home/yale/work/voice-vad-engines/venv/bin/python';
  const child = spawnSync(interpreter, ['-I', '-c', INFERENCE_PROGRAM], {
    cwd: '/', input: JSON.stringify({ models, records, enrollment, split, widths, references, withSv, program: INFERENCE_PROGRAM }),
    encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, timeout: 1800000,
    env: { ...process.env, OMP_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1', MKL_NUM_THREADS: '1' },
  });
  if (child.error || child.status !== 0) {
    // Detailed local diagnostic stays in the thrown object, never the public report.
    const e = new Error('local inference failed'); e.causeCode = 'activity-inference-runtime'; e.privateDiagnostic = child.stderr || child.error?.message; throw e;
  }
  let result; try { result = JSON.parse(child.stdout); } catch { fail('activity-inference-output'); }
  validateInference(result, frozen, split, widths, withSv);
  return result;
}
export function validateInference(rows, frozen, split, widths, withSv = true) {
  const expected = frozen.content.manifest.filter(r => r.split === split);
  if (rows?.split !== split || digest(rows.records?.map(r => r.id)) !== digest(expected.map(r => r.id)) ||
      rows.inference?.runtime !== 'sherpa-onnx' || rows.inference.provider !== 'cpu' || rows.inference.threads !== 1 ||
      rows.inference.programSha256 !== sha256(INFERENCE_PROGRAM) || rows.inference.vadCalls < 1 ||
      (withSv && rows.inference.svCalls < 1) || rows.inference.cacheLimit !== CONVENTIONS.cacheEntries ||
      digest(rows.inference.modelSha256) !== digest(Object.fromEntries(Object.entries(MODEL_IDENTITIES).map(([k,v]) => [k,v.sha256]))) ||
      digest(rows.inference.inputs) !== digest(expected.map(r => ({ id:r.id, sha256:r.sha256, durationSamples:r.durationSamples })))) fail('activity-inference-receipt');
  if (rows.references.primaryId !== 'source-3' || rows.references.sensitivityId !== 'source-4') fail('activity-reference');
  const embedding = v => Array.isArray(v) && v.length === 192 && v.every(Number.isFinite) && Math.abs(v.reduce((n,x)=>n+x*x,0)-1)<1e-5;
  if (withSv && (!embedding(rows.references.primary) || !embedding(rows.references.sensitivity))) fail('activity-embedding');
  for (let i=0;i<expected.length;i++) {
    const row=rows.records[i], r=expected[i], count=Math.ceil(r.durationSamples/1600);
    if (row.windows.length !== count*widths.length) fail('activity-score-scope');
    for (const width of widths) {
      const wins=row.windows.filter(w=>w.windowSeconds===width);
      if(wins.length!==count) fail('activity-score-scope');
      for(let j=0;j<count;j++) {
        const w=wins[j], vad=row.vadRegions.some(([a,b])=>a<w.end&&b>w.start);
        if(w.start!==j/10 || w.end!==Math.min((j+1)*1600,r.durationSamples)/16000 || typeof w.vad!=='boolean' || w.vad!==vad ||
            (w.vad&&withSv ? !embedding(w.embedding) : w.embedding!==null)) fail('activity-scores');
      }
    }
  }
}
export async function artifactHashes(privateOut) {
  return Object.fromEntries(await Promise.all(ARTIFACTS.map(async name=>[name,sha256(await raw(resolve(privateOut,name),'activity-rebuild-missing'))])));
}
export function completeReport({ invocation, scores, receipt, lock, hashes, mode = 'execution' }) {
  const result=summarizeScores(scores.primary, invocation.budgets);
  const sensitivity=summarizeScores(scores.sensitivity, invocation.budgets);
  return { schema:'wesep-continuous/activity-gate-evaluation@2', profile:PROFILE, experimentStatus:'complete',
    pilotDecision:result.pilotDecision, inferentialStatus:'insufficient_evidence', deploymentGo:false,
    admitted:true,corpusAdmitted:true,scoringStarted:true,finalHeldoutEvaluations:1,requiredArms:ARMS,executedArms:ARMS,
    bindings:invocation.bindings, assets:MODEL_IDENTITIES, licenseEvidenceStandards:{sv:MODEL_GRANTS.sv}, policySha256:lock.policySha256,lockSha256:digest(lock),
    artifactHashes:hashes, stable:{result,sensitivity,support:invocation.support,conventions:CONVENTIONS,
      referenceSelection:CONVENTIONS.reference,fixedHeldout:true,untouchedBlindtest:false,
      limitations:invocation.limitations}, stableSha256:digest({result,sensitivity,support:invocation.support,conventions:CONVENTIONS,
        referenceSelection:CONVENTIONS.reference,fixedHeldout:true,untouchedBlindtest:false,limitations:invocation.limitations}),
    execution:{mode,finalHeldoutEvaluations:receipt.finalHeldoutEvaluations,inferenceInvocations:2}, exitCode:0 };
}
export async function execute(options) {
  const admitted=await admitPilotInputs(options), inspected=await inspectModels(options.modelsPath);
  const dest=await privateDirectory(options.privateOut);
  if (await lstat(resolve(dest,'invocation.json')).catch(()=>null)) fail('activity-run-exists');
  if (await lstat(resolve(dest,'partial-invocation.json')).catch(()=>null)) {
    // Preserve the exposed baseline heldout and its original reservation. A baseline
    // lock with no selected SV payload cannot be relabelled as an earlier common
    // three-arm lock. Any linked-lock continuation needs an explicit task decision.
    const priorLock = await json(resolve(dest, 'partial-vad-lock.json'), 'activity-continuation-lock-incomplete');
    if (priorLock.schema !== 'activity-lock@1' || !priorLock.payload || !priorLock.calibrationSha256) fail('activity-continuation-lock-incomplete');
    fail('activity-run-exists');
  }
  const { approval,audit,frozen,bindings }=admitted, { models }=inspected;
  if(inspected.blocked.length) {
    // Independent VAD baseline continues once; a persistent invocation/reservation
    // prevents repeating heldout inference after partial success or a crash.
    let executedArms=[], partial=null;
    if(inspected.admitted.includes('vad')) {
      await put(resolve(dest,'partial-invocation.json'),{bindings,options,code:await codeBindings(),createdAt:Date.now()});
      const cal=inferStage({frozen,models,split:'calibration',widths:[.5],withSv:false});
      await put(resolve(dest,'partial-calibration-inference.json'),cal);
      const lock={bindings,policy:{windowSeconds:.5,threshold:0,hysteresis:0,hangoverSeconds:0},conventions:CONVENTIONS,createdAt:Date.now()};
      await put(resolve(dest,'partial-vad-lock.json'),lock);
      await put(resolve(dest,'partial-heldout-reservation.json'),{lockSha256:digest(lock),createdAt:Date.now()});
      const held=inferStage({frozen,models,split:'heldout',widths:[.5],withSv:false,references:cal.references});
      await put(resolve(dest,'partial-heldout-inference.json'),held);
      const rows=annotateScores(applyBaseline(held,frozen),frozen);
      partial={executedArm:'vad-all',result:summarizeScores(rows,approval.contract.budgets,['vad-all']),
        requiredExperimentComplete:false,baselineHeldoutEvaluations:1,svCalls:0,
        inferenceProgramSha256:sha256(INFERENCE_PROGRAM),
        calibrationInferenceSha256:sha256(await readFile(resolve(dest,'partial-calibration-inference.json'))),
        heldoutInferenceSha256:sha256(await readFile(resolve(dest,'partial-heldout-inference.json'))),
        policyLockSha256:digest(lock),support:audit.support,limitations:audit.limitations};
      await put(resolve(dest,'partial-vad-result.json'),{rows,summary:partial});
      partial={...partial,scoreFileSha256:sha256(await readFile(resolve(dest,'partial-vad-result.json')))};
      executedArms=['vad-all'];
    }
    const e=new Error('required model unavailable');e.causeCode=inspected.blocked[0].cause;e.blocked=inspected.blocked;e.executedArms=executedArms;e.partial=partial;throw e;
  }
  const invocation={schema:'activity-invocation@1',bindings,code:await codeBindings(),modelRegistrySha256:sha256(await readFile(options.modelsPath)),
    options,budgets:approval.contract.budgets,support:audit.support,limitations:audit.limitations,createdAt:Date.now()};
  await put(resolve(dest,'invocation.json'),invocation);
  // Preserve weight grants before the temporary resource directories can be reaped.
  for(const key of ['vad','sv']) await copyFile(models[key].license.path,resolve(dest,`${key}-weight-LICENSE`));
  const calibration=inferStage({frozen,models,split:'calibration',widths:CONVENTIONS.windowsSeconds});
  await put(resolve(dest,'calibration-inference.json'),calibration);
  const selected=selectPolicy(calibration,frozen);
  const payload={...selected,referenceSelection:CONVENTIONS.reference};
  const lock={schema:'activity-lock@1',bindings,conventions:CONVENTIONS,payload,policySha256:digest(payload),createdAt:Date.now(),calibrationSha256:sha256(await readFile(resolve(dest,'calibration-inference.json')))};
  assertLock(lock,bindings);await put(resolve(dest,'policy-lock.json'),lock);
  // Exclusive persistent reservation precedes the first heldout model call. No automatic
  // retry/fallback exists after a crash or a completed final evaluation.
  const reservation={lockSha256:digest(lock),createdAt:Date.now(),finalHeldoutEvaluations:1};
  await put(resolve(dest,'heldout-reservation.json'),reservation);
  assertLock(await json(resolve(dest,'policy-lock.json')),bindings);
  const heldout=inferStage({frozen,models,split:'heldout',widths:[selected.policy.windowSeconds],references:calibration.references});
  await put(resolve(dest,'heldout-inference.json'),heldout);
  const scores={schema:'activity-scored@1',lockSha256:digest(lock),
    primary:annotateScores(applyPolicy(heldout,frozen,selected.policy),frozen),
    sensitivity:annotateScores(applyPolicy(heldout,frozen,selected.policy,true),frozen)};
  await put(resolve(dest,'heldout-scores.json'),scores);
  const receipt={schema:'activity-evaluation-receipt@1',lockSha256:digest(lock),finalHeldoutEvaluations:1,tunedOn:'calibration',referenceSelection:CONVENTIONS.reference,
    events:['admitted','calibration-scored','policy-locked','heldout-lock-checked','heldout-scored-once'],
    chronology:{admitted:invocation.createdAt,calibrationFinishedNs:calibration.inference.finishedNs,locked:lock.createdAt,
      heldoutReserved:reservation.createdAt,heldoutStartedNs:heldout.inference.startedNs,heldoutFinishedNs:heldout.inference.finishedNs,scored:Date.now()},
    inferenceProgramSha256:sha256(INFERENCE_PROGRAM),inferenceInvocations:2,executedArms:ARMS,
    heldoutInferenceSha256:sha256(await readFile(resolve(dest,'heldout-inference.json'))),scoresSha256:sha256(await readFile(resolve(dest,'heldout-scores.json')))};
  assertOrder(receipt,lock);await put(resolve(dest,'evaluation-receipt.json'),receipt);
  const report=completeReport({invocation,scores,receipt,lock,hashes:await artifactHashes(dest)});assertPublicReport(report);return report;
}
export async function validateStoredRun(options) {
  const dest=await privateDirectory(options.privateOut,false);
  const invocation=await json(resolve(dest,'invocation.json'),'activity-rebuild-missing');
  const admitted=await admitPilotInputs(options);
  if(digest(invocation.bindings)!==digest(admitted.bindings) || digest(invocation.code)!==digest(await codeBindings()) ||
    invocation.modelRegistrySha256!==sha256(await raw(options.modelsPath,'activity-model'))) fail('activity-lock-drift');
  await checkModels(options.modelsPath);
  const lock=await json(resolve(dest,'policy-lock.json'),'activity-rebuild-missing');assertLock(lock,admitted.bindings);
  const receipt=await json(resolve(dest,'evaluation-receipt.json'),'activity-rebuild-missing');assertOrder(receipt,lock);
  const scores=await json(resolve(dest,'heldout-scores.json'),'activity-rebuild-missing');
  if(receipt.scoresSha256!==sha256(await readFile(resolve(dest,'heldout-scores.json'))) || scores.lockSha256!==digest(lock) ||
      receipt.heldoutInferenceSha256!==sha256(await raw(resolve(dest,'heldout-inference.json'),'activity-rebuild-missing'))) fail('activity-rebuild-drift');
  return {dest,invocation,admitted,lock,receipt,scores};
}
export async function rebuild(options) {
  const stored=await validateStoredRun(options);
  // No inferStage, selectPolicy or applyPolicy: only aggregate already-scored cache rows.
  return completeReport({...stored,hashes:await artifactHashes(stored.dest),mode:'cache-rebuild'});
}
export function refusalReport(cause,corpusAdmitted=false,blocked=[],executedArms=[],partial=null) {
  return {schema:'wesep-continuous/activity-gate-evaluation@2',profile:PROFILE,experimentStatus:'not_evaluable',pilotDecision:'not_evaluated',inferentialStatus:'not_evaluated',deploymentGo:false,
    admitted:false,corpusAdmitted,scoringStarted:executedArms.length>0,finalHeldoutEvaluations:0,requiredArms:ARMS,executedArms,cause,
    assets:MODEL_IDENTITIES,licenseEvidenceStandards:{sv:MODEL_GRANTS.sv},blocked,partial,limitations:['incomplete-required-arms-not-a-quality-no-go'],exitCode:1};
}
// Closed recursive schemas: a blacklist cannot protect newly named nested payloads.
const publicError = () => fail('activity-public-payload');
function publicShape(value, schema) {
  if (typeof schema === 'function') { if (!schema(value)) publicError(); return; }
  if (schema === null || typeof schema !== 'object') { if (value !== schema) publicError(); return; }
  if (!value || typeof value !== 'object' || Array.isArray(value) !== Array.isArray(schema) ||
      digest(Object.keys(value).sort()) !== digest(Object.keys(schema).sort())) publicError();
  for (const key of Object.keys(schema)) publicShape(value[key], schema[key]);
}
const publicNumber = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const publicNullableNumber = v => v === null || publicNumber(v);
const publicCount = v => Number.isSafeInteger(v) && v >= 0;
const publicHash = v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v);
const publicGroup = v => typeof v === 'string' && /^[a-f0-9]{16}$/.test(v);
const publicDecision = v => v === 'go' || v === 'no_go';
const publicArray = schema => values => {
  if (!Array.isArray(values)) return false;
  for (const value of values) publicShape(value, schema);
  return true;
};
const publicLimits = ['natural-environment-unverified','natural-overlap-unverified','coarse-tool-assisted-activity-not-frame-truth',
  'small-source-support-no-population-inference','no-calibration-interferer-or-overlap-support',
  'auxiliary-dataset-identity-distinctness-is-explicit-assumption','prior-source-processing-unverified'];
function publicSupportSchema() {
  const split = Object.fromEntries(['sourceSeconds','naturalPlaybackSeconds','syntheticPlaybackSeconds',
    'targetToolActivePlaybackSeconds','nonTargetToolActivePlaybackSeconds','unknownPlaybackSeconds'].map(k => [k, publicNumber]));
  return { sourceCount:publicCount,knownSourceComponents:publicCount,sourceSeconds:publicNumber,playbackSeconds:publicNumber,
    splitCounts:{enrollment:publicCount,calibration:publicCount,heldout:publicCount},
    sceneCounts:Object.fromEntries(['silence','environment','P0','P1','P2','P3','P4','return'].map(k => [k,{natural:publicCount,synthetic:publicCount}])),
    bySplit:{enrollment:split,calibration:split,heldout:split},fixedHeldout:true,untouchedBlindtest:false };
}
function publicSummarySchema(arms) {
  // Derive the fixed metric key set from the shared pure metric producer. Arrays
  // with variable length have explicit element schemas, never arbitrary objects.
  const budgets = Object.fromEntries(['maxFalseKeepSecondsPerNonTargetActiveMinute','maxFalseKeepEventsPerListeningHour',
    'minTargetDurationRecallOverall','minTargetOnlyP0DurationRecall','minOverlapP3DurationRecall',
    'maxOnsetCutP95Seconds','maxOffsetCutP95Seconds'].map(k => [k,0]));
  const empty = summarizeScores([],budgets,arms).overall[arms[0]];
  const metric = Object.fromEntries(Object.entries(empty.metrics).map(([k,v]) => [k,
    ['conventions','units','version'].includes(k) ? v : k === 'wrongPersonEvents' ? publicArray({
      caseId:v => typeof v === 'string' && /^case-[1-9][0-9]*$/.test(v), severity:'severe',falseKeepSeconds:publicNumber })
      : v !== null && typeof v === 'object' ? Object.fromEntries(Object.keys(v).map(n => [n,k === 'counts' ? publicCount : publicNullableNumber]))
      : publicNullableNumber]));
  const arm = {...empty, metrics:metric, budgetReadings:publicArray({
    metric:v => empty.budgetReadings.some(b => b.metric === v),limit:publicNumber,direction:v => ['max','min'].includes(v),
    value:publicNullableNumber,passed:v => v === null || typeof v === 'boolean' }),
    rejectionRate:publicNullableNumber,returnSupport:publicCount,returnMisses:publicCount,
    returnDelaySeconds:publicArray(publicNullableNumber),offlineAvailabilityDelaySeconds:publicNullableNumber};
  const map = Object.fromEntries(arms.map(a => [a,arm]));
  const maybeMap = v => { if (v !== null) publicShape(v,map); return true; };
  return {overall:map,strata:publicArray({scene:v => ['silence','environment','P0','P1','P2','P3','P4','return'].includes(v),
      family:v => ['natural','synthetic'].includes(v),recordSupport:publicCount,status:v => ['evaluated','unverified'].includes(v),result:maybeMap}),
    snr:publicArray({snrDb:v => [-5,0,5,10].includes(v),recordSupport:publicCount,result:maybeMap}),
    sourceGroups:publicArray({groupId:publicGroup,recordSupport:publicCount,result:map}),
    worstSourceGroup:Object.fromEntries(arms.map(a => [a,{minTargetRecall:v => v === null || publicGroup(v),maxFalseKeepRate:v => v === null || publicGroup(v)}])),
    armDecisions:Object.fromEntries(arms.map(a => [a,publicDecision])),pilotDecision:publicDecision};
}
export function assertPublicReport(value) {
  const base = {schema:'wesep-continuous/activity-gate-evaluation@2',profile:PROFILE,deploymentGo:false,requiredArms:ARMS,assets:MODEL_IDENTITIES,licenseEvidenceStandards:{sv:MODEL_GRANTS.sv}};
  if(value?.experimentStatus === 'complete') {
    const stable = {result:publicSummarySchema(ARMS),sensitivity:publicSummarySchema(ARMS),support:publicSupportSchema(),
      conventions:CONVENTIONS,referenceSelection:CONVENTIONS.reference,fixedHeldout:true,untouchedBlindtest:false,limitations:publicLimits};
    publicShape(value,{...base,experimentStatus:'complete',pilotDecision:publicDecision,inferentialStatus:'insufficient_evidence',
      admitted:true,corpusAdmitted:true,scoringStarted:true,finalHeldoutEvaluations:1,executedArms:ARMS,
      bindings:Object.fromEntries(['content','manifest','labels','recipe','selection','sourceGroup','approval','contract','conventions','models'].map(k => [k,publicHash])),
      policySha256:publicHash,lockSha256:publicHash,artifactHashes:Object.fromEntries(ARTIFACTS.map(k => [k,publicHash])),
      stable,stableSha256:publicHash,execution:{mode:v => ['execution','cache-rebuild'].includes(v),finalHeldoutEvaluations:1,inferenceInvocations:2},exitCode:0});
    if(value.stableSha256 !== digest(value.stable)) publicError();
  } else {
    const partial = value?.partial === null ? null : {executedArm:'vad-all',result:publicSummarySchema(['vad-all']),
      requiredExperimentComplete:false,baselineHeldoutEvaluations:1,svCalls:0,inferenceProgramSha256:publicHash,
      calibrationInferenceSha256:publicHash,heldoutInferenceSha256:publicHash,policyLockSha256:publicHash,
      support:publicSupportSchema(),limitations:publicLimits,scoreFileSha256:publicHash};
    publicShape(value,{...base,experimentStatus:'not_evaluable',pilotDecision:'not_evaluated',inferentialStatus:'not_evaluated',
      admitted:false,corpusAdmitted:v => typeof v === 'boolean',scoringStarted:partial !== null,finalHeldoutEvaluations:0,
      executedArms:partial === null ? [] : ['vad-all'],cause:v => typeof v === 'string' && /^(activity|pilot|policy)-[a-z-]+$/.test(v),
      blocked:publicArray({model:v => ['vad','sv'].includes(v),cause:v => /^activity-[a-z-]+$/.test(v),affectedArms:publicArray(v => ARMS.includes(v))}),
      partial,limitations:['incomplete-required-arms-not-a-quality-no-go'],exitCode:1});
  }
}
async function publicDestination(out) {
  const expected=resolve(repo,'evidence/continuous/activity-gate-evaluation.json');
  if(resolve(out)!==expected || resolve(await realpath(dirname(out)),'activity-gate-evaluation.json')!==expected)fail('activity-public-output-location');
  const info=await lstat(out).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
  if(info&&(!info.isFile()||info.isSymbolicLink()||info.nlink!==1))fail('activity-output-alias');
}
async function publish(out,report) {
  if(!out)return;await publicDestination(out);assertPublicReport(report);
  const temp=resolve(dirname(out),`.activity-${randomUUID()}.tmp`);
  try{await writeFile(temp,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});await rename(temp,out);}finally{await unlink(temp).catch(()=>{});}
}
export async function main(args=process.argv.slice(2)) {
  let values,corpusAdmitted=false;
  try {
    try{values=parseArgs({args,strict:true,options:{profile:{type:'string',default:'legacy-strict'},'pilot-contract':{type:'string'},manifest:{type:'string'},models:{type:'string'},policy:{type:'string'},trust:{type:'string'},strategy:{type:'string'},'private-out':{type:'string'},out:{type:'string'},rebuild:{type:'boolean'},'admission-only':{type:'boolean'}}}).values;}catch{fail('activity-arguments');}
    if(values.profile==='legacy-strict'){
      if(!values.policy)fail('policy-unreadable');await checkPolicyLock({policyPath:resolve(values.policy),trustPath:values.trust});fail('activity-legacy-scoring-unimplemented');
    }
    if(values.profile!==PROFILE||!values['pilot-contract']||!values.manifest||!values.models||!values['private-out'])fail('activity-arguments');
    if(values.out)await publicDestination(values.out);
    const options={specPath:resolve(values['pilot-contract']),manifestPath:resolve(values.manifest),modelsPath:resolve(values.models),privateOut:resolve(values['private-out']),strategyPath:values.strategy&&resolve(values.strategy)};
    await admitPilotInputs(options);corpusAdmitted=true;
    if(values['admission-only']){
      await checkModels(options.modelsPath);
      process.stdout.write(JSON.stringify({admitted:true,corpusAdmitted:true,scoringStarted:false,exitCode:0})+'\n');return 0;
    }
    const report=await(values.rebuild?rebuild(options):execute(options));
    await publish(values.out,report);process.stdout.write(JSON.stringify(report,null,2)+'\n');return 0;
  } catch(error) {
    const candidate=error.causeCode,cause=typeof candidate==='string'&&/^(activity|pilot|policy)-[a-z-]+$/.test(candidate)?candidate:'activity-input';
    const report=refusalReport(cause,corpusAdmitted,error.blocked||[],error.executedArms||[],error.partial||null);assertPublicReport(report);
    if(error.privateDiagnostic&&values?.['private-out']){
      try{const dest=await privateDirectory(values['private-out']);await put(resolve(dest,`runtime-error-${randomUUID()}.json`),{cause,diagnostic:error.privateDiagnostic});}catch{}
    }
    await publish(values?.out,report).catch(()=>{});process.stderr.write(`CAUSE=${cause}\n`);process.stdout.write(JSON.stringify(report,null,2)+'\n');return 1;
  }
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main();
