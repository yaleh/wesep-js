#!/usr/bin/env node
// Independent cache-to-report verification; never invokes a model or writes scores.
import { readFile, lstat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { fail, sha256 } from './validate-manifest.mjs';
import { ARMS, CONVENTIONS, digest, selectPolicy, assertLock, assertOrder, applyPolicy, annotateScores } from './activity-policy.mjs';
import { ARTIFACTS, json, defaultPrivateOut, privateDirectory, artifactHashes, codeBindings, admitPilotInputs,
  checkModels, validateInference, completeReport, assertPublicReport, INFERENCE_PROGRAM } from './run-activity-gates.mjs';
import { registerActivityEvidenceRoot, resolveActivityEvidenceRoot, revokeActivityEvidenceRoot } from './activity-evidence-root.mjs';

const same = (a,b,cause) => { if(digest(a)!==digest(b))fail(cause); };
const fileSha = async p => sha256(await readFile(p));
export async function checkActivityGates({ reportPath, privateOut = defaultPrivateOut() }) {
  const report=await json(reportPath,'activity-report-unreadable');
  // Refusal-only output is not a quality no_go and cannot pass this checker.
  if(report?.experimentStatus!=='complete'||report.admitted!==true||report.scoringStarted!==true||
    report.finalHeldoutEvaluations!==1||digest(report.executedArms)!==digest(ARMS))fail('activity-report-incomplete');
  assertPublicReport(report);
  const dest=await privateDirectory(privateOut,false);
  for(const name of ARTIFACTS){
    const info=await lstat(resolve(dest,name)).catch(()=>null);
    if(!info||!info.isFile()||info.isSymbolicLink()||info.nlink!==1||(info.mode&0o077))fail('activity-cache-permissions');
  }
  same(report.artifactHashes,await artifactHashes(dest),'activity-cache-hash');
  const invocation=await json(resolve(dest,'invocation.json'));
  if(invocation.schema!=='activity-invocation@1')fail('activity-invocation');
  same(invocation.code,await codeBindings(),'activity-code-drift');
  const admitted=await admitPilotInputs(invocation.options);
  same(invocation.bindings,admitted.bindings,'activity-lock-drift');
  same(report.bindings,admitted.bindings,'activity-lock-drift');
  same(invocation.budgets,admitted.approval.contract.budgets,'activity-budget');
  same(invocation.support,admitted.audit.support,'activity-support');
  same(invocation.limitations,admitted.audit.limitations,'activity-support');
  if(invocation.modelRegistrySha256!==await fileSha(invocation.options.modelsPath))fail('activity-model');
  await checkModels(invocation.options.modelsPath);
  const calibration=await json(resolve(dest,'calibration-inference.json'));
  const lock=await json(resolve(dest,'policy-lock.json'));
  const reservation=await json(resolve(dest,'heldout-reservation.json'));
  const heldout=await json(resolve(dest,'heldout-inference.json'));
  const scores=await json(resolve(dest,'heldout-scores.json'));
  const receipt=await json(resolve(dest,'evaluation-receipt.json'));
  assertLock(lock,admitted.bindings);assertOrder(receipt,lock);
  if(lock.calibrationSha256!==await fileSha(resolve(dest,'calibration-inference.json'))||
      reservation.lockSha256!==digest(lock)||reservation.finalHeldoutEvaluations!==1||
      scores.lockSha256!==digest(lock)||receipt.inferenceInvocations!==2||
      receipt.inferenceProgramSha256!==sha256(INFERENCE_PROGRAM)||
      receipt.scoresSha256!==await fileSha(resolve(dest,'heldout-scores.json'))||
      receipt.heldoutInferenceSha256!==await fileSha(resolve(dest,'heldout-inference.json')))fail('activity-evaluation-binding');
  validateInference(calibration,admitted.frozen,'calibration',CONVENTIONS.windowsSeconds);
  validateInference(heldout,admitted.frozen,'heldout',[lock.payload.policy.windowSeconds]);
  same(heldout.references,calibration.references,'activity-reference');
  // Recompute calibration grid and clustering/target match from recorded raw embeddings;
  // not merely nonempty cluster fields or caller-asserted execution booleans.
  const selected=selectPolicy(calibration,admitted.frozen);
  same(lock.payload,{...selected,referenceSelection:CONVENTIONS.reference},'activity-calibration-drift');
  const expectedScores={schema:'activity-scored@1',lockSha256:digest(lock),
    primary:annotateScores(applyPolicy(heldout,admitted.frozen,selected.policy),admitted.frozen),
    sensitivity:annotateScores(applyPolicy(heldout,admitted.frozen,selected.policy,true),admitted.frozen)};
  same(scores,expectedScores,'activity-scores-drift');
  for(const row of scores.primary){
    const clusters=row.arms.diarization.clustering;
    if(!clusters||!Array.isArray(clusters.assignments)||!Array.isArray(clusters.clusters)||
      (row.arms['vad-all'].metrics.support.keptSeconds>0&&clusters.clusters.length===0))fail('activity-clustering-missing');
  }
  const c=receipt.chronology;
  const safe=n=>typeof n==='number'&&Number.isSafeInteger(n)&&n>0;
  const ns=n=>typeof n==='string'&&/^\d+$/.test(n);
  if(!c||![c.admitted,c.locked,c.heldoutReserved,c.scored,invocation.createdAt,lock.createdAt,reservation.createdAt].every(safe)||
    ![c.calibrationFinishedNs,c.heldoutStartedNs,c.heldoutFinishedNs,calibration.inference.startedNs].every(ns))fail('activity-evaluation-order');
  if(c.admitted!==invocation.createdAt||c.locked!==lock.createdAt||c.heldoutReserved!==reservation.createdAt||
    c.calibrationFinishedNs!==calibration.inference.finishedNs||c.heldoutStartedNs!==heldout.inference.startedNs||c.heldoutFinishedNs!==heldout.inference.finishedNs||
    BigInt(c.admitted)*1000000n>BigInt(calibration.inference.startedNs)||
    BigInt(calibration.inference.startedNs)>BigInt(c.calibrationFinishedNs)||
    BigInt(c.calibrationFinishedNs)>BigInt(c.locked)*1000000n+999999n||
    c.locked>c.heldoutReserved||BigInt(c.heldoutReserved)*1000000n>BigInt(c.heldoutStartedNs)||
    BigInt(c.heldoutStartedNs)>BigInt(c.heldoutFinishedNs)||BigInt(c.heldoutFinishedNs)>BigInt(c.scored)*1000000n+999999n)fail('activity-evaluation-order');
  const rebuilt=completeReport({invocation,scores,receipt,lock,hashes:await artifactHashes(dest),mode:report.execution.mode});
  same(report,rebuilt,'activity-report-drift');
  return {ok:true,experimentStatus:'complete',pilotDecision:report.pilotDecision,executedArms:ARMS,
    finalHeldoutEvaluations:1,stableSha256:report.stableSha256,mode:report.execution.mode};
}
export async function main(args=process.argv.slice(2)) {
  try{
    const {values}=parseArgs({args,strict:true,options:{report:{type:'string'},'private-out':{type:'string'},'register-private-root':{type:'string'},'revoke-private-root':{type:'boolean'},locator:{type:'string'}}});
    if(!values.report || ['private-out','register-private-root','locator'].some(key => values[key] !== undefined && !values[key].trim()))fail('activity-arguments');
    const reportPath=resolve(values.report), locatorPath=values.locator&&resolve(values.locator);
    if(values['register-private-root']){
      const registration=await registerActivityEvidenceRoot({reportPath,privateRoot:resolve(values['register-private-root']),locatorPath});
      process.stdout.write(JSON.stringify(registration)+'\n');return 0;
    }
    if(values['revoke-private-root']){
      const result=await revokeActivityEvidenceRoot({locatorPath});process.stdout.write(JSON.stringify(result)+'\n');return 0;
    }
    const override=values['private-out'] ?? process.env.WESEP_PRIVATE_RESULTS;
    if(override !== undefined && !override.trim())fail('activity-arguments');
    const privateOut=override !== undefined?resolve(override):await resolveActivityEvidenceRoot({reportPath,locatorPath});
    const result=await checkActivityGates({reportPath,privateOut});
    process.stdout.write(JSON.stringify(result)+'\n');return 0;
  }catch(e){process.stderr.write(`CAUSE=${e.causeCode||'activity-checker-input'}\n`);return 1;}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main();
