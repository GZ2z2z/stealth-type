import * as fs from 'node:fs';
import * as path from 'node:path';
import type { PromptToken, Wordbank, WordbankItem } from './wordbanks';

interface PoolSpec {
  id: string;
  name: string;
  mode: 'en' | 'zh';
  layer: 'muscle' | 'vocab' | 'corpus';
  size: number;
  source: string;
}

// Sparse Fisher-Yates. Sampling six words never shuffles the entire dictionary.
function sample(size: number, count: number, rng: () => number): number[] {
  const swapped = new Map<number, number>();
  return Array.from({ length: Math.min(count, size) }, (_, i) => {
    const j = i + Math.min(size - i - 1, Math.floor(rng() * (size - i)));
    const value = swapped.get(j) ?? j;
    swapped.set(j, swapped.get(i) ?? i);
    return value;
  });
}

function makeItem(tokens: PromptToken[]): WordbankItem {
  const promptText = tokens.map(t => t.display).join('');
  return {
    tokens, promptText, targetText: tokens.map(t => t.keys).join(''),
    hanziCount: promptText.match(/[\u4e00-\u9fff]/g)?.length ?? 0
  };
}

function poetry([text, phonetic]: string[]): WordbankItem {
  const parts = phonetic.split(/\s+/);
  const punct: Record<string,string> = { '，': ',', '。': '.', '！': '!', '？': '?', '；': ';', '：': ':', '、': '\\' };
  return makeItem(Array.from(text, (display, i): PromptToken => {
    if (punct[display]) return { display, keys: punct[display], kind: 'punct' };
    const pinyin = parts[i];
    const keys = pinyin.normalize('NFD').replace(/u\u0308/g, 'v').replace(/[^a-z]/gi, '').toLowerCase();
    return { display, keys, pinyin, kind: 'zh' };
  }));
}

function batch(spec: PoolSpec, rows: Buffer, offsets: Buffer, lines: number, rng: () => number): WordbankItem[] {
  const read = (i: number): string[] => {
    const start = offsets.readUInt32LE(i * 4);
    return JSON.parse(rows.toString('utf8', start, rows.indexOf(10, start)));
  };
  if (spec.id === 'zh-poetry' || spec.id === 'en-quotes') {
    return sample(spec.size, lines, rng).map(i => {
      const row = read(i);
      if (spec.id === 'zh-poetry') return poetry(row);
      return makeItem(row[0].split(/( )/).filter(Boolean).map(display =>
        ({ display, keys: display, kind: display === ' ' ? 'space' : 'en' })));
    });
  }
  const perLine = spec.id === 'zh-chars-3500' ? 10 : spec.id === 'zh-idioms' ? 3 : 6;
  const maxLen = spec.mode === 'zh' ? 68 : spec.id === 'en-ngrams' ? 52 : 56;
  const bag = sample(spec.size, lines * perLine, rng);
  return Array.from({ length: lines }, () => {
    const tokens: PromptToken[] = [];
    let length = 0;
    for (let j = 0; j < perLine; ++j) {
      if (!bag.length) bag.push(...sample(spec.size, lines * perLine, rng));
      const [display, hint, extra] = read(bag.pop()!);
      const keys = spec.mode === 'zh' ? extra : display;
      length += keys.length + (j ? 1 : 0);
      if (j && length > maxLen) break;
      if (j) tokens.push({ display: ' ', keys: ' ', kind: 'space' });
      if (spec.mode === 'zh') {
        tokens.push({ display, keys, kind: 'zh', pinyin: hint });
      } else {
        const gloss = spec.id === 'en-ngrams' ? [hint, extra].filter(Boolean).join(' · ') : hint;
        tokens.push({ display, keys, kind: 'en', gloss: gloss || undefined });
      }
    }
    return makeItem(tokens);
  });
}

const benchmark: [string, number][] = [
  ['en-top-1k', 3], ['en-top-5k', 2], ['en-dev-vocab', 2], ['en-ngrams', 2],
  ['en-quotes', 3], ['zh-words-5k', 3], ['zh-idioms', 2], ['zh-poetry', 2],
  ['mixed-all', 3], ['en-tech', 2], ['zh-tech', 2], ['right-shift', 1],
  ['left-shift', 1], ['numbers-symbols', 2], ['punct-zh-en', 2]
];

export function addPoolBanks(dir: string, banks: Map<string, Wordbank>): void {
  const file = path.join(dir, 'catalog.json');
  if (!fs.existsSync(file)) return;
  const catalog: PoolSpec[] = JSON.parse(fs.readFileSync(file, 'utf8'));
  const buffers = new Map<string, Buffer>();
  function get(name: string): Buffer {
    let data = buffers.get(name);
    if (!data) {
      data = fs.readFileSync(path.join(dir, name));
      buffers.set(name, data);
    }
    return data;
  }
  for (const spec of catalog) {
    const { id, name, mode, layer, size } = spec;
    banks.set(id, {
      id, name, mode, layer, poolSize: size, items: [],
      draw: (rng, count = 40) => batch(spec, get(spec.source + '.rows'), get(id + '.idx'), count, rng)
    });
  }
  banks.set('full-benchmark', {
    id: 'full-benchmark', name: '全面测试', mode: 'mixed', poolSize: 20, items: [],
    draw: rng => {
      const choices = benchmark.flatMap(([id, count]) => {
        const bank = banks.get(id);
        if (!bank) return [];
        return bank.draw ? bank.draw(rng, count) : sample(bank.items.length, count, rng).map(i => bank.items[i]);
      });
      return sample(choices.length, 20, rng).map(i => choices[i]);
    }
  });
}
