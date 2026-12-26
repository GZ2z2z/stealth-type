import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeConsistencyScore,
  computeSessionConsistency,
  computeStabilityRatio,
  formatConsistencyLabel,
  percentileSorted
} from '../src/utils/analytics';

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
  assert.equal(formatConsistencyLabel(87.34), '87.3%');
});
