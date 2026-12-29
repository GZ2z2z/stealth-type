import { DeskArt } from '../components/DeskArt';
import { newItems } from '../atelier';
import { layoutNames, promptLayout } from '../typing/promptLayout';
import { RankTrim } from '../components/RelicFrame';
import { Sparks } from '../components/CollectionArt';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useVisuals, setVisuals } from '../components/VisualControls';
import {
  Award,
  Check,
  Flame,
  Hand,
  Heart,
  LogOut,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Shuffle,
  SkipForward,
  SlidersHorizontal,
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
  describeAdaptiveSlot,
  formatRoundSummary,
  parseConfusionRequest,
  pickFallbackBanksForSlot,
  planAdaptiveRound,
  type AdaptiveDirection,
  type AdaptiveRole,
  type AdaptiveSlot
} from '../typing/adaptiveRotation';
import { extractEnglishWords, isDynamicBankId } from '../typing/adaptiveItems';
import { drawPracticeSet, markPracticeLineShown } from '../typing/practiceDraw';
import {
  AdaptiveRoundCoordinator,
  type RotationSnapshot
} from '../typing/adaptiveProgress';
import {
  normalizeKeyboardStyle,
  normalizeKeyEffect as normalizeAllKeyEffect
} from '../utils/dashboard';
import {
  FINGER_NAMES,
  isOverShiftError,
  isWrongHandShift,
  resolvePressedKeyId,
  resolveReleaseKeyIds
} from '../typing/fingerMap';
import {
  IDLE_PAUSE_THRESHOLD_MS,
  SessionEngine,
  type SessionSnapshot,
  type SessionSummary
} from '../typing/sessionEngine';
import { soundMixer, useMix, updateMix, playSwitch, warmKeyboardSamples } from '../typing/mixer';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import { ALL_SOUND_PROFILES, SOUND_NAMES, sharedSoundEngine } from '../typing/soundEngine';
import { estimateLineScaledXp, estimateSessionXp } from '../utils/analytics';
import {
  findSlowestSegment,
  getGhostCharIndex,
  getGhostEntry,
  saveGhostEntry,
  type SlowestSegment
} from '../utils/ghostReplay';
import type {
  AdaptiveCoachPlan,
  DeskThemeId,
  HandMaterialId,
  HintMode,
  KeyEffectId,
  PaceTarget,
  PracticeMode,
  PracticePrefs,
  PracticeViewProps,
  RankExamResult,
  RankExamSession,
  RankExamSubmission,
  RankTierId,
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
const IDLE_NOTIFY_DEBOUNCE_MS = 20_000;
const WRONG_SHIFT_COOLDOWN_MS = 2200;
const BLUR_RESUME_GUARD_MS = 150;
const SURVIVAL_HISTORY_KEEP = 2;
const SURVIVAL_UPCOMING_KEEP = 8;

const PRACTICE_MODE_OPTIONS: ReadonlyArray<{ id: PracticeMode; label: string; seconds?: number }> = [
  { id: 'standard', label: '标准组' },
  { id: '15s', label: '15s', seconds: 15 },
  { id: '30s', label: '30s', seconds: 30 },
  { id: '60s', label: '60s', seconds: 60 },
  { id: 'survival', label: '3心生存' }
];

const PACE_OPTIONS: ReadonlyArray<{ id: PaceTarget; label: string }> = [
  { id: 'off', label: '配速: 关' },
  { id: 'ghost', label: '配速: 同题影子' },
  { id: '200', label: '配速: 200' },
  { id: '300', label: '配速: 300' },
  { id: '400', label: '配速: 400' },
  { id: 'pb', label: '配速: 近期最高日均' }
];

const PINNED_BANK_IDS = new Set([
  'num-pure',
  'sym-pure',
  'num-ladder',
  'pinky-symbols',
  'right-shift',
  'left-shift',
  'weak-drill'
]);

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
  hintMode: 'always',
  autoMode: true,
  selectedBankId: 'zh-common',
  speedUnit: 'cpm',
  autoCoachEngine: 'adaptive',
  speakWord: false,
  dictationMode: false,
  paceTarget: 'off',
  practiceMode: 'standard'
};

interface SurvivalMistake {
  expected: string;
  actual: string;
  tokenText: string;
}

interface ActiveRunConfig {
  requestBankId: string;
  displayBankId: string;
  stageId: string | null;
  stageLabel: string | null;
  mode: PracticeMode;
  targetLineCount: number;
  isAuto: boolean;
  intent: 'normal' | 'replay';
  isAdaptive?: boolean;
  roundNo?: number;
  slotId?: string;
  bankKey?: string;
  category?: string;
  role?: AdaptiveRole;
  direction?: AdaptiveDirection;
  itemOrigIndices?: number[];
  isDynamic?: boolean;
  sourceBankLen?: number;
  replayContext: ReplayStageContext | null;
  items: WordbankData['items'];
}

interface CompletedSetState {
  summary: SessionSummary;
  bankName: string;
  requestBankId: string;
  stageLabel: string | null;
  nextStageLabel: string | null;
  dailyRoundCompleted: boolean;
  isAuto: boolean;
  isAdaptive?: boolean;
  isRoundEnd?: boolean;
  isReplay?: boolean;
  roundSummaryText?: string | null;
  preparingNextRound?: boolean;
  nextRoundError?: string | null;
  pendingRoundNo?: number;
  isSprint: boolean;
  isSurvival: boolean;
  earnedXp: number;
  modeTitle?: string;
  linesDone?: number;
  slowestSegment?: SlowestSegment | null;
  survivalMistakes?: SurvivalMistake[];
}

interface ReplayStageContext {
  bankId: string;
  bankName: string;
  targetLines: number;
  label: string;
  stageId?: string | null;
}

function normalizeDeskTheme(id: string | undefined): DeskThemeId {
  if (
    (id && newItems.get(id)?.category === 'desk_theme') ||
    id === 'matcha' ||
    id === 'graphite' ||
    id === 'sunset' ||
    id === 'lavender' ||
    id === 'ocean' ||
    id === 'sakura' ||
    id === 'porcelain'
  ) {
    return id as DeskThemeId;
  }
  return 'porcelain';
}

function normalizeHandMaterial(id: string | undefined): HandMaterialId {
  if (
    (id && newItems.get(id)?.category === 'hand_material') ||
    id === 'aurora' ||
    id === 'ember' ||
    id === 'obsidian_gold' ||
    id === 'jade_glass' ||
    id === 'rose_quartz' ||
    id === 'cobalt_neon' ||
    id === 'frost'
  ) {
    return id as HandMaterialId;
  }
  return 'frost';
}

function normalizeKeyEffect(id: string | undefined): KeyEffectId {
  return normalizeAllKeyEffect(id);
}

function cancelSpeechSynthesis(): void {
  if (typeof window !== 'undefined' && typeof window.speechSynthesis !== 'undefined') {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // Gracefully ignore synthesis cancel errors
    }
  }
}

function formatKeyGlyph(ch: string): string {
  if (ch === ' ') return 'Space';
  return ch;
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
    const paceTarget: PaceTarget =
      parsed.paceTarget === '200' ||
      parsed.paceTarget === '300' ||
      parsed.paceTarget === '400' ||
      parsed.paceTarget === 'pb' ||
      parsed.paceTarget === 'ghost'
        ? parsed.paceTarget
        : 'off';
    const practiceMode: PracticeMode =
      parsed.practiceMode === '15s' ||
      parsed.practiceMode === '30s' ||
      parsed.practiceMode === '60s' ||
      parsed.practiceMode === 'survival'
        ? parsed.practiceMode
        : 'standard';
    return {
      activeHandOnly: parsed.activeHandOnly === true,
      showHands: typeof parsed.showHands === 'boolean' ? parsed.showHands : DEFAULT_PREFS.showHands,
      showPinyin: typeof parsed.showPinyin === 'boolean' ? parsed.showPinyin : DEFAULT_PREFS.showPinyin,
      showGloss: typeof parsed.showGloss === 'boolean' ? parsed.showGloss : DEFAULT_PREFS.showGloss,
      hintMode,
      autoMode: typeof parsed.autoMode === 'boolean' ? parsed.autoMode : DEFAULT_PREFS.autoMode,
      selectedBankId:
        typeof parsed.selectedBankId === 'string' && parsed.selectedBankId.length > 0
          ? parsed.selectedBankId
          : DEFAULT_PREFS.selectedBankId,
      speedUnit: parsed.speedUnit === 'wpm' ? 'wpm' : 'cpm',
      autoCoachEngine: parsed.autoCoachEngine === 'classic' ? 'classic' : 'adaptive',
      speakWord: parsed.speakWord === true,
      dictationMode: parsed.dictationMode === true,
      paceTarget,
      practiceMode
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
  rewards,
  recentPbCpm = 0,
  isZen = false,
  onToggleZen,
  onSessionCompleted,
  onSessionSynced,
  examTierId = null,
  examRequestKey = 0,
  onConsumeExam,
  onExamFinished,
  instanceEpoch = 0,
  discardBeforeEpochRef,
  onExamActiveChange
}: PracticeViewProps & { onExamActiveChange?: (active: boolean) => void }) {
  const visuals = useVisuals();
  const [prefs, setPrefs] = useState<PracticePrefs>(() => loadPrefs());
  const [adaptivePlan, setAdaptivePlan] = useState<AdaptiveCoachPlan | null>(null);
  const [activeEngine, setActiveEngine] = useState<'adaptive' | 'classic' | 'manual' | 'exam'>('classic');
  const [adaptiveSlots, setAdaptiveSlots] = useState<AdaptiveSlot[]>([]);
  const [adaptiveRoundNo, setAdaptiveRoundNo] = useState(0);
  const [adaptiveActiveSlotIdx, setAdaptiveActiveSlotIdx] = useState(0);
  const [adaptiveNormalSlotIdx, setAdaptiveNormalSlotIdx] = useState(0);
  const [adaptiveIsReplay, setAdaptiveIsReplay] = useState(false);
  const [adaptiveRetryAvailable, setAdaptiveRetryAvailable] = useState(false);
  const [adaptiveExpanded, setAdaptiveExpanded] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [sprintSecondsLeft, setSprintSecondsLeft] = useState<number | null>(null);
  const [heartsLeft, setHeartsLeft] = useState(3);
  const [paceCharIndex, setPaceCharIndex] = useState<number | null>(null);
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
  const [sessionLineScaledXp, setSessionLineScaledXp] = useState(0);

  const rootRef = useRef<HTMLDivElement | null>(null);
  const modalPrimaryBtnRef = useRef<HTMLButtonElement | null>(null);
  const examModalRef = useRef<HTMLDivElement | null>(null);
  const completeModalRef = useRef<HTMLDivElement | null>(null);
  const settingsWrapRef = useRef<HTMLDivElement | null>(null);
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
  const idleNotifyTimerRef = useRef<number | null>(null);
  const hasUnnotifiedLinesRef = useRef(false);
  const bannerTimerRef = useRef<number | null>(null);
  const pausedAtRef = useRef(0);
  const adaptivePlanRef = useRef<AdaptiveCoachPlan | null>(null);
  const activeEngineRef = useRef<'adaptive' | 'classic' | 'manual' | 'exam'>('classic');
  const adaptiveSlotsRef = useRef<AdaptiveSlot[]>([]);
  const adaptiveRoundNoRef = useRef(0);
  const adaptiveActiveSlotIdxRef = useRef(0);
  const adaptiveNormalSlotIdxRef = useRef(0);
  const adaptiveIsReplayRef = useRef(false);
  const adaptiveCoordinatorRef = useRef<AdaptiveRoundCoordinator | null>(null);
  if (!adaptiveCoordinatorRef.current) {
    adaptiveCoordinatorRef.current = new AdaptiveRoundCoordinator();
  }
  const getCoordinator = useCallback(() => {
    if (!adaptiveCoordinatorRef.current) {
      adaptiveCoordinatorRef.current = new AdaptiveRoundCoordinator();
    }
    return adaptiveCoordinatorRef.current;
  }, []);
  const adaptiveRecentWordsRef = useRef<string[][]>([]);
  const adaptiveRunWordsRef = useRef<Set<string>>(new Set());
  const adaptiveRunInstanceRef = useRef(0);
  const adaptiveRetryFnRef = useRef<(() => void) | null>(null);
  const startClassicAutoCoachRef = useRef<(metas?: WordbankMeta[], bannerPrefix?: string) => Promise<void>>(
    async () => {}
  );
  const lineStartActiveMsRef = useRef(0);
  const lineCharTimestampsRef = useRef<number[]>([]);
  const lineHadErrorRef = useRef(false);
  const slowestSegmentRef = useRef<SlowestSegment | null>(null);
  const sprintStartedRef = useRef(false);
  const sprintDurationLimitMsRef = useRef<number | null>(null);
  const sprintRemainingRef = useRef<number | null>(null);
  const sprintLastTickRef = useRef<number>(0);
  const sprintSecRef = useRef<number | null>(null);
  const heartsLeftRef = useRef(3);
  const survivalMistakesRef = useRef<SurvivalMistake[]>([]);
  const survivalPoolCursorRef = useRef(0);
  const lastSpokenWordRef = useRef('');
  const speechUnavailableNoticedRef = useRef(false);
  const stageTargetRef = useRef(MANUAL_SET_SIZE);
  const replayStageRef = useRef<ReplayStageContext | null>(null);
  const runConfigRef = useRef<ActiveRunConfig | null>(null);
  const lastConsumedBankReqRef = useRef<number>(-1);
  const lastConsumedExamReqRef = useRef<number>(-1);
  const prevActiveRef = useRef(active);

  const sessionLinesRef = useRef(0);
  const sessionLineScaledXpRef = useRef(0);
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
  const settingsOpenRef = useRef(settingsOpen);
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
  settingsOpenRef.current = settingsOpen;
  adaptivePlanRef.current = adaptivePlan;
  activeEngineRef.current = activeEngine;
  adaptiveSlotsRef.current = adaptiveSlots;
  adaptiveRoundNoRef.current = adaptiveRoundNo;
  adaptiveActiveSlotIdxRef.current = adaptiveActiveSlotIdx;
  adaptiveNormalSlotIdxRef.current = adaptiveNormalSlotIdx;
  adaptiveIsReplayRef.current = adaptiveIsReplay;
  onSessionCompletedRef.current = onSessionCompleted ?? onSessionSynced;
  onExamFinishedRef.current = onExamFinished;

  const handMaterial = normalizeHandMaterial(equipped?.handMaterial);
  const deskTheme = normalizeDeskTheme(equipped?.deskTheme);
  const keyEffect = normalizeKeyEffect(equipped?.keyEffect);
  const keyboardStyle = normalizeKeyboardStyle(equipped?.keyboardStyle);

  const navigateToOverview = useCallback(() => {
    if (typeof onNavigate === 'function') {
      onNavigate('overview');
    } else {
      onNavigateOverview?.();
    }
  }, [onNavigate, onNavigateOverview]);

  const clearHeldKeys = useCallback(() => {
    sharedSoundEngine.clearKeys();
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

  const isDiscarded = useCallback(
    () => Boolean(discardBeforeEpochRef && instanceEpoch < discardBeforeEpochRef.current),
    [discardBeforeEpochRef, instanceEpoch]
  );

  const flushEvents = useCallback(() => {
    if (isDiscarded()) {
      queue.discard();
      return Promise.resolve();
    }
    return queue.flush().catch(() => {
      // Retain the batch for the next interval. The close handler surfaces persistent failures.
    });
  }, [isDiscarded, queue]);
  const enqueueEvent = useCallback(
    (event: TypingEventPayload) => {
      if (isDiscarded()) {
        queue.discard();
        return;
      }
      queue.push(event);
    },
    [isDiscarded, queue]
  );

  const cancelIdleNotify = useCallback(() => {
    if (idleNotifyTimerRef.current !== null) {
      window.clearTimeout(idleNotifyTimerRef.current);
      idleNotifyTimerRef.current = null;
    }
  }, []);

  const notifySessionProgress = useCallback(() => {
    cancelIdleNotify();
    hasUnnotifiedLinesRef.current = false;
    void flushEvents().then(() => {
      if (!unmountedRef.current) {
        onSessionCompletedRef.current?.();
      }
    });
  }, [cancelIdleNotify, flushEvents]);

  const flushMidSetQuietly = useCallback(() => {
    hasUnnotifiedLinesRef.current = true;
    void flushEvents();
    cancelIdleNotify();
    idleNotifyTimerRef.current = window.setTimeout(() => {
      idleNotifyTimerRef.current = null;
      if (hasUnnotifiedLinesRef.current && !unmountedRef.current) {
        notifySessionProgress();
      }
    }, IDLE_NOTIFY_DEBOUNCE_MS);
  }, [cancelIdleNotify, flushEvents, notifySessionProgress]);

  const ensureSessionStartEmitted = useCallback(() => {
    const eng = engineRef.current;
    if (!eng || sessionStartEmittedRef.current) {
      return;
    }
    sessionStartEmittedRef.current = true;
    enqueueEvent(eng.createStartEvent('stealthtype-studio'));
  }, [enqueueEvent]);

  const finalizeCurrentEngine = useCallback((options?: { fixedDurationMs?: number }) => {
    if (isDiscarded()) {
      queue.discard();
      engineRef.current = null;
      sessionStartEmittedRef.current = false;
      hasUnnotifiedLinesRef.current = false;
      return null;
    }
    const eng = engineRef.current;
    if (!eng) {
      return null;
    }
    const finished = eng.finishSession(options);
    if (finished.summary.totalKeystrokes > 0) {
      ensureSessionStartEmitted();
      enqueueEvent(finished.endEvent);
    }
    engineRef.current = null;
    sessionStartEmittedRef.current = false;
    void flushEvents();
    return finished.summary;
  }, [enqueueEvent, ensureSessionStartEmitted, flushEvents, isDiscarded, queue]);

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

  const getIsAdaptiveEligible = useCallback(
    () =>
      !isDiscarded() &&
      !unmountedRef.current &&
      prefsRef.current.autoMode &&
      prefsRef.current.autoCoachEngine !== 'classic' &&
      (prefsRef.current.practiceMode ?? 'standard') === 'standard' &&
      !activeExamRef.current,
    [isDiscarded]
  );

  const setActualEngine = useCallback((engine: 'adaptive' | 'classic' | 'manual' | 'exam') => {
    activeEngineRef.current = engine;
    setActiveEngine(engine);
  }, []);

  const syncAdaptiveRibbon = useCallback(
    (roundNo: number, slots: AdaptiveSlot[], activeIdx: number, normalIdx: number, isReplay: boolean) => {
      adaptiveRoundNoRef.current = roundNo;
      adaptiveSlotsRef.current = slots;
      adaptiveActiveSlotIdxRef.current = activeIdx;
      adaptiveNormalSlotIdxRef.current = normalIdx;
      adaptiveIsReplayRef.current = isReplay;
      setAdaptiveRoundNo(roundNo);
      setAdaptiveSlots(slots);
      setAdaptiveActiveSlotIdx(activeIdx);
      setAdaptiveNormalSlotIdx(normalIdx);
      setAdaptiveIsReplay(isReplay);
    },
    []
  );

  const startBankSession = useCallback(
    async (
      requestedBankId: string,
      options: {
        isAuto: boolean;
        targetLines?: number;
        reuse?: { bank: WordbankData; items: WordbankData['items'] };
        stageIndex?: number;
        stageId?: string | null;
        stageLabel?: string | null;
        stageTip?: string | null;
        replayContext?: ReplayStageContext | null;
        metasOverride?: WordbankMeta[];
        modeOverride?: PracticeMode;
      }
    ) => {
      getCoordinator().invalidate();
      adaptiveRetryFnRef.current = null;
      setAdaptiveRetryAvailable(false);
      setActualEngine(options.isAuto ? 'classic' : 'manual');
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
      cancelSpeechSynthesis();
      clearHeldKeys();

      finalizeCurrentEngine();

      const metasOverride = options.metasOverride ?? bankMetasRef.current;
      let metas = metasOverride;
      const rawRequestId = requestedBankId;
      const isSpecialBankId =
        rawRequestId === AUTO_OPTION_VALUE ||
        rawRequestId === 'weak-drill' ||
        rawRequestId === 'full-benchmark' ||
        rawRequestId.startsWith('confusion:');
      if (!options.reuse && !isSpecialBankId && !metas.some((m) => m.id === rawRequestId)) {
        try {
          const refreshedMetas = await api.listWordbanks();
          if (reqId !== loadSeqRef.current || unmountedRef.current) {
            return;
          }
          if (refreshedMetas.length > 0) {
            metas = refreshedMetas;
            bankMetasRef.current = refreshedMetas;
            setBankMetas(refreshedMetas);
          }
        } catch {
          // Keep existing metas if refresh fails
        }
      }
      const bankId = resolveAvailableBankId(rawRequestId, metas, options.stageIndex);

      // Mode hygiene: full-benchmark always runs in standard mode with 20 lines
      // unless an explicit adaptive probe stage specifies a smaller count (e.g. 4).
      let pMode: PracticeMode = options.modeOverride ?? prefsRef.current.practiceMode ?? 'standard';
      if (rawRequestId === 'full-benchmark' && pMode !== 'standard') {
        pMode = 'standard';
        prefsRef.current = { ...prefsRef.current, practiceMode: 'standard' };
        setPrefs((p) => (p.practiceMode === 'standard' ? p : { ...p, practiceMode: 'standard' }));
      }

      try {
        // Ensure recent keystrokes hit SQLite before building a fresh weak-drill set.
        if (!options.reuse && bankId === 'weak-drill') {
          await flushEvents();
          if (reqId !== loadSeqRef.current || unmountedRef.current) {
            return;
          }
        }

        let bank: WordbankData;
        if (options.reuse) {
          bank = options.reuse.bank;
        } else if (bankId.startsWith('confusion:')) {
          const rest = bankId.slice('confusion:'.length);
          const sep = rest.indexOf(':');
          const rawExp = sep === -1 ? rest : rest.slice(0, sep);
          const rawAct = sep === -1 ? '' : rest.slice(sep + 1);
          const safeDecode = (v: string, fb: string) => {
            try {
              return decodeURIComponent(v) || fb;
            } catch {
              return v || fb;
            }
          };
          const exp = safeDecode(rawExp, 'o');
          const act = safeDecode(rawAct, 'p');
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

        const sprintOpt = PRACTICE_MODE_OPTIONS.find((m) => m.id === pMode);
        sprintStartedRef.current = false;
        if (sprintOpt?.seconds) {
          const ms = sprintOpt.seconds * 1000;
          sprintDurationLimitMsRef.current = ms;
          sprintRemainingRef.current = ms;
          sprintSecRef.current = sprintOpt.seconds;
          setSprintSecondsLeft(sprintOpt.seconds);
        } else {
          sprintDurationLimitMsRef.current = null;
          sprintRemainingRef.current = null;
          sprintSecRef.current = null;
          setSprintSecondsLeft(null);
        }
        heartsLeftRef.current = 3;
        setHeartsLeft(3);
        survivalMistakesRef.current = [];
        lineStartActiveMsRef.current = 0;
        lineCharTimestampsRef.current = [];
        lineHadErrorRef.current = false;
        slowestSegmentRef.current = null;
        lastSpokenWordRef.current = '';
        setPaceCharIndex(null);

        const isAdaptiveQuickProbe =
          rawRequestId === 'full-benchmark' &&
          options.isAuto &&
          typeof options.targetLines === 'number' &&
          options.targetLines > 0 &&
          options.targetLines < 20;

        const targetCount =
          rawRequestId === 'full-benchmark'
            ? isAdaptiveQuickProbe
              ? options.targetLines!
              : 20
            : pMode === 'survival'
              ? Math.min(bank.items.length, SURVIVAL_UPCOMING_KEEP + 1)
              : (options.targetLines ?? Math.min(bank.items.length, MANUAL_SET_SIZE));

        if (isDiscarded()) return;
        let sliced: WordbankData['items'];
        let isDynamicRun = isDynamicBankId(rawRequestId, bank.id);
        if (options.reuse) {
          sliced = options.reuse.items;
        } else if (rawRequestId === 'full-benchmark') {
          // The backend already samples and shuffles the 20-question assessment.
          sliced = bank.items.slice(0, targetCount);
          isDynamicRun = true;
        } else {
          const draw = drawPracticeSet(bank, {
            requestBankId: rawRequestId,
            targetCount,
            recentLineKeys: getCoordinator().getSnapshot().recentLineKeys
          });
          sliced = draw.items;
          isDynamicRun = draw.isDynamic;
          if (pMode !== 'standard') bank = { ...bank, items: draw.pool };
        }
        if (!sliced.length) {
          setLoadError('该词库暂无可用的练习内容');
          setActiveBank(null);
          setSessionItems([]);
          setSnapshot(null);
          return;
        }
        survivalPoolCursorRef.current = sliced.length % bank.items.length;

        const engine = new SessionEngine(bank.id, bank.name);
        const snap = engine.startLine(sliced[0]);

        const computedStageLabel =
          rawRequestId === 'full-benchmark' && isAdaptiveQuickProbe
            ? `${options.stageLabel ?? options.replayContext?.label ?? '全面快测'}（${targetCount} 题快测）`
            : options.stageLabel ?? options.replayContext?.label ?? null;

        runConfigRef.current = {
          requestBankId: rawRequestId,
          displayBankId: bank.id,
          stageId: options.stageId ?? options.replayContext?.stageId ?? null,
          stageLabel: computedStageLabel,
          mode: pMode,
          targetLineCount: sliced.length,
          isAuto: options.isAuto,
          intent: options.replayContext ? 'replay' : 'normal',
          isAdaptive: false,
          isDynamic: isDynamicRun,
          replayContext: options.replayContext ?? null,
          items: sliced
        };

        engineRef.current = engine;
        sessionStartEmittedRef.current = false;
        stageTargetRef.current = sliced.length;
        replayStageRef.current = options.replayContext ?? null;
        recentAccuraciesRef.current = [];
        sessionLinesRef.current = 0;
        sessionLineScaledXpRef.current = 0;

        setActiveBank(bank);
        setSessionItems(sliced);
        setCurrentIndex(0);
        setSnapshot(snap);
        setPaused(false);
        setIdleTimedOut(false);
        setSessionLinesDone(0);
        setSessionLineScaledXp(0);
        setCoachStageTick((t) => t + 1);
        prevComboRef.current = 0;

        const bankDesc = bank.description ?? metas.find((m) => m.id === bank.id)?.description ?? '';
        if (options.isAuto) {
          if (computedStageLabel) {
            setCoachLabel(computedStageLabel);
            setCoachTip(options.stageTip ?? (bank.id === 'weak-drill' && bankDesc ? bankDesc : ''));
          } else {
            const stInfo = formatStageStatus(Boolean(options.replayContext));
            setCoachLabel(stInfo.label);
            setCoachTip(bank.id === 'weak-drill' && bankDesc ? bankDesc : stInfo.tip);
          }
        } else {
          setCoachLabel(rawRequestId === 'full-benchmark' ? '全面测试 · 20 题' : '');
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
    [clearHeldKeys, finalizeCurrentEngine, flushEvents, formatStageStatus, getCoordinator, isDiscarded, resetSmartTimer, setActualEngine]
  );

  const startAdaptiveSlot = useCallback(
    async (
      slot: AdaptiveSlot,
      options: {
        roundNo: number;
        roundSlots: AdaptiveSlot[];
        slotIndex: number;
        normalIndex: number;
        intent: 'normal' | 'replay';
        seq: number;
        metasOverride?: WordbankMeta[];
        planOverride?: AdaptiveCoachPlan | null;
        bannerPrefix?: string;
        reuse?: {
          bank: WordbankData;
          items: WordbankData['items'];
          origIndices?: number[];
          isDynamic?: boolean;
          sourceBankLen?: number;
        };
      }
    ): Promise<boolean> => {
      const coordinator = getCoordinator();
      if (!coordinator.isCurrent(options.seq, getIsAdaptiveEligible)) {
        return false;
      }
      loadSeqRef.current += 1;
      const reqId = loadSeqRef.current;
      const runInstance = ++adaptiveRunInstanceRef.current;

      setActualEngine('adaptive');
      setLoading(true);
      setLoadError(null);
      adaptiveRetryFnRef.current = null;
      setAdaptiveRetryAvailable(false);
      setCompletedSet(null);
      setModalDismissed(false);
      setActiveExam(null);
      setExamResult(null);
      setExamSubmitting(false);
      setExamSubmitError(null);
      pendingExamSubmissionRef.current = null;
      setLastWasError(false);
      setLastPressed(null);
      cancelSpeechSynthesis();
      clearHeldKeys();
      finalizeCurrentEngine();

      const snap = coordinator.getSnapshot();
      let metas = options.metasOverride ?? bankMetasRef.current;
      const planForCopy = options.planOverride !== undefined ? options.planOverride : adaptivePlanRef.current;

      const applyLoaded = (
        chosenSlot: AdaptiveSlot,
        updatedSlots: AdaptiveSlot[],
        bank: WordbankData,
        items: WordbankData['items'],
        origIndices: number[] | undefined,
        isDynamic: boolean,
        sourceBankLen: number | undefined
      ) => {
        sprintStartedRef.current = false;
        sprintDurationLimitMsRef.current = null;
        sprintRemainingRef.current = null;
        sprintSecRef.current = null;
        setSprintSecondsLeft(null);
        heartsLeftRef.current = 3;
        setHeartsLeft(3);
        survivalMistakesRef.current = [];
        lineStartActiveMsRef.current = 0;
        lineCharTimestampsRef.current = [];
        lineHadErrorRef.current = false;
        slowestSegmentRef.current = null;
        lastSpokenWordRef.current = '';
        adaptiveRunWordsRef.current = new Set();
        setPaceCharIndex(null);

        const copy = describeAdaptiveSlot(
          chosenSlot,
          options.roundNo,
          options.slotIndex,
          updatedSlots.length,
          metas,
          planForCopy,
          snap.recent
        );
        const headerLabel =
          options.intent === 'replay' ? `单独练习 · ${copy.stageHeader}` : copy.stageHeader;

        const engine = new SessionEngine(bank.id, bank.name);
        const firstSnap = engine.startLine(items[0]!);

        runConfigRef.current = {
          requestBankId: chosenSlot.requestBankId,
          displayBankId: bank.id,
          stageId: chosenSlot.sourceStageId ?? null,
          stageLabel: headerLabel,
          mode: 'standard',
          targetLineCount: items.length,
          isAuto: true,
          intent: options.intent,
          isAdaptive: true,
          roundNo: options.roundNo,
          slotId: chosenSlot.slotId,
          bankKey: chosenSlot.bankKey,
          category: chosenSlot.category,
          role: chosenSlot.role,
          direction: chosenSlot.direction,
          itemOrigIndices: origIndices,
          isDynamic,
          sourceBankLen,
          replayContext:
            options.intent === 'replay'
              ? {
                  bankId: chosenSlot.requestBankId,
                  bankName: bank.name,
                  targetLines: items.length,
                  label: headerLabel,
                  stageId: chosenSlot.sourceStageId ?? null
                }
              : null,
          items
        };

        engineRef.current = engine;
        sessionStartEmittedRef.current = false;
        stageTargetRef.current = items.length;
        replayStageRef.current = runConfigRef.current.replayContext;
        recentAccuraciesRef.current = [];
        sessionLinesRef.current = 0;
        sessionLineScaledXpRef.current = 0;

        syncAdaptiveRibbon(
          options.roundNo,
          updatedSlots,
          options.slotIndex,
          options.normalIndex,
          options.intent === 'replay'
        );
        setActiveBank(bank);
        setSessionItems(items);
        setCurrentIndex(0);
        setSnapshot(firstSnap);
        setPaused(false);
        setIdleTimedOut(false);
        setSessionLinesDone(0);
        setSessionLineScaledXp(0);
        prevComboRef.current = 0;
        setCoachLabel(headerLabel);
        setCoachTip(copy.reason);

        if (options.bannerPrefix) {
          showTransientBanner(`${options.bannerPrefix}${copy.roleTitle} · ${bank.name}`);
        } else if (options.intent === 'replay') {
          showTransientBanner(`单独练习，不改变本轮进度（${bank.name}）`);
        }

        if (bank.description) {
          setBankMetas((prev) =>
            prev.map((m) => (m.id === bank.id ? { ...m, description: bank.description ?? m.description } : m))
          );
        }

        setLoading(false);
        resetSmartTimer();
      };

      if (options.reuse && options.reuse.items.length > 0) {
        applyLoaded(
          slot,
          options.roundSlots,
          options.reuse.bank,
          options.reuse.items,
          options.reuse.origIndices,
          Boolean(options.reuse.isDynamic),
          options.reuse.sourceBankLen
        );
        return true;
      }

      const recentWordsSet = new Set<string>();
      for (const batch of adaptiveRecentWordsRef.current) {
        for (const w of batch) recentWordsSet.add(w);
      }

      const fetchSlotBank = async (cand: AdaptiveSlot) => {
        if (cand.requestBankId === 'weak-drill') {
          await flushEvents();
          if (
            !coordinator.isCurrent(options.seq, getIsAdaptiveEligible) ||
            reqId !== loadSeqRef.current ||
            runInstance !== adaptiveRunInstanceRef.current
          ) {
            return null;
          }
        }

        let bank: WordbankData;
        if (cand.requestBankId.startsWith('confusion:')) {
          const parsed = parseConfusionRequest(cand.requestBankId);
          if (!parsed) {
            throw new Error('无效的易混专练请求');
          }
          bank = await api.getConfusionDrill(parsed.expected, parsed.actual, 14);
        } else {
          bank = await api.getWordbankItems(cand.requestBankId);
        }

        if (
          !coordinator.isCurrent(options.seq, getIsAdaptiveEligible) ||
          reqId !== loadSeqRef.current ||
          runInstance !== adaptiveRunInstanceRef.current
        ) {
          return null;
        }

        return bank;
      };

      const blockedKeys = new Set<string>();
      const usedInRound = new Set(
        options.roundSlots
          .filter((s) => s.slotId !== slot.slotId)
          .map((s) => s.bankKey)
      );
      let candidates: AdaptiveSlot[] = [slot];
      let refreshedMetas = false;

      for (let attempt = 0; attempt < candidates.length; attempt += 1) {
        const cand = candidates[attempt]!;
        let failed = false;
        try {
          const bank = await fetchSlotBank(cand);
          if (!bank || !coordinator.isCurrent(options.seq, getIsAdaptiveEligible) ||
              reqId !== loadSeqRef.current || runInstance !== adaptiveRunInstanceRef.current) {
            return false;
          }
          const selected = drawPracticeSet(bank, {
            requestBankId: cand.requestBankId,
            targetCount: cand.targetLines,
            recentLineKeys: snap.recentLineKeys,
            recentEnglishWords: recentWordsSet
          });
          if (selected.items.length === 0) {
            failed = true;
          } else {
            let nextSlots = options.roundSlots;
            if (attempt > 0) {
              nextSlots = options.roundSlots.map((s) =>
                s.slotId === slot.slotId ? { ...cand, slotId: slot.slotId } : s
              );
              if (options.intent === 'normal') {
                coordinator.replaceSlot(options.roundNo, slot.slotId, cand, Date.now());
              }
              showTransientBanner(`原词库不可用，已替换为「${bank.name}」`, 'warn');
            }
            applyLoaded(
              cand,
              nextSlots,
              bank,
              selected.items,
              selected.origIndices,
              selected.isDynamic,
              bank.items.length
            );
            return true;
          }
        } catch {
          if (
            !coordinator.isCurrent(options.seq, getIsAdaptiveEligible) ||
            reqId !== loadSeqRef.current ||
            runInstance !== adaptiveRunInstanceRef.current
          ) {
            return false;
          }
          failed = true;
        }

        if (failed) {
          blockedKeys.add(cand.bankKey);
          if (!refreshedMetas) {
            refreshedMetas = true;
            try {
              const latest = await api.listWordbanks();
              if (
                !coordinator.isCurrent(options.seq, getIsAdaptiveEligible) ||
                reqId !== loadSeqRef.current ||
                runInstance !== adaptiveRunInstanceRef.current
              ) {
                return false;
              }
              if (latest.length > 0) {
                metas = latest;
                bankMetasRef.current = latest;
                setBankMetas(latest);
              }
            } catch {
              // Keep existing metas on refresh error
            }
            if (!coordinator.isCurrent(options.seq, getIsAdaptiveEligible)) return false;
            const fallbacks = pickFallbackBanksForSlot(
              slot,
              metas,
              snap.recent,
              options.roundNo,
              usedInRound,
              blockedKeys,
              2
            );
            candidates = [...candidates, ...fallbacks];
          }
        }
      }

      if (
        coordinator.isCurrent(options.seq, getIsAdaptiveEligible) &&
        reqId === loadSeqRef.current &&
        runInstance === adaptiveRunInstanceRef.current
      ) {
        setLoadError('当前词库及备选均不可用，请重试');
        setActiveBank(null);
        setSessionItems([]);
        setSnapshot(null);
        setLoading(false);
        adaptiveRetryFnRef.current = () => {
          const retrySeq = coordinator.beginRequest();
          void startAdaptiveSlot(slot, {
            ...options,
            seq: retrySeq,
            metasOverride: bankMetasRef.current
          });
        };
        setAdaptiveRetryAvailable(true);
      }
      return false;
    },
    [
      clearHeldKeys,
      finalizeCurrentEngine,
      flushEvents,
      getCoordinator,
      getIsAdaptiveEligible,
      resetSmartTimer,
      setActualEngine,
      showTransientBanner,
      syncAdaptiveRibbon
    ]
  );

  const prepareNextAdaptiveRoundForModal = useCallback(
    async (seq: number, pendingRoundNo: number): Promise<RotationSnapshot | null> => {
      const coordinator = getCoordinator();
      const result = await coordinator.prepareNextRound(
        {
          flushEvents,
          getPlan: () => api.getAdaptiveCoachPlan(),
          getMetas: () => api.listWordbanks(),
          isActive: getIsAdaptiveEligible
        },
        seq
      );
      if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) {
        return null;
      }
      if (result.status === 'ready' && result.snapshot && result.snapshot.slots.length > 0) {
        if (result.plan !== undefined) {
          adaptivePlanRef.current = result.plan;
          setAdaptivePlan(result.plan);
        }
        const firstSlot = result.snapshot.slots[0]!;
        const nextCopy = describeAdaptiveSlot(
          firstSlot,
          result.snapshot.roundNo,
          0,
          result.snapshot.slots.length,
          bankMetasRef.current,
          result.plan ?? adaptivePlanRef.current,
          result.snapshot.recent
        );
        setCompletedSet((prev) =>
          prev && prev.pendingRoundNo === pendingRoundNo
            ? {
                ...prev,
                preparingNextRound: false,
                nextRoundError: null,
                nextStageLabel: `${nextCopy.roleTitle} · ${nextCopy.bankName}`
              }
            : prev
        );
        return result.snapshot;
      }
      if (result.status === 'empty' || result.status === 'error') {
        const msg =
          result.status === 'empty'
            ? '暂无可用词库安排下一轮，请点击重试'
            : '下一轮诊断加载失败，请点击重试';
        setCompletedSet((prev) =>
          prev && prev.pendingRoundNo === pendingRoundNo
            ? {
                ...prev,
                preparingNextRound: false,
                nextRoundError: msg,
                nextStageLabel: null
              }
            : prev
        );
      }
      return null;
    },
    [flushEvents, getCoordinator, getIsAdaptiveEligible]
  );

  const startClassicAutoCoachRun = useCallback(
    async (metas?: WordbankMeta[], bannerPrefix?: string) => {
      getCoordinator().invalidate();
      setActualEngine('classic');
      coachRef.current.ensureDate();
      const st = coachRef.current.getCurrentStage();
      const remaining = Math.max(1, st.targetLines - st.lineInStage);
      if (bannerPrefix) {
        showTransientBanner(`${bannerPrefix}${coachRef.current.getStatusLabel()}`);
      }
      await startBankSession(st.bankId, {
        isAuto: true,
        targetLines: remaining,
        stageIndex: st.stageIndex,
        metasOverride: metas
      });
    },
    [getCoordinator, setActualEngine, showTransientBanner, startBankSession]
  );
  startClassicAutoCoachRef.current = startClassicAutoCoachRun;

  const enterAdaptiveMode = useCallback(
    async (metasOverride?: WordbankMeta[], bannerPrefix?: string) => {
      // Invalidate pending manual/exam loads before waiting for a new diagnosis.
      loadSeqRef.current += 1;
      activeExamRef.current = null;
      setActiveExam(null);
      finalizeCurrentEngine();
      const coordinator = getCoordinator();
      const seq = coordinator.beginRequest();
      setLoading(true);
      setLoadError(null);
      adaptiveRetryFnRef.current = null;
      setAdaptiveRetryAvailable(false);

      const now = Date.now();
      coordinator.reloadFromStorage(now);
      coordinator.expireIfStale(now);
      const snap = coordinator.getSnapshot();

      const metas =
        metasOverride && metasOverride.length > 0 ? metasOverride : bankMetasRef.current;

      // Resume an active unfinished round cleanly without re-planning.
      if (snap.slots.length > 0 && snap.nextIndex < snap.slots.length) {
        const slot = snap.slots[snap.nextIndex]!;
        setActualEngine('adaptive');
        syncAdaptiveRibbon(snap.roundNo, snap.slots, snap.nextIndex, snap.nextIndex, false);
        // Fetch diagnosis strictly for the info strip & weak-stage counts without altering frozen slots.
        void api
          .getAdaptiveCoachPlan()
          .then((plan) => {
            if (!coordinator.isCurrent(seq, getIsAdaptiveEligible) || !plan) return;
            adaptivePlanRef.current = plan;
            setAdaptivePlan(plan);
          })
          .catch(() => {
            // Keep UI working without diagnosis strip if refresh fails transiently
          });
        await startAdaptiveSlot(slot, {
          roundNo: snap.roundNo,
          roundSlots: snap.slots,
          slotIndex: snap.nextIndex,
          normalIndex: snap.nextIndex,
          intent: 'normal',
          seq,
          metasOverride: metas,
          bannerPrefix
        });
        return;
      }

      // Otherwise flush events, diagnose, plan a new round, and persist it.
      try {
        await flushEvents();
        if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) {
          return;
        }
        const [plan, freshMetas] = await Promise.all([
          api.getAdaptiveCoachPlan(),
          metasOverride && metasOverride.length > 0
            ? Promise.resolve(metasOverride)
            : api.listWordbanks().catch(() => metas)
        ]);
        if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) {
          return;
        }
        if (freshMetas.length > 0) {
          bankMetasRef.current = freshMetas;
          setBankMetas(freshMetas);
        }
        if (freshMetas.length === 0) {
          setLoadError('暂无可用词库，请稍后重试');
          setLoading(false);
          adaptiveRetryFnRef.current = () => {
            void enterAdaptiveMode(undefined, bannerPrefix);
          };
          setAdaptiveRetryAvailable(true);
          return;
        }

        if (!plan || plan.stages.length === 0) {
          showTransientBanner('暂用经典训练', 'warn');
          await startClassicAutoCoachRef.current(freshMetas, bannerPrefix);
          return;
        }

        const planned = planAdaptiveRound(plan, freshMetas, snap.recent, snap.roundNo + 1);
        if (!planned.mode || planned.slots.length === 0) {
          setLoadError('暂无可编排的可用词库，请稍后重试');
          setLoading(false);
          adaptiveRetryFnRef.current = () => {
            void enterAdaptiveMode(undefined, bannerPrefix);
          };
          setAdaptiveRetryAvailable(true);
          return;
        }

        const nextRoundNo = snap.roundNo + 1;
        const nextSnap: RotationSnapshot = {
          ...snap,
          roundNo: nextRoundNo,
          slots: planned.slots,
          nextIndex: 0,
          recent: snap.recent.filter((r) => r.roundNo >= Math.max(0, nextRoundNo - 3)),
          updatedAt: Date.now()
        };
        if (!coordinator.commitSnapshot(nextSnap, seq, getIsAdaptiveEligible)) {
          return;
        }
        adaptivePlanRef.current = plan;
        setAdaptivePlan(plan);
        setActualEngine('adaptive');
        await startAdaptiveSlot(planned.slots[0]!, {
          roundNo: nextSnap.roundNo,
          roundSlots: nextSnap.slots,
          slotIndex: 0,
          normalIndex: 0,
          intent: 'normal',
          seq,
          metasOverride: freshMetas,
          planOverride: plan,
          bannerPrefix
        });
      } catch {
        if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) {
          return;
        }
        if (metas.length === 0) {
          setLoadError('无法加载智能训练计划，请重试');
          setLoading(false);
          adaptiveRetryFnRef.current = () => {
            void enterAdaptiveMode(undefined, bannerPrefix);
          };
          setAdaptiveRetryAvailable(true);
          return;
        }
        showTransientBanner('暂用经典训练', 'warn');
        await startClassicAutoCoachRef.current(metas, bannerPrefix);
      }
    },
    [
      finalizeCurrentEngine,
      flushEvents,
      getCoordinator,
      getIsAdaptiveEligible,
      setActualEngine,
      showTransientBanner,
      startAdaptiveSlot,
      syncAdaptiveRibbon
    ]
  );

  const launchNextAdaptiveStage = useCallback(
    async (isSkip: boolean) => {
      const coordinator = getCoordinator();
      const lockToken = coordinator.acquireLaunchLock();
      if (lockToken === null) {
        return;
      }
      try {
        const cfg = runConfigRef.current;
        if (isSkip) {
          if (cfg?.isAdaptive && cfg.intent === 'normal' && cfg.roundNo !== undefined && cfg.slotId) {
            const settleRes = coordinator.settleCurrentSlot(
              cfg.roundNo,
              cfg.slotId,
              'skipped',
              Date.now()
            );
            if (settleRes.roundEnded) {
              const seq = coordinator.beginRequest();
              const nextSnap = await prepareNextAdaptiveRoundForModal(seq, cfg.roundNo);
              if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) return;
              if (nextSnap && nextSnap.slots.length > 0) {
                await startAdaptiveSlot(nextSnap.slots[0]!, {
                  roundNo: nextSnap.roundNo,
                  roundSlots: nextSnap.slots,
                  slotIndex: 0,
                  normalIndex: 0,
                  intent: 'normal',
                  seq
                });
              } else {
                setLoadError('下一轮安排失败，请点击重试');
                setActiveBank(null);
                setSessionItems([]);
                setSnapshot(null);
                setLoading(false);
                adaptiveRetryFnRef.current = () => {
                  void enterAdaptiveMode();
                };
                setAdaptiveRetryAvailable(true);
              }
              return;
            }
            if (settleRes.snapshot.slots.length > 0) {
              const seq = coordinator.beginRequest();
              const nextIdx = settleRes.snapshot.nextIndex;
              await startAdaptiveSlot(settleRes.snapshot.slots[nextIdx]!, {
                roundNo: settleRes.snapshot.roundNo,
                roundSlots: settleRes.snapshot.slots,
                slotIndex: nextIdx,
                normalIndex: nextIdx,
                intent: 'normal',
                seq
              });
              return;
            }
          }
          // Skip during a replay returns to the current normal slot without marking a skip.
        }

        const snap = coordinator.getSnapshot();
        if (snap.slots.length > 0 && snap.nextIndex < snap.slots.length) {
          const seq = coordinator.beginRequest();
          await startAdaptiveSlot(snap.slots[snap.nextIndex]!, {
            roundNo: snap.roundNo,
            roundSlots: snap.slots,
            slotIndex: snap.nextIndex,
            normalIndex: snap.nextIndex,
            intent: 'normal',
            seq
          });
          return;
        }

        // At round boundary: share the in-flight prepareNextRound promise with the modal.
        const pendingRoundNo = completedRef.current?.pendingRoundNo ?? snap.roundNo;
        const seq = coordinator.getGeneration();
        setCompletedSet((prev) =>
          prev
            ? {
                ...prev,
                preparingNextRound: true,
                nextRoundError: null
              }
            : prev
        );
        const prepared = await prepareNextAdaptiveRoundForModal(seq, pendingRoundNo);
        if (!coordinator.isCurrent(seq, getIsAdaptiveEligible)) {
          return;
        }
        if (prepared && prepared.slots.length > 0) {
          const startSeq = coordinator.beginRequest();
          await startAdaptiveSlot(prepared.slots[0]!, {
            roundNo: prepared.roundNo,
            roundSlots: prepared.slots,
            slotIndex: 0,
            normalIndex: 0,
            intent: 'normal',
            seq: startSeq
          });
        }
      } finally {
        coordinator.releaseLaunchLock(lockToken);
      }
    },
    [
      enterAdaptiveMode,
      getCoordinator,
      getIsAdaptiveEligible,
      prepareNextAdaptiveRoundForModal,
      startAdaptiveSlot
    ]
  );

  const startExamSession = useCallback(
    async (tierId: RankTierId | string) => {
      getCoordinator().invalidate();
      adaptiveRetryFnRef.current = null;
      setAdaptiveRetryAvailable(false);
      setActualEngine('exam');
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
        if (!exam.items?.length || exam.bankIds?.length !== exam.items.length ||
            exam.bankIds.some(id => !id?.trim())) {
          setLoadError(!exam.items?.length
            ? '无法生成段位晋级考试题目，请稍后重试'
            : '晋级考试题目与词库信息不匹配，请重新开考');
          setActiveExam(null);
          setSessionItems([]);
          setSnapshot(null);
          return;
        }

        const examBank: WordbankData = {
          id: `exam-${exam.targetTierId}`,
          name: `段位晋级考 · ${exam.targetTierName}`,
          mode: 'mixed',
          items: exam.items,
          description: exam.description
        };
        const engine = new SessionEngine(examBank.id, examBank.name, {
          strictExamTiming: true,
          lineBankIds: exam.bankIds
        });
        const snap = engine.startLine(exam.items[0]);
        sprintStartedRef.current = false;
        sprintDurationLimitMsRef.current = null;
        sprintRemainingRef.current = null;
        sprintSecRef.current = null;
        setSprintSecondsLeft(null);
        lineStartActiveMsRef.current = 0;
        lineCharTimestampsRef.current = [];
        lineHadErrorRef.current = false;
        slowestSegmentRef.current = null;
        setPaceCharIndex(null);
        runConfigRef.current = null;

        engineRef.current = engine;
        sessionStartEmittedRef.current = false;
        stageTargetRef.current = exam.items.length;
        replayStageRef.current = null;
        recentAccuraciesRef.current = [];
        sessionLinesRef.current = 0;
        sessionLineScaledXpRef.current = 0;
        examLinesCompletedRef.current = 0;

        setActiveExam(exam);
        setActiveBank(examBank);
        setSessionItems(exam.items);
        setCurrentIndex(0);
        setSnapshot(snap);
        setPaused(false);
        setIdleTimedOut(false);
        setSessionLinesDone(0);
        setSessionLineScaledXp(0);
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
    [clearHeldKeys, finalizeCurrentEngine, flushEvents, getCoordinator, resetSmartTimer, setActualEngine]
  );

  const startAutoModeRun = useCallback(
    async (metas?: WordbankMeta[], bannerPrefix?: string) => {
      const p = prefsRef.current;
      if (p.autoCoachEngine !== 'classic' && (p.practiceMode ?? 'standard') === 'standard') {
        await enterAdaptiveMode(metas, bannerPrefix);
        return;
      }
      await startClassicAutoCoachRun(metas, bannerPrefix);
    },
    [enterAdaptiveMode, startClassicAutoCoachRun]
  );

  const exitExamToPractice = useCallback(() => {
    activeExamRef.current = null;
    setActiveExam(null);
    setExamResult(null);
    setExamSubmitting(false);
    setExamSubmitError(null);
    pendingExamSubmissionRef.current = null;
    const p = prefsRef.current;
    if (p.autoMode) {
      void startAutoModeRun();
    } else {
      void startBankSession(p.selectedBankId, { isAuto: false });
    }
  }, [startAutoModeRun, startBankSession]);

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
        const reason = err instanceof Error ? err.message : typeof err === 'string' ? err : '';
        setExamSubmitError(reason.trim() || '提交晋级考核成绩失败，请点击重试');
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
            prefsRef.current = { ...prefsRef.current, autoMode: true };
            void startAutoModeRun(metas);
          } else {
            setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: initialBankId }));
            prefsRef.current = { ...prefsRef.current, autoMode: false, selectedBankId: initialBankId };
            void startBankSession(initialBankId, {
              isAuto: false,
              metasOverride: metas
            });
          }
          return;
        }

        const initialPrefs = prefsRef.current;
        if (initialPrefs.autoMode) {
          void startAutoModeRun(metas);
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
  }, [startAutoModeRun, startBankSession]);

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
      prefsRef.current = { ...prefsRef.current, autoMode: true };
      void startAutoModeRun(undefined, '已切换至自动强化：');
    } else {
      setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: initialBankId }));
      prefsRef.current = { ...prefsRef.current, autoMode: false, selectedBankId: initialBankId };
      void startBankSession(initialBankId, { isAuto: false });
    }
  }, [
    bankMetasReady,
    initialBankId,
    initialBankRequestKey,
    onConsumeInitialBank,
    startAutoModeRun,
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

  // Track pause entry timestamp so blur auto-resume ignores stray key-repeats in the first 150ms.
  useEffect(() => {
    if (paused) {
      pausedAtRef.current = Date.now();
    }
  }, [paused]);

  // Respond cleanly when Practice tab becomes inactive/active (kept mounted by App shell)
  useEffect(() => {
    const wasActive = prevActiveRef.current;
    prevActiveRef.current = active;
    if (!active) {
      clearSmartTimer();
      cancelSpeechSynthesis();
      engineRef.current?.pause();
      imeComposingRef.current = false;
      clearHeldKeys();
      if (hasUnnotifiedLinesRef.current) {
        notifySessionProgress();
      } else {
        void flushEvents();
      }
      return;
    }
    if (!wasActive && active) {
      const latestPrefs = loadPrefs();
      if (latestPrefs.speedUnit !== prefsRef.current.speedUnit) {
        setPrefs((p) => ({ ...p, speedUnit: latestPrefs.speedUnit }));
      }
      if (prefsRef.current.autoMode && prefsRef.current.autoCoachEngine === 'classic') {
        const savedCoach = loadAutoCoachSnapshot();
        if (!savedCoach) {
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
      getCoordinator().invalidate();
      window.clearInterval(interval);
      clearSmartTimer();
      cancelIdleNotify();
      if (bannerTimerRef.current !== null) {
        window.clearTimeout(bannerTimerRef.current);
      }
      if (isDiscarded()) {
        queue.discard();
        engineRef.current = null;
        sessionStartEmittedRef.current = false;
        hasUnnotifiedLinesRef.current = false;
        return;
      }
      const hadPending = hasUnnotifiedLinesRef.current;
      finalizeCurrentEngine();
      if (hadPending) {
        onSessionCompletedRef.current?.();
      }
    };
  }, [cancelIdleNotify, clearSmartTimer, finalizeCurrentEngine, flushEvents, isDiscarded, queue]);

  // Report active Rank Exam state to App shell so tab navigation can confirm before leaving mid-exam
  useEffect(() => {
    onExamActiveChange?.(Boolean(activeExam && !examResult));
  }, [activeExam, examResult, onExamActiveChange]);

  useEffect(() => {
    return () => {
      onExamActiveChange?.(false);
    };
  }, [onExamActiveChange]);

  // Auto-pause on window blur / tab hidden so idle time never corrupts WPM or latency
  useEffect(() => {
    const pauseForBlur = () => {
      imeComposingRef.current = false;
      clearHeldKeys();
      clearSmartTimer();
      engineRef.current?.pause();
      void flushEvents();
      if (
        activeRef.current &&
        !completedRef.current &&
        !examResultRef.current &&
        !activeExamRef.current &&
        engineRef.current
      ) {
        const snap = engineRef.current.getSnapshot();
        if (snap.sessionChars > 0 || snap.cursorIndex > 0 || sprintStartedRef.current) {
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

  // Warm keyboard audio samples once Practice Studio mounts (deferred from cold startup)
  useEffect(() => {
    warmKeyboardSamples();
  }, []);

  // Trap focus inside active completion / exam result modals and restore on close
  useDialogFocusTrap(Boolean(activeExam && examResult), examModalRef, modalPrimaryBtnRef);
  useDialogFocusTrap(Boolean(completedSet && !modalDismissed), completeModalRef, modalPrimaryBtnRef);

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

  // Close settings popover on outside click
  useEffect(() => {
    if (!settingsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (settingsWrapRef.current && e.target instanceof Node && !settingsWrapRef.current.contains(e.target)) {
        setSettingsOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [settingsOpen]);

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
        prefsRef.current = { ...prefsRef.current, autoMode: true };
        void startAutoModeRun(undefined, '已切换至自动强化：');
      } else {
        setPrefs((p) => ({ ...p, autoMode: false, selectedBankId: value }));
        prefsRef.current = { ...prefsRef.current, autoMode: false, selectedBankId: value };
        void startBankSession(value, { isAuto: false });
      }
    },
    [startAutoModeRun, startBankSession]
  );

  const finishSpecialRun = useCallback(
    (reason: 'sprint' | 'survival') => {
      const currentBankName = activeBankRef.current?.name ?? '';
      const requestBankId = runConfigRef.current?.requestBankId ?? activeBankRef.current?.id ?? '';
      const fixedDurationMs = reason === 'sprint' ? (sprintDurationLimitMsRef.current ?? undefined) : undefined;
      const summary = finalizeCurrentEngine(fixedDurationMs ? { fixedDurationMs } : undefined);
      notifySessionProgress();
      clearHeldKeys();
      cancelSpeechSynthesis();
      sprintStartedRef.current = false;
      if (summary) {
        const earnedXp = estimateSessionXp(summary.totalChars, sessionLineScaledXpRef.current);
        const modeLabel =
          reason === 'survival'
            ? `3心生存结束（坚持 ${sessionLinesRef.current} 行）`
            : `${(prefsRef.current.practiceMode ?? '30s').toUpperCase()} 冲刺结束`;
        setModalDismissed(false);
        sharedSoundEngine.cue(reason === 'survival' ? 'fail' : 'complete');
        setCompletedSet({
          summary,
          bankName: currentBankName,
          requestBankId,
          stageLabel: modeLabel,
          nextStageLabel: null,
          dailyRoundCompleted: false,
          isAuto: false,
          isSprint: reason === 'sprint',
          isSurvival: reason === 'survival',
          earnedXp,
          modeTitle: modeLabel,
          linesDone: sessionLinesRef.current,
          slowestSegment: slowestSegmentRef.current,
          survivalMistakes: reason === 'survival' ? [...survivalMistakesRef.current] : undefined
        });
      }
    },
    [clearHeldKeys, finalizeCurrentEngine, notifySessionProgress]
  );

  const handleReplayAdaptiveStage = useCallback(
    (idx: number) => {
      if (activeEngineRef.current !== 'adaptive') return;
      const slots = adaptiveSlotsRef.current;
      const clicked = slots[idx];
      if (!clicked) return;

      const coordinator = getCoordinator();
      const liveSnap = coordinator.getSnapshot();
      const cfg = runConfigRef.current;
      const roundNo = adaptiveRoundNoRef.current;
      const isLiveRound = liveSnap.slots.length > 0 && liveSnap.roundNo === roundNo;
      const normalIdx = isLiveRound ? liveSnap.nextIndex : slots.length;

      // Clicking the active normal slot returns to normal progress (reusing items if already on it).
      if (isLiveRound && idx === liveSnap.nextIndex) {
        const sameLoaded =
          !completedRef.current &&
          cfg?.isAdaptive &&
          cfg.roundNo === roundNo &&
          cfg.slotId === clicked.slotId &&
          cfg.items.length > 0 &&
          activeBankRef.current;
        const seq = coordinator.beginRequest();
        void startAdaptiveSlot(clicked, {
          roundNo,
          roundSlots: liveSnap.slots,
          slotIndex: idx,
          normalIndex: idx,
          intent: 'normal',
          seq,
          reuse: sameLoaded
            ? {
                bank: activeBankRef.current!,
                items: cfg.items,
                origIndices: cfg.itemOrigIndices,
                isDynamic: cfg.isDynamic,
                sourceBankLen: cfg.sourceBankLen
              }
            : undefined
        });
        return;
      }

      // Clicking any other stage (or revisiting after completion) is a temporary replay.
      const reuseSame =
        cfg?.isAdaptive &&
        cfg.roundNo === roundNo &&
        cfg.slotId === clicked.slotId &&
        cfg.items.length > 0 &&
        activeBankRef.current;
      const seq = coordinator.beginRequest();
      void startAdaptiveSlot(clicked, {
        roundNo,
        roundSlots: slots,
        slotIndex: idx,
        normalIndex: normalIdx,
        intent: 'replay',
        seq,
        reuse: reuseSame
          ? {
              bank: activeBankRef.current!,
              items: cfg.items,
              origIndices: cfg.itemOrigIndices,
              isDynamic: cfg.isDynamic,
              sourceBankLen: cfg.sourceBankLen
            }
          : undefined
      });
    },
    [getCoordinator, startAdaptiveSlot]
  );

  const handleRestartSet = useCallback(
    (newSet = false) => {
      if (activeExamRef.current) {
        void startExamSession(activeExamRef.current.targetTierId);
        return;
      }
      const cfg = runConfigRef.current;

      // Adaptive standard mode: restart reuses original items (mid-stage stays normal; post-completion is replay).
      if (
        cfg?.isAdaptive &&
        activeEngineRef.current === 'adaptive' &&
        !newSet &&
        cfg.items.length > 0 &&
        activeBankRef.current
      ) {
        const slots = adaptiveSlotsRef.current;
        const roundNo = cfg.roundNo ?? adaptiveRoundNoRef.current;
        const slotIdx = Math.max(0, slots.findIndex((s) => s.slotId === cfg.slotId));
        const targetSlot = slots[slotIdx];
        if (targetSlot) {
          const isPostCompleteReplay = Boolean(completedRef.current);
          const intent: 'normal' | 'replay' = isPostCompleteReplay ? 'replay' : cfg.intent;
          const liveSnap = getCoordinator().getSnapshot();
          const normalIdx =
            liveSnap.slots.length > 0 && liveSnap.roundNo === roundNo
              ? liveSnap.nextIndex
              : slots.length;
          const seq = getCoordinator().beginRequest();
          void startAdaptiveSlot(targetSlot, {
            roundNo,
            roundSlots: slots,
            slotIndex: slotIdx,
            normalIndex: normalIdx,
            intent,
            seq,
            reuse: {
              bank: activeBankRef.current,
              items: cfg.items,
              origIndices: cfg.itemOrigIndices,
              isDynamic: cfg.isDynamic,
              sourceBankLen: cfg.sourceBankLen
            }
          });
          return;
        }
      }
      if (cfg?.isAdaptive) {
        void enterAdaptiveMode();
        return;
      }
      const bank = activeBankRef.current;
      if (!cfg || !bank) return;
      const replayContext = cfg.replayContext ?? (cfg.isAuto && completedRef.current ? {
        bankId: cfg.requestBankId,
        bankName: bank.name,
        targetLines: cfg.targetLineCount,
        label: completedRef.current.stageLabel ?? bank.name,
        stageId: cfg.stageId
      } : null);
      // Classic coach credits each line immediately. Restart only the remaining
      // part of a live stage, so completed lines aren't credited twice.
      const items = cfg.isAuto && !replayContext && cfg.mode === 'standard'
        ? cfg.items.slice(indexRef.current)
        : cfg.items;
      void startBankSession(cfg.requestBankId, {
        isAuto: cfg.isAuto,
        modeOverride: cfg.mode,
        targetLines: cfg.isAuto ? items.length : undefined,
        stageId: cfg.stageId,
        stageLabel: cfg.stageLabel,
        replayContext,
        reuse: newSet ? undefined : { bank, items }
      });
    },
    [enterAdaptiveMode, getCoordinator, startAdaptiveSlot, startBankSession, startExamSession]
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
    if (
      p.autoMode &&
      activeEngineRef.current === 'adaptive' &&
      (p.practiceMode ?? 'standard') === 'standard'
    ) {
      const isSkip = !completedRef.current;
      void launchNextAdaptiveStage(isSkip);
      return;
    }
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
        stageIndex: targetStage.stageIndex,
        replayContext: null
      });
    } else {
      handleRestartSet(true);
    }
  }, [handleRestartSet, launchNextAdaptiveStage, showTransientBanner, startBankSession]);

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
          const done = completedRef.current;
          if (done.isSprint || done.isSurvival) {
            handleRestartSet(false);
          } else if (done.isAuto) {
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

      // Clean instant restart: Alt+Shift+R or Ctrl+R (never trap Tab / Shift+Tab!)
      if (
        !e.repeat &&
        e.key.toLowerCase() === 'r' &&
        ((e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey) ||
          (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey))
      ) {
        e.preventDefault();
        handleRestartSet(false);
        return;
      }

      // Allow Tab / Shift+Tab freely for WCAG 2.1.2 keyboard navigation
      if (e.key === 'Tab') {
        return;
      }

      // Close display/audio popover cleanly on Escape
      if (e.key === 'Escape' && !e.repeat && settingsOpenRef.current) {
        e.preventDefault();
        setSettingsOpen(false);
        rootRef.current?.focus({ preventScroll: true });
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
        if (pausedRef.current) {
          pausedRef.current = false;
          setPaused(false);
          sharedSoundEngine.cue('resume');
          return;
        }
        if (activeExamRef.current) {
          showTransientBanner('晋级考核进行中，计时无法暂停（可点击「退出考核」）', 'warn');
          return;
        }
        sharedSoundEngine.cue('pause');
        pausedAtRef.current = Date.now();
        engineRef.current?.pause();
        cancelSpeechSynthesis();
        clearHeldKeys();
        setPaused(true);
        return;
      }

      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }

      // Close display/audio popover and release button focus when typing a printable key
      // so Spacebar is never hijacked by a focused toggle button inside pv-popover.
      let releasedPopoverFocus = false;
      if (
        settingsOpenRef.current &&
        !e.repeat &&
        e.key.length === 1 &&
        e.key.charCodeAt(0) >= 0x20 &&
        e.key.charCodeAt(0) <= 0x7e
      ) {
        settingsOpenRef.current = false;
        setSettingsOpen(false);
        releaseControlFocus();
        releasedPopoverFocus = true;
      }

      // Track live Left/Right Shift press for visual feedback & wrong-hand Shift ergonomics coaching
      if (e.key === 'Shift') {
        if (!e.repeat && !pausedRef.current) playSwitch(e.code || e.key, true);
        const shiftId: 'shift-left' | 'shift-right' = e.code === 'ShiftRight' ? 'shift-right' : 'shift-left';
        heldShiftRef.current = shiftId;
        setHeldShiftKeyId(shiftId);
        return;
      }

      // Only yield Space/Enter to an explicitly focused button INSIDE our toolbar/stage
      if (
        !releasedPopoverFocus &&
        e.target instanceof HTMLButtonElement &&
        rootRef.current?.contains(e.target) &&
        (e.key === ' ' || e.key === 'Enter')
      ) {
        return;
      }

      // Guard against browser scrolling / quick find on active keys
      if (e.key === ' ' || e.key === 'Backspace' || e.key === "'" || e.key === '/') {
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

      // Auto-resume cleanly from blur/Esc pause when user types a printable char after 150ms guard
      if (pausedRef.current) {
        const isPrintable =
          !e.repeat &&
          e.key.length === 1 &&
          e.key.charCodeAt(0) >= 0x20 &&
          e.key.charCodeAt(0) <= 0x7e;
        if (isPrintable && Date.now() - pausedAtRef.current >= BLUR_RESUME_GUARD_MS) {
          pausedRef.current = false;
          setPaused(false);
          sharedSoundEngine.cue('resume');
        } else {
          return;
        }
      }

      if (!engineRef.current || itemsRef.current.length === 0) {
        return;
      }

      if (['Tab', 'CapsLock', 'Enter'].includes(e.key)) {
        if (!e.repeat) playSwitch(e.code || e.key, true);
        return;
      }

      const engine = engineRef.current;

      if (e.key === 'Backspace') {
        if (!e.repeat) playSwitch(e.code || e.key, true);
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
      const expectedBefore = engine.getExpectedChar();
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

      const pModeNow = prefsRef.current.practiceMode ?? 'standard';
      if (
        !activeExamRef.current &&
        !sprintStartedRef.current &&
        (pModeNow === '15s' || pModeNow === '30s' || pModeNow === '60s')
      ) {
        sprintStartedRef.current = true;
        sprintLastTickRef.current = performance.now();
      }

      pressSeqRef.current += 1;
      setLastPressed({
        key: e.key,
        code: e.code,
        correct: outcome.accepted,
        seq: pressSeqRef.current
      });
      const flowNow =
        outcome.snapshot.comboStreak >= 100
          ? 3
          : outcome.snapshot.comboStreak >= 50
            ? 2
            : outcome.snapshot.comboStreak >= 25
              ? 1
              : 0;
      playSwitch(e.code || e.key, true, flowNow);
      setSnapshot(outcome.snapshot);

      if (outcome.event) {
        ensureSessionStartEmitted();
        enqueueEvent(outcome.event);
      }

      if (outcome.accepted) {
        setLastWasError(false);
        if (outcome.event) {
          const lineElapsed = Math.max(0, outcome.snapshot.sessionDurationMs - lineStartActiveMsRef.current);
          lineCharTimestampsRef.current[outcome.event.idx] = Math.round(lineElapsed);
        }
        if (outcome.lineCompleted && outcome.completedLine) {
          sharedSoundEngine.playLineComplete();
          enqueueEvent(outcome.completedLine);

          const finishedTimestamps = [...lineCharTimestampsRef.current];
          const bankForGhost = activeBankRef.current?.id ?? '';
          const seg = findSlowestSegment(outcome.completedLine.targetText, finishedTimestamps);
          if (seg && (!slowestSegmentRef.current || seg.durationMs > slowestSegmentRef.current.durationMs)) {
            slowestSegmentRef.current = seg;
          }
          if (!lineHadErrorRef.current && outcome.completedLine.errorCount === 0 && bankForGhost) {
            saveGhostEntry(
              bankForGhost,
              outcome.completedLine.targetText,
              finishedTimestamps,
              outcome.completedLine.durationMs,
              outcome.completedLine.cpm
            );
          }
          lineCharTimestampsRef.current = [];
          lineHadErrorRef.current = false;

          sessionLinesRef.current += 1;
          sessionLineScaledXpRef.current += estimateLineScaledXp(
            outcome.completedLine.charCount,
            outcome.completedLine.accuracy
          );
          setSessionLinesDone(sessionLinesRef.current);
          setSessionLineScaledXp(sessionLineScaledXpRef.current);
          setLineCelebrateSeq((s) => s + 1);

          // Rank Promotion Exam mode: advance exam items cleanly without touching AutoCoach
          const currentExam = activeExamRef.current;
          if (currentExam) {
            examLinesCompletedRef.current += 1;
            const nextExamIdx = indexRef.current + 1;
            if (nextExamIdx < itemsRef.current.length) {
              flushMidSetQuietly();
              const nextSnap = engine.startLine(itemsRef.current[nextExamIdx]);
              lineStartActiveMsRef.current = nextSnap.sessionDurationMs;
              setPaceCharIndex(null);
              setCurrentIndex(nextExamIdx);
              setSnapshot(nextSnap);
              resetSmartTimer();
            } else {
              const examSessionId = engine.sessionId;
              const summary = finalizeCurrentEngine();
              cancelIdleNotify();
              hasUnnotifiedLinesRef.current = false;
              clearHeldKeys();
              if (summary) {
                void submitExamPayload({
                  examId: currentExam.examId,
                  sessionId: examSessionId,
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

          // Timed sprint & 3-heart survival auto-advance with bounded rolling queue in survival
          const activePMode = prefsRef.current.practiceMode ?? 'standard';
          if (
            activePMode === '15s' ||
            activePMode === '30s' ||
            activePMode === '60s' ||
            activePMode === 'survival'
          ) {
            flushMidSetQuietly();
            const bankPool = activeBankRef.current?.items ?? itemsRef.current;
            let nextItems = itemsRef.current;
            let nextEndlessIdx = indexRef.current + 1;
            if (bankPool.length > 0) {
              if (activePMode === 'survival') {
                // Keep a bounded window: last 2 + current + upcoming 8
                nextItems = [...nextItems];
                while (nextItems.length - nextEndlessIdx <= SURVIVAL_UPCOMING_KEEP) {
                  nextItems.push(bankPool[survivalPoolCursorRef.current % bankPool.length]);
                  survivalPoolCursorRef.current = (survivalPoolCursorRef.current + 1) % bankPool.length;
                }
                if (nextEndlessIdx > SURVIVAL_HISTORY_KEEP) {
                  const drop = nextEndlessIdx - SURVIVAL_HISTORY_KEEP;
                  nextItems = nextItems.slice(drop);
                  nextEndlessIdx = SURVIVAL_HISTORY_KEEP;
                }
                itemsRef.current = nextItems;
                setSessionItems(nextItems);
              } else if (nextEndlessIdx >= nextItems.length) {
                const nextItem = bankPool[survivalPoolCursorRef.current % bankPool.length];
                survivalPoolCursorRef.current = (survivalPoolCursorRef.current + 1) % bankPool.length;
                nextItems = [...nextItems, nextItem];
                itemsRef.current = nextItems;
                setSessionItems(nextItems);
              }
            }
            const nextTargetItem = itemsRef.current[nextEndlessIdx];
            if (nextTargetItem) {
              const cfgRun = runConfigRef.current;
              const bankNow = activeBankRef.current;
              if (cfgRun && bankNow) {
                markPracticeLineShown(
                  cfgRun.requestBankId,
                  bankNow.id,
                  nextTargetItem.targetText,
                  Boolean(cfgRun.isDynamic)
                );
              }
              const nextSnap = engine.startLine(nextTargetItem);
              lineStartActiveMsRef.current = nextSnap.sessionDurationMs;
              setPaceCharIndex(null);
              setCurrentIndex(nextEndlessIdx);
              setSnapshot(nextSnap);
              resetSmartTimer();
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

          const cfgNow = runConfigRef.current;
          const isAuto = prefsRef.current.autoMode;
          const useAdaptive = Boolean(
            cfgNow?.isAdaptive && activeEngineRef.current === 'adaptive'
          );
          const isReplaying = cfgNow ? cfgNow.intent === 'replay' : Boolean(replayStageRef.current);
          const shouldAdvanceCoach = isAuto && !useAdaptive && !isReplaying;
          const stageBeforeStep = isAuto && !useAdaptive ? coachRef.current.getCurrentStage() : null;
          let autoStep = null;
          if (shouldAdvanceCoach) {
            autoStep = coachRef.current.recordLineComplete();
            saveAutoCoachSnapshot(coachRef.current.getSnapshot());
            setCoachStageTick((t) => t + 1);
          }

          if (useAdaptive && cfgNow && !isDiscarded()) {
            const finishedItem = itemsRef.current[indexRef.current];
            if (
              finishedItem &&
              (cfgNow.category === 'en_common' ||
                cfgNow.category === 'confusion' ||
                cfgNow.requestBankId === 'en-double' ||
                cfgNow.requestBankId === 'en-misspelled')
            ) {
              for (const w of extractEnglishWords(finishedItem)) {
                adaptiveRunWordsRef.current.add(w);
              }
            }

            getCoordinator().recordLine(
              outcome.completedLine.targetText,
              Date.now()
            );
          }

          const nextLineIdx = indexRef.current + 1;
          const reachedSetEnd = shouldAdvanceCoach
            ? Boolean(autoStep?.stageChanged)
            : nextLineIdx >= itemsRef.current.length;

          if (reachedSetEnd) {
            const currentBankName = activeBankRef.current?.name ?? '';
            const requestBankId = cfgNow?.requestBankId ?? activeBankRef.current?.id ?? '';
            const completedStageTitle = useAdaptive
              ? (cfgNow?.stageLabel ?? currentBankName)
              : isReplaying
                ? (replayStageRef.current?.label ?? currentBankName)
                : stageBeforeStep
                  ? stageBeforeStep.label
                  : null;
            if (isAuto && !useAdaptive && stageBeforeStep && !isReplaying) {
              stageTargetRef.current = stageBeforeStep.targetLines;
            }
            const summary = finalizeCurrentEngine();
            notifySessionProgress();
            clearHeldKeys();
            cancelSpeechSynthesis();

            if (useAdaptive && adaptiveRunWordsRef.current.size > 0) {
              adaptiveRecentWordsRef.current = [
                ...adaptiveRecentWordsRef.current,
                Array.from(adaptiveRunWordsRef.current)
              ].slice(-2);
              adaptiveRunWordsRef.current = new Set();
            }

            let isRoundEnd = false;
            let roundSummaryText: string | null = null;
            let preparingNextRound = false;
            let nextLabel: string | null = null;
            let pendingRoundNo: number | undefined;

            if (useAdaptive && cfgNow && !isDiscarded()) {
              const coordinator = getCoordinator();
              const roundNo = cfgNow.roundNo ?? adaptiveRoundNoRef.current;
              pendingRoundNo = roundNo;

              if (!isReplaying && cfgNow.slotId) {
                const settleRes = coordinator.settleCurrentSlot(
                  roundNo,
                  cfgNow.slotId,
                  'completed',
                  Date.now()
                );
                isRoundEnd = settleRes.roundEnded;
                if (settleRes.roundEnded) {
                  // Keep frozen round visible while next round prepares asynchronously.
                  syncAdaptiveRibbon(
                    roundNo,
                    adaptiveSlotsRef.current,
                    adaptiveActiveSlotIdxRef.current,
                    adaptiveSlotsRef.current.length,
                    false
                  );
                  roundSummaryText = formatRoundSummary(roundNo, settleRes.snapshot.recent);
                  preparingNextRound = true;
                  const prepSeq = coordinator.getGeneration();
                  void prepareNextAdaptiveRoundForModal(prepSeq, roundNo);
                } else if (settleRes.snapshot.slots.length > 0) {
                  const nIdx = settleRes.snapshot.nextIndex;
                  const nextSlot = settleRes.snapshot.slots[nIdx]!;
                  syncAdaptiveRibbon(
                    roundNo,
                    settleRes.snapshot.slots,
                    adaptiveActiveSlotIdxRef.current,
                    nIdx,
                    false
                  );
                  const nextCopy = describeAdaptiveSlot(
                    nextSlot,
                    roundNo,
                    nIdx,
                    settleRes.snapshot.slots.length,
                    bankMetasRef.current,
                    adaptivePlanRef.current,
                    settleRes.snapshot.recent
                  );
                  nextLabel = `${nextCopy.roleTitle} · ${nextCopy.bankName}`;
                }
              } else {
                const liveSnap = coordinator.getSnapshot();
                if (liveSnap.slots.length > 0 && liveSnap.nextIndex < liveSnap.slots.length) {
                  const nIdx = liveSnap.nextIndex;
                  const nextSlot = liveSnap.slots[nIdx]!;
                  const nextCopy = describeAdaptiveSlot(
                    nextSlot,
                    liveSnap.roundNo,
                    nIdx,
                    liveSnap.slots.length,
                    bankMetasRef.current,
                    adaptivePlanRef.current,
                    liveSnap.recent
                  );
                  nextLabel = `${nextCopy.roleTitle} · ${nextCopy.bankName}`;
                } else {
                  isRoundEnd = true;
                  preparingNextRound = true;
                  pendingRoundNo = liveSnap.roundNo;
                  const prepSeq = coordinator.getGeneration();
                  void prepareNextAdaptiveRoundForModal(prepSeq, liveSnap.roundNo);
                }
              }
            } else if (isAuto) {
              const nextSt = coachRef.current.getCurrentStage();
              nextLabel = nextSt.roundCompleted
                ? `自动循环 · ${nextSt.label}`
                : `自动 ${nextSt.stageIndex + 1}/${nextSt.totalStages} · ${nextSt.label}`;
            }

            if (summary) {
              const earnedXp = estimateSessionXp(summary.totalChars, sessionLineScaledXpRef.current);
              setModalDismissed(false);
              sharedSoundEngine.cue('complete');
              setCompletedSet({
                summary,
                bankName: currentBankName,
                requestBankId,
                stageLabel: completedStageTitle,
                nextStageLabel: nextLabel,
                dailyRoundCompleted: Boolean(autoStep?.dailyRoundCompleted),
                isAuto,
                isAdaptive: useAdaptive,
                isRoundEnd,
                isReplay: isReplaying,
                roundSummaryText,
                preparingNextRound,
                nextRoundError: null,
                pendingRoundNo,
                isSprint: false,
                isSurvival: false,
                earnedXp,
                linesDone: sessionLinesRef.current,
                slowestSegment: slowestSegmentRef.current
              });
            }
          } else if (nextLineIdx < itemsRef.current.length) {
            flushMidSetQuietly();
            const nextSnap = engine.startLine(itemsRef.current[nextLineIdx]);
            lineStartActiveMsRef.current = nextSnap.sessionDurationMs;
            setPaceCharIndex(null);
            setCurrentIndex(nextLineIdx);
            setSnapshot(nextSnap);
            if (isAuto && !useAdaptive) {
              const stInfo = formatStageStatus(isReplaying);
              setCoachLabel(stInfo.label);
            }
            resetSmartTimer();
          } else {
            flushMidSetQuietly();
            const st = coachRef.current.getCurrentStage();
            void startBankSession(st.bankId, {
              isAuto,
              targetLines: Math.max(1, st.targetLines - st.lineInStage),
              stageIndex: st.stageIndex
            });
          }
        } else {
          resetSmartTimer();
        }
      } else {
        lineHadErrorRef.current = true;
        setLastWasError(true);
        setErrorShakeSeq((s) => s + 1);
        sharedSoundEngine.playErrorThud();
        if (expectedBefore && isOverShiftError(expectedBefore, e.key) && !e.shiftKey) {
          setCapsLockOn(true);
        }
        if (!activeExamRef.current && prefsRef.current.practiceMode === 'survival') {
          if (expectedBefore) {
            survivalMistakesRef.current.push({
              expected: expectedBefore,
              actual: e.key,
              tokenText: outcome.event?.tokenText ?? expectedBefore
            });
          }
          const nextHearts = Math.max(0, heartsLeftRef.current - 1);
          heartsLeftRef.current = nextHearts;
          setHeartsLeft(nextHearts);
          if (nextHearts <= 0) {
            finishSpecialRun('survival');
            return;
          }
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
    cancelIdleNotify,
    clearHeldKeys,
    enqueueEvent,
    ensureSessionStartEmitted,
    exitExamToPractice,
    finalizeCurrentEngine,
    finishSpecialRun,
    flushMidSetQuietly,
    formatStageStatus,
    handleNextStage,
    getCoordinator,
    handleRestartSet,
    isDiscarded,
    notifySessionProgress,
    prepareNextAdaptiveRoundForModal,
    releaseControlFocus,
    resetSmartTimer,
    showTransientBanner,
    startBankSession,
    startExamSession,
    submitExamPayload,
    syncAdaptiveRibbon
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

  const prompt = sessionItems[currentIndex];
  const layout = useMemo(() => prompt && promptLayout(prompt, activeBank?.id), [prompt, activeBank?.id]);
  const showPinyinToggle = layout === 'hanzi' || layout === 'mixed';
  const hasAnyGlossInPrompt = useMemo(
    () => Boolean(prompt?.tokens.some((t) => Boolean(t.gloss))),
    [prompt]
  );
  const showGlossToggle = layout === 'vocabulary' || hasAnyGlossInPrompt;
  const practiceMode: PracticeMode = activeExam ? 'standard' : (prefs.practiceMode ?? 'standard');
  const isSprintMode = practiceMode === '15s' || practiceMode === '30s' || practiceMode === '60s';
  const isSurvivalMode = practiceMode === 'survival';
  const useAdaptiveRibbon =
    activeEngine === 'adaptive' &&
    prefs.autoMode &&
    !activeExam &&
    adaptiveSlots.length > 0;
  const adaptiveHistory = useAdaptiveRibbon ? getCoordinator().getSnapshot().recent : [];
  const targetPaceCpm = (() => {
    const pt = prefs.paceTarget ?? 'off';
    if (pt === 'off' || pt === 'ghost') return 0;
    if (pt === 'pb') return recentPbCpm > 0 ? recentPbCpm : 260;
    return Number.parseInt(pt, 10) || 0;
  })();
  const isGhostMode = (prefs.paceTarget ?? 'off') === 'ghost';
  const lineKey = snapshot?.lineId || String(sessionLinesDone);
  const activeGhostEntry = useMemo(
    () => (isGhostMode && activeBank && prompt ? getGhostEntry(activeBank.id, prompt.targetText) : null),
    // Re-read after line advances so newly saved ghost records apply cleanly
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isGhostMode, activeBank?.id, prompt?.targetText, lineKey]
  );

  // Timed sprint countdown (starts on first keystroke, updates UI only on whole-second changes).
  useEffect(() => {
    if (!isSprintMode || !active || paused || completedSet || activeExam) return;
    if (sprintStartedRef.current) {
      sprintLastTickRef.current = performance.now();
    }
    const timer = window.setInterval(() => {
      if (!sprintStartedRef.current || sprintRemainingRef.current === null) return;
      const now = performance.now();
      const dt = Math.max(0, now - sprintLastTickRef.current);
      sprintLastTickRef.current = now;
      const next = Math.max(0, sprintRemainingRef.current - dt);
      sprintRemainingRef.current = next;
      const nextSec = Math.ceil(next / 1000);
      if (nextSec !== sprintSecRef.current) {
        sprintSecRef.current = nextSec;
        setSprintSecondsLeft(nextSec);
      }
      if (next <= 0) {
        finishSpecialRun('sprint');
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [isSprintMode, active, paused, completedSet, activeExam, finishSpecialRun]);

  // Pace Caret / Same-Prompt Ghost Replay tracker: only updates state when integer char index changes.
  const hasTypedOnLine = (snapshot?.cursorIndex ?? 0) > 0;
  useEffect(() => {
    const activeGhost = isGhostMode ? activeGhostEntry : null;
    if (
      (targetPaceCpm <= 0 && !activeGhost) ||
      !active ||
      paused ||
      completedSet ||
      examResult ||
      !prompt ||
      !hasTypedOnLine
    ) {
      setPaceCharIndex(null);
      return;
    }
    const lineStart = lineStartActiveMsRef.current;
    const timer = window.setInterval(() => {
      const eng = engineRef.current;
      if (!eng) return;
      const timing = eng.getTimingState();
      const rawDelta =
        timing.lastKeyTs !== null ? Math.max(0, Date.now() - timing.lastKeyTs) : 0;
      const liveDelta =
        timing.strictExamTiming || rawDelta <= IDLE_PAUSE_THRESHOLD_MS ? rawDelta : 0;
      const lineElapsed = Math.max(0, timing.sessionDurationMs - lineStart + liveDelta);
      const idx = activeGhost
        ? getGhostCharIndex(activeGhost, lineElapsed)
        : Math.floor((lineElapsed / 60000) * targetPaceCpm);
      setPaceCharIndex((prev) => (prev === idx ? prev : idx));
    }, 80);
    return () => window.clearInterval(timer);
  }, [targetPaceCpm, isGhostMode, activeGhostEntry, active, paused, completedSet, examResult, prompt, hasTypedOnLine]);

  // Cancel TTS immediately whenever speakWord is off, tab leaves Practice, paused, or muted.
  const mix = useMix();
  const speechMuted = mix.muted || mix.master <= 0;
  useEffect(() => {
    if (!prefs.speakWord || !active || paused || speechMuted) {
      cancelSpeechSynthesis();
    }
  }, [prefs.speakWord, active, paused, speechMuted]);

  // Optional English word pronunciation using browser speechSynthesis (strictly gated by master mute).
  useEffect(() => {
    if (!prefs.speakWord || !active || paused || !prompt || !hasAnyGlossInPrompt) return;
    if (soundMixer.muted || soundMixer.effectiveVolume('master') <= 0) {
      cancelSpeechSynthesis();
      return;
    }
    if (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined') return;
    const cursor = snapshot?.cursorIndex ?? 0;
    let offset = 0;
    let activeWord = '';
    let activeTokenIdx = -1;
    for (let i = 0; i < prompt.tokens.length; i += 1) {
      const tok = prompt.tokens[i]!;
      const len = tok.keys.length;
      if (cursor >= offset && cursor < offset + len && tok.kind !== 'space' && tok.gloss) {
        activeWord = tok.display.trim();
        activeTokenIdx = i;
        break;
      }
      offset += len;
    }
    const speakKey =
      activeWord && activeTokenIdx >= 0
        ? `${snapshot?.lineId ?? ''}:${activeTokenIdx}:${activeWord}`
        : '';
    if (speakKey && speakKey !== lastSpokenWordRef.current && /[A-Za-z]/.test(activeWord)) {
      lastSpokenWordRef.current = speakKey;
      try {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(activeWord);
        utter.lang = 'en-US';
        utter.rate = 1.0;
        utter.volume = Math.min(1, Math.max(0, soundMixer.effectiveVolume('master')));
        window.speechSynthesis.speak(utter);
      } catch {
        // Gracefully ignore speech synthesis errors
      }
    }
  }, [prefs.speakWord, active, paused, speechMuted, prompt, hasAnyGlossInPrompt, snapshot?.cursorIndex, snapshot?.lineId]);

  const isDictating = Boolean(prefs.dictationMode);
  const glossRanges = useMemo(() => {
    if (!prompt || !showGlossToggle || (!isDictating && prefs.showGloss === false)) return [];
    let end = 0;
    return prompt.tokens.map((token) => {
      end += token.keys.length;
      const g = token.gloss?.trim() ?? '';
      return { end, gloss: g ? (isDictating ? g : `${token.display} · ${g}`) : '' };
    });
  }, [prompt, showGlossToggle, prefs.showGloss, isDictating]);
  const currentGloss = glossRanges.find((token) => token.end > (snapshot?.cursorIndex ?? 0))?.gloss;
  const ghostLeadDelta =
    isGhostMode && activeGhostEntry && paceCharIndex !== null && hasTypedOnLine
      ? (snapshot?.cursorIndex ?? 0) - paceCharIndex
      : null;

  const progressRatio = useMemo(() => {
    if (isSprintMode && sprintDurationLimitMsRef.current && sprintDurationLimitMsRef.current > 0) {
      const totalSec = sprintDurationLimitMsRef.current / 1000;
      const left = sprintSecondsLeft ?? totalSec;
      return Math.min(1, Math.max(0, (totalSec - left) / totalSec));
    }
    const targetLen = sessionItems[currentIndex]?.targetText.length || 1;
    const withinLine = snapshot ? Math.min(1, snapshot.cursorIndex / targetLen) : 0;
    if (isSurvivalMode) {
      return withinLine;
    }
    const totalLines = sessionItems.length || stageTargetRef.current;
    if (totalLines <= 0) {
      return 0;
    }
    return Math.min(1, (currentIndex + withinLine) / totalLines);
  }, [isSprintMode, isSurvivalMode, sprintSecondsLeft, sessionItems, currentIndex, snapshot]);

  const speedValue = snapshot
    ? prefs.speedUnit === 'cpm'
      ? Math.round(snapshot.liveCpm)
      : Math.round(snapshot.liveWpm)
    : 0;

  const hasAccuracyData = Boolean(snapshot && (snapshot.sessionChars > 0 || snapshot.sessionErrorCount > 0));
  const accuracyPct = snapshot ? Math.round(snapshot.accuracy * 1000) / 10 : 100;
  const combo = snapshot?.comboStreak ?? 0;
  const flowLevel: 0 | 1 | 2 | 3 = combo >= 100 ? 3 : combo >= 50 ? 2 : combo >= 25 ? 1 : 0;
  const displayedSessionXp = estimateSessionXp(snapshot?.sessionChars ?? 0, sessionLineScaledXp);

  // Derive AutoCoach 7-stage ribbon state (recomputed on coachStageTick)
  const coachStage = useMemo(() => {
    void coachStageTick;
    return coachRef.current.getCurrentStage();
  }, [coachStageTick]);

  const handleStageClick = useCallback(() => {
    releaseControlFocus();
    if (pausedRef.current) sharedSoundEngine.cue('resume');
    setPaused(false);
    resetSmartTimer();
  }, [releaseControlFocus, resetSmartTimer]);

  const selectValue = prefs.autoMode ? AUTO_OPTION_VALUE : (activeBank?.id ?? prefs.selectedBankId);
  const handMode = !prefs.showHands ? '隐藏' : prefs.activeHandOnly ? '跟手' : '双手';
  const currentSoundProfile = mix.profile;
  const handleToggleSound = () => {
    updateMix({keysOn: !mix.keysOn});
    if (!mix.keysOn) playSwitch();
  };
  const handleToggleMute = () => {
    const nextMuted = !mix.muted;
    updateMix({ muted: nextMuted });
    if (nextMuted) cancelSpeechSynthesis();
  };
  const handleToggleSpeakWord = () => {
    const nextVal = !prefsRef.current.speakWord;
    if (
      nextVal &&
      !speechUnavailableNoticedRef.current &&
      (typeof window === 'undefined' || typeof window.speechSynthesis === 'undefined')
    ) {
      speechUnavailableNoticedRef.current = true;
      showTransientBanner('当前环境不支持语音朗读（speechSynthesis 不可用）', 'warn');
    }
    if (!nextVal) {
      cancelSpeechSynthesis();
    }
    setPrefs((p) => ({ ...p, speakWord: nextVal }));
  };
  const handleCycleSoundProfile = () => {
    const owned = ALL_SOUND_PROFILES.filter(id =>
      rewards?.some(item => item.category === 'sound_pack' && item.id === id && item.unlocked));
    if (!owned.length) return;
    const i = owned.indexOf(mix.profile);
    updateMix({ profile: owned[(i+1) % owned.length] });
    playSwitch();
  };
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

  const handleSelectPracticeMode = useCallback(
    (mode: PracticeMode) => {
      setPrefs((p) => ({ ...p, practiceMode: mode }));
      prefsRef.current = { ...prefsRef.current, practiceMode: mode };
      if (mode === 'standard' && prefsRef.current.autoMode) {
        void startAutoModeRun();
        return;
      }
      const targetBank =
        runConfigRef.current?.requestBankId && runConfigRef.current.requestBankId !== 'full-benchmark'
          ? runConfigRef.current.requestBankId
          : (activeBankRef.current?.id === 'full-benchmark'
              ? prefsRef.current.selectedBankId === 'full-benchmark'
                ? 'en-common'
                : prefsRef.current.selectedBankId
              : (activeBankRef.current?.id ?? prefsRef.current.selectedBankId));
      void startBankSession(targetBank, {
        isAuto: false,
        modeOverride: mode
      });
    },
    [startAutoModeRun, startBankSession]
  );

  const modalPrimaryAction = completedSet
    ? completedSet.isSprint || completedSet.isSurvival
      ? { label: '原题重赛', run: () => handleRestartSet(false) }
      : completedSet.isAdaptive
        ? {
            label: completedSet.nextRoundError
              ? '重试安排下一轮'
              : completedSet.preparingNextRound
                ? '正在安排下一轮…'
                : completedSet.isReplay
                  ? '回到下一阶段'
                  : completedSet.isRoundEnd
                    ? '进入下一轮'
                    : '下一阶段',
            run: handleNextStage
          }
        : completedSet.isAuto
          ? { label: '下一阶段', run: handleNextStage }
          : { label: '换一组', run: () => handleRestartSet(true) }
    : null;

  const handleLaunchSurvivalRescue = useCallback(() => {
    const mistakes = completedRef.current?.survivalMistakes ?? [];
    const primary = mistakes.find((m) => m.expected && m.actual && m.expected !== m.actual);
    const drillId = primary
      ? `confusion:${encodeURIComponent(primary.expected)}:${encodeURIComponent(primary.actual)}`
      : 'weak-drill';
    setPrefs((p) => ({ ...p, autoMode: false, practiceMode: 'standard', selectedBankId: drillId }));
    prefsRef.current = {
      ...prefsRef.current,
      autoMode: false,
      practiceMode: 'standard',
      selectedBankId: drillId
    };
    void startBankSession(drillId, { isAuto: false, modeOverride: 'standard' });
  }, [startBankSession]);

  return (
    <div className={`pv-root${isZen ? ' is-zen' : ''}`} ref={rootRef} tabIndex={-1} data-desk={deskTheme}>
      {isZen && onToggleZen && (
        <button
          type="button"
          className="pv-zen-exit-pill"
          onClick={(e) => {
            e.currentTarget.blur();
            releaseControlFocus();
            onToggleZen();
          }}
        >
          <Minimize2 size={13} aria-hidden="true" />
          退出专注模式 (Ctrl+Shift+Z)
        </button>
      )}
      <header className="pv-toolbar pv-toolbar-compact">
        <div className="pv-left">
          {activeExam ? (
            <span className="pv-exam-mode">综合晋级考</span>
          ) : (
            <>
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

              <select
                className="pv-mini-select pv-mode-select"
                aria-label="练习模式"
                value={practiceMode}
                onChange={(e) => {
                  e.currentTarget.blur();
                  releaseControlFocus();
                  handleSelectPracticeMode(e.target.value as PracticeMode);
                }}
              >
                {PRACTICE_MODE_OPTIONS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </>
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

            {displayedSessionXp > 0 && (
              <span className="pv-xp-pill" key={`xp-${lineCelebrateSeq}`} title="本次练习预计获得的经验值">
                <Sparkles size={12} aria-hidden="true" />+{displayedSessionXp} XP
              </span>
            )}
          </div>
        </div>

        <div className="pv-controls">
          {!activeExam && (
            <button
              type="button"
              className={`pv-icon-btn${paused ? ' active' : ''}`}
              aria-pressed={paused}
              aria-label={paused ? '继续练习' : '暂停练习'}
              title={paused ? '继续练习 (Esc)' : '暂停练习 (Esc)'}
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                sharedSoundEngine.cue(pausedRef.current ? 'resume' : 'pause');
                setPaused((prev) => {
                  const next = !prev;
                  if (next) {
                    pausedAtRef.current = Date.now();
                    engineRef.current?.pause();
                    cancelSpeechSynthesis();
                    clearHeldKeys();
                  }
                  return next;
                });
              }}
            >
              {paused ? <Play size={14} strokeWidth={2} /> : <Pause size={14} strokeWidth={2} />}
            </button>
          )}

          <div className="pv-popover-anchor" ref={settingsWrapRef}>
            <button
              type="button"
              className={`pv-icon-btn${settingsOpen ? ' active' : ''}`}
              aria-expanded={settingsOpen}
              aria-haspopup="dialog"
              aria-label="显示与声音"
              onClick={() => setSettingsOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} strokeWidth={1.9} aria-hidden="true" />
              <span>显示与声音</span>
            </button>
            {settingsOpen && (
              <div
                className="pv-popover"
                role="dialog"
                aria-label="显示与声音设置"
                onClick={(e) => {
                  if (e.detail > 0 && e.target instanceof HTMLButtonElement) {
                    e.target.blur();
                    releaseControlFocus();
                  }
                }}
              >
                <div className="pv-popover-row">
                  <span className="pv-popover-label">显示</span>
                  <div className="pv-popover-group">
                    {showPinyinToggle && (
                      <button
                        type="button"
                        className={`pv-icon-btn ${prefs.showPinyin ? 'active' : ''}`}
                        aria-pressed={prefs.showPinyin}
                        onClick={() => setPrefs((p) => ({ ...p, showPinyin: !p.showPinyin }))}
                      >
                        拼音
                      </button>
                    )}
                    {showGlossToggle && (
                      <>
                        <button
                          type="button"
                          className={`pv-icon-btn ${prefs.showGloss !== false || isDictating ? 'active' : ''}`}
                          aria-pressed={prefs.showGloss !== false || isDictating}
                          disabled={isDictating}
                          title={isDictating ? '默写模式下自动显示中文释义' : '在英文词上方显示中文释义'}
                          onClick={() => setPrefs((p) => ({ ...p, showGloss: p.showGloss === false }))}
                        >
                          释义
                        </button>
                        <button
                          type="button"
                          className={`pv-icon-btn ${prefs.speakWord ? 'active' : ''}`}
                          aria-pressed={Boolean(prefs.speakWord)}
                          title="朗读当前英文单词（受主音量/静音控制）"
                          onClick={handleToggleSpeakWord}
                        >
                          朗读
                        </button>
                        <button
                          type="button"
                          className={`pv-icon-btn ${prefs.dictationMode ? 'active' : ''}`}
                          aria-pressed={Boolean(prefs.dictationMode)}
                          title="默写模式：隐藏英文拼写、下题预览与键盘提示，仅保留中文释义"
                          onClick={() => setPrefs((p) => ({ ...p, dictationMode: !p.dictationMode }))}
                        >
                          默写
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className={`pv-icon-btn ${prefs.showHands ? 'active' : ''}`}
                      aria-label={`3D 手势引导，当前为${handMode}`}
                      onClick={() =>
                        setPrefs((p) => ({
                          ...p,
                          showHands: !p.showHands || !p.activeHandOnly,
                          activeHandOnly: p.showHands && !p.activeHandOnly
                        }))
                      }
                    >
                      <Hand size={13} strokeWidth={1.9} />
                      {handMode}
                    </button>
                  </div>
                </div>

                <div className="pv-popover-row">
                  <span className="pv-popover-label">提示</span>
                  <div className="pv-segmented" role="radiogroup" aria-label="提示模式">
                    {(
                      [
                        { id: 'always', label: '常显' },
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
                        onClick={() => setPrefs((p) => ({ ...p, hintMode: opt.id }))}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="pv-popover-row">
                  <span className="pv-popover-label">配速</span>
                  <select
                    className="pv-mini-select"
                    aria-label="配速光标"
                    value={prefs.paceTarget ?? 'off'}
                    onChange={(e) => setPrefs((p) => ({ ...p, paceTarget: e.target.value as PaceTarget }))}
                  >
                    {PACE_OPTIONS.map((opt) => (
                      <option key={opt.id} value={opt.id}>
                        {opt.id === 'pb'
                          ? recentPbCpm > 0
                            ? `配速: 近期最高日均(${recentPbCpm})`
                            : '配速: 260 基准配速'
                          : opt.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="pv-popover-row">
                  <span className="pv-popover-label">排版</span>
                  <div className="pv-popover-group">
                    <div className="pv-segmented pv-mini-seg" role="group" aria-label="字号">
                      {(['sm', 'md', 'lg'] as const).map((sz) => (
                        <button
                          key={sz}
                          type="button"
                          className={visuals.fontSize === sz ? 'active' : ''}
                          onClick={() => setVisuals({ fontSize: sz })}
                        >
                          {sz === 'sm' ? '小' : sz === 'md' ? '中' : '大'}
                        </button>
                      ))}
                    </div>
                    <div className="pv-segmented pv-mini-seg" role="group" aria-label="光标样式">
                      {([
                        { id: 'underline', label: '▁' },
                        { id: 'bar', label: '│' },
                        { id: 'block', label: '█' }
                      ] as const).map((cs) => (
                        <button
                          key={cs.id}
                          type="button"
                          className={visuals.caretStyle === cs.id ? 'active' : ''}
                          onClick={() => setVisuals({ caretStyle: cs.id })}
                        >
                          {cs.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pv-popover-row">
                  <span className="pv-popover-label">声音</span>
                  <div className="pv-popover-group">
                    <button
                      type="button"
                      className={`pv-icon-btn ${!mix.muted && mix.master > 0 ? 'active' : ''}`}
                      aria-pressed={mix.muted || mix.master <= 0}
                      onClick={handleToggleMute}
                    >
                      {mix.muted || mix.master <= 0 ? <VolumeX size={13} /> : <Volume2 size={13} />}
                      {mix.muted || mix.master <= 0 ? '已静音' : '主音量开'}
                    </button>
                    <button
                      type="button"
                      className={`pv-icon-btn ${mix.keysOn ? 'active' : ''}`}
                      aria-pressed={mix.keysOn}
                      onClick={handleToggleSound}
                    >
                      键音
                    </button>
                    {mix.keysOn && (
                      <button
                        type="button"
                        className="pv-icon-btn pv-sound-profile-btn"
                        aria-label={`切换音色，当前为${SOUND_NAMES[currentSoundProfile]}`}
                        onClick={handleCycleSoundProfile}
                      >
                        {SOUND_NAMES[currentSoundProfile]}
                      </button>
                    )}
                  </div>
                </div>

                {!activeExam && (
                  <div className="pv-popover-row">
                    <span className="pv-popover-label">测试</span>
                    <button
                      type="button"
                      className={`pv-icon-btn ${activeBank?.id === 'full-benchmark' ? 'active' : ''}`}
                      title="全面测试：跨全库随机抽 20 题（自动切回标准组）"
                      onClick={() => {
                        setSettingsOpen(false);
                        releaseControlFocus();
                        setPrefs((p) => ({
                          ...p,
                          autoMode: false,
                          practiceMode: 'standard',
                          selectedBankId: 'full-benchmark'
                        }));
                        prefsRef.current = {
                          ...prefsRef.current,
                          autoMode: false,
                          practiceMode: 'standard',
                          selectedBankId: 'full-benchmark'
                        };
                        void startBankSession('full-benchmark', {
                          isAuto: false,
                          targetLines: 20,
                          modeOverride: 'standard'
                        });
                      }}
                    >
                      全面测试（20 题）
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {!prefs.autoMode && !activeExam && activeBank && (
            <button
              type="button"
              className="pv-icon-btn"
              aria-label="随机换一组"
              title="随机换一组，优先练习未出现的题目"
              disabled={loading}
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                handleRestartSet(true);
              }}
            >
              <Shuffle size={15} strokeWidth={1.9} />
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
            title={activeExam ? '重新开始本次晋级考核' : '重新开始本组（快捷键 Alt+Shift+R / Ctrl+R）'}
            onClick={(e) => {
              e.currentTarget.blur();
              releaseControlFocus();
              handleRestartSet(false);
            }}
          >
            <RotateCcw size={15} strokeWidth={1.9} />
          </button>

          {onToggleZen && (
            <button
              type="button"
              className={`pv-icon-btn${isZen ? ' active' : ''}`}
              aria-label={isZen ? '退出 Zen 专注模式' : '进入 Zen 专注模式'}
              title="Zen 专注模式 (Ctrl+Shift+Z)"
              onClick={(e) => {
                e.currentTarget.blur();
                releaseControlFocus();
                onToggleZen();
              }}
            >
              {isZen ? <Minimize2 size={15} strokeWidth={1.9} /> : <Maximize2 size={15} strokeWidth={1.9} />}
            </button>
          )}
        </div>
      </header>

      {/* Rank Promotion Exam HUD Strip OR AutoCoach 7-Stage Progress Ribbon */}
      {activeExam ? (
        <div className="pv-exam-hud" data-rank={activeExam.targetTierId} role="status" aria-label="段位晋级考试进度">
          <RankTrim/>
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
          <div className="pv-stage-ribbon" aria-label={useAdaptiveRibbon ? '智能弱项处方阶段' : '每日 7 阶段训练进度'}>
            <div className="pv-stage-steps">
              {useAdaptiveRibbon ? (
                adaptiveSlots.map((slot, idx) => {
                  const copy = describeAdaptiveSlot(
                    slot,
                    adaptiveRoundNo,
                    idx,
                    adaptiveSlots.length,
                    bankMetas,
                    adaptivePlan,
                    adaptiveHistory
                  );
                  const skipped = adaptiveHistory.some(r =>
                    r.roundNo === adaptiveRoundNo && r.slotId === slot.slotId && r.outcome === 'skipped'
                  );
                  const isDone = idx < adaptiveNormalSlotIdx && !skipped;
                  const isCurrent = idx === adaptiveActiveSlotIdx && !adaptiveIsReplay;
                  const isReplayingThis = idx === adaptiveActiveSlotIdx && adaptiveIsReplay;
                  return (
                    <button
                      key={slot.slotId}
                      type="button"
                      className={`pv-stage-pill${isDone ? ' is-done' : ''}${
                        isCurrent ? ' is-current' : ''
                      }${isReplayingThis ? ' is-replaying' : ''}`}
                      title={`${skipped ? '已跳过 · ' : ''}${copy.bankName} · ${copy.reason}（${slot.targetLines} 行）`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        releaseControlFocus();
                        handleReplayAdaptiveStage(idx);
                      }}
                    >
                      <span>{copy.shortPill}</span>
                      {skipped && <SkipForward size={11} aria-label="已跳过" />}
                      {isDone && <Check size={11} strokeWidth={2.6} aria-hidden="true" />}
                    </button>
                  );
                })
              ) : (
                <>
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
                </>
              )}
            </div>
            <div className="pv-stage-actions">
              <button
                type="button"
                className="pv-stage-action-btn"
                disabled={practiceMode !== 'standard' || loading}
                title={practiceMode === 'standard' ? '在个性化智能处方与经典 7 阶段热身之间切换' : '切回标准组后可切换智能处方'}
                onClick={(e) => {
                  e.currentTarget.blur();
                  releaseControlFocus();
                  const nextEngine = useAdaptiveRibbon ? 'classic' : 'adaptive';
                  prefsRef.current = { ...prefsRef.current, autoCoachEngine: nextEngine };
                  setPrefs((p) => ({ ...p, autoCoachEngine: nextEngine }));
                  void startAutoModeRun();
                }}
              >
                {useAdaptiveRibbon ? '切经典7阶' : '切智能处方'}
              </button>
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

      {useAdaptiveRibbon && adaptivePlan && adaptivePlan.diagnosisBullets.length > 0 && (
        <button
          type="button"
          className={`pv-adaptive-strip${adaptiveExpanded ? ' is-expanded' : ''}`}
          aria-expanded={adaptiveExpanded}
          aria-label="智能弱项诊断"
          onClick={(e) => {
            e.currentTarget.blur();
            releaseControlFocus();
            setAdaptiveExpanded((v) => !v);
          }}
        >
          <span className="pv-adaptive-chip">
            {adaptivePlan.isColdStart ? '冷启动诊断' : '今日智能处方'}
          </span>
          <span className="pv-adaptive-text">
            {adaptiveExpanded
              ? adaptivePlan.diagnosisBullets.join(' · ')
              : adaptivePlan.diagnosisBullets[0]}
          </span>
        </button>
      )}

      <div
        data-flow={flowLevel > 0 ? String(flowLevel) : undefined}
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
            {currentGloss ? (
              <span className="pv-stage-label pv-word-meaning" title={currentGloss}>
                {currentGloss}
              </span>
            ) : coachTip && (
              <span className="pv-stage-label pv-stage-tip" title={coachTip}>
                · {coachTip}
              </span>
            )}
          </span>
          <span className="pv-prompt-info">
            {isSprintMode && sprintSecondsLeft !== null && (
              <span className={`pv-sprint-timer tabular${sprintSecondsLeft <= 5 ? ' is-urgent' : ''}`}>
                {sprintSecondsLeft}s
              </span>
            )}
            {isSurvivalMode && (
              <span className="pv-hearts" aria-label={`剩余生命 ${heartsLeft}/3`}>
                {[0, 1, 2].map((i) => (
                  <Heart
                    key={i}
                    size={14}
                    fill={i < heartsLeft ? 'currentColor' : 'none'}
                    className={i < heartsLeft ? 'is-alive' : 'is-lost'}
                    aria-hidden="true"
                  />
                ))}
              </span>
            )}
            {ghostLeadDelta !== null && (
              <span className={`pv-ghost-delta tabular${ghostLeadDelta >= 0 ? ' is-ahead' : ' is-behind'}`}>
                {ghostLeadDelta >= 0 ? `领先 +${ghostLeadDelta} 字` : `落后 ${ghostLeadDelta} 字`}
              </span>
            )}
            {isDictating && showGlossToggle && <span className="pv-layout-label">默写中</span>}
            {layout && <span className="pv-layout-label">{layoutNames[layout]}</span>}
            <span className="tabular pv-line-count">
              {isSurvivalMode || isSprintMode
                ? `第 ${sessionLinesDone + 1} 行`
                : sessionItems.length > 0
                  ? `${currentIndex + 1} / ${sessionItems.length}`
                  : ''}
            </span>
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

        {completedSet && modalDismissed && modalPrimaryAction && (
          <div className="pv-stage-dismissed-bar" role="status">
            <span>
              {completedSet.bankName} 本组已完成 · 按 Enter {modalPrimaryAction.label}
            </span>
            <div className="pv-stage-dismissed-actions">
              <button type="button" className="btn-secondary" onClick={() => setModalDismissed(false)}>
                查看总结
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={modalPrimaryAction.run}
              >
                {modalPrimaryAction.label}
              </button>
            </div>
          </div>
        )}

        <div className="pv-stage-body" onMouseDown={releaseControlFocus}>
          {loadError ? (
            <div className="empty-state" style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'center' }}>
              <span>{loadError}</span>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  if (adaptiveRetryFnRef.current) {
                    adaptiveRetryFnRef.current();
                  } else if (prefsRef.current.autoMode) {
                    void startAutoModeRun();
                  } else {
                    void startBankSession(prefsRef.current.selectedBankId, { isAuto: false });
                  }
                }}
              >
                {adaptiveRetryAvailable ? '重试加载词库' : '重试'}
              </button>
            </div>
          ) : loading && sessionItems.length === 0 ? (
            <div className="empty-state">正在生成个性化训练计划…</div>
          ) : (
            <TypingCanvas
              items={sessionItems}
              currentIndex={currentIndex}
              lineKey={lineKey}
              charStates={snapshot?.charStates ?? []}
              typedChars={snapshot?.typedChars ?? []}
              cursorIndex={snapshot?.cursorIndex ?? 0}
              layout={layout ?? 'english'}
              showPinyin={prefs.showPinyin}
              showGloss={prefs.showGloss !== false || isDictating}
              dictationMode={isDictating}
              fontSize={visuals.fontSize}
              caretStyle={visuals.caretStyle}
              paceCharIndex={paceCharIndex}
              flowLevel={flowLevel}
              errorShakeSeq={errorShakeSeq}
              paused={paused && !loading && !completedSet}
              onStageClick={handleStageClick}
            />
          )}
        </div>
      </div>

      <div className="pv-lower" data-desk={deskTheme} onMouseDown={releaseControlFocus}>
        <DeskArt id={deskTheme}/>
        <KeyboardHandGuide
          expectedChar={paused || completedSet || examResult ? null : (snapshot?.expectedChar ?? null)}
          lastPressed={lastPressed}
          heldKeyIds={paused || completedSet || examResult ? undefined : heldKeyIds}
          showHands={prefs.showHands}
          activeHandOnly={prefs.activeHandOnly}
          showFingerHint={prefs.hintMode !== 'off'}
          hideTargetHint={Boolean(isDictating && showGlossToggle)}
          hintMode={prefs.hintMode}
          idleTimedOut={idleTimedOut}
          lastWasError={lastWasError}
          needsBackspace={!paused && !completedSet && !examResult && Boolean(snapshot?.needsBackspace)}
          capsLockOn={capsLockOn}
          heldShiftKeyId={paused || completedSet || examResult ? null : heldShiftKeyId}
          handMaterial={handMaterial}
          deskTheme={deskTheme}
          keyEffect={keyEffect}
          keyboardStyle={keyboardStyle}
          liveCpm={snapshot?.liveCpm ?? 0}
          flowLevel={flowLevel}
          active={active}
          theme={theme}
        />
      </div>

      {activeExam && examResult && (
        <div
          ref={examModalRef}
          tabIndex={-1}
          className="pv-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pv-exam-modal-title"
        >
          <div
            data-rank={examResult.targetTierId}
            className={`pv-modal pv-exam-modal st-modal-celebrate${
              examResult.passed ? ' is-passed' : ' is-failed'
            }`}
          >
            <RankTrim/>
            <div className="pv-exam-modal-hero">
              <div className={`pv-exam-emblem-wrap${examResult.passed ? ' is-passed' : ''}`}>
                {examResult.passed && <Sparks/>}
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
        <div
          ref={completeModalRef}
          tabIndex={-1}
          className="pv-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pv-modal-title"
        >
          <div className="pv-modal st-modal-celebrate">
            <div className="pv-modal-head">
              <div>
                <h2 id="pv-modal-title" className="pv-modal-title">
                  {completedSet.modeTitle
                    ? completedSet.modeTitle
                    : completedSet.dailyRoundCompleted
                      ? '今日自动训练已完成'
                      : '本组完成'}
                </h2>
                <p className="pv-modal-sub">
                  {completedSet.stageLabel && completedSet.stageLabel !== completedSet.bankName
                    ? `${completedSet.stageLabel}（${completedSet.bankName}）`
                    : completedSet.bankName}
                  {completedSet.roundSummaryText ? ` · ${completedSet.roundSummaryText}` : ''}
                  {completedSet.isAdaptive && completedSet.preparingNextRound
                    ? ' · 正在安排下一轮…'
                    : completedSet.isAdaptive && completedSet.nextRoundError
                      ? ` · ${completedSet.nextRoundError}`
                      : completedSet.nextStageLabel
                        ? ` · ${completedSet.isAdaptive && completedSet.isRoundEnd ? '下一轮' : '下一阶段'} · ${completedSet.nextStageLabel}`
                        : ''}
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
                <div className="pv-modal-stat-label">净速度 ({prefs.speedUnit.toUpperCase()})</div>
                <div className="pv-modal-stat-val">
                  {prefs.speedUnit === 'cpm'
                    ? `${Math.round(completedSet.summary.avgCpm)}`
                    : `${Math.round(completedSet.summary.avgWpm)}`}
                </div>
                <div className="pv-modal-stat-sub">
                  Raw {Math.round(completedSet.summary.rawCpm)} CPM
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
                <div className="pv-modal-stat-label">一致性</div>
                <div className="pv-modal-stat-val">
                  {completedSet.summary.consistency !== null
                    ? `${completedSet.summary.consistency.toFixed(1)}%`
                    : '样本短'}
                </div>
                <div className="pv-modal-stat-sub">错 {completedSet.summary.errorCount} 次</div>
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
                <div className="pv-modal-stat-sub">
                  完成 {completedSet.linesDone ?? completedSet.summary.totalChars} {completedSet.linesDone !== undefined ? '行' : '字'}
                </div>
              </div>
            </div>

            {completedSet.slowestSegment && (
              <div className="pv-modal-highlight-box" role="status">
                <span>最慢片段</span>
                <code className="pv-mono-chip">{completedSet.slowestSegment.text}</code>
                <span className="tabular">{completedSet.slowestSegment.durationMs} ms</span>
              </div>
            )}

            {completedSet.isSurvival && completedSet.survivalMistakes && completedSet.survivalMistakes.length > 0 && (
              <div className="pv-survival-rescue">
                <div className="pv-survival-rescue-head">导致失心的 3 处错键</div>
                <div className="pv-survival-mistakes">
                  {completedSet.survivalMistakes.map((m, idx) => (
                    <span key={idx} className="pv-mistake-chip tabular">
                      {formatKeyGlyph(m.expected)} → {formatKeyGlyph(m.actual)}
                      {m.tokenText && m.tokenText !== m.expected ? `（${m.tokenText}）` : ''}
                    </span>
                  ))}
                </div>
              </div>
            )}

            <div className="pv-modal-actions">
              <button type="button" className="btn-secondary" onClick={navigateToOverview}>
                查看统计
              </button>
              {completedSet.isSurvival && (completedSet.survivalMistakes?.length ?? 0) > 0 && (
                <button type="button" className="btn-secondary" onClick={handleLaunchSurvivalRescue}>
                  专项复练这几个错键
                </button>
              )}
              {!completedSet.isSprint && !completedSet.isSurvival && (
                <button type="button" className="btn-secondary" onClick={() => handleRestartSet(false)}>
                  原题重练
                </button>
              )}
              {modalPrimaryAction && (
                <button
                  ref={modalPrimaryBtnRef}
                  type="button"
                  className="btn-primary"
                  onClick={modalPrimaryAction.run}
                >
                  {modalPrimaryAction.label}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
