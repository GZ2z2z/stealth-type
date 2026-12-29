import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { buildLineView } from '../src/layout';
import {
  clearShuffleBags,
  isValidItem,
  loadWordbanks,
  MAX_ITEM_TARGET_LENGTH,
  MAX_ITEM_TOKENS,
  pickRandomBank,
  pickRandomItem,
  mapZhPunctuation,
  normalizeItem
} from '../src/wordbanks';

const BUILTIN_DIR = path.resolve(__dirname, '..', '..', 'wordbanks');

test('the extension can practice every desktop pool and the mixed benchmark offline', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const byId = new Map(banks.map(b => [b.id, b]));
  const desktop = fs.readFileSync(path.resolve(BUILTIN_DIR, '../../monitor-app/src-tauri/src/pools.rs'), 'utf8');
  const ids = Array.from(desktop.matchAll(/PoolBankSpec\s*\{\s*id:\s*"([^"]+)"/g), m => m[1]);
  assert.ok(ids.includes('en-toefl'));
  for (const id of [...ids, 'full-benchmark']) {
    const bank = byId.get(id);
    assert.ok(bank, 'missing desktop bank ' + id);
    assert.equal(bank.items.length, 0, 'opening the picker should not generate questions');
    const draws = Array.from({ length: id === 'full-benchmark' ? 20 : 40 }, () => pickRandomItem(bank, -1, () => 0.37).item);
    const firstBatch = bank.items;
    pickRandomItem(bank, -1);
    assert.notEqual(bank.items, firstBatch, 'draw a new batch when exhausted');
    for (const item of draws) {
      assert.ok(isValidItem(item), id);
      assert.match(item.targetText, /^[\x20-\x7e]+$/, id);
    }
    if (id === 'en-toefl') {
      assert.match(bank.name, /TOEFL/);
      assert.ok((bank.poolSize ?? 0) > 6000);
      const first = draws.find(item => item.tokens[0].gloss)!;
      assert.equal(buildLineView(first, 0, [], []).tokenHint, first.tokens[0].gloss);
      assert.equal(buildLineView(first, first.tokens[0].keys.length, [], []).tokenHint, undefined);
      assert.ok(draws.some(item => item.tokens.some(t => 'gloss' in t && t.gloss)));
    }
    if (id === 'zh-poetry') {
      assert.ok(buildLineView(draws[0], 0, [], []).tokenHint);
      assert.ok(draws.every(item => item.tokens.some(t => 'pinyin' in t && t.pinyin)));
    }
    if (id === 'full-benchmark') {
      assert.ok(draws.some(item => item.hanziCount > 0));
      assert.ok(draws.some(item => !item.hanziCount));
    }
  }
});

const EXPECTED_MINS: Record<string, number> = {
  'num-pure': 80,
  'sym-pure': 80,
  'num-ladder': 50,
  'pinky-symbols': 50,
  'right-shift': 50,
  'left-shift': 50,
  'zh-common': 200,
  'zh-words': 400,
  'zh-literature': 350,
  'zh-tech': 100,
  'en-common': 150,
  'en-words': 450,
  'en-tech': 100,
  'punct-zh-en': 200,
  'numbers-symbols': 200,
  'mixed-all': 150
};

test('loads all 16 built-in wordbanks with required counts and valid ASCII keys', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const byId = new Map(banks.map((b) => [b.id, b]));
  for (const [id, minCount] of Object.entries(EXPECTED_MINS)) {
    const bank = byId.get(id);
    assert.ok(bank, `missing bank ${id}`);
    assert.ok(bank.items.length >= minCount, `${id} has ${bank.items.length} < ${minCount}`);
    for (const item of bank.items) {
      assert.ok(item.tokens.length > 0, `empty tokens in ${id}`);
      assert.ok(item.targetText.length > 0, `empty targetText in ${id}`);
      for (const tok of item.tokens) {
        assert.ok(tok.display.length > 0, `empty display in ${id}`);
        assert.match(tok.keys, /^[\x20-\x7E]+$/, `non-ASCII keys ${JSON.stringify(tok.keys)} in ${id} (${tok.display})`);
      }
      if (bank.mode === 'zh') {
        assert.equal(
          item.tokens.some((t) => t.kind === 'space'),
          false,
          `zh bank ${id} should not force spaces between tokens: ${item.promptText}`
        );
      }
    }
  }
});

test('num-pure contains strictly digits 0-9 and spaces, covering all 10 digits', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const bank = banks.find((b) => b.id === 'num-pure');
  assert.ok(bank, 'missing bank num-pure');
  const seen = new Set<string>();
  for (const item of bank.items) {
    assert.match(item.targetText, /^[0-9 ]+$/, `non-digit in num-pure: ${JSON.stringify(item.targetText)}`);
    assert.match(item.promptText, /^[0-9 ]+$/, `non-digit prompt in num-pure: ${JSON.stringify(item.promptText)}`);
    for (const ch of item.targetText) {
      if (ch !== ' ') {
        seen.add(ch);
      }
    }
    for (const tok of item.tokens) {
      assert.ok(tok.kind === 'num' || tok.kind === 'space', `unexpected token kind ${tok.kind} in num-pure`);
    }
  }
  for (let d = 0; d <= 9; d++) {
    assert.ok(seen.has(String(d)), `num-pure missing digit ${d}`);
  }
});

test('sym-pure contains strictly ASCII symbols and spaces, covering all 32 US-ANSI symbols', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const bank = banks.find((b) => b.id === 'sym-pure');
  assert.ok(bank, 'missing bank sym-pure');
  const allSymbols = '!"#$%&\'()*+,-./:;<=>?@[\\]^_`{|}~';
  const seen = new Set<string>();
  for (const item of bank.items) {
    assert.match(
      item.targetText,
      /^[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E ]+$/,
      `non-symbol in sym-pure: ${JSON.stringify(item.targetText)}`
    );
    assert.match(
      item.promptText,
      /^[\x21-\x2F\x3A-\x40\x5B-\x60\x7B-\x7E ]+$/,
      `non-symbol prompt in sym-pure: ${JSON.stringify(item.promptText)}`
    );
    for (const ch of item.targetText) {
      if (ch !== ' ') {
        seen.add(ch);
      }
    }
    for (const tok of item.tokens) {
      assert.ok(tok.kind === 'punct' || tok.kind === 'space', `unexpected token kind ${tok.kind} in sym-pure`);
    }
  }
  for (const sym of allSymbols) {
    assert.ok(seen.has(sym), `sym-pure missing symbol ${JSON.stringify(sym)}`);
  }
});

test('mixed-all bank contains zh, en, num, punct, and space tokens', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const mixed = banks.find((b) => b.id === 'mixed-all');
  assert.ok(mixed);
  const kinds = new Set(mixed.items.flatMap((i) => i.tokens.map((t) => t.kind)));
  for (const k of ['zh', 'en', 'num', 'punct', 'space']) {
    assert.ok(kinds.has(k as any), `mixed-all missing kind ${k}`);
  }
});

test('zh polyphonic checks match expected context pinyin', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  const allZhText = banks
    .filter((b) => b.mode === 'zh' || b.mode === 'mixed')
    .flatMap((b) => b.items);
  const findPair = (phrase: string) => allZhText.find((i) => i.promptText.includes(phrase));
  const check = (phrase: string, expectedSubstr: string) => {
    const found = findPair(phrase);
    if (found) {
      assert.ok(
        found.targetText.includes(expectedSubstr),
        `expected ${phrase} to contain ${expectedSubstr}, got ${found.targetText}`
      );
    }
  };
  check('觉得', 'juede');
  check('重要', 'zhongyao');
  check('重复', 'chongfu');
  check('处理', 'chuli');
  check('了解', 'liaojie');
  check('一行', 'yihang');
  check('因为', 'yinwei');
  check('都会', 'douhui');
  check('调到', 'tiaodao');
  check('联调', 'liantiao');
  check('重试', 'chongshi');
  check('长列表', 'changliebiao');
  check('重构', 'chonggou');
  check('重排', 'chongpai');
  check('目标行', 'mubiaohang');
  check('按行追加', 'anhangzhuijia');
});

test('pickRandomBank never repeats currentId when multiple banks exist', () => {
  const banks = loadWordbanks(BUILTIN_DIR);
  let current = banks[0].id;
  for (let i = 0; i < 100; i++) {
    const next = pickRandomBank(banks, current);
    assert.notEqual(next.id, current);
    current = next.id;
  }
});

test('pickRandomItem uses a shuffle bag per bank so cycles have zero repeats and refill avoids lastIndex', () => {
  clearShuffleBags();
  const bank = {
    id: 'test-shuffle-bag',
    name: 'Shuffle Test',
    mode: 'en' as const,
    items: Array.from({ length: 10 }, (_, i) => normalizeItem({ text: `item${i}` }, 'en'))
  };

  // Run 3 full cycles and verify each cycle visits every item exactly once with no boundary repeat
  let last = -1;
  for (let cycle = 0; cycle < 3; cycle++) {
    const seen = new Set<number>();
    for (let i = 0; i < bank.items.length; i++) {
      const res = pickRandomItem(bank, last);
      assert.notEqual(res.index, last, `boundary/immediate repeat at cycle=${cycle} step=${i}`);
      assert.equal(seen.has(res.index), false, `duplicate ${res.index} inside cycle ${cycle}`);
      seen.add(res.index);
      last = res.index;
    }
    assert.equal(seen.size, bank.items.length);
  }

  // Replacing items with same length but different content resets the bag cleanly
  const refreshed = {
    ...bank,
    items: Array.from({ length: 10 }, (_, i) => normalizeItem({ text: `new${i}` }, 'en'))
  };
  const refreshedSeen = new Set<number>();
  for (let i = 0; i < refreshed.items.length; i++) {
    const res = pickRandomItem(refreshed, last);
    assert.equal(refreshedSeen.has(res.index), false);
    refreshedSeen.add(res.index);
    last = res.index;
  }
  assert.equal(refreshedSeen.size, refreshed.items.length);
});

test('mapZhPunctuation maps Chinese punctuation to ASCII keys', () => {
  const cases: Array<[string, string]> = [
    ['，', ','], ['。', '.'], ['！', '!'], ['？', '?'], ['；', ';'],
    ['：', ':'], ['、', '\\'], ['（', '('], ['）', ')'], ['“', '"'],
    ['”', '"'], ['‘', "'"], ['’', "'"], ['—', '-'], ['《', '<'],
    ['》', '>'], ['【', '['], ['】', ']']
  ];
  for (const [src, dst] of cases) {
    assert.equal(mapZhPunctuation(src), dst);
  }
});

test('normalizeItem splits en text into word and space tokens', () => {
  const item = normalizeItem({ text: 'static bool parse(int n)' }, 'en');
  assert.equal(item.promptText, 'static bool parse(int n)');
  assert.equal(item.targetText, 'static bool parse(int n)');
  assert.equal(item.hanziCount, 0);
  assert.deepEqual(
    item.tokens.map((t) => [t.display, t.kind]),
    [
      ['static', 'en'],
      [' ', 'space'],
      ['bool', 'en'],
      [' ', 'space'],
      ['parse(int', 'en'],
      [' ', 'space'],
      ['n)', 'en']
    ]
  );
});

test('loadWordbanks merges custom user dir and ignores malformed JSON', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'st-banks-'));
  try {
    fs.writeFileSync(path.join(tmp, 'broken.json'), '{not valid json', 'utf8');
    fs.writeFileSync(
      path.join(tmp, 'custom.json'),
      JSON.stringify({
        id: 'user-custom',
        name: '自定义测试',
        mode: 'en',
        items: [{ text: 'hello world' }]
      }),
      'utf8'
    );
    const banks = loadWordbanks(BUILTIN_DIR, tmp);
    assert.ok(banks.some((b) => b.id === 'user-custom'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('loadWordbanks rejects reserved user bank ids, directories, control chars, and oversized items', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'st-banks-val-'));
  try {
    const warnings: string[] = [];
    // Directory masquerading as .json
    fs.mkdirSync(path.join(tmp, 'dir.json'));
    // Attempt to hijack reserved weak-drill id
    fs.writeFileSync(
      path.join(tmp, 'hijack.json'),
      JSON.stringify({ id: 'weak-drill', name: 'Fake', mode: 'en', items: [{ text: 'abc' }] }),
      'utf8'
    );
    // Control chars in display and oversized items are filtered out
    fs.writeFileSync(
      path.join(tmp, 'mixed-valid.json'),
      JSON.stringify({
        id: 'user-filtered',
        name: 'Filtered',
        mode: 'en',
        items: [
          { tokens: [{ display: 'bad\nline', keys: 'bad', kind: 'en' }] },
          { text: 'a'.repeat(MAX_ITEM_TARGET_LENGTH + 5) },
          { text: 'clean item' }
        ]
      }),
      'utf8'
    );

    const banks = loadWordbanks(BUILTIN_DIR, tmp, (w) => warnings.push(w));
    assert.equal(banks.some((b) => b.id === 'weak-drill'), false);
    assert.ok(warnings.some((w) => w.includes('reserved id')));

    const filtered = banks.find((b) => b.id === 'user-filtered');
    assert.ok(filtered);
    assert.equal(filtered.items.length, 1);
    assert.equal(filtered.items[0].targetText, 'clean item');

    const tooManyTokens = normalizeItem(
      { tokens: Array.from({ length: MAX_ITEM_TOKENS + 1 }, () => ({ display: 'a', keys: 'a', kind: 'en' as const })) },
      'en'
    );
    assert.equal(isValidItem(tooManyTokens), false);

    // RNG clamp safety
    assert.ok(pickRandomBank(banks, null, () => -5));
    assert.ok(pickRandomBank(banks, null, () => 1));
    assert.ok(pickRandomBank(banks, null, () => Number.NaN));
    assert.ok(pickRandomItem(filtered, -1, () => 1));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('loadWordbanks caches unchanged files, invalidates on edit, evicts on delete, and isolates caller mutations', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'st-banks-cache-'));
  try {
    const filePath = path.join(tmp, 'cached.json');
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        id: 'user-cached',
        name: 'Cache V1',
        mode: 'en',
        items: [{ text: 'first version' }]
      }),
      'utf8'
    );

    const first = loadWordbanks(BUILTIN_DIR, tmp).find((b) => b.id === 'user-cached');
    assert.ok(first);
    assert.equal(first.items.length, 1);
    assert.equal(first.items[0].targetText, 'first version');

    // Mutating returned items array must not corrupt the module cache.
    first.items.push(normalizeItem({ text: 'mutated' }, 'en'));

    // Reloading via a different path representation (relative/case) still hits cache cleanly without mutation leak.
    const altDir = process.platform === 'win32' ? tmp.toUpperCase() : path.join(tmp, '.');
    const second = loadWordbanks(BUILTIN_DIR, altDir).find((b) => b.id === 'user-cached');
    assert.ok(second);
    assert.equal(second.items.length, 1);
    assert.equal(second.items[0].targetText, 'first version');

    // Editing file content/mtime invalidates the cache immediately.
    fs.writeFileSync(
      filePath,
      JSON.stringify({
        id: 'user-cached',
        name: 'Cache V2',
        mode: 'en',
        items: [{ text: 'second version updated' }, { text: 'extra line' }]
      }),
      'utf8'
    );
    const future = new Date(Date.now() + 5000);
    fs.utimesSync(filePath, future, future);

    const third = loadWordbanks(BUILTIN_DIR, tmp).find((b) => b.id === 'user-cached');
    assert.ok(third);
    assert.equal(third.name, 'Cache V2');
    assert.equal(third.items.length, 2);
    assert.equal(third.items[0].targetText, 'second version updated');

    // Deleting the file evicts it from the cache even across case/path variants.
    fs.unlinkSync(filePath);
    const fourth = loadWordbanks(BUILTIN_DIR, altDir).find((b) => b.id === 'user-cached');
    assert.equal(fourth, undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('normalizeItem validates token kind and rejects entire item when any token is malformed', () => {
  const invalidKind = normalizeItem(
    {
      tokens: [
        { display: '123', keys: '123', kind: 'bogus' as any },
        { display: '汉', keys: 'han', kind: 'invalid' as any },
        { display: ' ', keys: ' ', kind: 'nope' as any }
      ]
    },
    'mixed'
  );
  assert.deepEqual(
    invalidKind.tokens.map((t) => t.kind),
    ['num', 'zh', 'space']
  );

  const partialMalformed = normalizeItem(
    {
      tokens: [
        { display: 'good', keys: 'good', kind: 'en' },
        { display: '', keys: 'bad', kind: 'en' }
      ]
    },
    'en'
  );
  assert.equal(isValidItem(partialMalformed), false);
  assert.equal(partialMalformed.tokens.length, 0);
});
