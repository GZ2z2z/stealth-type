import { useDecoration, useVisuals } from './VisualControls';
import { Deck, KeyFinish } from '../keyboard/Construction';
import { boards, keyTint, outline, type Construction } from '../keyboard/geometry';
import { playSwitch } from '../typing/mixer';
import { resolveKeyboardStyle } from '../keyboard/styles';
import { normalizeKeyEffect as normalizeAllKeyEffect } from '../utils/dashboard';
import {
  Component,
  memo,
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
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
import type { DeskThemeId, HandMaterialId, KeyEffectId } from '../types';
import { KeyEffectCanvas, type KeyEffectCanvasHandle, type KeyEffectTone } from './KeyEffectCanvas';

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
  /** Physical keys currently held down (keydown -> keyup) for true live depression. */
  heldKeyIds?: ReadonlySet<string>;
  showHands: boolean;
  activeHandOnly: boolean;
  showFingerHint: boolean;
  hideTargetHint?: boolean;
  hintMode: 'always' | 'smart' | 'off';
  idleTimedOut?: boolean;
  lastWasError?: boolean;
  needsBackspace?: boolean;
  capsLockOn?: boolean;
  heldShiftKeyId?: 'shift-left' | 'shift-right' | null;
  handMaterial?: HandMaterialId | string;
  previewMaterial?: boolean;
  deskTheme?: DeskThemeId | string;
  keyEffect?: KeyEffectId | string;
  keyboardStyle?: string;
  liveCpm?: number;
  flowLevel?: number;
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
const SVG_H_COMPACT = 266;
const TAP_HOLD_CORRECT_MS = 120;
const TAP_HOLD_ERROR_MS = 180;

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

function computeKeyCrownOffset(
  row: number,
  skirtDepth: number,
  profile: Construction['profile'],
  is2dFlat: boolean
): number {
  const relief = profile === 'sculpt' || profile === 'step' ? Math.abs(2 - row) * 1.4 : 0;
  const bottomSkirt = is2dFlat ? 1.6 : Math.max(2.0, skirtDepth + relief + 0.4);
  return bottomSkirt * 0.42;
}

function getTargetCoordForKey(
  keyId: string,
  crownOpts?: { skirtDepth: number; profile: Construction['profile']; is2dFlat: boolean }
): { x: number; y: number } | null {
  const rect = KEY_RECT_MAP.get(keyId);
  if (!rect) return null;
  const def = KEY_DEF_MAP.get(keyId);
  const crownOffset =
    crownOpts && def
      ? computeKeyCrownOffset(def.row, crownOpts.skirtDepth, crownOpts.profile, crownOpts.is2dFlat)
      : 0;
  const y = rect.cy - crownOffset;
  if (keyId === 'shift-left') {
    return { x: rect.x + rect.w * 0.7, y };
  }
  if (keyId === 'shift-right') {
    return { x: rect.x + rect.w * 0.3, y };
  }
  if (keyId === 'backspace') {
    return { x: rect.x + rect.w * 0.42, y };
  }
  if (keyId === 'enter') {
    return { x: rect.x + rect.w * 0.36, y };
  }
  if (keyId === ' ') {
    return { x: 378, y };
  }
  return { x: rect.cx, y };
}

function isAlphaKey(def: KeyDef): boolean {
  return (
    !def.isModifier &&
    !def.shiftLabel &&
    def.label.length === 1 &&
    def.label >= 'a' &&
    def.label <= 'z'
  );
}

interface PaletteStops {
  caseWall: [string, string, string];
  caseDeck: [string, string, string];
  plate: [string, string];
  alphaSkirt: [string, string, string, string];
  alphaFace: [string, string, string, string];
  modSkirt: [string, string, string, string];
  modFace: [string, string, string, string];
  activeSkirt: [string, string, string, string];
  activeFace: [string, string, string, string];
  shiftSkirt: [string, string, string, string];
  shiftFace: [string, string, string, string];
  errorSkirt: [string, string, string, string];
  errorFace: [string, string, string, string];
  capsSkirt: [string, string, string, string];
  capsFace: [string, string, string, string];
}

const LIGHT_PALETTE: PaletteStops = {
  caseWall: ['#d0d5df', '#bac1ce', '#9fa8b7'],
  caseDeck: ['#eff2f6', '#e2e6ee', '#d5dbe5'],
  plate: ['#c6ccd7', '#d8dde6'],
  alphaSkirt: ['#dfe3eb', '#c7cdd8', '#adb5c3', '#ced4df'],
  alphaFace: ['#ffffff', '#f8f9fb', '#eceff4', '#f4f6f9'],
  modSkirt: ['#cfd5e0', '#b7bfcc', '#9da6b5', '#bec5d1'],
  modFace: ['#f2f4f8', '#e6eaf1', '#dbe0e9', '#e5e9f0'],
  activeSkirt: ['#fa6831', '#c73e0c', '#93250b', '#e64d14'],
  activeFace: ['#ff9c57', '#ff6d2c', '#f24b10', '#ff793f'],
  shiftSkirt: ['#27b5a9', '#0f7a71', '#084e48', '#15948a'],
  shiftFace: ['#4dd4c8', '#1aa499', '#118077', '#24b4a8'],
  errorSkirt: ['#f2574d', '#c4271e', '#8c150f', '#d93329'],
  errorFace: ['#ff7d75', '#e63b30', '#c9231a', '#f04a40'],
  capsSkirt: ['#f2a530', '#c47406', '#8f5200', '#db880f'],
  capsFace: ['#ffc466', '#ff9b19', '#e07f00', '#ffa733']
};

const DARK_PALETTE: PaletteStops = {
  caseWall: ['#1b1f27', '#11141a', '#08090d'],
  caseDeck: ['#2a2f3a', '#1e222b', '#171a21'],
  plate: ['#0d0f14', '#14171f'],
  alphaSkirt: ['#383e4b', '#222630', '#12141a', '#2b303b'],
  alphaFace: ['#3c424f', '#2e333e', '#242832', '#313642'],
  modSkirt: ['#2c313c', '#1a1d25', '#0e1015', '#21252e'],
  modFace: ['#2d323d', '#22262f', '#1a1d25', '#252933'],
  activeSkirt: ['#f56933', '#bf3c0c', '#822007', '#dc4c16'],
  activeFace: ['#ff9e5c', '#ff753d', '#eb4f15', '#ff824c'],
  shiftSkirt: ['#25a998', '#126e63', '#09453e', '#1c8a7c'],
  shiftFace: ['#62e0cb', '#39bfa9', '#1e9684', '#46ccb6'],
  errorSkirt: ['#eb524a', '#b8251e', '#7a120d', '#cf3229'],
  errorFace: ['#ff8078', '#f04a40', '#cf2b22', '#fa5c52'],
  capsSkirt: ['#eb9c26', '#b86c05', '#7d4600', '#d1800c'],
  capsFace: ['#ffc96b', '#ffa429', '#e08509', '#ffb040']
};

const EMPTY_HELD_SET: ReadonlySet<string> = new Set();

function normalizeKeyEffect(id: string | undefined): KeyEffectId {
  return normalizeAllKeyEffect(id);
}

export const KeyboardHandGuide = memo(function KeyboardHandGuide({
  expectedChar,
  lastPressed = null,
  heldKeyIds = EMPTY_HELD_SET,
  showHands,
  activeHandOnly,
  showFingerHint,
  hideTargetHint = false,
  hintMode,
  idleTimedOut = false,
  lastWasError = false,
  needsBackspace = false,
  capsLockOn = false,
  heldShiftKeyId = null,
  handMaterial = 'frost',
  previewMaterial = false,
  deskTheme = 'porcelain',
  keyEffect = 'none',
  keyboardStyle = 'kbd_3d_studio',
  liveCpm = 0,
  flowLevel = 0,
  active = true,
  theme = 'light'
}: KeyboardHandGuideProps) {
  const { vfxIntensity } = useVisuals();
  const uid = useId().replace(/:/g, '');
  const [recentTaps, setRecentTaps] = useState<Record<string, { correct: boolean; seq: number }>>({});
  const [hoveredKeyId, setHoveredKeyId] = useState<string | null>(null);
  const [pointerKeyId, setPointerKeyId] = useState<string | null>(null);
  const [hand3dUnavailable, setHand3dUnavailable] = useState(false);
  const [hand3dMountReady, setHand3dMountReady] = useState(false);
  const tapTimersRef = useRef<Map<string, number>>(new Map());
  const stageRef = useRef<HTMLDivElement | null>(null);
  const shellRef = useRef<HTMLDivElement | null>(null);
  const effectRef = useRef<KeyEffectCanvasHandle | null>(null);
  const prevHeldKeysRef = useRef<Set<string>>(new Set());
  const lastProcessedSeqRef = useRef<number | null>(null);
  const keyCoordCacheRef = useRef<{
    centers: Map<string, { x: number; y: number }>;
    shellOffset: { left: number; top: number; width: number; height: number } | null;
  }>({ centers: new Map(), shellOffset: null });

  const resolvedKeyEffect = normalizeKeyEffect(keyEffect);
  const handsVisible = showHands && !hand3dUnavailable;
  const svgH = handsVisible ? SVG_H_WITH_HANDS : SVG_H_COMPACT;

  const refreshKeyCoordCache = useCallback(() => {
    const stage = stageRef.current;
    const shell = shellRef.current;
    if (!stage || !shell) return;
    const stageBox = stage.getBoundingClientRect();
    const shellBox = shell.getBoundingClientRect();
    const centers = new Map<string, { x: number; y: number }>();
    const nodes = shell.querySelectorAll<SVGGElement>('[data-switch]');
    nodes.forEach((node) => {
      const id = node.getAttribute('data-switch');
      if (!id) return;
      const box = node.getBoundingClientRect();
      if (box.width > 0 && box.height > 0) {
        centers.set(id, {
          x: box.left + box.width / 2 - stageBox.left,
          y: box.top + box.height / 2 - stageBox.top
        });
      }
    });
    keyCoordCacheRef.current = {
      centers,
      shellOffset:
        shellBox.width > 0 && shellBox.height > 0
          ? {
              left: shellBox.left - stageBox.left,
              top: shellBox.top - stageBox.top,
              width: shellBox.width,
              height: shellBox.height
            }
          : null
    };
  }, []);

  useEffect(() => {
    if (!active) return;
    const stage = stageRef.current;
    const shell = shellRef.current;
    if (!stage || !shell) return;
    let rafId = requestAnimationFrame(refreshKeyCoordCache);
    const ro =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(refreshKeyCoordCache);
          })
        : null;
    ro?.observe(stage);
    ro?.observe(shell);
    return () => {
      cancelAnimationFrame(rafId);
      ro?.disconnect();
    };
  }, [active, keyboardStyle, svgH, handsVisible, refreshKeyCoordCache]);

  // Defer WebGLRenderer + PBR shader compilation until after the typing canvas and
  // 2D keyboard have painted cleanly, avoiding a first-open blank/stutter frame.
  useEffect(() => {
    if (!handsVisible || !active || hand3dMountReady) return;
    let cancelled = false;
    let rafId = 0;
    let timerId: number | null = null;
    rafId = requestAnimationFrame(() => {
      timerId = window.setTimeout(() => {
        if (!cancelled) {
          setHand3dMountReady(true);
        }
      }, 140);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (timerId !== null) window.clearTimeout(timerId);
    };
  }, [handsVisible, active, hand3dMountReady]);

  const triggerKeyEffect = useCallback(
    (keyId: string, tone: KeyEffectTone) => {
      if (resolvedKeyEffect === 'none' || !active) return;
      const fx = effectRef.current;
      const rect = KEY_RECT_MAP.get(keyId);
      if (!fx || !rect) return;
      const cache = keyCoordCacheRef.current;
      const cached = cache.centers.get(keyId);
      if (cached) {
        fx.trigger(cached.x, cached.y, tone);
        return;
      }
      if (cache.shellOffset) {
        const px = cache.shellOffset.left + (rect.cx / SVG_W) * cache.shellOffset.width;
        const py = cache.shellOffset.top + (rect.cy / svgH) * cache.shellOffset.height;
        fx.trigger(px, py, tone);
      }
    },
    [active, resolvedKeyEffect, svgH]
  );

  const handle3dUnavailable = useCallback(() => {
    setHand3dUnavailable(true);
  }, []);

  // Multi-key independent tap actuation + live 60fps keystroke particle/wave trigger.
  useEffect(() => {
    if (!lastPressed) {
      lastProcessedSeqRef.current = null;
      return;
    }
    if (lastProcessedSeqRef.current === lastPressed.seq) return;
    lastProcessedSeqRef.current = lastPressed.seq;
    const keyId = resolvePressedKeyId(lastPressed.key, lastPressed.code);
    if (!keyId) return;

    const seq = lastPressed.seq;
    const correct = lastPressed.correct;

    const effectTone: KeyEffectTone = !correct
      ? 'error'
      : keyId === 'shift-left' || keyId === 'shift-right'
        ? 'teal'
        : 'accent';
    triggerKeyEffect(keyId, effectTone);

    setRecentTaps((prev) => ({
      ...prev,
      [keyId]: { correct, seq }
    }));

    const existingTimer = tapTimersRef.current.get(keyId);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }

    const holdMs = correct ? TAP_HOLD_CORRECT_MS : TAP_HOLD_ERROR_MS;
    const timer = window.setTimeout(() => {
      tapTimersRef.current.delete(keyId);
      setRecentTaps((prev) => {
        if (!prev[keyId] || prev[keyId].seq !== seq) {
          return prev;
        }
        const next = { ...prev };
        delete next[keyId];
        return next;
      });
    }, holdMs);
    tapTimersRef.current.set(keyId, timer);
  }, [lastPressed, triggerKeyEffect]);

  // Trigger effects on newly-depressed modifier keys (Shift / Enter / Tab / Caps) that do not emit `lastPressed`.
  useEffect(() => {
    const prev = prevHeldKeysRef.current;
    for (const keyId of heldKeyIds) {
      if (!prev.has(keyId)) {
        const def = KEY_DEF_MAP.get(keyId);
        if (def?.isModifier && keyId !== 'backspace') {
          const tone: KeyEffectTone =
            keyId === 'shift-left' || keyId === 'shift-right' ? 'teal' : 'accent';
          triggerKeyEffect(keyId, tone);
        }
      }
    }
    prevHeldKeysRef.current = new Set(heldKeyIds);
  }, [heldKeyIds, triggerKeyEffect]);

  // Cleanup all pending tap timers on unmount or tab deactivation.
  useEffect(() => {
    if (!active) {
      for (const timer of tapTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      tapTimersRef.current.clear();
      setRecentTaps({});
      setPointerKeyId(null);
      setHoveredKeyId(null);
    }
  }, [active]);

  useEffect(() => {
    const timers = tapTimersRef.current;
    return () => {
      for (const timer of timers.values()) {
        window.clearTimeout(timer);
      }
      timers.clear();
    };
  }, []);

  const fingerInfo = useMemo(() => {
    if (!expectedChar || expectedChar.length !== 1) return null;
    const info = getFingerInfo(expectedChar);
    return info.known ? info : null;
  }, [expectedChar]);

  const hintsActive =
    !hideTargetHint &&
    (hintMode === 'always' || (hintMode === 'smart' && (idleTimedOut || lastWasError)));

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

  const styleSpec = useMemo(() => resolveKeyboardStyle(keyboardStyle), [keyboardStyle]);
  const board = boards[styleSpec.id];
  const crownOpts = useMemo(
    () => ({
      skirtDepth: styleSpec.skirtDepthPx,
      profile: board.profile,
      is2dFlat: styleSpec.family === '2d'
    }),
    [styleSpec.skirtDepthPx, board.profile, styleSpec.family]
  );
  const homeCrownOffset = useMemo(
    () => computeKeyCrownOffset(2, crownOpts.skirtDepth, crownOpts.profile, crownOpts.is2dFlat),
    [crownOpts]
  );

  const targetCoord = useMemo(
    () => (activeTargetKeyId ? getTargetCoordForKey(activeTargetKeyId, crownOpts) : null),
    [activeTargetKeyId, crownOpts]
  );
  const shiftCoord = useMemo(
    () => (activeShiftKeyId ? getTargetCoordForKey(activeShiftKeyId, crownOpts) : null),
    [activeShiftKeyId, crownOpts]
  );

  const handLastPressed = useMemo(() => {
    if (!lastPressed) return null;
    const keyId=resolvePressedKeyId(lastPressed.key,lastPressed.code);
    if(!keyId) return null;
    const finger=KEY_DEF_MAP.get(keyId)?.finger;
    if (!finger) return null;
    return { finger, coord:getTargetCoordForKey(keyId, crownOpts), correct:lastPressed.correct, seq:lastPressed.seq };
  }, [lastPressed, crownOpts]);

  const caption = showBackspacePrompt
    ? '请按 Backspace 退格修正红色错键 · 右手小指 (右5)'
    : showFingerHint && hintsActive && fingerInfo && expectedChar
      ? formatFingerInstruction(expectedChar)
      : null;

  const displayUppercaseAlpha = Boolean(activeShiftKeyId || heldShiftKeyId || capsLockOn);
  const stylePalette = theme === 'dark' ? styleSpec.dark : styleSpec.light;
  const baseFeedback = theme === 'dark' ? DARK_PALETTE : LIGHT_PALETTE;
  const palette: PaletteStops = useMemo(
    () => ({
      ...baseFeedback,
      caseWall: stylePalette.caseWall,
      caseDeck: stylePalette.caseDeck,
      plate: stylePalette.plate,
      alphaSkirt: stylePalette.skirt,
      alphaFace: stylePalette.face,
      modSkirt: stylePalette.modSkirt,
      modFace: stylePalette.modFace
    }),
    [baseFeedback, stylePalette]
  );

  const gId = (name: string) => `${uid}-${name}`;

  const switches = useMemo(() => KEYBOARD_KEYS.map(def => ({
    def,
    accentFill: keyTint(board, def) ?? (def.id === 'enter' ? stylePalette.accentEnter : undefined)
  })), [board, stylePalette]);

  // Only the legend and cap on a changing switch need to update.
  const keys = switches.map(({def, accentFill}) => {
    const tap = recentTaps[def.id];
    const isTarget = activeTargetKeyId === def.id;
    const isShiftTarget = activeShiftKeyId === def.id;
    const isBackspaceTarget = showBackspacePrompt && def.id === 'backspace';
    const isCapsActive = capsLockOn && def.id === 'caps';
    const isHeldPhysical = heldKeyIds.has(def.id) || heldShiftKeyId === def.id;
    const isErrorFlash = Boolean(tap && !tap.correct);
    const isTapActuated = Boolean(tap);
    const isPointerDown = pointerKeyId === def.id;
    const isHovered = hoveredKeyId === def.id && !isPointerDown;
    const isDepressed = isHeldPhysical || isTapActuated || isPointerDown;

    const shiftLegendFocused = Boolean(
      !showBackspacePrompt && isTarget && fingerInfo?.shifted && def.shiftLabel
    );

    return {
      def, uid, tap, isTarget, isShiftTarget, isBackspaceTarget, isCapsActive,
      isErrorFlash, isDepressed, isHovered, shiftLegendFocused,
      displayUppercaseAlpha: /^[a-z]$/i.test(def.id) ? displayUppercaseAlpha : false,
      mainFocused: !showBackspacePrompt && isTarget && !fingerInfo?.shifted,
      setHoveredKeyId, setPointerKeyId, triggerKeyEffect,
      board,
      skirtDepth: styleSpec.skirtDepthPx,
      keyBorder: stylePalette.keyBorder,
      is2dFlat: styleSpec.family === '2d',
      accentFill
    };
  });

  const renderFourStopGradient = (
    name: string,
    stops: [string, string, string, string],
    isFace: boolean
  ) => (
    <linearGradient
      key={name}
      id={gId(name)}
      x1="0%"
      y1="0%"
      x2={isFace ? '26%' : '92%'}
      y2="100%"
    >
      <stop offset="0%" stopColor={stops[0]} />
      <stop offset="38%" stopColor={stops[1]} />
      <stop offset="84%" stopColor={stops[2]} />
      <stop offset="100%" stopColor={stops[3]} />
    </linearGradient>
  );

  return (
    <div
      ref={stageRef}
      className="st-kbd-stage"
      data-desk={deskTheme}
      data-kbd-style={styleSpec.id}
      data-kbd-family={styleSpec.family}
      data-profile={board.profile}
      data-legend={board.legend}
      data-kbd-fx={styleSpec.surfaceFx}
      data-kbd-custom={styleSpec.id === 'kbd_3d_studio' ? '0' : '1'}
      style={{
        ['--kbd-legend' as string]: stylePalette.legend,
        ['--kbd-mod-legend' as string]: stylePalette.modLegend,
        ['--kbd-trim' as string]: stylePalette.trim,
        ['--kbd-glow' as string]: stylePalette.glow,
        ['--kbd-travel' as string]: `${styleSpec.pressTravelPx}px`,
        ['--kbd-key-border' as string]: stylePalette.keyBorder,
        ['--kbd-case-stroke' as string]: `${styleSpec.caseStrokeWidth}px`
      }}
      aria-label={`${styleSpec.name} 键盘与十指指法引导`}
    >
      <div
        ref={shellRef}
        className={`st-kbd-svg-shell${handsVisible ? '' : ' is-compact'}`}
        style={{ aspectRatio: `${SVG_W} / ${svgH}`,
          transformOrigin: '50% 36%',
          transform: `perspective(1150px) rotateX(${board.pitch}deg) skewX(${board.skew}deg) scale(${board.skew ? .925 : .958})` }}
      >
        <svg
          className="st-kbd-svg"
          viewBox={`0 0 ${SVG_W} ${svgH}`}
          role="img"
          aria-label={caption ?? '标准 60% 美式机械键盘布局'}
        >
          <defs>
            {/* CNC Aluminum outer case & recessed switch plate gradients */}
            <linearGradient id={gId('caseWall')} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={palette.caseWall[0]} />
              <stop offset="55%" stopColor={palette.caseWall[1]} />
              <stop offset="100%" stopColor={palette.caseWall[2]} />
            </linearGradient>
            <linearGradient id={gId('caseDeck')} x1="0%" y1="0%" x2="18%" y2="100%">
              <stop offset="0%" stopColor={palette.caseDeck[0]} />
              <stop offset="50%" stopColor={palette.caseDeck[1]} />
              <stop offset="100%" stopColor={palette.caseDeck[2]} />
            </linearGradient>
            <linearGradient id={gId('plate')} x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor={palette.plate[0]} />
              <stop offset="100%" stopColor={palette.plate[1]} />
            </linearGradient>

            {/* 3D Sculpted PBT Keycap Gradients */}
            {renderFourStopGradient('alphaSkirt', palette.alphaSkirt, false)}
            {renderFourStopGradient('alphaFace', palette.alphaFace, true)}
            {renderFourStopGradient('modSkirt', palette.modSkirt, false)}
            {renderFourStopGradient('modFace', palette.modFace, true)}
            {renderFourStopGradient('activeSkirt', palette.activeSkirt, false)}
            {renderFourStopGradient('activeFace', palette.activeFace, true)}
            {renderFourStopGradient('shiftSkirt', palette.shiftSkirt, false)}
            {renderFourStopGradient('shiftFace', palette.shiftFace, true)}
            {renderFourStopGradient('errorSkirt', palette.errorSkirt, false)}
            {renderFourStopGradient('errorFace', palette.errorFace, true)}
            {renderFourStopGradient('capsSkirt', palette.capsSkirt, false)}
            {renderFourStopGradient('capsFace', palette.capsFace, true)}

            <filter id={gId('key-glow')} x="-35%" y="-35%" width="170%" height="170%">
              <feGaussianBlur stdDeviation="4.5" />
            </filter>
          </defs>

          <Deck board={board} uid={uid}/>

          {/* Sculpted 3D Mechanical Keycaps */}
          <g className="st-kbd-keys-layer">
            {keys.map((key) => <KeyPart key={key.def.id} layer="cap" {...key} displayUppercaseAlpha={false}/>)}
          </g>
        </svg>

        <BoardLight board={board} height={svgH} active={active}/>
        {handsVisible && hand3dMountReady && (
          <div className="st-hand3d-layer" aria-hidden="true">
            <Hand3DErrorBoundary onError={handle3dUnavailable}>
              <Suspense fallback={null}>
                <LazyHand3DOverlay
                  svgWidth={SVG_W}
                  svgHeight={SVG_H_WITH_HANDS}
                  activeHandOnly={activeHandOnly}
                  activeFinger={active3dFinger}
                  targetCoord={targetCoord}
                  shiftFinger={shift3dFinger}
                  shiftCoord={shiftCoord}
                  lastPressed={handLastPressed}
                  theme={theme}
                  handMaterial={handMaterial}
                  previewMaterial={previewMaterial}
                  keyCrownOffset={homeCrownOffset}
                  active={active}
                  onUnavailable={handle3dUnavailable}
                />
              </Suspense>
            </Hand3DErrorBoundary>
          </div>
        )}

        {/* Top-layer synchronized legends — stay razor-sharp in front of translucent 3D hands */}
        <svg className="st-kbd-legends" viewBox={`0 0 ${SVG_W} ${svgH}`} aria-hidden="true">
          {keys.map((key) => <KeyPart key={key.def.id} layer="legend" {...key}/>)}
        </svg>
      </div>

      {resolvedKeyEffect !== 'none' && (
        <KeyEffectCanvas
          ref={effectRef}
          effect={resolvedKeyEffect}
          theme={theme}
          intensity={vfxIntensity / 100}
          cpm={liveCpm}
          flowLevel={flowLevel}
          className="st-kbd-effect-canvas"
        />
      )}

      <div className={`st-kbd-caption${caption ? ' visible' : ''}`}>
        {caption ? (
          <>
            {showBackspacePrompt ? (
              <span className="st-kbd-caption-warn">待修正</span>
            ) : (
              fingerInfo?.shiftFinger && (
                <span className="st-kbd-caption-shift">对侧 Shift</span>
              )
            )}
            <span>{caption}</span>
          </>
        ) : (
          <span className="st-kbd-caption-muted">
            {hideTargetHint
              ? '默写模式 · 已隐藏键盘与手势提示'
              : hintMode === 'smart'
                ? '卡顿或错键时自动提示指法'
                : showHands && hand3dUnavailable
                  ? '3D 手势不可用，已切换为 3D 机械键盘引导'
                  : '指法提示已隐藏'}
          </span>
        )}
      </div>
    </div>
  );
});

// Both layers stay in their original stacking order around the 3D hands.
// Passing per-key flags lets React skip all unaffected keys during a press.
type SelectKey = React.Dispatch<React.SetStateAction<string | null>>;
const KeyPart = memo(function KeyPart({
  layer, def, uid, tap, isTarget, isShiftTarget, isBackspaceTarget, isCapsActive,
  isErrorFlash, isDepressed, isHovered, shiftLegendFocused, displayUppercaseAlpha,
  mainFocused, setHoveredKeyId, setPointerKeyId, triggerKeyEffect,
  board, skirtDepth, keyBorder, is2dFlat, accentFill
}: {
  layer: 'cap' | 'legend';
  def: KeyDef;
  uid: string;
  tap?: { correct: boolean; seq: number };
  isTarget: boolean;
  isShiftTarget: boolean;
  isBackspaceTarget: boolean;
  isCapsActive: boolean;
  isErrorFlash: boolean;
  isDepressed: boolean;
  isHovered: boolean;
  shiftLegendFocused: boolean;
  displayUppercaseAlpha: boolean;
  mainFocused: boolean;
  setHoveredKeyId: SelectKey;
  setPointerKeyId: SelectKey;
  triggerKeyEffect: (id: string, tone: KeyEffectTone) => void;
  board: Construction;
  skirtDepth: number;
  keyBorder: string;
  is2dFlat: boolean;
  accentFill?: string;
}) {
    const gId = (name: string) => `${uid}-${name}`;
    const base = KEY_RECT_MAP.get(def.id)!;
    const { inset, profile, legend } = board;
    const rect = { ...base, x: base.x + inset, y: base.y + inset, w: base.w - 2*inset, h: base.h - 2*inset };
    const classes = ['st-kbd-key'];
    if (def.isModifier) classes.push('is-mod');
    if (isBackspaceTarget) {
      classes.push('is-backspace-target');
    } else if (isErrorFlash) {
      classes.push(tap!.seq % 2 === 0 ? 'is-error-a' : 'is-error-b');
    } else if (isTarget) {
      classes.push('is-active');
    } else if (isShiftTarget) {
      classes.push('is-shift-active');
    } else if (isCapsActive) {
      classes.push('is-caps-on');
    }

    if (isDepressed) {
      classes.push('is-depressed');
    } else if (isHovered) {
      classes.push('is-hovered');
    }
    const useAccentFill = Boolean(accentFill && !isBackspaceTarget && !isErrorFlash && !isTarget && !isShiftTarget && !isCapsActive);
    if (useAccentFill) {
      const hex = accentFill!.replace('#', '');
      if (hex.length === 6) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (0.299 * r + 0.587 * g + 0.114 * b > 145) {
          classes.push('is-accent-fill');
        } else {
          classes.push('is-dark-accent');
        }
      }
    }

    // Choose 3D PBR-inspired gradient pair for skirt + dished crown face
    let skirtGrad = def.isModifier ? 'modSkirt' : 'alphaSkirt';
    let faceGrad = def.isModifier ? 'modFace' : 'alphaFace';
    let glowTone: 'ember' | 'teal' | 'crimson' | 'amber' | null = null;

    if (isBackspaceTarget || isErrorFlash) {
      skirtGrad = 'errorSkirt';
      faceGrad = 'errorFace';
      glowTone = 'crimson';
    } else if (isTarget) {
      skirtGrad = 'activeSkirt';
      faceGrad = 'activeFace';
      glowTone = 'ember';
    } else if (isShiftTarget) {
      skirtGrad = 'shiftSkirt';
      faceGrad = 'shiftFace';
      glowTone = 'teal';
    } else if (isCapsActive) {
      skirtGrad = 'capsSkirt';
      faceGrad = 'capsFace';
      glowTone = 'amber';
    } else if (isDepressed) {
      glowTone = def.id === 'shift-left' || def.id === 'shift-right' ? 'teal' : 'ember';
    }

    // Dynamic crown geometry driven by keyboard style (2D flat / chiclet membrane / mechanical / sculpted 3D)
    const insetX = is2dFlat ? 0.8 : Math.min(2.8, Math.max(1.0, skirtDepth * 0.36));
    const insetTop = is2dFlat ? 0.8 : 1.4;
    const relief = profile === 'sculpt' || profile === 'step' ? Math.abs(2 - def.row) * 1.4 : 0;
    const bottomSkirt = is2dFlat ? 1.6 : Math.max(2.0, skirtDepth + relief + 0.4);
    const fx = rect.x + insetX;
    const fy = rect.y + insetTop;
    const fw = rect.w - insetX * 2;
    const fh = rect.h - bottomSkirt;
    const faceCy = fy + fh / 2;

    const edge = outline(profile, fw, fh, def.row);
    const footprint = layer === 'cap' ? outline(profile, rect.w, rect.h, def.row) : undefined;
    const corner = legend === 'corner' && !def.isModifier;
    const twoLegends = profile === 'viaduct' || profile === 'cassette' || profile === 'visor' || profile === 'stingray';
    const textX = corner ? fx + 8 : rect.cx;
    const textY = corner ? fy + 16 : faceCy + (legend === 'front' ? 10 : def.isModifier ? 3.4 : 5.2);
    const renderedLabel = (displayUppercaseAlpha || legend === 'stencil' || legend === 'type') && isAlphaKey(def)
      ? def.label.toUpperCase() : def.label;

    return layer === 'cap' ? (
        <g
          key={def.id}
          data-switch={def.id}
          className={classes.join(' ')}
          style={{ transformOrigin: `${rect.cx}px ${rect.cy}px` }}
          onPointerEnter={() => setHoveredKeyId(def.id)}
          onPointerLeave={() => {
            setHoveredKeyId((curr) => (curr === def.id ? null : curr));
            setPointerKeyId((curr) => (curr === def.id ? null : curr));
          }}
          onPointerDown={(e) => {
            e.preventDefault();
            setPointerKeyId(def.id);
            playSwitch(def.id === ' ' ? 'Space' : def.id === 'enter' ? 'Enter' :
              def.id === 'backspace' ? 'Backspace' : def.id);
            triggerKeyEffect(
              def.id,
              def.id === 'shift-left' || def.id === 'shift-right' ? 'teal' : 'accent'
            );
          }}
          onPointerUp={() => setPointerKeyId((curr) => (curr === def.id ? null : curr))}
        >
          <rect x={base.x} y={base.y} width={base.w} height={base.h} fill="transparent"/>
          <g transform={`translate(${rect.x} ${rect.y})`}>
            {!is2dFlat && <path d={footprint} transform="translate(0 3)" className="st-key-base"/>}
            {glowTone && <path d={footprint} filter={`url(#${gId('key-glow')})`}
              className={`st-key-glow tone-${glowTone}${isDepressed ? ' is-lit' : ''}`}/>}
            <g className="st-key-plunger">
              {!is2dFlat && <path d={footprint} fill={`url(#${gId(skirtGrad)})`} className="st-key-skirt"/>}
              <g transform={`translate(${insetX} ${insetTop})`} color={keyBorder}>
                <path d={edge} className="st-key-face"
                  fill={useAccentFill ? accentFill : `url(#${gId(faceGrad)})`}
                  style={{stroke: keyBorder}} strokeOpacity={is2dFlat ? .98 : .68}/>
                {!isTarget && !isErrorFlash && !isBackspaceTarget && !def.shiftLabel &&
                  <KeyFinish board={board} w={fw} h={fh} edge={edge}/>}
              </g>
            </g>
          </g>
        </g>
      ) : (
        <g
          key={def.id}
          className={classes.join(' ')}
          style={{ transformOrigin: `${rect.cx}px ${rect.cy}px` }}
        >
          <g className="st-key-plunger">
            {def.shiftLabel ? (
              <>
                <text
                  x={rect.cx}
                  y={fy + fh*(twoLegends ? .36 : profile==='jellycat' || profile==='bowtie' ? .46 : .40)}
                  textAnchor="middle"
                  className={`st-kbd-legend-sub${shiftLegendFocused ? ' focused' : ''}`}
                >
                  {def.shiftLabel}
                </text>
                <text
                  x={rect.cx}
                  y={fy + fh*(twoLegends ? .71 : .80)}
                  textAnchor="middle"
                  className={`st-kbd-legend-main${
                    mainFocused ? ' focused' : ''
                  }`}
                >
                  {def.label}
                </text>
              </>
            ) : (
              <text
                x={textX}
                y={textY}
                textAnchor={corner ? 'start' : 'middle'}
                className={def.isModifier ? 'st-kbd-legend-mod' : 'st-kbd-legend-alpha'}
              >
                {renderedLabel}
              </text>
            )}

            {def.homeBump && (
              <rect
                x={rect.cx - 6}
                y={fy + fh - 4.6}
                width={12}
                height={1.9}
                rx={0.95}
                className={`st-kbd-home-bump${def.id === 'f' ? ' is-left-home' : ' is-right-home'}`}
              />
            )}
          </g>
        </g>
    );
});

// One static silhouette for the entire board. Only the light behind it moves.
// Match the physical switch footprints without animating each SVG key.
const BoardLight = memo(function BoardLight({board,height,active}:{
  board:Construction; height:number; active:boolean
}){
  const {lights}=useVisuals();
  const enabled=active && lights!=='off';
  const ref=useDecoration<HTMLDivElement>(enabled);
  const mask=useMemo(()=>{
    if (!enabled) return '';
    const i=board.inset;
    const paths=KEYBOARD_KEYS.map(def=>{
      const key=KEY_RECT_MAP.get(def.id)!;
      const d=outline(board.profile,key.w-i*2,key.h-i*2,def.row);
      return '<path transform="translate('+(key.x+i)+' '+(key.y+i)+')" d="'+d+'"/>';
    }).join('');
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="760" height="250" viewBox="0 0 760 250" preserveAspectRatio="none">'+
      '<g stroke="white" stroke-linejoin="round" fill="none"><g stroke-width="2.6">'+paths+'</g>'+
      '<g opacity=".18" stroke-width="6">'+paths+'</g><path stroke-width="3.5" d="M30 246H730"/></g></svg>';
    return 'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")';
  },[board,enabled]);
  if(!enabled) return null;
  return <div ref={ref} className={'deck-light light-'+lights} aria-hidden="true"
    style={{height:(250/height*100)+'%',maskImage:mask,
      ['--led-a' as string]:board.accent,['--led-b' as string]:board.second}}><i/></div>;
});
