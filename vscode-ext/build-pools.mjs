// Build directly from the desktop assets. Keep JSON rows shared across overlapping
// banks; little-endian byte offsets let the extension parse only sampled entries.
import fs from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('.', import.meta.url));
const desktop = path.resolve(root, '../monitor-app/src-tauri');
const dist = path.join(root, 'dist/pools');
fs.mkdirSync(dist, { recursive: true });
const src = fs.readFileSync(path.join(desktop, 'src/pools.rs'), 'utf8');
const flags = new Map([...src.matchAll(/pub const (\w+): u32 = 1 << (\d+);/g)].map(m => [m[1], 1 << +m[2]]));
function mask(...names) {
  return names.reduce((bits, name) => {
    if (!flags.has(name)) throw new Error('Missing pool flag ' + name);
    return bits | flags.get(name);
  }, 0);
}
const contrast = mask('ZH_SIBILANT','ZH_L_N','ZH_AN_ANG','ZH_EN_ENG','ZH_IN_ING','ZH_F_H','ZH_U_V','ZH_POLYPHONE');
const filters = {
  'en-ngrams': ['en_ngrams'], 'en-dev-vocab': ['en_dev'],
  'en-quotes': ['en_quotes', r => Buffer.byteLength(r[0]) <= 88],
  'zh-poetry': ['zh_poetry'], 'zh-idioms': ['zh_idioms'],
  'zh-chars-3500': ['zh_pool', r => r[4] & mask('ZH_SINGLE')],
  'zh-pinyin-contrast': ['zh_pool', r => r[3] <= 12000 && (r[4] & contrast)]
};
for (const suffix of ['cet4','cet6','ky','ielts','toefl','gre','business','double','misspelled']) {
  const bit = mask('EN_' + suffix.toUpperCase());
  filters['en-' + suffix] = ['en_pool', r => r[3] & bit];
}
for (const n of [200,1000,5000,10000,25000,50000]) {
  const suffix = n === 200 ? '200' : n / 1000 + 'k';
  const take = (_, i) => n === 50000 || i < n;
  filters['en-top-' + suffix] = ['en_pool', take];
  if ([5000,25000,50000].includes(n)) filters['zh-words-' + suffix] = ['zh_pool', take];
}

const specs = [...src.matchAll(/PoolBankSpec\s*\{\s*id:\s*"([^"]+)",\s*name:\s*"([^"]+)",\s*mode:\s*"(\w+)",\s*layer:\s*"(\w+)"/g)];
if (specs.length !== Object.keys(filters).length || new Set(specs.map(m => m[1])).size !== specs.length) {
  throw new Error('Desktop pool catalog changed. Check the extension filters before packaging.');
}
const catalog = [];
const sources = new Map();
for (const [, id, name, mode, layer] of specs) {
  if (!filters[id]) throw new Error('Unmapped pool: ' + id);
  const [source, include = () => true] = filters[id];
  if (!sources.has(source)) {
    const rows = JSON.parse(gunzipSync(fs.readFileSync(path.join(desktop, 'wordbanks-gz', source + '.json.gz'))));
    const offsets = [];
    let pos = 0;
    const data = rows.map(row => {
      const rowBytes = Buffer.from(JSON.stringify(row) + '\n');
      offsets.push(pos);
      pos += rowBytes.length;
      return rowBytes;
    });
    fs.writeFileSync(path.join(dist, source + '.rows'), Buffer.concat(data));
    sources.set(source, { rows, offsets });
  }
  const { rows, offsets } = sources.get(source);
  const selected = offsets.filter((_, i) => include(rows[i], i));
  if (!selected.length) throw new Error('Empty pool: ' + id);
  const index = Buffer.alloc(4 * selected.length);
  selected.forEach((offset, i) => index.writeUInt32LE(offset, i * 4));
  fs.writeFileSync(path.join(dist, id + '.idx'), index);
  catalog.push({ id, name, mode, layer, source, size: selected.length });
}
fs.writeFileSync(path.join(dist, 'catalog.json'), JSON.stringify(catalog));
console.log('Packaged %d wordbanks from %d desktop pools', catalog.length, sources.size);
