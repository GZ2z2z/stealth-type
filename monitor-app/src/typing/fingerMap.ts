import type { FingerCode } from '../types';
export type { FingerCode };

export interface FingerInfo {
  finger: FingerCode;
  shiftFinger: FingerCode | null;
  label: string;
  baseKey: string;
  direction: string;
  shifted: boolean;
  /** False for control / non-ASCII characters not present on a standard US ANSI keyboard. */
  known: boolean;
}

export interface KeyDef {
  /** Logical key id used for lookups (lowercase base char or special name like 'shift-left'). */
  id: string;
  /** Row index 0..4 (0 = number row, 4 = bottom modifier/space row). */
  row: 0 | 1 | 2 | 3 | 4;
  /** Horizontal start offset in ANSI key units (total row width = 15). */
  x: number;
  /** Key width in ANSI key units. */
  w: number;
  /** Primary bottom / center legend. */
  label: string;
  /** Optional shifted top legend for dual-legend keys. */
  shiftLabel?: string;
  /** Owning finger for standard 10-finger touch typing. */
  finger: FingerCode;
  /** Whether this is a non-character modifier / action key. */
  isModifier?: boolean;
  /** Whether key has a tactile home-row homing bump (F, J). */
  homeBump?: boolean;
  /** Optional alignment hint for modifier legends. */
  align?: 'left' | 'right' | 'center';
}

export const KEYBOARD_TOTAL_UNITS = 15;

// 10-finger left-to-right numbering matching StealthType repo convention:
// Left:  左1=小指, 左2=无名指, 左3=中指, 左4=食指, 左5=拇指
// Right: 右1=拇指, 右2=食指, 右3=中指, 右4=无名指, 右5=小指
const BASE_KEY_FINGER: Record<string, FingerCode> = {
  // Left pinky (左1)
  '`': '左1', '1': '左1', 'q': '左1', 'a': '左1', 'z': '左1',
  // Left ring (左2)
  '2': '左2', 'w': '左2', 's': '左2', 'x': '左2',
  // Left middle (左3)
  '3': '左3', 'e': '左3', 'd': '左3', 'c': '左3',
  // Left index (左4)
  '4': '左4', '5': '左4', 'r': '左4', 't': '左4',
  'f': '左4', 'g': '左4', 'v': '左4', 'b': '左4',
  // Right thumb default for Space (右1)
  ' ': '右1',
  // Right index (右2)
  '6': '右2', '7': '右2', 'y': '右2', 'u': '右2',
  'h': '右2', 'j': '右2', 'n': '右2', 'm': '右2',
  // Right middle (右3)
  '8': '右3', 'i': '右3', 'k': '右3', ',': '右3',
  // Right ring (右4)
  '9': '右4', 'o': '右4', 'l': '右4', '.': '右4',
  // Right pinky (右5)
  '0': '右5', '-': '右5', '=': '右5', 'p': '右5',
  '[': '右5', ']': '右5', '\\': '右5', ';': '右5',
  "'": '右5', '/': '右5'
};

const SHIFTED_TO_BASE: Record<string, string> = {
  '~': '`', '!': '1', '@': '2', '#': '3', '$': '4', '%': '5',
  '^': '6', '&': '7', '*': '8', '(': '9', ')': '0', '_': '-', '+': '=',
  '{': '[', '}': ']', '|': '\\', ':': ';', '"': "'", '<': ',', '>': '.', '?': '/'
};

export const ALL_FINGERS: readonly FingerCode[] = [
  '左1', '左2', '左3', '左4', '左5',
  '右1', '右2', '右3', '右4', '右5'
];

export const FINGER_NAMES: Record<FingerCode, string> = {
  '左1': '左手小指',
  '左2': '左手无名指',
  '左3': '左手中指',
  '左4': '左手食指',
  '左5': '左手拇指',
  '右1': '右手拇指',
  '右2': '右手食指',
  '右3': '右手中指',
  '右4': '右手无名指',
  '右5': '右手小指'
};

// Relative reach direction from home row (a s d f j k l ;)
const BASE_KEY_DIRECTION: Record<string, string> = {
  'a': '', 's': '', 'd': '', 'f': '', 'j': '', 'k': '', 'l': '', ';': '', ' ': '',
  'g': '→', 'h': '←', "'": '→',
  'q': '↑', 'w': '↑', 'e': '↑', 'r': '↑', 't': '↗',
  'y': '↖', 'u': '↑', 'i': '↑', 'o': '↑', 'p': '↑',
  '[': '↗', ']': '↗2', '\\': '↗3',
  'z': '↓', 'x': '↓', 'c': '↓', 'v': '↓', 'b': '↘',
  'n': '↙', 'm': '↓', ',': '↓', '.': '↓', '/': '↓',
  '`': '↖2', '1': '↑2', '2': '↑2', '3': '↑2', '4': '↑2', '5': '↗2',
  '6': '↖2', '7': '↑2', '8': '↑2', '9': '↑2', '0': '↑2',
  '-': '↑2→', '=': '↑2→2'
};

export const KEYBOARD_KEYS: readonly KeyDef[] = [
  // Row 0: 13 * 1 + 2 = 15
  { id: '`', row: 0, x: 0, w: 1, label: '`', shiftLabel: '~', finger: '左1' },
  { id: '1', row: 0, x: 1, w: 1, label: '1', shiftLabel: '!', finger: '左1' },
  { id: '2', row: 0, x: 2, w: 1, label: '2', shiftLabel: '@', finger: '左2' },
  { id: '3', row: 0, x: 3, w: 1, label: '3', shiftLabel: '#', finger: '左3' },
  { id: '4', row: 0, x: 4, w: 1, label: '4', shiftLabel: '$', finger: '左4' },
  { id: '5', row: 0, x: 5, w: 1, label: '5', shiftLabel: '%', finger: '左4' },
  { id: '6', row: 0, x: 6, w: 1, label: '6', shiftLabel: '^', finger: '右2' },
  { id: '7', row: 0, x: 7, w: 1, label: '7', shiftLabel: '&', finger: '右2' },
  { id: '8', row: 0, x: 8, w: 1, label: '8', shiftLabel: '*', finger: '右3' },
  { id: '9', row: 0, x: 9, w: 1, label: '9', shiftLabel: '(', finger: '右4' },
  { id: '0', row: 0, x: 10, w: 1, label: '0', shiftLabel: ')', finger: '右5' },
  { id: '-', row: 0, x: 11, w: 1, label: '-', shiftLabel: '_', finger: '右5' },
  { id: '=', row: 0, x: 12, w: 1, label: '=', shiftLabel: '+', finger: '右5' },
  { id: 'backspace', row: 0, x: 13, w: 2, label: 'backspace', finger: '右5', isModifier: true, align: 'right' },

  // Row 1: 1.5 + 10 + 1 + 1 + 1.5 = 15
  { id: 'tab', row: 1, x: 0, w: 1.5, label: 'tab', finger: '左1', isModifier: true, align: 'left' },
  { id: 'q', row: 1, x: 1.5, w: 1, label: 'q', finger: '左1' },
  { id: 'w', row: 1, x: 2.5, w: 1, label: 'w', finger: '左2' },
  { id: 'e', row: 1, x: 3.5, w: 1, label: 'e', finger: '左3' },
  { id: 'r', row: 1, x: 4.5, w: 1, label: 'r', finger: '左4' },
  { id: 't', row: 1, x: 5.5, w: 1, label: 't', finger: '左4' },
  { id: 'y', row: 1, x: 6.5, w: 1, label: 'y', finger: '右2' },
  { id: 'u', row: 1, x: 7.5, w: 1, label: 'u', finger: '右2' },
  { id: 'i', row: 1, x: 8.5, w: 1, label: 'i', finger: '右3' },
  { id: 'o', row: 1, x: 9.5, w: 1, label: 'o', finger: '右4' },
  { id: 'p', row: 1, x: 10.5, w: 1, label: 'p', finger: '右5' },
  { id: '[', row: 1, x: 11.5, w: 1, label: '[', shiftLabel: '{', finger: '右5' },
  { id: ']', row: 1, x: 12.5, w: 1, label: ']', shiftLabel: '}', finger: '右5' },
  { id: '\\', row: 1, x: 13.5, w: 1.5, label: '\\', shiftLabel: '|', finger: '右5' },

  // Row 2: 1.75 + 11 + 2.25 = 15
  { id: 'caps', row: 2, x: 0, w: 1.75, label: 'caps lock', finger: '左1', isModifier: true, align: 'left' },
  { id: 'a', row: 2, x: 1.75, w: 1, label: 'a', finger: '左1' },
  { id: 's', row: 2, x: 2.75, w: 1, label: 's', finger: '左2' },
  { id: 'd', row: 2, x: 3.75, w: 1, label: 'd', finger: '左3' },
  { id: 'f', row: 2, x: 4.75, w: 1, label: 'f', finger: '左4', homeBump: true },
  { id: 'g', row: 2, x: 5.75, w: 1, label: 'g', finger: '左4' },
  { id: 'h', row: 2, x: 6.75, w: 1, label: 'h', finger: '右2' },
  { id: 'j', row: 2, x: 7.75, w: 1, label: 'j', finger: '右2', homeBump: true },
  { id: 'k', row: 2, x: 8.75, w: 1, label: 'k', finger: '右3' },
  { id: 'l', row: 2, x: 9.75, w: 1, label: 'l', finger: '右4' },
  { id: ';', row: 2, x: 10.75, w: 1, label: ';', shiftLabel: ':', finger: '右5' },
  { id: "'", row: 2, x: 11.75, w: 1, label: "'", shiftLabel: '"', finger: '右5' },
  { id: 'enter', row: 2, x: 12.75, w: 2.25, label: 'enter', finger: '右5', isModifier: true, align: 'right' },

  // Row 3: 2.25 + 10 + 2.75 = 15
  { id: 'shift-left', row: 3, x: 0, w: 2.25, label: '⇧ shift', finger: '左1', isModifier: true, align: 'left' },
  { id: 'z', row: 3, x: 2.25, w: 1, label: 'z', finger: '左1' },
  { id: 'x', row: 3, x: 3.25, w: 1, label: 'x', finger: '左2' },
  { id: 'c', row: 3, x: 4.25, w: 1, label: 'c', finger: '左3' },
  { id: 'v', row: 3, x: 5.25, w: 1, label: 'v', finger: '左4' },
  { id: 'b', row: 3, x: 6.25, w: 1, label: 'b', finger: '左4' },
  { id: 'n', row: 3, x: 7.25, w: 1, label: 'n', finger: '右2' },
  { id: 'm', row: 3, x: 8.25, w: 1, label: 'm', finger: '右2' },
  { id: ',', row: 3, x: 9.25, w: 1, label: ',', shiftLabel: '<', finger: '右3' },
  { id: '.', row: 3, x: 10.25, w: 1, label: '.', shiftLabel: '>', finger: '右4' },
  { id: '/', row: 3, x: 11.25, w: 1, label: '/', shiftLabel: '?', finger: '右5' },
  { id: 'shift-right', row: 3, x: 12.25, w: 2.75, label: 'shift ⇧', finger: '右5', isModifier: true, align: 'right' },

  // Row 4: Standard 60% ANSI — 1.25*3 + 6.25 + 1.25*4 = 15
  { id: 'ctrl-left', row: 4, x: 0, w: 1.25, label: 'ctrl', finger: '左1', isModifier: true, align: 'left' },
  { id: 'meta-left', row: 4, x: 1.25, w: 1.25, label: 'win', finger: '左5', isModifier: true, align: 'center' },
  { id: 'alt-left', row: 4, x: 2.5, w: 1.25, label: 'alt', finger: '左5', isModifier: true, align: 'center' },
  { id: ' ', row: 4, x: 3.75, w: 6.25, label: 'space', finger: '右1', isModifier: true, align: 'center' },
  { id: 'alt-right', row: 4, x: 10.0, w: 1.25, label: 'alt', finger: '右1', isModifier: true, align: 'center' },
  { id: 'fn-right', row: 4, x: 11.25, w: 1.25, label: 'fn', finger: '右5', isModifier: true, align: 'center' },
  { id: 'menu-right', row: 4, x: 12.5, w: 1.25, label: 'menu', finger: '右5', isModifier: true, align: 'center' },
  { id: 'ctrl-right', row: 4, x: 13.75, w: 1.25, label: 'ctrl', finger: '右5', isModifier: true, align: 'right' }
];

const KEY_BY_ID = new Map<string, KeyDef>(KEYBOARD_KEYS.map((k) => [k.id, k]));

const CODE_TO_KEY_ID: Record<string, string> = {
  ShiftLeft: 'shift-left',
  ShiftRight: 'shift-right',
  ControlLeft: 'ctrl-left',
  ControlRight: 'ctrl-right',
  AltLeft: 'alt-left',
  AltRight: 'alt-right',
  MetaLeft: 'meta-left',
  OSLeft: 'meta-left',
  MetaRight: 'fn-right',
  OSRight: 'fn-right',
  ContextMenu: 'menu-right',
  Backspace: 'backspace',
  Enter: 'enter',
  Tab: 'tab',
  CapsLock: 'caps',
  Space: ' '
};

const PHYSICAL_CODE_TO_KEY_ID: Record<string, string> = {
  Backquote: '`',
  Digit1: '1',
  Digit2: '2',
  Digit3: '3',
  Digit4: '4',
  Digit5: '5',
  Digit6: '6',
  Digit7: '7',
  Digit8: '8',
  Digit9: '9',
  Digit0: '0',
  Minus: '-',
  Equal: '=',
  KeyQ: 'q',
  KeyW: 'w',
  KeyE: 'e',
  KeyR: 'r',
  KeyT: 't',
  KeyY: 'y',
  KeyU: 'u',
  KeyI: 'i',
  KeyO: 'o',
  KeyP: 'p',
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  KeyA: 'a',
  KeyS: 's',
  KeyD: 'd',
  KeyF: 'f',
  KeyG: 'g',
  KeyH: 'h',
  KeyJ: 'j',
  KeyK: 'k',
  KeyL: 'l',
  Semicolon: ';',
  Quote: "'",
  KeyZ: 'z',
  KeyX: 'x',
  KeyC: 'c',
  KeyV: 'v',
  KeyB: 'b',
  KeyN: 'n',
  KeyM: 'm',
  Comma: ',',
  Period: '.',
  Slash: '/'
};

export function getBaseKeyAndShift(ch: string): { baseKey: string; shifted: boolean } {
  if (ch.length === 1 && ch >= 'A' && ch <= 'Z') {
    return { baseKey: ch.toLowerCase(), shifted: true };
  }
  if (Object.prototype.hasOwnProperty.call(SHIFTED_TO_BASE, ch)) {
    return { baseKey: SHIFTED_TO_BASE[ch], shifted: true };
  }
  return { baseKey: ch, shifted: false };
}

export function isKnownKeyChar(ch: string): boolean {
  if (ch.length !== 1) return false;
  const { baseKey } = getBaseKeyAndShift(ch);
  return Object.prototype.hasOwnProperty.call(BASE_KEY_FINGER, baseKey);
}

export function getFingerInfo(ch: string): FingerInfo {
  const { baseKey, shifted } = getBaseKeyAndShift(ch);
  const known = ch.length === 1 && Object.prototype.hasOwnProperty.call(BASE_KEY_FINGER, baseKey);
  if (!known) {
    return {
      finger: '右5',
      shiftFinger: null,
      label: '',
      baseKey: '',
      direction: '',
      shifted: false,
      known: false
    };
  }
  const finger: FingerCode = BASE_KEY_FINGER[baseKey];
  const direction = BASE_KEY_DIRECTION[baseKey] ?? '';
  if (!shifted) {
    return { finger, shiftFinger: null, label: finger, baseKey, direction, shifted: false, known: true };
  }
  const shiftFinger: FingerCode = finger.startsWith('左') ? '右5' : '左1';
  return {
    finger,
    shiftFinger,
    label: `${shiftFinger}+${finger}`,
    baseKey,
    direction,
    shifted: true,
    known: true
  };
}

export function isPossibleShiftMiss(expected: string, actual: string): boolean {
  if (!expected || !actual || expected === actual) {
    return false;
  }
  const exp = getBaseKeyAndShift(expected);
  return exp.shifted && actual === exp.baseKey;
}

export function isOverShiftError(expected: string, actual: string): boolean {
  if (!expected || !actual || expected === actual) {
    return false;
  }
  const exp = getBaseKeyAndShift(expected);
  const act = getBaseKeyAndShift(actual);
  return !exp.shifted && act.shifted && exp.baseKey === act.baseKey;
}

/**
 * Checks whether the physical Shift key held by the user violates standard
 * opposite-hand Shift alternation for the expected shifted character.
 */
export function isWrongHandShift(
  expectedChar: string,
  heldShiftId: 'shift-left' | 'shift-right' | null
): { wrong: boolean; expectedShiftFinger: FingerCode | null } {
  if (!heldShiftId || expectedChar.length !== 1) {
    return { wrong: false, expectedShiftFinger: null };
  }
  const info = getFingerInfo(expectedChar);
  if (!info.known || !info.shiftFinger) {
    return { wrong: false, expectedShiftFinger: null };
  }
  const expectedShiftId = info.shiftFinger === '左1' ? 'shift-left' : 'shift-right';
  return {
    wrong: heldShiftId !== expectedShiftId,
    expectedShiftFinger: info.shiftFinger
  };
}

export function getKeyDef(keyId: string): KeyDef | undefined {
  return KEY_BY_ID.get(keyId);
}

export function resolvePressedKeyId(rawKey: string, code?: string): string | null {
  if (code && Object.prototype.hasOwnProperty.call(CODE_TO_KEY_ID, code)) {
    return CODE_TO_KEY_ID[code];
  }
  if (rawKey === ' ') return ' ';
  if (rawKey) {
    const lower = rawKey.toLowerCase();
    if (lower === 'backspace') return 'backspace';
    if (lower === 'enter') return 'enter';
    if (lower === 'tab') return 'tab';
    if (lower === 'capslock') return 'caps';
    if (lower === 'shift') return 'shift-left';
    if (lower === 'control') return 'ctrl-left';
    if (lower === 'alt') return 'alt-left';
    if (lower === 'meta' || lower === 'os') return 'meta-left';
    if (lower === 'contextmenu') return 'menu-right';
    if (rawKey.length === 1) {
      const { baseKey } = getBaseKeyAndShift(rawKey);
      if (KEY_BY_ID.has(baseKey)) {
        return baseKey;
      }
    }
    if (KEY_BY_ID.has(lower)) {
      return lower;
    }
  }
  if (code && Object.prototype.hasOwnProperty.call(PHYSICAL_CODE_TO_KEY_ID, code)) {
    return PHYSICAL_CODE_TO_KEY_ID[code];
  }
  return null;
}

/**
 * Returns every keycap id associated with a keyup event so physical release never
 * leaves a 3D keycap stuck down when Shift, CapsLock, or IME changes mid-press.
 */
export function resolveReleaseKeyIds(rawKey: string, code?: string): string[] {
  const out = new Set<string>();
  const primary = resolvePressedKeyId(rawKey, code);
  if (primary) {
    out.add(primary);
  }
  if (code) {
    if (Object.prototype.hasOwnProperty.call(CODE_TO_KEY_ID, code)) {
      out.add(CODE_TO_KEY_ID[code]);
    }
    if (Object.prototype.hasOwnProperty.call(PHYSICAL_CODE_TO_KEY_ID, code)) {
      out.add(PHYSICAL_CODE_TO_KEY_ID[code]);
    }
  }
  return Array.from(out);
}

export function getKeyCenterUnits(keyId: string): { row: number; x: number; w: number; cx: number } | null {
  const def = KEY_BY_ID.get(keyId);
  if (!def) return null;
  return {
    row: def.row,
    x: def.x,
    w: def.w,
    cx: def.x + def.w / 2
  };
}

export function formatFingerInstruction(ch: string): string {
  const info = getFingerInfo(ch);
  if (!info.known) {
    return '';
  }
  const displayKey = ch === ' ' ? '空格' : ch;
  const dirPart = info.direction ? ` (${info.direction})` : '';
  if (info.shiftFinger) {
    return `${FINGER_NAMES[info.shiftFinger]} Shift + ${FINGER_NAMES[info.finger]}${dirPart} · ${info.label}${info.direction} · ${displayKey}`;
  }
  return `${FINGER_NAMES[info.finger]} · ${info.finger}${dirPart} · ${displayKey}`;
}
