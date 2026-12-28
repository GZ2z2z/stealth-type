import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventQueue } from '../src/utils/eventQueue';

test('closing during a write drains the tail once, in order', async () => {
  const saved: string[][] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const q = new EventQueue<string>(async (batch) => {
    saved.push(batch);
    await gate;
  });
  q.push('start');
  const first = q.flush();
  await Promise.resolve();
  q.push('key');
  q.push('end');
  const close = q.flush();
  release();
  await Promise.all([close, first]);
  assert.deepEqual(saved, [['start'], ['key', 'end']]);
});

test('failure keeps events for a retry before closing', async () => {
  let failed = false;
  const saved: string[] = [];
  const q = new EventQueue<string>(async (batch) => {
    if (!failed) {
      failed = true;
      throw new Error('busy');
    }
    saved.push(...batch);
  });
  q.push('key');
  await assert.rejects(q.flush(), /busy/);
  q.push('end');
  await q.flush();
  assert.deepEqual(saved, ['key', 'end']);
});

test('discard drops queued events and stops in-flight continuation on history clear', async () => {
  const saved: string[][] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const q = new EventQueue<string>(async (batch) => {
    saved.push(batch);
    await gate;
  });
  q.push('first');
  const inFlight = q.flush();
  await Promise.resolve();
  q.push('stale-session-end');
  q.discard();
  release();
  await inFlight;
  await q.flush();
  assert.deepEqual(saved, [['first']]);
});
