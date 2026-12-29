import type { AdaptiveCoachPlan, AdaptiveCoachStage, WordbankMeta } from '../types';

export type AdaptiveDirection = 'warmup' | 'confusion' | 'blast' | 'transfer';
export type AdaptiveRole =
  | 'focus'
  | 'application'
  | 'review'
  | 'explore'
  | 'probe'
  | 'balanced';

export type AdaptivePlanMode = 'cold_start' | 'balanced' | 'standard' | 'passthrough';

export type AdaptiveCategory =
  | 'en_common'
  | 'zh_common'
  | 'corpus'
  | 'mixed_punct'
  | 'tech'
  | 'num_sym'
  | 'ngrams_pinyin'
  | 'finger_drill'
  | 'weak_drill'
  | 'confusion'
  | 'probe'
  | 'other';

export interface AdaptiveSlot {
  slotId: string;
  role: AdaptiveRole;
  direction?: AdaptiveDirection;
  sourceStageId?: string;
  requestBankId: string;
  bankKey: string;
  category: string;
  targetLines: number;
}

export interface AdaptiveRecentRecord {
  roundNo: number;
  slotId: string;
  bankKey: string;
  category: string;
  direction?: AdaptiveDirection;
  outcome: 'completed' | 'skipped';
}

export interface AdaptiveRotationConfig {
  maxRecentRounds: number;
  maxRecentLineKeys: number;
  maxStaticOffsets: number;
  staleRoundMs: number;
  standardTargetLines: number;
  balancedTargetLines: number;
  minNovelBanksPerRound: number;
}

export const DEFAULT_ADAPTIVE_CONFIG: AdaptiveRotationConfig = {
  maxRecentRounds: 3,
  maxRecentLineKeys: 40,
  maxStaticOffsets: 64,
  staleRoundMs: 24 * 60 * 60 * 1000,
  standardTargetLines: 3,
  balancedTargetLines: 3,
  minNovelBanksPerRound: 2
};

export interface GeneralCandidateDef {
  id: string;
  category: AdaptiveCategory;
  series: string;
  mode: 'en' | 'zh' | 'mixed';
  allowApplication: boolean;
  allowExplore: boolean;
  balancedLane?: 'en' | 'zh' | 'mixed';
}

export const GENERAL_CANDIDATES: readonly GeneralCandidateDef[] = [
  // 英文常用
  { id: 'en-common', category: 'en_common', series: 'en-common', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'en-words', category: 'en_common', series: 'en-words', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'en-top-200', category: 'en_common', series: 'en-top', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'en-top-1k', category: 'en_common', series: 'en-top', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'en-top-5k', category: 'en_common', series: 'en-top', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  // 中文常用
  { id: 'zh-common', category: 'zh_common', series: 'zh-common', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'zh-words', category: 'zh_common', series: 'zh-words', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'zh-words-5k', category: 'zh_common', series: 'zh-words', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'zh-chars-3500', category: 'zh_common', series: 'zh-chars', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  // 句子与语料
  { id: 'en-quotes', category: 'corpus', series: 'en-quotes', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'zh-literature', category: 'corpus', series: 'zh-literature', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'zh-idioms', category: 'corpus', series: 'zh-idioms', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'zh-poetry', category: 'corpus', series: 'zh-poetry', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  // 中英与标点
  { id: 'mixed-all', category: 'mixed_punct', series: 'mixed-all', mode: 'mixed', allowApplication: true, allowExplore: true, balancedLane: 'mixed' },
  { id: 'punct-zh-en', category: 'mixed_punct', series: 'punct-zh-en', mode: 'mixed', allowApplication: true, allowExplore: true, balancedLane: 'mixed' },
  { id: 'numbers-symbols', category: 'mixed_punct', series: 'numbers-symbols', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'mixed' },
  // 技术表达
  { id: 'en-tech', category: 'tech', series: 'en-tech', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  { id: 'zh-tech', category: 'tech', series: 'zh-tech', mode: 'zh', allowApplication: true, allowExplore: true, balancedLane: 'zh' },
  { id: 'en-dev-vocab', category: 'tech', series: 'en-dev-vocab', mode: 'en', allowApplication: true, allowExplore: true, balancedLane: 'en' },
  // 数字与符号
  { id: 'num-pure', category: 'num_sym', series: 'num', mode: 'en', allowApplication: false, allowExplore: true, balancedLane: 'mixed' },
  { id: 'num-ladder', category: 'num_sym', series: 'num', mode: 'en', allowApplication: false, allowExplore: true, balancedLane: 'mixed' },
  { id: 'sym-pure', category: 'num_sym', series: 'sym-pure', mode: 'en', allowApplication: false, allowExplore: true, balancedLane: 'mixed' },
  // 字母与拼音组合
  { id: 'en-ngrams', category: 'ngrams_pinyin', series: 'en-ngrams', mode: 'en', allowApplication: false, allowExplore: true, balancedLane: 'en' },
  { id: 'en-double', category: 'ngrams_pinyin', series: 'en-double', mode: 'en', allowApplication: false, allowExplore: true, balancedLane: 'en' },
  { id: 'zh-pinyin-contrast', category: 'ngrams_pinyin', series: 'zh-pinyin-contrast', mode: 'zh', allowApplication: false, allowExplore: true, balancedLane: 'zh' }
];

const GENERAL_CANDIDATE_MAP = new Map<string, GeneralCandidateDef>(
  GENERAL_CANDIDATES.map((def) => [def.id, def])
);

const FINGER_DRILL_IDS = new Set(['pinky-symbols', 'right-shift', 'left-shift']);

const CATEGORY_LABELS: Record<string, string> = {
  en_common: '英文常用',
  zh_common: '中文常用',
  corpus: '句子与语料',
  mixed_punct: '中英与标点',
  tech: '技术表达',
  num_sym: '数字与符号',
  ngrams_pinyin: '字母与拼音组合',
  finger_drill: '指法专项',
  weak_drill: '动态弱项',
  confusion: '易混键位',
  probe: '摸底探针',
  other: '综合语料'
};

const DIRECTION_TIE_ORDER: Record<AdaptiveDirection, number> = {
  warmup: 0,
  confusion: 1,
  blast: 2,
  transfer: 3
};

const SAFE_BANK_ID_RE = /^[A-Za-z0-9._-]{1,80}$/;

function compareCodeUnits(a: string, b: string): number {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function hasControlOrWhitespace(ch: string): boolean {
  const cp = ch.codePointAt(0);
  if (cp === undefined) return true;
  if (cp <= 0x1f || cp === 0x7f || (cp >= 0x80 && cp <= 0x9f)) return true;
  return /\s/.test(ch);
}

/**
 * Safely parses a `confusion:<expected>:<actual>` request ID without splitting
 * backend display IDs like `confusion-b-v` (since '-' itself can be a key).
 */
export function parseConfusionRequest(
  requestBankId: string
): { expected: string; actual: string } | null {
  if (!requestBankId.startsWith('confusion:')) {
    return null;
  }
  const rest = requestBankId.slice('confusion:'.length);
  const sep = rest.indexOf(':');
  if (sep <= 0 || sep >= rest.length - 1) {
    return null;
  }
  const rawExp = rest.slice(0, sep);
  const rawAct = rest.slice(sep + 1);
  if (rawAct.includes(':')) {
    return null;
  }
  let exp: string;
  let act: string;
  try {
    // The Rust coach sends a literal '%' for Shift+5, alongside callers
    // that pass percent-encoded characters.
    exp = rawExp === '%' ? '%' : decodeURIComponent(rawExp);
    act = rawAct === '%' ? '%' : decodeURIComponent(rawAct);
  } catch {
    return null;
  }
  if (
    Array.from(exp).length !== 1 ||
    Array.from(act).length !== 1 ||
    exp === act ||
    hasControlOrWhitespace(exp) ||
    hasControlOrWhitespace(act)
  ) {
    return null;
  }
  return { expected: exp, actual: act };
}

/**
 * Canonical cooldown key for a confusion pair: sorted codepoints serialized as a
 * JSON array (preserves case and symbols; independent of request direction).
 */
export function canonicalConfusionKey(expected: string, actual: string): string {
  const pair = [expected, actual].sort(compareCodeUnits);
  return JSON.stringify(pair);
}

export function getCanonicalBankKey(requestBankId: string): string | null {
  if (requestBankId.startsWith('confusion:')) {
    const parsed = parseConfusionRequest(requestBankId);
    if (!parsed) return null;
    return canonicalConfusionKey(parsed.expected, parsed.actual);
  }
  if (SAFE_BANK_ID_RE.test(requestBankId) && !requestBankId.startsWith('confusion-')) {
    return requestBankId;
  }
  return null;
}

export function isValidRegularBankId(bankId: string): boolean {
  return (
    SAFE_BANK_ID_RE.test(bankId) &&
    bankId !== '__auto__' &&
    !bankId.startsWith('exam-') &&
    bankId !== 'weak-drill' &&
    bankId !== 'full-benchmark' &&
    !bankId.startsWith('confusion-')
  );
}

export function getCategoryLabel(category: string): string {
  return CATEGORY_LABELS[category] ?? '综合语料';
}

export function categorizeBank(bankId: string): AdaptiveCategory {
  if (bankId.startsWith('confusion:') || bankId.startsWith('[')) {
    return 'confusion';
  }
  if (bankId === 'weak-drill') {
    return 'weak_drill';
  }
  if (bankId === 'full-benchmark') {
    return 'probe';
  }
  const gen = GENERAL_CANDIDATE_MAP.get(bankId);
  if (gen) {
    return gen.category;
  }
  if (FINGER_DRILL_IDS.has(bankId)) {
    return 'finger_drill';
  }
  return 'other';
}

export function seriesOfBank(bankId: string): string {
  return GENERAL_CANDIDATE_MAP.get(bankId)?.series ?? bankId;
}

export function detectPlanMode(plan: AdaptiveCoachPlan | null | undefined): AdaptivePlanMode | null {
  if (!plan || !Array.isArray(plan.stages) || plan.stages.length === 0) {
    return null;
  }
  if (plan.isColdStart) {
    return 'cold_start';
  }
  if (plan.stages.some((s) => s.id.startsWith('adaptive-'))) {
    return 'standard';
  }
  if (plan.stages.some((s) => s.id.startsWith('balanced-'))) {
    return 'balanced';
  }
  return 'passthrough';
}

export function isBankAvailable(
  requestBankId: string,
  metas: ReadonlyArray<WordbankMeta>,
  blockedBankKeys?: ReadonlySet<string>
): boolean {
  if (requestBankId.startsWith('confusion:')) {
    const parsed = parseConfusionRequest(requestBankId);
    if (!parsed) return false;
    const key = canonicalConfusionKey(parsed.expected, parsed.actual);
    return !blockedBankKeys?.has(key);
  }
  if (blockedBankKeys?.has(requestBankId)) {
    return false;
  }
  return metas.some((m) => m.id === requestBankId && m.itemCount > 0);
}

interface DiagnosticCandidate {
  direction: AdaptiveDirection;
  stage: AdaptiveCoachStage;
  requestBankId: string;
  bankKey: string;
  category: AdaptiveCategory;
  isPrimaryWeak: boolean;
}

function directionFromStage(stage: AdaptiveCoachStage): AdaptiveDirection | null {
  switch (stage.id) {
    case 'adaptive-warmup':
      return 'warmup';
    case 'adaptive-confusion':
      return 'confusion';
    case 'adaptive-blast':
      return 'blast';
    case 'adaptive-transfer':
      return 'transfer';
    default:
      return null;
  }
}

function extractDiagnosticCandidates(
  plan: AdaptiveCoachPlan,
  metas: ReadonlyArray<WordbankMeta>,
  blockedBankKeys?: ReadonlySet<string>
): DiagnosticCandidate[] {
  const raw: DiagnosticCandidate[] = [];
  for (const stage of plan.stages) {
    const dir = directionFromStage(stage);
    if (!dir) continue;

    // Never synthesize confusion drills from topConfusion; only accept explicit stage.
    if (dir === 'confusion') {
      const parsed = parseConfusionRequest(stage.bankId);
      if (!parsed) continue;
      const bankKey = canonicalConfusionKey(parsed.expected, parsed.actual);
      if (blockedBankKeys?.has(bankKey)) continue;
      raw.push({
        direction: 'confusion',
        stage,
        requestBankId: stage.bankId,
        bankKey,
        category: 'confusion',
        isPrimaryWeak: true
      });
      continue;
    }

    // Historical performance may include a full assessment. Its special
    // request is valid only for a probe, never a regular transfer stage.
    if (dir !== 'blast' && !isValidRegularBankId(stage.bankId)) continue;
    if (!isBankAvailable(stage.bankId, metas, blockedBankKeys)) {
      continue;
    }

    if (dir === 'warmup') {
      // Without weakFingers, rhythm warmup does not count as weak-finger training.
      if (!plan.weakFingers || plan.weakFingers.length === 0) {
        continue;
      }
      raw.push({
        direction: 'warmup',
        stage,
        requestBankId: stage.bankId,
        bankKey: stage.bankId,
        category: categorizeBank(stage.bankId),
        isPrimaryWeak: true
      });
      continue;
    }

    if (dir === 'blast') {
      if (stage.bankId !== 'weak-drill') continue;
      raw.push({
        direction: 'blast',
        stage,
        requestBankId: stage.bankId,
        bankKey: stage.bankId,
        category: 'weak_drill',
        isPrimaryWeak: true
      });
      continue;
    }

    raw.push({
      direction: 'transfer',
      stage,
      requestBankId: stage.bankId,
      bankKey: stage.bankId,
      category: categorizeBank(stage.bankId),
      isPrimaryWeak: false
    });
  }

  // Sort in canonical tie-break order W, C, B, T and deduplicate by bankKey
  raw.sort((a, b) => DIRECTION_TIE_ORDER[a.direction] - DIRECTION_TIE_ORDER[b.direction]);
  const seenKeys = new Set<string>();
  const deduped: DiagnosticCandidate[] = [];
  for (const cand of raw) {
    if (seenKeys.has(cand.bankKey)) continue;
    seenKeys.add(cand.bankKey);
    deduped.push(cand);
  }
  return deduped;
}

interface HistoryIndex {
  prevRoundNo: number;
  prevRoundBankKeys: Set<string>;
  prevRoundCompletedDirs: Set<AdaptiveDirection>;
  prevRoundLastBankKey: string | null;
  recent2RoundBankKeys: Set<string>;
  categoryCount3: Map<string, number>;
  seriesCount3: Map<string, number>;
  lastBankRound: Map<string, number>;
  lastDirCompletedRound: Map<AdaptiveDirection, number>;
}

function buildHistoryIndex(
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  nextRoundNo: number,
  maxRecentRounds: number
): HistoryIndex {
  const prevRoundNo = nextRoundNo - 1;
  const recent3Start = nextRoundNo - maxRecentRounds;
  const recent2Start = nextRoundNo - 2;

  const prevRoundBankKeys = new Set<string>();
  const prevRoundCompletedDirs = new Set<AdaptiveDirection>();
  const recent2RoundBankKeys = new Set<string>();
  const categoryCount3 = new Map<string, number>();
  const seriesCount3 = new Map<string, number>();
  const lastBankRound = new Map<string, number>();
  const lastDirCompletedRound = new Map<AdaptiveDirection, number>();

  let prevRoundLastBankKey: string | null = null;
  let prevRoundLastIdx = -1;

  for (let i = 0; i < recent.length; i += 1) {
    const rec = recent[i]!;
    if (rec.roundNo >= nextRoundNo) continue;

    const prevLast = lastBankRound.get(rec.bankKey);
    if (prevLast === undefined || rec.roundNo > prevLast) {
      lastBankRound.set(rec.bankKey, rec.roundNo);
    }

    if (rec.roundNo === prevRoundNo) {
      prevRoundBankKeys.add(rec.bankKey);
      // Track last slot in previous round (by slot suffix index if parseable, else array order)
      const dash = rec.slotId.lastIndexOf('-');
      const idx = dash >= 0 ? Number.parseInt(rec.slotId.slice(dash + 1), 10) : i;
      const rank = Number.isFinite(idx) ? idx : i;
      if (rank >= prevRoundLastIdx) {
        prevRoundLastIdx = rank;
        prevRoundLastBankKey = rec.bankKey;
      }
      if (rec.outcome === 'completed' && rec.direction) {
        prevRoundCompletedDirs.add(rec.direction);
      }
    }

    if (rec.roundNo >= recent2Start) {
      recent2RoundBankKeys.add(rec.bankKey);
    }

    if (rec.roundNo >= recent3Start) {
      categoryCount3.set(rec.category, (categoryCount3.get(rec.category) ?? 0) + 1);
      const ser = seriesOfBank(rec.bankKey);
      seriesCount3.set(ser, (seriesCount3.get(ser) ?? 0) + 1);
    }

    if (rec.outcome === 'completed' && rec.direction) {
      const prevDirRound = lastDirCompletedRound.get(rec.direction);
      if (prevDirRound === undefined || rec.roundNo > prevDirRound) {
        lastDirCompletedRound.set(rec.direction, rec.roundNo);
      }
    }
  }

  return {
    prevRoundNo,
    prevRoundBankKeys,
    prevRoundCompletedDirs,
    prevRoundLastBankKey,
    recent2RoundBankKeys,
    categoryCount3,
    seriesCount3,
    lastBankRound,
    lastDirCompletedRound
  };
}

function compareDiagCandidate(a: DiagnosticCandidate, b: DiagnosticCandidate, hist: HistoryIndex): number {
  const aPrevDir = hist.prevRoundCompletedDirs.has(a.direction) ? 1 : 0;
  const bPrevDir = hist.prevRoundCompletedDirs.has(b.direction) ? 1 : 0;
  if (aPrevDir !== bPrevDir) return aPrevDir - bPrevDir;

  const aLastDir = hist.lastDirCompletedRound.get(a.direction) ?? -1;
  const bLastDir = hist.lastDirCompletedRound.get(b.direction) ?? -1;
  if (aLastDir !== bLastDir) return aLastDir - bLastDir;

  const aLastBank = hist.lastBankRound.get(a.bankKey) ?? -1;
  const bLastBank = hist.lastBankRound.get(b.bankKey) ?? -1;
  if (aLastBank !== bLastBank) return aLastBank - bLastBank;

  return DIRECTION_TIE_ORDER[a.direction] - DIRECTION_TIE_ORDER[b.direction];
}

function selectDiagnosticPair(
  candidates: ReadonlyArray<DiagnosticCandidate>,
  hist: HistoryIndex
): DiagnosticCandidate[] {
  // Confusion pair cooldown: at most once in any two consecutive rounds.
  const eligible = candidates.filter((cand) => {
    if (cand.direction === 'confusion' && hist.prevRoundBankKeys.has(cand.bankKey)) {
      return false;
    }
    return true;
  });

  if (eligible.length === 0) {
    return [];
  }

  if (eligible.length === 1) {
    return [eligible[0]!];
  }

  let bestPair: [DiagnosticCandidate, DiagnosticCandidate] | null = null;
  let bestScore: number[] | null = null;

  for (let i = 0; i < eligible.length; i += 1) {
    for (let j = 0; j < eligible.length; j += 1) {
      if (i === j) continue;
      const d1 = eligible[i]!;
      const d2 = eligible[j]!;
      if (d1.direction === d2.direction || d1.bankKey === d2.bankKey) continue;

      const lacksPrimary = d1.isPrimaryWeak || d2.isPrimaryWeak ? 0 : 1;
      const d1BoundaryHit =
        hist.prevRoundLastBankKey !== null && d1.bankKey === hist.prevRoundLastBankKey ? 1 : 0;
      const prevBankHits =
        (hist.prevRoundBankKeys.has(d1.bankKey) ? 1 : 0) +
        (hist.prevRoundBankKeys.has(d2.bankKey) ? 1 : 0);
      const prevDirHits =
        (hist.prevRoundCompletedDirs.has(d1.direction) ? 1 : 0) +
        (hist.prevRoundCompletedDirs.has(d2.direction) ? 1 : 0);

      const lastDir1 = hist.lastDirCompletedRound.get(d1.direction) ?? -1;
      const lastDir2 = hist.lastDirCompletedRound.get(d2.direction) ?? -1;
      const lastBank1 = hist.lastBankRound.get(d1.bankKey) ?? -1;
      const lastBank2 = hist.lastBankRound.get(d2.bankKey) ?? -1;

      const d1Order = compareDiagCandidate(d1, d2, hist) <= 0 ? 0 : 1;

      const score = [
        lacksPrimary,
        d1BoundaryHit,
        prevBankHits,
        prevDirHits,
        lastDir1 + lastDir2,
        lastBank1 + lastBank2,
        d1Order,
        Math.min(DIRECTION_TIE_ORDER[d1.direction], DIRECTION_TIE_ORDER[d2.direction]),
        Math.max(DIRECTION_TIE_ORDER[d1.direction], DIRECTION_TIE_ORDER[d2.direction]),
        DIRECTION_TIE_ORDER[d1.direction]
      ];

      if (!bestScore || compareNumberTuples(score, bestScore) < 0) {
        bestScore = score;
        bestPair = [d1, d2];
      }
    }
  }

  if (bestPair) {
    return bestPair;
  }

  const sorted = [...eligible].sort((a, b) => compareDiagCandidate(a, b, hist));
  return [sorted[0]!];
}

function compareNumberTuples(a: ReadonlyArray<number>, b: ReadonlyArray<number>): number {
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i]! !== b[i]!) return a[i]! - b[i]!;
  }
  return a.length - b.length;
}

function getAvailableGeneralCandidates(
  metas: ReadonlyArray<WordbankMeta>,
  blockedBankKeys?: ReadonlySet<string>
): GeneralCandidateDef[] {
  return GENERAL_CANDIDATES.filter((def) => isBankAvailable(def.id, metas, blockedBankKeys));
}

function pickGeneralBank(
  pool: ReadonlyArray<GeneralCandidateDef>,
  hist: HistoryIndex,
  roundNo: number,
  usedBankKeys: ReadonlySet<string>,
  inRoundCategories: ReadonlyMap<string, number>,
  inRoundSeries: ReadonlyMap<string, number>,
  avoidCategories: ReadonlySet<string>,
  forbidBoundaryKey: string | null,
  requireNovel: boolean
): GeneralCandidateDef | null {
  const base = pool.filter((def) => !usedBankKeys.has(def.id));
  if (base.length === 0) return null;

  // Deterministic circular offset order across stable sorted bank IDs
  const idSorted = [...base].sort((a, b) => compareCodeUnits(a.id, b.id));
  const len = idSorted.length;
  const offset = len > 0 ? (((roundNo - 1) % len) + len) % len : 0;
  const rankMap = new Map<string, number>();
  for (let i = 0; i < len; i += 1) {
    const rotatedRank = (i - offset + len) % len;
    rankMap.set(idSorted[i]!.id, rotatedRank);
  }

  const levels: Array<(def: GeneralCandidateDef) => boolean> = [
    (def) =>
      (!forbidBoundaryKey || def.id !== forbidBoundaryKey) &&
      !hist.recent2RoundBankKeys.has(def.id) &&
      !avoidCategories.has(def.category),
    (def) =>
      (!forbidBoundaryKey || def.id !== forbidBoundaryKey) &&
      !hist.prevRoundBankKeys.has(def.id) &&
      !avoidCategories.has(def.category),
    (def) =>
      (!forbidBoundaryKey || def.id !== forbidBoundaryKey) &&
      !hist.prevRoundBankKeys.has(def.id),
    (def) =>
      (!forbidBoundaryKey || def.id !== forbidBoundaryKey) &&
      !avoidCategories.has(def.category),
    (def) => !forbidBoundaryKey || def.id !== forbidBoundaryKey,
    () => true
  ];

  const effectiveLevels = requireNovel
    ? levels.slice(0, 3).map((pred) => (def: GeneralCandidateDef) => !hist.prevRoundBankKeys.has(def.id) && pred(def))
    : levels;

  for (const predicate of effectiveLevels) {
    const filtered = base.filter(predicate);
    if (filtered.length === 0) continue;

    filtered.sort((a, b) => {
      const aCat = (hist.categoryCount3.get(a.category) ?? 0) + (inRoundCategories.get(a.category) ?? 0);
      const bCat = (hist.categoryCount3.get(b.category) ?? 0) + (inRoundCategories.get(b.category) ?? 0);
      if (aCat !== bCat) return aCat - bCat;

      const aSer = (hist.seriesCount3.get(a.series) ?? 0) + (inRoundSeries.get(a.series) ?? 0);
      const bSer = (hist.seriesCount3.get(b.series) ?? 0) + (inRoundSeries.get(b.series) ?? 0);
      if (aSer !== bSer) return aSer - bSer;

      const aLast = hist.lastBankRound.get(a.id) ?? -1;
      const bLast = hist.lastBankRound.get(b.id) ?? -1;
      if (aLast !== bLast) return aLast - bLast;

      return (rankMap.get(a.id) ?? 0) - (rankMap.get(b.id) ?? 0);
    });
    return filtered[0]!;
  }

  return null;
}

function addCount(map: Map<string, number>, key: string): void {
  map.set(key, (map.get(key) ?? 0) + 1);
}

function subCount(map: Map<string, number>, key: string): void {
  const next = (map.get(key) ?? 0) - 1;
  if (next <= 0) map.delete(key);
  else map.set(key, next);
}

function makeSlotId(roundNo: number, slotIndex: number): string {
  return `${roundNo}-${slotIndex}`;
}

function planStandardRound(
  plan: AdaptiveCoachPlan,
  metas: ReadonlyArray<WordbankMeta>,
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  roundNo: number,
  config: AdaptiveRotationConfig,
  blockedBankKeys?: ReadonlySet<string>
): AdaptiveSlot[] {
  const hist = buildHistoryIndex(recent, roundNo, config.maxRecentRounds);
  const diagCandidates = extractDiagnosticCandidates(plan, metas, blockedBankKeys);
  const pickedDiag = selectDiagnosticPair(diagCandidates, hist);

  const allGeneral = getAvailableGeneralCandidates(metas, blockedBankKeys);
  const appPool = allGeneral.filter((d) => d.allowApplication);
  const explorePool = allGeneral.filter((d) => d.allowExplore);

  // Build up to 4 positions: [focus(0), application(1), review(2), explore(3)]
  const chosen: Array<AdaptiveSlot | null> = [null, null, null, null];
  const usedBankKeys = new Set<string>();
  const inRoundCategories = new Map<string, number>();
  const inRoundSeries = new Map<string, number>();

  const registerPick = (pos: number, slot: Omit<AdaptiveSlot, 'slotId'>) => {
    chosen[pos] = { ...slot, slotId: makeSlotId(roundNo, pos) };
    usedBankKeys.add(slot.bankKey);
    addCount(inRoundCategories, slot.category);
    addCount(inRoundSeries, seriesOfBank(slot.bankKey));
  };

  // Fill diagnostic slots first (positions 0 and 2) so general picks never starve rare drills.
  if (pickedDiag[0]) {
    const d0 = pickedDiag[0];
    registerPick(0, {
      role: 'focus',
      direction: d0.direction,
      sourceStageId: d0.stage.id,
      requestBankId: d0.requestBankId,
      bankKey: d0.bankKey,
      category: d0.category,
      targetLines: config.standardTargetLines
    });
  }
  if (pickedDiag[1]) {
    const d1 = pickedDiag[1];
    registerPick(2, {
      role: 'review',
      direction: d1.direction,
      sourceStageId: d1.stage.id,
      requestBankId: d1.requestBankId,
      bankKey: d1.bankKey,
      category: d1.category,
      targetLines: config.standardTargetLines
    });
  }

  // Fill general slots: application(1), explore(3), then any empty fallback focus(0)/review(2)
  const appAvoid = new Set<string>();
  const appPick = pickGeneralBank(
    appPool.length > 0 ? appPool : explorePool,
    hist,
    roundNo,
    usedBankKeys,
    inRoundCategories,
    inRoundSeries,
    appAvoid,
    null,
    false
  );
  if (appPick) {
    registerPick(1, {
      role: 'application',
      requestBankId: appPick.id,
      bankKey: appPick.id,
      category: appPick.category,
      targetLines: config.standardTargetLines
    });
  }

  const exploreAvoid = new Set<string>();
  if (chosen[1]) {
    exploreAvoid.add(chosen[1].category);
  }
  const explorePick = pickGeneralBank(
    explorePool,
    hist,
    roundNo,
    usedBankKeys,
    inRoundCategories,
    inRoundSeries,
    exploreAvoid,
    null,
    false
  );
  if (explorePick) {
    registerPick(3, {
      role: 'explore',
      requestBankId: explorePick.id,
      bankKey: explorePick.id,
      category: explorePick.category,
      targetLines: config.standardTargetLines
    });
  }

  // Fill missing diagnostic positions as explicit general fallback ('综合巩固')
  for (const pos of [0, 2] as const) {
    if (chosen[pos]) continue;
    const role: AdaptiveRole = pos === 0 ? 'focus' : 'review';
    const fbPick = pickGeneralBank(
      explorePool,
      hist,
      roundNo,
      usedBankKeys,
      inRoundCategories,
      inRoundSeries,
      new Set(),
      pos === 0 ? hist.prevRoundLastBankKey : null,
      false
    );
    if (fbPick) {
      registerPick(pos, {
        role,
        requestBankId: fbPick.id,
        bankKey: fbPick.id,
        category: fbPick.category,
        targetLines: config.standardTargetLines
      });
    }
  }

  const compact = chosen.filter((s): s is AdaptiveSlot => s !== null);

  // Check novelty constraint (>= minNovelBanksPerRound vs previous round)
  if (hist.prevRoundBankKeys.size > 0 && compact.length > 0) {
    const countNovel = () =>
      compact.reduce((acc, s) => acc + (hist.prevRoundBankKeys.has(s.bankKey) ? 0 : 1), 0);
    if (countNovel() < config.minNovelBanksPerRound) {
      // Replace non-diagnostic slots first, preserving diagnostic quotas.
      const replaceableIndices = compact
        .map((s, idx) => ({ s, idx }))
        .filter(({ s }) => !s.direction && hist.prevRoundBankKeys.has(s.bankKey))
        .map(({ idx }) => idx);
      for (const idx of replaceableIndices) {
        if (countNovel() >= config.minNovelBanksPerRound) break;
        const cur = compact[idx]!;
        const poolForSlot = cur.role === 'application' && appPool.length > 0 ? appPool : explorePool;
        const avoidCats = new Set<string>();
        if (cur.role === 'explore') {
          const appSlot = compact.find((s) => s.role === 'application');
          if (appSlot) avoidCats.add(appSlot.category);
        }
        subCount(inRoundCategories, cur.category);
        subCount(inRoundSeries, seriesOfBank(cur.bankKey));
        usedBankKeys.delete(cur.bankKey);
        const replacement = pickGeneralBank(
          poolForSlot,
          hist,
          roundNo,
          usedBankKeys,
          inRoundCategories,
          inRoundSeries,
          avoidCats,
          idx === 0 ? hist.prevRoundLastBankKey : null,
          true
        );
        if (replacement) {
          compact[idx] = {
            ...cur,
            requestBankId: replacement.id,
            bankKey: replacement.id,
            category: replacement.category
          };
          usedBankKeys.add(replacement.id);
          addCount(inRoundCategories, replacement.category);
          addCount(inRoundSeries, replacement.series);
        } else {
          usedBankKeys.add(cur.bankKey);
          addCount(inRoundCategories, cur.category);
          addCount(inRoundSeries, seriesOfBank(cur.bankKey));
        }
      }
    }
  }

  // Enforce cross-round boundary constraint: first bank of round != last bank of previous round
  if (
    compact.length > 1 &&
    hist.prevRoundLastBankKey !== null &&
    compact[0]!.bankKey === hist.prevRoundLastBankKey
  ) {
    const swapIdx = compact.findIndex(
      (s, i) => i > 0 && s.bankKey !== hist.prevRoundLastBankKey
    );
    if (swapIdx > 0) {
      const tmp = compact[0]!;
      compact[0] = compact[swapIdx]!;
      compact[swapIdx] = tmp;
    }
  }

  // Re-index slotIds sequentially within this round
  return compact.map((s, idx) => ({
    ...s,
    slotId: makeSlotId(roundNo, idx)
  }));
}

function planColdStartRound(
  plan: AdaptiveCoachPlan,
  metas: ReadonlyArray<WordbankMeta>,
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  roundNo: number,
  config: AdaptiveRotationConfig,
  blockedBankKeys?: ReadonlySet<string>
): AdaptiveSlot[] {
  const hist = buildHistoryIndex(recent, roundNo, config.maxRecentRounds);
  const allGeneral = getAvailableGeneralCandidates(metas, blockedBankKeys);
  const used = new Set<string>();
  const inCats = new Map<string, number>();
  const inSer = new Map<string, number>();
  const slots: AdaptiveSlot[] = [];

  for (const st of plan.stages) {
    let bankId = st.bankId;
    if (!isBankAvailable(bankId, metas, blockedBankKeys) || used.has(bankId)) {
      const lanePool = st.id.includes('zh')
        ? allGeneral.filter((d) => d.balancedLane === 'zh')
        : st.id.includes('en')
          ? allGeneral.filter((d) => d.balancedLane === 'en')
          : allGeneral;
      const fb = pickGeneralBank(
        lanePool.length > 0 ? lanePool : allGeneral,
        hist,
        roundNo,
        used,
        inCats,
        inSer,
        new Set(),
        slots.length === 0 ? hist.prevRoundLastBankKey : null,
        false
      );
      if (!fb) continue;
      bankId = fb.id;
    }
    const key = getCanonicalBankKey(bankId);
    if (!key || used.has(key)) continue;
    const cat = categorizeBank(bankId);
    const targetLines = Math.max(1, Math.min(30, Math.floor(st.targetLines || 2)));
    slots.push({
      slotId: makeSlotId(roundNo, slots.length),
      role: 'probe',
      sourceStageId: bankId === st.bankId ? st.id : undefined,
      requestBankId: bankId,
      bankKey: key,
      category: cat,
      targetLines
    });
    used.add(key);
    addCount(inCats, cat);
    addCount(inSer, seriesOfBank(key));
  }

  return slots;
}

function planBalancedRound(
  metas: ReadonlyArray<WordbankMeta>,
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  roundNo: number,
  config: AdaptiveRotationConfig,
  blockedBankKeys?: ReadonlySet<string>
): AdaptiveSlot[] {
  const hist = buildHistoryIndex(recent, roundNo, config.maxRecentRounds);
  const allGeneral = getAvailableGeneralCandidates(metas, blockedBankKeys);
  const lanes: Array<'en' | 'zh' | 'mixed'> = ['en', 'zh', 'mixed'];
  const used = new Set<string>();
  const inCats = new Map<string, number>();
  const inSer = new Map<string, number>();
  const slots: AdaptiveSlot[] = [];

  for (const lane of lanes) {
    const lanePool = allGeneral.filter((d) => d.balancedLane === lane);
    if (lanePool.length === 0) continue;
    const pick = pickGeneralBank(
      lanePool,
      hist,
      roundNo,
      used,
      inCats,
      inSer,
      new Set(),
      slots.length === 0 ? hist.prevRoundLastBankKey : null,
      false
    );
    if (!pick) continue;
    slots.push({
      slotId: makeSlotId(roundNo, slots.length),
      role: 'balanced',
      requestBankId: pick.id,
      bankKey: pick.id,
      category: pick.category,
      targetLines: config.balancedTargetLines
    });
    used.add(pick.id);
    addCount(inCats, pick.category);
    addCount(inSer, pick.series);
  }

  if (
    slots.length > 1 &&
    hist.prevRoundLastBankKey !== null &&
    slots[0]!.bankKey === hist.prevRoundLastBankKey
  ) {
    const swapIdx = slots.findIndex((s, i) => i > 0 && s.bankKey !== hist.prevRoundLastBankKey);
    if (swapIdx > 0) {
      const tmp = slots[0]!;
      slots[0] = slots[swapIdx]!;
      slots[swapIdx] = tmp;
    }
  }

  return slots.map((s, idx) => ({
    ...s,
    slotId: makeSlotId(roundNo, idx)
  }));
}

function planPassthroughRound(
  plan: AdaptiveCoachPlan,
  metas: ReadonlyArray<WordbankMeta>,
  roundNo: number,
  blockedBankKeys?: ReadonlySet<string>
): AdaptiveSlot[] {
  const used = new Set<string>();
  const slots: AdaptiveSlot[] = [];
  for (const st of plan.stages) {
    if (!isBankAvailable(st.bankId, metas, blockedBankKeys)) continue;
    const key = getCanonicalBankKey(st.bankId);
    if (!key || used.has(key)) continue;
    const role: AdaptiveRole =
      st.bankId === 'full-benchmark'
        ? 'probe'
        : st.bankId === 'weak-drill' || st.bankId.startsWith('confusion:')
          ? 'focus'
          : 'balanced';
    slots.push({
      slotId: makeSlotId(roundNo, slots.length),
      role,
      sourceStageId: st.id,
      requestBankId: st.bankId,
      bankKey: key,
      category: categorizeBank(st.bankId),
      targetLines: Math.max(1, Math.min(30, Math.floor(st.targetLines || 3)))
    });
    used.add(key);
  }
  return slots;
}

export function planAdaptiveRound(
  plan: AdaptiveCoachPlan | null | undefined,
  metas: ReadonlyArray<WordbankMeta>,
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  roundNo: number,
  options?: {
    config?: Partial<AdaptiveRotationConfig>;
    blockedBankKeys?: ReadonlySet<string>;
  }
): { mode: AdaptivePlanMode | null; slots: AdaptiveSlot[] } {
  const mode = detectPlanMode(plan);
  if (!mode || !plan) {
    return { mode: null, slots: [] };
  }
  const config: AdaptiveRotationConfig = {
    ...DEFAULT_ADAPTIVE_CONFIG,
    ...options?.config
  };
  const blocked = options?.blockedBankKeys;

  switch (mode) {
    case 'cold_start':
      return {
        mode,
        slots: planColdStartRound(plan, metas, recent, roundNo, config, blocked)
      };
    case 'balanced':
      return {
        mode,
        slots: planBalancedRound(metas, recent, roundNo, config, blocked)
      };
    case 'standard':
      return {
        mode,
        slots: planStandardRound(plan, metas, recent, roundNo, config, blocked)
      };
    case 'passthrough':
      return {
        mode,
        slots: planPassthroughRound(plan, metas, roundNo, blocked)
      };
  }
}

/**
 * Picks up to `limit` distinct same-role fallback banks when a scheduled slot
 * fails to load or is empty/deleted (bounded retry, never returns metas[0] blindly).
 */
export function pickFallbackBanksForSlot(
  slot: AdaptiveSlot,
  metas: ReadonlyArray<WordbankMeta>,
  recent: ReadonlyArray<AdaptiveRecentRecord>,
  roundNo: number,
  usedInRound: ReadonlySet<string>,
  blockedBankKeys: ReadonlySet<string>,
  limit = 2
): AdaptiveSlot[] {
  const hist = buildHistoryIndex(recent, roundNo, DEFAULT_ADAPTIVE_CONFIG.maxRecentRounds);
  const allGeneral = getAvailableGeneralCandidates(metas, blockedBankKeys);
  const pool =
    slot.role === 'application'
      ? allGeneral.filter((d) => d.allowApplication)
      : slot.role === 'balanced'
        ? (() => {
            const curMeta = metas.find((m) => m.id === slot.requestBankId);
            const curDef = GENERAL_CANDIDATE_MAP.get(slot.requestBankId);
            const lane = curDef?.balancedLane ?? curMeta?.mode;
            const matching = allGeneral.filter((d) => d.balancedLane === lane);
            return matching.length > 0 ? matching : allGeneral;
          })()
        : allGeneral;

  const used = new Set(usedInRound);
  used.add(slot.bankKey);
  const inCats = new Map<string, number>();
  const inSer = new Map<string, number>();
  const out: AdaptiveSlot[] = [];

  for (let i = 0; i < limit; i += 1) {
    const pick = pickGeneralBank(
      pool.length > 0 ? pool : allGeneral,
      hist,
      roundNo,
      used,
      inCats,
      inSer,
      new Set(),
      null,
      false
    );
    if (!pick) break;
    out.push({
      slotId: slot.slotId,
      role: slot.role,
      requestBankId: pick.id,
      bankKey: pick.id,
      category: pick.category,
      targetLines: slot.targetLines
    });
    used.add(pick.id);
    addCount(inCats, pick.category);
    addCount(inSer, pick.series);
  }
  return out;
}

export function getSlotRoleTitle(slot: AdaptiveSlot): string {
  switch (slot.role) {
    case 'focus':
      if (!slot.direction) return '综合巩固';
      if (slot.direction === 'warmup') return '弱指热身';
      if (slot.direction === 'confusion') return '易混纠正';
      if (slot.direction === 'blast') return '动态弱项';
      return '场景巩固';
    case 'review':
      if (!slot.direction) return '综合巩固';
      if (slot.direction === 'warmup') return '弱指回访';
      if (slot.direction === 'confusion') return '易混回访';
      if (slot.direction === 'blast') return '弱项回访';
      return '场景巩固';
    case 'application':
      return '实战应用';
    case 'explore':
      return '内容拓展';
    case 'probe':
      return '摸底探针';
    case 'balanced': {
      const def = GENERAL_CANDIDATE_MAP.get(slot.requestBankId);
      if (def?.balancedLane === 'en') return '英文巩固';
      if (def?.balancedLane === 'zh') return '中文拓展';
      return '综合实战';
    }
  }
}

export function getSlotBankDisplayName(
  slot: AdaptiveSlot,
  metas: ReadonlyArray<WordbankMeta>
): string {
  if (slot.requestBankId.startsWith('confusion:')) {
    const parsed = parseConfusionRequest(slot.requestBankId);
    if (parsed) return `${parsed.expected} / ${parsed.actual} 混淆专练`;
  }
  return metas.find((m) => m.id === slot.requestBankId)?.name ?? slot.requestBankId;
}

export interface AdaptiveSlotCopy {
  roleTitle: string;
  bankName: string;
  stageHeader: string;
  shortPill: string;
  reason: string;
  tip: string;
}

/**
 * Generates grounded UI labels and reasons strictly from slot metadata, current
 * plan (only when the stage ID AND bank ID match, never reusing replaced stage copy),
 * and recent round history.
 */
export function describeAdaptiveSlot(
  slot: AdaptiveSlot,
  roundNo: number,
  slotIndex: number,
  totalSlots: number,
  metas: ReadonlyArray<WordbankMeta>,
  plan: AdaptiveCoachPlan | null | undefined,
  recent: ReadonlyArray<AdaptiveRecentRecord>
): AdaptiveSlotCopy {
  const roleTitle = getSlotRoleTitle(slot);
  const bankName = getSlotBankDisplayName(slot, metas);
  const stageHeader = `智能强化 · 第 ${Math.max(1, roundNo)} 轮 · ${slotIndex + 1}/${Math.max(1, totalSlots)} · ${roleTitle}`;
  const shortPill = `${slotIndex + 1}. ${roleTitle}`;

  const matchedStage =
    slot.sourceStageId && plan
      ? plan.stages.find((s) => s.id === slot.sourceStageId && s.bankId === slot.requestBankId)
      : undefined;

  if (slot.direction === 'confusion') {
    const parsed = parseConfusionRequest(slot.requestBankId);
    if (parsed) {
      const top = plan?.topConfusion;
      const matchesCount =
        top &&
        ((top.expected === parsed.expected && top.actual === parsed.actual) ||
          (top.expected === parsed.actual && top.actual === parsed.expected));
      const reason =
        matchesCount && top.count > 0
          ? `最近 ${parsed.expected} 和 ${parsed.actual} 容易按混（误触 ${top.count} 次），这组集中练习两键切换。`
          : `近期存在 ${parsed.expected} 与 ${parsed.actual} 混淆倾向，这组集中练习两键切换。`;
      return {
        roleTitle,
        bankName,
        stageHeader,
        shortPill,
        reason,
        tip: matchedStage?.tip ?? reason
      };
    }
  }

  if (slot.direction === 'warmup') {
    const reason =
      matchedStage?.reason && matchedStage.reason.trim().length > 0
        ? matchedStage.reason
        : '根据近期弱指诊断安排的针对性热身。';
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: matchedStage?.tip || reason
    };
  }

  if (slot.direction === 'blast') {
    const reason = '根据近期错键与慢连击生成的动态弱项强化。';
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: matchedStage?.tip || reason
    };
  }

  if (slot.direction === 'transfer') {
    const reason = '结合近期表现安排的场景巩固，把指法节奏迁入真实输入。';
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: matchedStage?.tip || reason
    };
  }

  if (slot.role === 'probe') {
    const reason = matchedStage?.reason || '冷启动基准采集，帮助建立初始指法画像。';
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: matchedStage?.tip || reason
    };
  }

  if (slot.role === 'balanced') {
    const reason = `当前各指节奏均衡，轮换到${bankName}保持手感。`;
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: reason
    };
  }

  if (slot.role === 'focus' || slot.role === 'review') {
    const reason = `当前没有更多可用的有效专项，安排${bankName}做综合巩固。`;
    return {
      roleTitle,
      bankName,
      stageHeader,
      shortPill,
      reason,
      tip: reason
    };
  }

  // Grounded reason for application / explore based on recent 2 completed/skipped rounds
  const prev2 = recent.filter((r) => r.roundNo >= roundNo - 2 && r.roundNo < roundNo);
  const seenBankRecently = prev2.some((r) => r.bankKey === slot.bankKey);
  const catCounts = new Map<string, number>();
  for (const r of prev2) {
    if (r.category === slot.category) continue;
    if (
      r.category === 'num_sym' ||
      r.category === 'mixed_punct' ||
      r.category === 'tech' ||
      r.category === 'en_common' ||
      r.category === 'zh_common' ||
      r.category === 'corpus' ||
      r.category === 'ngrams_pinyin'
    ) {
      catCounts.set(r.category, (catCounts.get(r.category) ?? 0) + 1);
    }
  }
  let topCat: string | null = null;
  let topCatCnt = 0;
  for (const [cat, cnt] of catCounts.entries()) {
    if (cnt > topCatCnt || (cnt === topCatCnt && topCat !== null && compareCodeUnits(cat, topCat) < 0)) {
      topCat = cat;
      topCatCnt = cnt;
    }
  }

  let reason: string;
  if (slot.role === 'explore' && topCat && topCatCnt >= 2 && !seenBankRecently) {
    reason = `最近两轮练过不少${getCategoryLabel(topCat)}，这组换成${bankName}。`;
  } else if (!seenBankRecently && prev2.length > 0) {
    reason = `近期较少练习${getCategoryLabel(slot.category)}，这组安排${bankName}。`;
  } else if (slot.role === 'application') {
    reason = `将指法节奏迁移到${getCategoryLabel(slot.category)}的实战输入。`;
  } else {
    reason = `拓展练习${bankName}，增加内容多样性。`;
  }

  return {
    roleTitle,
    bankName,
    stageHeader,
    shortPill,
    reason,
    tip: reason
  };
}

export function formatRoundSummary(
  roundNo: number,
  recent: ReadonlyArray<AdaptiveRecentRecord>
): string {
  const completed = recent.filter((r) => r.roundNo === roundNo && r.outcome === 'completed');
  const skipped = recent.filter((r) => r.roundNo === roundNo && r.outcome === 'skipped');
  const uniqueCompleted = new Set(completed.map((r) => r.bankKey));
  const focusCount = completed.filter((r) => Boolean(r.direction)).length;
  if (completed.length === 0) {
    return skipped.length > 0
      ? `本轮已跳过 ${skipped.length} 个阶段，正在准备下一轮。`
      : '本轮已结束。';
  }
  const skipPart = skipped.length > 0 ? `（跳过 ${skipped.length} 个）` : '';
  if (focusCount > 0) {
    return `本轮练了 ${uniqueCompleted.size} 个词库${skipPart}，其中 ${focusCount} 个是专项练习。`;
  }
  return `本轮练了 ${uniqueCompleted.size} 个词库${skipPart}。`;
}
