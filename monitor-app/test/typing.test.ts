import { boards, outline } from '../src/keyboard/geometry';
import { KEYBOARD_STYLES } from '../src/keyboard/styles';
import {
  computeCaretTransform,
  computeNextScrollTop,
  computePaceTransform,
  type CharBox
} from '../src/typing/caretLayout';
import { promptLayout } from '../src/typing/promptLayout';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  AUTO_COACH_STAGES,
  AutoCoach,
  computeDateSeed
} from '../src/typing/autoCoach';
import {
  KEYBOARD_KEYS,
  KEYBOARD_TOTAL_UNITS,
  formatFingerInstruction,
  getFingerInfo,
  isKnownKeyChar,
  isOverShiftError,
  isPossibleShiftMiss,
  isWrongHandShift,
  resolvePressedKeyId,
  resolveReleaseKeyIds
} from '../src/typing/fingerMap';
import {
  IDLE_PAUSE_THRESHOLD_MS,
  SessionEngine
} from '../src/typing/sessionEngine';
import {
  ALL_SOUND_PROFILES,
  SoundEngine,
  normalizeSoundProfile
} from '../src/typing/soundEngine';
import type { WordbankItem } from '../src/types';

function makeItem(text: string): WordbankItem {
  return {
    tokens: [{ display: text, keys: text, kind: 'en' }],
    promptText: text,
    targetText: text,
    hanziCount: 0
  };
}

describe('Wordbank prompt layout', () => {
  it('selects a layout per question, including custom and mixed-bank prompts', () => {
    const zh = makeItem('ma');
    zh.tokens = [{ display: '马', keys: 'ma', kind: 'zh', pinyin: 'mǎ' }];
    zh.hanziCount = 1;
    assert.equal(promptLayout(zh, 'full-benchmark'), 'hanzi');
    zh.tokens.push({ display: 'API', keys: 'API', kind: 'en' });
    assert.equal(promptLayout(zh, 'full-benchmark'), 'mixed');
    const vocab = makeItem('word');
    vocab.tokens[0].gloss = '单词';
    assert.equal(promptLayout(vocab), 'vocabulary');
    assert.equal(promptLayout(makeItem('a story; a poem')), 'english');
    assert.equal(promptLayout(makeItem('let value = f(3);')), 'code');
    const devVocab = makeItem('callback');
    devVocab.tokens[0].gloss = '回调函数';
    assert.equal(promptLayout(devVocab, 'en-dev-vocab'), 'code');
    assert.equal(promptLayout(makeItem('123 456')), 'numbers');
    assert.equal(promptLayout(makeItem('f4 j5 ;0'), 'num-ladder'), 'numbers');
    assert.equal(promptLayout(makeItem('[]{}!?')), 'symbols');
    assert.equal(promptLayout(makeItem('AA ZZ'), 'right-shift'), 'shift');
  });
});

describe('SessionEngine', () => {
  it('keeps the exam session ID and records the ticket bank for each question and keystroke', () => {
    const banks = ['zh-common', 'en-words', 'num-pure', 'punct-zh-en'];
    const engine = new SessionEngine('exam-silver', '白银', {
      strictExamTiming: true,
      lineBankIds: banks
    });
    const start = engine.createStartEvent();
    assert.equal(start.bankId, 'exam-silver');
    for (const [i, target] of ['ma', 'go', '12', '<>'].entries()) {
      engine.startLine(makeItem(target));
      assert.equal(engine.handleInput('x').event?.bankId, banks[i]);
      engine.handleBackspace();
      assert.equal(engine.handleInput(target[0]).event?.bankId, banks[i]);
      const last = engine.handleInput(target[1]);
      assert.equal(last.event?.bankId, banks[i]);
      assert.equal(last.completedLine?.bankId, banks[i]);
      assert.equal(last.completedLine?.sessionId, start.sessionId);
      assert.equal(last.snapshot.bankId, 'exam-silver');
    }
  });

  it('tracks clean line completion, lineId parity, combo streak, and speed', () => {
    let now = 1000;
    const engine = new SessionEngine('en-tech', '英文工程', {
      sessionId: 'sess-1',
      nowFn: () => now
    });
    engine.startLine(makeItem('abc'), 'line-1');

    const r1 = engine.handleInput('a');
    assert.equal(r1.accepted, true);
    assert.equal(r1.lineCompleted, false);
    assert.equal(r1.event?.lineId, 'line-1');
    assert.equal(r1.event?.latencyMs, 0);
    assert.equal(r1.snapshot.comboStreak, 1);

    now += 250;
    const r2 = engine.handleInput('b');
    assert.equal(r2.accepted, true);
    assert.equal(r2.event?.latencyMs, 250);
    assert.equal(r2.event?.bigram, 'ab');

    now += 250;
    const r3 = engine.handleInput('c');
    assert.equal(r3.accepted, true);
    assert.equal(r3.lineCompleted, true);
    assert.equal(r3.completedLine?.lineId, 'line-1');
    assert.equal(r3.completedLine?.bankId, 'en-tech');
    assert.equal(r3.completedLine?.durationMs, 500);
    assert.equal(r3.completedLine?.accuracy, 1);
    assert.equal(r3.completedLine?.keystrokeAccuracy, 1);
    // 3 chars spaced 250ms apart = 2 intervals over 500ms = 240 CPM (zero N/(N-1) inflation)
    assert.equal(r3.completedLine?.cpm, 240);
    assert.equal(r3.snapshot.rawCpm, 240);
    assert.equal(r3.snapshot.maxStreak, 3);

    // Finalized lines must reject further input or backspace
    assert.equal(engine.handleBackspace(), null);
    assert.equal(engine.handleInput('x').ignored, true);
  });

  it('resets combo & suppresses bigram on Backspace, records 0-based error lag without double counting, and computes strictExamTiming', () => {
    let now = 50000;
    const engine = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    engine.startLine(makeItem('abcd'), 'line-lag');

    engine.handleInput('a'); // streak 1
    now += 200;
    engine.handleInput('x'); // error at idx 1, streak 0
    now += 200;
    engine.handleInput('y'); // error at idx 2
    now += 150;
    const bs1 = engine.handleBackspace(); // removes 'y' at idx 2, earliestErr=1 -> lag = 3 - 1 - 1 = 1
    assert.ok(bs1);
    assert.equal(bs1.comboStreak, 0);
    assert.equal(bs1.avgErrorLagChars, 1);
    now += 100;
    const bs2 = engine.handleBackspace(); // removes 'x' at idx 1, same earliestErr=1 must NOT double-count
    assert.ok(bs2);
    assert.equal(bs2.avgErrorLagChars, 1);
    now += 120;
    const afterEdit = engine.handleInput('b'); // bigram must be suppressed after Backspace
    assert.equal(afterEdit.event?.bigram, undefined);
    assert.equal(afterEdit.event?.sameFinger, false);
    assert.equal(afterEdit.snapshot.rawCpm > afterEdit.snapshot.liveCpm, true);

    // Strict exam timing keeps wall-clock continuous across pauses and inter-line gaps
    const examEngine = new SessionEngine('exam-gold', '晋级考', {
      nowFn: () => now,
      strictExamTiming: true
    });
    examEngine.startLine(makeItem('ab'), 'exam-1');
    examEngine.handleInput('a');
    examEngine.pause();
    now += 12_000;
    const examDone1 = examEngine.handleInput('b');
    assert.equal(examDone1.completedLine?.durationMs, 12_000);
    now += 8_000;
    examEngine.startLine(makeItem('cd'), 'exam-2');
    examEngine.handleInput('c');
    now += 500;
    examEngine.handleInput('d');
    const examFinish = examEngine.finishSession();
    assert.equal(examFinish.summary.durationMs, 20_500);
    // 4 chars across one continuous exam clock => 3 intervals / 20.5s
    assert.equal(examFinish.summary.avgCpm, Math.round(((3 * 60000) / 20_500) * 10) / 10);
  });

  it('computes fixed-duration Sprint CPM and matches uniform 4x20-char @ 620ms = 96.8 CPM', () => {
    let sprintNow = 0;
    const sprintEngine = new SessionEngine('en-common', '英文高频', { nowFn: () => sprintNow });
    sprintEngine.startLine(makeItem('abcdef'), 'sprint-1');
    for (const ch of 'abcdef') {
      sprintNow += 500;
      sprintEngine.handleInput(ch);
    }
    const sprintResult = sprintEngine.finishSession({ fixedDurationMs: 15_000 });
    assert.equal(sprintResult.summary.durationMs, 15_000);
    assert.equal(sprintResult.endEvent.durationMs, 15_000);
    assert.equal(sprintResult.summary.avgCpm, 24);
    assert.equal(sprintResult.endEvent.avgCpm, 24);

    let ms = 0;
    const uniformEngine = new SessionEngine('test', 'test', { nowFn: () => ms });
    const text = 'abcdefghijklmnopqrst';
    for (let i = 0; i < 4; i += 1) {
      uniformEngine.startLine(makeItem(text), String(i));
      for (const key of text) {
        ms += 620;
        uniformEngine.handleInput(key);
      }
    }
    assert.equal(uniformEngine.finishSession().summary.avgCpm, 96.8);

    // Continuous strictExamTiming 4x20-char @ 620ms: Line 1, Line 2..4, and session avg all match 96.8 CPM
    let examMs = 0;
    const continuousExam = new SessionEngine('exam-parity', 'exam-parity', {
      nowFn: () => examMs,
      strictExamTiming: true
    });
    const lineCpms: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      continuousExam.startLine(makeItem(text), `exam-${i}`);
      for (const key of text) {
        examMs += 620;
        const out = continuousExam.handleInput(key);
        if (out.completedLine) {
          lineCpms.push(out.completedLine.cpm);
        }
      }
    }
    assert.deepEqual(lineCpms, [96.8, 96.8, 96.8, 96.8]);
    assert.equal(continuousExam.finishSession().summary.avgCpm, 96.8);
  });

  it('sets needsBackspace when parked at line end with an unfixed error and flushes on finishSession()', () => {
    let now = 2000;
    const engine = new SessionEngine('num-pure', '纯数字', {
      sessionId: 'sess-unfixed-end',
      nowFn: () => now
    });
    engine.startLine(makeItem('1234'), 'line-err');

    engine.handleInput('1');
    now += 200;
    engine.handleInput('9'); // error at idx 1
    now += 200;
    engine.handleInput('3');
    now += 200;
    const last = engine.handleInput('4');

    assert.equal(last.lineCompleted, false);
    assert.equal(last.snapshot.cursorIndex, 4);
    assert.equal(last.snapshot.hasUnfixedErrors, true);
    assert.equal(last.snapshot.needsBackspace, true);
    assert.equal(last.snapshot.expectedChar, null);
    assert.equal(last.snapshot.accuracy, 0.75);

    // P0 regression: finishSession() must NOT drop full-length unfixed lines!
    const { summary } = engine.finishSession();
    assert.equal(summary.totalChars, 3);
    assert.equal(summary.totalKeystrokes, 4);
    assert.equal(summary.errorCount, 1);
    assert.equal(summary.durationMs, 600);
    assert.equal(summary.accuracy, 0.75);

    // Repeated finishSession() must be idempotent (never double-count)
    const { summary: again } = engine.finishSession();
    assert.equal(again.totalChars, 3);
    assert.equal(again.totalKeystrokes, 4);
    assert.equal(again.accuracy, 0.75);
  });

  it('never returns 100% accuracy on all-error sessions and aligns partial accuracy with snapshot', () => {
    let now = 5000;
    const engine = new SessionEngine('sym-pure', '纯符号', { nowFn: () => now });
    engine.startLine(makeItem('[]{}'));

    engine.handleInput('a');
    now += 150;
    engine.handleInput('b');
    now += 150;
    const snap = engine.handleInput('c').snapshot;
    assert.equal(snap.accuracy, 0);

    const { summary } = engine.finishSession();
    assert.equal(summary.totalChars, 0);
    assert.equal(summary.errorCount, 3);
    assert.equal(summary.accuracy, 0);
    assert.equal(summary.keystrokeAccuracy, 0);
  });

  it('excludes explicit pause() time and updates lastKeyTs on handleBackspace()', () => {
    let now = 10000;
    const engine = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    engine.startLine(makeItem('abcd'));

    engine.handleInput('a');
    // Explicit Esc/blur pause for 3000ms (< IDLE_PAUSE_THRESHOLD_MS)
    engine.pause();
    now += 3000;
    const afterPause = engine.handleInput('x'); // error at idx 1
    assert.equal(afterPause.event?.latencyMs, 0);
    assert.equal(afterPause.snapshot.sessionDurationMs, 0);

    // Wait 1200ms then Backspace, then wait 180ms and type 'b'
    now += 1200;
    const bs = engine.handleBackspace();
    assert.ok(bs);
    now += 180;
    const fixed = engine.handleInput('b');
    assert.equal(fixed.accepted, true);
    assert.equal(fixed.event?.wasCorrected, true);
    // Latency reflects only post-backspace delay (180ms), not the 1380ms combined gap
    assert.equal(fixed.event?.latencyMs, 180);
    // Immediate backspace after an error records 0 lag chars (contract.md)
    assert.equal(fixed.snapshot.avgErrorLagChars, 0);

    // Idle > threshold must not inflate duration or latency
    now += IDLE_PAUSE_THRESHOLD_MS + 1000;
    const afterIdle = engine.handleInput('c');
    assert.equal(afterIdle.event?.latencyMs, 0);
  });

  it('aggregates multi-line mixed-bank exam runs cleanly for rank exam submission', () => {
    let now = 20000;
    const engine = new SessionEngine('exam-silver', '段位晋级考 · 白银', { nowFn: () => now });

    // Line 1: clean 4 chars over 600ms
    engine.startLine(makeItem('qing'), 'exam-1');
    for (const ch of 'qing') {
      engine.handleInput(ch);
      now += 200;
    }
    // Back up one step on the last tick so line 1 active time is 600ms (3 intervals of 200ms)
    // Next line starts fresh without carrying inter-line gap
    now += 1500;
    engine.startLine(makeItem('1234'), 'exam-2');
    engine.handleInput('1');
    now += 200;
    engine.handleInput('9'); // error at idx 1
    now += 100;
    engine.handleBackspace();
    now += 100;
    engine.handleInput('2'); // corrected at idx 1
    now += 200;
    engine.handleInput('3');
    now += 200;
    const finalLine = engine.handleInput('4');
    assert.equal(finalLine.lineCompleted, true);

    const { summary } = engine.finishSession();
    assert.equal(summary.totalChars, 8);
    assert.equal(summary.totalKeystrokes, 9);
    assert.equal(summary.errorCount, 1);
    assert.equal(summary.correctedCount, 1);
    assert.equal(summary.durationMs, 1400);
    // First-try accuracy = (8 - 1) / 8 = 0.875
    assert.equal(summary.accuracy, 0.875);
    // 2 lines (8 chars - 2 = 6 effective intervals) over 1400ms => 257.1 CPM
    assert.equal(summary.avgCpm, 257.1);
    assert.ok(summary.rawCpm > summary.avgCpm);
  });

  it('excludes errors and corrected retries from consistencySamples (Rust parity)', () => {
    let now = 1000;
    const engine = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    // Type 12 clean chars at exact 200ms spacing, interspersed with errors + backspaced corrections at wild latencies.
    engine.startLine(makeItem('abcdefghijkl'), 'line-cons');
    engine.handleInput('a');
    for (let i = 1; i < 12; i += 1) {
      const target = 'abcdefghijkl'[i]!;
      if (i % 3 === 0) {
        now += 950;
        engine.handleInput('z'); // wrong key must NOT pollute consistencySamples
        now += 400;
        engine.handleBackspace();
        now += 900;
        const corrected = engine.handleInput(target); // wasCorrected must NOT pollute consistencySamples
        assert.equal(corrected.event?.wasCorrected, true);
      } else {
        now += 200;
        engine.handleInput(target);
      }
    }
    const { summary } = engine.finishSession();
    // All first-try clean intervals were exact 200ms => 100% consistency (8 clean intervals < 10 so null here).
    assert.equal(summary.consistency, null);

    // Repeat with 16 clean chars (12+ clean first-try intervals at 200ms) + errors/corrections at 950ms
    now = 50000;
    const eng2 = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    const line = 'abcdefghijklmnop';
    eng2.startLine(makeItem(line), 'line-cons-2');
    eng2.handleInput(line[0]!);
    for (let i = 1; i < line.length; i += 1) {
      if (i === 5 || i === 10) {
        now += 1100;
        eng2.handleInput('x');
        now += 350;
        eng2.handleBackspace();
        now += 1200;
        eng2.handleInput(line[i]!);
      } else {
        now += 200;
        eng2.handleInput(line[i]!);
      }
    }
    assert.equal(eng2.finishSession().summary.consistency, 100);
  });

  it('does not penalize prior lines CPM on a single wrong key on a new line, and exposes fast getters', () => {
    let now = 1000;
    const engine = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    engine.startLine(makeItem('abcd'), 'l1');
    assert.equal(engine.getExpectedChar(), 'a');
    assert.deepEqual(engine.getTimingState(), {
      sessionDurationMs: 0,
      lastKeyTs: null,
      strictExamTiming: false
    });

    engine.handleInput('a');
    now += 250;
    engine.handleInput('b');
    now += 250;
    engine.handleInput('c');
    now += 250;
    const done1 = engine.handleInput('d');
    assert.equal(done1.snapshot.liveCpm, 240);
    assert.equal(engine.getExpectedChar(), null);
    assert.deepEqual(engine.getTimingState(), {
      sessionDurationMs: 750,
      lastKeyTs: 1750,
      strictExamTiming: false
    });

    // Start line 2 and type a single wrong key: prior line CPM must remain 240 (not drop to (4-2)=2 intervals = 160 CPM).
    now += 1000;
    engine.startLine(makeItem('wxyz'), 'l2');
    assert.equal(engine.getExpectedChar(), 'w');
    const wrong = engine.handleInput('q');
    assert.equal(wrong.accepted, false);
    assert.equal(wrong.snapshot.liveCpm, 240);
    const { summary } = engine.finishSession();
    assert.equal(summary.avgCpm, 240);
    assert.equal(summary.errorCount, 1);

    // Contract parity: chars === 1, lineCount === 1 with durationMs >= 200 uses effectiveChars = 1
    let t = 0;
    const oneChar = new SessionEngine('en-common', '英文高频', { nowFn: () => t });
    oneChar.startLine(makeItem('ab'), 'l-one');
    oneChar.handleInput('x');
    t += 300;
    const hit = oneChar.handleInput('b');
    assert.equal(hit.snapshot.liveCpm, 200);
  });

  it('suppresses bigram/sameFinger across unfixed errors and pauses, re-records error lag after backspace, locks finishSession, and gates rawCpm divisor', () => {
    let now = 1000;
    const engine = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    engine.startLine(makeItem('frfr'), 'l-bigram');

    const k0 = engine.handleInput('f');
    assert.equal(k0.event?.bigram, undefined);
    assert.equal(k0.event?.sameFinger, false);

    // Wrong key at idx 1 still has valid preceding char 'f' -> emits bigram 'fr' and sameFinger true
    now += 150;
    const err1 = engine.handleInput('e');
    assert.equal(err1.event?.bigram, 'fr');
    assert.equal(err1.event?.sameFinger, true);

    // Key after an unfixed error at idx 1 must suppress bigram/sameFinger
    now += 150;
    const afterErr = engine.handleInput('f');
    assert.equal(afterErr.event?.bigram, undefined);
    assert.equal(afterErr.event?.sameFinger, false);

    // Backspace idx 2 then idx 1, pause, then retype idx 1 -> suppressed
    now += 100;
    engine.handleBackspace();
    now += 100;
    engine.handleBackspace();
    engine.pause();
    now += 200;
    const afterPause = engine.handleInput('r');
    assert.equal(afterPause.event?.bigram, undefined);
    assert.equal(afterPause.event?.sameFinger, false);

    // Idle > IDLE_PAUSE_THRESHOLD_MS suppresses bigram/sameFinger
    now += IDLE_PAUSE_THRESHOLD_MS + 1;
    const afterIdle = engine.handleInput('f');
    assert.equal(afterIdle.event?.bigram, undefined);
    assert.equal(afterIdle.event?.sameFinger, false);

    // Under strictExamTiming, pauses > threshold remain timed so bigram/sameFinger are preserved
    const exam = new SessionEngine('exam-gold', '晋级考', { nowFn: () => now, strictExamTiming: true });
    exam.startLine(makeItem('fr'), 'l-exam-bigram');
    exam.handleInput('f');
    now += IDLE_PAUSE_THRESHOLD_MS + 500;
    const examNext = exam.handleInput('r');
    assert.equal(examNext.event?.bigram, 'fr');
    assert.equal(examNext.event?.sameFinger, true);

    // Error-lag repeat mistake parity: backspacing over an error clears recordedErrorLagIndices for that idx
    const lagEng = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    lagEng.startLine(makeItem('abcd'), 'l-relag');
    lagEng.handleInput('a');
    now += 100;
    lagEng.handleInput('x'); // error at idx 1
    now += 100;
    lagEng.handleBackspace(); // immediate fix -> lag 0 recorded for idx 1, then cleared on erase
    now += 100;
    lagEng.handleInput('y'); // repeat error at idx 1
    now += 100;
    lagEng.handleInput('z'); // idx 2
    now += 100;
    lagEng.handleInput('w'); // idx 3 (cursor = 4)
    now += 100;
    const bsRepeat = lagEng.handleBackspace(); // lag = 4 - 1 - 1 = 2 recorded for idx 1
    assert.equal(bsRepeat?.avgErrorLagChars, 1); // average of [0, 2]

    // finishSession() locks the line even when untouched (0 keystrokes)
    const emptyFin = new SessionEngine('en-common', '英文高频', { nowFn: () => now });
    emptyFin.startLine(makeItem('abc'), 'l-empty-fin');
    emptyFin.finishSession();
    assert.equal(emptyFin.handleInput('a').ignored, true);
    assert.equal(emptyFin.handleBackspace(), null);

    // finishSession() also locks partial lines
    lagEng.finishSession();
    assert.equal(lagEng.handleInput('b').ignored, true);
    assert.equal(lagEng.handleBackspace(), null);

    // rawCpm gates current-line unmeasured subtraction on lineKeystrokes + lineBackspaces > 0
    let rt = 0;
    const rawEng = new SessionEngine('en-common', '英文高频', { nowFn: () => rt });
    rawEng.startLine(makeItem('abcd'), 'l-raw-1');
    rawEng.handleInput('x');
    rt += 250;
    const wrong2 = rawEng.handleInput('y');
    assert.equal(wrong2.snapshot.liveCpm, 0);
    // 2 wrong keystrokes over 250ms on line 1 => (2 - 1) * 60000 / 250 = 240 CPM (not 480)
    assert.equal(wrong2.snapshot.rawCpm, 240);

    // Completed line 1 (4 chars / 750ms = 240 CPM) + 1 wrong key on line 2 (0ms)
    const rawEng2 = new SessionEngine('en-common', '英文高频', { nowFn: () => rt });
    rawEng2.startLine(makeItem('abcd'), 'l-raw-2a');
    for (let i = 0; i < 4; i += 1) {
      if (i > 0) rt += 250;
      rawEng2.handleInput('abcd'[i]!);
    }
    rawEng2.startLine(makeItem('wxyz'), 'l-raw-2b');
    const line2Wrong = rawEng2.handleInput('q');
    assert.equal(line2Wrong.snapshot.liveCpm, 240);
    // (4 + 1 - 2) * 60000 / 750 = 240 CPM (not 320)
    assert.equal(line2Wrong.snapshot.rawCpm, 240);
  });
});

describe('AutoCoach', () => {
  it('uses canonical Stage 2 bankPool and rotates multi-bank stages deterministically across days', () => {
    assert.equal(AUTO_COACH_STAGES.length, 7);
    assert.deepEqual(AUTO_COACH_STAGES[1].bankPool, ['sym-pure', 'pinky-symbols']);

    const dayA = new AutoCoach('2026-12-24');
    const dayASecond = new AutoCoach('2026-12-24');
    const dayB = new AutoCoach('2026-12-25');

    assert.equal(computeDateSeed('2026-12-24') + 1, computeDateSeed('2026-12-25'));
    assert.equal(dayA.getCurrentStage().bankId, dayASecond.getCurrentStage().bankId);
    // Stage 0 has 2 banks ('num-pure', 'num-ladder') -> consecutive days rotate cleanly
    assert.notEqual(dayA.getCurrentStage().bankId, dayB.getCurrentStage().bankId);

    // Exact parity with vscode-ext: bankPool[(seed + cycleCount) % bankPool.length] across all stages
    const seedA = computeDateSeed('2026-12-24');
    const parityCoach = new AutoCoach('2026-12-24');
    for (let i = 0; i < AUTO_COACH_STAGES.length; i += 1) {
      const st = parityCoach.getCurrentStage();
      const expectedPool = AUTO_COACH_STAGES[i].bankPool;
      assert.equal(st.bankId, expectedPool[seedA % expectedPool.length]);
      parityCoach.advanceStage('2026-12-24');
    }
  });

  it('completes all 7 daily stages, enters loop pool, and resets cleanly on midnight rollover', () => {
    const coach = new AutoCoach('2026-12-24');
    let roundDone = false;
    let totalLines = 0;

    for (const st of AUTO_COACH_STAGES) {
      for (let i = 0; i < st.targetLines; i += 1) {
        const res = coach.recordLineComplete('2026-12-24');
        totalLines += 1;
        if (res.dailyRoundCompleted) {
          roundDone = true;
        }
      }
    }

    assert.equal(totalLines, 23);
    assert.equal(roundDone, true);
    assert.equal(coach.getCurrentStage().roundCompleted, true);
    assert.equal(coach.getCurrentStage().bankId, 'weak-drill');

    // Midnight rollover resets to Stage 0 line 0
    assert.equal(coach.ensureDate('2026-12-25'), true);
    const nextDay = coach.getCurrentStage();
    assert.equal(nextDay.stageIndex, 0);
    assert.equal(nextDay.lineInStage, 0);
    assert.equal(nextDay.roundCompleted, false);
  });

  it('clamps corrupted or out-of-range snapshots safely', () => {
    const coach = AutoCoach.fromSnapshot(
      {
        date: '2026-12-24',
        stageIndex: 99,
        lineInStage: 42,
        roundCompleted: false,
        cycleCount: -5
      },
      '2026-12-24'
    );
    const st = coach.getCurrentStage();
    assert.ok(st.stageIndex >= 0 && st.stageIndex < AUTO_COACH_STAGES.length);
    assert.ok(st.lineInStage >= 0 && st.lineInStage < st.targetLines);
    assert.equal(coach.getSnapshot().cycleCount, 0);

    // Stale date snapshot is ignored
    const stale = AutoCoach.fromSnapshot(
      {
        date: '2026-12-20',
        stageIndex: 4,
        lineInStage: 2,
        roundCompleted: true,
        cycleCount: 3
      },
      '2026-12-24'
    );
    assert.equal(stale.getCurrentStage().stageIndex, 0);
    assert.equal(stale.getCurrentStage().roundCompleted, false);
  });
});

describe('fingerMap', () => {
  it('covers all 95 printable ASCII characters and rejects unknown control/non-ASCII chars', () => {
    const keyIds = new Set(KEYBOARD_KEYS.map((k) => k.id));
    for (let code = 0x20; code <= 0x7e; code += 1) {
      const ch = String.fromCharCode(code);
      assert.equal(isKnownKeyChar(ch), true, `Expected ASCII 0x${code.toString(16)} to be known`);
      const info = getFingerInfo(ch);
      assert.equal(info.known, true);
      assert.ok(keyIds.has(info.baseKey), `Missing baseKey '${info.baseKey}' in KEYBOARD_KEYS`);
      if (info.shifted) {
        const expectedShift = info.finger.startsWith('左') ? '右5' : '左1';
        assert.equal(info.shiftFinger, expectedShift);
      }
    }

    assert.equal(isKnownKeyChar('\t'), false);
    assert.equal(isKnownKeyChar('中'), false);
    assert.equal(getFingerInfo('\u0007').known, false);
    assert.equal(formatFingerInstruction('\u0007'), '');
  });

  it('uses exact 15u ANSI row widths including standard 60% Row 4 (6.25u spacebar)', () => {
    for (let row = 0; row <= 4; row += 1) {
      const keys = KEYBOARD_KEYS.filter((k) => k.row === row);
      const sum = keys.reduce((acc, k) => acc + k.w, 0);
      assert.equal(sum, KEYBOARD_TOTAL_UNITS, `Row ${row} width mismatch: ${sum}`);
    }
    const space = KEYBOARD_KEYS.find((k) => k.id === ' ');
    assert.equal(space?.w, 6.25);
  });

  it('resolves Left/Right modifiers via KeyboardEvent.code and includes reach arrows on shifted keys', () => {
    assert.equal(resolvePressedKeyId('Shift', 'ShiftLeft'), 'shift-left');
    assert.equal(resolvePressedKeyId('Shift', 'ShiftRight'), 'shift-right');
    assert.equal(resolvePressedKeyId('Control', 'ControlRight'), 'ctrl-right');
    assert.equal(resolvePressedKeyId('Alt', 'AltRight'), 'alt-right');
    assert.equal(resolvePressedKeyId('Backspace', 'Backspace'), 'backspace');
    assert.equal(resolvePressedKeyId('Process', 'KeyE'), 'e');
    assert.deepEqual(resolveReleaseKeyIds('A', 'KeyA'), ['a']);
    assert.deepEqual(resolveReleaseKeyIds('Process', 'Digit5'), ['5']);

    const bang = formatFingerInstruction('!');
    assert.ok(bang.includes('↑2'), `Expected reach arrow in shifted caption, got: ${bang}`);
    const pipe = formatFingerInstruction('|');
    assert.ok(pipe.includes('↗3'), `Expected reach arrow in shifted caption, got: ${pipe}`);

    assert.equal(isPossibleShiftMiss('!', '1'), true);
    assert.equal(isPossibleShiftMiss('a', 'A'), false);
    assert.equal(isOverShiftError('a', 'A'), true);
    assert.equal(isWrongHandShift('!', 'shift-left').wrong, true);
    assert.equal(isWrongHandShift('!', 'shift-right').wrong, false);
    assert.equal(isWrongHandShift('?', 'shift-right').wrong, true);
    assert.equal(isWrongHandShift('?', 'shift-left').wrong, false);
  });
});

describe('SoundEngine', () => {
  it('handles settings, headless safety, suspended guard, and suspend-on-mute cleanly', () => {
    const engine = new SoundEngine(false, 2.5, 'click');
    assert.equal(engine.isEnabled(), false);
    assert.equal(engine.getVolume(), 1);
    assert.equal(engine.getProfile(), 'click');

    engine.setVolume(Number.NaN);
    assert.equal(engine.getVolume(), 0.75);

    // Safe no-op in headless Node without window (throws fail the test)
    engine.unlock();
    engine.playKeyClick('KeyA');
    engine.playKeyClick('Backspace');
    engine.playErrorThud();
    engine.playLineComplete();
    engine.dispose();

    // Test AudioContext lifecycle with a lightweight mock
    let resumeCalls = 0;
    let suspendCalls = 0;
    let closeCalls = 0;
    let oscStarts = 0;
    const offsets: number[] = [];
    const playbackRates: number[] = [];
    let ctxState: AudioContextState = 'suspended';
    let mockCtxTime = 1.0;

    const makeParam = () => ({
      setValueAtTime() {},
      linearRampToValueAtTime() {},
      exponentialRampToValueAtTime() {},
      setTargetAtTime() {}
    });

    class MockAudioContext {
      public sampleRate = 44100;
      public get currentTime() {
        return mockCtxTime;
      }
      public destination = {};
      public get state(): AudioContextState {
        return ctxState;
      }
      public createGain() {
        return { gain: makeParam(), connect() {}, disconnect() {} };
      }
      public createDynamicsCompressor() {
        return {
          threshold: makeParam(),
          knee: makeParam(),
          ratio: makeParam(),
          attack: makeParam(),
          release: makeParam(),
          connect() {},
          disconnect() {}
        };
      }
      public createBuffer(_ch: number, len: number) {
        const arr = new Float32Array(len);
        return { getChannelData: () => arr };
      }
      public createBufferSource() {
        const rate = { value: 1 };
        return { buffer: null, playbackRate: rate, connect() {}, stop() {},
          start(_at: number, offset?: number) {
            if (offset !== undefined) {
              offsets.push(Math.round(offset * 10));
              playbackRates.push(rate.value);
            }
          } };
      }
      public createBiquadFilter() {
        return { type: 'bandpass', frequency: makeParam(), Q: makeParam(), connect() {} };
      }
      public createOscillator() {
        return {
          type: 'triangle',
          frequency: makeParam(),
          connect() {},
          start() {
            oscStarts += 1;
          },
          stop() {}
        };
      }
      public resume() {
        resumeCalls += 1;
        return Promise.resolve();
      }
      public suspend() {
        suspendCalls += 1;
        ctxState = 'suspended';
        return Promise.resolve();
      }
      public close() {
        closeCalls += 1;
        ctxState = 'closed';
        return Promise.resolve();
      }
    }

    const prevWindow = (globalThis as unknown as { window?: unknown }).window;
    (globalThis as unknown as { window: unknown }).window = { AudioContext: MockAudioContext };
    try {
      const mockEngine = new SoundEngine(false, 0.8, 'thock');
      mockEngine.setKeyboardSamples({ duration: 38.4 } as AudioBuffer);
      mockEngine.setEnabled(true);
      assert.equal(resumeCalls, 1);

      // While suspended, playKeyClick must NOT schedule into frozen timeline
      mockEngine.playKeyClick('KeyA');
      assert.equal(oscStarts, 0);

      assert.equal(offsets.length, 0);
      // Physical releases follow keyup, previews use timed releases.
      ctxState = 'running';
      assert.deepEqual(ALL_SOUND_PROFILES, [
        'thock',
        'click',
        'soft',
        'marble',
        'tactile',
        'typewriter',
        'creamy',
        'crystal', 'bamboo', 'bubble', 'copper', 'prism',
        'felt', 'sand', 'paper', 'camera_snap', 'soda', 'paw_pad', 'spring', 'arcade', 'sonar', 'porcelain_tap', 'clockwork', 'teleport'
      ]);
      assert.equal(normalizeSoundProfile('marble'), 'marble');
      assert.equal(normalizeSoundProfile('tactile'), 'tactile');
      assert.equal(normalizeSoundProfile('typewriter'), 'typewriter');
      assert.equal(normalizeSoundProfile('creamy'), 'creamy');
      assert.equal(normalizeSoundProfile('crystal'), 'crystal');
      assert.equal(normalizeSoundProfile('unknown-pack'), 'thock');

      for (const [bank, profile] of ALL_SOUND_PROFILES.entries()) {
        offsets.length = 0;
        mockEngine.setProfile(profile);
        mockEngine.playKeyClick('KeyA', true);
        assert.equal(offsets.length, 1);
        mockEngine.releaseKey('KeyA');
        mockEngine.releaseKey('KeyA');
        mockEngine.playKeyClick('Space');
        mockEngine.playKeyClick('Backspace');
        mockEngine.playKeyClick('Enter');
        assert.equal(offsets.length, 8);
        const local = offsets.map(n => n - 16 * bank);
        assert.ok(local[0] >= 0 && local[0] < 6);
        assert.ok([6, 7].includes(local[2]));
        assert.ok([8, 9].includes(local[4]));
        assert.ok([10, 11].includes(local[6]));
        assert.ok([1, 3, 5, 7].every(i => local[i] >= 12 && local[i] < 16));
        mockEngine.preview(profile);
        assert.equal(offsets.length, 20);
      }
      assert.equal(oscStarts, 0);
      offsets.length = 0;
      mockEngine.setMix({ keys: 0, ui: 0, feedback: 0, reward: 0 });
      const muted = oscStarts;
      mockEngine.playKeyClick('Backspace');
      mockEngine.playLineComplete();
      mockEngine.page('shop');
      mockEngine.award('legendary');
      assert.equal(oscStarts, muted);
      mockEngine.setMix({ keys: 0, ui: .3, feedback: .5, reward: .6 });
      mockEngine.preview('bamboo');
      assert.equal(offsets.length, 0);
      assert.equal(oscStarts, muted);
      mockEngine.page('history');
      mockEngine.playErrorThud();
      mockEngine.cue('equip');
      mockEngine.award('legendary');
      assert.ok(oscStarts > muted + 8);
      mockEngine.setVolume(0);
      const silent = oscStarts;
      mockEngine.award('rare');
      assert.equal(oscStarts, silent);

      // Disabling suspends the active AudioContext
      mockEngine.setEnabled(false);
      assert.equal(suspendCalls, 1);

      // Simulate high currentTime on old context, then dispose and recreate at low currentTime (0.05s):
      // stale lastReward and lastBeam must NOT suppress cues or falsely accelerate first stroke.
      mockCtxTime = 50.0;
      mockEngine.setMix({ keys: 1, ui: 0.3, feedback: 0.5, reward: 0.6 });
      mockEngine.setVolume(0.8);
      mockEngine.setEnabled(true);
      ctxState = 'running';
      mockEngine.cue('claim');
      mockEngine.setProfile('teleport');
      mockEngine.playKeyClick('KeyA');
      mockEngine.dispose();
      assert.equal(closeCalls, 1);

      mockCtxTime = 0.05;
      const beforeClaim = oscStarts;
      playbackRates.length = 0;
      mockEngine.setKeyboardSamples({ duration: 38.4 } as AudioBuffer);
      mockEngine.setEnabled(true);
      ctxState = 'running';
      mockEngine.cue('claim');
      assert.ok(oscStarts > beforeClaim, 'Expected claim cue to fire immediately after dispose/recreate');
      mockEngine.playKeyClick('KeyA');
      assert.ok(playbackRates.length >= 1 && playbackRates[0]! < 1.1, `Expected fresh teleport rate near 1.0, got ${playbackRates[0]}`);
      mockEngine.dispose();
      assert.equal(closeCalls, 2);
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as unknown as { window?: unknown }).window;
      } else {
        (globalThis as unknown as { window: unknown }).window = prevWindow;
      }
    }
  });
});

describe('Keyboard workshop geometry', () => {
  it('maps all 60 designs to distinct switch profiles with finite paths for every key', () => {
    const profiles = new Set<string>();
    for (const style of KEYBOARD_STYLES) {
      const board = boards[style.id];
      profiles.add(board.profile);
      for (const key of KEYBOARD_KEYS) {
        const width = key.w * 50 - 5 - 2 * board.inset;
        const height = 42 - 2 * board.inset - style.skirtDepthPx;
        const d = outline(board.profile, width, height, key.row);
        assert.ok(d.startsWith('M') && d.endsWith('Z') && !/NaN|undefined|Infinity/.test(d));
      }
    }
    assert.equal(profiles.size, 60);
  });
});

describe('TypingCanvas caretLayout helpers', () => {
  const sampleBoxes: CharBox[] = [
    { x: 10, y: 20, w: 12, h: 24, bottom: 44, top: 14 },
    { x: 22, y: 180, w: 4, h: 12, bottom: 192, top: 142 },
    { x: 34, y: 310, w: 14, h: 26, bottom: 336, top: 272 }
  ];

  it('computes bar, block, and underline caret geometry with minimum clamps', () => {
    assert.deepEqual(computeCaretTransform(sampleBoxes[0]!, 'bar'), {
      width: '2.5px',
      height: '20px',
      transform: 'translate3d(10px,22px,0)'
    });
    assert.deepEqual(computeCaretTransform(sampleBoxes[1]!, 'bar'), {
      width: '2.5px',
      height: '14px',
      transform: 'translate3d(22px,182px,0)'
    });
    assert.deepEqual(computeCaretTransform(sampleBoxes[1]!, 'block'), {
      width: '8px',
      height: '16px',
      transform: 'translate3d(22px,181px,0)'
    });
    assert.deepEqual(computeCaretTransform(sampleBoxes[0]!, 'underline'), {
      width: '10px',
      height: '3px',
      transform: 'translate3d(11px,41px,0)'
    });
    assert.deepEqual(computeCaretTransform(sampleBoxes[1]!, 'underline'), {
      width: '5px',
      height: '3px',
      transform: 'translate3d(23px,189px,0)'
    });
  });

  it('resets scrollTop at index 0 and clamps bottom/top viewport overflow', () => {
    assert.equal(computeNextScrollTop(0, sampleBoxes[0]!, 95, 160), 0);
    // In-view box keeps scrollTop unchanged
    assert.equal(computeNextScrollTop(1, sampleBoxes[1]!, 100, 160), 100);
    // Box bottom (336) exceeds scrollTop (100) + clientHeight (160) - 22 = 238
    assert.equal(computeNextScrollTop(2, sampleBoxes[2]!, 100, 160), 198);
    // Box top (142) is above current scrollTop (200)
    assert.equal(computeNextScrollTop(1, sampleBoxes[1]!, 200, 160), 142);
  });

  it('handles pace caret clamping, pause hiding, and empty/missing entries', () => {
    assert.equal(computePaceTransform(null, 0, false, 3), null);
    assert.equal(computePaceTransform([], 0, false, 3), null);
    assert.equal(computePaceTransform(sampleBoxes, null, false, 3), null);
    assert.equal(computePaceTransform(sampleBoxes, -1, false, 3), null);
    assert.equal(computePaceTransform(sampleBoxes, 1, true, 3), null);
    assert.deepEqual(computePaceTransform(sampleBoxes, 1, false, 3), {
      height: '14px',
      transform: 'translate3d(22px,182px,0)'
    });
    // Clamps pace index beyond maxLen - 1
    assert.deepEqual(computePaceTransform(sampleBoxes, 99, false, 3), {
      height: '22px',
      transform: 'translate3d(34px,312px,0)'
    });
  });
});

describe('cross-engine golden-session parity fixture', () => {
  it('matches shared/fixtures/golden-session.json line and session metrics exactly', () => {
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
    const engine = new SessionEngine(fixture.bankId, fixture.bankName, { nowFn: () => now });
    for (const line of fixture.lines) {
      now += line.gapBeforeMs;
      engine.startLine(makeItem(line.targetText), line.lineId);
      let completedLine: ReturnType<SessionEngine['handleInput']>['completedLine'];
      for (const act of line.actions) {
        now += act.dtMs;
        if (act.kind === 'backspace') {
          engine.handleBackspace();
        } else {
          const out = engine.handleInput(act.ch!);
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

    const { summary } = engine.finishSession();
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

  it('keeps rawCpm consistent between getSnapshot and finishSession when ending on an all-error line', () => {
    let now = 1_000;
    const engine = new SessionEngine('en-common', '英文常用', { nowFn: () => now });
    engine.startLine(makeItem('abcd'), 'l1');
    engine.handleInput('x');
    now += 300;
    engine.handleInput('y');
    now += 300;
    engine.handleBackspace();
    now += 300;
    engine.handleInput('z');

    const beforeFinish = engine.getSnapshot();
    const firstFinish = engine.finishSession();
    const secondFinish = engine.finishSession();

    assert.equal(beforeFinish.liveCpm, 0);
    assert.equal(firstFinish.summary.avgCpm, 0);
    assert.equal(firstFinish.summary.rawCpm, beforeFinish.rawCpm);
    assert.equal(secondFinish.summary.rawCpm, firstFinish.summary.rawCpm);
  });
});
