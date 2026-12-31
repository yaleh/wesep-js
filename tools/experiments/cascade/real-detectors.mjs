// Offline detector adapters. Routing accepts predictions, never corpus truth or oracle masks.
import { spawnSync } from 'node:child_process';
import { clusterWindows, gateWindows, referenceScore, digest } from '../continuous/activity-policy.mjs';
export { digest };
export const fail = name => { throw Object.assign(new Error(`CAUSE=cascade-${name}`), { causeCode: `cascade-${name}` }); };
export const SEGMENTATION = Object.freeze({ id: 'k2-fsa/pyannote-segmentation-3.0-onnx',
  sha256: '220ad67ca923bef2fa91f2390c786097bf305bceb5e261d4af67b38e938e1079',
  archiveSha256: '24615ee884c897d9d2ba09bb4d30da6bb1b15e685065962db5b02e76e4996488',
  licenseSha256: '14d7016ad68e7394d6e6b78d96cc2ae431c905287b89674cfdf021e79e62b8ba',
  conversionSha256: '21df426fc6ca2ad54b5c9e114729990e0a669d602ea4e052f38287f99d32c0b0',
  source: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2',
  upstream: 'https://huggingface.co/pyannote/segmentation-3.0', codeLicense: 'Apache-2.0 (sherpa-onnx); MIT (pyannote)',
  weightsLicense: 'MIT; bundled upstream CNRS LICENSE in exact official converted-model release',
  nativeSampleRate: 16000, windowSamples: 160000, receptiveField: 991, hopSamples: 270, classes: 7 });
export const CONVENTIONS = Object.freeze({ version: 'real-cascade-route@1', sampleRate: 16000, blockSamples: 32000,
  overlap: 'actual independent seven-class powerset argmax; classes 4,5,6=two speakers; 1,2,3=one; 0=silence',
  alignment: 'nonoverlapping 10s input chunks; nearest receptive-field center; unobserved edges unknown; no GT fitting',
  segmentation: SEGMENTATION, unknownBufferSamples: 24000, unknown: 'bounded offline buffer then reject to zero; never replay or mixture fallback',
  routing: 'B0=all Silero VAD to WeSep; B1=CAM++ SV gate to WeSep; B2=anonymous cosine clusters then enrollment match, solo exact input, overlap to WeSep, other mute',
  selection: 'upstream calibration-selected activity policy; fixed default overlap decoding, no threshold search or heldout selection',
  references: 'source-3 primary; source-3 plus prespecified source-4 sensitivity, never heldout-selected',
  threads: 1, delaySamples: 0, output: 'float32 WAV canonical; PCM16 peak-gain listening copy scored NEVER',
  context: '2s fixed timeline TSE blocks, right zero padding trimmed; no concatenation/crosscorrelation/crop fitting' });
export const INFERENCE_PROGRAM = String.raw`
import os,sys,json,time,hashlib,wave
os.environ['OMP_NUM_THREADS']='1'
os.environ['MKL_NUM_THREADS']='1'
os.environ['OPENBLAS_NUM_THREADS']='1'
import numpy as np
import onnxruntime as ort
p=json.load(sys.stdin)
if hashlib.sha256(open(p['model'],'rb').read()).hexdigest()!=p['modelSha256']: raise ValueError('model-byte-drift')
o=ort.SessionOptions(); o.intra_op_num_threads=1; o.inter_op_num_threads=1
s=ort.InferenceSession(p['model'],o,providers=['CPUExecutionProvider'])
meta=s.get_modelmeta().custom_metadata_map
assert meta['model_type']=='pyannote-segmentation-3.0' and meta['receptive_field_shift']=='270' and meta['sample_rate']=='16000'
started=time.time_ns(); records=[]; calls=0
for r in p['records']:
    raw=open(r['path'],'rb').read()
    assert hashlib.sha256(raw).hexdigest()==r['sha256']
    with wave.open(r['path'],'rb') as w:
        assert (w.getframerate(),w.getnchannels(),w.getsampwidth())==(16000,1,2)
        x=np.frombuffer(w.readframes(w.getnframes()),dtype='<i2').astype(np.float32)/32768
    assert len(x)==r['frames']
    chunks=[]
    for start in range(0,len(x),160000):
        valid=min(160000,len(x)-start); block=np.zeros((1,1,160000),dtype=np.float32); block[0,0,:valid]=x[start:start+valid]
        y=s.run(None,{'x':block})[0]
        assert y.shape==(1,589,7) and np.isfinite(y).all()
        chunks.append({'start':start,'validSamples':valid,'logits':y[0].tolist()}); calls+=1
    records.append({'id':r['id'],'frames':len(x),'inputSha256':r['sha256'],'detector':p['detector'],'modelSha256':p['modelSha256'],'chunks':chunks})
print(json.dumps({'schema':'real-overlap-predictions@1','split':p['split'],'records':records,'execution':{'runtime':'onnxruntime','version':ort.__version__,'provider':'CPUExecutionProvider','threads':1,'modelMetadata':meta,'calls':calls,'startedNs':str(started),'finishedNs':str(time.time_ns())}}))
`;
export function inferOverlap({ python, model, records, split }) {
  if (typeof python !== 'string' || !python.length) fail('detector-startup');
  const r = spawnSync(python, ['-I', '-c', INFERENCE_PROGRAM], { input: JSON.stringify({ model, modelSha256: SEGMENTATION.sha256,
    detector: SEGMENTATION.id, records, split }), encoding: 'utf8', timeout: 300000, maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, OMP_NUM_THREADS: '1', MKL_NUM_THREADS: '1', OPENBLAS_NUM_THREADS: '1' } });
  if (r.status !== 0 || r.error) fail('detector-startup');
  try { return JSON.parse(r.stdout); } catch { fail('detector-output'); }
}
export function decodeOverlap(p) {
  if (!p || p.detector !== SEGMENTATION.id || p.modelSha256 !== SEGMENTATION.sha256) fail('real-overlap');
  if (!Array.isArray(p.chunks) || !p.chunks.length) fail('empty-detector');
  if (!Number.isSafeInteger(p.frames) || p.frames <= 0 || !/^[a-f0-9]{64}$/.test(p.inputSha256)) fail('detector-timeline');
  const states = new Uint8Array(p.frames).fill(3); // 0 mute/silence, 1 solo, 2 overlap, 3 unknown
  if (p.chunks.length !== Math.ceil(p.frames / 160000)) fail('detector-coverage');
  for (const [i, c] of p.chunks.entries()) {
    if (c.start !== i * 160000 || c.validSamples !== Math.min(160000, p.frames - c.start) || !Array.isArray(c.logits) || c.logits.length !== 589) fail('detector-timeline');
    const classes = c.logits.map(row => {
      if (!Array.isArray(row) || row.length !== 7 || !row.every(x => typeof x === 'number' && Number.isFinite(x)) ||
          Math.abs(row.reduce((n, x) => n + Math.exp(x), 0) - 1) > .001) fail('detector-logits');
      return row.indexOf(Math.max(...row));
    });
    for (let j = 495; j < Math.min(c.validSamples, 495 + 588 * 270 + 135); j++) {
      const k = Math.min(588, Math.round((j - 495) / 270));
      states[c.start + j] = classes[k] === 0 ? 0 : classes[k] >= 4 ? 2 : 1;
    }
  }
  const counts = { silence: 0, solo: 0, overlap: 0, unknown: 0 };
  const keys = Object.keys(counts); for (const s of states) counts[keys[s]]++;
  return { states, counts };
}
export function activityGates(row, references, policy, duration, role) {
  if (references.primaryId !== 'source-3' || references.sensitivityId !== 'source-4' || !['primary', 'sensitivity'].includes(role)) fail('reference');
  const refs = role === 'primary' ? [references.primary] : [references.primary, references.sensitivity];
  const windows = row.windows.filter(w => w.windowSeconds === policy.windowSeconds);
  if (!windows.length) fail('activity-windows');
  const clustering = clusterWindows(windows, refs);
  const all = windows.map(w => ({ ...w, score: 1 }));
  const sv = windows.map(w => ({ ...w, score: w.embedding ? referenceScore(w.embedding, refs) : null }));
  return { vad: gateWindows(all, { threshold: 0, hysteresis: 0, hangoverSeconds: 0 }, duration),
    sv: gateWindows(sv, policy, duration), diarization: gateWindows(clustering.windows, policy, duration), clustering };
}
function mask(intervals, frames) {
  const out = new Uint8Array(frames);
  for (const [a, b] of intervals) {
    if (![a,b].every(Number.isFinite) || a < 0 || b < a || b > frames / 16000 + 1e-8) fail('gate-timeline');
    out.fill(1, Math.round(a * 16000), Math.min(frames, Math.round(b * 16000)));
  } return out;
}
export function makeRoutes({ frames, arm, gates, overlap }) {
  if (!['B0','B1','B2'].includes(arm)) fail('arm');
  const gate = arm === 'B0' ? gates.vad : arm === 'B1' ? gates.sv : gates.diarization;
  const keep = mask(gate.kept, frames), unknown = mask(gate.unknown, frames), codes = new Uint8Array(frames);
  if (arm === 'B2' && (!(overlap?.states instanceof Uint8Array) || overlap.states.length !== frames)) fail('real-overlap');
  let run = 0, maxBufferedSamples = 0, unknownRejectedSamples = 0;
  for (let i = 0; i < frames; i++) {
    if (unknown[i] || (arm === 'B2' && keep[i] && overlap.states[i] === 3)) {
      codes[i] = 3; run++; unknownRejectedSamples++; maxBufferedSamples = Math.max(maxBufferedSamples, Math.min(run, CONVENTIONS.unknownBufferSamples));
    } else {
      run = 0;
      if (keep[i]) codes[i] = arm !== 'B2' ? 2 : overlap.states[i] === 1 ? 1 : overlap.states[i] === 2 ? 2 : 0;
    }
  }
  return { codes, maxBufferedSamples, unknownRejectedSamples };
}
export async function routeAudio(input, routes, infer) {
  if (!(input instanceof Float32Array) || !input.length || !input.every(Number.isFinite) || routes.codes.length !== input.length) fail('timeline');
  const audio = new Float32Array(input.length), blocks = []; let contextSamples = 0, validModelSamples = 0, routedSamples = 0;
  for (let start = 0; start < input.length; start += CONVENTIONS.blockSamples) {
    const end = Math.min(input.length, start + CONVENTIONS.blockSamples);
    if (!routes.codes.subarray(start, end).includes(2)) continue;
    const block = new Float32Array(CONVENTIONS.blockSamples); block.set(input.subarray(start, end)); let output;
    try { output = await infer(block); } catch { fail('tse-inference'); }
    if (!(output instanceof Float32Array) || output.length !== block.length || !output.every(Number.isFinite)) fail('tse-output');
    blocks.push({ start, validSamples: end - start, samples: output }); contextSamples += block.length; validModelSamples += end - start;
    for (let j = start; j < end; j++) if (routes.codes[j] === 2) { audio[j] = output[j - start]; routedSamples++; }
  }
  // A fixed-capacity ring is the only pending-unknown audio storage. At capacity
  // the oldest unresolved sample is discarded; at a resolved boundary/end all
  // remaining samples are discarded. Unknown audio is never replayed/emitted.
  const pending = new Float32Array(CONVENTIONS.unknownBufferSamples);
  let pendingSize = 0, cursor = 0, maxBufferedSamples = 0, unknownRejectedSamples = 0;
  for (let i = 0; i < input.length; i++) {
    if (routes.codes[i] === 3) {
      pending[cursor] = input[i]; cursor = (cursor + 1) % pending.length;
      pendingSize = Math.min(pendingSize + 1, pending.length);
      maxBufferedSamples = Math.max(maxBufferedSamples, pendingSize); unknownRejectedSamples++;
    } else {
      if (pendingSize) { pending.fill(0); pendingSize = 0; cursor = 0; }
      if (routes.codes[i] === 1) audio[i] = input[i];
    }
  }
  pending.fill(0);
  if (maxBufferedSamples !== routes.maxBufferedSamples || unknownRejectedSamples !== routes.unknownRejectedSamples) fail('unknown-buffer');
  return { audio, blocks, modelCalls: blocks.length, contextSamples, validModelSamples, routedSamples, maxBufferedSamples, unknownRejectedSamples };
}
export function wavBytes(x, gain = null) {
  const pcm = gain !== null, width = pcm ? 2 : 4, b = Buffer.alloc(44 + x.length * width);
  b.write('RIFF'); b.writeUInt32LE(b.length - 8,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(pcm ? 1 : 3,20);
  b.writeUInt16LE(1,22); b.writeUInt32LE(16000,24); b.writeUInt32LE(16000 * width,28); b.writeUInt16LE(width,32); b.writeUInt16LE(width * 8,34);
  b.write('data',36); b.writeUInt32LE(x.length * width,40);
  for (let i = 0; i < x.length; i++) { if (pcm) b.writeInt16LE(Math.round(Math.max(-1,Math.min(1,x[i] * gain)) * 32767),44 + 2 * i); else b.writeFloatLE(x[i],44 + 4 * i); } return b;
}
export function readWav(b) {
  if (b.length < 44 || b.toString('ascii',0,4) !== 'RIFF' || b.toString('ascii',8,16) !== 'WAVEfmt ' || b.readUInt32LE(16) !== 16 ||
      b.readUInt16LE(20) !== 3 || b.readUInt16LE(22) !== 1 || b.readUInt32LE(24) !== 16000 || b.readUInt32LE(28) !== 64000 ||
      b.readUInt16LE(32) !== 4 || b.readUInt16LE(34) !== 32 || b.toString('ascii',36,40) !== 'data' || b.readUInt32LE(40) !== b.length - 44 ||
      b.readUInt32LE(4) !== b.length - 8 || (b.length - 44) % 4) fail('wav');
  const x = Float32Array.from({ length: (b.length - 44) / 4 }, (_, i) => b.readFloatLE(44 + i * 4));
  if (!x.length || !x.every(Number.isFinite)) fail('wav'); return x;
}
