import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { buildLineView, getDisplayWidth } from '../src/layout';
import { calcEffectiveCpm, TypingSession } from '../src/session';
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
  // 4 chars across 3 intervals of 500ms (1500ms) -> effectiveChars = 3 -> 120.0 CPM / 24.0 WPM
  assert.equal(summary.avgCpm, 120);
  assert.equal(summary.avgWpm, 24);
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

  // Backspace idx 2 ('t'), then backspace idx 1 ('e') -> 1 extra char typed past error at idx 1!
  now += 200;
  session.handleBackspace();
  now += 100;
  session.handleBackspace();

  now += 150;
  const retypedR = session.handleInput('r');
  assert.equal(retypedR.event?.bigram, undefined);
  assert.equal(retypedR.event?.sameFinger, false);
  now += 150;
  const done = session.handleInput('f');
  assert.equal(done.lineCompleted, true);
  assert.equal(done.completedLine?.lineId, 'l1');
  assert.equal(done.completedLine?.avgErrorLagChars, 1);
});

test('finishSession preserves full-length lines with unfixed errors, fixes accuracy denominator, and is idempotent', () => {
  let now = 1000;
  const session = new TypingSession('en-common', '英文常用', () => now);
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');

  // Cursor reaches end of line (cursorIndex === 2) with 1 correct + 1 unfixed error
  session.handleInput('a');
  now += 250;
  const wrongEnd = session.handleInput('x');
  assert.equal(wrongEnd.lineCompleted, false);

  const summary = session.finishSession();
  assert.equal(summary.totalChars, 1);
  assert.equal(summary.totalKeystrokes, 2);
  assert.equal(summary.errorCount, 1);
  assert.equal(summary.durationMs, 250);
  // 1 first-try correct out of 2 distinct attempted positions -> 50% (NOT 100%!)
  assert.equal(summary.accuracy, 0.5);
  assert.equal(summary.keystrokeAccuracy, 0.5);

  // Calling finishSession() a second time is idempotent (no double-count)
  assert.deepEqual(session.finishSession(), summary);

  // All-error partial session must report 0% accuracy (NOT 100%)
  const badSess = new TypingSession('en-common', '英文常用', () => now);
  badSess.startLine(normalizeItem({ text: 'abc' }, 'en'), 'l2');
  badSess.handleInput('z');
  now += 200;
  badSess.handleInput('y');
  const badSummary = badSess.finishSession();
  assert.equal(badSummary.totalChars, 0);
  assert.equal(badSummary.errorCount, 2);
  assert.equal(badSummary.accuracy, 0);
  assert.equal(badSummary.keystrokeAccuracy, 0);
});

test('getLiveCpm does not double-count completed line, backspace updates lastKeyTs, pause excludes blur, and burst rejects paste', () => {
  let now = 1000;
  const session = new TypingSession('en-common', '英文常用', () => now);
  session.startLine(normalizeItem({ text: 'ab' }, 'en'), 'l1');

  session.handleInput('a');
  now += 500;
  session.handleInput('x'); // error
  now += 2000;
  session.handleBackspace(); // updates lastKeyTs -> 2000ms active
  now += 3500;
  // Without backspace updating lastKeyTs, delta from 'x' would be 5500ms (>5000ms idle!) and dropped.
  // With fix: backspace->'b' delta is 3500ms (active!), latencyMs on 'b' is 3500ms (not 5500ms).
  const done = session.handleInput('b');
  assert.equal(done.lineCompleted, true);
  assert.equal(done.event?.latencyMs, 3500);
  assert.equal(done.completedLine?.durationMs, 6000);

  // 2 chars, 1 line, 6000ms -> effectiveChars = 1 -> 10.0 CPM / 2.0 WPM
  assert.equal(done.completedLine?.cpm, 10);
  assert.equal(done.completedLine?.wpm, 2);
  // Right after line completion, getLiveCpm must match line CPM (no double-counting!)
  assert.equal(session.getLiveCpm(), done.completedLine?.cpm);

  // pause() resets lastKeyTs so blur duration is excluded
  session.startLine(normalizeItem({ text: 'cd' }, 'en'), 'l2');
  session.handleInput('c');
  session.pause();
  now += 3000;
  const afterBlur = session.handleInput('d');
  assert.equal(afterBlur.event?.latencyMs, 0);

  // Large or multi-line paste burst is rejected safely
  session.startLine(normalizeItem({ text: 'hello world today' }, 'en'), 'l3');
  const pasteLarge = session.handleTextBurst('hello world today');
  assert.equal(pasteLarge.length, 1);
  assert.equal(pasteLarge[0].ignored, true);
  assert.equal(session.getView()?.cursorIndex, 0);

  const pasteMultiline = session.handleTextBurst('hi\nthere');
  assert.equal(pasteMultiline.length, 1);
  assert.equal(pasteMultiline[0].ignored, true);
});

test('avgErrorLagChars reports 0 on immediate fix and avoids double-counting on partial backspacing', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'abcdef' }, 'en'), 'l1');

  // Immediate fix: error at idx 0, immediately backspace -> lag = 0
  session.handleInput('x');
  now += 100;
  session.handleBackspace();
  now += 100;
  session.handleInput('a');

  // Error at idx 1, keep going idx 2 & 3 (2 extra chars past idx 1)
  now += 100;
  session.handleInput('y'); // idx 1 error
  now += 100;
  session.handleInput('z'); // idx 2 error
  now += 100;
  session.handleInput('w'); // idx 3 error (cursor = 4)

  // Partial backspace only removes idx 3 -> records earliestErr=1 with lag = 4 - 1 - 1 = 2
  now += 100;
  session.handleBackspace();
  // Retype wrong idx 3 and backspace again -> earliestErr is STILL 1, must NOT double-count!
  now += 100;
  session.handleInput('q');
  now += 100;
  session.handleBackspace();

  // Now backspace idx 2 & 1 and finish cleanly
  now += 100;
  session.handleBackspace();
  now += 100;
  session.handleBackspace();
  for (const ch of ['b', 'c', 'd', 'e', 'f']) {
    now += 100;
    const out = session.handleInput(ch);
    if (out.lineCompleted) {
      // Average of [0, 2] = 1 (would be 4/3 = 1.33 if idx 1 were double-counted)
      assert.equal(out.completedLine?.avgErrorLagChars, 1);
    }
  }
});

test('handleTextBurst distributes elapsed delta across burst characters instead of collapsing to 0ms', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'abcd' }, 'en'), 'l1');

  session.handleInput('a');
  now += 300;
  const outcomes = session.handleTextBurst('bcd');
  assert.equal(outcomes.length, 3);
  assert.deepEqual(
    outcomes.map((o) => o.event?.latencyMs),
    [100, 100, 100]
  );
  assert.equal(outcomes[2].lineCompleted, true);
  assert.equal(outcomes[2].completedLine?.durationMs, 300);
});

test('cross-engine parity: 4x20-char lines @ 620ms intervals yield exact 96.8 CPM', () => {
  let now = 1000;
  const session = new TypingSession('en-common', '英文常用', () => now);
  const text = 'abcdefghijklmnopqrst'; // 20 chars

  for (let lineIdx = 0; lineIdx < 4; lineIdx++) {
    session.startLine(normalizeItem({ text }, 'en'), `l-${lineIdx}`);
    for (let i = 0; i < text.length; i++) {
      if (i > 0) {
        now += 620;
      }
      const out = session.handleInput(text[i]);
      if (i === text.length - 1) {
        assert.equal(out.lineCompleted, true);
        assert.equal(out.completedLine?.durationMs, 19 * 620);
        assert.equal(out.completedLine?.cpm, 96.8);
        assert.equal(out.completedLine?.wpm, 19.4);
      }
    }
    assert.equal(session.getLiveCpm(), 96.8);
    now += 1000;
  }

  const summary = session.finishSession();
  assert.equal(summary.totalChars, 80);
  assert.equal(summary.durationMs, 4 * 19 * 620);
  assert.equal(summary.avgCpm, 96.8);
  assert.equal(summary.avgWpm, 19.4);
});

test('cross-engine parity: 10/30/60-char lines @ 250ms intervals yield exact 240.0 CPM', () => {
  for (const len of [10, 30, 60]) {
    let now = 1000;
    const session = new TypingSession('en-common', '英文常用', () => now);
    const text = 'a'.repeat(len);
    session.startLine(normalizeItem({ text }, 'en'), `l-${len}`);
    for (let i = 0; i < len; i++) {
      if (i > 0) {
        now += 250;
      }
      const out = session.handleInput(text[i]);
      if (i === len - 1) {
        assert.equal(out.lineCompleted, true);
        assert.equal(out.completedLine?.durationMs, (len - 1) * 250);
        assert.equal(out.completedLine?.cpm, 240);
        assert.equal(out.completedLine?.wpm, 48);
      }
    }
    assert.equal(session.getLiveCpm(), 240);
    const summary = session.finishSession();
    assert.equal(summary.avgCpm, 240);
    assert.equal(summary.avgWpm, 48);
  }
});

test('effective CPM edge cases: 1-char line, <200ms, empty, partial lines, invalid inputs', () => {
  // Direct helper bounds (no NaN, Infinity, or negative numbers)
  assert.equal(calcEffectiveCpm(0, 500, 1), 0);
  assert.equal(calcEffectiveCpm(-5, 500, 1), 0);
  assert.equal(calcEffectiveCpm(10, 0, 1), 0);
  assert.equal(calcEffectiveCpm(10, 199, 1), 0);
  assert.equal(calcEffectiveCpm(1, 500, 1), 120); // chars <= lineCount falls back to chars
  assert.equal(calcEffectiveCpm(2, 1000, 2), 120);
  assert.equal(calcEffectiveCpm(Number.NaN, 500, 1), 0);
  assert.equal(calcEffectiveCpm(10, Number.POSITIVE_INFINITY, 1), 0);

  // 1-char line completed immediately (0ms) -> 0 CPM
  let now = 1000;
  const oneCharFast = new TypingSession('b1', '测试', () => now);
  oneCharFast.startLine(normalizeItem({ text: 'a' }, 'en'), 'single-fast');
  const fastDone = oneCharFast.handleInput('a');
  assert.equal(fastDone.completedLine?.cpm, 0);
  assert.equal(fastDone.completedLine?.wpm, 0);
  assert.equal(oneCharFast.finishSession().avgCpm, 0);

  // 1-char line with error + backspace + fix (500ms) -> chars <= lineCount -> 120 CPM
  const oneCharRetry = new TypingSession('b1', '测试', () => now);
  oneCharRetry.startLine(normalizeItem({ text: 'a' }, 'en'), 'single-retry');
  oneCharRetry.handleInput('x');
  now += 250;
  oneCharRetry.handleBackspace();
  now += 250;
  const retryDone = oneCharRetry.handleInput('a');
  assert.equal(retryDone.completedLine?.cpm, 120);
  assert.equal(oneCharRetry.finishSession().avgCpm, 120);

  // Empty line / no keystrokes -> 0 CPM
  const emptySess = new TypingSession('b1', '测试', () => now);
  emptySess.startLine({ promptText: '', targetText: '', hanziCount: 0, tokens: [] }, 'empty');
  assert.equal(emptySess.getLiveCpm(), 0);
  assert.equal(emptySess.finishSession().avgCpm, 0);

  // Completed line + untouched next line, first keystroke (0ms), partial progress, error-only partial
  const text20 = 'abcdefghijklmnopqrst';
  const multi = new TypingSession('b1', '测试', () => now);
  multi.startLine(normalizeItem({ text: text20 }, 'en'), 'm1');
  for (let i = 0; i < text20.length; i++) {
    if (i > 0) {
      now += 620;
    }
    multi.handleInput(text20[i]);
  }
  assert.equal(multi.getLiveCpm(), 96.8);

  multi.startLine(normalizeItem({ text: text20 }, 'en'), 'm2');
  assert.equal(multi.getLiveCpm(), 96.8); // untouched line 2

  multi.handleInput('a'); // first keystroke on line 2 (0ms) must not spike CPM
  assert.equal(multi.getLiveCpm(), 96.8);

  for (let i = 1; i < 5; i++) {
    now += 620;
    multi.handleInput(text20[i]);
  }
  assert.equal(multi.getLiveCpm(), 96.8);
  const partialSummary = multi.finishSession();
  assert.equal(partialSummary.avgCpm, 96.8);
  assert.equal(partialSummary.avgWpm, 19.4);

  // Error-only partial line after a completed line adds duration without subtracting a phantom char
  const errPartial = new TypingSession('b1', '测试', () => now);
  errPartial.startLine(normalizeItem({ text: text20 }, 'en'), 'e1');
  for (let i = 0; i < text20.length; i++) {
    if (i > 0) {
      now += 620;
    }
    errPartial.handleInput(text20[i]);
  }
  errPartial.startLine(normalizeItem({ text: text20 }, 'en'), 'e2');
  errPartial.handleInput('z');
  now += 620;
  errPartial.handleInput('y');
  assert.equal(errPartial.getLiveCpm(), 91.9); // 19 * 60000 / 12400 = 91.9
  assert.equal(errPartial.finishSession().avgCpm, 91.9);

  // Single partial line with 2 correct chars @ 250ms -> exact 240.0 CPM
  const singlePartial = new TypingSession('b1', '测试', () => now);
  singlePartial.startLine(normalizeItem({ text: 'abcd' }, 'en'), 'p1');
  singlePartial.handleInput('a');
  now += 250;
  singlePartial.handleInput('b');
  assert.equal(singlePartial.getLiveCpm(), 240);
  assert.equal(singlePartial.finishSession().avgCpm, 240);
});

test('cross-engine parity: shared/fixtures/golden-session.json matches desktop & Rust exactly', () => {
  const fixturePath = path.resolve(__dirname, '../../../shared/fixtures/golden-session.json');
  const fixture = JSON.parse(fs.readFileSync(fixturePath, 'utf8')) as {
    baseTs: number;
    bankId: string;
    bankName: string;
    lines: Array<{
      lineId: string;
      targetText: string;
      gapBeforeMs: number;
      actions: Array<{ kind: 'char' | 'backspace'; ch?: string; dtMs: number }>;
      expected: {
        charCount: number;
        totalKeystrokes: number;
        errorCount: number;
        correctedCount: number;
        durationMs: number;
        cpm: number;
        wpm: number;
        accuracy: number;
        keystrokeAccuracy: number;
        avgErrorLagChars: number;
      };
    }>;
    expectedSession: {
      totalChars: number;
      totalKeystrokes: number;
      errorCount: number;
      correctedCount: number;
      durationMs: number;
      avgCpm: number;
      avgWpm: number;
      accuracy: number;
      keystrokeAccuracy: number;
    };
  };

  let now = fixture.baseTs;
  const session = new TypingSession(fixture.bankId, fixture.bankName, () => now);
  for (const line of fixture.lines) {
    now += line.gapBeforeMs;
    session.startLine(normalizeItem({ text: line.targetText }, 'en'), line.lineId);
    let completedLine: ReturnType<TypingSession['handleInput']>['completedLine'];
    for (const act of line.actions) {
      now += act.dtMs;
      if (act.kind === 'backspace') {
        session.handleBackspace();
      } else {
        const out = session.handleInput(act.ch!);
        if (out.lineCompleted) completedLine = out.completedLine;
      }
    }
    assert.ok(completedLine, `Line ${line.lineId} should complete`);
    assert.equal(completedLine.charCount, line.expected.charCount);
    assert.equal(completedLine.totalKeystrokes, line.expected.totalKeystrokes);
    assert.equal(completedLine.errorCount, line.expected.errorCount);
    assert.equal(completedLine.correctedCount, line.expected.correctedCount);
    assert.equal(completedLine.durationMs, line.expected.durationMs);
    assert.equal(completedLine.cpm, line.expected.cpm);
    assert.equal(completedLine.wpm, line.expected.wpm);
    assert.ok(Math.abs(completedLine.accuracy - line.expected.accuracy) < 1e-12);
    assert.ok(Math.abs(completedLine.keystrokeAccuracy - line.expected.keystrokeAccuracy) < 1e-12);
    assert.equal(completedLine.avgErrorLagChars, line.expected.avgErrorLagChars);
  }

  const summary = session.finishSession();
  assert.equal(summary.totalChars, fixture.expectedSession.totalChars);
  assert.equal(summary.totalKeystrokes, fixture.expectedSession.totalKeystrokes);
  assert.equal(summary.errorCount, fixture.expectedSession.errorCount);
  assert.equal(summary.correctedCount, fixture.expectedSession.correctedCount);
  assert.equal(summary.durationMs, fixture.expectedSession.durationMs);
  assert.equal(summary.avgCpm, fixture.expectedSession.avgCpm);
  assert.equal(summary.avgWpm, fixture.expectedSession.avgWpm);
  assert.ok(Math.abs(summary.accuracy - fixture.expectedSession.accuracy) < 1e-12);
  assert.ok(Math.abs(summary.keystrokeAccuracy - fixture.expectedSession.keystrokeAccuracy) < 1e-12);
});

test('suppresses bigram and sameFinger across unfixed errors, explicit pauses, backspace+pause, and idle gaps', () => {
  let now = 1000;
  const session = new TypingSession('b1', '测试', () => now);
  session.startLine(normalizeItem({ text: 'frfr' }, 'en'), 'l-bigram');

  session.handleInput('f');
  now += 150;
  const err1 = session.handleInput('e');
  assert.equal(err1.event?.bigram, 'fr');
  assert.equal(err1.event?.sameFinger, true);

  // Unfixed error at idx 1 suppresses bigram/sameFinger on idx 2
  now += 150;
  const afterErr = session.handleInput('f');
  assert.equal(afterErr.event?.bigram, undefined);
  assert.equal(afterErr.event?.sameFinger, false);

  // Backspace + pause preserves justBackspaced and suppresses bigram/sameFinger
  now += 100;
  session.handleBackspace();
  now += 100;
  session.handleBackspace();
  session.pause();
  now += 200;
  const afterBsPause = session.handleInput('r');
  assert.equal(afterBsPause.event?.bigram, undefined);
  assert.equal(afterBsPause.event?.sameFinger, false);

  // Idle > IDLE_PAUSE_THRESHOLD_MS suppresses bigram/sameFinger
  now += 5001;
  const afterIdle = session.handleInput('f');
  assert.equal(afterIdle.event?.bigram, undefined);
  assert.equal(afterIdle.event?.sameFinger, false);

  // handleTextBurst after pause suppresses bigram on char 0, emits on char 1
  session.startLine(normalizeItem({ text: 'frf' }, 'en'), 'l-burst-pause');
  session.handleInput('f');
  session.pause();
  now += 200;
  const burst = session.handleTextBurst('rf');
  assert.equal(burst[0].event?.bigram, undefined);
  assert.equal(burst[0].event?.sameFinger, false);
  assert.equal(burst[0].event?.latencyMs, 0);
  assert.equal(burst[1].event?.bigram, 'rf');
  assert.equal(burst[1].event?.sameFinger, true);

  // Error-lag repeat mistake after backspacing an error still records the second lag
  session.startLine(normalizeItem({ text: 'abcd' }, 'en'), 'l-relag');
  session.handleInput('a');
  now += 100;
  session.handleInput('x');
  now += 100;
  session.handleBackspace(); // lag 0
  now += 100;
  session.handleInput('y');
  now += 100;
  session.handleInput('z');
  now += 100;
  session.handleInput('w');
  now += 100;
  session.handleBackspace(); // lag 2
  session.handleBackspace();
  session.handleBackspace();
  now += 100;
  session.handleInput('b');
  now += 100;
  session.handleInput('c');
  now += 100;
  const done = session.handleInput('d');
  assert.equal(done.completedLine?.avgErrorLagChars, 1);
});
