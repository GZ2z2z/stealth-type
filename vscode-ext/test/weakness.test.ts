import test from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { analyzeWeaknesses, analyzeWeaknessesFromEvents, buildWeakDrillBank } from '../src/weakness';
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
