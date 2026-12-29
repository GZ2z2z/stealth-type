import type * as vscode from 'vscode';
import { CommentSyntax } from './commentSyntax';
import { CharState, getDisplayWidth, LineView } from './layout';

export const MAX_PROMPT_SLOTS = 120;
export const MAX_KEY_SLOTS = 200;

const MAX_ALIGNMENT_SKIP_MULTIPLIER = 4;

// A ch excludes letter spacing. Keep whole prompt words on the same grid as
// individually painted keys, even when the editor enables spacing or ligatures.
const CELL_STYLE = 'none; display: inline-block; text-align: center; white-space: pre; ' +
  'letter-spacing: 0; font-feature-settings: normal; font-variant-ligatures: none; font-kerning: none;';

interface Palette {
  commentText: string;
  promptHighlightBg: string;
  promptHighlightFg: string;
  fingerHint: string;
  keyColors: Record<CharState, { bg: string; fg: string }>;
}

const LIGHT_PALETTE: Palette = {
  commentText: '#5c7a5e',
  promptHighlightBg: '#d9ebff',
  promptHighlightFg: '#1b4f8a',
  fingerHint: '#8a8f86',
  keyColors: {
    correct: { bg: '#d9f3d2', fg: '#1a5c1f' },
    corrected: { bg: '#fde5b0', fg: '#7a4b00' },
    pending: { bg: '#cde4ff', fg: '#134e9b' },
    error: { bg: '#ffd2d8', fg: '#9c1b29' }
  }
};

const DARK_PALETTE: Palette = {
  commentText: '#7f9f7f',
  promptHighlightBg: '#264366',
  promptHighlightFg: '#d6eaff',
  fingerHint: '#8b949e',
  keyColors: {
    correct: { bg: '#1e4226', fg: '#9be2a5' },
    corrected: { bg: '#4d3912', fg: '#ffd67a' },
    pending: { bg: '#1d3c66', fg: '#9ecbff' },
    error: { bg: '#541f28', fg: '#ff9aa6' }
  }
};

export interface RendererEditor {
  document: {
    lineCount: number;
    lineAt(line: number): { text: string };
  };
  options?: {
    tabSize?: number | string;
  };
  setDecorations(
    decorationType: vscode.TextEditorDecorationType,
    rangesOrOptions: readonly vscode.DecorationOptions[]
  ): void;
}

export interface RendererHost {
  createDecorationType(): vscode.TextEditorDecorationType;
  createRange(startLine: number, startChar: number, endLine: number, endChar: number): vscode.Range;
  isDarkTheme(): boolean;
}

function getDefaultHost(): RendererHost {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const vs = require('vscode') as typeof vscode;
  return {
    createDecorationType: () =>
      vs.window.createTextEditorDecorationType({
        rangeBehavior: vs.DecorationRangeBehavior.ClosedClosed
      }),
    createRange: (sl, sc, el, ec) => new vs.Range(sl, sc, el, ec),
    isDarkTheme: () => {
      const kind = vs.window.activeColorTheme.kind;
      return kind === vs.ColorThemeKind.Dark || kind === vs.ColorThemeKind.HighContrast;
    }
  };
}

function toDisplayChars(ch: string): string {
  return ch === ' ' ? '\u00a0' : ch;
}

export function getVisualColumnWidth(text: string, tabSize: number): number {
  const safeTab = tabSize > 0 ? tabSize : 4;
  let col = 0;
  for (const ch of text) {
    if (ch === '\t') {
      col += safeTab - (col % safeTab);
    } else {
      col += getDisplayWidth(ch);
    }
  }
  return col;
}

function formatPrefix(prefix: string): string {
  return prefix.endsWith(' ') ? prefix : `${prefix} `;
}

function parseDecorationKeyCounter(key: unknown): { prefix: string; num: number } | null {
  if (typeof key !== 'string') {
    return null;
  }
  const match = /^(.*?)(\d+)$/.exec(key);
  if (!match) {
    return null;
  }
  const num = Number.parseInt(match[2], 10);
  if (!Number.isSafeInteger(num) || num < 0) {
    return null;
  }
  return { prefix: match[1], num };
}

function nextPowerOfTenAbove(n: number): number {
  let p = 10;
  while (p <= n) {
    p *= 10;
  }
  return p;
}

function isDigitAlignedRange(startNum: number, count: number): boolean {
  if (count <= 1) {
    return true;
  }
  const endNum = startNum + count - 1;
  return endNum < nextPowerOfTenAbove(startNum);
}

/**
 * Allocates `count` decoration types whose VS Code numeric key suffixes share identical
 * decimal digit length, so Monaco's lexicographical CSS `className` sort matches creation
 * order 1:1 and never wraps across power-of-10 boundaries (9->10, 99->100, 999->1000, ...).
 */
export function allocateOrderedPool(
  host: Pick<RendererHost, 'createDecorationType'>,
  count: number
): vscode.TextEditorDecorationType[] {
  if (count <= 0) {
    return [];
  }

  let first = host.createDecorationType();
  let parsed = parseDecorationKeyCounter(first.key);

  if (parsed) {
    const maxSkips = Math.max(count * MAX_ALIGNMENT_SKIP_MULTIPLIER, 2000);
    let skips = 0;
    let prevNum = parsed.num;
    const prefix = parsed.prefix;

    while (!isDigitAlignedRange(parsed.num, count) && skips < maxSkips) {
      first.dispose();
      first = host.createDecorationType();
      skips++;
      const nextParsed = parseDecorationKeyCounter(first.key);
      if (!nextParsed || nextParsed.prefix !== prefix || nextParsed.num <= prevNum) {
        parsed = nextParsed;
        break;
      }
      prevNum = nextParsed.num;
      parsed = nextParsed;
    }
  }

  const pool: vscode.TextEditorDecorationType[] = [first];
  for (let i = 1; i < count; i++) {
    pool.push(host.createDecorationType());
  }
  return pool;
}

export class StealthRenderer implements vscode.Disposable {
  private readonly host: RendererHost;
  private poolInitialized = false;
  private disposed = false;

  private line1PrefixType: vscode.TextEditorDecorationType | null = null;
  private line1SlotTypes: vscode.TextEditorDecorationType[] = [];
  private line1SuffixType: vscode.TextEditorDecorationType | null = null;

  private line2PrefixType: vscode.TextEditorDecorationType | null = null;
  private line2KeyTypes: vscode.TextEditorDecorationType[] = [];
  private line2FingerType: vscode.TextEditorDecorationType | null = null;
  private line2SuffixType: vscode.TextEditorDecorationType | null = null;

  private lastEditor: RendererEditor | null = null;
  private prevDark: boolean | null = null;
  private prevLine1Meta = '';
  private prevLine2Meta = '';
  private prevLine1Suffix = '';
  private prevLine2Suffix = '';
  private prevFingerKey = '';
  private prevPromptSigs: string[] = [];
  private prevUsedPromptSlots = 0;
  private prevKeySigs: string[] = [];
  private prevUsedKeySlots = 0;

  constructor(host?: RendererHost) {
    this.host = host ?? getDefaultHost();
  }

  public isPoolInitialized(): boolean {
    return this.poolInitialized;
  }

  private ensurePool(): void {
    if (this.poolInitialized || this.disposed) {
      return;
    }
    // Each line's pool is digit-length-aligned so lexicographical className order === numeric/creation order
    const line1Pool = allocateOrderedPool(this.host, 1 + MAX_PROMPT_SLOTS + 1);
    this.line1PrefixType = line1Pool[0];
    this.line1SlotTypes = line1Pool.slice(1, 1 + MAX_PROMPT_SLOTS);
    this.line1SuffixType = line1Pool[1 + MAX_PROMPT_SLOTS];

    const line2Pool = allocateOrderedPool(this.host, 1 + MAX_KEY_SLOTS + 1 + 1);
    this.line2PrefixType = line2Pool[0];
    this.line2KeyTypes = line2Pool.slice(1, 1 + MAX_KEY_SLOTS);
    this.line2FingerType = line2Pool[1 + MAX_KEY_SLOTS];
    this.line2SuffixType = line2Pool[1 + MAX_KEY_SLOTS + 1];

    this.poolInitialized = true;
  }

  private resetRenderCache(): void {
    this.prevDark = null;
    this.prevLine1Meta = '';
    this.prevLine2Meta = '';
    this.prevLine1Suffix = '';
    this.prevLine2Suffix = '';
    this.prevFingerKey = '';
    this.prevPromptSigs = [];
    this.prevUsedPromptSlots = 0;
    this.prevKeySigs = [];
    this.prevUsedKeySlots = 0;
  }

  public clear(editor?: RendererEditor | null): void {
    const target = editor ?? this.lastEditor;
    if (!target || !this.poolInitialized) {
      if (!editor || editor === this.lastEditor) {
        this.lastEditor = null;
        this.resetRenderCache();
      }
      return;
    }
    try {
      if (this.line1PrefixType) target.setDecorations(this.line1PrefixType, []);
      for (let i = 0; i < this.prevUsedPromptSlots; i++) {
        target.setDecorations(this.line1SlotTypes[i], []);
      }
      if (this.line1SuffixType && this.prevLine1Suffix) {
        target.setDecorations(this.line1SuffixType, []);
      }
      if (this.line2PrefixType) target.setDecorations(this.line2PrefixType, []);
      for (let i = 0; i < this.prevUsedKeySlots; i++) {
        target.setDecorations(this.line2KeyTypes[i], []);
      }
      if (this.line2FingerType && this.prevFingerKey) {
        target.setDecorations(this.line2FingerType, []);
      }
      if (this.line2SuffixType && this.prevLine2Suffix) {
        target.setDecorations(this.line2SuffixType, []);
      }
    } catch {
      // Target editor may already be disposed during tab close
    }
    if (!editor || editor === this.lastEditor) {
      this.lastEditor = null;
      this.resetRenderCache();
    }
  }

  public render(
    editor: RendererEditor,
    promptLine: number,
    inputLine: number,
    indentSpaces: string,
    syntax: CommentSyntax,
    view: LineView,
    showFingerHint: boolean
  ): void {
    if (this.disposed) {
      return;
    }
    if (this.lastEditor && this.lastEditor !== editor) {
      this.clear(this.lastEditor);
    }

    const doc = editor.document;
    if (promptLine < 0 || inputLine < 0 || promptLine >= doc.lineCount || inputLine >= doc.lineCount) {
      this.clear(editor);
      return;
    }

    this.ensurePool();
    this.lastEditor = editor;

    const isDark = this.host.isDarkTheme();
    const palette = isDark ? DARK_PALETTE : LIGHT_PALETTE;
    const themeChanged = this.prevDark !== isDark;

    const rawTabSize = editor.options?.tabSize;
    const tabSize = typeof rawTabSize === 'number' && Number.isFinite(rawTabSize) && rawTabSize > 0
      ? rawTabSize
      : 4;

    const pText = doc.lineAt(promptLine).text;
    const iText = doc.lineAt(inputLine).text;
    const pIsBlank = pText.trim().length === 0;
    const iIsBlank = iText.trim().length === 0;

    // Anchor at end of line so non-empty code lines stay untouched and readable
    const pCol = pText.length;
    const iCol = iText.length;
    const pRange = this.host.createRange(promptLine, pCol, promptLine, pCol);
    const iRange = this.host.createRange(inputLine, iCol, inputLine, iCol);

    const baseIndentCol = getVisualColumnWidth(indentSpaces, tabSize);
    const pVisualCol = getVisualColumnWidth(pText, tabSize);
    const iVisualCol = getVisualColumnWidth(iText, tabSize);

    let targetCol: number;
    if (pIsBlank && iIsBlank) {
      targetCol = Math.max(baseIndentCol, pVisualCol, iVisualCol);
    } else if (!pIsBlank && !iIsBlank) {
      targetCol = Math.max(pVisualCol, iVisualCol) + 2;
    } else if (!pIsBlank) {
      targetCol = Math.max(pVisualCol + 2, iVisualCol);
    } else {
      targetCol = Math.max(iVisualCol + 2, pVisualCol);
    }

    const pLeadSpaces = Math.max(pIsBlank ? 0 : 2, targetCol - pVisualCol);
    const iLeadSpaces = Math.max(iIsBlank ? 0 : 2, targetCol - iVisualCol);
    const pLeadIndent = '\u00a0'.repeat(pLeadSpaces);
    const iLeadIndent = '\u00a0'.repeat(iLeadSpaces);
    const prefixText = formatPrefix(syntax.prefix);

    // -------------------------------------------------------------------------
    // Line 1: [prefix, slot[0..usedPromptSlots-1], suffix]
    // Strict tail-reapply from earliest dirty item preserves Monaco IntervalTree
    // insertion order AND keeps steady-state keystroke IPC at 0 calls on Line 1.
    // -------------------------------------------------------------------------
    const usedPromptSlots = Math.min(view.slots.length, MAX_PROMPT_SLOTS);
    for (let i = usedPromptSlots; i < this.prevUsedPromptSlots; i++) {
      editor.setDecorations(this.line1SlotTypes[i], []);
      this.prevPromptSigs[i] = '';
    }

    const line1Meta = `${promptLine}:${pCol}:${pLeadSpaces}:${prefixText}`;
    const line1PrefixDirty = themeChanged || line1Meta !== this.prevLine1Meta;
    const line1SuffixKey = syntax.suffix ? `${promptLine}:${pCol}:${syntax.suffix}` : '';
    const line1SuffixChanged = syntax.suffix
      ? (themeChanged || line1SuffixKey !== this.prevLine1Suffix)
      : Boolean(this.prevLine1Suffix);

    const promptSigs: string[] = [];
    let earliestPromptDirty = -1;
    for (let i = 0; i < usedPromptSlots; i++) {
      const slot = view.slots[i];
      const sig = `${slot.display}\0${slot.slotCh}\0${slot.gapAfterCh}\0${slot.isHighlighted ? 1 : 0}`;
      promptSigs.push(sig);
      if (earliestPromptDirty === -1 && (line1PrefixDirty || this.prevPromptSigs[i] !== sig)) {
        earliestPromptDirty = i;
      }
    }

    if (line1PrefixDirty && this.line1PrefixType) {
      editor.setDecorations(this.line1PrefixType, [
        {
          range: pRange,
          renderOptions: {
            after: {
              contentText: `${pLeadIndent}${prefixText}`,
              color: palette.commentText,
              textDecoration: 'none; white-space: pre;'
            }
          }
        }
      ]);
      this.prevLine1Meta = line1Meta;
    }

    const promptStartIdx = line1PrefixDirty ? 0 : earliestPromptDirty;
    if (promptStartIdx !== -1 && promptStartIdx < usedPromptSlots) {
      for (let i = promptStartIdx; i < usedPromptSlots; i++) {
        const slot = view.slots[i];
        const display = slot.display.replace(/ /g, '\u00a0');
        const marginRight = slot.gapAfterCh > 0 ? `${slot.gapAfterCh}ch` : '0';
        const isHighlighted = slot.isHighlighted;
        editor.setDecorations(this.line1SlotTypes[i], [
          {
            range: pRange,
            renderOptions: {
              after: {
                contentText: display,
                color: isHighlighted ? palette.promptHighlightFg : palette.commentText,
                backgroundColor: isHighlighted ? palette.promptHighlightBg : undefined,
                width: `${slot.slotCh}ch`,
                margin: `0 ${marginRight} 0 0`,
                textDecoration: `${CELL_STYLE} border-radius: 3px;`
              }
            }
          }
        ]);
        this.prevPromptSigs[i] = promptSigs[i];
      }
    }
    this.prevUsedPromptSlots = usedPromptSlots;

    const line1TailReapplied = line1PrefixDirty || (promptStartIdx !== -1 && promptStartIdx < usedPromptSlots);
    if (this.line1SuffixType) {
      if (syntax.suffix && (line1TailReapplied || line1SuffixChanged)) {
        editor.setDecorations(this.line1SuffixType, [
          {
            range: pRange,
            renderOptions: {
              after: {
                contentText: syntax.suffix,
                color: palette.commentText,
                textDecoration: 'none; white-space: pre;'
              }
            }
          }
        ]);
        this.prevLine1Suffix = line1SuffixKey;
      } else if (!syntax.suffix && this.prevLine1Suffix) {
        editor.setDecorations(this.line1SuffixType, []);
        this.prevLine1Suffix = '';
      }
    }

    // -------------------------------------------------------------------------
    // Line 2: [prefix, key[0..usedKeySlots-1], finger, suffix]
    // Strict tail-reapply from earliest dirty item guarantees right-hand elements
    // (later keys, finger hint, closing comment suffix) always stay ordered right.
    // -------------------------------------------------------------------------
    const usedKeySlots = Math.min(view.visibleKeys.length, MAX_KEY_SLOTS);
    for (let i = usedKeySlots; i < this.prevUsedKeySlots; i++) {
      editor.setDecorations(this.line2KeyTypes[i], []);
      this.prevKeySigs[i] = '';
    }

    const line2Meta = `${inputLine}:${iCol}:${iLeadSpaces}:${prefixText}`;
    const line2PrefixDirty = themeChanged || line2Meta !== this.prevLine2Meta;

    const fingerText = [showFingerHint ? view.fingerLabel : '', view.tokenHint]
      .filter(Boolean).join(' · ');
    const fingerKey = fingerText ? `${inputLine}:${iCol}:${fingerText}` : '';
    const fingerChanged = fingerText
      ? (themeChanged || fingerKey !== this.prevFingerKey)
      : Boolean(this.prevFingerKey);

    const line2SuffixKey = syntax.suffix ? `${inputLine}:${iCol}:${syntax.suffix}` : '';
    const line2SuffixChanged = syntax.suffix
      ? (themeChanged || line2SuffixKey !== this.prevLine2Suffix)
      : Boolean(this.prevLine2Suffix);

    const keySigs: string[] = [];
    let earliestKeyDirty = -1;
    for (let i = 0; i < usedKeySlots; i++) {
      const key = view.visibleKeys[i];
      const sig = `${key.ch}\0${key.state}\0${key.padRightCh}`;
      keySigs.push(sig);
      if (earliestKeyDirty === -1 && (line2PrefixDirty || this.prevKeySigs[i] !== sig)) {
        earliestKeyDirty = i;
      }
    }

    if (line2PrefixDirty && this.line2PrefixType) {
      editor.setDecorations(this.line2PrefixType, [
        {
          range: iRange,
          renderOptions: {
            after: {
              contentText: `${iLeadIndent}${prefixText}`,
              color: palette.commentText,
              textDecoration: 'none; white-space: pre;'
            }
          }
        }
      ]);
      this.prevLine2Meta = line2Meta;
    }

    const keyStartIdx = line2PrefixDirty ? 0 : earliestKeyDirty;
    if (keyStartIdx !== -1 && keyStartIdx < usedKeySlots) {
      for (let i = keyStartIdx; i < usedKeySlots; i++) {
        const key = view.visibleKeys[i];
        const colors = palette.keyColors[key.state];
        const marginRight = key.padRightCh > 0 ? `${key.padRightCh}ch` : '0';
        editor.setDecorations(this.line2KeyTypes[i], [
          {
            range: iRange,
            renderOptions: {
              after: {
                contentText: toDisplayChars(key.ch),
                color: colors.fg,
                backgroundColor: colors.bg,
                width: '1ch',
                margin: `0 ${marginRight} 0 0`,
                textDecoration: `${CELL_STYLE} border-radius: 2px;`
              }
            }
          }
        ]);
        this.prevKeySigs[i] = keySigs[i];
      }
    }
    this.prevUsedKeySlots = usedKeySlots;

    const line2KeysReapplied = line2PrefixDirty || (keyStartIdx !== -1 && keyStartIdx < usedKeySlots);
    if (this.line2FingerType) {
      if (fingerText && (line2KeysReapplied || fingerChanged)) {
        editor.setDecorations(this.line2FingerType, [
          {
            range: iRange,
            renderOptions: {
              after: {
                contentText: fingerText,
                color: palette.fingerHint,
                margin: '0 0 0 2.5ch',
                textDecoration: 'none; white-space: pre;'
              }
            }
          }
        ]);
        this.prevFingerKey = fingerKey;
      } else if (!fingerText && this.prevFingerKey) {
        editor.setDecorations(this.line2FingerType, []);
        this.prevFingerKey = '';
      }
    }

    const line2BeforeSuffixReapplied = line2KeysReapplied || (Boolean(fingerText) && fingerChanged);
    if (this.line2SuffixType) {
      if (syntax.suffix && (line2BeforeSuffixReapplied || line2SuffixChanged)) {
        editor.setDecorations(this.line2SuffixType, [
          {
            range: iRange,
            renderOptions: {
              after: {
                contentText: syntax.suffix,
                color: palette.commentText,
                textDecoration: 'none; white-space: pre;'
              }
            }
          }
        ]);
        this.prevLine2Suffix = line2SuffixKey;
      } else if (!syntax.suffix && this.prevLine2Suffix) {
        editor.setDecorations(this.line2SuffixType, []);
        this.prevLine2Suffix = '';
      }
    }

    this.prevDark = isDark;
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.clear();
    this.disposed = true;
    if (!this.poolInitialized) {
      return;
    }
    this.line1PrefixType?.dispose();
    for (const t of this.line1SlotTypes) {
      t.dispose();
    }
    this.line1SuffixType?.dispose();
    this.line2PrefixType?.dispose();
    for (const t of this.line2KeyTypes) {
      t.dispose();
    }
    this.line2FingerType?.dispose();
    this.line2SuffixType?.dispose();

    this.line1PrefixType = null;
    this.line1SlotTypes = [];
    this.line1SuffixType = null;
    this.line2PrefixType = null;
    this.line2KeyTypes = [];
    this.line2FingerType = null;
    this.line2SuffixType = null;
    this.poolInitialized = false;
  }
}
