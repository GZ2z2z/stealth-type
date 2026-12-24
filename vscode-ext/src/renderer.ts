import type * as vscode from 'vscode';
import { CommentSyntax } from './commentSyntax';
import { CharState, getDisplayWidth, LineView } from './layout';

export const MAX_PROMPT_SLOTS = 120;
export const MAX_KEY_SLOTS = 200;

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
    // Creation order guarantees Monaco left-to-right visual order at the same anchor column
    this.line1PrefixType = this.host.createDecorationType();
    for (let i = 0; i < MAX_PROMPT_SLOTS; i++) {
      this.line1SlotTypes.push(this.host.createDecorationType());
    }
    this.line1SuffixType = this.host.createDecorationType();

    this.line2PrefixType = this.host.createDecorationType();
    for (let i = 0; i < MAX_KEY_SLOTS; i++) {
      this.line2KeyTypes.push(this.host.createDecorationType());
    }
    this.line2FingerType = this.host.createDecorationType();
    this.line2SuffixType = this.host.createDecorationType();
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
    if (promptLine < 0 || inputLine >= doc.lineCount) {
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
    const pLeadIndent = ' '.repeat(pLeadSpaces);
    const iLeadIndent = ' '.repeat(iLeadSpaces);
    const prefixText = formatPrefix(syntax.prefix);

    // Line 1: comment prefix + dirty-diffed prompt slots + optional suffix
    const line1Meta = `${promptLine}:${pCol}:${pLeadSpaces}:${prefixText}`;
    const line1Dirty = themeChanged || line1Meta !== this.prevLine1Meta;
    if (line1Dirty && this.line1PrefixType) {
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

    const usedPromptSlots = Math.min(view.slots.length, MAX_PROMPT_SLOTS);
    for (let i = 0; i < usedPromptSlots; i++) {
      const slot = view.slots[i];
      const sig = `${slot.display}\0${slot.slotCh}\0${slot.gapAfterCh}\0${slot.isHighlighted ? 1 : 0}`;
      if (!line1Dirty && this.prevPromptSigs[i] === sig) {
        continue;
      }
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
              textDecoration: 'none; display: inline-block; text-align: center; border-radius: 3px; white-space: pre;'
            }
          }
        }
      ]);
      this.prevPromptSigs[i] = sig;
    }
    for (let i = usedPromptSlots; i < this.prevUsedPromptSlots; i++) {
      editor.setDecorations(this.line1SlotTypes[i], []);
      this.prevPromptSigs[i] = '';
    }
    this.prevUsedPromptSlots = usedPromptSlots;

    const line1SuffixKey = syntax.suffix ? `${promptLine}:${pCol}:${syntax.suffix}` : '';
    if (this.line1SuffixType) {
      if (syntax.suffix && (themeChanged || line1SuffixKey !== this.prevLine1Suffix)) {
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

    // Line 2: comment prefix + dirty-diffed Way A visible keys + finger hint + optional suffix
    const line2Meta = `${inputLine}:${iCol}:${iLeadSpaces}:${prefixText}`;
    const line2Dirty = themeChanged || line2Meta !== this.prevLine2Meta;
    if (line2Dirty && this.line2PrefixType) {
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

    const usedKeySlots = Math.min(view.visibleKeys.length, MAX_KEY_SLOTS);
    for (let i = 0; i < usedKeySlots; i++) {
      const key = view.visibleKeys[i];
      const sig = `${key.ch}\0${key.state}\0${key.padRightCh}`;
      if (!line2Dirty && this.prevKeySigs[i] === sig) {
        continue;
      }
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
              textDecoration: 'none; display: inline-block; text-align: center; border-radius: 2px; white-space: pre;'
            }
          }
        }
      ]);
      this.prevKeySigs[i] = sig;
    }
    for (let i = usedKeySlots; i < this.prevUsedKeySlots; i++) {
      editor.setDecorations(this.line2KeyTypes[i], []);
      this.prevKeySigs[i] = '';
    }
    this.prevUsedKeySlots = usedKeySlots;

    const fingerText = showFingerHint && view.fingerLabel ? view.fingerLabel : '';
    const fingerKey = fingerText ? `${inputLine}:${iCol}:${fingerText}` : '';
    if (this.line2FingerType) {
      if (fingerText && (themeChanged || fingerKey !== this.prevFingerKey)) {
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

    const line2SuffixKey = syntax.suffix ? `${inputLine}:${iCol}:${syntax.suffix}` : '';
    if (this.line2SuffixType) {
      if (syntax.suffix && (themeChanged || line2SuffixKey !== this.prevLine2Suffix)) {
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
