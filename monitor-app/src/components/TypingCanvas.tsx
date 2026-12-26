import { Fragment, memo, useLayoutEffect, useMemo, useRef } from 'react';
import type { CharState, PromptToken, WordbankItem } from '../typing/sessionEngine';

export interface TypingCanvasProps {
  items: WordbankItem[];
  currentIndex: number;
  charStates: CharState[];
  /** Optional typed characters so error badges show what wrong key was struck without hiding expected text. */
  typedChars?: string[];
  cursorIndex: number;
  mode: 'zh' | 'en' | 'mixed';
  showPinyin: boolean;
  showGloss?: boolean;
  errorShakeSeq: number;
  paused: boolean;
  onStageClick: () => void;
}

interface PositionedToken {
  token: PromptToken;
  start: number;
  end: number;
  index: number;
}

interface SubColumn {
  displayChar: string;
  pinyinDisplay: string[];
  keyChars: string[];
  start: number;
  kind: PromptToken['kind'];
}

const EMPTY_CHAR_STATES: CharState[] = [];

function positionTokens(item: WordbankItem): PositionedToken[] {
  const out: PositionedToken[] = [];
  let offset = 0;
  for (let i = 0; i < item.tokens.length; i++) {
    const token = item.tokens[i];
    const len = token.keys.length;
    out.push({ token, start: offset, end: offset + len, index: i });
    offset += len;
  }
  return out;
}

function stripToneMarks(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ü/g, 'v')
    .replace(/Ü/g, 'V');
}

function alignPinyinChars(pinyin: string, keys: string): string[] {
  const normalized = pinyin.normalize('NFC');
  const compact = normalized.replace(/\s+/g, '');
  const compactChars = Array.from(compact);
  const keyChars = Array.from(keys);
  if (compactChars.length === keyChars.length) {
    return compactChars;
  }
  return keyChars;
}

/**
 * Splits a multi-character Chinese token into individual Hanzi columns aligned
 * to its tone-marked syllables whenever the syllable lengths match `keys`.
 */
function splitTokenToColumns(pt: PositionedToken, showPinyin: boolean): SubColumn[] {
  const { token, start } = pt;
  const keys = token.keys;
  const displayChars = Array.from(token.display);

  if (
    token.kind === 'zh' &&
    showPinyin &&
    token.pinyin &&
    displayChars.length > 1
  ) {
    const syllables = token.pinyin.normalize('NFC').trim().split(/\s+/);
    if (syllables.length === displayChars.length) {
      const lengths = syllables.map((syl) => Array.from(stripToneMarks(syl)).length);
      const total = lengths.reduce((a, b) => a + b, 0);
      if (total === keys.length) {
        const cols: SubColumn[] = [];
        let cursor = 0;
        for (let i = 0; i < displayChars.length; i++) {
          const len = lengths[i];
          const subKeys = keys.slice(cursor, cursor + len);
          cols.push({
            displayChar: displayChars[i],
            pinyinDisplay: alignPinyinChars(syllables[i], subKeys),
            keyChars: Array.from(subKeys),
            start: start + cursor,
            kind: 'zh'
          });
          cursor += len;
        }
        return cols;
      }
    }
  }

  const pinyinSource =
    token.kind === 'zh' && token.pinyin ? token.pinyin : token.keys;
  return [
    {
      displayChar: token.display,
      pinyinDisplay: alignPinyinChars(pinyinSource, keys),
      keyChars: Array.from(keys),
      start,
      kind: token.kind
    }
  ];
}

function getColumnStatus(
  start: number,
  len: number,
  charStates: CharState[],
  cursorIndex: number
): 'pending' | 'active' | 'done' | 'error' {
  const end = start + len;
  let hasError = false;
  let allDone = len > 0;
  for (let i = start; i < end; i++) {
    const st = charStates[i] ?? 'pending';
    if (st === 'error') hasError = true;
    if (st === 'pending') allDone = false;
  }
  if (hasError) return 'error';
  if (cursorIndex >= start && cursorIndex < end) return 'active';
  if (allDone && end <= cursorIndex) return 'done';
  return 'pending';
}

function formatWrongBadge(actual: string | undefined): string | undefined {
  if (!actual) return undefined;
  return actual === ' ' ? '␣' : actual;
}

const ZhStackedLine = memo(function ZhStackedLine({
  item,
  isCurrent,
  charStates,
  typedChars,
  cursorIndex,
  showPinyin,
  errorShakeSeq,
  depth
}: {
  item: WordbankItem;
  isCurrent: boolean;
  charStates: CharState[];
  typedChars?: string[];
  cursorIndex: number;
  showPinyin: boolean;
  errorShakeSeq: number;
  depth: 0 | 1 | 2;
}) {
  const positioned = useMemo(() => positionTokens(item), [item]);
  const columns = useMemo(
    () =>
      positioned.flatMap((pt) =>
        splitTokenToColumns(pt, showPinyin).map((col, subIdx) => ({
          col,
          key: `${pt.index}-${subIdx}`
        }))
      ),
    [positioned, showPinyin]
  );

  const shakeClass = errorShakeSeq % 2 === 0 ? 'st-shake-a' : 'st-shake-b';

  return (
    <div
      className={`st-zh-line${isCurrent ? ' is-current st-line-in' : ` is-preview preview-${depth}`}`}
    >
      {columns.map(({ col, key }) => {
        if (col.kind === 'space') {
          const idx = col.start;
          const st = isCurrent ? (charStates[idx] ?? 'pending') : 'pending';
          const isActive = isCurrent && cursorIndex === idx;
          const shownWrong =
            st === 'error' && typedChars && typedChars[idx]
              ? typedChars[idx] === ' '
                ? '␣'
                : typedChars[idx]
              : '␣';

          return (
            <div
              key={key}
              className={`st-zh-col is-space${isActive ? ' is-active' : ''}${st === 'error' ? ` is-error ${shakeClass}` : ''}`}
            >
              <span className="st-zh-hanzi" aria-hidden="true">
                &nbsp;
              </span>
              <span
                className={`st-zh-pinyin-char state-${st}${isActive ? ' is-cursor' : ''}`}
                data-active-cursor={isActive ? 'true' : undefined}
              >
                {st === 'error' ? shownWrong : '\u00a0'}
              </span>
            </div>
          );
        }

        const colStatus = isCurrent
          ? getColumnStatus(col.start, col.keyChars.length, charStates, cursorIndex)
          : 'pending';
        const isPunct = col.kind === 'punct';
        // Treat English words, digits, and ASCII punctuation (where display === keys, e.g. '=')
        // as inline baseline tokens rather than stacking duplicate top/bottom glyphs.
        const isInlineAscii =
          col.kind === 'en' ||
          col.kind === 'num' ||
          (isPunct && col.displayChar === col.keyChars.join(''));
        // Render full-width Chinese punctuation (。，！？；：、) cleanly on the single typing
        // baseline instead of stacking a large upper circle above a tiny floating ASCII dot.
        const isInlineFullPunct = isPunct && !isInlineAscii;
        const hideUpperGlyph = isInlineAscii || isInlineFullPunct;

        return (
          <div
            key={key}
            className={`st-zh-col${isInlineFullPunct ? ' is-punct' : ''}${isInlineAscii ? ' is-inline' : ''} col-${colStatus}`}
            title={isInlineFullPunct ? `标点按键：${col.keyChars.join('')}` : undefined}
          >
            {!hideUpperGlyph && (
              <span className="st-zh-hanzi">{col.displayChar}</span>
            )}
            <span className="st-zh-pinyin">
              {col.keyChars.map((expectedCh, kOffset) => {
                const absIdx = col.start + kOffset;
                const st = isCurrent ? (charStates[absIdx] ?? 'pending') : 'pending';
                const isActive = isCurrent && cursorIndex === absIdx;
                // True blind-pinyin: when showPinyin is false, do NOT reveal pending letters (including at cursor).
                const shouldShowPinyin =
                  col.kind !== 'zh' || showPinyin || st !== 'pending';
                const expectedGlyph = isInlineFullPunct
                  ? col.displayChar
                  : showPinyin
                    ? (col.pinyinDisplay[kOffset] ?? expectedCh)
                    : expectedCh;
                const wrongBadge =
                  st === 'error' ? formatWrongBadge(typedChars?.[absIdx]) : undefined;

                return (
                  <span
                    key={absIdx}
                    className={`st-zh-pinyin-char state-${st}${isActive ? ' is-cursor' : ''}${
                      st === 'error' ? ` ${shakeClass}` : ''
                    }${!shouldShowPinyin ? ' is-hidden' : ''}`}
                    data-wrong={wrongBadge}
                    data-active-cursor={isActive ? 'true' : undefined}
                  >
                    {shouldShowPinyin ? expectedGlyph : '\u00b7'}
                  </span>
                );
              })}
            </span>
          </div>
        );
      })}
    </div>
  );
});

const MonoLine = memo(function MonoLine({
  item,
  isCurrent,
  charStates,
  typedChars,
  cursorIndex,
  showGloss,
  errorShakeSeq,
  depth
}: {
  item: WordbankItem;
  isCurrent: boolean;
  charStates: CharState[];
  typedChars?: string[];
  cursorIndex: number;
  showGloss: boolean;
  errorShakeSeq: number;
  depth: 0 | 1 | 2;
}) {
  const positioned = useMemo(() => positionTokens(item), [item]);
  const shakeClass = errorShakeSeq % 2 === 0 ? 'st-shake-a' : 'st-shake-b';
  const hasAnyGloss = useMemo(
    () => showGloss && item.tokens.some((t) => Boolean(t.gloss)),
    [showGloss, item.tokens]
  );

  // Group contiguous non-space tokens into soft highlightable words
  const groups = useMemo(() => {
    const out: { isSpace: boolean; items: PositionedToken[]; start: number; end: number }[] = [];
    for (const pt of positioned) {
      const isSpace = pt.token.kind === 'space';
      const last = out[out.length - 1];
      if (!isSpace && last && !last.isSpace) {
        last.items.push(pt);
        last.end = pt.end;
      } else {
        out.push({ isSpace, items: [pt], start: pt.start, end: pt.end });
      }
    }
    return out;
  }, [positioned]);

  return (
    <div
      className={`st-mono-line${hasAnyGloss ? ' has-gloss' : ''}${isCurrent ? ' is-current st-line-in' : ` is-preview preview-${depth}`}`}
    >
      {groups.map((grp, gi) => {
        if (grp.isSpace) {
          return (
            <Fragment key={gi}>
              {Array.from({ length: grp.end - grp.start }).map((_, offset) => {
                const absIdx = grp.start + offset;
                const st = isCurrent ? (charStates[absIdx] ?? 'pending') : 'pending';
                const isActive = isCurrent && cursorIndex === absIdx;
                const wrongChar =
                  st === 'error' && typedChars && typedChars[absIdx]
                    ? typedChars[absIdx] === ' '
                      ? '␣'
                      : typedChars[absIdx]
                    : '␣';
                return (
                  <span
                    key={absIdx}
                    className={`st-mono-char is-space state-${st}${isActive ? ' is-cursor' : ''}${
                      st === 'error' ? ` ${shakeClass}` : ''
                    }`}
                    data-active-cursor={isActive ? 'true' : undefined}
                  >
                    {st === 'error' ? wrongChar : '\u00a0'}
                  </span>
                );
              })}
            </Fragment>
          );
        }

        const wordActive = isCurrent && cursorIndex >= grp.start && cursorIndex < grp.end;
        const wordGloss = hasAnyGloss
          ? (grp.items.find((p) => p.token.gloss)?.token.gloss ?? '')
          : '';
        const wordChars = grp.items.map((pt) =>
          Array.from(pt.token.keys).map((expectedCh, kOffset) => {
            const absIdx = pt.start + kOffset;
            const st = isCurrent ? (charStates[absIdx] ?? 'pending') : 'pending';
            const isActive = isCurrent && cursorIndex === absIdx;
            const wrongBadge =
              st === 'error' ? formatWrongBadge(typedChars?.[absIdx]) : undefined;

            return (
              <span
                key={absIdx}
                className={`st-mono-char state-${st}${isActive ? ' is-cursor' : ''}${
                  st === 'error' ? ` ${shakeClass}` : ''
                }`}
                data-wrong={wrongBadge}
                data-active-cursor={isActive ? 'true' : undefined}
              >
                {expectedCh}
              </span>
            );
          })
        );

        if (hasAnyGloss) {
          return (
            <span key={gi} className={`st-en-col${wordActive ? ' is-active' : ''}`}>
              <span className="st-en-gloss" title={wordGloss || undefined}>
                {wordGloss || '\u00a0'}
              </span>
              <span className={`st-mono-word${wordActive ? ' is-active' : ''}`}>{wordChars}</span>
            </span>
          );
        }

        return (
          <span key={gi} className={`st-mono-word${wordActive ? ' is-active' : ''}`}>
            {wordChars}
          </span>
        );
      })}
    </div>
  );
});

export function TypingCanvas({
  items,
  currentIndex,
  charStates,
  typedChars,
  cursorIndex,
  mode,
  showPinyin,
  showGloss = true,
  errorShakeSeq,
  paused,
  onStageClick
}: TypingCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  // Render current line + 1 complete preview line so Line 2 is never sliced at the container bottom.
  const visibleSlice = items.slice(currentIndex, currentIndex + 2);
  const currentUseStackedZh =
    visibleSlice.length > 0 && (mode === 'zh' || visibleSlice[0].hanziCount > 0);

  const caretRef = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const el = canvasRef.current;
    const caret = caretRef.current;
    if (!el || !caret) return;
    const cursor = el.querySelector<HTMLElement>('[data-active-cursor="true"]');
    caret.hidden = !cursor;
    if (!cursor) return;
    const place = () => {
      if (!el.clientWidth) return;
      let x = 0, y = 0;
      for (let node: HTMLElement | null = cursor; node && node !== el; node = node.offsetParent as HTMLElement | null) {
        x += node.offsetLeft;
        y += node.offsetTop;
      }
      const bottom = y + cursor.offsetHeight;
      if (cursorIndex === 0) el.scrollTop = 0;
      else if (bottom > el.scrollTop + el.clientHeight - 22) el.scrollTop = bottom - el.clientHeight + 22;
      else if (y < el.scrollTop + 8) el.scrollTop = y - 8;
      caret.style.width = Math.max(5, cursor.offsetWidth - 2) + 'px';
      caret.style.transform = 'translate3d(' + (x + 1) + 'px,' + (bottom - 3) + 'px,0)';
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(el);
    return () => observer.disconnect();
  }, [currentIndex, cursorIndex, items, showPinyin, showGloss, paused]);

  if (visibleSlice.length === 0) {
    return (
      <div className="st-canvas" onClick={onStageClick} role="region" aria-label="练习文本区域">
        <div className="st-canvas-empty">当前词库暂无练习内容</div>
      </div>
    );
  }

  return (
    <div
      ref={canvasRef}
      className={`st-canvas${paused ? ' is-paused' : ''}${currentUseStackedZh ? ' mode-zh' : ' mode-mono'}`}
      onClick={onStageClick}
      role="region"
      aria-label="练习文本区域"
    >
      <span className="typing-caret" ref={caretRef} aria-hidden="true"/>
      <div className="st-canvas-lines">
        {visibleSlice.map((item, relIdx) => {
          const absIndex = currentIndex + relIdx;
          const isCurrent = relIdx === 0;
          const depth = Math.min(2, relIdx) as 0 | 1 | 2;
          const lineUseStackedZh = mode === 'zh' || item.hanziCount > 0;
          return lineUseStackedZh ? (
            <ZhStackedLine
              key={`${absIndex}-${item.targetText.slice(0, 12)}`}
              item={item}
              isCurrent={isCurrent}
              charStates={isCurrent ? charStates : EMPTY_CHAR_STATES}
              typedChars={isCurrent ? typedChars : undefined}
              cursorIndex={isCurrent ? cursorIndex : -1}
              showPinyin={showPinyin}
              errorShakeSeq={isCurrent ? errorShakeSeq : 0}
              depth={depth}
            />
          ) : (
            <MonoLine
              key={`${absIndex}-${item.targetText.slice(0, 12)}`}
              item={item}
              isCurrent={isCurrent}
              charStates={isCurrent ? charStates : EMPTY_CHAR_STATES}
              typedChars={isCurrent ? typedChars : undefined}
              cursorIndex={isCurrent ? cursorIndex : -1}
              showGloss={showGloss}
              errorShakeSeq={isCurrent ? errorShakeSeq : 0}
              depth={depth}
            />
          );
        })}
      </div>

      {paused && (
        <div className="st-canvas-pause-cue">
          <span>点击此处继续输入 · Esc 暂停</span>
        </div>
      )}
    </div>
  );
}
