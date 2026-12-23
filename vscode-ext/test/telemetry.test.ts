import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { TelemetryClient, TelemetryEvent } from '../src/telemetry';

function makeEvent(id: string, epoch: number, overrides: Partial<TelemetryEvent> = {}): TelemetryEvent {
  return {
    id,
    ts: 1700000000000,
    sessionId: 'sess-1',
    epoch,
    type: 'session_start',
    bankId: 'zh-common',
    bankName: '中文常用',
    languageId: 'c',
    ...overrides
  } as TelemetryEvent;
}

test('buffers and flushes valid JSONL lines to events.jsonl', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-'));
  try {
    const client = new TelemetryClient({ dataDir: dir, batchSize: 10, flushIntervalMs: 10000 });
    for (let i = 0; i < 3; i++) {
      client.enqueue(makeEvent(`e-${i}`, client.getCurrentEpoch()));
    }
    await client.flush();
    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 3);
    assert.deepEqual(lines.map((l) => JSON.parse(l).id), ['e-0', 'e-1', 'e-2']);
    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('POSTs to 127.0.0.1 daemon with Bearer token and handles unreachable daemon silently', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-http-'));
  try {
    fs.writeFileSync(path.join(dir, 'daemon.json'), JSON.stringify({ port: 45678, token: 'secret-tok' }), 'utf8');
    let capturedUrl = '';
    let capturedAuth = '';
    let capturedCount = 0;

    const client = new TelemetryClient({
      dataDir: dir,
      flushIntervalMs: 10000,
      fetchImpl: async (url, init) => {
        capturedUrl = String(url);
        capturedAuth = String((init?.headers as Record<string, string>)?.Authorization ?? '');
        capturedCount = JSON.parse(String(init?.body)).length;
        return new Response('ok', { status: 200 });
      }
    });
    client.enqueue(makeEvent('h-1', client.getCurrentEpoch()));
    await client.flush();

    assert.equal(capturedUrl, 'http://127.0.0.1:45678/ingest');
    assert.equal(capturedAuth, 'Bearer secret-tok');
    assert.equal(capturedCount, 1);

    // Unreachable daemon still writes events.jsonl without throwing
    const offlineClient = new TelemetryClient({
      dataDir: dir,
      flushIntervalMs: 10000,
      fetchImpl: async () => {
        throw new Error('ECONNREFUSED');
      }
    });
    offlineClient.enqueue(makeEvent('h-2', offlineClient.getCurrentEpoch()));
    await offlineClient.flush();
    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 2);

    await client.dispose();
    await offlineClient.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('reset-epoch drops stale buffered events and updates currentEpoch', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-epoch-'));
  try {
    let resetCalled = 0;
    const client = new TelemetryClient({
      dataDir: dir,
      flushIntervalMs: 10000,
      onEpochReset: () => { resetCalled++; }
    });
    client.enqueue(makeEvent('old-1', client.getCurrentEpoch()));
    client.enqueue(makeEvent('old-2', client.getCurrentEpoch()));

    // Monitor clears history and bumps reset-epoch to 1
    fs.writeFileSync(path.join(dir, 'reset-epoch'), '1', 'utf8');
    await client.flush();

    assert.equal(client.getCurrentEpoch(), 1);
    assert.equal(resetCalled, 1);
    assert.equal(fs.existsSync(path.join(dir, 'events.jsonl')), false);

    // New event uses epoch 1 and flushes normally
    client.enqueue(makeEvent('new-1', client.getCurrentEpoch()));
    await client.flush();
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim());
    assert.equal(parsed.id, 'new-1');
    assert.equal(parsed.epoch, 1);

    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('concurrent flushes never lose or interleave events', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-conc-'));
  try {
    const client = new TelemetryClient({ dataDir: dir, flushIntervalMs: 10000, batchSize: 100 });
    for (let i = 0; i < 20; i++) {
      client.enqueue(makeEvent(`c-${i}`, 0));
    }
    await Promise.all([client.flush(), client.flush(), client.flush()]);
    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 20);
    const ids = new Set(lines.map((l) => JSON.parse(l).id));
    assert.equal(ids.size, 20);
    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
