import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_CONSISTENCY_SAMPLES,
  calcFixedDurationCpm,
  calcSmoothAccuracyFactor,
  computeConsistencyScore,
  computeSessionConsistency,
  computeStabilityRatio,
  estimateLineScaledXp,
  estimateSessionXp,
  formatConsistencyLabel,
  percentileSorted
} from '../src/utils/analytics';
import {
  findSlowestSegment,
  getGhostCharIndex,
  type GhostEntry
} from '../src/utils/ghostReplay';

test('percentileSorted handles empty, singleton, and interpolated arrays', () => {
  assert.equal(percentileSorted([], 0.5), 0);
  assert.equal(percentileSorted([140], 0.9), 140);
  assert.equal(percentileSorted([100, 200, 300], 0.5), 200);
  assert.ok(Math.abs(percentileSorted([100, 200, 300, 400], 0.9) - 370) < 0.01);
});

test('computeConsistencyScore distinguishes steady rhythm from erratic speed', () => {
  assert.equal(computeConsistencyScore([200]), null);
  assert.equal(computeConsistencyScore([260, 260, 260, 260]), 100);
  const steady = computeConsistencyScore([240, 260, 250, 255, 245]);
  const erratic = computeConsistencyScore([80, 420, 100, 400]);
  assert.ok(steady !== null && steady > 90);
  assert.ok(erratic !== null && erratic < 55);
});

test('computeSessionConsistency skips >2s pauses and computes IKI quantiles', () => {
  const res = computeSessionConsistency([
    { ts: 0, latencyMs: 120 },
    { ts: 250, latencyMs: 130 },
    { ts: 500, latencyMs: 140 },
    { ts: 750, latencyMs: 150 },
    { ts: 1100, latencyMs: 130 },
    { ts: 1350, latencyMs: 140 },
    { ts: 1600, latencyMs: 125 },
    { ts: 1850, latencyMs: 135 },
    // 5-second pause between lines should not collapse consistency
    { ts: 6850, latencyMs: 130 },
    { ts: 7100, latencyMs: 140 },
    { ts: 7350, latencyMs: 130 },
    { ts: 7600, latencyMs: 140 }
  ]);
  assert.ok(res.consistency !== null && res.consistency > 85);
  assert.ok(res.ikiP50Ms >= 130 && res.ikiP50Ms <= 140);
  assert.ok(res.ikiP90Ms >= res.ikiP50Ms);
});

test('formatters handle stability ratio and empty consistency', () => {
  assert.equal(computeStabilityRatio(140, 280), 2);
  assert.equal(computeStabilityRatio(0, 200), null);
  assert.equal(formatConsistencyLabel(null), '--');
  assert.equal(formatConsistencyLabel(null, '样本短'), '样本短');
  assert.equal(formatConsistencyLabel(87.34), '87.3%');
});

test('computeSessionConsistency returns null for short samples (< 10)', () => {
  const shortSamples = Array.from({ length: MIN_CONSISTENCY_SAMPLES - 1 }, (_, i) => ({
    ts: i * 250,
    latencyMs: 250
  }));
  const res = computeSessionConsistency(shortSamples);
  assert.equal(res.consistency, null);
  assert.equal(res.ikiP50Ms, 250);
});

test('computeSessionConsistency matches Rust stats.rs rolling 5-key IKI windows and trimming', () => {
  // Reject <15ms key bounces and >2000ms pauses from both quantiles and consistency
  const bounceSamples = [
    ...Array.from({ length: 10 }, (_, i) => ({ ts: i * 200, latencyMs: 200 })),
    { ts: 3000, latencyMs: 10 },
    { ts: 3010, latencyMs: 14 },
    { ts: 6000, latencyMs: 2500 }
  ];
  const cleanRes = computeSessionConsistency(bounceSamples);
  assert.equal(cleanRes.consistency, 100);
  assert.equal(cleanRes.ikiP50Ms, 200);
  assert.equal(cleanRes.ikiP90Ms, 200);

  // At n >= 20, outer 5% tails are trimmed while keeping chronological order
  const withOutliers = [
    { ts: 0, latencyMs: 18 },
    ...Array.from({ length: 20 }, (_, i) => ({ ts: (i + 1) * 200, latencyMs: 200 })),
    { ts: 5000, latencyMs: 1950 }
  ];
  const trimmedRes = computeSessionConsistency(withOutliers);
  assert.equal(trimmedRes.consistency, 100);
  assert.equal(trimmedRes.ikiP50Ms, 200);

  // Bursty erratic alternating 5-key blocks score low consistency
  const erraticSamples = Array.from({ length: 30 }, (_, i) => ({
    ts: i * 300,
    latencyMs: Math.floor(i / 5) % 2 === 0 ? 85 : 520
  }));
  const erraticRes = computeSessionConsistency(erraticSamples);
  assert.ok(erraticRes.consistency !== null && erraticRes.consistency < 40);

  // Unsorted timestamps are sorted chronologically before rolling windows
  const scrambled = [
    ...Array.from({ length: 12 }, (_, i) => ({ ts: (11 - i) * 220, latencyMs: 220 }))
  ];
  assert.equal(computeSessionConsistency(scrambled).consistency, 100);

  // Only <15ms / >2000ms samples return null / 0 quantiles
  assert.deepEqual(
    computeSessionConsistency([{ ts: 100, latencyMs: 5 }, { ts: 4000, latencyMs: 4000 }]),
    { consistency: null, ikiP50Ms: 0, ikiP90Ms: 0 }
  );
});

test('fixed-clock sprint CPM and smooth XP formula match Rust contract', () => {
  assert.equal(calcFixedDurationCpm(6, 15_000), 24);
  assert.equal(calcFixedDurationCpm(0, 15_000), 0);

  // Smooth accuracy factor: 0.18 at <=0.88, 0.30 at 0.94, 0.42 at 1.00
  assert.ok(Math.abs(calcSmoothAccuracyFactor(0.8) - 0.18) < 1e-9);
  assert.ok(Math.abs(calcSmoothAccuracyFactor(0.88) - 0.18) < 1e-9);
  assert.ok(Math.abs(calcSmoothAccuracyFactor(0.94) - 0.3) < 1e-9);
  assert.ok(Math.abs(calcSmoothAccuracyFactor(1.0) - 0.42) < 1e-9);

  // 80 chars cap & smooth scaling
  assert.equal(estimateLineScaledXp(120, 1.0), Math.round(80 * 0.42));
  assert.equal(estimateLineScaledXp(50, 0.88), Math.round(50 * 0.18));
  assert.equal(estimateSessionXp(100, 50, 0.94), 5 + Math.round(50 * 0.3));
  assert.equal(estimateSessionXp(100, 34), 5 + 34);
});

test('ghost replay tracks exact recorded timestamps and finds slowest segment', () => {
  const entry: GhostEntry = {
    key: 'en:deadbeef',
    bankId: 'en',
    targetLength: 6,
    timestamps: [0, 150, 300, 900, 1050, 1200],
    totalMs: 1200,
    cpm: 250,
    savedAt: 1000
  };
  assert.equal(getGhostCharIndex(entry, 0), 0);
  assert.equal(getGhostCharIndex(entry, 299), 1);
  assert.equal(getGhostCharIndex(entry, 300), 2);
  assert.equal(getGhostCharIndex(entry, 899), 2);
  assert.equal(getGhostCharIndex(entry, 900), 3);
  assert.equal(getGhostCharIndex(entry, 5000), 5);

  const slowest = findSlowestSegment('abcdef', entry.timestamps);
  assert.ok(slowest !== null);
  assert.equal(slowest.startIdx, 0);
  assert.equal(slowest.endIdx, 3);
  assert.equal(slowest.text, 'abcd');
  assert.equal(slowest.durationMs, 900);
});
