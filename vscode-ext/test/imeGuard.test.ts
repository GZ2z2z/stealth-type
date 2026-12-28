import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import { PassThrough } from 'stream';
import { ImeGuardProcess, PS_IME_SCRIPT, WindowsImeGuard } from '../src/imeGuard';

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

test('WindowsImeGuard emits one-time onDisabled callback on Add-Type ERROR or circuit breaker', () => {
  // Case 1: AppLocker / CLM Add-Type failure reported via ERROR: disables immediately without retrying
  const reasons1: string[] = [];
  const procs1: FakeImeProcess[] = [];
  const g1 = new WindowsImeGuard({
    platform: 'win32',
    maxConsecutiveFailures: 3,
    onDisabled: (r) => reasons1.push(r),
    spawnFn: () => {
      const p = new FakeImeProcess();
      procs1.push(p);
      return p;
    }
  });
  g1.enterEnglishMode(true);
  procs1[0].stdout.write('ERROR:Add-Type blocked by policy\n');
  assert.equal(g1.isDisabled(), true);
  assert.equal(reasons1.length, 1);
  assert.match(reasons1[0], /Add-Type blocked/);
  assert.equal(procs1[0].killCalls, 1);
  // Later exit/calls do not fire onDisabled again or respawn
  procs1[0].simulateExit(1);
  g1.enterEnglishMode(true, true);
  assert.equal(reasons1.length, 1);
  assert.equal(procs1.length, 1);

  // Case 2: repeated pre-READY exits fire onDisabled once when tripping circuit breaker
  let now = 0;
  const reasons2: string[] = [];
  const procs2: FakeImeProcess[] = [];
  const g2 = new WindowsImeGuard({
    platform: 'win32',
    maxConsecutiveFailures: 2,
    restartCooldownMs: 100,
    nowFn: () => now,
    onDisabled: (r) => reasons2.push(r),
    spawnFn: () => {
      const p = new FakeImeProcess();
      procs2.push(p);
      return p;
    }
  });
  g2.enterEnglishMode(true);
  procs2[0].simulateExit(1);
  assert.equal(reasons2.length, 0);
  now += 200;
  g2.enterEnglishMode(true);
  procs2[1].simulateExit(1);
  assert.equal(g2.isDisabled(), true);
  assert.equal(reasons2.length, 1);
});

test('PS_IME_SCRIPT uses non-blocking SendMessageTimeoutW, per-window state map, and C# 5 syntax', () => {
  assert.match(PS_IME_SCRIPT, /SendMessageTimeoutW/);
  assert.match(PS_IME_SCRIPT, /SMTO_ABORTIFHUNG/);
  assert.match(PS_IME_SCRIPT, /IME_MSG_TIMEOUT_MS\s*=\s*120/);
  assert.match(PS_IME_SCRIPT, /savedWindows/);
  assert.match(PS_IME_SCRIPT, /IsWindow\(/);
  assert.match(PS_IME_SCRIPT, /Add-Type -ErrorAction Stop/);
  assert.doesNotMatch(PS_IME_SCRIPT, /\bSendMessageW\s*\(/);
  assert.doesNotMatch(PS_IME_SCRIPT, /\bout\s+_\b/);
  // Stop ancestor walk before adding shell/host processes to ancestorPids, skip intermediate node without stopping, and dispose Process handle
  const exclIdx = PS_IME_SCRIPT.indexOf('baseName.Equals("explorer"');
  const nodeSkipIdx = PS_IME_SCRIPT.indexOf('baseName.Equals("node"');
  const addIdx = PS_IME_SCRIPT.indexOf('ancestorPids.Add(cur)');
  assert.ok(exclIdx > 0 && nodeSkipIdx > exclIdx && addIdx > nodeSkipIdx, 'expected excluded-name break, node skip, then ancestorPids.Add(cur)');
  assert.match(PS_IME_SCRIPT, /skipCurrent\s*=\s*true/);
  assert.match(PS_IME_SCRIPT, /using\s*\(\s*Process\s+\w+\s*=\s*Process\.GetProcessById/);
});
