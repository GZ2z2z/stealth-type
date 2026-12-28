import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLineView, getDisplayWidth } from '../src/layout';
import { normalizeItem } from '../src/wordbanks';

test('getDisplayWidth handles CJK Extension B surrogate pairs and mixed ASCII', () => {
  assert.equal(getDisplayWidth('𠮷'), 2);
  assert.equal(getDisplayWidth('a𠮷b'), 4);
  assert.equal(getDisplayWidth(''), 0);
});

test('getDisplayWidth counts zero-width combining/control marks as 0 and emoji ranges as 2', () => {
  assert.equal(getDisplayWidth('e\u0301'), 1);
  assert.equal(getDisplayWidth('\u1ab0\u1dc0\u20d0\ufe0f\ufe20\u200b\u200c\u200d\ufeff'), 0);
  assert.equal(getDisplayWidth('\u{1f600}'), 2);
  assert.equal(getDisplayWidth('\u{1f680}\ufe0f'), 2);
  assert.equal(getDisplayWidth('\u2600'), 2);
  assert.equal(getDisplayWidth('\u2705'), 2);
  assert.equal(getDisplayWidth('a\u{1f600}b'), 4);
});

test('buildLineView preserves column alignment across 0-key display tokens', () => {
  const item = {
    promptText: 'a注中b',
    targetText: 'ab',
    hanziCount: 2,
    tokens: [
      { display: 'a', keys: 'a', kind: 'en' as const },
      { display: '注', keys: '', kind: 'zh' as const },
      { display: '中', keys: '', kind: 'zh' as const },
      { display: 'b', keys: 'b', kind: 'en' as const }
    ]
  };
  const view = buildLineView(item, 2, ['a', 'b'], ['correct', 'correct']);
  // Line 1 widths before 'b': 'a'(1) + gap(1) + '注'(2) + '中'(2) + gap(1) = 7ch
  // Line 2 key 'a' occupies 1ch + padRightCh(6) = 7ch
  assert.equal(view.slots[0].gapAfterCh, 1);
  assert.equal(view.slots[1].slotCh, 2);
  assert.equal(view.slots[2].slotCh, 2);
  assert.equal(view.slots[2].gapAfterCh, 1);
  assert.equal(view.visibleKeys[0].padRightCh, 6);
  assert.equal(view.visibleKeys[1].padRightCh, 0);
});

test('buildLineView honors showDirectionHint=false and shows empty fingerLabel when line completed cleanly', () => {
  const item = normalizeItem({ text: 'q!' }, 'en');
  const v0WithDir = buildLineView(item, 0, [], ['pending', 'pending'], true);
  assert.equal(v0WithDir.fingerLabel, '左1↑');

  const v0NoDir = buildLineView(item, 0, [], ['pending', 'pending'], false);
  assert.equal(v0NoDir.fingerLabel, '左1');

  const vDoneClean = buildLineView(item, 2, ['q', '!'], ['correct', 'correct'], true);
  assert.equal(vDoneClean.fingerLabel, '');
  assert.equal(vDoneClean.visibleKeys.length, 2);

  const vDoneErr = buildLineView(item, 2, ['q', '1'], ['correct', 'error'], true);
  assert.equal(vDoneErr.fingerLabel, '退格');
});

test('buildLineView inserts mixed gap between zh and num tokens in both directions', () => {
  const item = normalizeItem(
    {
      tokens: [
        { display: '第', keys: 'di', kind: 'zh' },
        { display: '42', keys: '42', kind: 'num' },
        { display: '行', keys: 'hang', kind: 'zh' }
      ]
    },
    'mixed'
  );
  const view = buildLineView(item, 4, ['d', 'i', '4', '2'], ['correct', 'correct', 'correct', 'correct']);
  assert.equal(view.slots[0].gapAfterCh, 1);
  assert.equal(view.slots[1].gapAfterCh, 1);
  assert.equal(view.slots[2].gapAfterCh, 0);
  assert.equal(view.visibleKeys[1].padRightCh, 1);
  assert.equal(view.visibleKeys[3].padRightCh, 1);
});
