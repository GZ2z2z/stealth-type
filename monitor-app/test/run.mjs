import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const outDir = join(root, 'out');
const testOutDir = join(outDir, 'test');

if (existsSync(outDir)) {
  rmSync(outDir, { recursive: true, force: true });
}

const tscBin = join(root, 'node_modules', 'typescript', 'bin', 'tsc');
execFileSync(process.execPath, [tscBin, '-p', 'tsconfig.test.json'], {
  cwd: root,
  stdio: 'inherit'
});

writeFileSync(join(outDir, 'package.json'), '{"type":"commonjs"}\n', 'utf8');

const testFiles = existsSync(testOutDir)
  ? readdirSync(testOutDir)
      .filter((f) => f.endsWith('.test.js'))
      .sort()
      .map((f) => join(testOutDir, f))
  : [];

if (testFiles.length === 0) {
  console.error('No compiled *.test.js files found in out/test');
  process.exit(1);
}

execFileSync(process.execPath, ['--test', ...testFiles, join(root,'test','hand-rigs.test.mjs'), join(root,'test','atelier.test.mjs')], {
  cwd: root,
  stdio: 'inherit'
});
