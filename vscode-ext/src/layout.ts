import { getFingerInfo } from './fingerMap';
import { TokenKind, WordbankItem } from './wordbanks';

export type CharState = 'correct' | 'corrected' | 'pending' | 'error';

export interface VisualSlot {
  tokenIndex: number;
  display: string;
  keys: string;
  kind: TokenKind;
  displayWidth: number;
  slotCh: number;
  isHighlighted: boolean;
  gapAfterCh: number;
  startKeyIndex: number;
  endKeyIndex: number;
}

export interface KeyCharView {
  index: number;
  ch: string;
  state: CharState;
  padRightCh: number;
}

export interface LineView {
  slots: VisualSlot[];
  visibleKeys: KeyCharView[];
  fingerLabel: string;
  tokenHint?: string;
  cursorIndex: number;
  targetLength: number;
}

function isZeroWidthCodePoint(code: number): boolean {
  return (
    (code >= 0x0300 && code <= 0x036f) ||
    (code >= 0x1ab0 && code <= 0x1aff) ||
    (code >= 0x1dc0 && code <= 0x1dff) ||
    (code >= 0x20d0 && code <= 0x20ff) ||
    (code >= 0xfe00 && code <= 0xfe0f) ||
    (code >= 0xfe20 && code <= 0xfe2f) ||
    (code >= 0x200b && code <= 0x200d) ||
    code === 0xfeff
  );
}

function isFullwidthCodePoint(code: number): boolean {
  return (
    (code >= 0x1100 && code <= 0x115f) ||
    (code >= 0x2600 && code <= 0x27bf) ||
    (code >= 0x2e80 && code <= 0xa4cf) ||
    (code >= 0xac00 && code <= 0xd7a3) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xfe10 && code <= 0xfe19) ||
    (code >= 0xfe30 && code <= 0xfe6f) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6) ||
    (code >= 0x1f300 && code <= 0x1faff) ||
    (code >= 0x20000 && code <= 0x2fffd) ||
    (code >= 0x30000 && code <= 0x3fffd)
  );
}

export function getDisplayWidth(text: string): number {
  let width = 0;
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (isZeroWidthCodePoint(code)) {
      continue;
    }
    width += isFullwidthCodePoint(code) ? 2 : 1;
  }
  return width;
}

function needsMixedGap(left: TokenKind, right: TokenKind): boolean {
  const isWord = (k: TokenKind) => k === 'en' || k === 'num';
  return (left === 'zh' && isWord(right)) || (isWord(left) && right === 'zh');
}

export function buildLineView(
  item: WordbankItem,
  cursorIndex: number,
  typedChars: string[],
  states: CharState[],
  showDirectionHint = true
): LineView {
  const targetLen = item.targetText.length;
  const slots: VisualSlot[] = [];
  const tokenPadAfter = new Map<number, number>(); // keyIndex -> extra ch padding

  let keyOffset = 0;
  let tokenHint: string | undefined;
  for (let i = 0; i < item.tokens.length; i++) {
    const tok = item.tokens[i];
    const displayWidth = getDisplayWidth(tok.display);
    const slotCh = Math.max(displayWidth, tok.keys.length);
    const startKeyIndex = keyOffset;
    const endKeyIndex = keyOffset + tok.keys.length;
    const nextKind = i + 1 < item.tokens.length ? item.tokens[i + 1].kind : null;
    const gapAfterCh = nextKind && needsMixedGap(tok.kind, nextKind) ? 1 : 0;
    const isHighlighted = cursorIndex >= startKeyIndex && cursorIndex < endKeyIndex;
    if (isHighlighted) tokenHint = tok.gloss || tok.pinyin;

    slots.push({
      tokenIndex: i,
      display: tok.display,
      keys: tok.keys,
      kind: tok.kind,
      displayWidth,
      slotCh,
      isHighlighted,
      gapAfterCh,
      startKeyIndex,
      endKeyIndex
    });

    if (tok.keys.length > 0) {
      const pad = (slotCh - tok.keys.length) + gapAfterCh;
      if (pad > 0) {
        const padIdx = endKeyIndex - 1;
        tokenPadAfter.set(padIdx, (tokenPadAfter.get(padIdx) ?? 0) + pad);
      }
    } else if (endKeyIndex > 0) {
      const pad = slotCh + gapAfterCh;
      if (pad > 0) {
        const padIdx = endKeyIndex - 1;
        tokenPadAfter.set(padIdx, (tokenPadAfter.get(padIdx) ?? 0) + pad);
      }
    }

    keyOffset = endKeyIndex;
  }

  // Render typed characters (actual typed char, green/yellow/red) plus a blank highlighted slot for the next letter
  const visibleKeys: KeyCharView[] = [];
  const typedCount = Math.min(cursorIndex, targetLen);
  for (let i = 0; i < typedCount; i++) {
    visibleKeys.push({
      index: i,
      ch: typedChars[i] ?? ' ',
      state: states[i] ?? 'pending',
      padRightCh: tokenPadAfter.get(i) ?? 0
    });
  }
  if (cursorIndex < targetLen) {
    visibleKeys.push({
      index: cursorIndex,
      ch: ' ',
      state: 'pending',
      padRightCh: tokenPadAfter.get(cursorIndex) ?? 0
    });
  }

  let fingerLabel = '';
  if (cursorIndex < targetLen) {
    const info = getFingerInfo(item.targetText[cursorIndex]);
    fingerLabel = showDirectionHint && info.direction
      ? `${info.label}${info.direction}`
      : info.label;
  } else if (states.slice(0, targetLen).some((s) => s === 'error')) {
    fingerLabel = '退格';
  }

  return {
    slots,
    visibleKeys,
    fingerLabel,
    tokenHint,
    cursorIndex,
    targetLength: targetLen
  };
}
