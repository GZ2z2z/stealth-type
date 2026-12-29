import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { drawPracticeSet, clearPracticeDraws, markPracticeLineShown } from '../src/typing/practiceDraw';
import { hashLineKey } from '../src/typing/adaptiveItems';
import type { WordbankData } from '../src/types';

function bank(id: string, targets: string[]): WordbankData {
  return {
    id, name: id, mode: 'en',
    items: targets.map(targetText => ({ targetText, promptText: targetText, tokens: [], hanziCount: 0 }))
  };
}

function draw(data: WordbankData, count = 6, recent: string[] = []) {
  return drawPracticeSet(data, {
    requestBankId: data.id,
    targetCount: count,
    recentLineKeys: recent.map(hashLineKey)
  }, () => 0.38);
}

test('each built-in static bank deals every target before repeating, including across uneven batches', () => {
  clearPracticeDraws();
  const ids = [
    'en-common', 'en-tech', 'en-words', 'left-shift', 'mixed-all', 'num-ladder',
    'num-pure', 'numbers-symbols', 'pinky-symbols', 'punct-zh-en', 'right-shift',
    'sym-pure', 'zh-common', 'zh-literature', 'zh-tech', 'zh-words'
  ];
  for (const id of ids) {
    const file = resolve(__dirname, '../../src-tauri/wordbanks', id + '.json');
    const data: WordbankData = JSON.parse(readFileSync(file, 'utf8'));
    const targets = new Set(data.items.map(item => item.targetText.normalize('NFC')));
    const dealt: string[] = [];
    let previous = new Set<string>();
    while (dealt.length < targets.size) {
      const round = draw(data);
      const lines = round.items.map(item => item.targetText.normalize('NFC'));
      assert.equal(new Set(lines).size, 6, id);
      assert.ok(lines.every(t => !previous.has(t)), id);
      previous = new Set(lines);
      dealt.push(...lines);
    }
    assert.deepEqual(new Set(dealt.slice(0, targets.size)), targets, id);
  }
});

test('mixed group sizes and intervening banks preserve the random cycle; clearing resets it', () => {
  clearPracticeDraws();
  const data = bank('custom-a', Array.from({ length: 19 }, (_, i) => String(i)));
  const other = bank('custom-b', ['x', 'y']);
  const original = [...data.items];
  const indices: number[] = [];
  for (let i = 0; i < 15; i++) {
    const result = draw(data, i % 2 ? 3 : 6);
    indices.push(...result.origIndices);
    result.items.forEach((item, j) => assert.equal(item, original[result.origIndices[j]!]));
    assert.equal(new Set(result.pool).size, original.length);
    draw(other);
  }
  for (let offset = 0; offset < 57; offset += 19) {
    assert.equal(new Set(indices.slice(offset, offset + 19)).size, 19);
  }
  assert.deepEqual(original, data.items);
  assert.notEqual(indices.slice(0, 6).join(), '0,1,2,3,4,5');
  clearPracticeDraws();
  assert.deepEqual(draw(data).origIndices, indices.slice(0, 6));
});

test('small pools never pad duplicate lines or repeat the opening target when alternatives exist', () => {
  const small = bank('custom-short', ['', 'A', 'A', 'a', 'e\u0301', 'é']);
  const first = draw(small);
  assert.equal(first.items.length, 3);
  assert.notEqual(draw(small).items[0]!.targetText, first.items[0]!.targetText);
  assert.equal(draw(bank('single', ['x'])).items.length, 1);
  assert.equal(draw(bank('empty', [])).items.length, 0);
});

test('generated pools avoid seen targets across reshuffles, preserve weak priority and completed-line cooldown', () => {
  clearPracticeDraws();
  const data = bank('weak-drill', ['a','b','c','d','e','f','g','h','i']);
  assert.deepEqual(draw(data, 3).origIndices.sort(), [0, 1, 2]);
  assert.deepEqual(draw(data, 3, ['d']).origIndices.sort(), [4, 5, 6]);
  const generated = bank('en-top-1k', data.items.map(item => item.targetText));
  const seen = new Set(draw(generated, 4).items);
  generated.items.reverse();
  assert.ok(draw(generated, 4).items.every(item => !seen.has(item)));
});

test('markPracticeLineShown records sprint/survival continuation lines so the next open skips them', () => {
  clearPracticeDraws();
  const data = bank('custom-sprint', Array.from({ length: 12 }, (_, i) => `s-${i}`));
  const initial = draw(data, 6);
  const initialSet = new Set(initial.items.map((item) => item.targetText));
  const extraTargets = data.items
    .map((item) => item.targetText)
    .filter((t) => !initialSet.has(t))
    .slice(0, 3);
  for (const t of extraTargets) {
    markPracticeLineShown(data.id, data.id, t, false);
  }
  const next = draw(data, 3);
  for (const item of next.items) {
    assert.ok(!initialSet.has(item.targetText));
    assert.ok(!extraTargets.includes(item.targetText));
  }
  clearPracticeDraws();
});
