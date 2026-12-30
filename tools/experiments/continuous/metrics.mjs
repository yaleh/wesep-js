// Offline pure interval metrics. Seconds, half-open intervals, no model or file I/O.
import { similarity, siSdrDb } from '../../evidence/target_absent.mjs';

function finite(value, label, minimum = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) throw new TypeError(label);
  return value;
}
export function mergeIntervals(intervals, gapSeconds = 0) {
  finite(gapSeconds, 'invalid merge gap');
  if (!Array.isArray(intervals)) throw new TypeError('intervals must be an array');
  const sorted = intervals.map(pair => {
    if (!Array.isArray(pair) || pair.length !== 2) throw new TypeError('invalid interval');
    const start = finite(pair[0], 'invalid start'), end = finite(pair[1], 'invalid end');
    if (end <= start) throw new TypeError('interval end must exceed start');
    return [start, end];
  }).sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of sorted) {
    const previous = merged.at(-1);
    if (previous && start - previous[1] <= gapSeconds) previous[1] = Math.max(previous[1], end);
    else merged.push([start, end]);
  }
  return merged;
}
const seconds = intervals => intervals.reduce((sum, [a, b]) => sum + b - a, 0);
function intersect(left, right) {
  const result = [];
  for (const [a, b] of left) for (const [c, d] of right) {
    if (Math.max(a, c) < Math.min(b, d)) result.push([Math.max(a, c), Math.min(b, d)]);
  }
  return mergeIntervals(result);
}
export function activityMetrics({ durationSeconds, target, nonTarget, kept, unknown = [], rejected = [], mergeGapSeconds }) {
  finite(durationSeconds, 'invalid duration', Number.MIN_VALUE);
  finite(mergeGapSeconds, 'merge gap is required');
  const regions = [target, nonTarget, kept, unknown, rejected].map(value => {
    const intervals = mergeIntervals(value);
    if (intervals.some(([, end]) => end > durationSeconds)) throw new TypeError('interval outside listening duration');
    return intervals;
  });
  const [targets, others, output, unknowns, rejections] = regions;
  if (seconds(intersect(targets, others)) > 0) throw new TypeError('nonTarget must exclude target-active overlap');
  const falseKeeps = intersect(others, output);
  const falseKeepSeconds = seconds(falseKeeps), nonTargetSeconds = seconds(others), targetSeconds = seconds(targets);
  const falseKeepEvents = mergeIntervals(falseKeeps, mergeGapSeconds).length;
  let onsetCutSeconds = 0, offsetCutSeconds = 0, missedTargetSegments = 0;
  const latencies = [];
  for (const segment of targets) {
    const retained = intersect([segment], output);
    if (retained.length === 0) {
      onsetCutSeconds += segment[1] - segment[0]; offsetCutSeconds += segment[1] - segment[0];
      missedTargetSegments += 1;
    } else {
      const onset = retained[0][0] - segment[0];
      onsetCutSeconds += onset; offsetCutSeconds += segment[1] - retained.at(-1)[1]; latencies.push(onset);
    }
  }
  return {
    durationSeconds, nonTargetActiveSeconds: nonTargetSeconds, targetActiveSeconds: targetSeconds,
    falseKeepSeconds, falseKeepSecondsPerNonTargetMinute: nonTargetSeconds > 0 ? falseKeepSeconds / (nonTargetSeconds / 60) : null,
    falseKeepEvents, falseKeepEventsPerListeningHour: falseKeepEvents / (durationSeconds / 3600), mergeGapSeconds,
    targetRecall: targetSeconds > 0 ? seconds(intersect(targets, output)) / targetSeconds : null,
    onsetCutSeconds, offsetCutSeconds, missedTargetSegments,
    latencySeconds: latencies.length > 0 ? latencies.reduce((a, b) => a + b, 0) / latencies.length : null,
    latencySupport: latencies.length, unknownRate: seconds(unknowns) / durationSeconds, rejectionRate: seconds(rejections) / durationSeconds,
  };
}
function vector(value, length) {
  if ((!Array.isArray(value) && !ArrayBuffer.isView(value)) || value.length === 0 ||
      (length !== undefined && value.length !== length) || !Array.from(value).every(Number.isFinite)) throw new TypeError('invalid equal-length samples');
  return value;
}
const energy = value => Array.from(value).reduce((sum, x) => sum + x * x, 0);
export function sourceMetrics({ output, mixture, target, interferer, targetPresent, independentSources }) {
  vector(output); vector(mixture, output.length);
  if (typeof targetPresent !== 'boolean' || typeof independentSources !== 'boolean') throw new TypeError('explicit source availability required');
  const diagnostic = similarity(output, mixture);
  const result = { siSdriDb: null, retention: null, leakage: null, noOp: diagnostic.noOp, qualityRejected: false,
    policy: 'independent-sources-only; target-absent SI-SDRi=null; noOp is diagnostic' };
  if (!independentSources) return result;
  vector(interferer, output.length);
  const outEnergy = energy(output), interfererEnergy = energy(interferer);
  let dot = 0;
  for (let i = 0; i < output.length; i += 1) dot += output[i] * interferer[i];
  result.leakage = interfererEnergy > 0 && outEnergy > 0 ? dot * dot / (interfererEnergy * outEnergy) : null;
  if (!targetPresent) return result;
  vector(target, output.length);
  const targetEnergy = energy(target);
  result.retention = targetEnergy > 0 ? outEnergy / targetEnergy : null;
  if (targetEnergy > 1e-12) {
    const before = siSdrDb(mixture, target), after = siSdrDb(output, target);
    result.siSdriDb = before !== null && after !== null && Number.isFinite(after - before) ? after - before : null;
  }
  return result;
}
