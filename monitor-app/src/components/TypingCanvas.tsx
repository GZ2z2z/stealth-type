import type { PromptLayout } from '../typing/promptLayout';
import { Fragment, memo, useLayoutEffect, useMemo, useRef } from 'react';
import type { CharState, PromptToken, WordbankItem } from '../typing/sessionEngine';

export interface TypingCanvasProps {
  items: WordbankItem[];
  currentIndex: number;
  charStates: CharState[];
  /** Optional typed characters so error badges show what wrong key was struck without hiding expected text. */
  typedChars?: string[];
  cursorIndex: number;
  layout: PromptLayout;
  showPinyin: boolean;
  showGloss?: boolean;
  dictationMode?: boolean;
  fontSize?: 'sm' | 'md' | 'lg';
  caretStyle?: 'underline' | 'bar' | 'block';
  paceCharIndex?: number | null;
  flowLevel?: 0 | 1 | 2 | 3;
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
    .normalize('NFC')
    .replace(/[ǖǘǚǜü]/g, 'v')
    .replace(/[ǕǗǙǛÜ]/g, 'V')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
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
function splitTokenToColumns(pt: PositionedToken): SubColumn[] {
  const { token, start } = pt;
  const keys = token.keys;
  const displayChars = Array.from(token.display);

  if (
    token.kind === 'zh' &&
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
  charStates,
  typedChars,
  cursorIndex,
  showPinyin,
  errorShakeSeq
}: {
  item: WordbankItem;
  charStates: CharState[];
  typedChars?: string[];
  cursorIndex: number;
  showPinyin: boolean;
  errorShakeSeq: number;
}) {
  const positioned = useMemo(() => positionTokens(item), [item]);
  const groups = useMemo(() => {
    const words: SubColumn[][] = [];
    for (const pt of positioned) {
      const cols = splitTokenToColumns(pt);
      const last = words[words.length - 1];
      if (last && pt.token.kind === 'punct' && /^[，。、；：！？,.!?;:）”》]/.test(pt.token.display)) {
        last.push(...cols);
      } else if (cols.length > 6) {
        // A whole sentence may have arrived as one token from a custom bank.
        for (const col of cols) words.push([col]);
      } else {
        words.push(cols);
      }
    }
    return words;
  }, [positioned]);

  const shakeClass = errorShakeSeq % 2 === 0 ? 'st-shake-a' : 'st-shake-b';

  return (
    <div className="st-zh-line is-current st-line-in">
      {groups.map(group => <div className="st-zh-group" key={group[0].start}>
        {group.map(col => {
          const key = col.start;
          if (col.kind === 'space') {
            const idx = col.start;
            const st = charStates[idx] ?? 'pending';
            const isActive = cursorIndex === idx;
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
                <span className="st-zh-hanzi" aria-hidden="true">␣</span>
                <span
                  className={`st-zh-pinyin-char state-${st}${isActive ? ' is-cursor' : ''}`}
                  data-char-idx={idx}
                  data-active-cursor={isActive ? 'true' : undefined}
                >
                  {st === 'error' ? shownWrong : '␣'}
                </span>
              </div>
            );
          }

          const colStatus = getColumnStatus(col.start, col.keyChars.length, charStates, cursorIndex);
          const isPunct = col.kind === 'punct';
          const isInlineAscii = col.kind === 'en' || col.kind === 'num';
          // Keep punctuation in the reading row, with the physical key below.
          const showGlyph = col.kind === 'zh' || isPunct;

          return (
            <div
              key={key}
              className={`st-zh-col${isPunct ? ' is-punct' : ''}${isInlineAscii ? ' is-inline' : ''} col-${colStatus}`}
              title={isPunct ? `标点按键：${col.keyChars.join('')}` : undefined}
            >
              {showGlyph && (
                <span className="st-zh-hanzi">{col.displayChar}</span>
              )}
              <span className="st-zh-pinyin">
                {col.keyChars.map((expectedCh, kOffset) => {
                  const absIdx = col.start + kOffset;
                  const st = charStates[absIdx] ?? 'pending';
                  const isActive = cursorIndex === absIdx;
                  // True blind-pinyin: when showPinyin is false, do NOT reveal pending letters (including at cursor).
                  const shouldShowPinyin =
                    col.kind !== 'zh' || showPinyin || st !== 'pending';
                  const expectedGlyph = showPinyin && col.kind === 'zh'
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
                      data-char-idx={absIdx}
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
      </div>)}
    </div>
  );
});

const MonoLine = memo(function MonoLine({
  item,
  charStates,
  typedChars,
  cursorIndex,
  showGloss,
  dictationMode = false,
  errorShakeSeq
}: {
  item: WordbankItem;
  charStates: CharState[];
  typedChars?: string[];
  cursorIndex: number;
  showGloss: boolean;
  dictationMode?: boolean;
  errorShakeSeq: number;
}) {
  const positioned = useMemo(() => positionTokens(item), [item]);
  const shakeClass = errorShakeSeq % 2 === 0 ? 'st-shake-a' : 'st-shake-b';
  const effectiveShowGloss = showGloss || dictationMode;
  const hasAnyGloss = useMemo(
    () => effectiveShowGloss && item.tokens.some((t) => Boolean(t.gloss?.trim())),
    [effectiveShowGloss, item.tokens]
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
      className={`st-mono-line${hasAnyGloss ? ' has-gloss' : ''} is-current st-line-in`}
    >
      {groups.map((grp, gi) => {
        if (grp.isSpace) {
          return (
            <Fragment key={gi}>
              {Array.from({ length: grp.end - grp.start }).map((_, offset) => {
                const absIdx = grp.start + offset;
                const st = charStates[absIdx] ?? 'pending';
                const isActive = cursorIndex === absIdx;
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
                    data-char-idx={absIdx}
                    data-active-cursor={isActive ? 'true' : undefined}
                  >
                    {st === 'error' ? wrongChar : isActive ? '␣' : '\u00a0'}
                  </span>
                );
              })}
            </Fragment>
          );
        }

        const wordActive = cursorIndex >= grp.start && cursorIndex < grp.end;
        const wordGloss = hasAnyGloss
          ? (grp.items.find((p) => Boolean(p.token.gloss?.trim()))?.token.gloss?.trim() ?? '')
          : '';
        const tokenHasGloss = Boolean(wordGloss);
        const wordChars = grp.items.map((pt) =>
          Array.from(pt.token.keys).map((expectedCh, kOffset) => {
            const absIdx = pt.start + kOffset;
            const st = charStates[absIdx] ?? 'pending';
            const isActive = cursorIndex === absIdx;
            const wrongBadge =
              st === 'error' ? formatWrongBadge(typedChars?.[absIdx]) : undefined;
            const hideForDictation =
              dictationMode &&
              tokenHasGloss &&
              st === 'pending' &&
              absIdx > grp.start &&
              /[A-Za-z]/.test(expectedCh);

            return (
              <span
                key={absIdx}
                className={`st-mono-char state-${st}${isActive ? ' is-cursor' : ''}${
                  st === 'error' ? ` ${shakeClass}` : ''
                }${hideForDictation ? ' is-dictated' : ''}`}
                data-char-idx={absIdx}
                data-wrong={wrongBadge}
                data-active-cursor={isActive ? 'true' : undefined}
              >
                {hideForDictation ? '_' : expectedCh}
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

export const TypingCanvas = memo(function TypingCanvas({
  items,
  currentIndex,
  charStates,
  typedChars,
  cursorIndex,
  layout,
  showPinyin,
  showGloss = true,
  dictationMode = false,
  fontSize = 'md',
  caretStyle = 'underline',
  paceCharIndex = null,
  flowLevel = 0,
  errorShakeSeq,
  paused,
  onStageClick
}: TypingCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const item = items[currentIndex];
  const next = items[currentIndex + 1];
  const isZh = layout === 'hanzi' || layout === 'mixed';
  const length = item?.targetText.length ?? 0;
  const density = length > 62 ? 'dense' : length <= 24 ? 'short' : 'normal';

  const caretRef = useRef<HTMLSpanElement>(null);
  const paceCaretRef = useRef<HTMLSpanElement>(null);
  const placeCursor = useRef<(() => void) | null>(null);
  const hasItems = Boolean(item);
  useLayoutEffect(() => {
    placeCursor.current = null;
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
      const top = y - (cursor.closest('.st-zh-col') ? 38 : cursor.closest('.st-en-col') ? 22 : 6);
      if (cursorIndex === 0) el.scrollTop = 0;
      else if (bottom > el.scrollTop + el.clientHeight - 22) el.scrollTop = bottom - el.clientHeight + 22;
      else if (top < el.scrollTop) el.scrollTop = Math.max(0, top);
      if (caretStyle === 'bar') {
        caret.style.width = '2.5px';
        caret.style.height = `${Math.max(14, cursor.offsetHeight - 4)}px`;
        caret.style.transform = `translate3d(${x}px,${y + 2}px,0)`;
      } else if (caretStyle === 'block') {
        caret.style.width = `${Math.max(8, cursor.offsetWidth)}px`;
        caret.style.height = `${Math.max(16, cursor.offsetHeight - 2)}px`;
        caret.style.transform = `translate3d(${x}px,${y + 1}px,0)`;
      } else {
        caret.style.width = `${Math.max(5, cursor.offsetWidth - 2)}px`;
        caret.style.height = '3px';
        caret.style.transform = `translate3d(${x + 1}px,${bottom - 3}px,0)`;
      }
    };
    placeCursor.current = place;
    place();
  }, [currentIndex, cursorIndex, items, showPinyin, showGloss, dictationMode, fontSize, caretStyle, paused]);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    const pace = paceCaretRef.current;
    if (!el || !pace) return;
    if (paceCharIndex === null || paceCharIndex < 0 || paused || !item) {
      pace.hidden = true;
      return;
    }
    const clampedIdx = Math.min(Math.max(0, item.targetText.length - 1), paceCharIndex);
    const target = el.querySelector<HTMLElement>(`[data-char-idx="${clampedIdx}"]`);
    if (!target || !el.clientWidth) {
      pace.hidden = true;
      return;
    }
    let x = 0, y = 0;
    for (let node: HTMLElement | null = target; node && node !== el; node = node.offsetParent as HTMLElement | null) {
      x += node.offsetLeft;
      y += node.offsetTop;
    }
    pace.hidden = false;
    pace.style.height = `${Math.max(14, target.offsetHeight - 4)}px`;
    pace.style.transform = `translate3d(${x}px,${y + 2}px,0)`;
  }, [paceCharIndex, currentIndex, items, paused, item, fontSize, showPinyin, showGloss, dictationMode]);

  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => placeCursor.current?.());
    observer.observe(el);
    const lines = el.querySelector('.st-canvas-lines');
    if (lines) observer.observe(lines);
    return () => observer.disconnect();
  }, [hasItems]);

  if (!item) {
    return (
      <div className="st-canvas" onClick={onStageClick} role="region" aria-label="练习文本区域">
        <div className="st-canvas-empty">当前词库暂无练习内容</div>
      </div>
    );
  }

  const lineProps = { item, charStates, typedChars, cursorIndex, errorShakeSeq };
  return (
    <div
      className="st-prompt"
      data-layout={layout}
      data-density={density}
      data-font-size={fontSize}
      data-caret={caretStyle}
      data-flow={flowLevel > 0 ? String(flowLevel) : undefined}
      onClick={onStageClick}
    >
      <div ref={canvasRef} className={`st-canvas${paused ? ' is-paused' : ''}`}
        role="region" aria-label="练习文本区域">
        <span className={`typing-caret is-${caretStyle}`} ref={caretRef} aria-hidden="true"/>
        <span className="pace-caret" ref={paceCaretRef} hidden aria-hidden="true"/>
        <div className="st-canvas-lines">
          {isZh
            ? <ZhStackedLine key={currentIndex} {...lineProps} showPinyin={showPinyin}/>
            : <MonoLine key={currentIndex} {...lineProps} showGloss={showGloss} dictationMode={dictationMode}/>}
        </div>
      </div>
      {next && !dictationMode && <div className="st-next" aria-label="下一题">
        <span>下一题</span><b>{next.promptText}</b>
      </div>}
      {paused && (
        <div className="st-canvas-pause-cue">
          <span>已暂停 · 直接打字或按 Esc 继续</span>
        </div>
      )}
    </div>
  );
});
