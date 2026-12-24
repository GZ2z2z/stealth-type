import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { ImeGuardProcess, WindowsImeGuard } from '../src/imeGuard';

class FakeImeProcess extends EventEmitter implements ImeGuardProcess {
  public readonly stdin = new PassThrough();
  public readonly stdout = new PassThrough();
  public killed = false;
  public exitCode: number | null = null;
  public readonly written: string[] = [];
  public killCalls = 0;

  constructor() {
    super();
    this.stdin.on('data', (chunk: Buffer | string) => {
      const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (trimmed) {
          this.written.push(trimmed);
        }
      }
    });
  }

  public emitReady(): void {
    this.stdout.write('READY\n');
  }

  public simulateExit(code = 0): void {
    this.exitCode = code;
    this.emit('exit', code, null);
  }

  public kill(): boolean {
    this.killCalls++;
    this.killed = true;
    if (this.exitCode === null) {
      this.exitCode = 1;
      this.emit('exit', 1, 'SIGTERM');
    }
    return true;
  }
}

test('WindowsImeGuard is a complete no-op on non-win32 platforms', () => {
  let spawned = 0;
  const guard = new WindowsImeGuard({
    platform: 'linux',
    spawnFn: () => {
      spawned++;
      return new FakeImeProcess();
    }
  });
  guard.warmUp(true);
  guard.enterEnglishMode(true);
  guard.restoreLayout();
  guard.dispose();
  assert.equal(spawned, 0);
});

test('WindowsImeGuard reuses single process, passes STEALTH_HOST_PID, and syncs via READY handshake', () => {
  const procs: FakeImeProcess[] = [];
  let capturedHostPid = '';
  const guard = new WindowsImeGuard({
    platform: 'win32',
    hostPid: 42424,
    spawnFn: (_cmd, _args, opts) => {
      capturedHostPid = String(opts.env.STEALTH_HOST_PID ?? '');
      const p = new FakeImeProcess();
      procs.push(p);
      return p;
    }
  });

  guard.warmUp(true);
  assert.equal(procs.length, 1);
  assert.equal(capturedHostPid, '42424');

  // Rapid EN / RESTORE / EN before READY does NOT queue stale commands into stdin
  guard.enterEnglishMode(true);
  guard.restoreLayout();
  guard.enterEnglishMode(true);
  assert.deepEqual(procs[0].written, []);

  // Once PowerShell finishes Add-Type and emits READY, only the latest desired mode (EN) is sent
  procs[0].emitReady();
  assert.deepEqual(procs[0].written, ['EN']);

  // Duplicate enterEnglishMode without force does not spam EN
  guard.enterEnglishMode(true);
  assert.deepEqual(procs[0].written, ['EN']);

  // Force re-sync sends EN again (e.g., on window refocus)
  guard.enterEnglishMode(true, true);
  assert.deepEqual(procs[0].written, ['EN', 'EN']);

  // Restore sends RESTORE once
  guard.restoreLayout();
  guard.restoreLayout();
  assert.deepEqual(procs[0].written, ['EN', 'EN', 'RESTORE']);

  guard.dispose();
  assert.equal(procs.length, 1);
  assert.equal(procs[0].written[procs[0].written.length - 1], 'QUIT');
});

test('WindowsImeGuard handles stdin EPIPE errors without crashing and trips circuit breaker after repeated crashes', () => {
  let now = 1000;
  const procs: FakeImeProcess[] = [];
  const guard = new WindowsImeGuard({
    platform: 'win32',
    maxConsecutiveFailures: 2,
    restartCooldownMs: 1000,
    nowFn: () => now,
    spawnFn: () => {
      const p = new FakeImeProcess();
      procs.push(p);
      return p;
    }
  });

  guard.enterEnglishMode(true);
  assert.equal(procs.length, 1);

  // Emit EPIPE on stdin — must be swallowed safely by stdin error listener
  procs[0].stdin.emit('error', Object.assign(new Error('write EPIPE'), { code: 'EPIPE' }));
  procs[0].simulateExit(1);

  // Within cooldown window, must NOT spawn again
  now += 500;
  guard.enterEnglishMode(true);
  assert.equal(procs.length, 1);
  assert.equal(guard.isDisabled(), false);

  // After cooldown, 2nd pre-READY crash trips circuit breaker permanently
  now += 1000;
  guard.enterEnglishMode(true);
  assert.equal(procs.length, 2);
  procs[1].simulateExit(1);
  assert.equal(guard.isDisabled(), true);

  // Subsequent calls never spawn again
  now += 60000;
  guard.enterEnglishMode(true);
  assert.equal(procs.length, 2);
});

test('WindowsImeGuard disposeAsync sends QUIT, resolves cleanly on exit, or force-kills hung process', async () => {
  // Case 1: graceful exit
  const p1 = new FakeImeProcess();
  const g1 = new WindowsImeGuard({
    platform: 'win32',
    disposeGraceMs: 200,
    spawnFn: () => p1
  });
  g1.warmUp(true);
  p1.emitReady();
  const done1 = g1.disposeAsync();
  p1.simulateExit(0);
  await done1;
  assert.equal(p1.killCalls, 0);
  assert.equal(p1.written[p1.written.length - 1], 'QUIT');

  // Case 2: hung process gets force-killed after disposeGraceMs
  const p2 = new FakeImeProcess();
  const g2 = new WindowsImeGuard({
    platform: 'win32',
    disposeGraceMs: 25,
    spawnFn: () => p2
  });
  g2.warmUp(true);
  await g2.disposeAsync();
  assert.equal(p2.killCalls, 1);
});
