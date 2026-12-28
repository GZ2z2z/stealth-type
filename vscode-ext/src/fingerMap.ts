export type FingerCode =
  | '左1' | '左2' | '左3' | '左4' | '左5'
  | '右1' | '右2' | '右3' | '右4' | '右5';

export interface FingerInfo {
  finger: FingerCode;
  shiftFinger: FingerCode | null;
  label: string;
  baseKey: string;
  direction: string;
}

// 10-finger left-to-right numbering matching user specification:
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

function getBaseKeyAndShift(ch: string): { baseKey: string; shifted: boolean } {
  if (ch.length === 1 && ch >= 'A' && ch <= 'Z') {
    return { baseKey: ch.toLowerCase(), shifted: true };
  }
  if (Object.prototype.hasOwnProperty.call(SHIFTED_TO_BASE, ch)) {
    return { baseKey: SHIFTED_TO_BASE[ch], shifted: true };
  }
  return { baseKey: ch, shifted: false };
}

// Relative reach direction from home row (a s d f j k l ;)
const BASE_KEY_DIRECTION: Record<string, string> = {
  // Home row anchors — no reach needed
  'a': '', 's': '', 'd': '', 'f': '', 'j': '', 'k': '', 'l': '', ';': '', ' ': '',
  // Same-row sideways
  'g': '→', 'h': '←', "'": '→',
  // Upper row (+1)
  'q': '↑', 'w': '↑', 'e': '↑', 'r': '↑', 't': '↗',
  'y': '↖', 'u': '↑', 'i': '↑', 'o': '↑', 'p': '↑',
  '[': '↗', ']': '↗2', '\\': '↗3',
  // Lower row (-1)
  'z': '↓', 'x': '↓', 'c': '↓', 'v': '↓', 'b': '↘',
  'n': '↙', 'm': '↓', ',': '↓', '.': '↓', '/': '↓',
  // Number / top row (+2)
  '`': '↖2', '1': '↑2', '2': '↑2', '3': '↑2', '4': '↑2', '5': '↗2',
  '6': '↖2', '7': '↑2', '8': '↑2', '9': '↑2', '0': '↑2',
  '-': '↑2→', '=': '↑2→2'
};

export function getBaseFinger(ch: string): FingerCode {
  let baseKey = ch;
  if (ch.length === 1 && ch >= 'A' && ch <= 'Z') {
    baseKey = ch.toLowerCase();
  } else if (Object.prototype.hasOwnProperty.call(SHIFTED_TO_BASE, ch)) {
    baseKey = SHIFTED_TO_BASE[ch];
  }
  return Object.prototype.hasOwnProperty.call(BASE_KEY_FINGER, baseKey)
    ? BASE_KEY_FINGER[baseKey]
    : '右5';
}

export function getFingerInfo(ch: string): FingerInfo {
  const { baseKey, shifted } = getBaseKeyAndShift(ch);
  const finger: FingerCode = Object.prototype.hasOwnProperty.call(BASE_KEY_FINGER, baseKey)
    ? BASE_KEY_FINGER[baseKey]
    : '右5';
  const direction = Object.prototype.hasOwnProperty.call(BASE_KEY_DIRECTION, baseKey)
    ? BASE_KEY_DIRECTION[baseKey]
    : '';
  if (!shifted) {
    return { finger, shiftFinger: null, label: finger, baseKey, direction };
  }
  const shiftFinger: FingerCode = finger.startsWith('左') ? '右5' : '左1';
  return {
    finger,
    shiftFinger,
    label: `${shiftFinger}+${finger}`,
    baseKey,
    direction
  };
}

export function isPossibleShiftMiss(expected: string, actual: string): boolean {
  if (!expected || !actual || expected === actual) {
    return false;
  }
  const exp = getBaseKeyAndShift(expected);
  return exp.shifted && actual === exp.baseKey;
}
