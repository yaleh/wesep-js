// Additive offline metrics; metrics.mjs and its historical exports stay byte-identical.
import { mergeIntervals } from './metrics.mjs';

function samples(value, length) {
  if ((!Array.isArray(value) && !ArrayBuffer.isView(value)) || !value.length ||
      (length !== undefined && value.length !== length)) throw new TypeError('equal nonempty sample vectors required');
  for (const x of value) if (typeof x !== 'number' || !Number.isFinite(x)) throw new TypeError('finite samples required');
}
function mask(intervals, length, rate) {
  const result = new Uint8Array(length);
  for (const [a, b] of mergeIntervals(intervals)) {
    const start = Math.round(a * rate), end = Math.round(b * rate);
    if (b > length / rate || end > length) throw new TypeError('interval must be inside the timeline');
    // The public convention quantizes endpoints, rather than requiring callers
    // to have quantized them already. Sub-sample intervals may round to empty.
    result.fill(1, start, end);
  }
  return result;
}
function energy(x) { let sum = 0; for (const v of x) sum += v * v; return sum; }
// Uncentered least-squares SI-SDR; null denotes zero reference/output or an
// unbounded perfect projection. No absolute epsilon or dB floor that changes with gain.
function sdr(estimate, reference) {
  const refEnergy = energy(reference), outEnergy = energy(estimate);
  if (!refEnergy || !outEnergy) return null;
  let dot = 0; for (let i = 0; i < reference.length; i++) dot += estimate[i] * reference[i];
  const alpha = dot / refEnergy;
  let residual = 0; for (let i = 0; i < reference.length; i++) residual += (estimate[i] - alpha * reference[i]) ** 2;
  const projected = dot * dot / refEnergy;
  return residual > 0 && projected > 0 ? 10 * Math.log10(projected / residual) : null;
}
export function windowedSourceMetrics({ output, mixture, target, targetIntervals, nonTargetIntervals, sampleRate = 16000 }) {
  samples(output); samples(mixture, output.length);
  if (target !== null) samples(target, output.length);
  if (!Number.isSafeInteger(sampleRate) || sampleRate < 1) throw new TypeError('positive integer sample rate required');
  const targets = mask(targetIntervals, output.length, sampleRate), others = mask(nonTargetIntervals, output.length, sampleRate);
  const overlapOutput = [], overlapMixture = [], overlapTarget = [];
  let targetSamples = 0, keptTargetSamples = 0, otherSamples = 0, overlapSamples = 0;
  let targetEnergy = 0, outputEnergy = 0, dot = 0;
  for (let i = 0; i < output.length; i++) {
    otherSamples += others[i];
    if (!targets[i]) continue;
    targetSamples++; if (output[i] !== 0) keptTargetSamples++;
    if (target !== null) {
      targetEnergy += target[i] ** 2; outputEnergy += output[i] ** 2; dot += output[i] * target[i];
    }
    if (!others[i]) continue;
    overlapSamples++; overlapOutput.push(output[i]); overlapMixture.push(mixture[i]);
    if (target !== null) overlapTarget.push(target[i]);
  }
  let exclusionReason = !targetSamples ? 'target-absent' : !otherSamples ? 'no-interferer' :
    !overlapSamples ? 'no-GT-overlap' : target === null ? 'no-independent-clean-stems' : null;
  let before = null, after = null, siSdriDb = null;
  if (exclusionReason === null) {
    before = sdr(overlapMixture, overlapTarget); after = sdr(overlapOutput, overlapTarget);
    if (before !== null && after !== null) siSdriDb = after - before;
    else exclusionReason = 'degenerate-overlap-projection';
  }
  const mutedWithinTargetSamples = targetSamples - keptTargetSamples, inputEnergy = energy(mixture);
  return { siSdriDb, exclusionReason, overlapInputSiSdrDb: before, overlapOutputSiSdrDb: after,
    overlapSamples, overlapSeconds: overlapSamples / sampleRate, targetSamples, targetSeconds: targetSamples / sampleRate,
    keptTargetSamples, keptTargetSeconds: keptTargetSamples / sampleRate, mutedWithinTargetSamples,
    mutedWithinTargetSeconds: mutedWithinTargetSamples / sampleRate,
    retentionScaleInvariant: targetEnergy > 0 ? (outputEnergy > 0 ? Math.min(1, dot * dot / (targetEnergy * outputEnergy)) : 0) : null,
    outputInputRmsRatio: inputEnergy > 0 ? Math.sqrt(energy(output) / inputEnergy) : null,
    outputMixtureSiSdrDb: sdr(output, mixture) };
}
