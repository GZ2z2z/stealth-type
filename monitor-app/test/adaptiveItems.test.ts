import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  hashLineKey,
  normalizeLineKey,
  selectAdaptiveItems
} from '../src/typing/adaptiveItems';
import type { WordbankData, WordbankItem } from '../src/types';

function makeEnItem(text: string): WordbankItem {
  const parts = text.split(/( )/).filter((p) => p.length > 0);
  return {
    tokens: parts.map((p) => ({
      display: p,
      keys: p,
      kind: p === ' ' ? 'space' : 'en'
    })),
    promptText: text,
    targetText: text,
    hanziCount: 0
  };
}

function makeZhItem(hanzi: string, pinyin: string): WordbankItem {
  return {
    tokens: [{ display: hanzi, keys: pinyin, kind: 'zh', pinyin }],
    promptText: hanzi,
    targetText: pinyin,
    hanziCount: hanzi.length
  };
}

describe('adaptiveItems - A07..A09', () => {
  it('A07: deduplicates by exact NFC targetText, preserves case/punct/spaces, enforces recent 40, and never pads short banks', () => {
    const decomposed = 'cafe\u0301';
    const composed = 'caf\u00e9';
    assert.equal(normalizeLineKey(decomposed), normalizeLineKey(composed));
    assert.equal(hashLineKey(decomposed), hashLineKey(composed));
    assert.notEqual(hashLineKey('Abc'), hashLineKey('abc'));
    assert.notEqual(hashLineKey('a, b'), hashLineKey('a. b'));
    assert.notEqual(hashLineKey('a  b'), hashLineKey('a b'));

    // Short bank with case, punct, spacing, NFC dup, empty target, and homophone pinyin
    const bank: WordbankData = {
      id: 'en-common',
      name: '测试库',
      mode: 'en',
      items: [
        makeEnItem(''),
        makeEnItem(decomposed),
        makeEnItem(composed), // NFC duplicate of previous
        makeEnItem('Abc'),
        makeEnItem('abc'), // different case -> distinct
        makeEnItem('a  b'),
        makeEnItem('a b'), // different space count -> distinct
        makeEnItem('a, b'),
        makeEnItem('a. b'), // different punct -> distinct
        makeZhItem('事', 'shi'),
        makeZhItem('是', 'shi') // same target pinyin -> deduped
      ]
    };

    const all = selectAdaptiveItems(bank, {
      requestBankId: 'en-common',
      targetCount: 20,
      recentLineKeys: []
    });
    assert.deepEqual(
      all.items.map((it) => it.targetText),
      [decomposed, 'Abc', 'abc', 'a  b', 'a b', 'a, b', 'a. b', 'shi']
    );

    // Only 2 unique lines when requesting 3 -> returns 2, NEVER modulo-wraps duplicates
    const shortBank: WordbankData = {
      id: 'en-common',
      name: '短库',
      mode: 'en',
      items: [makeEnItem('one'), makeEnItem('two'), makeEnItem('one')]
    };
    const shortRes = selectAdaptiveItems(shortBank, {
      requestBankId: 'en-common',
      targetCount: 3,
      recentLineKeys: []
    });
    assert.deepEqual(shortRes.items.map((i) => i.targetText), ['one', 'two']);

    // Recent 40 global cross-bank avoidance
    const recent40 = Array.from({ length: 40 }, (_, i) => hashLineKey(`line-${i}`));
    const bigBank: WordbankData = {
      id: 'zh-common',
      name: '大库',
      mode: 'zh',
      items: Array.from({ length: 45 }, (_, i) => makeEnItem(`line-${i}`))
    };
    const freshPick = selectAdaptiveItems(bigBank, {
      requestBankId: 'zh-common',
      targetCount: 3,
      recentLineKeys: recent40
    });
    assert.deepEqual(freshPick.items.map((i) => i.targetText), ['line-40', 'line-41', 'line-42']);
  });

  it('A08: weak-drill keeps backend priority order, falls back to least-recently practiced, and preserves full tokens', () => {
    const t0: WordbankItem = {
      tokens: [{ display: '高', keys: 'gao', kind: 'zh', pinyin: 'gāo', gloss: 'high' }],
      promptText: '高',
      targetText: 'gao',
      hanziCount: 1
    };
    const t1: WordbankItem = {
      tokens: [{ display: '中', keys: 'zhong', kind: 'zh', pinyin: 'zhōng' }],
      promptText: '中',
      targetText: 'zhong',
      hanziCount: 1
    };
    const t2: WordbankItem = {
      tokens: [{ display: '低', keys: 'di', kind: 'zh', pinyin: 'dī' }],
      promptText: '低',
      targetText: 'di',
      hanziCount: 1
    };
    const t3: WordbankItem = {
      tokens: [{ display: '末', keys: 'mo', kind: 'zh', pinyin: 'mò' }],
      promptText: '末',
      targetText: 'mo',
      hanziCount: 1
    };

    const bank: WordbankData = {
      id: 'weak-drill',
      name: '强化弱项',
      mode: 'mixed',
      items: [t0, t1, t2, t3]
    };

    // First 2 already practiced -> picks 3rd and 4th in priority order
    const pick1 = selectAdaptiveItems(bank, {
      requestBankId: 'weak-drill',
      targetCount: 2,
      recentLineKeys: [hashLineKey('gao'), hashLineKey('zhong')],
      staticOffset: 3 // dynamic bank MUST ignore staticOffset!
    });
    assert.equal(pick1.isDynamic, true);
    assert.equal(pick1.nextStaticOffset, undefined);
    assert.deepEqual(pick1.items, [t2, t3]);

    // All 4 practiced (oldest: mo, then zhong, then gao, newest: di) -> falls back oldest-first
    const pick2 = selectAdaptiveItems(bank, {
      requestBankId: 'weak-drill',
      targetCount: 2,
      recentLineKeys: [
        hashLineKey('mo'),
        hashLineKey('zhong'),
        hashLineKey('gao'),
        hashLineKey('di')
      ]
    });
    assert.deepEqual(pick2.items, [t3, t1]);
    assert.equal(pick2.items[1], t1);

    // Pure English word overlap secondary sort skips pattern lines & prioritizes lower overlap
    const enPool: WordbankData = {
      id: 'en-top-1k',
      name: '英文 Top 1000',
      mode: 'en',
      items: [
        makeEnItem('alpha beta gamma'),
        makeEnItem('alpha delta omega'),
        makeEnItem('zebra mango tulip')
      ]
    };
    const overlapPick = selectAdaptiveItems(enPool, {
      requestBankId: 'en-top-1k',
      targetCount: 2,
      recentLineKeys: [],
      recentEnglishWords: new Set(['alpha', 'beta', 'gamma'])
    });
    assert.deepEqual(
      overlapPick.items.map((i) => i.targetText),
      ['zebra mango tulip', 'alpha delta omega']
    );

    // Confusion drill preserves intentional pattern lines at the front while sorting word lines by overlap
    const confBank: WordbankData = {
      id: 'confusion-b-v',
      name: '混淆专练 b / v',
      mode: 'en',
      items: [
        makeEnItem('bv vb bb vv'),
        makeEnItem('brave vibrant'),
        makeEnItem('above shovel')
      ]
    };
    const confPick = selectAdaptiveItems(confBank, {
      requestBankId: 'confusion:b:v',
      targetCount: 2,
      recentLineKeys: [],
      recentEnglishWords: new Set(['brave', 'vibrant'])
    });
    assert.deepEqual(
      confPick.items.map((i) => i.targetText),
      ['bv vb bb vv', 'above shovel']
    );
  });

  it('A09: static bank starts at 0 on first entry and rotates by original index even when targetLines changes', () => {
    const bank: WordbankData = {
      id: 'pinky-symbols',
      name: '右小指符号',
      mode: 'en',
      items: Array.from({ length: 7 }, (_, i) => makeEnItem(`sym-${i}`))
    };

    const g1 = selectAdaptiveItems(bank, {
      requestBankId: 'pinky-symbols',
      targetCount: 2,
      recentLineKeys: []
    });
    assert.equal(g1.isDynamic, false);
    assert.deepEqual(g1.items.map((i) => i.targetText), ['sym-0', 'sym-1']);
    assert.deepEqual(g1.origIndices, [0, 1]);
    assert.equal(g1.nextStaticOffset, 2);

    // Target count changes from 2 to 4, starting from exact saved offset 2
    const g2 = selectAdaptiveItems(bank, {
      requestBankId: 'pinky-symbols',
      targetCount: 4,
      recentLineKeys: [hashLineKey('sym-0'), hashLineKey('sym-1')],
      staticOffset: g1.nextStaticOffset
    });
    assert.deepEqual(g2.items.map((i) => i.targetText), ['sym-2', 'sym-3', 'sym-4', 'sym-5']);
    assert.equal(g2.nextStaticOffset, 6);

    // Wraps cleanly across end of array without losing position
    const g3 = selectAdaptiveItems(bank, {
      requestBankId: 'pinky-symbols',
      targetCount: 2,
      recentLineKeys: g2.items.map((i) => hashLineKey(i.targetText)),
      staticOffset: g2.nextStaticOffset
    });
    assert.deepEqual(g3.items.map((i) => i.targetText), ['sym-6', 'sym-0']);
    assert.equal(g3.nextStaticOffset, 1);
  });
});
