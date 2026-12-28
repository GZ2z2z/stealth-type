import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  analyzeWeaknesses,
  analyzeWeaknessesAsync,
  analyzeWeaknessesFromEvents,
  buildWeakDrillBank,
  clearWeaknessCache,
  readRecentJsonlLines,
  readRecentJsonlLinesAsync
} from '../src/weakness';
import { loadWordbanks } from '../src/wordbanks';

const BUILTIN_DIR = path.resolve(__dirname, '..', '..', 'wordbanks');

test('analyzeWeaknessesFromEvents ranks weak fingers, weak keys, and missed words', () => {
  const events: any[] = [
    // Heavy errors on 'u' (右2) and 'z' (左1) inside token "zhuo" / "zhuang"
    { id: '1', ts: 1, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'zh-common', lineId: 'l1', idx: 0, expected: 'z', actual: 'x', correct: false, wasCorrected: false, finger: '左1', shiftFinger: null, possibleShiftMiss: false, latencyMs: 200, tokenText: '桌' },
    { id: '2', ts: 2, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'zh-common', lineId: 'l1', idx: 0, expected: 'z', actual: 'x', correct: false, wasCorrected: false, finger: '左1', shiftFinger: null, possibleShiftMiss: false, latencyMs: 180, tokenText: '桌' },
    { id: '3', ts: 3, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'zh-common', lineId: 'l1', idx: 0, expected: 'z', actual: 'z', correct: true, wasCorrected: true, finger: '左1', shiftFinger: null, possibleShiftMiss: false, latencyMs: 150, tokenText: '桌' },
    { id: '4', ts: 4, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'zh-common', lineId: 'l1', idx: 2, expected: 'u', actual: 'i', correct: false, wasCorrected: false, finger: '右2', shiftFinger: null, possibleShiftMiss: false, latencyMs: 190, tokenText: '都' },
    { id: '5', ts: 5, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'zh-common', lineId: 'l1', idx: 2, expected: 'u', actual: 'u', correct: true, wasCorrected: true, finger: '右2', shiftFinger: null, possibleShiftMiss: false, latencyMs: 160, tokenText: '都' },
    { id: '6', ts: 6, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'en-common', lineId: 'l2', idx: 0, expected: 'a', actual: 'a', correct: true, wasCorrected: false, finger: '左1', shiftFinger: null, possibleShiftMiss: false, latencyMs: 110, tokenText: 'all' },
    { id: '7', ts: 7, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'en-common', lineId: 'l2', idx: 1, expected: 'k', actual: 'k', correct: true, wasCorrected: false, finger: '右3', shiftFinger: null, possibleShiftMiss: false, latencyMs: 100, tokenText: 'ok' },
    { id: '8', ts: 8, sessionId: 's1', epoch: 0, type: 'keystroke', bankId: 'en-common', lineId: 'l2', idx: 2, expected: 'k', actual: 'k', correct: true, wasCorrected: false, finger: '右3', shiftFinger: null, possibleShiftMiss: false, latencyMs: 100, tokenText: 'ok' }
  ];

  const profile = analyzeWeaknessesFromEvents(events);
  assert.equal(profile.hasData, true);
  assert.equal(profile.weakKeys[0], 'z');
  assert.ok(profile.weakKeys.includes('u'));
  assert.ok(profile.weakFingers.includes('左1'));
  assert.ok(profile.weakFingers.includes('右2'));
  assert.ok(!profile.weakFingers.includes('右3'));
  assert.equal(profile.weakWords[0].text, '桌');
  assert.ok(profile.summaryText.includes('弱键'));
  assert.ok(profile.summaryText.includes('弱指'));
});

test('analyzeWeaknesses respects reset-epoch and skips old events', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-weak-'));
  try {
    fs.writeFileSync(path.join(dir, 'reset-epoch'), '2', 'utf8');
    const oldEv = { id: 'old', ts: 1, sessionId: 's1', epoch: 1, type: 'keystroke', bankId: 'en', lineId: 'l1', idx: 0, expected: 'q', actual: 'w', correct: false, wasCorrected: false, finger: '左1', shiftFinger: null, possibleShiftMiss: false, latencyMs: 100 };
    fs.writeFileSync(path.join(dir, 'events.jsonl'), JSON.stringify(oldEv) + '\n', 'utf8');

    const profile = analyzeWeaknesses(dir);
    assert.equal(profile.hasData, false);
    assert.equal(profile.weakKeys.length, 0);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildWeakDrillBank builds valid targeted wordbank on both cold-start and personalized profiles', () => {
  const banks = loadWordbanks(BUILTIN_DIR);

  // Cold start
  const cold = analyzeWeaknessesFromEvents([]);
  const coldBank = buildWeakDrillBank(cold, banks);
  assert.equal(coldBank.id, 'weak-drill');
  assert.equal(coldBank.name, '强化弱项');
  assert.ok(coldBank.items.length >= 20);

  // Personalized targeting 'z', 'q', 'u', '左1', '右2'
  const hot = analyzeWeaknessesFromEvents([
    { type: 'keystroke', expected: 'z', correct: false, finger: '左1', tokenText: 'zero' },
    { type: 'keystroke', expected: 'q', correct: false, finger: '左1', tokenText: 'quick' },
    { type: 'keystroke', expected: 'u', correct: false, finger: '右2', tokenText: '桌' }
  ]);
  const hotBank = buildWeakDrillBank(hot, banks);
  assert.ok(hotBank.items.length >= 30);
  for (const item of hotBank.items) {
    assert.ok(item.tokens.length > 0);
    assert.ok(item.targetText.length > 0);
    for (const t of item.tokens) {
      assert.match(t.keys, /^[\x20-\x7E]+$/);
    }
  }
  const combinedText = hotBank.items.map((i) => i.targetText).join(' ');
  assert.ok(combinedText.includes('z') || combinedText.includes('q') || combinedText.includes('u'));
});

test('weakness analyzer extracts weak bigrams and applies SRS graduation after 3 clean hits', () => {
  const events: any[] = [
    // Bigram 'fr' missed twice (same finger 左4)
    { type: 'keystroke', expected: 'r', correct: false, wasCorrected: false, finger: '左4', tokenText: 'from', bigram: 'fr', sameFinger: true, latencyMs: 320 },
    { type: 'keystroke', expected: 'r', correct: false, wasCorrected: false, finger: '左4', tokenText: 'from', bigram: 'fr', sameFinger: true, latencyMs: 280 },
    { type: 'keystroke', expected: 'r', correct: true, wasCorrected: true, finger: '左4', tokenText: 'from', bigram: 'fr', sameFinger: true, latencyMs: 200 },
    // Word 'cat' missed once, then 3 clean non-corrected hits -> graduates!
    { type: 'keystroke', expected: 'c', correct: false, wasCorrected: false, finger: '左3', tokenText: 'cat', bigram: 'ac', sameFinger: false, latencyMs: 200 },
    { type: 'keystroke', expected: 'c', correct: true, wasCorrected: false, finger: '左3', tokenText: 'cat', bigram: 'ac', sameFinger: false, latencyMs: 120 },
    { type: 'keystroke', expected: 'c', correct: true, wasCorrected: false, finger: '左3', tokenText: 'cat', bigram: 'ac', sameFinger: false, latencyMs: 110 },
    { type: 'keystroke', expected: 'c', correct: true, wasCorrected: false, finger: '左3', tokenText: 'cat', bigram: 'ac', sameFinger: false, latencyMs: 100 }
  ];

  const profile = analyzeWeaknessesFromEvents(events);
  assert.ok(profile.weakBigrams.includes('fr'));
  assert.equal(profile.graduatedCount, 1);
  assert.equal(profile.weakWords.some((w) => w.text === 'cat'), false);
  assert.ok(profile.weakWords.some((w) => w.text === 'from'));
});

test('SRS word mastery tracks per-word occurrence (multi-letter word cannot graduate mid-word on its own miss)', () => {
  const makeWord = (lineId: string, word: string, missFirst: boolean) => {
    const out: any[] = [];
    let idx = 0;
    if (missFirst) {
      out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: 0, expected: word[0], correct: false, wasCorrected: false, finger: '左2', tokenText: word, latencyMs: 180 });
      out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: 0, expected: word[0], correct: true, wasCorrected: true, finger: '左2', tokenText: word, latencyMs: 140 });
      idx = 1;
    }
    for (; idx < word.length; idx++) {
      out.push({ type: 'keystroke', sessionId: 's1', lineId, idx, expected: word[idx], correct: true, wasCorrected: false, finger: '右4', tokenText: word, latencyMs: 120 });
    }
    return out;
  };

  // Mistype char 0 of 5-letter 'world', fix it, then cleanly type 'o','r','l','d' (4 clean chars in SAME word)
  const missedOnce = makeWord('l1', 'world', true);
  const p1 = analyzeWeaknessesFromEvents(missedOnce);
  assert.equal(p1.graduatedCount, 0);
  assert.equal(p1.weakWords.some((w) => w.text === 'world' && w.cleanStreak === 0), true);

  // Two clean word occurrences -> streak 2, still NOT graduated
  const twoClean = [...missedOnce, ...makeWord('l2', 'world', false), ...makeWord('l3', 'world', false)];
  const p2 = analyzeWeaknessesFromEvents(twoClean);
  assert.equal(p2.graduatedCount, 0);
  assert.equal(p2.weakWords.some((w) => w.text === 'world' && w.cleanStreak === 2), true);

  // Third clean word occurrence -> graduates!
  const threeClean = [...twoClean, ...makeWord('l4', 'world', false)];
  const p3 = analyzeWeaknessesFromEvents(threeClean);
  assert.equal(p3.graduatedCount, 1);
  assert.equal(p3.weakWords.some((w) => w.text === 'world'), false);
});

test('readRecentJsonlLines tails large UTF-8 JSONL safely and analyzeWeaknesses caches by stat+epoch', () => {
  clearWeaknessCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-weak-tail-'));
  try {
    const eventsPath = path.join(dir, 'events.jsonl');
    // Write >600 KB of multi-byte UTF-8 JSONL lines spanning multiple 256 KB tail chunks
    const lines: string[] = [];
    for (let i = 0; i < 3200; i++) {
      const isRecent = i >= 3190;
      lines.push(
        JSON.stringify({
          id: `ev-${i}`,
          ts: 1700000000000 + i,
          sessionId: 's1',
          epoch: 0,
          type: 'keystroke',
          lineId: `l-${i}`,
          idx: 0,
          expected: isRecent ? 'q' : 'a',
          actual: isRecent ? 'w' : 'a',
          correct: !isRecent,
          wasCorrected: false,
          finger: '左1',
          tokenText: isRecent ? '测试弱词' : '日常占位中文文本数据'
        })
      );
    }
    fs.writeFileSync(eventsPath, lines.join('\n') + '\n', 'utf8');

    // Limit tail bytes below file size so pos > 0 and chunk boundary slicing is exercised!
    const tailed = readRecentJsonlLines(eventsPath, 50, 32 * 1024);
    assert.ok(tailed.length > 0 && tailed.length <= 50);
    for (const l of tailed) {
      if (l.trim()) {
        assert.doesNotThrow(() => JSON.parse(l));
      }
    }

    const p1 = analyzeWeaknesses(dir);
    assert.equal(p1.hasData, true);
    assert.equal(p1.weakKeys[0], 'q');

    // Second call with unchanged file returns exact cached reference
    const p2 = analyzeWeaknesses(dir);
    assert.strictEqual(p2, p1);

    // Bumping reset-epoch invalidates cache immediately
    fs.writeFileSync(path.join(dir, 'reset-epoch'), '1', 'utf8');
    const p3 = analyzeWeaknesses(dir);
    assert.equal(p3.hasData, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('analyzeWeaknessesAsync matches sync analysis, shares cache, and respects reset-epoch', async () => {
  clearWeaknessCache();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-weak-async-'));
  try {
    const eventsPath = path.join(dir, 'events.jsonl');
    const lines = [
      JSON.stringify({ epoch: 0, type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 0, expected: 'p', correct: false, wasCorrected: false, finger: '右5', latencyMs: 200 }),
      JSON.stringify({ epoch: 0, type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 1, expected: 'q', correct: false, wasCorrected: false, finger: '左1', latencyMs: 220 }),
      JSON.stringify({ epoch: 0, type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 2, expected: 'p', correct: false, wasCorrected: false, finger: '右5', latencyMs: 180 })
    ];
    fs.writeFileSync(eventsPath, lines.join('\n') + '\n', 'utf8');

    const asyncLines = await readRecentJsonlLinesAsync(eventsPath, 10, 4096);
    assert.deepEqual(asyncLines, readRecentJsonlLines(eventsPath, 10, 4096));

    const pAsync = await analyzeWeaknessesAsync(dir);
    assert.equal(pAsync.hasData, true);
    assert.equal(pAsync.weakKeys[0], 'p');

    // Sync call hits exact cached profile populated by async call
    const pSync = analyzeWeaknesses(dir);
    assert.strictEqual(pSync, pAsync);

    // Bumping reset-epoch invalidates async cache too
    fs.writeFileSync(path.join(dir, 'reset-epoch'), '2', 'utf8');
    const pReset = await analyzeWeaknessesAsync(dir);
    assert.equal(pReset.hasData, false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('SRS splits consecutive reduplicated single Hanzi tokens and enforces idx span continuity', () => {
  const pushSyllable = (out: any[], lineId: string, startIdx: number, token: string, keys: string, missFirst = false) => {
    for (let i = 0; i < keys.length; i++) {
      if (i === 0 && missFirst) {
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: false, wasCorrected: false, finger: '左1', tokenText: token, latencyMs: 120 });
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: true, wasCorrected: true, finger: '左1', tokenText: token, latencyMs: 120 });
      } else {
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: true, wasCorrected: false, finger: '左1', tokenText: token, latencyMs: 120 });
      }
    }
  };

  // 1) '轻' missed once, then clean '轻轻' counts as +2 clean occurrences (streak = 2, not 1!)
  const qingEvents: any[] = [];
  pushSyllable(qingEvents, 'l1', 0, '轻', 'qing', true);
  qingEvents.push({ type: 'line_complete' });
  pushSyllable(qingEvents, 'l2', 0, '轻', 'qing', false);
  pushSyllable(qingEvents, 'l2', 4, '轻', 'qing', false);
  qingEvents.push({ type: 'line_complete' });

  const pq1 = analyzeWeaknessesFromEvents(qingEvents);
  assert.equal(pq1.weakWords.find((w) => w.text === '轻')?.cleanStreak, 2);

  // One more clean '轻' graduates it (total streak = 3)
  pushSyllable(qingEvents, 'l3', 0, '轻', 'qing', false);
  const pq2 = analyzeWeaknessesFromEvents(qingEvents);
  assert.equal(pq2.graduatedCount, 1);
  assert.equal(pq2.weakWords.some((w) => w.text === '轻'), false);

  // 2) '慢慢' where first '慢' had an error and second '慢' was clean -> streak = 1
  const manEvents: any[] = [];
  pushSyllable(manEvents, 'l1', 0, '慢', 'man', true);
  pushSyllable(manEvents, 'l1', 3, '慢', 'man', false);
  const pm = analyzeWeaknessesFromEvents(manEvents);
  assert.equal(pm.weakWords.find((w) => w.text === '慢')?.cleanStreak, 1);

  // 3) Single '南' ('nan') has repeating initial 'n' internally -> must NOT falsely split
  const nanEvents: any[] = [];
  pushSyllable(nanEvents, 'l1', 0, '南', 'nan', true);
  const pn = analyzeWeaknessesFromEvents(nanEvents);
  assert.equal(pn.weakWords.find((w) => w.text === '南')?.cleanStreak, 0);

  // 4) Non-contiguous identical tokens on the same line (idx 0..2 and idx 10..12) must NOT merge
  const gapEvents: any[] = [];
  pushSyllable(gapEvents, 'l1', 0, '南', 'nan', true);
  pushSyllable(gapEvents, 'l1', 10, '南', 'nan', false);
  const pg = analyzeWeaknessesFromEvents(gapEvents);
  assert.equal(pg.weakWords.find((w) => w.text === '南')?.cleanStreak, 1);
});

test('SRS counts one miss per occurrence, resets streak on wasCorrected, splits adjacent ASCII tokens, and preserves reduplicated words', () => {
  // Multiple wrong keystrokes in ONE occurrence increment missCount by 1 (not 2)
  const multiErr = analyzeWeaknessesFromEvents([
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 0, expected: 'f', correct: false, wasCorrected: false, finger: '左4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 0, expected: 'f', correct: false, wasCorrected: false, finger: '左4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 0, expected: 'f', correct: true, wasCorrected: true, finger: '左4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 1, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 2, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    // Adjacent identical non-Hanzi token 'foo' starting at idx 3 -> splits into separate clean occurrence!
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 3, expected: 'f', correct: true, wasCorrected: false, finger: '左4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 4, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l1', idx: 5, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    // Occurrence with only wasCorrected (no correct: false event in window) resets cleanStreak to 0 and increments missCount
    { type: 'keystroke', sessionId: 's1', lineId: 'l2', idx: 0, expected: 'f', correct: true, wasCorrected: true, finger: '左4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l2', idx: 1, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    { type: 'keystroke', sessionId: 's1', lineId: 'l2', idx: 2, expected: 'o', correct: true, wasCorrected: false, finger: '右4', tokenText: 'foo' },
    // Multi-char expected must be ignored
    { type: 'keystroke', sessionId: 's1', lineId: 'l3', idx: 0, expected: 'ab', correct: false, wasCorrected: false, finger: '左1', tokenText: 'ab' }
  ]);
  assert.equal(multiErr.weakWords.find((w) => w.text === 'foo')?.missCount, 2);
  assert.equal(multiErr.weakWords.find((w) => w.text === 'foo')?.cleanStreak, 0);
  assert.equal(multiErr.weakKeys.includes('ab'), false);

  // Reduplicated 2-char word '谢谢' ('xiexie') typed once stays 1 occurrence; typed twice splits into 2!
  const pushWord = (out: any[], lineId: string, startIdx: number, token: string, keys: string, missFirst = false) => {
    for (let i = 0; i < keys.length; i++) {
      if (i === 0 && missFirst) {
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: false, wasCorrected: false, finger: '左2', tokenText: token });
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: true, wasCorrected: true, finger: '左2', tokenText: token });
      } else {
        out.push({ type: 'keystroke', sessionId: 's1', lineId, idx: startIdx + i, expected: keys[i], correct: true, wasCorrected: false, finger: '左2', tokenText: token });
      }
    }
  };
  const xieEvents: any[] = [];
  pushWord(xieEvents, 'l1', 0, '谢谢', 'xiexie', true);
  xieEvents.push({ type: 'line_complete' });
  const px1 = analyzeWeaknessesFromEvents(xieEvents);
  assert.equal(px1.weakWords.find((w) => w.text === '谢谢')?.cleanStreak, 0);

  pushWord(xieEvents, 'l2', 0, '谢谢', 'xiexie', false);
  pushWord(xieEvents, 'l2', 6, '谢谢', 'xiexie', false);
  const px2 = analyzeWeaknessesFromEvents(xieEvents);
  assert.equal(px2.weakWords.find((w) => w.text === '谢谢')?.cleanStreak, 2);
});

test('readRecentJsonlLines drops trailing empty line before slicing maxLines', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'st-weak-nl-'));
  try {
    const filePath = path.join(dir, 'events.jsonl');
    const content = [1, 2, 3, 4, 5].map((n) => JSON.stringify({ n })).join('\n') + '\n';
    fs.writeFileSync(filePath, content, 'utf8');
    const lines = readRecentJsonlLines(filePath, 3, 4096);
    assert.equal(lines.length, 3);
    assert.deepEqual(lines.map((l) => JSON.parse(l).n), [3, 4, 5]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('buildWeakDrillBank falls back to items up to 200 chars when all source items exceed 100 chars', () => {
  const longText = 'word '.repeat(28).trim(); // 139 chars (101..200)
  const longBank = {
    id: 'long-only',
    name: 'Long Only',
    mode: 'en' as const,
    items: [
      {
        tokens: [{ display: longText, keys: longText, kind: 'en' as const }],
        promptText: longText,
        targetText: longText,
        hanziCount: 0
      }
    ]
  };
  const weak = buildWeakDrillBank(analyzeWeaknessesFromEvents([]), [longBank]);
  assert.equal(weak.items.length, 1);
  assert.equal(weak.items[0].targetText, longText);
});
