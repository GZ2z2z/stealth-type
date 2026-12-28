import test from 'node:test';
import assert from 'node:assert/strict';
import * as path from 'node:path';
import { launchMonitor, monitorCandidates } from '../src/monitorLauncher';

const root = path.resolve('extension');
const bundled = path.join(root, 'dist', 'stealth-type-monitor.exe');
const custom = path.resolve('My Programs', 'stealth-type-monitor.exe');

test('Windows VSIX finds its bundled monitor without AppData or a source checkout', () => {
  const paths = monitorCandidates('', root, 'win32', {});
  assert.equal(paths[0], bundled);
  assert.ok(!monitorCandidates('', root, 'linux', {}).includes(bundled));
});

test('non-Windows platforms check dist bundle and macOS checks Applications bundle', () => {
  const linuxBundled = path.join(root, 'dist', 'stealth-type-monitor');
  const linuxPaths = monitorCandidates('', root, 'linux', {});
  assert.equal(linuxPaths[0], linuxBundled);

  const darwinPaths = monitorCandidates('', root, 'darwin', {});
  assert.equal(darwinPaths[0], linuxBundled);
  assert.ok(darwinPaths.includes('/Applications/StealthType.app/Contents/MacOS/stealth-type-monitor'));
});

test('quoted custom path takes priority (double or single quotes, inner trim) and missing files fall back', async () => {
  const paths = monitorCandidates('  "' + custom + '" ', root, 'win32', {});
  assert.equal(paths[0], custom);
  const singleQuoted = monitorCandidates("  '  " + custom + "  '  ", root, 'win32', {});
  assert.equal(singleQuoted[0], custom);
  const doubleQuotedInner = monitorCandidates('  "  ' + custom + '  "  ', root, 'win32', {});
  assert.equal(doubleQuotedInner[0], custom);
  const attempted: string[] = [];
  await launchMonitor(paths, async file => {
    attempted.push(file);
    if (file === custom) throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  });
  assert.deepEqual(attempted, [custom, bundled]);
});

test('access errors are reported with the path instead of being treated as missing files', async () => {
  await assert.rejects(launchMonitor([custom, bundled], async file => {
    const code = file === custom ? 'EACCES' : 'ENOENT';
    throw Object.assign(new Error(code), { code });
  }), error => error instanceof Error && error.message.includes(custom) && error.message.includes('EACCES'));
});

test('missing monitor reports the searched paths, including the standalone installation', async () => {
  const dir = path.resolve('Local');
  const paths = monitorCandidates('', root, 'win32', { LOCALAPPDATA: dir });
  const installed = path.join(dir, 'StealthType', 'stealth-type-monitor.exe');
  assert.ok(paths.includes(installed));
  await assert.rejects(launchMonitor(paths, async () => {
    throw Object.assign(new Error('missing'), { code: 'ENOENT' });
  }), error => error instanceof Error && error.message.includes(installed) && error.message.includes(bundled));
});
