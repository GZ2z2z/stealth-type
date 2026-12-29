import type { WordbankData } from '../types';
import { hashLineKey, selectAdaptiveItems, type AdaptiveItemSelectionOptions } from './adaptiveItems';
import { getCanonicalBankKey } from './adaptiveRotation';

// "Shown" is independent from "completed". Switching away before typing should
// still deal a new hand next time, without crediting any practice or XP.
const STORAGE_KEY = 'stealthtype.practiceDraw.v1';
const MAX_BANKS = 64;
const MAX_PER_BANK = 2048;
const MAX_TOTAL = 18000;
type Draw = { used: string[]; previous: string[] };
let cache: Map<string, Draw> | undefined;

function history(): Map<string, Draw> {
  if (cache) return cache;
  cache = new Map();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw || raw.length > 600000) return cache;
    const entries: unknown = JSON.parse(raw);
    if (!Array.isArray(entries)) return cache;
    for (const row of entries.slice(-MAX_BANKS)) {
      if (!Array.isArray(row) || row.length !== 2) continue;
      const [key, value] = row;
      if (typeof key !== 'string' || !Array.isArray(value?.used) || !Array.isArray(value.previous)) continue;
      const { used, previous } = value;
      if (used.length > MAX_PER_BANK || previous.length > 40) continue;
      if ([...used, ...previous].every(k => typeof k === 'string' && /^[a-z0-9]+-[a-f0-9]{16}$/.test(k))) {
        cache.set(key, { used, previous });
      }
    }
  } catch { /* Keep the session cache if storage is unavailable. */ }
  return cache;
}

export function clearPracticeDraws(): void {
  cache = new Map();
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* memory only */ }
}

/**
 * Records an individual line actually shown beyond the initial draw (e.g.
 * timed sprint or survival continuation) so reopening the same bank avoids
 * repeating lines seen later in the run.
 */
export function markPracticeLineShown(
  requestBankId: string,
  returnedBankId: string,
  targetText: string,
  isDynamic: boolean
): void {
  if (!targetText) return;
  const key = requestBankId.startsWith('confusion:')
    ? getCanonicalBankKey(requestBankId) ?? returnedBankId
    : returnedBankId;
  const hash = hashLineKey(targetText);
  const existing = history().get(key);
  const nextUsed = new Set(existing?.used);
  nextUsed.delete(hash);
  nextUsed.add(hash);
  const nextPrevious = (existing?.previous ?? []).filter((h) => h !== hash);
  nextPrevious.unshift(hash);
  remember(key, {
    used: [...nextUsed].slice(isDynamic ? -80 : -MAX_PER_BANK),
    previous: nextPrevious.slice(0, 40)
  });
}

function remember(key: string, drawn: Draw): void {
  const records = history();
  records.delete(key);
  records.set(key, drawn);
  let count = 0;
  for (const entry of records.values()) count += entry.used.length;
  for (const [oldKey, entry] of records) {
    if (count <= MAX_TOTAL && records.size <= MAX_BANKS) break;
    count -= entry.used.length;
    records.delete(oldKey);
  }
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify([...records])); } catch { /* memory only */ }
}

function shuffled<T>(source: readonly T[], random: () => number): T[] {
  const result = [...source];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j]!, result[i]!];
  }
  return result;
}

/** Call only after the load has won its request race. Replays bypass this function. */
export function drawPracticeSet(
  bank: WordbankData,
  options: AdaptiveItemSelectionOptions,
  random = Math.random
) {
  const key = options.requestBankId.startsWith('confusion:')
    ? getCanonicalBankKey(options.requestBankId) ?? bank.id
    : bank.id;
  const last = history().get(key);
  const used = new Set(last?.used);
  const previous = new Set(last?.previous);
  const recent = new Set(options.recentLineKeys);
  const indices = bank.items.map((_, i) => i);
  // Randomize ties before the English overlap sort. Keep the weak-drill ranking
  // for admission to the set, then shuffle the selected questions for display.
  const order = bank.id === 'weak-drill' ? indices : shuffled(indices, random);
  const ranked = selectAdaptiveItems(
    { ...bank, items: order.map(i => bank.items[i]!) },
    { ...options, staticOffset: 0, targetCount: order.length }
  );
  const pool = ranked.items.map((item, i) => ({
    item, index: order[ranked.origIndices[i]!]!, hash: hashLineKey(item.targetText)
  }));
  // Never repeat a recently completed line when enough fresh targets exist.
  // At a cycle boundary finish unused questions first, avoiding the last batch.
  const groups: (typeof pool)[] = [[], [], [], []];
  for (const entry of pool) {
    const bucket = recent.has(entry.hash) ? 3 : !used.has(entry.hash) ? 0 : previous.has(entry.hash) ? 2 : 1;
    groups[bucket]!.push(entry);
  }
  // The tail of the previous cycle can be unused in the current one.
  groups[0]!.sort((a, b) => Number(previous.has(a.hash)) - Number(previous.has(b.hash)));
  const ordered = groups.flat();
  const count = Math.min(ordered.length, Math.max(1, Math.floor(options.targetCount)));
  // Keep the end of a static cycle ahead of the first draws from the next
  // cycle, even when the batch size does not divide the population.
  const rollover = !ranked.isDynamic && groups[0]!.length < count;
  const tail = rollover ? groups[0]!.length : 0;
  const drawn = [
    ...shuffled(ordered.slice(0, tail), random),
    ...shuffled(ordered.slice(tail, count), random)
  ];
  if (!tail && drawn.length > 1 && drawn[0]!.hash === last?.previous[0]) {
    const swap = 1 + Math.floor(random() * (drawn.length - 1));
    [drawn[0], drawn[swap]] = [drawn[swap]!, drawn[0]!];
  }
  const hashes = drawn.map(e => e.hash);
  if (hashes.length) {
    // Only a static bank exposes the full population. A freshly generated
    // dynamic pool may consist of a completely different subset on each call.
    const next = rollover ? new Set<string>() : used;
    for (const hash of hashes.slice(tail)) {
      next.delete(hash);
      next.add(hash);
    }
    remember(key, {
      used: [...next].slice(ranked.isDynamic ? -80 : -MAX_PER_BANK),
      previous: hashes.slice(0, 40)
    });
  }
  return {
    items: drawn.map(e => e.item),
    origIndices: drawn.map(e => e.index),
    isDynamic: ranked.isDynamic,
    // Timed and survival modes continue through the same shuffled population.
    pool: [...drawn, ...ordered.slice(count)].map(e => e.item)
  };
}
