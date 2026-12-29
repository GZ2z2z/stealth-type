import * as fs from 'fs';
import esbuild from 'esbuild';
import './build-pools.mjs';

const isDev = process.argv.includes('--dev');
const outfile = 'dist/extension.js';
const monitor = 'dist/stealth-type-monitor.exe';

await esbuild.build({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  outfile,
  external: ['vscode'],
  format: 'cjs',
  platform: 'node',
  target: 'node20',
  sourcemap: isDev,
  minify: !isDev
});

if (process.argv.includes('--with-monitor')) {
  fs.copyFileSync('../monitor-app/src-tauri/target/release/stealth-type-monitor.exe', monitor);
} else {
  // A previous Windows package must not leak into the portable extension.
  fs.rmSync(monitor, { force: true });
}

if (!isDev) {
  try {
    fs.rmSync(`${outfile}.map`, { force: true });
  } catch {
    // ignore missing map
  }
}

const bytes = fs.statSync(outfile).size;
console.log(`Bundled ${outfile} (${(bytes / 1024).toFixed(1)} kB, ${isDev ? 'dev' : 'production'})`);
