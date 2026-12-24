import {
  Component,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ErrorInfo,
  type ReactNode
} from 'react';
import {
  KEYBOARD_KEYS,
  type FingerCode,
  type KeyDef,
  formatFingerInstruction,
  getFingerInfo,
  resolvePressedKeyId
} from '../typing/fingerMap';

const LazyHand3DOverlay = lazy(() =>
  import('./Hand3DOverlay').then((m) => ({ default: m.Hand3DOverlay }))
);

interface Hand3DBoundaryProps {
  onError: () => void;
  children: ReactNode;
}

interface Hand3DBoundaryState {
  hasError: boolean;
}

class Hand3DErrorBoundary extends Component<Hand3DBoundaryProps, Hand3DBoundaryState> {
  public state: Hand3DBoundaryState = { hasError: false };

  public static getDerivedStateFromError(): Hand3DBoundaryState {
    return { hasError: true };
  }

  public componentDidCatch(_error: Error, _info: ErrorInfo): void {
    this.props.onError();
  }

  public render() {
    if (this.state.hasError) {
      return null;
    }
    return this.props.children;
  }
}

export interface KeyboardHandGuideProps {
  expectedChar: string | null;
  lastPressed?: { key: string; code?: string; correct: boolean; seq: number } | null;
  showHands: boolean;
  showFingerHint: boolean;
  hintMode: 'always' | 'smart' | 'off';
  idleTimedOut?: boolean;
  lastWasError?: boolean;
  needsBackspace?: boolean;
  capsLockOn?: boolean;
  heldShiftKeyId?: 'shift-left' | 'shift-right' | null;
  active?: boolean;
  theme?: 'light' | 'dark';
}

const PAD_X = 5;
const PAD_Y = 8;
const UNIT_W = 50;
const KEY_GAP = 5;
const ROW_H = 42;
const ROW_STEP = 47;
const SVG_W = 760;
const SVG_H_WITH_HANDS = 388;
const SVG_H_COMPACT = 252;

function getKeyRect(def: KeyDef) {
  const x = PAD_X + def.x * UNIT_W + KEY_GAP / 2;
  const y = PAD_Y + def.row * ROW_STEP;
  const w = def.w * UNIT_W - KEY_GAP;
  const h = ROW_H;
  return { x, y, w, h, cx: x + w / 2, cy: y + h / 2 };
}

const KEY_RECT_MAP = new Map<string, ReturnType<typeof getKeyRect>>(
  KEYBOARD_KEYS.map((k) => [k.id, getKeyRect(k)])
);

const KEY_DEF_MAP = new Map<string, KeyDef>(KEYBOARD_KEYS.map((k) => [k.id, k]));

function getTargetCoordForKey(keyId: string): { x: number; y: number } | null {
  const rect = KEY_RECT_MAP.get(keyId);
  if (!rect) return null;
  if (keyId === 'shift-left') {
    return { x: rect.x + rect.w * 0.7, y: rect.cy };
  }
  if (keyId === 'shift-right') {
    return { x: rect.x + rect.w * 0.3, y: rect.cy };
  }
  if (keyId === 'backspace') {
    return { x: rect.x + rect.w * 0.42, y: rect.cy };
  }
  if (keyId === 'enter') {
    return { x: rect.x + rect.w * 0.36, y: rect.cy };
  }
  if (keyId === ' ') {
    return { x: 378, y: rect.cy };
  }
  return { x: rect.cx, y: rect.cy };
}

function resolvePressedFinger(rawKey: string, code?: string): FingerCode | null {
  const keyId = resolvePressedKeyId(rawKey, code);
  if (!keyId) return null;
  return KEY_DEF_MAP.get(keyId)?.finger ?? null;
}

function isAlphaKey(def: KeyDef): boolean {
  return !def.isModifier && !def.shiftLabel && def.label.length === 1 && def.label >= 'a' && def.label <= 'z';
}

export function KeyboardHandGuide({
  expectedChar,
  lastPressed = null,
  showHands,
  showFingerHint,
  hintMode,
  idleTimedOut = false,
  lastWasError = false,
  needsBackspace = false,
  capsLockOn = false,
  heldShiftKeyId = null,
  active = true,
  theme = 'light'
}: KeyboardHandGuideProps) {
  const [flash, setFlash] = useState<{ keyId: string; correct: boolean; seq: number } | null>(null);
  const [hand3dUnavailable, setHand3dUnavailable] = useState(false);

  const handle3dUnavailable = useCallback(() => {
    setHand3dUnavailable(true);
  }, []);

  useEffect(() => {
    if (!lastPressed) return;
    const keyId = resolvePressedKeyId(lastPressed.key, lastPressed.code);
    if (!keyId) return;
    setFlash({ keyId, correct: lastPressed.correct, seq: lastPressed.seq });
    const timer = window.setTimeout(() => {
      setFlash((curr) => (curr && curr.seq === lastPressed.seq ? null : curr));
    }, 150);
    return () => window.clearTimeout(timer);
  }, [lastPressed]);

  const fingerInfo = useMemo(() => {
    if (!expectedChar || expectedChar.length !== 1) return null;
    const info = getFingerInfo(expectedChar);
    return info.known ? info : null;
  }, [expectedChar]);

  const hintsActive =
    hintMode === 'always' || (hintMode === 'smart' && (idleTimedOut || lastWasError));

  const showBackspacePrompt = needsBackspace;
  const activeTargetKeyId = showBackspacePrompt
    ? 'backspace'
    : hintsActive && fingerInfo
      ? fingerInfo.baseKey
      : null;

  const activeShiftKeyId =
    !showBackspacePrompt && hintsActive && fingerInfo?.shiftFinger
      ? fingerInfo.shiftFinger === '左1'
        ? 'shift-left'
        : 'shift-right'
      : null;

  const active3dFinger: FingerCode | null = showBackspacePrompt
    ? '右5'
    : hintsActive && fingerInfo
      ? fingerInfo.finger
      : null;

  const shift3dFinger: FingerCode | null =
    !showBackspacePrompt && hintsActive && fingerInfo ? fingerInfo.shiftFinger : null;

  const targetCoord = useMemo(
    () => (activeTargetKeyId ? getTargetCoordForKey(activeTargetKeyId) : null),
    [activeTargetKeyId]
  );
  const shiftCoord = useMemo(
    () => (activeShiftKeyId ? getTargetCoordForKey(activeShiftKeyId) : null),
    [activeShiftKeyId]
  );

  const handLastPressed = useMemo(() => {
    if (!lastPressed) return null;
    const finger = resolvePressedFinger(lastPressed.key, lastPressed.code);
    if (!finger) return null;
    return { finger, correct: lastPressed.correct, seq: lastPressed.seq };
  }, [lastPressed]);

  const caption = showBackspacePrompt
    ? '请按 Backspace 退格修正红色错键 · 右手小指 (右5)'
    : showFingerHint && hintsActive && fingerInfo && expectedChar
      ? formatFingerInstruction(expectedChar)
      : null;

  const handsVisible = showHands && !hand3dUnavailable;
  const svgH = handsVisible ? SVG_H_WITH_HANDS : SVG_H_COMPACT;
  const displayUppercaseAlpha = Boolean(activeShiftKeyId || heldShiftKeyId || capsLockOn);

  return (
    <div className="st-kbd-stage" aria-label="虚拟键盘与十指指法引导">
      <div
        className={`st-kbd-svg-shell${handsVisible ? '' : ' is-compact'}`}
        style={{ aspectRatio: `${SVG_W} / ${svgH}` }}
      >
        <svg
          className="st-kbd-svg"
          viewBox={`0 0 ${SVG_W} ${svgH}`}
          role="img"
          aria-label={caption ?? '标准美式键盘布局'}
        >
          {/* Apple Magic Keyboard subtle chassis */}
          <rect
            x={1}
            y={2}
            width={SVG_W - 2}
            height={ROW_STEP * 5 + 8}
            rx={15}
            className="st-kbd-chassis"
          />

          <g className="st-kbd-keys-layer">
            {KEYBOARD_KEYS.map((def) => {
              const rect = KEY_RECT_MAP.get(def.id)!;
              const isTarget = activeTargetKeyId === def.id;
              const isShiftTarget = activeShiftKeyId === def.id;
              const isBackspaceTarget = showBackspacePrompt && def.id === 'backspace';
              const isCapsActive = capsLockOn && def.id === 'caps';
              const isHeldShift = heldShiftKeyId === def.id;
              const isFlash = flash?.keyId === def.id;
              const isErrorFlash = isFlash && !flash.correct;
              const isPressFlash = isFlash && flash.correct;
              const shiftLegendFocused = Boolean(
                !showBackspacePrompt && isTarget && fingerInfo?.shifted && def.shiftLabel
              );

              const classes = ['st-kbd-key'];
              if (def.isModifier) classes.push('is-mod');
              if (isBackspaceTarget) {
                classes.push('is-backspace-target');
              } else if (isTarget) {
                classes.push('is-active');
              } else if (isShiftTarget) {
                classes.push('is-shift-active');
              }
              if (isCapsActive) classes.push('is-caps-on');
              if (isHeldShift) classes.push('is-held');
              if (isPressFlash) classes.push('is-pressed');
              if (isErrorFlash) {
                classes.push(flash.seq % 2 === 0 ? 'is-error-a' : 'is-error-b');
              }

              const textX =
                def.align === 'left'
                  ? rect.x + 8
                  : def.align === 'right'
                    ? rect.x + rect.w - 8
                    : rect.cx;
              const textAnchor =
                def.align === 'left' ? 'start' : def.align === 'right' ? 'end' : 'middle';

              const renderedLabel =
                displayUppercaseAlpha && isAlphaKey(def) ? def.label.toUpperCase() : def.label;

              return (
                <g
                  key={def.id}
                  className={classes.join(' ')}
                  style={{ transformOrigin: `${rect.cx}px ${rect.cy}px` }}
                >
                  <rect
                    x={rect.x}
                    y={rect.y + 1.5}
                    width={rect.w}
                    height={rect.h - 0.5}
                    rx={6.5}
                    className="st-kbd-key-lip"
                  />
                  <rect
                    x={rect.x}
                    y={rect.y}
                    width={rect.w}
                    height={rect.h - 1.5}
                    rx={6.5}
                    className="st-kbd-key-cap"
                  />

                  {def.shiftLabel ? (
                    <>
                      <text
                        x={rect.cx}
                        y={rect.y + 15.5}
                        textAnchor="middle"
                        className={`st-kbd-legend-sub${shiftLegendFocused ? ' focused' : ''}`}
                      >
                        {def.shiftLabel}
                      </text>
                      <text
                        x={rect.cx}
                        y={rect.y + 31.5}
                        textAnchor="middle"
                        className={`st-kbd-legend-main${
                          !showBackspacePrompt && isTarget && !fingerInfo?.shifted ? ' focused' : ''
                        }`}
                      >
                        {def.label}
                      </text>
                    </>
                  ) : (
                    <text
                      x={textX}
                      y={def.isModifier ? rect.y + 26.5 : rect.cy + 4.5}
                      textAnchor={textAnchor}
                      className={def.isModifier ? 'st-kbd-legend-mod' : 'st-kbd-legend-alpha'}
                    >
                      {renderedLabel}
                    </text>
                  )}

                  {def.homeBump && (
                    <rect
                      x={rect.cx - 5.5}
                      y={rect.y + rect.h - 7.5}
                      width={11}
                      height={1.8}
                      rx={0.9}
                      className="st-kbd-home-bump"
                    />
                  )}
                </g>
              );
            })}
          </g>
        </svg>

        {handsVisible && (
          <div className="st-hand3d-layer" aria-hidden="true">
            <Hand3DErrorBoundary onError={handle3dUnavailable}>
              <Suspense fallback={null}>
                <LazyHand3DOverlay
                  svgWidth={SVG_W}
                  svgHeight={SVG_H_WITH_HANDS}
                  activeFinger={active3dFinger}
                  targetCoord={targetCoord}
                  shiftFinger={shift3dFinger}
                  shiftCoord={shiftCoord}
                  lastPressed={handLastPressed}
                  theme={theme}
                  active={active}
                  onUnavailable={handle3dUnavailable}
                />
              </Suspense>
            </Hand3DErrorBoundary>
          </div>
        )}
      </div>

      <div className={`st-kbd-caption${caption ? ' visible' : ''}`}>
        {caption ? (
          <>
            {showBackspacePrompt ? (
              <span className="st-kbd-caption-warn">待修正</span>
            ) : (
              fingerInfo?.shiftFinger && <span className="st-kbd-caption-accent">Shift 组合</span>
            )}
            <span>{caption}</span>
          </>
        ) : (
          <span className="st-kbd-caption-muted">
            {hintMode === 'smart'
              ? '卡顿或错键时自动提示指法'
              : showHands && hand3dUnavailable
                ? '3D 手势不可用，已切换为 2D 键盘引导'
                : '指法提示已隐藏'}
          </span>
        )}
      </div>
    </div>
  );
}
