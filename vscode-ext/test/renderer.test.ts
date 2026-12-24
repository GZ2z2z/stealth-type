import test from 'node:test';
import assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { buildLineView } from '../src/layout';
import { getVisualColumnWidth, RendererEditor, RendererHost, StealthRenderer } from '../src/renderer';
import { normalizeItem } from '../src/wordbanks';

function createMockHost(initialDark = false) {
  let dark = initialDark;
  let createdCount = 0;
  let disposedCount = 0;

  const host: RendererHost = {
    createDecorationType: () => {
      const id = ++createdCount;
      return {
        key: `dec-${id}`,
        dispose: () => {
          disposedCount++;
        }
      } as unknown as vscode.TextEditorDecorationType;
    },
    createRange: (sl, sc, el, ec) => ({ sl, sc, el, ec }) as unknown as vscode.Range,
    isDarkTheme: () => dark
  };

  return {
    host,
    setDark: (v: boolean) => { dark = v; },
    getCreatedCount: () => createdCount,
    getDisposedCount: () => disposedCount
  };
}

function createMockEditor(lines: string[], tabSize = 4) {
  const calls: Array<{ key: string; options: readonly vscode.DecorationOptions[] }> = [];
  const editor: RendererEditor = {
    document: {
      get lineCount() {
        return lines.length;
      },
      lineAt: (n: number) => ({ text: lines[n] ?? '' })
    },
    options: { tabSize },
    setDecorations: (type, rangesOrOptions) => {
      calls.push({ key: type.key, options: rangesOrOptions });
    }
  };
  return {
    editor,
    calls,
    resetCalls: () => {
      calls.length = 0;
    }
  };
}

test('getVisualColumnWidth expands tabs to tabSize stops and counts fullwidth CJK as 2', () => {
  assert.equal(getVisualColumnWidth('\t', 2), 2);
  assert.equal(getVisualColumnWidth('\t', 4), 4);
  assert.equal(getVisualColumnWidth('a\t', 4), 4);
  assert.equal(getVisualColumnWidth('\t\tx', 2), 5);
  assert.equal(getVisualColumnWidth('中文a', 4), 5);
});

test('StealthRenderer lazily allocates pool and uses per-slot dirty diffing on keystrokes', () => {
  const mock = createMockHost(false);
  const renderer = new StealthRenderer(mock.host);

  // Zero decoration types allocated on construction
  assert.equal(renderer.isPoolInitialized(), false);
  assert.equal(mock.getCreatedCount(), 0);

  const item = normalizeItem({ text: 'hello world' }, 'en');
  const ed = createMockEditor(['const a = 1;', '', ''], 4);

  // First render allocates pool once and only touches used slots (not all 324)
  const v0 = buildLineView(item, 0, [], Array.from({ length: item.targetText.length }, () => 'pending'));
  renderer.render(ed.editor, 1, 2, '  ', { prefix: '//', suffix: '' }, v0, true);
  assert.equal(renderer.isPoolInitialized(), true);
  assert.equal(mock.getCreatedCount(), 325);
  // 2 prefixes + 3 prompt slots ('hello', ' ', 'world') + 1 pending key slot + 1 finger hint = 7 calls!
  assert.equal(ed.calls.length, 7);

  // Next keystroke inside the same word ('h' typed, cursor moves 0 -> 1):
  // Prompt highlight did NOT change, prefixes did NOT change -> only 2 key slots + 1 finger hint = 3 calls!
  ed.resetCalls();
  const states1 = Array.from({ length: item.targetText.length }, (_, i) => (i === 0 ? 'correct' : 'pending')) as any;
  const v1 = buildLineView(item, 1, ['h'], states1);
  renderer.render(ed.editor, 1, 2, '  ', { prefix: '//', suffix: '' }, v1, true);
  assert.ok(ed.calls.length <= 4, `expected <=4 dirty setDecorations calls, got ${ed.calls.length}`);

  // Theme change forces palette refresh on active decorations (still never all 324!)
  ed.resetCalls();
  mock.setDark(true);
  renderer.render(ed.editor, 1, 2, '  ', { prefix: '//', suffix: '' }, v1, true);
  assert.equal(ed.calls.length, 8); // 2 prefixes + 3 prompt slots + 2 key slots + 1 finger

  // clear() only clears active slots, not unused pool slots
  ed.resetCalls();
  renderer.clear(ed.editor);
  assert.equal(ed.calls.length, 8);

  // dispose() is idempotent
  renderer.dispose();
  renderer.dispose();
  assert.equal(mock.getDisposedCount(), 325);
});

test('StealthRenderer respects editor tabSize, aligns mixed blank/code lines, and adds prefix spacing', () => {
  const mock = createMockHost(false);
  const renderer = new StealthRenderer(mock.host);
  const item = normalizeItem({ text: 'ab' }, 'en');
  const view = buildLineView(item, 0, [], ['pending', 'pending']);

  // Prompt line has tabbed code ending at visual col 7 (tabSize=2: "\tfoo()" -> 2 + 5 = 7), input line is blank
  const ed = createMockEditor(['', '\tfoo()', ''], 2);
  renderer.render(ed.editor, 1, 2, '\t', { prefix: '//', suffix: '' }, view, false);

  const line1Prefix = ed.calls[0].options[0].renderOptions?.after?.contentText;
  const line2Prefix = ed.calls.find((c) => c.key === 'dec-123')?.options[0].renderOptions?.after?.contentText;

  // Code line gets 2 spaces before "// ", blank line pads 9 spaces so both "// " start at visual col 9
  assert.equal(line1Prefix, '  // ');
  assert.equal(line2Prefix, '         // ');
  renderer.dispose();
});
