#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs, isDeepStrictEqual } from 'node:util';
import { diagnose, assertPublic } from './diagnose-offline.mjs';
import { fail } from './real-detectors.mjs';
const ROOT=fileURLToPath(new URL('../../../',import.meta.url));
export async function check({reportPath,privateOut}){const report=JSON.parse(await readFile(reportPath,'utf8'));assertPublic(report);const actual=await diagnose({privateOut,out:reportPath,dryRun:true});if(!isDeepStrictEqual(actual,report))fail('offline-report-drift');return {ok:true,overlapRecall:actual.measurements.overlap.p3.recall,svCurvePoints:actual.measurements.svGate.byArm.B2.curve.length};}
export async function main(args=process.argv.slice(2)){try{const{values:v}=parseArgs({args,strict:true,options:{report:{type:'string'},private:{type:'string'}}});if(!v.report||!v.private)fail('arguments');const r=await check({reportPath:resolve(v.report),privateOut:resolve(v.private)});process.stdout.write(JSON.stringify(r)+'\n');return 0;}catch(e){process.stderr.write(`CAUSE=${e.causeCode||'cascade-offline-checker'}\n`);return 1;}}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))process.exitCode=await main();
