import type { AdaptiveCoachPlan, WordbankMeta } from '../types';
import { hashLineKey } from './adaptiveItems';
import {
  DEFAULT_ADAPTIVE_CONFIG,
  canonicalConfusionKey,
  isValidRegularBankId,
  parseConfusionRequest,
  planAdaptiveRound,
  type AdaptiveDirection,
  type AdaptivePlanMode,
  type AdaptiveRecentRecord,
  type AdaptiveRole,
  type AdaptiveSlot
} from './adaptiveRotation';

export const ADAPTIVE_ROTATION_STORAGE_KEY = 'stealthtype.adaptiveRotation.v1';

const VALID_ROLES = new Set<string>([
  'focus',
  'application',
  'review',
  'explore',
  'probe',
  'balanced'
]);

const VALID_DIRECTIONS = new Set<string>([
  'warmup',
  'confusion',
  'blast',
  'transfer'
]);

const VALID_OUTCOMES = new Set<string>(['completed', 'skipped']);
const SAFE_REGULAR_BANK_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;

const MAX_SLOTS = 10;
const MAX_RECENT_RECORDS = 48;
const MAX_RECENT_LINE_KEYS = DEFAULT_ADAPTIVE_CONFIG.maxRecentLineKeys;
const MAX_STATIC_OFFSETS = DEFAULT_ADAPTIVE_CONFIG.maxStaticOffsets;

export interface RotationSnapshot {
  version: 1;
  roundNo: number;
  slots: AdaptiveSlot[];
  nextIndex: number;
  recent: AdaptiveRecentRecord[];
  recentLineKeys: string[];
  staticNextOffset: Record<string, number>;
  updatedAt: number;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function createDefaultStorageAdapter(): StorageAdapter {
  return {
    getItem(key: string): string | null {
      try {
        if (typeof localStorage === 'undefined') return null;
        return localStorage.getItem(key);
      } catch {
        return null;
      }
    },
    setItem(key: string, value: string): void {
      if (typeof localStorage === 'undefined') return;
      localStorage.setItem(key, value);
    },
    removeItem(key: string): void {
      try {
        if (typeof localStorage === 'undefined') return;
        localStorage.removeItem(key);
      } catch {
        // Ignore storage errors on clear
      }
    }
  };
}

let memoryFallbackSnapshot: RotationSnapshot | undefined;
let pendingMemoryWrite = false;
let defaultClearEpoch = 0;

export function createEmptyRotationSnapshot(nowMs = 0): RotationSnapshot {
  return {
    version: 1,
    roundNo: 0,
    slots: [],
    nextIndex: 0,
    recent: [],
    recentLineKeys: [],
    staticNextOffset: {},
    updatedAt: Number.isFinite(nowMs) && nowMs >= 0 ? Math.floor(nowMs) : 0
  };
}

function isNonNegInt(val: unknown): val is number {
  return typeof val === 'number' && Number.isSafeInteger(val) && val >= 0;
}

function isNonEmptyBoundedString(val: unknown, maxLen: number): val is string {
  return typeof val === 'string' && val.length > 0 && val.length <= maxLen;
}

function validateSlot(raw: unknown): AdaptiveSlot | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const s = raw as Record<string, unknown>;
  if (!isNonEmptyBoundedString(s.slotId, 64)) return null;
  if (typeof s.role !== 'string' || !VALID_ROLES.has(s.role)) return null;
  const role = s.role as AdaptiveRole;

  let direction: AdaptiveDirection | undefined;
  if (s.direction !== undefined) {
    if (typeof s.direction !== 'string' || !VALID_DIRECTIONS.has(s.direction)) return null;
    if (role !== 'focus' && role !== 'review') return null;
    direction = s.direction as AdaptiveDirection;
  }

  let sourceStageId: string | undefined;
  if (s.sourceStageId !== undefined) {
    if (!isNonEmptyBoundedString(s.sourceStageId, 64)) return null;
    sourceStageId = s.sourceStageId;
  }

  if (!isNonEmptyBoundedString(s.requestBankId, 120)) return null;
  if (!isNonEmptyBoundedString(s.bankKey, 120)) return null;
  const reqId = s.requestBankId;
  const bankKey = s.bankKey;

  if (reqId.startsWith('confusion:')) {
    if (role !== 'focus' && role !== 'review') return null;
    if (direction !== undefined && direction !== 'confusion') return null;
    const parsed = parseConfusionRequest(reqId);
    if (!parsed) return null;
    if (bankKey !== canonicalConfusionKey(parsed.expected, parsed.actual)) return null;
  } else if (reqId === 'full-benchmark') {
    if (role !== 'probe') return null;
    if (bankKey !== 'full-benchmark') return null;
  } else if (reqId === 'weak-drill') {
    if (role !== 'focus' && role !== 'review') return null;
    if (direction !== undefined && direction !== 'blast') return null;
    if (bankKey !== 'weak-drill') return null;
  } else {
    if (!isValidRegularBankId(reqId)) return null;
    if (bankKey !== reqId) return null;
  }

  if (!isNonEmptyBoundedString(s.category, 40)) return null;
  if (!isNonNegInt(s.targetLines) || s.targetLines < 1 || s.targetLines > 30) return null;

  const out: AdaptiveSlot = {
    slotId: s.slotId,
    role,
    requestBankId: reqId,
    bankKey,
    category: s.category,
    targetLines: s.targetLines
  };
  if (direction !== undefined) out.direction = direction;
  if (sourceStageId !== undefined) out.sourceStageId = sourceStageId;
  return out;
}

function pruneRecent(
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  currentRoundNo: number
): AdaptiveRecentRecord[] {
  const minRound = Math.max(0, currentRoundNo - DEFAULT_ADAPTIVE_CONFIG.maxRecentRounds);
  const kept = recent.filter((r) => r.roundNo >= minRound && r.roundNo <= currentRoundNo);
  if (kept.length > MAX_RECENT_RECORDS) {
    return kept.slice(kept.length - MAX_RECENT_RECORDS);
  }
  return kept;
}

function pruneLineKeys(keys: ReadonlyArray<string>): string[] {
  const seen = new Set<string>();
  const dedupedReversed: string[] = [];
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    const k = keys[i]!;
    if (!seen.has(k)) {
      seen.add(k);
      dedupedReversed.push(k);
      if (dedupedReversed.length >= MAX_RECENT_LINE_KEYS) break;
    }
  }
  return dedupedReversed.reverse();
}

function pruneStaticOffsets(
  offsets: Record<string, number>,
  maxEntries = MAX_STATIC_OFFSETS
): Record<string, number> {
  const entries = Object.entries(offsets);
  if (entries.length <= maxEntries) return { ...offsets };
  const trimmed = entries.slice(entries.length - maxEntries);
  return Object.fromEntries(trimmed);
}

export function validateRotationSnapshot(raw: unknown): RotationSnapshot | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1) return undefined;
  if (!isNonNegInt(obj.roundNo)) return undefined;
  if (typeof obj.updatedAt !== 'number' || !Number.isFinite(obj.updatedAt) || obj.updatedAt < 0) {
    return undefined;
  }
  if (!Array.isArray(obj.slots) || obj.slots.length > MAX_SLOTS) return undefined;

  const seenSlotIds = new Set<string>();
  const seenBankKeys = new Set<string>();
  const slots: AdaptiveSlot[] = [];
  for (const item of obj.slots) {
    const valid = validateSlot(item);
    if (!valid) return undefined;
    if (seenSlotIds.has(valid.slotId) || seenBankKeys.has(valid.bankKey)) return undefined;
    seenBankKeys.add(valid.bankKey);
    seenSlotIds.add(valid.slotId);
    slots.push(valid);
  }

  if (slots.length > 0 && obj.roundNo < 1) return undefined;
  if (!isNonNegInt(obj.nextIndex)) return undefined;
  if (slots.length === 0) {
    if (obj.nextIndex !== 0) return undefined;
  } else if (obj.nextIndex >= slots.length) {
    return undefined;
  }

  if (!Array.isArray(obj.recent)) return undefined;
  const recentRaw: AdaptiveRecentRecord[] = [];
  const seenRecentKeys = new Set<string>();
  for (const item of obj.recent) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return undefined;
    const r = item as Record<string, unknown>;
    if (!isNonNegInt(r.roundNo) || r.roundNo > obj.roundNo) return undefined;
    if (!isNonEmptyBoundedString(r.slotId, 64)) return undefined;
    if (!isNonEmptyBoundedString(r.bankKey, 120)) return undefined;
    if (!isNonEmptyBoundedString(r.category, 40)) return undefined;
    if (typeof r.outcome !== 'string' || !VALID_OUTCOMES.has(r.outcome)) return undefined;
    let direction: AdaptiveDirection | undefined;
    if (r.direction !== undefined) {
      if (typeof r.direction !== 'string' || !VALID_DIRECTIONS.has(r.direction)) return undefined;
      direction = r.direction as AdaptiveDirection;
    }
    const dedupKey = `${r.roundNo}:${r.slotId}`;
    if (seenRecentKeys.has(dedupKey)) return undefined;
    seenRecentKeys.add(dedupKey);
    const rec: AdaptiveRecentRecord = {
      roundNo: r.roundNo,
      slotId: r.slotId,
      bankKey: r.bankKey,
      category: r.category,
      outcome: r.outcome as 'completed' | 'skipped'
    };
    if (direction !== undefined) rec.direction = direction;
    recentRaw.push(rec);
  }

  if (!Array.isArray(obj.recentLineKeys)) return undefined;
  const lineKeysRaw: string[] = [];
  for (const k of obj.recentLineKeys) {
    if (!isNonEmptyBoundedString(k, 64)) return undefined;
    lineKeysRaw.push(k);
  }

  if (!obj.staticNextOffset || typeof obj.staticNextOffset !== 'object' || Array.isArray(obj.staticNextOffset)) {
    return undefined;
  }
  const cleanOffsets: Record<string, number> = {};
  for (const [k, v] of Object.entries(obj.staticNextOffset as Record<string, unknown>)) {
    if (!SAFE_REGULAR_BANK_ID_RE.test(k) || !isNonNegInt(v)) return undefined;
    cleanOffsets[k] = v;
  }

  return {
    version: 1,
    roundNo: obj.roundNo,
    slots,
    nextIndex: obj.nextIndex,
    recent: pruneRecent(recentRaw, obj.roundNo),
    recentLineKeys: pruneLineKeys(lineKeysRaw),
    staticNextOffset: pruneStaticOffsets(cleanOffsets),
    updatedAt: Math.floor(obj.updatedAt)
  };
}

function cloneSnapshot(snap: RotationSnapshot): RotationSnapshot {
  return {
    version: 1,
    roundNo: snap.roundNo,
    slots: snap.slots.map((s) => ({ ...s })),
    nextIndex: snap.nextIndex,
    recent: snap.recent.map((r) => ({ ...r })),
    recentLineKeys: [...snap.recentLineKeys],
    staticNextOffset: { ...snap.staticNextOffset },
    updatedAt: snap.updatedAt
  };
}

export function loadRotationSnapshot(
  storage: StorageAdapter = createDefaultStorageAdapter(),
  storageKey = ADAPTIVE_ROTATION_STORAGE_KEY
): RotationSnapshot | undefined {
  const isDefault = storageKey === ADAPTIVE_ROTATION_STORAGE_KEY;
  if (isDefault && pendingMemoryWrite && memoryFallbackSnapshot) {
    return cloneSnapshot(memoryFallbackSnapshot);
  }
  try {
    const raw = storage.getItem(storageKey);
    if (!raw) {
      return isDefault && memoryFallbackSnapshot ? cloneSnapshot(memoryFallbackSnapshot) : undefined;
    }
    const parsed: unknown = JSON.parse(raw);
    const validated = validateRotationSnapshot(parsed);
    if (!validated) {
      return undefined;
    }
    if (isDefault) {
      memoryFallbackSnapshot = cloneSnapshot(validated);
    }
    return validated;
  } catch {
    return isDefault && memoryFallbackSnapshot ? cloneSnapshot(memoryFallbackSnapshot) : undefined;
  }
}

export function saveRotationSnapshot(
  snapshot: RotationSnapshot,
  storage: StorageAdapter = createDefaultStorageAdapter(),
  storageKey = ADAPTIVE_ROTATION_STORAGE_KEY
): boolean {
  const clean = validateRotationSnapshot(snapshot);
  if (!clean) return false;
  if (storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) {
    memoryFallbackSnapshot = cloneSnapshot(clean);
  }
  try {
    storage.setItem(storageKey, JSON.stringify(clean));
    if (storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) pendingMemoryWrite = false;
    return true;
  } catch {
    if (storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) pendingMemoryWrite = true;
    // Gracefully degrade to in-memory snapshot; never block typing or settlement.
    return false;
  }
}

export function clearAdaptiveRotationSnapshot(
  storage: StorageAdapter = createDefaultStorageAdapter(),
  storageKey = ADAPTIVE_ROTATION_STORAGE_KEY
): void {
  if (storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) {
    memoryFallbackSnapshot = undefined;
    pendingMemoryWrite = false;
    defaultClearEpoch += 1;
  }
  storage.removeItem(storageKey);
}

export function getAdaptiveClearEpoch(): number {
  return defaultClearEpoch;
}

export function isRoundStale(
  snapshot: RotationSnapshot,
  nowMs: number,
  staleRoundMs = DEFAULT_ADAPTIVE_CONFIG.staleRoundMs
): boolean {
  if (snapshot.slots.length === 0) return false;
  return nowMs - snapshot.updatedAt > staleRoundMs;
}

/**
 * Clears an expired in-progress round so the next entry re-diagnoses and builds
 * a fresh round while retaining recent avoidance history and without extending updatedAt.
 */
export function expireStaleRound(snapshot: RotationSnapshot): RotationSnapshot {
  return {
    ...cloneSnapshot(snapshot),
    slots: [],
    nextIndex: 0
  };
}

export function beginNewRound(
  snapshot: RotationSnapshot,
  slots: ReadonlyArray<AdaptiveSlot>,
  nowMs: number
): RotationSnapshot {
  const roundNo = snapshot.roundNo + 1;
  return {
    version: 1,
    roundNo,
    slots: slots.map((s) => ({ ...s })),
    nextIndex: 0,
    recent: pruneRecent(snapshot.recent, roundNo),
    recentLineKeys: pruneLineKeys(snapshot.recentLineKeys),
    staticNextOffset: pruneStaticOffsets(snapshot.staticNextOffset),
    updatedAt: Math.max(0, Math.floor(nowMs))
  };
}

export function recordCompletedLine(
  snapshot: RotationSnapshot,
  targetText: string,
  nowMs: number,
  staticUpdate?: { bankKey: string; nextOffset: number }
): RotationSnapshot {
  if (!targetText || targetText.length === 0) return snapshot;
  const lineHash = hashLineKey(targetText);
  const nextLineKeys = pruneLineKeys([...snapshot.recentLineKeys, lineHash]);
  const nextOffsets = { ...snapshot.staticNextOffset };
  if (
    staticUpdate &&
    SAFE_REGULAR_BANK_ID_RE.test(staticUpdate.bankKey) &&
    isNonNegInt(staticUpdate.nextOffset)
  ) {
    // Delete & re-insert so recently updated entries stay at the newest tail before pruning.
    delete nextOffsets[staticUpdate.bankKey];
    nextOffsets[staticUpdate.bankKey] = staticUpdate.nextOffset;
  }
  return {
    ...cloneSnapshot(snapshot),
    recentLineKeys: nextLineKeys,
    staticNextOffset: pruneStaticOffsets(nextOffsets),
    updatedAt: Math.max(0, Math.floor(nowMs))
  };
}

export interface SettleSlotResult {
  snapshot: RotationSnapshot;
  settled: boolean;
  roundEnded: boolean;
}

/**
 * Idempotently settles a normal slot (`completed` or `skipped`).
 * Repeated calls for the same (roundNo, slotId) or non-current slots are no-ops.
 */
export function settleSlot(
  snapshot: RotationSnapshot,
  roundNo: number,
  slotId: string,
  outcome: 'completed' | 'skipped',
  nowMs: number
): SettleSlotResult {
  if (snapshot.slots.length === 0 || snapshot.roundNo !== roundNo) {
    return { snapshot, settled: false, roundEnded: false };
  }
  if (snapshot.recent.some((r) => r.roundNo === roundNo && r.slotId === slotId)) {
    return { snapshot, settled: false, roundEnded: false };
  }
  const slotIdx = snapshot.slots.findIndex((s) => s.slotId === slotId);
  if (slotIdx < 0 || slotIdx !== snapshot.nextIndex) {
    return { snapshot, settled: false, roundEnded: false };
  }
  const slot = snapshot.slots[slotIdx]!;
  const rec: AdaptiveRecentRecord = {
    roundNo,
    slotId: slot.slotId,
    bankKey: slot.bankKey,
    category: slot.category,
    outcome
  };
  if (slot.direction !== undefined) {
    rec.direction = slot.direction;
  }
  const nextRecent = pruneRecent([...snapshot.recent, rec], roundNo);
  const roundEnded = slotIdx + 1 >= snapshot.slots.length;
  return {
    snapshot: {
      ...cloneSnapshot(snapshot),
      slots: roundEnded ? [] : snapshot.slots.map((s) => ({ ...s })),
      nextIndex: roundEnded ? 0 : slotIdx + 1,
      recent: nextRecent,
      updatedAt: Math.max(0, Math.floor(nowMs))
    },
    settled: true,
    roundEnded
  };
}

export function replaceSlotInSnapshot(
  snapshot: RotationSnapshot,
  roundNo: number,
  slotId: string,
  replacement: AdaptiveSlot,
  nowMs: number
): RotationSnapshot {
  if (snapshot.roundNo !== roundNo || snapshot.slots.length === 0) {
    return snapshot;
  }
  const idx = snapshot.slots.findIndex((s) => s.slotId === slotId);
  if (idx < 0) return snapshot;
  const slots = snapshot.slots.map((s, i) => (i === idx ? { ...replacement, slotId } : { ...s }));
  return {
    ...cloneSnapshot(snapshot),
    slots,
    updatedAt: Math.max(0, Math.floor(nowMs))
  };
}

export interface PrepareRoundDeps {
  flushEvents: () => Promise<void>;
  getPlan: () => Promise<AdaptiveCoachPlan | null>;
  getMetas: () => Promise<WordbankMeta[]>;
  now?: () => number;
  isActive?: () => boolean;
}

export interface PreparedRoundResult {
  status: 'ready' | 'stale' | 'empty' | 'error';
  snapshot?: RotationSnapshot;
  plan?: AdaptiveCoachPlan | null;
  mode?: AdaptivePlanMode | null;
  error?: unknown;
}

/**
 * Race-free coordinator shared between PracticeView and unit tests (A12).
 * Enforces:
 *  - monotonic request generations so late async responses never overwrite newer state
 *  - shared in-flight Promise for end-of-round preparation
 *  - synchronous launch lock released only by the owning generation
 *  - clearEpoch guard so history clears prevent old requests from resurrecting storage
 */
export class AdaptiveRoundCoordinator {
  private storage: StorageAdapter;
  private storageKey: string;
  private snapshot: RotationSnapshot;
  private requestSeq = 0;
  private clearEpoch = 0;
  private pendingPrepare: { seq: number; promise: Promise<PreparedRoundResult> } | null = null;
  private launchLockedBySeq: number | null = null;

  constructor(options?: { storage?: StorageAdapter; storageKey?: string; nowMs?: number }) {
    this.storage = options?.storage ?? createDefaultStorageAdapter();
    this.storageKey = options?.storageKey ?? ADAPTIVE_ROTATION_STORAGE_KEY;
    this.clearEpoch = this.storageKey === ADAPTIVE_ROTATION_STORAGE_KEY ? getAdaptiveClearEpoch() : 0;
    this.snapshot = loadRotationSnapshot(this.storage, this.storageKey) ?? createEmptyRotationSnapshot(options?.nowMs ?? 0);
  }

  public reloadFromStorage(nowMs = 0): RotationSnapshot {
    if (this.storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) {
      this.clearEpoch = getAdaptiveClearEpoch();
    }
    this.snapshot = loadRotationSnapshot(this.storage, this.storageKey) ?? createEmptyRotationSnapshot(nowMs);
    return cloneSnapshot(this.snapshot);
  }

  public getSnapshot(): RotationSnapshot {
    return cloneSnapshot(this.snapshot);
  }

  public getGeneration(): number {
    return this.requestSeq;
  }

  public isCurrent(seq: number, isActive?: () => boolean): boolean {
    if (seq !== this.requestSeq) return false;
    if (
      this.storageKey === ADAPTIVE_ROTATION_STORAGE_KEY &&
      this.clearEpoch !== getAdaptiveClearEpoch()
    ) {
      return false;
    }
    if (isActive && !isActive()) return false;
    return true;
  }

  /** Invalidates all in-flight adaptive async chains and releases any stale launch lock. */
  public invalidate(): number {
    this.requestSeq += 1;
    this.pendingPrepare = null;
    this.launchLockedBySeq = null;
    return this.requestSeq;
  }

  public beginRequest(): number {
    this.requestSeq += 1;
    this.pendingPrepare = null;
    return this.requestSeq;
  }

  public clearAll(nowMs = 0): void {
    this.invalidate();
    clearAdaptiveRotationSnapshot(this.storage, this.storageKey);
    if (this.storageKey === ADAPTIVE_ROTATION_STORAGE_KEY) {
      this.clearEpoch = getAdaptiveClearEpoch();
    } else {
      this.clearEpoch += 1;
    }
    this.snapshot = createEmptyRotationSnapshot(nowMs);
  }

  public commitSnapshot(next: RotationSnapshot, seq?: number, isActive?: () => boolean): boolean {
    if (seq !== undefined && !this.isCurrent(seq, isActive)) {
      return false;
    }
    if (
      this.storageKey === ADAPTIVE_ROTATION_STORAGE_KEY &&
      this.clearEpoch !== getAdaptiveClearEpoch()
    ) {
      return false;
    }
    this.snapshot = cloneSnapshot(next);
    saveRotationSnapshot(this.snapshot, this.storage, this.storageKey);
    return true;
  }

  public expireIfStale(nowMs: number, staleRoundMs = DEFAULT_ADAPTIVE_CONFIG.staleRoundMs): boolean {
    if (!isRoundStale(this.snapshot, nowMs, staleRoundMs)) {
      return false;
    }
    this.snapshot = expireStaleRound(this.snapshot);
    saveRotationSnapshot(this.snapshot, this.storage, this.storageKey);
    return true;
  }

  public settleCurrentSlot(
    roundNo: number,
    slotId: string,
    outcome: 'completed' | 'skipped',
    nowMs: number
  ): SettleSlotResult {
    const res = settleSlot(this.snapshot, roundNo, slotId, outcome, nowMs);
    if (res.settled) {
      this.commitSnapshot(res.snapshot);
    }
    return res;
  }

  public recordLine(
    targetText: string,
    nowMs: number,
    staticUpdate?: { bankKey: string; nextOffset: number }
  ): void {
    const next = recordCompletedLine(this.snapshot, targetText, nowMs, staticUpdate);
    this.commitSnapshot(next);
  }

  public replaceSlot(roundNo: number, slotId: string, replacement: AdaptiveSlot, nowMs: number): void {
    const next = replaceSlotInSnapshot(this.snapshot, roundNo, slotId, replacement, nowMs);
    if (next !== this.snapshot) {
      this.commitSnapshot(next);
    }
  }

  public prepareNextRound(deps: PrepareRoundDeps, explicitSeq?: number): Promise<PreparedRoundResult> {
    const seq = explicitSeq ?? this.requestSeq;
    if (this.pendingPrepare && this.pendingPrepare.seq === seq) {
      return this.pendingPrepare.promise;
    }
    const baseRoundNo = this.snapshot.roundNo;
    const nowFn = deps.now ?? (() => Date.now());

    const entry: { seq: number; promise: Promise<PreparedRoundResult> } = {
      seq,
      promise: Promise.resolve({ status: 'stale' })
    };
    const promise = (async (): Promise<PreparedRoundResult> => {
      try {
        await deps.flushEvents();
        if (!this.isCurrent(seq, deps.isActive)) {
          return { status: 'stale' };
        }
        const [plan, metas] = await Promise.all([deps.getPlan(), deps.getMetas()]);
        if (!this.isCurrent(seq, deps.isActive)) {
          return { status: 'stale' };
        }
        if (this.snapshot.roundNo !== baseRoundNo || this.snapshot.slots.length > 0) {
          // Another operation already prepared/changed the round.
          return { status: 'stale' };
        }
        const planned = planAdaptiveRound(plan, metas, this.snapshot.recent, baseRoundNo + 1);
        if (!planned.mode || planned.slots.length === 0) {
          return { status: 'empty', plan, mode: planned.mode };
        }
        const nextSnap = beginNewRound(this.snapshot, planned.slots, nowFn());
        if (!this.commitSnapshot(nextSnap, seq, deps.isActive)) {
          return { status: 'stale' };
        }
        return {
          status: 'ready',
          snapshot: cloneSnapshot(this.snapshot),
          plan,
          mode: planned.mode
        };
      } catch (error) {
        if (!this.isCurrent(seq, deps.isActive)) {
          return { status: 'stale' };
        }
        return { status: 'error', error };
      } finally {
        if (this.pendingPrepare === entry) {
          this.pendingPrepare = null;
        }
      }
    })();

    entry.promise = promise;
    this.pendingPrepare = entry;
    return promise;
  }

  /**
   * Synchronous launch lock preventing double-starts when Enter and click fire
   * before React commits a re-render. Old requests cannot release a newer lock.
   */
  public acquireLaunchLock(): number | null {
    if (this.launchLockedBySeq !== null) {
      return null;
    }
    const token = this.requestSeq;
    this.launchLockedBySeq = token;
    return token;
  }

  public releaseLaunchLock(token: number): void {
    if (this.launchLockedBySeq === token) {
      this.launchLockedBySeq = null;
    }
  }
}
