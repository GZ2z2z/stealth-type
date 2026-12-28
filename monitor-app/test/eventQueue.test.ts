import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventQueue, MAX_PENDING_EVENTS } from '../src/utils/eventQueue';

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

test('concurrent flush calls coalesce onto one in-flight drain promise', async () => {
  const saved: string[][] = [];
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const q = new EventQueue<string>(async (batch) => {
    saved.push(batch);
    await gate;
  });
  q.push('a');
  const first = q.flush();
  const second = q.flush();
  const third = q.flush();
  assert.equal(second, first);
  assert.equal(third, first);
  await Promise.resolve();
  q.push('b');
  const fourth = q.flush();
  assert.equal(fourth, first);
  release();
  await Promise.all([first, second, third, fourth]);
  assert.deepEqual(saved, [['a'], ['b']]);
});

test('queue drops oldest events when exceeding MAX_PENDING_EVENTS', async () => {
  const saved: number[] = [];
  const q = new EventQueue<number>(async (batch) => {
    saved.push(...batch);
  });
  for (let i = 0; i < MAX_PENDING_EVENTS + 25; i += 1) {
    q.push(i);
  }
  await q.flush();
  assert.equal(saved.length, MAX_PENDING_EVENTS);
  assert.equal(saved[0], 25);
  assert.equal(saved[saved.length - 1], MAX_PENDING_EVENTS + 24);
});

test('discard followed by new pushes and concurrent flushes stays serialized', async () => {
  const saved: string[][] = [];
  let active = 0;
  let maxActive = 0;
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const q = new EventQueue<string>(async (batch) => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    saved.push(batch);
    if (batch[0] === 'old') {
      await firstGate;
    }
    active -= 1;
  });
  q.push('old');
  const first = q.flush();
  await Promise.resolve();
  q.discard();
  q.push('new-1');
  const nextA = q.flush();
  q.push('new-2');
  const nextB = q.flush();
  assert.equal(nextB, nextA);
  releaseFirst();
  await Promise.all([first, nextA, nextB]);
  assert.equal(maxActive, 1);
  assert.deepEqual(saved, [['old'], ['new-1', 'new-2']]);
});
