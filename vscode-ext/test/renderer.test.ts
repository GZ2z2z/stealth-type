import test from 'node:test';
import assert from 'node:assert/strict';
import type * as vscode from 'vscode';
import { getCommentSyntax } from '../src/commentSyntax';
import { buildLineView } from '../src/layout';
import {
  allocateOrderedPool,
  getVisualColumnWidth,
  MAX_KEY_SLOTS,
  MAX_PROMPT_SLOTS,
  RendererEditor,
  RendererHost,
  StealthRenderer
} from '../src/renderer';
import { TypingSession } from '../src/session';
import { normalizeItem } from '../src/wordbanks';

interface MockRange {
  sl: number;
  sc: number;
  el: number;
  ec: number;
}

interface ActiveDecorationEntry {
  key: string;
  className: string;
  line: number;
  col: number;
  text: string;
  insertSeq: number;
}

function createMockHost(options: { initialDark?: boolean; startCounter?: number; keyPrefix?: string } = {}) {
  let dark = options.initialDark ?? false;
  let counter = (options.startCounter ?? 1) - 1;
  let createdCount = 0;
  let disposedCount = 0;
  const activeKeys = new Set<string>();
  const prefix = options.keyPrefix ?? 'TextEditorDecorationType';

  const host: RendererHost = {
    createDecorationType: () => {
      const id = ++counter;
      createdCount++;
      const key = `${prefix}${id}`;
      activeKeys.add(key);
      let isDisposed = false;
      return {
        key,
        dispose: () => {
          if (!isDisposed) {
            isDisposed = true;
            disposedCount++;
            activeKeys.delete(key);
          }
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
    getDisposedCount: () => disposedCount,
    getActiveKeyCount: () => activeKeys.size
  };
}

/**
 * Simulates BOTH real Monaco decoration ordering mechanisms simultaneously:
 * 1. LineDecorationsNormalizer lexicographical CSS `className` sort (`.ced-1-<key>-4`)
 * 2. IntervalTree delete-and-reinsert-at-rightmost insertion order on equal `(line, col)` ranges
 */
function createMonacoSimulatedEditor(lines: string[], tabSize = 4) {
  const calls: Array<{ key: string; options: readonly vscode.DecorationOptions[] }> = [];
  const activeByKey = new Map<string, ActiveDecorationEntry>();
  let insertSeq = 0;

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
      if (rangesOrOptions.length === 0) {
        activeByKey.delete(type.key);
        return;
      }
      const opt = rangesOrOptions[0];
      const range = opt.range as unknown as MockRange;
      const text = opt.renderOptions?.after?.contentText ?? '';
      // Monaco deletes old range and appends the updated range to the right end of equal-position nodes
      activeByKey.delete(type.key);
      activeByKey.set(type.key, {
        key: type.key,
        className: `ced-1-${type.key}-4`,
        line: range.sl,
        col: range.sc,
        text,
        insertSeq: ++insertSeq
      });
    }
  };

  const renderLineByLexClassName = (line: number): string =>
    Array.from(activeByKey.values())
      .filter((e) => e.line === line)
      .sort((a, b) => (a.col !== b.col ? a.col - b.col : a.className < b.className ? -1 : a.className > b.className ? 1 : 0))
      .map((e) => e.text)
      .join('');

  const renderLineByIntervalTreeOrder = (line: number): string =>
    Array.from(activeByKey.values())
      .filter((e) => e.line === line)
      .sort((a, b) => (a.col !== b.col ? a.col - b.col : a.insertSeq - b.insertSeq))
      .map((e) => e.text)
      .join('');

  return {
    editor,
    calls,
    resetCalls: () => {
      calls.length = 0;
    },
    renderLineByLexClassName,
    renderLineByIntervalTreeOrder,
    getActiveCount: () => activeByKey.size
  };
}

function assertVisualLinesMatch(
  ed: ReturnType<typeof createMonacoSimulatedEditor>,
  promptLine: number,
  inputLine: number,
  expectedLine1: string,
  expectedLine2: string,
  context: string
) {
  const lex1 = ed.renderLineByLexClassName(promptLine);
  const tree1 = ed.renderLineByIntervalTreeOrder(promptLine);
  const lex2 = ed.renderLineByLexClassName(inputLine);
  const tree2 = ed.renderLineByIntervalTreeOrder(inputLine);

  assert.equal(lex1, expectedLine1, `[lex Line 1] ${context}`);
  assert.equal(tree1, expectedLine1, `[tree Line 1] ${context}`);
  assert.equal(lex2, expectedLine2, `[lex Line 2] ${context}`);
  assert.equal(tree2, expectedLine2, `[tree Line 2] ${context}`);
}

test('getVisualColumnWidth expands tabs to tabSize stops and counts fullwidth CJK as 2', () => {
  assert.equal(getVisualColumnWidth('\t', 2), 2);
  assert.equal(getVisualColumnWidth('\t', 4), 4);
  assert.equal(getVisualColumnWidth('a\t', 4), 4);
  assert.equal(getVisualColumnWidth('\t\tx', 2), 5);
  assert.equal(getVisualColumnWidth('中文a', 4), 5);
});

test('allocateOrderedPool keeps identical digit length across all power-of-10 boundaries', () => {
  for (const startCounter of [1, 8, 80, 90, 99, 850, 990, 9950]) {
    const mock = createMockHost({ startCounter });
    const line1 = allocateOrderedPool(mock.host, 1 + MAX_PROMPT_SLOTS + 1);
    const line2 = allocateOrderedPool(mock.host, 1 + MAX_KEY_SLOTS + 1 + 1);

    for (const pool of [line1, line2]) {
      const keys = pool.map((t) => t.key);
      const lexSorted = [...keys].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
      assert.deepEqual(
        keys,
        lexSorted,
        `pool starting from counter=${startCounter} must be strictly lexicographically ordered`
      );
      const lengths = new Set(keys.map((k) => k.length));
      assert.equal(lengths.size, 1, `pool starting from counter=${startCounter} crossed digit boundary`);
    }

    // Skipped dummy probe decorations must already be disposed; only live pool remains
    assert.equal(mock.getActiveKeyCount(), line1.length + line2.length);
    for (const t of [...line1, ...line2]) {
      t.dispose();
    }
    assert.equal(mock.getActiveKeyCount(), 0);
  }
});

test('allocateOrderedPool handles non-numeric or missing keys gracefully without looping', () => {
  let calls = 0;
  const weirdHost = {
    createDecorationType: () => {
      calls++;
      return {
        key: 'non-numeric-key',
        dispose: () => {}
      } as unknown as vscode.TextEditorDecorationType;
    }
  };
  const pool = allocateOrderedPool(weirdHost, 5);
  assert.equal(pool.length, 5);
  assert.equal(calls, 5);
});

test('StealthRenderer lazily allocates pool and minimizes IPC while keeping exact ordering', () => {
  const mock = createMockHost({ initialDark: false, startCounter: 100 });
  const renderer = new StealthRenderer(mock.host);

  // Zero decoration types allocated on construction
  assert.equal(renderer.isPoolInitialized(), false);
  assert.equal(mock.getCreatedCount(), 0);

  const item = normalizeItem({ text: 'hello world' }, 'en');
  const ed = createMonacoSimulatedEditor(['const a = 1;', '', ''], 4);
  const syntax = { prefix: '//', suffix: '' };

  // First render allocates aligned pools once and only touches active slots (not all 325)
  const v0 = buildLineView(item, 0, [], Array.from({ length: item.targetText.length }, () => 'pending'));
  renderer.render(ed.editor, 1, 2, '  ', syntax, v0, true);
  assert.equal(renderer.isPoolInitialized(), true);
  assert.equal(mock.getActiveKeyCount(), 325);
  // 2 prefixes + 3 prompt slots ('hello', ' ', 'world') + 1 pending key slot + 1 finger hint = 7 calls
  assert.equal(ed.calls.length, 7);
  assertVisualLinesMatch(
    ed,
    1,
    2,
    '\u00a0\u00a0// hello\u00a0world',
    '\u00a0\u00a0// \u00a0右2←',
    'initial render'
  );

  // Next keystroke inside the same word ('h' typed, cursor moves 0 -> 1):
  // Line 1 has 0 changes (0 IPC calls!), Line 2 updates key[0], key[1], finger = 3 calls!
  ed.resetCalls();
  const states1 = Array.from({ length: item.targetText.length }, (_, i) => (i === 0 ? 'correct' : 'pending')) as any;
  const v1 = buildLineView(item, 1, ['h'], states1);
  renderer.render(ed.editor, 1, 2, '  ', syntax, v1, true);
  assert.equal(ed.calls.length, 3);
  assertVisualLinesMatch(
    ed,
    1,
    2,
    '\u00a0\u00a0// hello\u00a0world',
    '\u00a0\u00a0// h\u00a0左3↑',
    'same-word keystroke'
  );

  // Theme change forces palette refresh on active decorations (never all 325)
  ed.resetCalls();
  mock.setDark(true);
  renderer.render(ed.editor, 1, 2, '  ', syntax, v1, true);
  assert.equal(ed.calls.length, 8); // 2 prefixes + 3 prompt slots + 2 key slots + 1 finger
  assertVisualLinesMatch(
    ed,
    1,
    2,
    '\u00a0\u00a0// hello\u00a0world',
    '\u00a0\u00a0// h\u00a0左3↑',
    'after dark theme switch'
  );

  // clear() only clears active slots, not unused pool slots
  ed.resetCalls();
  renderer.clear(ed.editor);
  assert.equal(ed.calls.length, 8);
  assert.equal(ed.getActiveCount(), 0);

  // dispose() is idempotent and releases every allocated type
  renderer.dispose();
  renderer.dispose();
  assert.equal(mock.getActiveKeyCount(), 0);
});

test('Markdown comment decorations never reorder suffix/finger/keys across counter boundaries and full typing session', () => {
  const mdSyntax = getCommentSyntax('markdown'); // { prefix: '<!-- ', suffix: ' -->' }
  const text = '45 54 67 76 46 57 47 56 4567';
  const item = normalizeItem({ text }, 'en');

  // Test exact user bug counter (80) plus all power-of-10 crossover points
  for (const startCounter of [1, 80, 90, 850, 990]) {
    const mock = createMockHost({ initialDark: true, startCounter });
    const renderer = new StealthRenderer(mock.host);
    const ed = createMonacoSimulatedEditor(['# heading', '', ''], 4);
    const session = new TypingSession('num-pure', '纯数字');
    session.startLine(item, 'line-1');

    const expectedLine1 = `<!-- ${text.replace(/ /g, '\u00a0')} -->`;

    // Render initial state (cursor at 0, next char '4' -> 左4↑2)
    let view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- \u00a0左4↑2 -->',
      `counter=${startCounter} initial render`
    );

    // Type '4' -> next char is '5' (same finger 左4! finger label changes 左4↑2 -> 左4↗2)
    ed.resetCalls();
    session.handleInput('4');
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    // Line 1 untouched (0 calls); Line 2 updates key[0], key[1], finger, suffix = 4 calls
    assert.equal(ed.calls.length, 4, `counter=${startCounter} expected 4 calls on same-word keystroke`);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 4\u00a0左4↗2 -->',
      `counter=${startCounter} after typing '4'`
    );

    // Type '5' -> next char is ' ' (prompt highlight moves from slot 0 '45' to slot 1 ' ')
    session.handleInput('5');
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 45\u00a0右1 -->',
      `counter=${startCounter} after typing '5' (slot highlight advance)`
    );

    // Type ' ' -> next char '5', then type wrong '9', then Backspace, then correct '5', then '4'
    session.handleInput(' ');
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 45\u00a0\u00a0左4↗2 -->',
      `counter=${startCounter} after typing space`
    );

    // Mistype '9' instead of '5' (consecutive same finger next char '4'!)
    session.handleInput('9');
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 45\u00a09\u00a0左4↑2 -->',
      `counter=${startCounter} after error '9'`
    );

    // Backspace removes '9' and shrinks visibleKeys by 1
    session.handleBackspace();
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 45\u00a0\u00a0左4↗2 -->',
      `counter=${startCounter} after backspace`
    );

    // Correct '5' (turns yellow/corrected) then type '4'
    session.handleInput('5');
    view = session.getView(true)!;
    renderer.render(ed.editor, 1, 2, '', mdSyntax, view, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      expectedLine1,
      '<!-- 45\u00a05\u00a0左4↑2 -->',
      `counter=${startCounter} after correcting '5'`
    );

    // Consecutive identical finger label test: '4' then '4' in a line where fingerText does NOT change!
    const repeatItem = normalizeItem({ text: '444' }, 'en');
    session.startLine(repeatItem, 'line-2');
    renderer.render(ed.editor, 1, 2, '', mdSyntax, session.getView(true)!, true);
    session.handleInput('4');
    renderer.render(ed.editor, 1, 2, '', mdSyntax, session.getView(true)!, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      '<!-- 444 -->',
      '<!-- 4\u00a0左4↑2 -->',
      `counter=${startCounter} consecutive identical finger label '444' step 1`
    );
    session.handleInput('4');
    renderer.render(ed.editor, 1, 2, '', mdSyntax, session.getView(true)!, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      '<!-- 444 -->',
      '<!-- 44\u00a0左4↑2 -->',
      `counter=${startCounter} consecutive identical finger label '444' step 2`
    );

    // Toggle smart finger hint off -> on while keeping ' -->' strictly at the right end
    renderer.render(ed.editor, 1, 2, '', mdSyntax, session.getView(true)!, false);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      '<!-- 444 -->',
      '<!-- 44\u00a0 -->',
      `counter=${startCounter} finger hint hidden`
    );
    renderer.render(ed.editor, 1, 2, '', mdSyntax, session.getView(true)!, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      '<!-- 444 -->',
      '<!-- 44\u00a0左4↑2 -->',
      `counter=${startCounter} finger hint re-shown`
    );

    // Indent change re-aligns both lines with non-breaking spaces
    renderer.render(ed.editor, 1, 2, '  ', mdSyntax, session.getView(true)!, true);
    assertVisualLinesMatch(
      ed,
      1,
      2,
      '\u00a0\u00a0<!-- 444 -->',
      '\u00a0\u00a0<!-- 44\u00a0左4↑2 -->',
      `counter=${startCounter} after indent change`
    );

    renderer.dispose();
    assert.equal(mock.getActiveKeyCount(), 0);
  }
});

test('long Markdown prompts and individual keys use the same unspaced, unligated cells', () => {
  const renderer = new StealthRenderer(createMockHost().host);
  const ed = createMonacoSimulatedEditor(['', '']);
  const json = '{"jsonrpc":"2.0","id":7,"method":"textDocument/hover"}';
  const text = json + ' pair: =>';
  const view = buildLineView(normalizeItem({ text }, 'en'), json.length, [...json], []);
  renderer.render(ed.editor, 0, 1, '', getCommentSyntax('markdown'), view, true);

  const cells = ed.calls.flatMap(call => call.options)
    .map(opt => opt.renderOptions?.after)
    .filter(cell => cell?.width);
  assert.equal(cells.length, view.slots.length + view.visibleKeys.length);
  assert.equal(cells[0]?.width, json.length + 'ch');
  for (const cell of cells) {
    assert.match(cell?.textDecoration ?? '', /letter-spacing:\s*0;/);
    assert.match(cell?.textDecoration ?? '', /font-variant-ligatures:\s*none;/);
    assert.match(cell?.textDecoration ?? '', /font-feature-settings:\s*normal;/);
  }
  renderer.dispose();
});

test('StealthRenderer respects editor tabSize, aligns mixed blank/code lines, and uses NBSP lead indent', () => {
  const mock = createMockHost({ initialDark: false, startCounter: 100 });
  const renderer = new StealthRenderer(mock.host);
  const item = normalizeItem({ text: 'ab' }, 'en');
  const view = buildLineView(item, 0, [], ['pending', 'pending']);

  // Prompt line has tabbed code ending at visual col 7 (tabSize=2: "\tfoo()" -> 2 + 5 = 7), input line is blank
  const ed = createMonacoSimulatedEditor(['', '\tfoo()', ''], 2);
  renderer.render(ed.editor, 1, 2, '\t', { prefix: '//', suffix: '' }, view, false);

  // Code line gets 2 NBSP before "// ", blank line pads 9 NBSP so both "// " start at visual col 9
  assertVisualLinesMatch(
    ed,
    1,
    2,
    '\u00a0\u00a0// ab',
    '\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0\u00a0// \u00a0',
    'mixed tab code line + blank line'
  );
  renderer.dispose();
});

test('StealthRenderer clears decorations and returns safely for any out-of-bounds line index', () => {
  const mock = createMockHost({ initialDark: false, startCounter: 100 });
  const renderer = new StealthRenderer(mock.host);
  const item = normalizeItem({ text: 'ab' }, 'en');
  const view = buildLineView(item, 0, [], ['pending', 'pending']);
  const ed = createMonacoSimulatedEditor(['', '', ''], 4);
  const syntax = { prefix: '//', suffix: '' };

  for (const [promptLine, inputLine] of [
    [-1, 1],
    [1, -1],
    [3, 1],
    [1, 3]
  ]) {
    renderer.render(ed.editor, 0, 1, '', syntax, view, true);
    assert.ok(ed.getActiveCount() > 0);
    renderer.render(ed.editor, promptLine, inputLine, '', syntax, view, true);
    assert.equal(ed.getActiveCount(), 0, `expected clear for (${promptLine}, ${inputLine})`);
  }

  renderer.dispose();
});
