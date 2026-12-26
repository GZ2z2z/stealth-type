import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Check,
  Flame,
  Hand,
  LogOut,
  RotateCcw,
  SkipForward,
  Sparkles,
  Trophy,
  Volume2,
  VolumeX
} from 'lucide-react';
import { api, isTauriEnv } from '../api';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { EventQueue } from '../utils/eventQueue';
import { KeyboardHandGuide } from '../components/KeyboardHandGuide';
import { RankEmblem } from '../components/RankEmblem';
import { TypingCanvas } from '../components/TypingCanvas';
import {
  AUTO_COACH_STAGES,
  AutoCoach,
  loadAutoCoachSnapshot,
  saveAutoCoachSnapshot
} from '../typing/autoCoach';
import {
  FINGER_NAMES,
  isOverShiftError,
  isWrongHandShift,
  resolvePressedKeyId,
  resolveReleaseKeyIds
} from '../typing/fingerMap';
import { SessionEngine, type SessionSnapshot, type SessionSummary } from '../typing/sessionEngine';
import { ALL_SOUND_PROFILES, normalizeSoundProfile, sharedSoundEngine } from '../typing/soundEngine';
import type {
  AdaptiveCoachPlan,
  DeskThemeId,
  HandMaterialId,
  HintMode,
  KeyEffectId,
  PracticePrefs,
  PracticeViewProps,
  RankExamResult,
  RankExamSession,
  RankExamSubmission,
  RankTierId,
  SoundProfile,
  TypingEventPayload,
  WordbankData,
  WordbankMeta
} from '../types';

const PREFS_STORAGE_KEY = 'stealthtype.practicePrefs.v1';
const SPEED_UNIT_EVENT = 'stealthtype:speed-unit';
const AUTO_OPTION_VALUE = '__auto__';
const MANUAL_SET_SIZE = 6;
const SMART_HINT_DELAY_MS = 900;
const FLUSH_INTERVAL_MS = 5000;
const WRONG_SHIFT_COOLDOWN_MS = 2200;

const PINNED_BANK_IDS = new Set([
  'num-pure',
  'sym-pure',
  'num-ladder',
  'pinky-symbols',
  'right-shift',
  'left-shift',
  'weak-drill'
]);

const SOUND_PROFILE_LABELS: Record<SoundProfile, string> = {
  thock: '沉闷',
  click: '清脆',
  soft: '轻柔',
  marble: '麻将音',
  tactile: '茶轴',
  typewriter: '打字机',
  creamy: '麻薯',
  crystal: '冰晶'
};

const STAGE_SHORT_LABELS: readonly string[] = [
  '1. 纯数字',
  '2. 纯符号',
  '3. 右 Shift',
  '4. 左 Shift',
  '5. 强化弱项',
  '6. 英文代码',
  '7. 中文混打'
];

const DEFAULT_PREFS: PracticePrefs = {
  showHands: true,
  activeHandOnly: false,
  showPinyin: true,
  showGloss: true,
  soundEnabled: false,
  soundVolume: 0.75,
  soundProfile: 'thock',
  hintMode: 'always',
  autoMode: true,
  selectedBankId: 'zh-common',
  speedUnit: 'cpm'
};

interface CompletedSetState {
  summary: SessionSummary;
  bankName: string;
  stageLabel: string | null;
  nextStageLabel: string | null;
  dailyRoundCompleted: boolean;
  isAuto: boolean;
  earnedXp: number;
}

interface ReplayStageContext {
  bankId: string;
  bankName: string;
  targetLines: number;
  label: string;
}

function normalizeDeskTheme(id: string | undefined): DeskThemeId {
  if (
    id === 'matcha' ||
    id === 'graphite' ||
    id === 'sunset' ||
    id === 'lavender' ||
    id === 'ocean' ||
    id === 'sakura' ||
    id === 'porcelain'
  ) {
    return id;
  }
  return 'porcelain';
}

function normalizeHandMaterial(id: string | undefined): HandMaterialId {
  if (
    id === 'aurora' ||
    id === 'ember' ||
    id === 'obsidian_gold' ||
    id === 'jade_glass' ||
    id === 'rose_quartz' ||
    id === 'cobalt_neon' ||
    id === 'frost'
  ) {
    return id;
  }
  return 'frost';
}

function normalizeKeyEffect(id: string | undefined): KeyEffectId {
  if (
    id === 'aqua_ripple' ||
    id === 'spark_firework' ||
    id === 'plasma_ring' ||
    id === 'sakura_petals' ||
    id === 'cyber_matrix' ||
    id === 'starlight_burst' ||
    id === 'ink_splash' ||
    id === 'lightning_arc'
  ) {
    return id;
  }
  return 'none';
}

function estimateSessionXp(
  totalKeystrokes: number,
  completedLines: number,
  highPrecisionLines: number
): number {
  return Math.floor(Math.max(0, totalKeystrokes) / 20) + completedLines * 6 + highPrecisionLines * 12;
}

function loadPrefs(): PracticePrefs {
  try {
    if (typeof localStorage === 'undefined') {
      return DEFAULT_PREFS;
    }
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return DEFAULT_PREFS;
    }
    const parsed = JSON.parse(raw) as Partial<PracticePrefs>;
    const hintMode: HintMode =
      parsed.hintMode === 'smart' || parsed.hintMode === 'off' || parsed.hintMode === 'always'
        ? parsed.hintMode
        : DEFAULT_PREFS.hintMode;
    const soundProfile = normalizeSoundProfile(parsed.soundProfile);
    const rawVol =
      typeof parsed.soundVolume === 'number' && Number.isFinite(parsed.soundVolume)
        ? Math.max(0, Math.min(1, parsed.soundVolume))
        : (DEFAULT_PREFS.soundVolume ?? 0.75);

    return {
      activeHandOnly: parsed.activeHandOnly === true,
      showHands: typeof parsed.showHands === 'boolean' ? parsed.showHands : DEFAULT_PREFS.showHands,
      showPinyin: typeof parsed.showPinyin === 'boolean' ? parsed.showPinyin : DEFAULT_PREFS.showPinyin,
      showGloss: typeof parsed.showGloss === 'boolean' ? parsed.showGloss : DEFAULT_PREFS.showGloss,
      soundEnabled:
        typeof parsed.soundEnabled === 'boolean' ? parsed.soundEnabled : DEFAULT_PREFS.soundEnabled,
      soundVolume: rawVol,
      soundProfile,
      hintMode,
      autoMode: typeof parsed.autoMode === 'boolean' ? parsed.autoMode : DEFAULT_PREFS.autoMode,
      selectedBankId:
        typeof parsed.selectedBankId === 'string' && parsed.selectedBankId.length > 0
          ? parsed.selectedBankId
          : DEFAULT_PREFS.selectedBankId,
      speedUnit: parsed.speedUnit === 'wpm' ? 'wpm' : 'cpm'
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

function savePrefs(prefs: PracticePrefs): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
    }
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Slices `count` items starting at `offset`, wrapping around when a bank has fewer
 * items than `count` so AutoCoach stages never stall early on small/custom banks.
 */
function pickSetSlice(bank: WordbankData, count: number, offset: number): WordbankData['items'] {
  if (bank.items.length === 0) {
    return [];
  }
  const size = Math.max(1, count);
  const out: WordbankData['items'] = [];
  for (let i = 0; i < size; i += 1) {
    out.push(bank.items[(offset + i) % bank.items.length]);
  }
  return out;
}

function resolveAvailableBankId(requestedId: string, metas: WordbankMeta[], stageIndex?: number): string {
  if (
    requestedId.startsWith('confusion:') ||
    requestedId === 'full-benchmark' ||
    requestedId === 'weak-drill'
  ) {
    return requestedId;
  }
  if (metas.length === 0) {
    return requestedId;
  }
  if (metas.some((m) => m.id === requestedId)) {
    return requestedId;
  }
  if (typeof stageIndex === 'number') {
    const def = AUTO_COACH_STAGES[stageIndex % AUTO_COACH_STAGES.length];
    const match = def?.bankPool.find((id) => metas.some((m) => m.id === id));
    if (match) {
      return match;
    }
  }
  return metas[0].id;
}

export function PracticeView({
  onNavigate,
  onNavigateOverview,
  theme = 'light',
  initialBankId = null,
  initialBankRequestKey = 0,
  onConsumeInitialBank,
  active = true,
  equipped,
  onSessionCompleted,
  onSessionSynced,
  examTierId = null,
  examRequestKey = 0,
  onConsumeExam,
  onExamFinished
}: PracticeViewProps) {
  const [prefs, setPrefs] = useState<PracticePrefs>(() => loadPrefs());
  const [adaptivePlan, setAdaptivePlan] = useState<AdaptiveCoachPlan | null>(null);
  const [bankMetas, setBankMetas] = useState<WordbankMeta[]>([]);
  const [bankMetasReady, setBankMetasReady] = useState(false);
  const [activeBank, setActiveBank] = useState<WordbankData | null>(null);
  const [sessionItems, setSessionItems] = useState<WordbankData['items']>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [paused, setPaused] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [imeWarning, setImeWarning] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [heldShiftKeyId, setHeldShiftKeyId] = useState<'shift-left' | 'shift-right' | null>(null);
  const [heldKeyIds, setHeldKeyIds] = useState<ReadonlySet<string>>(() => new Set());
  const [stageBanner, setStageBanner] = useState<{ text: string; tone: 'info' | 'warn' } | null>(null);
  const [errorShakeSeq, setErrorShakeSeq] = useState(0);
  const [lastPressed, setLastPressed] = useState<{
    key: string;
    code?: string;
    correct: boolean;
    seq: number;
  } | null>(null);
  const [lastWasError, setLastWasError] = useState(false);
  const [idleTimedOut, setIdleTimedOut] = useState(false);
  const [completedSet, setCompletedSet] = useState<CompletedSetState | null>(null);
  const [modalDismissed, setModalDismissed] = useState(false);
  const [activeExam, setActiveExam] = useState<RankExamSession | null>(null);
  const [examResult, setExamResult] = useState<RankExamResult | null>(null);
  const [examSubmitting, setExamSubmitting] = useState(false);
  const [examSubmitError, setExamSubmitError] = useState<string | null>(null);
  const [coachLabel, setCoachLabel] = useState('');
  const [coachTip, setCoachTip] = useState('');
  const [coachStageTick, setCoachStageTick] = useState(0);
  const [comboPopKey, setComboPopKey] = useState(0);
  const [lineCelebrateSeq, setLineCelebrateSeq] = useState(0);
  const [sessionLinesDone, setSessionLinesDone] = useState(0);
  const [sessionHighPrecLines, setSessionHighPrecLines] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const modalPrimaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const coachRef = useRef<AutoCoach>(AutoCoach.fromSnapshot(loadAutoCoachSnapshot()));
  const engineRef = useRef<SessionEngine | null>(null);
  const sessionStartEmittedRef = useRef(false);
  const [queue] = useState(() => new EventQueue<TypingEventPayload>(api.ingestLocalEvents));
  const closing = useRef(false);
  const loadSeqRef = useRef(0);
  const unmountedRef = useRef(false);
  const pressSeqRef = useRef(0);
  const imeComposingRef = useRef(false);
  const heldShiftRef = useRef<'shift-left' | 'shift-right' | null>(null);
  const heldKeysRef = useRef<Set<string>>(new Set());
  const lastWrongShiftNoticeTsRef = useRef(0);
  const recentAccuraciesRef = useRef<number[]>([]);
  const smartTimerRef = useRef<number | null>(null);
  const bannerTimerRef = useRef<number | null>(null);
  const batchCursorRef = useRef<Record<string, number>>({});
  const stageTargetRef = useRef(MANUAL_SET_SIZE);
  const replayStageRef = useRef<ReplayStageContext | null>(null);
  const lastConsumedBankReqRef = useRef<number>(-1);
  const lastConsumedExamReqRef = useRef<number>(-1);
  const prevActiveRef = useRef(active);
  const prevEquippedSoundRef = useRef<string | undefined>(equipped?.soundPack);
  const sessionLinesRef = useRef(0);
  const sessionHighPrecRef = useRef(0);
  const examLinesCompletedRef = useRef(0);
  const pendingExamSubmissionRef = useRef<RankExamSubmission | null>(null);

  const itemsRef = useRef<WordbankData['items']>([]);
  const indexRef = useRef(0);
  const prefsRef = useRef<PracticePrefs>(prefs);
  const bankMetasRef = useRef<WordbankMeta[]>([]);
  const activeBankRef = useRef<WordbankData | null>(null);
  const pausedRef = useRef(paused);
  const activeRef = useRef(active);
  const completedRef = useRef<CompletedSetState | null>(completedSet);
  const modalDismissedRef = useRef(modalDismissed);
  const activeExamRef = useRef<RankExamSession | null>(activeExam);
  const examResultRef = useRef<RankExamResult | null>(examResult);
  const examSubmittingRef = useRef(examSubmitting);
  const prevComboRef = useRef(0);
  const onSessionCompletedRef = useRef(onSessionCompleted ?? onSessionSynced);
  const onExamFinishedRef = useRef(onExamFinished);

  prefsRef.current = prefs;
  bankMetasRef.current = bankMetas;
  activeBankRef.current = activeBank;
  itemsRef.current = sessionItems;
  indexRef.current = currentIndex;
  pausedRef.current = paused;
  activeRef.current = active;
  completedRef.current = completedSet;
  modalDismissedRef.current = modalDismissed;
  activeExamRef.current = activeExam;
  examResultRef.current = examResult;
  examSubmittingRef.current = examSubmitting;
  onSessionCompletedRef.current = onSessionCompleted ?? onSessionSynced;
  onExamFinishedRef.current = onExamFinished;

  const handMaterial = normalizeHandMaterial(equipped?.handMaterial);
  const deskTheme = normalizeDeskTheme(equipped?.deskTheme);
  const keyEffect = normalizeKeyEffect(equipped?.keyEffect);

  const navigateToOverview = useCallback(() => {
    if (typeof onNavigate === 'function') {
      onNavigate('overview');
    } else {
      onNavigateOverview?.();
    }
  }, [onNavigate, onNavigateOverview]);

  const clearHeldKeys = useCallback(() => {
    heldShiftRef.current = null;
    setHeldShiftKeyId(null);
    if (heldKeysRef.current.size > 0) {
      heldKeysRef.current.clear();
      setHeldKeyIds(new Set());
    }
  }, []);

  useEffect(() => {
    savePrefs(prefs);
  }, [prefs]);

  // Adopt sound pack equipped in Rewards Vault whenever it changes
  useEffect(() => {
    const nextPack = equipped?.soundPack;
    if (nextPack && nextPack !== prevEquippedSoundRef.current) {
      prevEquippedSoundRef.current = nextPack;
      const normalized = normalizeSoundProfile(nextPack);
      sharedSoundEngine.setProfile(normalized);
      setPrefs((p) => (p.soundProfile === normalized ? p : { ...p, soundProfile: normalized }));
    }
  }, [equipped?.soundPack]);

  // Keep speedUnit live-synced with OverviewView via the shared SPEED_UNIT_EVENT
  useEffect(() => {
    const onSpeedEvent = (e: Event) => {
      const detail = (e as CustomEvent<'cpm' | 'wpm'>).detail;
      if ((detail === 'cpm' || detail === 'wpm') && detail !== prefsRef.current.speedUnit) {
        setPrefs((p) => (p.speedUnit === detail ? p : { ...p, speedUnit: detail }));
      }
    };
    window.addEventListener(SPEED_UNIT_EVENT, onSpeedEvent);
    return () => window.removeEventListener(SPEED_UNIT_EVENT, onSpeedEvent);
  }, []);

  useEffect(() => {
    sharedSoundEngine.setVolume(prefs.soundVolume ?? 0.75);
    sharedSoundEngine.setProfile(prefs.soundProfile ?? 'thock');
    sharedSoundEngine.setEnabled(prefs.soundEnabled);
  }, [prefs.soundEnabled, prefs.soundVolume, prefs.soundProfile]);

  const flushEvents = useCallback(
    () =>
      queue.flush().catch(() => {
        // Retain the batch for the next interval. The close handler surfaces persistent failures.
      }),
    [queue]
  );
  const enqueueEvent = useCallback((event: TypingEventPayload) => queue.push(event), [queue]);

  const notifySessionProgress = useCallback(() => {
    void flushEvents().then(() => {
      if (!unmountedRef.current) {
        onSessionCompletedRef.current?.();
      }
    });
  }, [flushEvents]);

  const ensureSessionStartEmitted = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || sessionStartEmittedRef.current) {
      return;
    }
    sessionStartEmittedRef.current = true;
    enqueueEvent(eng.createStartEvent('stealthtype-studio'));
  }, [enqueueEvent]);

  const finalizeCurrentEngine = useCallback(() => {
    const eng = engineRef.current;
    if (!eng) {
      return null;
    }
    const finished = eng.finishSession();
    if (finished.summary.totalKeystrokes > 0) {
      ensureSessionStartEmitted();
      enqueueEvent(finished.endEvent);
    }
    engineRef.current = null;
    sessionStartEmittedRef.current = false;
    void flushEvents();
    return finished.summary;
  }, [enqueueEvent, ensureSessionStartEmitted, flushEvents]);

  const showTransientBanner = useCallback((text: string, tone: 'info' | 'warn' = 'info') => {
    if (bannerTimerRef.current !== null) {
      window.clearTimeout(bannerTimerRef.current);
    }
    setStageBanner({ text, tone });
    bannerTimerRef.current = window.setTimeout(() => {
      setStageBanner(null);
      bannerTimerRef.current = null;
    }, 3200);
  }, []);

  const clearSmartTimer = useCallback(() => {
    if (smartTimerRef.current !== null) {
      window.clearTimeout(smartTimerRef.current);
      smartTimerRef.current = null;
    }
  }, []);

  const resetSmartTimer = useCallback(() => {
    clearSmartTimer();
    setIdleTimedOut(false);
    if (
      !activeRef.current ||
      prefsRef.current.hintMode !== 'smart' ||
      pausedRef.current ||
      completedRef.current ||
      examResultRef.current
    ) {
      return;
    }
    smartTimerRef.current = window.setTimeout(() => {
      setIdleTimedOut(true);
      smartTimerRef.current = null;
    }, SMART_HINT_DELAY_MS);
  }, [clearSmartTimer]);

  const formatStageStatus = useCallback((isReplay: boolean): { label: string; tip: string } => {
    if (isReplay && replayStageRef.current) {
      const rp = replayStageRef.current;
      return {
        label: `重练 · ${rp.label}`,
        tip: ''
      };
    }
    const st = coachRef.current.getCurrentStage();
    const label = st.roundCompleted
      ? `自动循环 · ${st.label}`
      : `自动 ${st.stageIndex + 1}/${st.totalStages} · ${st.label}`;
    return { label, tip: st.tip };
  }, []);

  const startBankSession = useCallback(
    async (
      requestedBankId: string,
      options: {
        isAuto: boolean;
        targetLines?: number;
        advanceCursor?: boolean;
        stageIndex?: number;
        replayContext?: ReplayStageContext | null;
        metasOverride?: WordbankMeta[];
      }
    ) => {
      loadSeqRef.current += 1;
      const reqId = loadSeqRef.current;

      setLoading(true);
      setLoadError(null);
      setCompletedSet(null);
      setModalDismissed(false);
      setActiveExam(null);
      setExamResult(null);
      setExamSubmitting(false);
      setExamSubmitError(null);
      pendingExamSubmissionRef.current = null;
      setLastWasError(false);
      setLastPressed(null);
      clearHeldKeys();

      finalizeCurrentEngine();

      const metas = options.metasOverride ?? bankMetasRef.current;
      const bankId = resolveAvailableBankId(requestedBankId, metas, options.stageIndex);

      try {
        // Ensure recent keystrokes hit SQLite before building a fresh weak-drill set.
        if (bankId === 'weak-drill') {
          await flushEvents();
          if (reqId !== loadSeqRef.current || unmountedRef.current) {
            return;
          }
        }

        let bank: WordbankData;
        if (bankId.startsWith('confusion:')) {
          const parts = bankId.split(':');
          const exp = parts[1] || 'o';
          const act = parts[2] || 'p';
          bank = await api.getConfusionDrill(exp, act, 14);
        } else {
          bank = await api.getWordbankItems(bankId);
        }
        if (reqId !== loadSeqRef.current || unmountedRef.current) {
          return;
        }

        if (bank.description) {
          setBankMetas((prev) =>
            prev.map((m) => (m.id === bank.id ? { ...m, description: bank.description ?? m.description } : m))
          );
        }

        if (!bank.items || bank.items.length === 0) {
          setLoadError('该词库暂无练习内容');
          setActiveBank(bank);
          setSessionItems([]);
          setSnapshot(null);
          setLoading(false);
          return;
        }

        const targetCount = options.targetLines ?? Math.min(bank.items.length, MANUAL_SET_SIZE);
        // Fresh weak-drill sets are ranked highest-priority first; reset offset to 0 unless stepping within same set.
        const prevOffset =
          bank.id === 'weak-drill' && !options.advanceCursor ? 0 : (batchCursorRef.current[bank.id] ?? 0);
        const offset = options.advanceCursor
          ? (prevOffset + targetCount) % bank.items.length
          : prevOffset % bank.items.length;
        batchCursorRef.current[bank.id] = offset;

        const sliced = pickSetSlice(bank, targetCount, offset);
        const engine = new SessionEngine(bank.id, bank.name);
        const snap = engine.startLine(sliced[0]);

        engineRef.current = engine;
        sessionStartEmittedRef.current = false;
        stageTargetRef.current = sliced.length;
        replayStageRef.current = options.replayContext ?? null;
        recentAccuraciesRef.current = [];
        sessionLinesRef.current = 0;
        sessionHighPrecRef.current = 0;

        setActiveBank(bank);
        setSessionItems(sliced);
        setCurrentIndex(0);
        setSnapshot(snap);
        setPaused(false);
        setIdleTimedOut(false);
        setSessionLinesDone(0);
        setSessionHighPrecLines(0);
        setCoachStageTick((t) => t + 1);
        prevComboRef.current = 0;

        const bankDesc = bank.description ?? metas.find((m) => m.id === bank.id)?.description ?? '';
        if (options.isAuto) {
          const stInfo = formatStageStatus(Boolean(options.replayContext));
          setCoachLabel(stInfo.label);
          setCoachTip(bank.id === 'weak-drill' && bankDesc ? bankDesc : stInfo.tip);
        } else {
          setCoachLabel('');
          setCoachTip(bankDesc);
        }
        resetSmartTimer();
      } catch {
        if (reqId === loadSeqRef.current && !unmountedRef.current) {
          setLoadError('无法加载词库，请稍后重试');
        }
      } finally {
        if (reqId === loadSeqRef.current && !unmountedRef.current) {
          setLoading(false);
        }
      }
    },
    [clearHeldKeys, finalizeCurrentEngine, flushEvents, formatStageStatus, resetSmartTimer]
  );

  const startExamSession = useCallback(
    async (tierId: RankTierId | string) => {
      loadSeqRef.current += 1;
      const reqId = loadSeqRef.current;

      setLoading(true);
      setLoadError(null);
      setCompletedSet(null);
      setModalDismissed(false);
      setExamResult(null);
      setExamSubmitting(false);
      setExamSubmitError(null);
      pendingExamSubmissionRef.current = null;
      setLastWasError(false);
      setLastPressed(null);
      clearHeldKeys();

      finalizeCurrentEngine();

      try {
        await flushEvents();
        if (reqId !== loadSeqRef.current || unmountedRef.current) {
          return;
        }
        const exam = await api.getRankExam(tierId);
        if (reqId !== loadSeqRef.current || unmountedRef.current) {
          return;
        }
        if (!exam.items || exam.items.length === 0) {
          setLoadError('无法生成段位晋级考试题目，请稍后重试');
          setActiveExam(null);
          setSessionItems([]);
          setSnapshot(null);
          setLoading(false);
          return;
        }

        const examBank: WordbankData = {
          id: `exam-${exam.targetTierId}`,
          name: `段位晋级考 · ${exam.targetTierName}`,
          mode: 'mixed',
          items: exam.items,
          description: exam.description
        };
        const engine = new SessionEngine(examBank.id, examBank.name);
        const snap = engine.startLine(exam.items[0]);

        engineRef.current = engine;
        sessionStartEmittedRef.current = false;
        stageTargetRef.current = exam.items.length;
        replayStageRef.current = null;
        recentAccuraciesRef.current = [];
        sessionLinesRef.current = 0;
        sessionHighPrecRef.current = 0;
        examLinesCompletedRef.current = 0;

        setActiveExam(exam);
        setActiveBank(examBank);
        setSessionItems(exam.items);
        setCurrentIndex(0);
        setSnapshot(snap);
        setPaused(false);
        setIdleTimedOut(false);
        setSessionLinesDone(0);
        setSessionHighPrecLines(0);
        setCoachLabel(`段位晋级考 · 挑战 ${exam.targetTierName}`);
        setCoachTip(exam.description);
        prevComboRef.current = 0;

        rootRef.current?.focus({ preventScroll: true });
        resetSmartTimer();
      } catch {
        if (reqId === loadSeqRef.current && !unmountedRef.current) {
          setLoadError('无法加载段位晋级考试，请稍后重试');
        }
      } finally {
        if (reqId === loadSeqRef.current && !unmountedRef.current) {
          setLoading(false);
        }
      }
    },
    [clearHeldKeys, finalizeCurrentEngine, flushEvents, resetSmartTimer]
  );

  const exitExamToPractice = useCallback(() => {
    setActiveExam(null);
    setExamResult(null);
    setExamSubmitting(false);
    setExamSubmitError(null);
    pendingExamSubmissionRef.current = null;
    const p = prefsRef.current;
    if (p.autoMode) {
      coachRef.current.ensureDate();
      const st = coachRef.current.getCurrentStage();
      const remaining = Math.max(1, st.targetLines - st.lineInStage);
      void startBankSession(st.bankId, {
        isAuto: true,
        targetLines: remaining,
        stageIndex: st.stageIndex
      });
    } else {
      void startBankSession(p.selectedBankId, { isAuto: false });
    }
  }, [startBankSession]);

  const submitExamPayload = useCallback(
    async (submission: RankExamSubmission) => {
      pendingExamSubmissionRef.current = submission;
      setExamSubmitting(true);
      setExamSubmitError(null);
      try {
        await queue.flush();
        const result = await api.submitRankExam(submission);
        if (unmountedRef.current) return;
        pendingExamSubmissionRef.current = null;
        setExamResult(result);
        onExamFinishedRef.current?.(result);
      } catch (err) {
        if (unmountedRef.current) return;
        setExamSubmitError(err instanceof Error ? err.message : '提交晋级考核成绩失败，请点击重试');
      } finally {
        if (!unmountedRef.current) {
          setExamSubmitting(false);
        }
      }
    },
    [queue]
  );

  // Initial load of wordbank list + first active session + initial focus
  useEffect(() => {
    unmountedRef.current = false;
    if (activeRef.current) {
      rootRef.current?.focus({ preventScroll: true });
    }
    let cancelled = false;
    void api
      .listWordbanks()
      .then((metas) => {
        if (cancelled) {
          return;
        }
        setBankMetas(metas);
        bankMetasRef.current = metas;
        setBankMetasReady(true);

        if (examTierId && examRequestKey !== lastConsumedExamReqRef.current) {
          lastConsumedExamReqRef.current = examRequestKey;
          onConsumeExam?.();
          void startExamSession(examTierId);
          return;
        }

        if (initialBankId) {
          lastConsumedBankReqRef.current = initialBankRequestKey;
          onConsumeInitialBank?.();
          if (initialBankId === AUTO_OPTION_VALUE) {
            setPrefs((p) => ({ ...p, autoMode: true }));
            coachRef.current.ensureDate();
            const st = coachRef.current.getCurrentStage();
            const remaining = Math.max(1, st.targetLines - st.lineInStage);
            void startBankSession(st.bankId, {
              isAuto: true,
              targetLines: remaining,
              stageIndex: st.stageIndex,
              metasOverride: metas
            });
          } else {
            setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: initialBankId }));
            void startBankSession(initialBankId, {
              isAuto: false,
              metasOverride: metas
            });
          }
          return;
        }

        const initialPrefs = prefsRef.current;
        if (initialPrefs.autoMode) {
          coachRef.current.ensureDate();
          const st = coachRef.current.getCurrentStage();
          const remaining = Math.max(1, st.targetLines - st.lineInStage);
          void startBankSession(st.bankId, {
            isAuto: true,
            targetLines: remaining,
            stageIndex: st.stageIndex,
            metasOverride: metas
          });
        } else {
          void startBankSession(initialPrefs.selectedBankId, {
            isAuto: false,
            metasOverride: metas
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoadError('无法读取词库列表');
          setLoading(false);
        }
      });

    return () => {
      cancelled = true;
      unmountedRef.current = true;
    };
    // Run once on mount; subsequent initialBankId requests are handled by the dedicated effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startBankSession]);

  // Handle subsequent click-to-practice launches from Overview / Progression / Wordbanks / Fingers views
  useEffect(() => {
    if (!bankMetasReady || !initialBankId) {
      return;
    }
    if (initialBankRequestKey === lastConsumedBankReqRef.current) {
      return;
    }
    lastConsumedBankReqRef.current = initialBankRequestKey;
    onConsumeInitialBank?.();
    rootRef.current?.focus({ preventScroll: true });

    if (initialBankId === AUTO_OPTION_VALUE) {
      setPrefs((p) => ({ ...p, autoMode: true }));
      coachRef.current.ensureDate();
      const st = coachRef.current.getCurrentStage();
      const remaining = Math.max(1, st.targetLines - st.lineInStage);
      showTransientBanner(`已切换至自动强化：${coachRef.current.getStatusLabel()}`);
      void startBankSession(st.bankId, {
        isAuto: true,
        targetLines: remaining,
        stageIndex: st.stageIndex
      });
    } else {
      setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: initialBankId }));
      void startBankSession(initialBankId, { isAuto: false });
    }
  }, [
    bankMetasReady,
    initialBankId,
    initialBankRequestKey,
    onConsumeInitialBank,
    showTransientBanner,
    startBankSession
  ]);

  // Handle subsequent Rank Promotion Exam launches from ProgressionView / OverviewView
  useEffect(() => {
    if (!bankMetasReady || !examTierId) {
      return;
    }
    if (examRequestKey === lastConsumedExamReqRef.current) {
      return;
    }
    lastConsumedExamReqRef.current = examRequestKey;
    onConsumeExam?.();
    rootRef.current?.focus({ preventScroll: true });
    void startExamSession(examTierId);
  }, [bankMetasReady, examRequestKey, examTierId, onConsumeExam, startExamSession]);

  // Respond cleanly when Practice tab becomes inactive/active (kept mounted by App shell)
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = active;
    if (!active) {
      clearSmartTimer();
      engineRef.current?.pause();
      sharedSoundEngine.suspend();
      imeComposingRef.current = false;
      clearHeldKeys();
      void flushEvents();
      return;
    }
    if (!wasActive && active) {
      const latestPrefs = loadPrefs();
      if (latestPrefs.speedUnit !== prefsRef.current.speedUnit) {
        setPrefs((p) => ({ ...p, speedUnit: latestPrefs.speedUnit }));
      }
      const savedCoach = loadAutoCoachSnapshot();
      if (!savedCoach && prefsRef.current.autoMode) {
        const currentSnap = coachRef.current.getSnapshot();
        if (currentSnap.stageIndex !== 0 || currentSnap.lineInStage !== 0 || currentSnap.roundCompleted) {
          coachRef.current = new AutoCoach();
          const st = coachRef.current.getCurrentStage();
          void startBankSession(st.bankId, {
            isAuto: true,
            targetLines: st.targetLines,
            stageIndex: st.stageIndex
          });
        }
      }
      if (prefsRef.current.soundEnabled) {
        sharedSoundEngine.unlock();
      }
      rootRef.current?.focus({ preventScroll: true });
      resetSmartTimer();
    }
  }, [active, clearHeldKeys, clearSmartTimer, flushEvents, resetSmartTimer, startBankSession]);

  useEffect(() => {
    if (!isTauriEnv()) return;
    const appWindow = getCurrentWindow();
    const unsubscribe = appWindow.onCloseRequested(async (event) => {
      event.preventDefault();
      if (closing.current) return;
      closing.current = true;
      try {
        finalizeCurrentEngine();
        await queue.flush();
        await appWindow.destroy();
      } catch (error) {
        closing.current = false;
        window.alert('保存或退出失败，请再次关闭窗口重试。\n' + String(error));
      }
    });
    return () => {
      void unsubscribe.then((stop) => stop());
    };
  }, [finalizeCurrentEngine, queue]);

  // Periodic background flush & cleanup on unmount
  useEffect(() => {
    const interval = window.setInterval(() => {
      void flushEvents();
    }, FLUSH_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
      clearSmartTimer();
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      sharedSoundEngine.suspend();
      finalizeCurrentEngine();
    };
  }, [clearSmartTimer, finalizeCurrentEngine, flushEvents]);

  // Auto-pause on window blur / tab hidden so idle time never corrupts WPM or latency
  useEffect(() => {
    const pauseForBlur = () => {
      imeComposingRef.current = false;
      clearHeldKeys();
      clearSmartTimer();
      engineRef.current?.pause();
      sharedSoundEngine.suspend();
      void flushEvents();
      if (activeRef.current && !completedRef.current && !examResultRef.current && engineRef.current) {
        const snap = engineRef.current.getSnapshot();
        if (snap.sessionChars > 0 || snap.cursorIndex > 0) {
          setPaused(true);
        }
      }
    };

    const onVisibility = () => {
      if (document.hidden) {
        pauseForBlur();
      }
    };

    window.addEventListener('blur', pauseForBlur);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', pauseForBlur);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [clearHeldKeys, clearSmartTimer, flushEvents]);

  // Re-arm smart hint timer when hint mode or pause changes
  useEffect(() => {
    resetSmartTimer();
  }, [prefs.hintMode, paused, completedSet, resetSmartTimer]);

  // Auto-focus primary CTA when completion or exam result modal opens
  useEffect(() => {
    if ((completedSet && !modalDismissed) || examResult) {
      window.requestAnimationFrame(() => {
        modalPrimaryBtnRef.current?.focus({ preventScroll: true });
      });
    }
  }, [completedSet, modalDismissed, examResult]);

  // Combo micro-pop on milestone streaks
  useEffect(() => {
    const combo = snapshot?.comboStreak ?? 0;
    if (combo >= 10 && combo > prevComboRef.current && combo % 10 === 0) {
      setComboPopKey((k) => k + 1);
    }
    prevComboRef.current = combo;
  }, [snapshot?.comboStreak]);

  const releaseControlFocus = useCallback(() => {
    const activeEl = document.activeElement;
    if (
      activeEl instanceof HTMLSelectElement ||
      activeEl instanceof HTMLButtonElement ||
      activeEl instanceof HTMLInputElement ||
      activeEl instanceof HTMLTextAreaElement
    ) {
      activeEl.blur();
    }
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  const handleSelectBankChange = useCallback(
    (value: string, selectEl: HTMLSelectElement) => {
      selectEl.blur();
      window.requestAnimationFrame(() => {
        if (document.activeElement === selectEl) {
          selectEl.blur();
        }
        rootRef.current?.focus({ preventScroll: true });
      });
      if (value === AUTO_OPTION_VALUE) {
        setPrefs((p) => ({ ...p, autoMode: true }));
        coachRef.current.ensureDate();
        const st = coachRef.current.getCurrentStage();
        const remaining = Math.max(1, st.targetLines - st.lineInStage);
        showTransientBanner(`已切换至自动强化：${coachRef.current.getStatusLabel()}`);
        void startBankSession(st.bankId, {
          isAuto: true,
          targetLines: remaining,
          stageIndex: st.stageIndex
        });
      } else {
        setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: value }));
        void startBankSession(value, { isAuto: false });
      }
    },
    [showTransientBanner, startBankSession]
  );

  const handleRestartSet = useCallback(
    (advanceCursor = false) => {
      if (activeExamRef.current) {
        void startExamSession(activeExamRef.current.targetTierId);
        return;
      }
      const p = prefsRef.current;
      if (replayStageRef.current && p.autoMode) {
        const rp = replayStageRef.current;
        void startBankSession(rp.bankId, {
          isAuto: true,
          targetLines: rp.targetLines,
          replayContext: rp,
          advanceCursor
        });
        return;
      }
      if (completedRef.current && activeBankRef.current) {
        const fullTarget = Math.max(1, stageTargetRef.current);
        const replayCtx: ReplayStageContext | null = p.autoMode
          ? {
              bankId: activeBankRef.current.id,
              bankName: activeBankRef.current.name,
              targetLines: fullTarget,
              label: completedRef.current.stageLabel ?? activeBankRef.current.name
            }
          : null;
        void startBankSession(activeBankRef.current.id, {
          isAuto: p.autoMode,
          replayContext: replayCtx,
          targetLines: p.autoMode ? fullTarget : undefined,
          advanceCursor
        });
        return;
      }
      if (p.autoMode) {
        const st = coachRef.current.getCurrentStage();
        const remaining = Math.max(1, st.targetLines - st.lineInStage);
        void startBankSession(st.bankId, {
          isAuto: true,
          targetLines: advanceCursor ? st.targetLines : remaining,
          advanceCursor,
          stageIndex: st.stageIndex
        });
      } else if (activeBankRef.current) {
        void startBankSession(activeBankRef.current.id, {
          isAuto: false,
          advanceCursor
        });
      }
    },
    [startBankSession]
  );

  const handleReplayStageByIndex = useCallback(
    (stageIndex: number) => {
      const def = AUTO_COACH_STAGES[stageIndex];
      if (!def) return;
      const current = coachRef.current.getCurrentStage();
      // Clicking the active stage while replaying returns to live AutoCoach progress
      if (!current.roundCompleted && stageIndex === current.stageIndex) {
        const remaining = Math.max(1, current.targetLines - current.lineInStage);
        showTransientBanner(`当前阶段：${current.label}`);
        void startBankSession(current.bankId, {
          isAuto: true,
          targetLines: remaining,
          stageIndex: current.stageIndex,
          replayContext: null
        });
        return;
      }
      const bankId = def.bankPool[0] ?? 'num-pure';
      const bankName = bankMetasRef.current.find((m) => m.id === bankId)?.name ?? def.label;
      const replayCtx: ReplayStageContext = {
        bankId,
        bankName,
        targetLines: def.targetLines,
        label: def.label
      };
      showTransientBanner(`重练阶段 ${stageIndex + 1}：${def.label}`);
      void startBankSession(bankId, {
        isAuto: true,
        targetLines: def.targetLines,
        stageIndex,
        replayContext: replayCtx
      });
    },
    [showTransientBanner, startBankSession]
  );

  const handleNextStage = useCallback(() => {
    const p = prefsRef.current;
    if (p.autoMode) {
      const shouldAdvance = !completedRef.current && !replayStageRef.current;
      const targetStage = shouldAdvance
        ? coachRef.current.advanceStage().nextStage
        : coachRef.current.getCurrentStage();
      if (shouldAdvance) {
        saveAutoCoachSnapshot(coachRef.current.getSnapshot());
      }
      showTransientBanner(
        targetStage.roundCompleted
          ? `自动循环 · ${targetStage.label}`
          : `自动 ${targetStage.stageIndex + 1}/${targetStage.totalStages} · ${targetStage.label}`
      );
      void startBankSession(targetStage.bankId, {
        isAuto: true,
        targetLines: targetStage.targetLines,
        advanceCursor: true,
        stageIndex: targetStage.stageIndex,
        replayContext: null
      });
    } else {
      handleRestartSet(true);
    }
  }, [handleRestartSet, showTransientBanner, startBankSession]);

  // Global keyboard capture + live 3D physical key press/release + IME/CapsLock/Shift guards
  useEffect(() => {
    const onCompositionStart = () => {
      if (!activeRef.current) return;
      imeComposingRef.current = true;
      if (!pausedRef.current && !completedRef.current) {
        setImeWarning(true);
      }
    };

    const onCompositionEnd = () => {
      imeComposingRef.current = false;
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (!activeRef.current) return;
      if (typeof e.getModifierState === 'function') {
        setCapsLockOn(e.getModifierState('CapsLock'));
      }
      if (e.key === 'Shift') {
        heldShiftRef.current = null;
        setHeldShiftKeyId(null);
      }
      const releaseIds = resolveReleaseKeyIds(e.key, e.code);
      if (releaseIds.length > 0) {
        let removed = false;
        for (const id of releaseIds) {
          if (heldKeysRef.current.delete(id)) {
            removed = true;
          }
        }
        if (removed) {
          setHeldKeyIds(new Set(heldKeysRef.current));
        }
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!activeRef.current || closing.current) {
        return;
      }

      if (typeof e.getModifierState === 'function') {
        setCapsLockOn(e.getModifierState('CapsLock'));
      }

      // Rank Promotion Exam result modal keyboard shortcuts
      if (examSubmittingRef.current) {
        return;
      }
      if (examResultRef.current) {
        if (e.key === 'Escape' && !e.repeat) {
          e.preventDefault();
          exitExamToPractice();
          return;
        }
        if (e.key === 'Enter' && !e.repeat) {
          if (e.target instanceof HTMLButtonElement) {
            return;
          }
          e.preventDefault();
          const res = examResultRef.current;
          if (!res.passed && activeExamRef.current) {
            void startExamSession(activeExamRef.current.targetTierId);
          } else if (res.progression.nextExam?.eligible) {
            void startExamSession(res.progression.nextExam.targetTierId);
          } else {
            exitExamToPractice();
          }
        }
        return;
      }

      // Completion modal / dismissed-completion keyboard shortcuts
      if (completedRef.current) {
        if (e.key === 'Escape' && !e.repeat && !modalDismissedRef.current) {
          e.preventDefault();
          setModalDismissed(true);
          rootRef.current?.focus({ preventScroll: true });
          return;
        }
        if (e.key === 'Enter' && !e.repeat) {
          if (!modalDismissedRef.current && e.target instanceof HTMLButtonElement) {
            return;
          }
          e.preventDefault();
          if (completedRef.current.isAuto) {
            handleNextStage();
          } else {
            handleRestartSet(true);
          }
        }
        return;
      }

      if (isEditableElement(e.target)) {
        return;
      }

      // Track live physical key depression across ALL ANSI keys (even modifiers & non-typing keys)
      if (!pausedRef.current) {
        const physKeyId = resolvePressedKeyId(e.key, e.code);
        if (physKeyId && !heldKeysRef.current.has(physKeyId)) {
          heldKeysRef.current.add(physKeyId);
          setHeldKeyIds(new Set(heldKeysRef.current));
        }
      }

      if (e.key === 'Escape') {
        if (e.repeat) return;
        e.preventDefault();
        setPaused((prev) => {
          const next = !prev;
          if (next) {
            engineRef.current?.pause();
            clearHeldKeys();
          }
          return next;
        });
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      // Track live Left/Right Shift press for visual feedback & wrong-hand Shift ergonomics coaching
      if (e.key === 'Shift') {
        const shiftId: 'shift-left' | 'shift-right' = e.code === 'ShiftRight' ? 'shift-right' : 'shift-left';
        heldShiftRef.current = shiftId;
        setHeldShiftKeyId(shiftId);
        return;
      }

      // Only yield Space/Enter to an explicitly focused button INSIDE our toolbar/stage
      if (
        e.target instanceof HTMLButtonElement &&
        rootRef.current?.contains(e.target) &&
        (e.key === ' ' || e.key === 'Enter')
      ) {
        return;
      }

      // Guard against browser scrolling / quick find on active keys
      if (e.key === ' ' || e.key === 'Backspace' || e.key === 'Tab' || e.key === "'" || e.key === '/') {
        e.preventDefault();
      }

      if (e.key === 'Dead') {
        showTransientBanner('检测到死键键盘布局，建议切换为标准美式英文键盘', 'warn');
        return;
      }

      if (e.isComposing || e.keyCode === 229 || e.key === 'Process') {
        setImeWarning(true);
        return;
      }

      // Recover automatically if a dropped compositionend left imeComposingRef stuck true.
      if (imeComposingRef.current && e.key.length === 1) {
        const code = e.key.charCodeAt(0);
        if (code >= 0x20 && code <= 0x7e) {
          imeComposingRef.current = false;
        } else {
          setImeWarning(true);
          return;
        }
      }

      if (pausedRef.current || !engineRef.current || itemsRef.current.length === 0) {
        return;
      }

      if (e.key === 'Tab') {
        return;
      }

      const engine = engineRef.current;

      if (e.key === 'Backspace') {
        const prevSnap = engine.getSnapshot();
        const hadErrors = prevSnap.hasUnfixedErrors;
        const snap = engine.handleBackspace();
        if (snap) {
          pressSeqRef.current += 1;
          setLastPressed({
            key: 'Backspace',
            code: 'Backspace',
            correct: true,
            seq: pressSeqRef.current
          });
          setSnapshot(snap);
          sharedSoundEngine.playBackspace();
          setLastWasError(hadErrors || snap.hasUnfixedErrors);
          resetSmartTimer();
        }
        return;
      }

      if (e.repeat || e.key.length !== 1) {
        return;
      }

      const code = e.key.charCodeAt(0);
      if (code < 0x20 || code > 0x7e) {
        setImeWarning(true);
        return;
      }

      setImeWarning(false);

      // Check opposite-hand Shift alternation before advancing cursor.
      const preSnap = engine.getSnapshot();
      const expectedBefore = preSnap.expectedChar;
      if (expectedBefore && heldShiftRef.current) {
        const wrongShift = isWrongHandShift(expectedBefore, heldShiftRef.current);
        if (wrongShift.wrong && wrongShift.expectedShiftFinger) {
          const nowTs = Date.now();
          if (nowTs - lastWrongShiftNoticeTsRef.current >= WRONG_SHIFT_COOLDOWN_MS) {
            lastWrongShiftNoticeTsRef.current = nowTs;
            showTransientBanner(
              `指法提示：输入「${expectedBefore}」请用${FINGER_NAMES[wrongShift.expectedShiftFinger]}按对侧 Shift`,
              'warn'
            );
          }
        }
      }

      const outcome = engine.handleInput(e.key);
      if (outcome.ignored) {
        return;
      }

      pressSeqRef.current += 1;
      setLastPressed({
        key: e.key,
        code: e.code,
        correct: outcome.accepted,
        seq: pressSeqRef.current
      });
      setSnapshot(outcome.snapshot);

      if (outcome.event) {
        ensureSessionStartEmitted();
        enqueueEvent(outcome.event);
      }

      if (outcome.accepted) {
        setLastWasError(false);
        if (outcome.lineCompleted && outcome.completedLine) {
          sharedSoundEngine.playLineComplete();
          enqueueEvent(outcome.completedLine);

          sessionLinesRef.current += 1;
          if (outcome.completedLine.accuracy >= 0.96) {
            sessionHighPrecRef.current += 1;
          }
          setSessionLinesDone(sessionLinesRef.current);
          setSessionHighPrecLines(sessionHighPrecRef.current);
          setLineCelebrateSeq((s) => s + 1);

          // Rank Promotion Exam mode: advance exam items cleanly without touching AutoCoach
          const currentExam = activeExamRef.current;
          if (currentExam) {
            examLinesCompletedRef.current += 1;
            const nextExamIdx = indexRef.current + 1;
            if (nextExamIdx < itemsRef.current.length) {
              notifySessionProgress();
              const nextSnap = engine.startLine(itemsRef.current[nextExamIdx]);
              setCurrentIndex(nextExamIdx);
              setSnapshot(nextSnap);
              resetSmartTimer();
            } else {
              const summary = finalizeCurrentEngine();
              clearHeldKeys();
              if (summary) {
                void submitExamPayload({
                  targetTierId: currentExam.targetTierId,
                  avgCpm: summary.avgCpm,
                  accuracy: summary.accuracy,
                  keystrokeAccuracy: summary.keystrokeAccuracy,
                  totalKeystrokes: summary.totalKeystrokes,
                  durationMs: summary.durationMs,
                  linesCompleted: examLinesCompletedRef.current
                });
              }
            }
            return;
          }

          // 2-line <93% accuracy gentle pace coaching (parity with vscode-ext)
          recentAccuraciesRef.current.push(outcome.completedLine.accuracy);
          if (recentAccuraciesRef.current.length > 4) {
            recentAccuraciesRef.current.shift();
          }
          if (
            recentAccuraciesRef.current.length >= 2 &&
            recentAccuraciesRef.current.slice(-2).every((a) => a < 0.93)
          ) {
            showTransientBanner('最近两行准度偏低，建议放慢 15% 稳住标准指法', 'warn');
          }

          const isAuto = prefsRef.current.autoMode;
          const isReplaying = Boolean(replayStageRef.current);
          const shouldAdvanceCoach = isAuto && !isReplaying;
          const stageBeforeStep = isAuto ? coachRef.current.getCurrentStage() : null;
          let autoStep = null;
          if (shouldAdvanceCoach) {
            autoStep = coachRef.current.recordLineComplete();
            saveAutoCoachSnapshot(coachRef.current.getSnapshot());
            setCoachStageTick((t) => t + 1);
          }

          const nextLineIdx = indexRef.current + 1;
          const reachedSetEnd = shouldAdvanceCoach
            ? Boolean(autoStep?.stageChanged)
            : nextLineIdx >= itemsRef.current.length;

          if (reachedSetEnd) {
            const currentBankName = activeBankRef.current?.name ?? '';
            const completedStageTitle = isReplaying
              ? (replayStageRef.current?.label ?? currentBankName)
              : stageBeforeStep
                ? stageBeforeStep.label
                : null;
            if (isAuto && stageBeforeStep && !isReplaying) {
              stageTargetRef.current = stageBeforeStep.targetLines;
            }
            const summary = finalizeCurrentEngine();
            notifySessionProgress();
            clearHeldKeys();
            if (summary) {
              const nextSt = isAuto ? coachRef.current.getCurrentStage() : null;
              const nextLabel = nextSt
                ? nextSt.roundCompleted
                  ? `自动循环 · ${nextSt.label}`
                  : `自动 ${nextSt.stageIndex + 1}/${nextSt.totalStages} · ${nextSt.label}`
                : null;
              const earnedXp = estimateSessionXp(
                summary.totalKeystrokes,
                sessionLinesRef.current,
                sessionHighPrecRef.current
              );
              setModalDismissed(false);
              setCompletedSet({
                summary,
                bankName: currentBankName,
                stageLabel: completedStageTitle,
                nextStageLabel: nextLabel,
                dailyRoundCompleted: Boolean(autoStep?.dailyRoundCompleted),
                isAuto,
                earnedXp
              });
            }
          } else if (nextLineIdx < itemsRef.current.length) {
            notifySessionProgress();
            const nextSnap = engine.startLine(itemsRef.current[nextLineIdx]);
            setCurrentIndex(nextLineIdx);
            setSnapshot(nextSnap);
            if (isAuto) {
              const stInfo = formatStageStatus(isReplaying);
              setCoachLabel(stInfo.label);
            }
            resetSmartTimer();
          } else {
            notifySessionProgress();
            const st = coachRef.current.getCurrentStage();
            void startBankSession(st.bankId, {
              isAuto,
              targetLines: Math.max(1, st.targetLines - st.lineInStage),
              stageIndex: st.stageIndex
            });
          }
        } else {
          sharedSoundEngine.playKeyClick(e.key === ' ');
          resetSmartTimer();
        }
      } else {
        setLastWasError(true);
        setErrorShakeSeq((s) => s + 1);
        sharedSoundEngine.playErrorThud();
        if (expectedBefore && isOverShiftError(expectedBefore, e.key) && !e.shiftKey) {
          setCapsLockOn(true);
        }
        resetSmartTimer();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('compositionstart', onCompositionStart);
    window.addEventListener('compositionend', onCompositionEnd);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('compositionstart', onCompositionStart);
      window.removeEventListener('compositionend', onCompositionEnd);
    };
  }, [
    clearHeldKeys,
    enqueueEvent,
    ensureSessionStartEmitted,
    exitExamToPractice,
    finalizeCurrentEngine,
    formatStageStatus,
    handleNextStage,
    handleRestartSet,
    notifySessionProgress,
    resetSmartTimer,
    showTransientBanner,
    startBankSession,
    startExamSession,
    submitExamPayload
  ]);

  const { pinnedBanks, regularBanks } = useMemo(() => {
    const pinned: WordbankMeta[] = [];
    const regular: WordbankMeta[] = [];
    for (const meta of bankMetas) {
      if (PINNED_BANK_IDS.has(meta.id)) {
        pinned.push(meta);
      } else {
        regular.push(meta);
      }
    }
    return { pinnedBanks: pinned, regularBanks: regular };
  }, [bankMetas]);

  const bankMode = activeBank?.mode ?? 'en';
  const showPinyinToggle = bankMode === 'zh' || bankMode === 'mixed';
  const showGlossToggle =
    bankMode === 'en' ||
    sessionItems.some((it) => it.tokens.some((t) => Boolean(t.gloss)));

  useEffect(() => {
    if (!prefs.autoMode || activeExam) return;
    let cancelled = false;
    void api
      .getAdaptiveCoachPlan()
      .then((plan) => {
        if (!cancelled) setAdaptivePlan(plan);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [prefs.autoMode, activeExam, sessionLinesDone]);

  const progressRatio = useMemo(() => {
    const totalLines = sessionItems.length || stageTargetRef.current;
    if (totalLines <= 0) {
      return 0;
    }
    const targetLen = sessionItems[currentIndex]?.targetText.length || 1;
    const withinLine = snapshot ? Math.min(1, snapshot.cursorIndex / targetLen) : 0;
    return Math.min(1, (currentIndex + withinLine) / totalLines);
  }, [sessionItems, currentIndex, snapshot]);

  const speedValue = snapshot
    ? prefs.speedUnit === 'cpm'
      ? Math.round(snapshot.liveCpm)
      : Math.round(snapshot.liveWpm)
    : 0;

  const hasAccuracyData = Boolean(snapshot && (snapshot.sessionChars > 0 || snapshot.sessionErrorCount > 0));
  const accuracyPct = snapshot ? Math.round(snapshot.accuracy * 1000) / 10 : 100;
  const combo = snapshot?.comboStreak ?? 0;
  const liveSessionXp = estimateSessionXp(
    snapshot?.sessionChars ?? 0,
    sessionLinesDone,
    sessionHighPrecLines
  );

  // Derive AutoCoach 7-stage ribbon state (recomputed on coachStageTick)
  const coachStage = useMemo(() => {
    void coachStageTick;
    return coachRef.current.getCurrentStage();
  }, [coachStageTick]);

  const handleStageClick = useCallback(() => {
    releaseControlFocus();
    setPaused(false);
    resetSmartTimer();
  }, [releaseControlFocus, resetSmartTimer]);

  const handleToggleSound = useCallback(() => {
    const next = !prefsRef.current.soundEnabled;
    sharedSoundEngine.setEnabled(next);
    setPrefs((p) => ({ ...p, soundEnabled: next }));
  }, []);

  const handleCycleSoundProfile = useCallback(() => {
    const curr = normalizeSoundProfile(prefsRef.current.soundProfile);
    const idx = ALL_SOUND_PROFILES.indexOf(curr);
    const next = ALL_SOUND_PROFILES[(idx + 1) % ALL_SOUND_PROFILES.length];
    sharedSoundEngine.setProfile(next);
    sharedSoundEngine.unlock();
    sharedSoundEngine.playKeyClick(false);
    setPrefs((p) => ({ ...p, soundProfile: next }));
  }, []);

  const selectValue = prefs.autoMode ? AUTO_OPTION_VALUE : (activeBank?.id ?? prefs.selectedBankId);
  const handMode = !prefs.showHands ? '隐藏' : prefs.activeHandOnly ? '跟手' : '双手';
  const currentSoundProfile = normalizeSoundProfile(prefs.soundProfile);
  const liveCpmRounded = snapshot ? Math.round(snapshot.liveCpm) : 0;
  const examSpeedPassing = Boolean(
    activeExam && hasAccuracyData && (snapshot?.liveCpm ?? 0) >= activeExam.minCpm
  );
  const examAccPassing = Boolean(
    activeExam && hasAccuracyData && (snapshot?.accuracy ?? 0) >= activeExam.minAccuracy
  );
  const examCurrentBankLabel = activeExam
    ? (activeExam.bankLabels[currentIndex] ?? activeExam.bankIds[currentIndex] ?? '综合题')
    : null;

  return (
    <div className="pv-root" ref={rootRef} tabIndex={-1} data-desk={deskTheme}>
      <header className="pv-toolbar">
        <div className="pv-left">
          {activeExam ? (
            <span className="pv-exam-mode">综合晋级考</span>
          ) : (
            <div className="pv-select-wrap">
              <select
                className="pv-select"
                aria-label="选择词库"
                value={selectValue}
                onChange={(e) => handleSelectBankChange(e.target.value, e.target)}
                onBlur={() => {
                  if (activeRef.current) {
                    window.requestAnimationFrame(() => {
                      if (document.activeElement === document.body) {
                        rootRef.current?.focus({ preventScroll: true });
                      }
                    });
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.currentTarget.blur();
                    rootRef.current?.focus({ preventScroll: true });
                  }
                }}
              >
                <option value={AUTO_OPTION_VALUE}>自动强化模式</option>
                {pinnedBanks.length > 0 && (
                  <optgroup label="专项强化">
                    {pinnedBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                )}
                {regularBanks.length > 0 && (
                  <optgroup label="常规词库">
                    {regularBanks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          )}

          <div className="pv-metrics">
            <button
              type="button"
              className="pv-metric is-clickable"
              aria-label={`切换速度单位，当前为 ${prefs.speedUnit.toUpperCase()}`}
              title="点击切换 CPM / WPM"
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                const next = prefsRef.current.speedUnit === 'cpm' ? 'wpm' : 'cpm';
                setPrefs((p) => ({ ...p, speedUnit: next }));
                window.dispatchEvent(new CustomEvent(SPEED_UNIT_EVENT, { detail: next }));
              }}
            >
              <span className="pv-metric-val">{speedValue > 0 ? speedValue : '–'}</span>
              <span className="pv-metric-label">{prefs.speedUnit.toUpperCase()}</span>
            </button>

            <span className="pv-metric">
              <span className="pv-metric-val">{hasAccuracyData ? `${accuracyPct.toFixed(1)}%` : '–'}</span>
              <span className="pv-metric-label">准确率</span>
            </span>

            <span
              className={`pv-metric${combo >= 10 ? ' pv-combo-flame' : ''}${
                comboPopKey > 0 && combo >= 10 ? ' st-combo-pop' : ''
              }`}
              key={`combo-${comboPopKey}`}
            >
              {combo >= 10 && <Flame size={14} className="pv-combo-flame-icon" aria-hidden="true" />}
              <span className="pv-metric-val">{combo >= 10 ? `×${combo}` : combo}</span>
              <span className="pv-metric-label">连击</span>
            </span>

            {liveSessionXp > 0 && (
              <span className="pv-xp-pill" key={`xp-${lineCelebrateSeq}`} title="本次练习预计获得的经验值">
                <Sparkles size={12} aria-hidden="true" />+{liveSessionXp} XP
              </span>
            )}
          </div>
        </div>

        <div className="pv-controls">
          {showPinyinToggle && (
            <button
              type="button"
              className={`pv-icon-btn ${prefs.showPinyin ? 'active' : ''}`}
              aria-pressed={prefs.showPinyin}
              title={prefs.showPinyin ? '隐藏声调拼音（盲打模式）' : '显示声调拼音'}
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                setPrefs((p) => ({ ...p, showPinyin: !p.showPinyin }));
              }}
            >
              拼音
            </button>
          )}

          {showGlossToggle && (
            <button
              type="button"
              className={`pv-icon-btn ${prefs.showGloss !== false ? 'active' : ''}`}
              aria-pressed={prefs.showGloss !== false}
              title={prefs.showGloss !== false ? '隐藏英文中文释义' : '在英文词上方显示中文释义'}
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                setPrefs((p) => ({ ...p, showGloss: p.showGloss === false }));
              }}
            >
              释义
            </button>
          )}

          {!activeExam && (
            <button
              type="button"
              className={`pv-icon-btn ${activeBank?.id === 'full-benchmark' ? 'active' : ''}`}
              title="全面测试：跨全库随机抽题（词池/名言/诗词/混排/代码/数符/Shift）"
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: 'full-benchmark' }));
                void startBankSession('full-benchmark', { isAuto: false, targetLines: 20 });
              }}
            >
              全面测试
            </button>
          )}

          <button
            type="button"
            className={`pv-icon-btn ${prefs.showHands ? 'active' : ''}`}
            aria-label={`3D 手势引导，当前为${handMode}`}
            title="切换双手、仅显示当前用手或隐藏手势"
            onClick={(e) => {
              e.currentTarget.blur();
              releaseControlFocus();
              setPrefs((p) => ({
                ...p,
                showHands: !p.showHands || !p.activeHandOnly,
                activeHandOnly: p.showHands && !p.activeHandOnly
              }));
            }}
          >
            <Hand size={15} strokeWidth={1.9} />
            {handMode}
          </button>

          <div className="pv-segmented" role="radiogroup" aria-label="提示模式">
            {(
              [
                { id: 'always', label: '提示' },
                { id: 'smart', label: '智能' },
                { id: 'off', label: '关' }
              ] as Array<{ id: HintMode; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={prefs.hintMode === opt.id}
                className={prefs.hintMode === opt.id ? 'active' : ''}
                onClick={(e) => {
                  e.currentTarget.blur();
                  releaseControlFocus();
                  setPrefs((p) => ({ ...p, hintMode: opt.id }));
                }}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className={`pv-icon-btn ${prefs.soundEnabled ? 'active' : ''}`}
            aria-pressed={prefs.soundEnabled}
            aria-label="按键音效"
            title={prefs.soundEnabled ? '关闭按键音效' : '开启按键音效'}
            onClick={(e) => {
              e.currentTarget.blur();
              releaseControlFocus();
              handleToggleSound();
            }}
          >
            {prefs.soundEnabled ? (
              <Volume2 size={15} strokeWidth={1.9} />
            ) : (
              <VolumeX size={15} strokeWidth={1.9} />
            )}
          </button>

          {prefs.soundEnabled && (
            <button
              type="button"
              className="pv-icon-btn pv-sound-profile-btn"
              aria-label={`切换音色，当前为${SOUND_PROFILE_LABELS[currentSoundProfile]}`}
              title={`音色：${SOUND_PROFILE_LABELS[currentSoundProfile]}（点击切换）`}
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                handleCycleSoundProfile();
              }}
            >
              {SOUND_PROFILE_LABELS[currentSoundProfile]}
            </button>
          )}

          {prefs.autoMode && !activeExam && (
            <button
              type="button"
              className="pv-icon-btn"
              aria-label="跳过当前阶段"
              title="跳过当前阶段，进入下一阶段"
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                handleNextStage();
              }}
            >
              <SkipForward size={15} strokeWidth={1.9} />
            </button>
          )}

          <button
            type="button"
            className="pv-icon-btn"
            aria-label={activeExam ? '重新开始考试' : '重来'}
            title={activeExam ? '重新开始本次晋级考核' : '重新开始本组'}
            onClick={(e) => {
              e.currentTarget.blur();
              releaseControlFocus();
              handleRestartSet(false);
            }}
          >
            <RotateCcw size={15} strokeWidth={1.9} />
          </button>
        </div>
      </header>

      {/* Rank Promotion Exam HUD Strip OR AutoCoach 7-Stage Progress Ribbon */}
      {activeExam ? (
        <div className="pv-exam-hud" role="status" aria-label="段位晋级考试进度">
          <div className="pv-exam-hud-left">
            <span className="pv-exam-tier-badge">
              <Award size={13} strokeWidth={2.2} aria-hidden="true" />
              段位晋级考 · 挑战 {activeExam.targetTierName} · {activeExam.targetTitle}
            </span>
            <span className="pv-exam-progress-chip tabular">
              第 {Math.min(currentIndex + 1, activeExam.items.length)} / {activeExam.items.length} 题
            </span>
            {examCurrentBankLabel && <span className="pv-exam-bank-chip">题型：{examCurrentBankLabel}</span>}
          </div>
          <div className="pv-exam-hud-right">
            <span
              className={`pv-exam-target-pill tabular${examSpeedPassing ? ' is-passing' : ''}`}
              title={`需要平均速度达到 ≥ ${Math.round(activeExam.minCpm)} CPM`}
            >
              {hasAccuracyData ? liveCpmRounded : '–'} / ≥{Math.round(activeExam.minCpm)} CPM
            </span>
            <span
              className={`pv-exam-target-pill tabular${examAccPassing ? ' is-passing' : ''}`}
              title={`需要一次准确率达到 ≥ ${(activeExam.minAccuracy * 100).toFixed(1)}%`}
            >
              {hasAccuracyData ? `${accuracyPct.toFixed(1)}%` : '–'} / ≥
              {(activeExam.minAccuracy * 100).toFixed(1)}%
            </span>
            <button
              type="button"
              className="pv-exam-exit-btn"
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                exitExamToPractice();
              }}
            >
              <LogOut size={12} strokeWidth={2.1} aria-hidden="true" />
              退出考核
            </button>
          </div>
        </div>
      ) : (
        prefs.autoMode && (
          <div className="pv-stage-ribbon" aria-label="每日 7 阶段训练进度">
            <div className="pv-stage-steps">
              {STAGE_SHORT_LABELS.map((label, idx) => {
                const isDone = coachStage.roundCompleted || idx < coachStage.stageIndex;
                const isCurrent = !coachStage.roundCompleted && idx === coachStage.stageIndex;
                const isReplayingThis =
                  Boolean(replayStageRef.current) &&
                  replayStageRef.current?.label === AUTO_COACH_STAGES[idx]?.label;
                return (
                  <button
                    key={label}
                    type="button"
                    className={`pv-stage-pill${isDone ? ' is-done' : ''}${
                      isCurrent ? ' is-current' : ''
                    }${isReplayingThis ? ' is-replaying' : ''}`}
                    title={
                      isCurrent
                        ? `当前阶段：${AUTO_COACH_STAGES[idx]?.label ?? label}（点击重置本阶段）`
                        : `点击重练 ${AUTO_COACH_STAGES[idx]?.label ?? label}`
                    }
                    onClick={(e) => {
                      e.currentTarget.blur();
                      releaseControlFocus();
                      handleReplayStageByIndex(idx);
                    }}
                  >
                    <span>{label}</span>
                    {isDone && <Check size={11} strokeWidth={2.6} aria-hidden="true" />}
                  </button>
                );
              })}
              {coachStage.roundCompleted && (
                <span className="pv-stage-pill is-current">循环 · {coachStage.label}</span>
              )}
            </div>
            <div className="pv-stage-actions">
              <button
                type="button"
                className="pv-stage-action-btn"
                title="重练当前阶段"
                onClick={(e) => {
                  e.currentTarget.blur();
                  releaseControlFocus();
                  handleRestartSet(false);
                }}
              >
                <RotateCcw size={11} strokeWidth={2.2} aria-hidden="true" />
                重练
              </button>
              <button
                type="button"
                className="pv-stage-action-btn"
                title="跳过当前阶段"
                onClick={(e) => {
                  e.currentTarget.blur();
                  releaseControlFocus();
                  handleNextStage();
                }}
              >
                <SkipForward size={11} strokeWidth={2.2} aria-hidden="true" />
                跳过
              </button>
            </div>
          </div>
        )
      )}

      {prefs.autoMode && !activeExam && adaptivePlan && adaptivePlan.diagnosisBullets.length > 0 && (
        <div className="pv-adaptive-strip" role="status" aria-label="智能弱项诊断">
          <span className="pv-adaptive-chip">
            {adaptivePlan.isColdStart ? '冷启动诊断' : '今日智能处方'}
          </span>
          {adaptivePlan.diagnosisBullets.slice(0, 3).map((b, i) => (
            <span key={i}>{i > 0 ? '· ' : ''}{b}</span>
          ))}
        </div>
      )}

      <div
        className={`pv-sheet${
          lineCelebrateSeq > 0
            ? lineCelebrateSeq % 2 === 0
              ? ' st-line-celebrate-a'
              : ' st-line-celebrate-b'
            : ''
        }`}
      >
        <div className="pv-progress-track" aria-hidden="true">
          <div
            className="pv-progress-fill st-progress-gpu"
            style={{ transform: `scaleX(${progressRatio})` }}
          />
        </div>

        <div className="pv-status-bar">
          <span className="pv-status-meta">
            <span className="pv-stage-label">
              {activeExam
                ? `段位晋级考 · ${activeExam.targetTierName}`
                : prefs.autoMode && coachLabel
                  ? coachLabel
                  : (activeBank?.name ?? '')}
            </span>
            {activeExam && examCurrentBankLabel && (
              <span className="pv-bank-badge">{examCurrentBankLabel}</span>
            )}
            {!activeExam && prefs.autoMode && activeBank && (
              <span className="pv-bank-badge">{activeBank.name}</span>
            )}
            {coachTip && (
              <span className="pv-stage-label pv-stage-tip" title={coachTip}>
                · {coachTip}
              </span>
            )}
          </span>
          <span className="tabular pv-line-count">
            {sessionItems.length > 0 ? `${currentIndex + 1} / ${sessionItems.length}` : ''}
          </span>
        </div>

        {examSubmitError && (
          <div className="pv-stage-dismissed-bar" role="alert">
            <span>{examSubmitError}</span>
            <div className="pv-stage-dismissed-actions">
              <button type="button" className="btn-secondary" onClick={exitExamToPractice}>
                退出考核
              </button>
              <button
                type="button"
                className="btn-primary"
                disabled={examSubmitting}
                onClick={() => {
                  if (pendingExamSubmissionRef.current) {
                    void submitExamPayload(pendingExamSubmissionRef.current);
                  }
                }}
              >
                {examSubmitting ? '提交中…' : '重新提交成绩'}
              </button>
            </div>
          </div>
        )}

        {capsLockOn && (
          <div className="pv-notice warn" role="status">
            <span>检测到 Caps Lock 已开启，大小写输入将反转，请关闭 Caps Lock</span>
          </div>
        )}

        {!capsLockOn && imeWarning && (
          <div className="pv-notice warn" role="status">
            <span>检测到中文输入法，请按 Shift 或 Win+Space 切回英文键盘</span>
          </div>
        )}

        {!capsLockOn && !imeWarning && stageBanner && (
          <div className={`pv-notice ${stageBanner.tone}`} role="status">
            <span>{stageBanner.text}</span>
          </div>
        )}

        {completedSet && modalDismissed && (
          <div className="pv-stage-dismissed-bar" role="status">
            <span>
              {completedSet.bankName} 本组已完成 · 按 Enter{' '}
              {completedSet.isAuto ? '进入下一阶段' : '继续下一组'}
            </span>
            <div className="pv-stage-dismissed-actions">
              <button type="button" className="btn-secondary" onClick={() => setModalDismissed(false)}>
                查看总结
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={completedSet.isAuto ? handleNextStage : () => handleRestartSet(true)}
              >
                {completedSet.isAuto ? '下一阶段' : '继续下一组'}
              </button>
            </div>
          </div>
        )}

        <div className="pv-stage-body" onMouseDown={releaseControlFocus}>
          {loadError ? (
            <div className="empty-state">{loadError}</div>
          ) : (
            <TypingCanvas
              items={sessionItems}
              currentIndex={currentIndex}
              charStates={snapshot?.charStates ?? []}
              typedChars={snapshot?.typedChars ?? []}
              cursorIndex={snapshot?.cursorIndex ?? 0}
              mode={bankMode}
              showPinyin={prefs.showPinyin}
              showGloss={prefs.showGloss !== false}
              errorShakeSeq={errorShakeSeq}
              paused={paused && !loading && !completedSet}
              onStageClick={handleStageClick}
            />
          )}
        </div>
      </div>

      <div className="pv-lower" data-desk={deskTheme} onMouseDown={releaseControlFocus}>
        <KeyboardHandGuide
          expectedChar={paused || completedSet || examResult ? null : (snapshot?.expectedChar ?? null)}
          lastPressed={lastPressed}
          heldKeyIds={paused || completedSet || examResult ? undefined : heldKeyIds}
          showHands={prefs.showHands}
          activeHandOnly={prefs.activeHandOnly}
          showFingerHint={prefs.hintMode !== 'off'}
          hintMode={prefs.hintMode}
          idleTimedOut={idleTimedOut}
          lastWasError={lastWasError}
          needsBackspace={!paused && !completedSet && !examResult && Boolean(snapshot?.needsBackspace)}
          capsLockOn={capsLockOn}
          heldShiftKeyId={paused || completedSet || examResult ? null : heldShiftKeyId}
          handMaterial={handMaterial}
          deskTheme={deskTheme}
          keyEffect={keyEffect}
          active={active}
          theme={theme}
        />
      </div>

      {activeExam && examResult && (
        <div className="pv-overlay" role="dialog" aria-modal="true" aria-labelledby="pv-exam-modal-title">
          <div
            className={`pv-modal pv-exam-modal st-modal-celebrate${
              examResult.passed ? ' is-passed' : ' is-failed'
            }`}
          >
            <div className="pv-exam-modal-hero">
              <div className={`pv-exam-emblem-wrap${examResult.passed ? ' is-passed' : ''}`}>
                <RankEmblem
                  tierId={examResult.targetTierId}
                  frameId={equipped?.rankFrame}
                  size={70}
                  theme={theme}
                  label={examResult.targetTierName}
                />
              </div>
              <div className="pv-exam-modal-copy">
                <span className={`pv-exam-status-chip${examResult.passed ? ' is-passed' : ' is-failed'}`}>
                  {examResult.passed ? (
                    <>
                      <Trophy size={12} aria-hidden="true" />
                      {examResult.promoted ? '晋级成功' : '考核通过'}
                    </>
                  ) : (
                    '暂未达标 · 再接再厉'
                  )}
                </span>
                <h2 id="pv-exam-modal-title" className="pv-modal-title">
                  {examResult.passed
                    ? examResult.promoted
                      ? `恭喜晋升 ${examResult.targetTierName}！`
                      : `${examResult.targetTierName} 晋级考核通过`
                    : `${examResult.targetTierName} 晋级考未通过`}
                </h2>
                <p className="pv-modal-sub">
                  {examResult.targetTitle} · {examResult.message}
                </p>
              </div>
            </div>

            {examResult.passed && (examResult.xpAwarded > 0 || examResult.coinsAwarded > 0) && (
              <div className="pv-exam-rewards">
                {examResult.xpAwarded > 0 && (
                  <span className="pv-modal-xp-badge">
                    <Sparkles size={13} aria-hidden="true" />+{examResult.xpAwarded} XP
                  </span>
                )}
                {examResult.coinsAwarded > 0 && (
                  <span className="pv-exam-coin-badge">
                    <Award size={13} aria-hidden="true" />+{examResult.coinsAwarded} 键力积分
                  </span>
                )}
              </div>
            )}

            <div className="pv-exam-compare-grid">
              <div
                className={`pv-exam-compare-card${
                  examResult.actualCpm >= examResult.minCpm ? ' is-pass' : ' is-miss'
                }`}
              >
                <div className="pv-modal-stat-label">考核平均速度</div>
                <div className="pv-modal-stat-val tabular">
                  {Math.round(examResult.actualCpm)} <small>CPM</small>
                </div>
                <div className="pv-exam-compare-delta">
                  {examResult.actualCpm >= examResult.minCpm
                    ? `速度达标 ✓（要求 ≥ ${Math.round(examResult.minCpm)} CPM）`
                    : `差 ${Math.ceil(examResult.minCpm - examResult.actualCpm)} CPM（要求 ≥ ${Math.round(examResult.minCpm)}）`}
                </div>
              </div>

              <div
                className={`pv-exam-compare-card${
                  examResult.actualAccuracy >= examResult.minAccuracy ? ' is-pass' : ' is-miss'
                }`}
              >
                <div className="pv-modal-stat-label">考核一次准确率</div>
                <div className="pv-modal-stat-val tabular">
                  {(examResult.actualAccuracy * 100).toFixed(1)}%
                </div>
                <div className="pv-exam-compare-delta">
                  {examResult.actualAccuracy >= examResult.minAccuracy
                    ? `准度达标 ✓（要求 ≥ ${(examResult.minAccuracy * 100).toFixed(1)}%）`
                    : `差 ${((examResult.minAccuracy - examResult.actualAccuracy) * 100).toFixed(1)}%（要求 ≥ ${(examResult.minAccuracy * 100).toFixed(1)}%）`}
                </div>
              </div>
            </div>

            <div className="pv-modal-actions">
              {examResult.passed ? (
                <>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      exitExamToPractice();
                      onNavigate('progression');
                    }}
                  >
                    前往成长中心
                  </button>
                  {examResult.progression.nextExam?.eligible ? (
                    <button
                      ref={modalPrimaryBtnRef}
                      type="button"
                      className="btn-primary"
                      onClick={() => {
                        const nextId = examResult.progression.nextExam?.targetTierId;
                        if (nextId) {
                          void startExamSession(nextId);
                        }
                      }}
                    >
                      继续冲刺 {examResult.progression.nextExam.targetTierName}
                    </button>
                  ) : (
                    <button
                      ref={modalPrimaryBtnRef}
                      type="button"
                      className="btn-primary"
                      onClick={exitExamToPractice}
                    >
                      返回常规练习
                    </button>
                  )}
                </>
              ) : (
                <>
                  <button type="button" className="btn-secondary" onClick={exitExamToPractice}>
                    返回常规练习
                  </button>
                  <button
                    ref={modalPrimaryBtnRef}
                    type="button"
                    className="btn-primary"
                    onClick={() => void startExamSession(activeExam.targetTierId)}
                  >
                    立即重考
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {completedSet && !modalDismissed && (
        <div className="pv-overlay" role="dialog" aria-modal="true" aria-labelledby="pv-modal-title">
          <div className="pv-modal st-modal-celebrate">
            <div className="pv-modal-head">
              <div>
                <h2 id="pv-modal-title" className="pv-modal-title">
                  {completedSet.dailyRoundCompleted ? '今日自动训练已完成' : '本组完成'}
                </h2>
                <p className="pv-modal-sub">
                  {completedSet.stageLabel && completedSet.stageLabel !== completedSet.bankName
                    ? `${completedSet.stageLabel}（${completedSet.bankName}）`
                    : completedSet.bankName}
                  {completedSet.nextStageLabel ? ` · 下一阶段：${completedSet.nextStageLabel}` : ''}
                </p>
              </div>
              {completedSet.earnedXp > 0 && (
                <span className="pv-modal-xp-badge">
                  <Sparkles size={13} aria-hidden="true" />+{completedSet.earnedXp} XP
                </span>
              )}
            </div>

            <div className="pv-modal-grid cols-3">
              <div>
                <div className="pv-modal-stat-label">平均速度 ({prefs.speedUnit.toUpperCase()})</div>
                <div className="pv-modal-stat-val">
                  {prefs.speedUnit === 'cpm'
                    ? `${Math.round(completedSet.summary.avgCpm)}`
                    : `${Math.round(completedSet.summary.avgWpm)}`}
                </div>
                <div className="pv-modal-stat-sub">
                  {prefs.speedUnit === 'cpm'
                    ? `${Math.round(completedSet.summary.avgWpm)} WPM`
                    : `${Math.round(completedSet.summary.avgCpm)} CPM`}
                </div>
              </div>
              <div>
                <div className="pv-modal-stat-label">一次准确率</div>
                <div className="pv-modal-stat-val">{(completedSet.summary.accuracy * 100).toFixed(1)}%</div>
                <div className="pv-modal-stat-sub">
                  击键 {(completedSet.summary.keystrokeAccuracy * 100).toFixed(1)}%
                </div>
              </div>
              <div>
                <div className="pv-modal-stat-label">错数</div>
                <div className="pv-modal-stat-val">{completedSet.summary.errorCount}</div>
              </div>
              <div>
                <div className="pv-modal-stat-label">错后延迟</div>
                <div className="pv-modal-stat-val">
                  {completedSet.summary.avgErrorLagChars > 0
                    ? `${completedSet.summary.avgErrorLagChars.toFixed(1)} 键`
                    : '0 键'}
                </div>
              </div>
              <div>
                <div className="pv-modal-stat-label">连击峰值</div>
                <div className="pv-modal-stat-val">{completedSet.summary.maxStreak}</div>
              </div>
              <div>
                <div className="pv-modal-stat-label">总击键</div>
                <div className="pv-modal-stat-val">{completedSet.summary.totalKeystrokes}</div>
                <div className="pv-modal-stat-sub">完成 {completedSet.summary.totalChars} 字</div>
              </div>
            </div>

            <div className="pv-modal-actions">
              <button type="button" className="btn-secondary" onClick={navigateToOverview}>
                查看统计
              </button>
              <button type="button" className="btn-secondary" onClick={() => handleRestartSet(false)}>
                再来一组
              </button>
              <button
                ref={modalPrimaryBtnRef}
                type="button"
                className="btn-primary"
                onClick={handleNextStage}
              >
                {completedSet.isAuto ? '下一阶段' : '继续下一组'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
