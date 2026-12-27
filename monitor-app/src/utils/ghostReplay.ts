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

export function loadGhostStore(): Record<string, GhostEntry> {
  try {
    if (typeof localStorage === 'undefined') {
      return {};
    }
    const raw = localStorage.getItem(GHOST_STORAGE_KEY);
    if (!raw) {
      return {};
    }
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, GhostEntry>;
  } catch {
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
    localStorage.setItem(GHOST_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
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
  const cleanTimestamps = timestamps.map((t, i) => {
    const val = Number.isFinite(t) && t >= 0 ? Math.round(t) : 0;
    return i === 0 ? 0 : val;
  });
  const key = buildGhostKey(bankId, targetText);
  const store = loadGhostStore();
  const existing = store[key];
  if (existing && existing.totalMs > 0 && existing.totalMs <= totalMs) {
    return false;
  }
  store[key] = {
    key,
    bankId,
    targetLength: targetText.length,
    timestamps: cleanTimestamps,
    totalMs: Math.round(totalMs),
    cpm: Number.isFinite(cpm) ? Math.round(cpm * 10) / 10 : 0,
    savedAt: nowMs
  };
  persistGhostStore(store);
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
 * Finds the slowest contiguous segment (4-6 characters) from a completed line's
 * cumulative per-character timestamps so the summary can highlight where time was lost.
 */
export function findSlowestSegment(
  targetText: string,
  timestamps: ReadonlyArray<number>
): SlowestSegment | null {
  if (!targetText || timestamps.length !== targetText.length || targetText.length < 2) {
    return null;
  }
  const winLen = Math.min(6, Math.max(2, Math.min(4, targetText.length)));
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
