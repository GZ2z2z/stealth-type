import type { WordbankData, WordbankItem } from '../types';
import { parseConfusionRequest } from './adaptiveRotation';

const DYNAMIC_BANK_IDS = new Set([
  'weak-drill',
  'full-benchmark',
  'en-ngrams',
  'zh-pinyin-contrast',
  'en-top-200',
  'en-top-1k',
  'en-top-5k',
  'en-top-10k',
  'en-top-25k',
  'en-top-50k',
  'en-cet4',
  'en-cet6',
  'en-ky',
  'en-ielts',
  'en-toefl',
  'en-gre',
  'en-business',
  'en-double',
  'en-misspelled',
  'en-dev-vocab',
  'zh-chars-3500',
  'zh-words-5k',
  'zh-words-25k',
  'zh-words-50k',
  'zh-idioms',
  'en-quotes',
  'zh-poetry'
]);

const PURE_ENGLISH_WORD_BANK_IDS = new Set([
  'en-words',
  'en-top-200',
  'en-top-1k',
  'en-top-5k',
  'en-top-10k',
  'en-top-25k',
  'en-top-50k',
  'en-cet4',
  'en-cet6',
  'en-ky',
  'en-ielts',
  'en-toefl',
  'en-gre',
  'en-business',
  'en-double',
  'en-misspelled'
]);

export function isDynamicBankId(requestBankId: string, returnedBankId?: string): boolean {
  if (
    requestBankId.startsWith('confusion:') ||
    requestBankId.startsWith('confusion-') ||
    DYNAMIC_BANK_IDS.has(requestBankId)
  ) {
    return true;
  }
  if (
    returnedBankId &&
    (returnedBankId.startsWith('confusion-') ||
      returnedBankId.startsWith('confusion:') ||
      DYNAMIC_BANK_IDS.has(returnedBankId))
  ) {
    return true;
  }
  return false;
}

/**
 * Exact target comparison key: NFC-normalized without lowercasing, trimming,
 * or collapsing spaces.
 */
export function normalizeLineKey(targetText: string): string {
  return targetText.normalize('NFC');
}

/**
 * Deterministic opaque digest for persisting recent line keys without storing
 * raw practice text in localStorage.
 */
export function hashLineKey(targetText: string): string {
  const nfc = normalizeLineKey(targetText);
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < nfc.length; i += 1) {
    const code = nfc.charCodeAt(i);
    h1 ^= code;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= code + i * 31;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const s1 = (h1 >>> 0).toString(16).padStart(8, '0');
  const s2 = (h2 >>> 0).toString(16).padStart(8, '0');
  return `${nfc.length.toString(36)}-${s1}${s2}`;
}

export function isValidWordForOverlap(token: WordbankItem['tokens'][number]): boolean {
  if (token.kind !== 'en') return false;
  const word = token.display.trim();
  if (word.length < 2) return false;
  return /^[A-Za-z]+$/.test(word);
}

/**
 * Extracts distinct complete English words (kind === 'en', length >= 2, letters only)
 * for the secondary word-overlap sort on pure English word drills.
 */
export function extractEnglishWords(item: WordbankItem): string[] {
  const out = new Set<string>();
  for (const tok of item.tokens) {
    if (!isValidWordForOverlap(tok)) continue;
    out.add(tok.display.trim().toLowerCase());
  }
  return Array.from(out);
}

function isPureEnglishWordBank(requestBankId: string, returnedBankId?: string): boolean {
  if (PURE_ENGLISH_WORD_BANK_IDS.has(requestBankId)) return true;
  if (returnedBankId && PURE_ENGLISH_WORD_BANK_IDS.has(returnedBankId)) return true;
  return false;
}

function isEligibleConfusionWordLine(item: WordbankItem, pairChars: Set<string>): boolean {
  const words = extractEnglishWords(item);
  if (words.length === 0) return false;
  // Skip intentional finger-pattern lines consisting purely of the two confused characters.
  const hasNonPatternWord = item.tokens.some((tok) => {
    if (!isValidWordForOverlap(tok)) return false;
    const chars = Array.from(tok.display.trim());
    return chars.some((ch) => !pairChars.has(ch) && !pairChars.has(ch.toLowerCase()));
  });
  return hasNonPatternWord;
}

function computeWordOverlapRatio(
  item: WordbankItem,
  recentWords: ReadonlySet<string>
): number | null {
  const words = extractEnglishWords(item);
  if (words.length === 0) return null;
  let shared = 0;
  for (const w of words) {
    if (recentWords.has(w)) shared += 1;
  }
  return shared / words.length;
}

export interface AdaptiveItemSelectionOptions {
  requestBankId: string;
  targetCount: number;
  recentLineKeys: ReadonlyArray<string>;
  staticOffset?: number;
  recentEnglishWords?: ReadonlySet<string>;
}

export interface AdaptiveItemSelectionResult {
  items: WordbankItem[];
  origIndices: number[];
  isDynamic: boolean;
  nextStaticOffset?: number;
}

interface CandidateEntry {
  item: WordbankItem;
  origIndex: number;
  lineHash: string;
  scanOrder: number;
}

/**
 * Selects up to `targetCount` unique non-empty lines from `bank` for adaptive
 * standard practice while keeping original token/prompt/target objects intact.
 */
export function selectAdaptiveItems(
  bank: WordbankData,
  options: AdaptiveItemSelectionOptions
): AdaptiveItemSelectionResult {
  const isDynamic = isDynamicBankId(options.requestBankId, bank.id);
  const target = Math.max(1, Math.floor(options.targetCount));
  const rawItems = bank.items;
  if (!rawItems || rawItems.length === 0) {
    return { items: [], origIndices: [], isDynamic };
  }

  const len = rawItems.length;
  const startOffset = isDynamic
    ? 0
    : ((Math.max(0, Math.floor(options.staticOffset ?? 0)) % len) + len) % len;

  // Map recentLineKeys -> latest index (higher = more recently practiced)
  const recentOrder = new Map<string, number>();
  for (let i = 0; i < options.recentLineKeys.length; i += 1) {
    recentOrder.set(options.recentLineKeys[i]!, i);
  }

  const seenNormalized = new Set<string>();
  const fresh: CandidateEntry[] = [];
  const stale: CandidateEntry[] = [];

  for (let step = 0; step < len; step += 1) {
    const origIndex = (startOffset + step) % len;
    const item = rawItems[origIndex];
    if (!item || typeof item.targetText !== 'string' || item.targetText.length === 0) {
      continue;
    }
    const nfc = normalizeLineKey(item.targetText);
    if (seenNormalized.has(nfc)) {
      continue;
    }
    seenNormalized.add(nfc);
    const lineHash = hashLineKey(nfc);
    const entry: CandidateEntry = {
      item,
      origIndex,
      lineHash,
      scanOrder: step
    };
    if (recentOrder.has(lineHash)) {
      stale.push(entry);
    } else {
      fresh.push(entry);
    }
  }

  // Secondary sort by English word overlap ONLY for pure English word drills
  // (or non-pattern dictionary word lines in confusion drills). Never alter
  // weak-drill priority, finger patterns, code, numbers, or pinyin.
  let orderedFresh = fresh;
  const recentWords = options.recentEnglishWords;
  if (recentWords && recentWords.size > 0 && fresh.length > 1) {
    if (isPureEnglishWordBank(options.requestBankId, bank.id)) {
      orderedFresh = [...fresh].sort((a, b) => {
        const ra = computeWordOverlapRatio(a.item, recentWords);
        const rb = computeWordOverlapRatio(b.item, recentWords);
        if (ra !== null && rb !== null && ra !== rb) {
          return ra - rb;
        }
        return a.scanOrder - b.scanOrder;
      });
    } else if (options.requestBankId.startsWith('confusion:')) {
      const parsed = parseConfusionRequest(options.requestBankId);
      if (parsed) {
        const pairChars = new Set([
          parsed.expected,
          parsed.actual,
          parsed.expected.toLowerCase(),
          parsed.actual.toLowerCase()
        ]);
        const pinned: CandidateEntry[] = [];
        const wordLines: CandidateEntry[] = [];
        for (const entry of fresh) {
          if (isEligibleConfusionWordLine(entry.item, pairChars)) {
            wordLines.push(entry);
          } else {
            pinned.push(entry);
          }
        }
        if (wordLines.length > 1) {
          wordLines.sort((a, b) => {
            const ra = computeWordOverlapRatio(a.item, recentWords);
            const rb = computeWordOverlapRatio(b.item, recentWords);
            if (ra !== null && rb !== null && ra !== rb) {
              return ra - rb;
            }
            return a.scanOrder - b.scanOrder;
          });
        }
        orderedFresh = [...pinned, ...wordLines];
      }
    }
  }

  const chosen: CandidateEntry[] = orderedFresh.slice(0, target);
  if (chosen.length < target && stale.length > 0) {
    // Fall back to least-recently practiced unique items (oldest index in recentLineKeys first)
    const sortedStale = [...stale].sort((a, b) => {
      const ra = recentOrder.get(a.lineHash) ?? -1;
      const rb = recentOrder.get(b.lineHash) ?? -1;
      if (ra !== rb) return ra - rb;
      return a.scanOrder - b.scanOrder;
    });
    const remaining = target - chosen.length;
    chosen.push(...sortedStale.slice(0, remaining));
  }

  let nextStaticOffset: number | undefined;
  if (!isDynamic && chosen.length > 0) {
    const lastOrigIdx = chosen[chosen.length - 1]!.origIndex;
    nextStaticOffset = (lastOrigIdx + 1) % len;
  }

  return {
    items: chosen.map((c) => c.item),
    origIndices: chosen.map((c) => c.origIndex),
    isDynamic,
    nextStaticOffset
  };
}
