export const GHOST_STORAGE_KEY = 'stealthtype.ghost.v1';
export const GHOST_MAX_ENTRIES = 120;

export interface GhostEntry {
  key: string;
  bankId: string;
  targetLength: number;
  /** Cumulative active elapsed ms at each character index (0..targetLength-1). */
  timestamps: number[];
  totalMs: number;
  cpm: number;
  savedAt: number;
}

export interface SlowestSegment {
  text: string;
  startIdx: number;
  endIdx: number;
  durationMs: number;
}

export function simpleHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

export function buildGhostKey(bankId: string, targetText: string): string {
  return `${bankId}:${simpleHash(targetText)}`;
}

let cachedRaw: string | null | undefined;
let cachedStore: Record<string, GhostEntry> = {};

function normalizeTimestamps(timestamps: ReadonlyArray<number>): number[] {
  let prev = 0;
  return timestamps.map((t, i) => {
    if (i === 0) {
      prev = 0;
      return 0;
    }
    const val = Number.isFinite(t) && t >= 0 ? Math.round(t) : prev;
    prev = Math.max(prev, val);
    return prev;
  });
}

function isMonotonicTimestamps(timestamps: ReadonlyArray<number>): boolean {
  if (timestamps.length === 0) {
    return true;
  }
  if (timestamps[0] !== 0) {
    return false;
  }
  let prev = 0;
  for (let i = 1; i < timestamps.length; i += 1) {
    const val = timestamps[i];
    if (!Number.isFinite(val) || val < prev) {
      return false;
    }
    prev = val;
  }
  return true;
}

export function loadGhostStore(): Record<string, GhostEntry> {
  try {
    if (typeof localStorage === 'undefined') {
      cachedRaw = undefined;
      cachedStore = {};
      return {};
    }
    const raw = localStorage.getItem(GHOST_STORAGE_KEY);
    if (!raw) {
      cachedRaw = raw;
      cachedStore = {};
      return {};
    }
    if (raw === cachedRaw) {
      return cachedStore;
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      cachedRaw = raw;
      cachedStore = {};
      return {};
    }
    cachedRaw = raw;
    cachedStore = parsed as Record<string, GhostEntry>;
    return cachedStore;
  } catch {
    cachedRaw = undefined;
    cachedStore = {};
    return {};
  }
}

function persistGhostStore(store: Record<string, GhostEntry>): void {
  try {
    if (typeof localStorage === 'undefined') {
      return;
    }
    const entries = Object.values(store)
      .filter((e): e is GhostEntry => Boolean(e && typeof e.key === 'string' && Array.isArray(e.timestamps)))
      .sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0))
      .slice(0, GHOST_MAX_ENTRIES);
    const trimmed: Record<string, GhostEntry> = {};
    for (const entry of entries) {
      trimmed[entry.key] = entry;
    }
    const serialized = JSON.stringify(trimmed);
    localStorage.setItem(GHOST_STORAGE_KEY, serialized);
    cachedRaw = serialized;
    cachedStore = trimmed;
  } catch {
    cachedRaw = undefined;
    cachedStore = {};
    // Ignore storage quota or private browsing errors
  }
}

export function getGhostEntry(bankId: string, targetText: string): GhostEntry | null {
  if (!bankId || !targetText) {
    return null;
  }
  const store = loadGhostStore();
  const key = buildGhostKey(bankId, targetText);
  const entry = store[key];
  if (!entry || !Array.isArray(entry.timestamps) || entry.timestamps.length !== targetText.length) {
    return null;
  }
  if (!isMonotonicTimestamps(entry.timestamps)) {
    return {
      ...entry,
      timestamps: normalizeTimestamps(entry.timestamps)
    };
  }
  return entry;
}

/**
 * Saves the fastest clean run for `bankId + ':' + simpleHash(targetText)`.
 * Returns true if the stored ghost record was created or improved.
 */
export function saveGhostEntry(
  bankId: string,
  targetText: string,
  timestamps: ReadonlyArray<number>,
  totalMs: number,
  cpm: number,
  nowMs = Date.now()
): boolean {
  if (
    !bankId ||
    !targetText ||
    targetText.length < 2 ||
    timestamps.length !== targetText.length ||
    !Number.isFinite(totalMs) ||
    totalMs <= 0
  ) {
    return false;
  }
  const cleanTimestamps = normalizeTimestamps(timestamps);
  const clampedTotalMs = Math.max(1, Math.round(totalMs));
  const key = buildGhostKey(bankId, targetText);
  const store = loadGhostStore();
  const existing = store[key];
  if (existing && existing.totalMs > 0 && existing.totalMs <= clampedTotalMs) {
    return false;
  }
  const nextStore: Record<string, GhostEntry> = {
    ...store,
    [key]: {
      key,
      bankId,
      targetLength: targetText.length,
      timestamps: cleanTimestamps,
      totalMs: clampedTotalMs,
      cpm: Number.isFinite(cpm) ? Math.round(cpm * 10) / 10 : 0,
      savedAt: nowMs
    }
  };
  persistGhostStore(nextStore);
  return true;
}

/**
 * Returns the recorded ghost character index at `elapsedMs` using exact
 * historical per-character timestamps (no constant-speed interpolation).
 */
export function getGhostCharIndex(entry: GhostEntry, elapsedMs: number): number {
  const ts = entry.timestamps;
  if (ts.length === 0 || elapsedMs <= 0) {
    return 0;
  }
  let lo = 0;
  let hi = ts.length - 1;
  let best = 0;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (ts[mid] <= elapsedMs) {
      best = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best;
}

/**
 * Finds the slowest contiguous segment (2-4 characters) from a completed line's
 * cumulative per-character timestamps so the summary can highlight where time was lost.
 */
export function findSlowestSegment(
  targetText: string,
  timestamps: ReadonlyArray<number>
): SlowestSegment | null {
  if (!targetText || timestamps.length !== targetText.length || targetText.length < 2) {
    return null;
  }
  const winLen = Math.max(2, Math.min(4, targetText.length));
  let best: SlowestSegment | null = null;
  for (let start = 0; start <= targetText.length - winLen; start += 1) {
    const end = start + winLen - 1;
    const durationMs = Math.max(0, Math.round(timestamps[end] - timestamps[start]));
    if (!best || durationMs > best.durationMs) {
      best = {
        text: targetText.slice(start, end + 1),
        startIdx: start,
        endIdx: end,
        durationMs
      };
    }
  }
  return best && best.durationMs > 0 ? best : null;
}
