import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLineView, getDisplayWidth } from '../src/layout';
import { normalizeItem } from '../src/wordbanks';

test('getDisplayWidth handles CJK Extension B surrogate pairs and mixed ASCII', () => {
  assert.equal(getDisplayWidth('𠮷'), 2);
  assert.equal(getDisplayWidth('a𠮷b'), 4);
  assert.equal(getDisplayWidth(''), 0);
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
