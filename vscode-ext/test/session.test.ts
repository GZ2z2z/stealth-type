import test from 'node:test';
import assert from 'node:assert/strict';
import { buildLineView, getDisplayWidth } from '../src/layout';
import { TypingSession } from '../src/session';
import { normalizeItem } from '../src/wordbanks';

test('getDisplayWidth counts fullwidth CJK/punct as 2 and ASCII as 1', () => {
  assert.equal(getDisplayWidth('况'), 2);
  assert.equal(getDisplayWidth('。'), 2);
  assert.equal(getDisplayWidth('a'), 1);
  assert.equal(getDisplayWidth('kuang'), 5);
  assert.equal(getDisplayWidth('这a。'), 5);
});

test('Way A truncates visibleKeys to typed chars plus single next char', () => {
  const item = normalizeItem(
    { tokens: [{ display: '这', keys: 'zhe', kind: 'zh' }, { display: '只', keys: 'zhi', kind: 'zh' }] },
    'zh'
  );
  const view = buildLineView(item, 2, ['correct', 'correct', 'pending', 'pending', 'pending', 'pending'], false);
  assert.equal(view.visibleKeys.map((k) => k.ch).join(''), 'zhe');
  assert.equal(view.visibleKeys[0].state, 'correct');
  assert.equal(view.visibleKeys[1].state, 'correct');
  assert.equal(view.visibleKeys[2].state, 'pending');
  assert.equal(view.fingerLabel, '左3'); // 'e' = 左3
  assert.equal(view.slots[0].isHighlighted, true);
  assert.equal(view.slots[1].isHighlighted, false);
});

test('slot alignment pads shorter keys under fullwidth CJK and punctuation without extra spaces', () => {
  const item = normalizeItem(
    {
      tokens: [
        { display: '况', keys: 'kuang', kind: 'zh' },
        { display: '啊', keys: 'a', kind: 'zh' },
        { display: '。', keys: '.', kind: 'punct' }
      ]
    },
    'zh'
  );
  const view = buildLineView(item, 6, Array(7).fill('pending'), false);
  assert.equal(view.slots[0].slotCh, 5); // kuang (5) vs 况 (2)
  assert.equal(view.slots[1].slotCh, 2); // a (1) vs 啊 (2)
  assert.equal(view.slots[2].slotCh, 2); // . (1) vs 。 (2)
  assert.equal(view.visibleKeys[5].padRightCh, 1); // 'a' padded +1ch
  assert.equal(view.visibleKeys[6].padRightCh, 1); // '.' padded +1ch
});

test('mixed Hanzi-to-English transition adds visual gap without requiring space keystroke', () => {
  const item = normalizeItem(
    {
      tokens: [
        { display: '按', keys: 'an', kind: 'zh' },
        { display: 'Alt+R', keys: 'Alt+R', kind: 'en' }
      ]
    },
    'mixed'
  );
  const view = buildLineView(item, 2, Array(7).fill('pending'), false);
  assert.equal(view.slots[0].gapAfterCh, 1);
  assert.equal(view.visibleKeys[1].padRightCh, 1);
  assert.equal(view.slots[1].isHighlighted, true); // whole 'Alt+R' word highlighted
});

test('in-place retry marks error red, advances yellow on fix, and computes exact accuracy metrics', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  const item = normalizeItem({ text: 'test' }, 'en');
  session.startLine(item, 'l1');

  // 't' correct
  let r = session.handleInput('t');
  assert.equal(r.accepted, true);
  assert.equal(r.event?.correct, true);
  assert.equal(session.getView()?.cursorIndex, 1);

  // 'e' wrong x3
  now += 200;
  for (let i = 0; i < 3; i++) {
    r = session.handleInput('x');
    assert.equal(r.accepted, false);
    assert.equal(r.event?.correct, false);
    assert.equal(session.getView()?.cursorIndex, 1);
    assert.equal(session.getView()?.visibleKeys[1].state, 'error');
    now += 100;
  }

  // 'e' corrected
  r = session.handleInput('e');
  assert.equal(r.accepted, true);
  assert.equal(r.event?.wasCorrected, true);
  assert.equal(session.getView()?.visibleKeys[1].state, 'corrected');

  // 's', 't' finish line
  now += 200;
  session.handleInput('s');
  now += 200;
  r = session.handleInput('t');
  assert.equal(r.lineCompleted, true);
  assert.ok(r.completedLine);
  assert.equal(r.completedLine.charCount, 4);
  assert.equal(r.completedLine.totalKeystrokes, 7);
  assert.equal(r.completedLine.errorCount, 3);
  assert.equal(r.completedLine.correctedCount, 1);
  assert.equal(r.completedLine.accuracy, 0.75);
  assert.ok(Math.abs(r.completedLine.keystrokeAccuracy - 4 / 7) < 1e-6);
});

test('idle pause > 5000ms is excluded from duration and CPM/WPM', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');

  session.handleInput('a');
  now += 60000; // 60s pause should be excluded
  const r = session.handleInput('b');
  assert.equal(r.lineCompleted, true);
  assert.ok(r.completedLine);
  assert.ok(r.completedLine.durationMs <= 1000, `expected pause excluded, got ${r.completedLine.durationMs}ms`);
});

test('multi-char burst processes sequentially, Shift mismatch logs possibleShiftMiss, CJK IME is ignored', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'Sab' }, 'en'), 'l1');

  // Non-ASCII IME ignored safely
  const ime = session.handleInput('中');
  assert.equal(ime.ignored, true);
  assert.equal(session.getView()?.cursorIndex, 0);

  // Lowercase 's' for 'S' marks error + possibleShiftMiss
  const shiftMiss = session.handleInput('s');
  assert.equal(shiftMiss.accepted, false);
  assert.equal(shiftMiss.event?.possibleShiftMiss, true);
  assert.equal(shiftMiss.event?.shiftFinger, '右5');
  assert.equal(shiftMiss.event?.finger, '左2');

  // Multi-char burst "Sa" processes 'S' then 'a'
  const outcomes = session.handleTextBurst('Sa');
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[0].accepted, true);
  assert.equal(outcomes[0].event?.wasCorrected, true);
  assert.equal(outcomes[1].accepted, true);
  assert.equal(session.getView()?.cursorIndex, 2);
});

test('finishSession aggregates completed lines accurately', () => {
  let now = 0;
  const session = new TypingSession('en-common', '英文常用', () => now);
  session.startLine(normalizeItem({ text: 'abcd' }, 'en'), 'l1');
  now = 500; session.handleInput('a');
  now = 1000; session.handleInput('b');
  now = 1500; session.handleInput('c');
  now = 2000; session.handleInput('d');

  const summary = session.finishSession();
  assert.equal(summary.totalChars, 4);
  assert.equal(summary.totalKeystrokes, 4);
  assert.equal(summary.errorCount, 0);
  assert.equal(summary.correctedCount, 0);
  assert.equal(summary.accuracy, 1);
  assert.ok(summary.avgCpm > 0);
  assert.ok(Math.abs(summary.avgWpm - summary.avgCpm / 5) < 1e-6);
});
