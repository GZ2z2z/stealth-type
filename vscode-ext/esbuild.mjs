import * as fs from 'fs';
import esbuild from 'esbuild';

const isDev = process.argv.includes('--dev');
const outfile = 'dist/extension.js';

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

if (!isDev) {
  try {
    fs.rmSync(`${outfile}.map`, { force: true });
  } catch {
    // ignore missing map
  }
}

const bytes = fs.statSync(outfile).size;
console.log(`Bundled ${outfile} (${(bytes / 1024).toFixed(1)} kB, ${isDev ? 'dev' : 'production'})`);
