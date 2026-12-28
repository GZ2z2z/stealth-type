import test from 'node:test';
import assert from 'node:assert/strict';
import {
  affectsAnchorLineContent,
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

test('applyLineDelta invalidates block splits, non-col0 merges onto promptLine, and negative shifts', () => {
  // Pressing Delete at end of line 9 merges promptLine 10 onto line 9 -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 9, endLine: 10, startCharacter: 5, endCharacter: 0, newLineCount: 1 }]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );
  // Pressing Enter mid-line on promptLine splits promptLine from inputLine -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 10, endLine: 10, startCharacter: 4, endCharacter: 4, newLineCount: 2 }]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );
  // Inserting newline on inputLine -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(10, [{ startLine: 11, endLine: 11, startCharacter: 0, endCharacter: 0, newLineCount: 2 }]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );
  // Excessive deletion pushing promptLine negative -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(1, [{ startLine: 0, endLine: 0, newLineCount: 0 }]),
    { promptLine: 0, inputLine: 1, invalidated: false }
  );
  assert.deepEqual(
    applyLineDelta(1, [{ startLine: 0, endLine: 0, newLineCount: -2 }]),
    { promptLine: 1, inputLine: 2, invalidated: true }
  );
  // Same-line edit on promptLine/inputLine does not invalidate but affectsAnchorLineContent reports true
  const sameLine = [{ startLine: 10, endLine: 10, startCharacter: 0, endCharacter: 3, newLineCount: 1 }];
  assert.deepEqual(applyLineDelta(10, sameLine), { promptLine: 10, inputLine: 11, invalidated: false });
  assert.equal(affectsAnchorLineContent(10, sameLine), true);
  assert.equal(affectsAnchorLineContent(10, [{ startLine: 2, endLine: 2, newLineCount: 1 }]), false);
});

test('applyLineDelta tracks running anchor coordinates across sequential multi-change events', () => {
  // Change 1 shifts promptLine 10 -> 12 (+2 above); change 2 splits the SHIFTED promptLine 12 -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(10, [
      { startLine: 2, endLine: 2, newLineCount: 3 },
      { startLine: 12, endLine: 12, startCharacter: 3, endCharacter: 3, newLineCount: 2 }
    ]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );

  // Change 1 deletes line 9 (promptLine 10 -> 9); change 2 splits shifted promptLine 9 -> MUST invalidate
  assert.deepEqual(
    applyLineDelta(10, [
      { startLine: 9, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 1 },
      { startLine: 9, endLine: 9, startCharacter: 2, endCharacter: 2, newLineCount: 2 }
    ]),
    { promptLine: 10, inputLine: 11, invalidated: true }
  );

  // Change 1 shifts 10 -> 12; change 2 edits content on shifted promptLine 12
  const shiftThenEdit = [
    { startLine: 2, endLine: 2, newLineCount: 3 },
    { startLine: 12, endLine: 12, startCharacter: 0, endCharacter: 2, newLineCount: 1 }
  ];
  assert.deepEqual(applyLineDelta(10, shiftThenEdit), { promptLine: 12, inputLine: 13, invalidated: false });
  assert.equal(affectsAnchorLineContent(10, shiftThenEdit), true);

  // Reverse document order (VS Code TextEditor.edit): change below anchor first, then insert above
  assert.deepEqual(
    applyLineDelta(10, [
      { startLine: 12, endLine: 12, startCharacter: 0, endCharacter: 0, newLineCount: 2 },
      { startLine: 2, endLine: 2, newLineCount: 3 }
    ]),
    { promptLine: 12, inputLine: 13, invalidated: false }
  );

  // Intermediate negative promptLine invalidates even if a later change adds lines back
  assert.deepEqual(
    applyLineDelta(1, [
      { startLine: 0, endLine: 0, newLineCount: -2 },
      { startLine: 0, endLine: 0, newLineCount: 5 }
    ]),
    { promptLine: 1, inputLine: 2, invalidated: true }
  );
});

test('affectsAnchorLineContent returns true when replacement prepends non-empty text onto promptLine', () => {
  // delta === 0 covering (9,0)->(10,0) with text ending without newline prepends onto promptLine
  assert.equal(
    affectsAnchorLineContent(10, [
      { startLine: 9, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 2, text: 'line9\nprefix ' }
    ]),
    true
  );
  // Same range ending with newline cleanly replaces line above promptLine without touching promptLine content
  assert.equal(
    affectsAnchorLineContent(10, [
      { startLine: 9, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 2, text: 'line9\n' }
    ]),
    false
  );
  // Pure deletion of line above promptLine (empty text) does not touch promptLine content
  assert.equal(
    affectsAnchorLineContent(10, [
      { startLine: 9, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 1, text: '' }
    ]),
    false
  );
  // Inserting multi-line text at col 0 of promptLine without trailing newline prepends onto promptLine
  assert.equal(
    affectsAnchorLineContent(10, [
      { startLine: 10, endLine: 10, startCharacter: 0, endCharacter: 0, newLineCount: 2, text: 'header\n// ' }
    ]),
    true
  );
});
