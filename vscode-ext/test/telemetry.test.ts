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

test('HTTP failures and non-2xx responses trigger exponential backoff and reset when daemon.json updates', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-backoff-'));
  try {
    const daemonPath = path.join(dir, 'daemon.json');
    fs.writeFileSync(daemonPath, JSON.stringify({ port: 45679, token: 'tok-1' }), 'utf8');

    let now = 10_000;
    let fetchCalls = 0;
    let shouldFail = true;

    const client = new TelemetryClient({
      dataDir: dir,
      flushIntervalMs: 10_000,
      backoffBaseMs: 2000,
      maxBackoffMs: 16000,
      nowFn: () => now,
      fetchImpl: async () => {
        fetchCalls++;
        if (shouldFail) {
          return new Response('unauthorized', { status: 401 });
        }
        return new Response('ok', { status: 200 });
      }
    });

    // 1st flush -> fails with 401 -> backoff 2000ms (until 12000)
    client.enqueue(makeEvent('b-1', 0));
    await client.flush();
    assert.equal(fetchCalls, 1);

    // 2nd flush during backoff window -> skips HTTP push completely, still persists JSONL
    now += 500;
    client.enqueue(makeEvent('b-2', 0));
    await client.flush();
    assert.equal(fetchCalls, 1);

    // After backoff expires -> retries HTTP push (still failing -> backoff doubles to 4000ms)
    now += 2000;
    client.enqueue(makeEvent('b-3', 0));
    await client.flush();
    assert.equal(fetchCalls, 2);

    // Updating daemon.json with new token immediately resets backoff!
    shouldFail = false;
    fs.writeFileSync(daemonPath, JSON.stringify({ port: 45680, token: 'tok-2' }), 'utf8');
    now += 100;
    client.enqueue(makeEvent('b-4', 0));
    await client.flush();
    assert.equal(fetchCalls, 3);

    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 4);

    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('transient appendFile failure retains buffered events and succeeds on subsequent flush', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-retry-'));
  try {
    // Block events.jsonl temporarily by placing a directory at the same path
    const eventsPath = path.join(dir, 'events.jsonl');
    fs.mkdirSync(eventsPath);

    const client = new TelemetryClient({ dataDir: dir, flushIntervalMs: 10_000 });
    client.enqueue(makeEvent('r-1', 0));
    await client.flush();

    // Remove the blocking directory and flush again -> preserved event must now land on disk
    fs.rmdirSync(eventsPath);
    await client.flush();
    const lines = fs.readFileSync(eventsPath, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    assert.equal(JSON.parse(lines[0]).id, 'r-1');

    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('flushes >1000 buffered events in <=500-event batches preserving strict order with zero loss', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-batch500-'));
  try {
    fs.writeFileSync(
      path.join(dir, 'daemon.json'),
      JSON.stringify({ port: 45681, token: 'batch-tok' }),
      'utf8'
    );
    const totalEvents = 1250;
    const expectedIds = Array.from({ length: totalEvents }, (_, i) => `seq-${String(i).padStart(4, '0')}`);
    const batchSizes: number[] = [];
    const httpIds: string[] = [];

    const client = new TelemetryClient({
      dataDir: dir,
      batchSize: 2000,
      maxBufferSize: 5000,
      flushIntervalMs: 60_000,
      fetchImpl: async (_url, init) => {
        const payload = JSON.parse(String(init?.body)) as TelemetryEvent[];
        batchSizes.push(payload.length);
        for (const ev of payload) {
          httpIds.push(ev.id);
        }
        return new Response('ok', { status: 200 });
      }
    });

    const epoch = client.getCurrentEpoch();
    for (const id of expectedIds) {
      client.enqueue(makeEvent(id, epoch));
    }
    await client.flush();

    const diskLines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    const diskIds = diskLines.map((line) => (JSON.parse(line) as TelemetryEvent).id);

    assert.equal(diskIds.length, totalEvents);
    assert.deepEqual(diskIds, expectedIds);
    assert.deepEqual(batchSizes, [500, 500, 250]);
    assert.deepEqual(httpIds, expectedIds);

    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('syncEpoch refreshes epoch from disk and drops stale buffered events before a new session', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-syncepoch-'));
  try {
    const client = new TelemetryClient({ dataDir: dir, batchSize: 100, flushIntervalMs: 60_000 });
    client.enqueue(makeEvent('stale-1', 0));
    fs.writeFileSync(path.join(dir, 'reset-epoch'), '3', 'utf8');

    assert.equal(client.syncEpoch(), 3);
    assert.equal(client.getCurrentEpoch(), 3);

    client.enqueue(makeEvent('fresh-1', client.getCurrentEpoch()));
    await client.flush();

    const lines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const parsed = JSON.parse(lines[0]) as TelemetryEvent;
    assert.equal(parsed.id, 'fresh-1');
    assert.equal(parsed.epoch, 3);
    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('HTTP push cancels response body after checking res.ok', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-tel-cancel-'));
  try {
    fs.writeFileSync(path.join(dir, 'daemon.json'), JSON.stringify({ port: 45682, token: 'tok' }), 'utf8');
    let cancelled = false;
    let postedBody = '';
    const client = new TelemetryClient({
      dataDir: dir,
      flushIntervalMs: 60_000,
      fetchImpl: async (_url, init) => {
        postedBody = String(init?.body ?? '');
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode('ok'));
            controller.close();
          },
          cancel() {
            cancelled = true;
          }
        });
        return new Response(body, { status: 200 });
      }
    });

    client.enqueue(makeEvent('k-1', 0));
    client.enqueue(makeEvent('k-2', 0));
    await client.flush();

    assert.equal(cancelled, true);
    const diskLines = fs.readFileSync(path.join(dir, 'events.jsonl'), 'utf8').trim().split('\n');
    assert.equal(postedBody, `[${diskLines.join(',')}]`);
    await client.dispose();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
