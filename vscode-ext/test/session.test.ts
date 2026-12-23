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

test('Way A keeps typed chars and shows a blank highlighted slot for the next letter', () => {
  const item = normalizeItem(
    { tokens: [{ display: '这', keys: 'zhe', kind: 'zh' }, { display: '只', keys: 'zhi', kind: 'zh' }] },
    'zh'
  );
  const view = buildLineView(item, 2, ['z', 'h'], ['correct', 'correct']);
  assert.equal(view.visibleKeys.length, 3);
  assert.equal(view.visibleKeys[0].ch, 'z');
  assert.equal(view.visibleKeys[0].state, 'correct');
  assert.equal(view.visibleKeys[1].ch, 'h');
  assert.equal(view.visibleKeys[1].state, 'correct');
  // Next letter itself is hidden: empty highlighted slot
  assert.equal(view.visibleKeys[2].ch, ' ');
  assert.equal(view.visibleKeys[2].state, 'pending');
  assert.equal(view.fingerLabel, '左3↑'); // 'e' = 左3↑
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
  const view = buildLineView(item, 6, ['k', 'u', 'a', 'n', 'g', 'a'], Array(6).fill('correct'));
  assert.equal(view.slots[0].slotCh, 5); // kuang (5) vs 况 (2)
  assert.equal(view.slots[1].slotCh, 2); // a (1) vs 啊 (2)
  assert.equal(view.slots[2].slotCh, 2); // . (1) vs 。 (2)
  assert.equal(view.visibleKeys[5].padRightCh, 1); // 'a' padded +1ch
  assert.equal(view.visibleKeys[6].ch, ' '); // blank highlighted slot for '.'
  assert.equal(view.visibleKeys[6].padRightCh, 1); // padded +1ch to align under 。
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
  const view = buildLineView(item, 2, ['a', 'n'], ['correct', 'correct']);
  assert.equal(view.slots[0].gapAfterCh, 1);
  assert.equal(view.visibleKeys[1].padRightCh, 1);
  assert.equal(view.slots[1].isHighlighted, true); // whole 'Alt+R' word highlighted
});

test('wrong char prints red and advances; backspace deletes; retyping right char turns yellow', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  const item = normalizeItem({ text: 'test' }, 'en');
  session.startLine(item, 'l1');

  // 't' correct
  let r = session.handleInput('t');
  assert.equal(r.accepted, true);
  assert.equal(r.event?.correct, true);
  assert.equal(session.getView()?.cursorIndex, 1);
  assert.equal(session.getView()?.visibleKeys[1].ch, ' ');
  assert.equal(session.getView()?.visibleKeys[1].state, 'pending');

  // Type wrong 'x' at index 1: displays 'x' red and advances to index 2
  now += 200;
  r = session.handleInput('x');
  assert.equal(r.accepted, false);
  assert.equal(r.event?.correct, false);
  assert.equal(session.getView()?.cursorIndex, 2);
  assert.equal(session.getView()?.visibleKeys[1].ch, 'x');
  assert.equal(session.getView()?.visibleKeys[1].state, 'error');
  assert.equal(session.getView()?.visibleKeys[2].ch, ' '); // blank slot for 's'

  // Backspace deletes 'x', returns to index 1
  assert.equal(session.handleBackspace(), true);
  assert.equal(session.getView()?.cursorIndex, 1);
  assert.equal(session.getView()?.visibleKeys.length, 2); // 't' + blank slot

  // Retype wrong 'q' then backspace again
  now += 100;
  session.handleInput('q');
  assert.equal(session.getView()?.visibleKeys[1].ch, 'q');
  assert.equal(session.getView()?.visibleKeys[1].state, 'error');
  session.handleBackspace();

  // Retype correct 'e' -> turns yellow (corrected)
  now += 100;
  r = session.handleInput('e');
  assert.equal(r.accepted, true);
  assert.equal(r.event?.wasCorrected, true);
  assert.equal(session.getView()?.visibleKeys[1].ch, 'e');
  assert.equal(session.getView()?.visibleKeys[1].state, 'corrected');

  // Finish 's', 't'
  now += 200;
  session.handleInput('s');
  now += 200;
  r = session.handleInput('t');
  assert.equal(r.lineCompleted, true);
  assert.ok(r.completedLine);
  assert.equal(r.completedLine.charCount, 4);
  assert.equal(r.completedLine.totalKeystrokes, 6); // t, x, q, e, s, t
  assert.equal(r.completedLine.errorCount, 2);
  assert.equal(r.completedLine.correctedCount, 1);
  assert.equal(r.completedLine.accuracy, 0.75);
  assert.ok(Math.abs(r.completedLine.keystrokeAccuracy - 4 / 6) < 1e-6);
});

test('line with unfixed error does not complete at end and hints backspace', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');

  session.handleInput('a');
  now += 200;
  const wrongEnd = session.handleInput('z');
  assert.equal(wrongEnd.lineCompleted, false);
  assert.equal(session.getView()?.cursorIndex, 2);
  assert.equal(session.getView()?.visibleKeys[1].ch, 'z');
  assert.equal(session.getView()?.visibleKeys[1].state, 'error');
  assert.equal(session.getView()?.fingerLabel, '退格');

  // Extra input past end is ignored safely
  const extra = session.handleInput('b');
  assert.equal(extra.ignored, true);
  assert.equal(session.getView()?.cursorIndex, 2);

  // Backspace and fix completes the line
  assert.equal(session.handleBackspace(), true);
  const fixed = session.handleInput('b');
  assert.equal(fixed.lineCompleted, true);
  assert.equal(fixed.completedLine?.correctedCount, 1);
  assert.equal(fixed.completedLine?.errorCount, 1);
});

test('handleBackspace at index 0 returns false safely', () => {
  const session = new TypingSession('b1', '测试');
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');
  assert.equal(session.handleBackspace(), false);
  assert.equal(session.getView()?.cursorIndex, 0);
});

test('idle pause > 5000ms is excluded from duration and CPM/WPM', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');

  session.handleInput('a');
  now += 60000;
  const r = session.handleInput('b');
  assert.equal(r.lineCompleted, true);
  assert.ok(r.completedLine);
  assert.ok(r.completedLine.durationMs <= 1000, `expected pause excluded, got ${r.completedLine.durationMs}ms`);
});

test('multi-char burst prints wrong char, logs Shift mismatch, ignores CJK IME', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'Sab' }, 'en'), 'l1');

  const ime = session.handleInput('中');
  assert.equal(ime.ignored, true);
  assert.equal(session.getView()?.cursorIndex, 0);

  // Lowercase 's' prints 's' red, marks possibleShiftMiss, advances to index 1
  const shiftMiss = session.handleInput('s');
  assert.equal(shiftMiss.accepted, false);
  assert.equal(shiftMiss.event?.possibleShiftMiss, true);
  assert.equal(shiftMiss.event?.shiftFinger, '右5');
  assert.equal(shiftMiss.event?.finger, '左2');
  assert.equal(session.getView()?.visibleKeys[0].ch, 's');
  assert.equal(session.getView()?.visibleKeys[0].state, 'error');
  assert.equal(session.getView()?.cursorIndex, 1);

  // Backspace, then multi-char burst "Sa" fixes index 0 yellow and accepts 'a'
  session.handleBackspace();
  const outcomes = session.handleTextBurst('Sa');
  assert.equal(outcomes.length, 2);
  assert.equal(outcomes[0].accepted, true);
  assert.equal(outcomes[0].event?.wasCorrected, true);
  assert.equal(outcomes[1].accepted, true);
  assert.equal(session.getView()?.cursorIndex, 2);
  assert.equal(session.getView()?.visibleKeys[0].state, 'corrected');
});

test('finishSession aggregates completed lines and partial line errors accurately', () => {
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

test('tracks bigram transitions, sameFinger flag, and error detection lag on backspace', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'frf' }, 'en'), 'l1');

  const k0 = session.handleInput('f');
  assert.equal(k0.event?.bigram, undefined);
  assert.equal(k0.event?.sameFinger, false);

  // 'f' -> 'r' is same finger (左4 -> 左4); type wrong 'e' then wrong 't' (keep going 1 extra char before noticing!)
  now += 150;
  const err1 = session.handleInput('e');
  assert.equal(err1.event?.bigram, 'fr');
  assert.equal(err1.event?.sameFinger, true);

  now += 150;
  session.handleInput('t'); // now cursor=3, error at idx 1 still unfixed

  // Backspace idx 2 ('t'), then backspace idx 1 ('e') -> lagChars for idx 1 = 2 (noticed 2 chars later!)
  now += 200;
  session.handleBackspace();
  now += 100;
  session.handleBackspace();

  now += 150;
  session.handleInput('r');
  now += 150;
  const done = session.handleInput('f');
  assert.equal(done.lineCompleted, true);
  assert.equal(done.completedLine?.avgErrorLagChars, 2);
});
