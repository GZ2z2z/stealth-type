export function percentileSorted(sorted: ReadonlyArray<number>, p: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const clamped = Math.min(1, Math.max(0, p));
  const idx = clamped * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  const frac = idx - lo;
  return sorted[lo] * (1 - frac) + sorted[hi] * frac;
}

/**
 * Monkeytype kogasa consistency mapping (0-100) from per-second raw speed CV.
 */
export function computeConsistencyScore(buckets: ReadonlyArray<number>): number | null {
  if (buckets.length < 2) return null;
  const mean = buckets.reduce((a, b) => a + b, 0) / buckets.length;
  if (!Number.isFinite(mean) || mean <= 0) return null;
  const variance =
    buckets.reduce((sum, v) => {
      const d = v - mean;
      return sum + d * d;
    }, 0) / buckets.length;
  const cv = Math.sqrt(variance) / mean;
  const score = 100 * (1 - Math.tanh(cv + (cv ** 3) / 3 + (cv ** 5) / 5));
  return Math.round(Math.min(100, Math.max(0, score)) * 10) / 10;
}

export function computeStabilityRatio(p50Ms: number, p90Ms: number): number | null {
  if (!Number.isFinite(p50Ms) || !Number.isFinite(p90Ms) || p50Ms <= 0 || p90Ms <= 0) {
    return null;
  }
  return Math.round((p90Ms / p50Ms) * 100) / 100;
}

export const MIN_CONSISTENCY_SAMPLES = 10;

export function formatConsistencyLabel(
  score: number | null | undefined,
  emptyLabel = '--'
): string {
  if (score === null || score === undefined || !Number.isFinite(score)) {
    return emptyLabel;
  }
  return `${score.toFixed(1)}%`;
}

/**
 * Computes fixed-clock net CPM for timed sprint races (e.g. 15s / 30s / 60s).
 */
export function calcFixedDurationCpm(correctCharsCompleted: number, durationLimitMs: number): number {
  if (correctCharsCompleted <= 0 || durationLimitMs <= 0) return 0;
  return Math.round(((correctCharsCompleted * 60000) / durationLimitMs) * 10) / 10;
}

/**
 * Continuous smooth accuracy multiplier matching Rust progression.rs:
 * 0.18 + 0.24 * clamp((acc - 0.88) / 0.12, 0, 1)
 */
export function calcSmoothAccuracyFactor(accuracy: number): number {
  if (!Number.isFinite(accuracy)) return 0.18;
  const clamped = Math.min(1, Math.max(0, (accuracy - 0.88) / 0.12));
  return 0.18 + 0.24 * clamped;
}

export function estimateLineScaledXp(chars: number, accuracy: number): number {
  if (!Number.isFinite(chars) || chars <= 0) return 0;
  return Math.round(Math.min(chars, 80) * calcSmoothAccuracyFactor(accuracy));
}

export function estimateSessionXp(
  validKeys: number,
  charsOrAccumulatedLineXp: number,
  accuracy?: number
): number {
  const base = Math.floor(Math.max(0, validKeys) / 20);
  if (typeof accuracy === 'number') {
    return base + estimateLineScaledXp(charsOrAccumulatedLineXp, accuracy);
  }
  return base + Math.max(0, Math.round(charsOrAccumulatedLineXp));
}

export function computeSessionConsistency(
  samples: ReadonlyArray<{ ts: number; latencyMs: number }>
): { consistency: number | null; ikiP50Ms: number; ikiP90Ms: number } {
  if (samples.length === 0) {
    return { consistency: null, ikiP50Ms: 0, ikiP90Ms: 0 };
  }
  const ikis = samples
    .filter((s) => s.latencyMs > 0 && s.latencyMs <= 2000)
    .map((s) => s.latencyMs)
    .sort((a, b) => a - b);
  const ikiP50Ms = Math.round(percentileSorted(ikis, 0.5));
  const ikiP90Ms = Math.round(percentileSorted(ikis, 0.9));

  if (ikis.length < MIN_CONSISTENCY_SAMPLES) {
    return { consistency: null, ikiP50Ms, ikiP90Ms };
  }

  const timestamps = samples.map((s) => s.ts).sort((a, b) => a - b);
  if (timestamps[timestamps.length - 1] <= timestamps[0]) {
    return { consistency: null, ikiP50Ms, ikiP90Ms };
  }

  const buckets: number[] = [];
  let curSec = 0;
  let curCount = 0;
  let elapsed = 0;
  let prevTs = timestamps[0];
  for (const ts of timestamps) {
    const gap = Math.max(0, ts - prevTs);
    if (gap <= 2000) {
      elapsed += gap;
    } else {
      if (curCount > 0) buckets.push(curCount * 60);
      curSec += 1;
      curCount = 0;
      elapsed = curSec * 1000;
    }
    const sec = Math.floor(elapsed / 1000);
    if (sec !== curSec) {
      if (curCount > 0) buckets.push(curCount * 60);
      curSec = sec;
      curCount = 0;
    }
    curCount += 1;
    prevTs = ts;
  }
  if (curCount >= 2 && buckets.length >= 1) {
    buckets.push(curCount * 60);
  }
  return {
    consistency: computeConsistencyScore(buckets),
    ikiP50Ms,
    ikiP90Ms
  };
}
