import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAnchorLines,
  applyLineDelta,
  isCursorOnInputLine
} from '../src/anchorTracker';

test('computeAnchorLines starts on current+next when active line is blank', () => {
  assert.deepEqual(computeAnchorLines(113, 120, true), { promptLine: 113, inputLine: 114 });
  assert.deepEqual(computeAnchorLines(0, 2, true), { promptLine: 0, inputLine: 1 });
  assert.equal(computeAnchorLines(1, 2, true), null);
  assert.equal(computeAnchorLines(9, 10, true), null);
});

test('computeAnchorLines rejects code line within last 2 lines of document', () => {
  assert.equal(computeAnchorLines(8, 10, false), null);
  assert.equal(computeAnchorLines(9, 10, false), null);
  assert.equal(computeAnchorLines(0, 2, false), null);
  assert.deepEqual(computeAnchorLines(7, 10, false), { promptLine: 8, inputLine: 9 });
  assert.deepEqual(computeAnchorLines(0, 3, false), { promptLine: 1, inputLine: 2 });
});

test('applyLineDelta shifts anchor lines on edits above and ignores edits below', () => {
  // Insert 3 lines above promptLine 10
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 2, endLine: 2, newLineCount: 4 }]),
    { promptLine: 13, inputLine: 14, invalidated: false }
  );
  // Delete 2 lines above promptLine 10
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 4, endLine: 6, newLineCount: 1 }]),
    { promptLine: 8, inputLine: 9, invalidated: false }
  );
  // Edit strictly below inputLine 11 does not shift
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 12, endLine: 12, newLineCount: 5 }]),
    { promptLine: 10, inputLine: 11, invalidated: false }
  );
  // Delete spanning promptLine invalidates anchor
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 9, endLine: 12, newLineCount: 1 }]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );
  // Deleting line L above promptLine (Ctrl+Shift+K style range (9,0)->(10,0)) shifts UP without invalidating
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 9, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 1 }]),
    { promptLine: 9, inputLine: 10, invalidated: false }
  );
  // Pressing Enter at col 0 of promptLine shifts anchor DOWN
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 10, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 2 }]),
    { promptLine: 11, inputLine: 12, invalidated: false }
  );
  // Multiple simultaneous pre-edit changes accumulate against original promptLine
  assert.deepEqual(
    applyLineDelta(10, [
      { startLine: 2, endLine: 2, newLineCount: 3 }, // +2
      { startLine: 5, endLine: 6, newLineCount: 1 }  // -1
    ]),
    { promptLine: 11, inputLine: 12, invalidated: false }
  );
});

test('isCursorOnInputLine requires exact editor, active state, single empty selection on inputLine', () => {
  assert.equal(isCursorOnInputLine(true, true, 11, 11, 1, true), true);
  assert.equal(isCursorOnInputLine(false, true, 11, 11, 1, true), false);
  assert.equal(isCursorOnInputLine(true, false, 11, 11, 1, true), false);
  assert.equal(isCursorOnInputLine(true, true, 10, 11, 1, true), false);
  assert.equal(isCursorOnInputLine(true, true, 11, 11, 2, true), false);
  assert.equal(isCursorOnInputLine(true, true, 11, 11, 1, false), false);
});
