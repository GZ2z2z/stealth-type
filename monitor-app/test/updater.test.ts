import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeUpdateProgress,
  formatBytes,
  formatUpdateDate,
  formatUpdateError
} from '../src/utils/updater';

test('computeUpdateProgress handles valid, missing, and edge byte counts', () => {
  assert.equal(computeUpdateProgress(0, 100), 0);
  assert.equal(computeUpdateProgress(50, 100), 50);
  assert.equal(computeUpdateProgress(120, 100), 100);
  assert.equal(computeUpdateProgress(-10, 100), 0);
  assert.equal(computeUpdateProgress(10, null), null);
  assert.equal(computeUpdateProgress(10, 0), null);
  assert.equal(computeUpdateProgress(Number.NaN, 100), null);
});

test('formatBytes formats bytes, KB, and MB cleanly', () => {
  assert.equal(formatBytes(0), '0 B');
  assert.equal(formatBytes(-5), '0 B');
  assert.equal(formatBytes(512), '512 B');
  assert.equal(formatBytes(1536), '1.5 KB');
  assert.equal(formatBytes(200 * 1024), '200 KB');
  assert.equal(formatBytes(12.5 * 1024 * 1024), '12.5 MB');
  assert.equal(formatBytes(120 * 1024 * 1024), '120 MB');
});

test('formatUpdateDate parses ISO/RFC3339 strings and rejects invalid input', () => {
  assert.equal(formatUpdateDate('2026-12-26T06:21:45Z'), '2026-12-26');
  assert.equal(formatUpdateDate(''), '');
  assert.equal(formatUpdateDate(null), '');
  assert.equal(formatUpdateDate('not-a-date'), '');
});

test('formatUpdateError translates common updater failures into Chinese', () => {
  assert.match(formatUpdateError(new Error('invalid signature')), /签名校验未通过/);
  assert.match(formatUpdateError(new Error('request timed out')), /无法连接 GitHub Releases/);
  assert.match(formatUpdateError('HTTP 404 Not Found'), /latest\.json/);
  assert.equal(formatUpdateError(new Error('自定义错误')), '自定义错误');
  assert.match(formatUpdateError(''), /稍后重试/);
});
