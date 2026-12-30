// Pure offline pilot metrics: no model invocation, scoring, file I/O, or go/no-go decision.
// This is a separate contract, NOT a reinterpretation of continuous-metrics@1.
import { mergeIntervals } from './metrics.mjs';

function deepFreeze(value) {
  for (const child of Object.values(value)) {
    if (child !== null && typeof child === 'object') deepFreeze(child);
  }
  return Object.freeze(value);
}

export const PILOT_METRIC_CONVENTIONS = deepFreeze({
  version: 'continuous-pilot-metrics@1',
  intervals: 'Seconds on one playback timeline; half-open [start, end); union before duration measurement.',
  mergeGapSeconds: 0.2,
  falseKeepEvent: 'Intersect kept with (non-target minus target), then merge fragments when next start <= previous end + mergeGapSeconds (inclusive boundary). Count merged components; bridging gaps do not add false-keep seconds.',
  quantile: { rule: 'nearest-rank ceil(p*n)', p: 0.95, empty: null },
  units: {
    p95OnsetCutSeconds: 'seconds',
    p95OffsetCutSeconds: 'seconds',
    targetDurationRecall: 'fraction [0, 1]',
    targetDurationRecallP0: 'fraction [0, 1]',
    targetDurationRecallP3: 'fraction [0, 1]',
    falseKeepSecondsPerNonTargetActiveMinute: 'seconds / exclusive non-target-active minute',
    falseKeepEventsPerListeningHour: 'events / playback listening hour',
    unknownSeconds: 'seconds',
    unknownRate: 'fraction [0, 1]',
    supportDurations: 'seconds',
    counts: 'count',
    denominatorDurations: 'seconds unless explicitly named Minutes or Hours',
  },
  denominators: {
    p95OnsetCutSeconds: 'Number of supplied onset cut samples, including zero cuts; no samples => null.',
    p95OffsetCutSeconds: 'Number of supplied offset cut samples, including zero cuts; no samples => null.',
    targetDurationRecall: 'Union duration of targetIntervals; zero => null.',
    targetDurationRecallP0: 'Union duration of p0TargetIntervals, a subset of targetIntervals; zero => null.',
    targetDurationRecallP3: 'Union duration of p3TargetIntervals, a subset of targetIntervals; zero => null.',
    falseKeepSecondsPerNonTargetActiveMinute: 'Union duration of nonTargetIntervals minus targetIntervals, divided by 60; zero => null.',
    falseKeepEventsPerListeningHour: 'listeningSeconds / 3600; zero => null.',
    unknownRate: 'listeningSeconds; zero => null. Unknown time is reported, not silently removed from other denominators.',
  },
  cutSamples: 'Caller-scored nonnegative cut durations, including zeros. No cuts or missing-target penalties are inferred here; sample support does not establish scoring completeness.',
  independentSupport: 'listeningSeconds includes repeated playback. Optional sourceIndependentListeningSeconds is separately supplied provenance support, never inferred, added to playback, or used to rescale rates.',
  wrongPersonEvents: 'Caller-labelled JSON object records, preserved individually without filtering, severity inference, merging, or averaging. Severe events remain in this list regardless of aggregate metrics.',
  decision: 'Descriptive pilot evidence only; no production-go determination.',
});

function nonnegative(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new TypeError(`${label} must be a finite nonnegative number`);
  }
  return value;
}

/** Nearest rank for nonnegative duration samples: sorted[ceil(p*n)-1]; [] => null. */
export function quantileNearestRank(values, p = 0.95) {
  if (!Array.isArray(values)) throw new TypeError('quantile values must be an array');
  if (typeof p !== 'number' || !Number.isFinite(p) || p <= 0 || p > 1) {
    throw new TypeError('quantile p must be in (0, 1]');
  }
  const sorted = Array.from(values, value => nonnegative(value, 'quantile sample')).sort((a, b) => a - b);
  return sorted.length === 0 ? null : sorted[Math.ceil(p * sorted.length) - 1];
}

const seconds = intervals => intervals.reduce((sum, [start, end]) => sum + (end - start), 0);

// Inputs to these helpers are already sorted, disjoint unions.
function intersect(left, right) {
  const result = [];
  let i = 0, j = 0;
  while (i < left.length && j < right.length) {
    const start = Math.max(left[i][0], right[j][0]);
    const end = Math.min(left[i][1], right[j][1]);
    if (start < end) result.push([start, end]);
    if (left[i][1] < right[j][1]) i += 1;
    else j += 1;
  }
  return result;
}

function subtract(left, right) {
  const result = [];
  let j = 0;
  for (const [start, end] of left) {
    let cursor = start;
    while (j < right.length && right[j][1] <= cursor) j += 1;
    for (let k = j; k < right.length && right[k][0] < end; k += 1) {
      if (right[k][0] > cursor) result.push([cursor, right[k][0]]);
      cursor = Math.max(cursor, right[k][1]);
      if (cursor >= end) break;
    }
    if (cursor < end) result.push([cursor, end]);
  }
  return result;
}

// Snapshot opaque event metadata without accepting non-JSON values, cycles, or NaN/Infinity.
function copyJson(value, ancestors = new Set()) {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value !== 'object' || ancestors.has(value) ||
      (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new TypeError('wrongPersonEvents must contain finite, acyclic JSON records');
  }
  ancestors.add(value);
  const result = Array.isArray(value)
    ? Array.from(value, child => copyJson(child, ancestors))
    : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, copyJson(child, ancestors)]));
  ancestors.delete(value);
  return result;
}

/**
 * Evaluate already-scored pilot annotations. Required interval arrays may be empty.
 * All intervals and cut samples must be within [0, listeningSeconds]; interval
 * endpoints must satisfy 0 <= start < end <= listeningSeconds. P0/P3 supports
 * must each be subsets of the overall target support (they need not partition it).
 * Unknown and optional independent-source seconds must be finite and in
 * [0, listeningSeconds]. Omitted independent-source support is returned as null.
 * wrongPersonEvents are opaque caller-labelled JSON object records, not scores.
 * No input is mutated. See PILOT_METRIC_CONVENTIONS for units and denominators.
 */
export function evaluatePilotMetrics({
  targetIntervals,
  nonTargetIntervals,
  keptIntervals,
  listeningSeconds,
  onsetCutsSeconds = [],
  offsetCutsSeconds = [],
  p0TargetIntervals = [],
  p3TargetIntervals = [],
  wrongPersonEvents = [],
  unknownSeconds = 0,
  sourceIndependentListeningSeconds,
}) {
  nonnegative(listeningSeconds, 'listeningSeconds');
  function bounded(value, label) {
    nonnegative(value, label);
    if (value > listeningSeconds) throw new TypeError(`${label} exceeds listeningSeconds`);
    return value;
  }
  function regions(value, label) {
    const union = mergeIntervals(value);
    if (union.some(([, end]) => end > listeningSeconds)) {
      throw new TypeError(`${label} outside listening duration`);
    }
    return union;
  }
  const target = regions(targetIntervals, 'targetIntervals');
  const nonTarget = regions(nonTargetIntervals, 'nonTargetIntervals');
  const kept = regions(keptIntervals, 'keptIntervals');
  const p0 = regions(p0TargetIntervals, 'p0TargetIntervals');
  const p3 = regions(p3TargetIntervals, 'p3TargetIntervals');
  if (subtract(p0, target).length || subtract(p3, target).length) {
    throw new TypeError('P0/P3 intervals must be subsets of targetIntervals');
  }
  bounded(unknownSeconds, 'unknownSeconds');
  const independentSeconds = sourceIndependentListeningSeconds === undefined ? null
    : bounded(sourceIndependentListeningSeconds, 'sourceIndependentListeningSeconds');
  for (const [label, samples] of [['onsetCutsSeconds', onsetCutsSeconds], ['offsetCutsSeconds', offsetCutsSeconds]]) {
    if (!Array.isArray(samples)) throw new TypeError(`${label} must be an array`);
    for (const sample of samples) bounded(sample, label);
  }
  if (!Array.isArray(wrongPersonEvents)) throw new TypeError('wrongPersonEvents must be an array');
  const events = Array.from(wrongPersonEvents, event => {
    if (event === null || typeof event !== 'object' || Array.isArray(event)) {
      throw new TypeError('wrongPersonEvents entries must be JSON objects');
    }
    return copyJson(event);
  });

  const exclusiveNonTarget = subtract(nonTarget, target);
  const falseKeeps = intersect(exclusiveNonTarget, kept);
  const falseKeepSeconds = seconds(falseKeeps);
  // Compare endpoints by addition, avoiding subtraction rounding at e.g. 0.8 - 0.6.
  let falseKeepEvents = 0, previousEnd = null;
  for (const [start, end] of falseKeeps) {
    if (previousEnd === null || start > previousEnd + PILOT_METRIC_CONVENTIONS.mergeGapSeconds) falseKeepEvents += 1;
    previousEnd = end;
  }
  const targetSeconds = seconds(target), p0Seconds = seconds(p0), p3Seconds = seconds(p3);
  const targetKeptSeconds = seconds(intersect(target, kept));
  const p0KeptSeconds = seconds(intersect(p0, kept)), p3KeptSeconds = seconds(intersect(p3, kept));
  const nonTargetExclusiveSeconds = seconds(exclusiveNonTarget);
  const ratio = (numerator, denominator, scale = 1) => {
    if (denominator === 0) return null;
    const value = (numerator / denominator) * scale;
    if (!Number.isFinite(value)) throw new RangeError('metric exceeds finite numeric range');
    return value;
  };

  return {
    version: PILOT_METRIC_CONVENTIONS.version,
    conventions: PILOT_METRIC_CONVENTIONS,
    p95OnsetCutSeconds: quantileNearestRank(onsetCutsSeconds),
    p95OffsetCutSeconds: quantileNearestRank(offsetCutsSeconds),
    targetDurationRecall: ratio(targetKeptSeconds, targetSeconds),
    targetDurationRecallP0: ratio(p0KeptSeconds, p0Seconds),
    targetDurationRecallP3: ratio(p3KeptSeconds, p3Seconds),
    falseKeepSecondsPerNonTargetActiveMinute: ratio(falseKeepSeconds, nonTargetExclusiveSeconds, 60),
    falseKeepEventsPerListeningHour: ratio(falseKeepEvents, listeningSeconds, 3600),
    unknownSeconds,
    unknownRate: ratio(unknownSeconds, listeningSeconds),
    wrongPersonEvents: events,
    counts: {
      onsetCutSamples: onsetCutsSeconds.length,
      offsetCutSamples: offsetCutsSeconds.length,
      falseKeepEvents,
      wrongPersonEvents: events.length,
    },
    support: {
      listeningSeconds,
      sourceIndependentListeningSeconds: independentSeconds,
      targetSeconds,
      targetKeptSeconds,
      p0TargetSeconds: p0Seconds,
      p0TargetKeptSeconds: p0KeptSeconds,
      p3TargetSeconds: p3Seconds,
      p3TargetKeptSeconds: p3KeptSeconds,
      nonTargetActiveSeconds: seconds(nonTarget),
      targetNonTargetOverlapSeconds: seconds(intersect(target, nonTarget)),
      nonTargetExclusiveActiveSeconds: nonTargetExclusiveSeconds,
      keptSeconds: seconds(kept),
      falseKeepSeconds,
      unknownSeconds,
    },
    denominators: {
      p95OnsetCutSeconds: onsetCutsSeconds.length,
      p95OffsetCutSeconds: offsetCutsSeconds.length,
      targetDurationRecall: targetSeconds,
      targetDurationRecallP0: p0Seconds,
      targetDurationRecallP3: p3Seconds,
      falseKeepNonTargetActiveMinutes: nonTargetExclusiveSeconds / 60,
      falseKeepListeningHours: listeningSeconds / 3600,
      unknownRateSeconds: listeningSeconds,
    },
    units: PILOT_METRIC_CONVENTIONS.units,
  };
}
