import { adoptPack, attachAudio, getMixSnapshot, updateMix } from './typing/mixer';
import { sharedSoundEngine as fx, qualityOrder } from './typing/soundEngine';
import type { Update } from '@tauri-apps/plugin-updater';
import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { api, isTauriEnv } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AchievementUnlockToast } from './components/AchievementUnlockToast';
import { Navigation } from './components/Navigation';
import type {
  AchievementItem,
  AppSettings,
  FingerKeyStats,
  JumpIntent,
  NavTab,
  OverviewStats,
  ProgressionOverview,
  RankExamResult,
  RankTierId,
  SpeedUnit,
  SyncConfig,
  SyncStatus,
  WordbankOverview
} from './types';
import {
  DEFAULT_EQUIPPED_COSMETICS,
  DEFAULT_SETTINGS,
  normalizeRarity,
  SPEED_UNIT_EVENT,
  clearStoredAutoCoach,
  readStoredSpeedUnit,
  resolveTheme,
  writeCachedResolvedTheme,
  writeStoredSpeedUnit
} from './utils/dashboard';
import { clearAdaptiveRotationSnapshot } from './typing/adaptiveProgress';
import { clearPracticeDraws } from './typing/practiceDraw';
import {
  INITIAL_UPDATE_STATE,
  formatUpdateError,
  type AppUpdateState
} from './utils/updater';
import { GHOST_STORAGE_KEY } from './utils/ghostReplay';

function getHighestReachedStage(a: AchievementItem): number {
  const stages = a.stageProgress ?? [];
  let highest = 0;
  for (const s of stages) {
    if ((s.status === 'claimable' || s.status === 'claimed') && s.stage > highest) {
      highest = s.stage;
    }
  }
  if (highest > 0) return highest;
  return a.unlocked ? (a.stage ?? 1) : 0;
}

const loadPracticeView = () => import('./views/PracticeView').then((m) => ({ default: m.PracticeView }));
const loadOverviewView = () => import('./views/OverviewView').then((m) => ({ default: m.OverviewView }));
const loadProgressionView = () => import('./views/ProgressionView').then((m) => ({ default: m.ProgressionView }));
const loadAchievementsView = () => import('./views/AchievementsView').then((m) => ({ default: m.AchievementsView }));
const loadShopView = () => import('./views/ShopView').then((m) => ({ default: m.ShopView }));
const loadFingersKeysView = () => import('./views/FingersKeysView').then((m) => ({ default: m.FingersKeysView }));
const loadWordbanksView = () => import('./views/WordbanksView').then((m) => ({ default: m.WordbanksView }));
const loadHistoryView = () => import('./views/HistoryView').then((m) => ({ default: m.HistoryView }));
const loadSettingsView = () => import('./views/SettingsView').then((m) => ({ default: m.SettingsView }));

const PracticeView = lazy(loadPracticeView);
const OverviewView = lazy(loadOverviewView);
const ProgressionView = lazy(loadProgressionView);
const AchievementsView = lazy(loadAchievementsView);
const ShopView = lazy(loadShopView);
const FingersKeysView = lazy(loadFingersKeysView);
const WordbanksView = lazy(loadWordbanksView);
const HistoryView = lazy(loadHistoryView);
const SettingsView = lazy(loadSettingsView);

const IDLE_VIEW_PREFETCHERS = [
  loadPracticeView,
  loadShopView,
  loadProgressionView,
  loadAchievementsView,
  loadFingersKeysView,
  loadWordbanksView,
  loadHistoryView,
  loadSettingsView,
  () => import('./components/Hand3DOverlay')
] as const;

function ViewLoadingFallback() {
  return (
    <div className="view-loading" role="status" aria-live="polite">
      <div className="view-loading-spinner" aria-hidden="true" />
      <span>加载视图中…</span>
    </div>
  );
}

export function App() {
  const [tab, setTab] = useState<NavTab>('overview');
  const [practiceMounted, setPracticeMounted] = useState(false);
  const [isZen, setIsZen] = useState(false);
  const [themeError, setThemeError] = useState('');
  const scroll = useRef<HTMLElement>(null);
  const examActiveRef = useRef(false);

  const canLeaveExam = useCallback((nextTab: NavTab) => {
    if (nextTab === tabRef.current) return true;
    if (
      tabRef.current === 'practice' &&
      examActiveRef.current &&
      !window.confirm('晋级考核正在计时中，切换页面不会暂停计时。确定要离开练习页吗？')
    ) {
      return false;
    }
    return true;
  }, []);

  const navigateTab = useCallback(
    (nextTab: NavTab) => {
      if (nextTab === tabRef.current) return;
      if (!canLeaveExam(nextTab)) return;
      setTab(nextTab);
    },
    [canLeaveExam]
  );

  const handleExamActiveChange = useCallback((isActive: boolean) => {
    examActiveRef.current = isActive;
  }, []);

  useEffect(() => {
    if (!themeError) return;
    const t = window.setTimeout(() => setThemeError(''), 6000);
    return () => window.clearTimeout(t);
  }, [themeError]);

  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    if (tab === 'practice') setPracticeMounted(true);
    else setIsZen(false);
  }, [tab]);

  // Global keyboard shortcuts: Ctrl+1..6 views, Ctrl+M master mute, Ctrl+Shift+Z Zen mode
  useEffect(() => {
    const primaryTabs: NavTab[] = ['overview', 'practice', 'progression', 'fingers', 'wordbanks', 'history'];
    const onGlobalKey = (e: KeyboardEvent) => {
      const target = e.target;
      if (target instanceof HTMLElement) {
        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
          return;
        }
      }
      if (!e.ctrlKey || e.altKey || e.metaKey) return;
      if (e.shiftKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (tabRef.current !== 'practice') {
          setTab('practice');
          setIsZen(true);
        } else {
          setIsZen((z) => !z);
        }
        return;
      }
      if (e.shiftKey) return;
      const lower = e.key.toLowerCase();
      if (lower === 'm') {
        e.preventDefault();
        const cur = getMixSnapshot();
        updateMix({ muted: !cur.muted });
        return;
      }
      const num = Number.parseInt(e.key, 10);
      if (num >= 1 && num <= primaryTabs.length) {
        e.preventDefault();
        navigateTab(primaryTabs[num - 1]!);
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  }, [navigateTab]);

  // Freeze decorative loops during scroll bursts without rerendering cards.
  useEffect(() => {
    const el = scroll.current;
    if (!el || (tab !== 'achievements' && tab !== 'shop' && tab !== 'progression')) return;
    let timer: number | undefined;
    const resume = () => {
      el.classList.remove('is-scrolling');
      timer = undefined;
    };
    const pause = () => {
      if (timer === undefined) el.classList.add('is-scrolling');
      else window.clearTimeout(timer);
      timer = window.setTimeout(resume, 130);
    };
    el.addEventListener('scroll', pause, { passive: true });
    return () => {
      el.removeEventListener('scroll', pause);
      window.clearTimeout(timer);
      resume();
    };
  }, [tab]);

  // Silently warm lazy view chunks during browser idle time so first tab switches feel instant.
  useEffect(() => {
    let cancelled = false;
    let index = 0;
    let idleId: number | null = null;
    let timerId: number | null = null;
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };

    const scheduleNext = () => {
      if (cancelled || index >= IDLE_VIEW_PREFETCHERS.length) {
        if (!cancelled) {
          // Warm the two 3D hand models (~335 KB each) and first-screen achievement PNGs.
          void fetch('/models/left.glb').catch(() => undefined);
          void fetch('/models/right.glb').catch(() => undefined);
          const warmIds = [
            'ach_speed_100', 'ach_speed_180', 'ach_speed_260', 'ach_speed_350',
            'ach_speed_450', 'ach_speed_550', 'ach_speed_avg_240',
            'ach_acc_perfect_1', 'ach_acc_98_5', 'ach_acc_98_20',
            'ach_acc_career_95', 'ach_acc_streak_5'
          ];
          for (const id of warmIds) {
            const img = new Image();
            img.decoding = 'async';
            img.src = `/icons/achievements/${id}.png`;
          }
          const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
          const frameSvgs = [
            isDark ? '/frames/common.svg#dark' : '/frames/common.svg',
            isDark ? '/frames/rare.svg#dark' : '/frames/rare.svg',
            '/frames/epic.svg',
            '/frames/legendary.svg',
            '/frames/common-etch.svg',
            '/frames/rare-etch.svg',
            '/frames/epic-etch.svg',
            '/frames/legendary-etch.svg'
          ];
          for (const src of frameSvgs) {
            const img = new Image();
            img.decoding = 'async';
            img.src = src;
          }
        }
        return;
      }
      const run = () => {
        if (cancelled || index >= IDLE_VIEW_PREFETCHERS.length) return;
        const loader = IDLE_VIEW_PREFETCHERS[index++];
        void loader()
          .catch(() => undefined)
          .finally(() => {
            if (!cancelled) scheduleNext();
          });
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(run, { timeout: 900 });
      } else {
        timerId = window.setTimeout(run, 120);
      }
    };

    timerId = window.setTimeout(scheduleNext, 350);
    return () => {
      cancelled = true;
      if (idleId !== null && typeof win.cancelIdleCallback === 'function') {
        win.cancelIdleCallback(idleId);
      }
      if (timerId !== null) {
        window.clearTimeout(timerId);
      }
    };
  }, []);

  const [overviewRange, setOverviewRange] = useState<number>(30);
  const [fingerRange, setFingerRange] = useState<number | null>(30);
  const [statsVersion, setStatsVersion] = useState(0);
  const [practiceEpoch, setPracticeEpoch] = useState(0);
  const [jumpIntent, setJumpIntent] = useState<JumpIntent | null>(null);
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>(() => readStoredSpeedUnit());

  const [practiceLaunch, setPracticeLaunch] = useState<{ bankId: string | null; key: number }>({
    bankId: null,
    key: 0
  });
  const [examLaunch, setExamLaunch] = useState<{ tierId: RankTierId | null; key: number }>({
    tierId: null,
    key: 0
  });

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [progression, setProgression] = useState<ProgressionOverview | null>(null);
  useEffect(attachAudio, []);
  const previousPage = useRef(tab);
  useEffect(() => {
    if (previousPage.current !== tab) fx.page(tab);
    previousPage.current = tab;
  }, [tab]);
  const equippedSound = progression?.equipped.soundPack;
  useEffect(() => {
    if (equippedSound) adoptPack(equippedSound);
  }, [equippedSound]);
  const [progressionLoading, setProgressionLoading] = useState(false);
  const [progressionError, setProgressionError] = useState<string | null>(null);
  const [progressionBusyKey, setProgressionBusyKey] = useState<string | null>(null);
  const [progressionToast, setProgressionToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [achToasts, setAchToasts] = useState<AchievementItem[]>([]);

  const [syncStatus, setSyncStatus] = useState<SyncStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [updateState, setUpdateState] = useState<AppUpdateState>(INITIAL_UPDATE_STATE);

  const [fingerStats, setFingerStats] = useState<FingerKeyStats | null>(null);
  const [fingerLoading, setFingerLoading] = useState(false);
  const [fingerError, setFingerError] = useState<string | null>(null);

  const [wordbanks, setWordbanks] = useState<WordbankOverview | null>(null);
  const [wordbankLoading, setWordbankLoading] = useState(false);
  const [wordbankError, setWordbankError] = useState<string | null>(null);

  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() => {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark' || attr === 'light') {
      return attr;
    }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [dataDir, setDataDir] = useState('');

  const tabRef = useRef<NavTab>(tab);
  tabRef.current = tab;
  const overviewRangeRef = useRef<number>(overviewRange);
  overviewRangeRef.current = overviewRange;
  const fingerRangeRef = useRef<number | null>(fingerRange);
  fingerRangeRef.current = fingerRange;
  const settingsRef = useRef<AppSettings>(settings);
  settingsRef.current = settings;
  const syncStatusRef = useRef<SyncStatus | null>(syncStatus);
  syncStatusRef.current = syncStatus;
  const syncingRef = useRef(false);
  const syncRequestedRef = useRef(false);
  const syncNotifyRequestedRef = useRef(false);

  const dirtyRef = useRef({ overview: true, progression: true, fingers: true, wordbanks: true });
  const overviewReqRef = useRef(0);
  const progressionReqRef = useRef(0);
  const fingerReqRef = useRef(0);
  const wordbankReqRef = useRef(0);
  const settingsReqRef = useRef(0);
  const statsDebounceTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenUnlockedAchRef = useRef<Map<string, number> | null>(null);
  const achToastTimersRef = useRef<Map<string, number>>(new Map());
  const startupSyncedRef = useRef(false);
  const pendingUpdateRef = useRef<Update | null>(null);
  const updateBusyRef = useRef(false);

  const isPreview = !isTauriEnv();

  const flashProgressionToast = useCallback((kind: 'ok' | 'err', text: string) => {
    setProgressionToast({ kind, text });
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setProgressionToast(null);
      toastTimerRef.current = null;
    }, 4200);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      for (const timer of achToastTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      achToastTimersRef.current.clear();
    };
  }, []);

  // Diff newly reached achievement stages whenever progression updates (silent on first load).
  useEffect(() => {
    if (!progression) return;
    if (seenUnlockedAchRef.current === null) {
      const initial = new Map<string, number>();
      for (const a of progression.achievements) {
        const reached = getHighestReachedStage(a);
        if (reached > 0) initial.set(a.id, reached);
      }
      seenUnlockedAchRef.current = initial;
      return;
    }
    const newlyUnlocked: Array<{ ach: AchievementItem; key: string }> = [];
    for (const a of progression.achievements) {
      const reached = getHighestReachedStage(a);
      const prevReached = seenUnlockedAchRef.current.get(a.id) ?? 0;
      if (reached > prevReached) {
        seenUnlockedAchRef.current.set(a.id, reached);
        newlyUnlocked.push({
          ach: { ...a, stage: reached },
          key: `${a.id}:${reached}`
        });
      }
    }
    if (newlyUnlocked.length === 0) return;
    const highest = Math.max(...newlyUnlocked.map(x => qualityOrder.indexOf(normalizeRarity(x.ach.rarity))));
    fx.award(qualityOrder[highest]);
    setAchToasts((prev) => {
      const existing = new Set(prev.map((x) => `${x.id}:${x.stage ?? 1}`));
      const additions = newlyUnlocked.filter((x) => !existing.has(x.key)).map((x) => x.ach);
      return additions.length > 0 ? [...additions, ...prev].slice(0, 6) : prev;
    });
    for (const entry of newlyUnlocked) {
      if (achToastTimersRef.current.has(entry.key)) continue;
      const t = window.setTimeout(() => {
        achToastTimersRef.current.delete(entry.key);
        setAchToasts((prev) => prev.filter((x) => `${x.id}:${x.stage ?? 1}` !== entry.key));
      }, 4200);
      achToastTimersRef.current.set(entry.key, t);
    }
  }, [progression]);

  // Apply light/dark theme + persist resolved theme for flicker-free next startup
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = resolveTheme(settings.theme, mq.matches);
      document.documentElement.setAttribute('data-theme', resolved);
      setResolvedTheme(resolved);
      writeCachedResolvedTheme(resolved);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Keep speedUnit synced with PracticeView localStorage preferences
  useEffect(() => {
    const onSpeedEvent = (e: Event) => {
      const detail = (e as CustomEvent<SpeedUnit>).detail;
      if (detail === 'cpm' || detail === 'wpm') {
        setSpeedUnit(detail);
      }
    };
    const onStorage = () => {
      setSpeedUnit(readStoredSpeedUnit());
    };
    window.addEventListener(SPEED_UNIT_EVENT, onSpeedEvent);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SPEED_UNIT_EVENT, onSpeedEvent);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  useEffect(() => {
    if (tab === 'overview') {
      setSpeedUnit(readStoredSpeedUnit());
    }
  }, [tab]);

  const handleSpeedUnitChange = useCallback((next: SpeedUnit) => {
    setSpeedUnit(next);
    writeStoredSpeedUnit(next);
  }, []);

  const loadOverview = useCallback(async (rangeDays: number) => {
    const reqId = ++overviewReqRef.current;
    dirtyRef.current.overview = false;
    setOverviewLoading(true);
    try {
      const ov = await api.getOverview(rangeDays);
      if (reqId !== overviewReqRef.current) return;
      setOverview(ov);
      setOverviewError(null);
    } catch (err) {
      if (reqId === overviewReqRef.current) {
        dirtyRef.current.overview = true;
        setOverviewError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === overviewReqRef.current) {
        setOverviewLoading(false);
      }
    }
  }, []);

  const loadProgression = useCallback(async () => {
    const reqId = ++progressionReqRef.current;
    dirtyRef.current.progression = false;
    setProgressionLoading(true);
    try {
      const prog = await api.getProgression();
      if (reqId !== progressionReqRef.current) return;
      setProgression(prog);
      setProgressionError(null);
    } catch (err) {
      if (reqId === progressionReqRef.current) {
        dirtyRef.current.progression = true;
        setProgressionError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === progressionReqRef.current) {
        setProgressionLoading(false);
      }
    }
  }, []);

  const loadSyncStatus = useCallback(async () => {
    try {
      const st = await api.getSyncStatus();
      setSyncStatus(prev => JSON.stringify(prev) === JSON.stringify(st) ? prev : st);
      return st;
    } catch {
      return null;
    }
  }, []);

  const loadFingerStats = useCallback(async (rangeDays: number | null) => {
    const reqId = ++fingerReqRef.current;
    dirtyRef.current.fingers = false;
    setFingerLoading(true);
    try {
      const fk = await api.getFingerKeyStats(rangeDays);
      if (reqId !== fingerReqRef.current) return;
      setFingerStats(fk);
      setFingerError(null);
    } catch (err) {
      if (reqId === fingerReqRef.current) {
        dirtyRef.current.fingers = true;
        setFingerError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === fingerReqRef.current) {
        setFingerLoading(false);
      }
    }
  }, []);

  const loadWordbanks = useCallback(async () => {
    const reqId = ++wordbankReqRef.current;
    dirtyRef.current.wordbanks = false;
    setWordbankLoading(true);
    try {
      const wb = await api.getWordbankStats();
      if (reqId !== wordbankReqRef.current) return;
      setWordbanks(wb);
      setWordbankError(null);
    } catch (err) {
      if (reqId === wordbankReqRef.current) {
        dirtyRef.current.wordbanks = true;
        setWordbankError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      if (reqId === wordbankReqRef.current) {
        setWordbankLoading(false);
      }
    }
  }, []);

  const handleSyncNow = useCallback(
    async (silent = false) => {
      // A purchase can finish after the in-flight request took its snapshot.
      if (syncingRef.current) {
        syncRequestedRef.current = true;
        if (!silent) {
          syncNotifyRequestedRef.current = true;
        }
        return;
      }
      syncingRef.current = true;
      setSyncing(true);
      let notifyNext = !silent;
      let lastShouldNotify = !silent;
      try {
        do {
          const shouldNotify = notifyNext || syncNotifyRequestedRef.current;
          lastShouldNotify = shouldNotify;
          syncRequestedRef.current = false;
          syncNotifyRequestedRef.current = false;
          notifyNext = false;
          const res = await api.syncNow();
          setSyncStatus(res.status);
          if (res.epochRealigned) {
            await handleClearedRef.current();
          } else if (res.pulled > 0 || res.progressionMerged) {
            scheduleStatsRefreshRef.current();
          }
          if (shouldNotify) {
            fx.cue(res.ok ? 'sync' : 'error');
            flashProgressionToast(res.ok ? 'ok' : 'err', res.message);
          }
        } while (
          syncRequestedRef.current &&
          (syncStatusRef.current?.config.enabled || syncNotifyRequestedRef.current)
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        void loadSyncStatus();
        if (lastShouldNotify || syncNotifyRequestedRef.current) {
          syncNotifyRequestedRef.current = false;
          flashProgressionToast('err', `同步失败：${msg}`);
        }
      } finally {
        syncingRef.current = false;
        syncNotifyRequestedRef.current = false;
        setSyncing(false);
      }
    },
    [flashProgressionToast, loadSyncStatus]
  );

  // Catch VS Code activity and retry when a tunnel comes back after startup.
  useEffect(() => {
    if (!isTauriEnv() || !syncStatus?.config.enabled || !syncStatus.config.autoSyncOnComplete) return;
    const timer = window.setInterval(() => {
      if (!syncingRef.current) void handleSyncNow(true);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [handleSyncNow, syncStatus?.config.enabled, syncStatus?.config.autoSyncOnComplete]);

  const releasePendingUpdate = useCallback(() => {
    const prev = pendingUpdateRef.current;
    pendingUpdateRef.current = null;
    if (prev) {
      void prev.close().catch(() => {});
    }
  }, []);

  const handleCheckForUpdate = useCallback(
    async (silent = false) => {
      if (updateBusyRef.current || !isTauriEnv()) return;
      updateBusyRef.current = true;
      setUpdateState((prev) => ({
        ...prev,
        phase: 'checking',
        error: null
      }));
      try {
        const update = await api.checkForAppUpdate();
        const checkedAt = Date.now();
        releasePendingUpdate();
        if (update) {
          pendingUpdateRef.current = update;
          setUpdateState((prev) => ({
            ...prev,
            phase: 'available',
            currentVersion: update.currentVersion || prev.currentVersion,
            available: {
              version: update.version,
              currentVersion: update.currentVersion,
              date: update.date,
              body: update.body
            },
            downloadedBytes: 0,
            totalBytes: null,
            lastCheckedAt: checkedAt,
            error: null
          }));
        } else {
          setUpdateState((prev) => ({
            ...prev,
            phase: 'up-to-date',
            available: null,
            downloadedBytes: 0,
            totalBytes: null,
            lastCheckedAt: checkedAt,
            error: null
          }));
        }
      } catch (err) {
        if (silent) {
          setUpdateState((prev) => ({
            ...prev,
            phase: prev.available ? 'available' : 'idle',
            error: null
          }));
        } else {
          setUpdateState((prev) => ({
            ...prev,
            phase: 'error',
            lastCheckedAt: Date.now(),
            error: formatUpdateError(err)
          }));
        }
      } finally {
        updateBusyRef.current = false;
      }
    },
    [releasePendingUpdate]
  );

  const handleInstallUpdate = useCallback(async () => {
    const target = pendingUpdateRef.current;
    if (!target || updateBusyRef.current || !isTauriEnv()) return;
    updateBusyRef.current = true;
    let downloaded = 0;
    setUpdateState((prev) => ({
      ...prev,
      phase: 'downloading',
      downloadedBytes: 0,
      totalBytes: null,
      error: null
    }));
    try {
      await target.downloadAndInstall(
        (event) => {
          if (event.event === 'Started') {
            downloaded = 0;
            setUpdateState((prev) => ({
              ...prev,
              downloadedBytes: 0,
              totalBytes:
                typeof event.data.contentLength === 'number' && event.data.contentLength > 0
                  ? event.data.contentLength
                  : null
            }));
          } else if (event.event === 'Progress') {
            downloaded += event.data.chunkLength;
            setUpdateState((prev) => ({
              ...prev,
              downloadedBytes: downloaded
            }));
          } else if (event.event === 'Finished') {
            setUpdateState((prev) => ({
              ...prev,
              phase: 'installed',
              downloadedBytes: prev.totalBytes ?? downloaded
            }));
          }
        },
        { timeout: 180_000, restartAfterInstall: true }
      );
      setUpdateState((prev) => ({ ...prev, phase: 'installed' }));
    } catch (err) {
      setUpdateState((prev) => ({
        ...prev,
        phase: 'error',
        error: formatUpdateError(err)
      }));
    } finally {
      updateBusyRef.current = false;
    }
  }, []);

  // Load app version & run one quiet background update check shortly after launch
  useEffect(() => {
    if (!isTauriEnv()) return;
    let cancelled = false;
    void api
      .getAppVersion()
      .then((version) => {
        if (!cancelled && version) {
          setUpdateState((prev) => ({ ...prev, currentVersion: version }));
        }
      })
      .catch(() => {});
    const timer = window.setTimeout(() => {
      if (!cancelled) {
        void handleCheckForUpdate(true);
      }
    }, 3500);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      releasePendingUpdate();
    };
  }, [handleCheckForUpdate, releasePendingUpdate]);

  // Initial load: settings, dataDir, syncStatus (and auto-sync on startup if enabled)
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.getSettings(),
      api.getDataDirPath(),
      api.getSyncStatus().catch(() => null)
    ])
      .then(([cfg, dir, sync]) => {
        if (cancelled) return;
        if (settingsReqRef.current === 0) {
          settingsRef.current = cfg;
          setSettings(cfg);
        }
        setDataDir(dir);
        if (sync) {
          setSyncStatus(sync);
          if (
            !startupSyncedRef.current &&
            isTauriEnv() &&
            sync.config.enabled &&
            sync.config.autoSyncOnStartup &&
            sync.config.token.trim().length > 0
          ) {
            startupSyncedRef.current = true;
            void handleSyncNow(true);
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [handleSyncNow]);

  // Fetch once on entry. Mark the request clean at dispatch so an update
  // arriving while it runs survives its completion.
  const refreshVisible = useCallback((current: NavTab) => {
    const dirty = dirtyRef.current;
    if (current === 'overview' && dirty.overview) void loadOverview(overviewRangeRef.current);
    if (current === 'fingers' && dirty.fingers) void loadFingerStats(fingerRangeRef.current);
    if (current === 'wordbanks' && dirty.wordbanks) void loadWordbanks();
    if (dirty.progression && ['overview', 'practice', 'progression', 'achievements', 'shop'].includes(current)) {
      void loadProgression();
    }
  }, [loadOverview, loadProgression, loadFingerStats, loadWordbanks]);

  useEffect(() => { dirtyRef.current.overview = true; }, [overviewRange]);
  useEffect(() => { dirtyRef.current.fingers = true; }, [fingerRange]);
  useEffect(() => {
    refreshVisible(tab);
    if (tab === 'settings') void loadSyncStatus();
  }, [tab, overviewRange, fingerRange, refreshVisible, loadSyncStatus]);

  const scheduleStatsRefresh = useCallback(() => {
    dirtyRef.current = { overview: true, progression: true, fingers: true, wordbanks: true };
    if (tabRef.current === 'practice') {
      return;
    }
    if (statsDebounceTimerRef.current !== null) return;
    statsDebounceTimerRef.current = window.setTimeout(() => {
      statsDebounceTimerRef.current = null;
      setStatsVersion((v) => v + 1);
      refreshVisible(tabRef.current);
      if (tabRef.current !== 'practice' && syncStatusRef.current?.config.enabled) {
        void loadSyncStatus();
      }
    }, 350);
  }, [refreshVisible, loadSyncStatus]);

  const scheduleStatsRefreshRef = useRef(scheduleStatsRefresh);
  scheduleStatsRefreshRef.current = scheduleStatsRefresh;

  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void api
      .onStatsUpdated(() => {
        scheduleStatsRefreshRef.current();
      })
      .then((fn) => {
        if (cancelled) fn();
        else unlisten = fn;
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (statsDebounceTimerRef.current !== null) {
        window.clearTimeout(statsDebounceTimerRef.current);
        statsDebounceTimerRef.current = null;
      }
      if (unlisten) unlisten();
    };
  }, []);

  // Auto-clear stale activeSession badge after 60s idle
  useEffect(() => {
    const activeSess = overview?.activeSession;
    if (!activeSess) return;
    const waitMs = Math.max(1500, activeSess.lastTs + 61_000 - Date.now());
    const timer = window.setTimeout(() => {
      void loadOverview(overviewRangeRef.current);
    }, waitMs);
    return () => window.clearTimeout(timer);
  }, [overview?.activeSession, loadOverview]);

  const handleUpdateSettings = useCallback(
    async (next: AppSettings) => {
      const reqId = ++settingsReqRef.current;
      const previous = settingsRef.current;
      settingsRef.current = next;
      setSettings(next);
      try {
        const saved = await api.updateSettings(next);
        if (reqId !== settingsReqRef.current) return;
        settingsRef.current = saved;
        setSettings(saved);
        dirtyRef.current.overview = true;
        dirtyRef.current.progression = true;
        if (tabRef.current === 'overview' || overview !== null) {
          void loadOverview(overviewRangeRef.current);
          void loadProgression();
        }
      } catch (err) {
        if (reqId === settingsReqRef.current) {
          settingsRef.current = previous;
          setSettings(previous);
        }
        throw err;
      }
    },
    [loadOverview, loadProgression, overview]
  );

  const handleUpdateSyncConfig = useCallback(async (next: SyncConfig) => {
    const saved = await api.updateSyncConfig(next);
    setSyncStatus(saved);
    return saved;
  }, []);

  const discardPracticeBeforeEpochRef = useRef(0);
  const practiceEpochRef = useRef(practiceEpoch);
  practiceEpochRef.current = practiceEpoch;

  const handleCleared = useCallback(async () => {
    clearStoredAutoCoach();
    clearAdaptiveRotationSnapshot();
    clearPracticeDraws();
    try {
      localStorage.removeItem(GHOST_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
    seenUnlockedAchRef.current = null;
    for (const timer of achToastTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    achToastTimersRef.current.clear();
    setAchToasts([]);
    dirtyRef.current = { overview: true, progression: true, fingers: true, wordbanks: true };
    setFingerStats(null);
    setWordbanks(null);
    // Mark the outgoing PracticeView instance discarded BEFORE bumping key so its
    // unmount cleanup drops the pre-clear session instead of resurrecting it into the new epoch.
    const nextEpoch = practiceEpochRef.current + 1;
    discardPracticeBeforeEpochRef.current = nextEpoch;
    practiceEpochRef.current = nextEpoch;
    setPracticeEpoch(nextEpoch);
    setStatsVersion((v) => v + 1);
    await Promise.all([loadOverview(overviewRangeRef.current), loadProgression(), loadSyncStatus()]);
  }, [loadOverview, loadProgression, loadSyncStatus]);

  const handleClearedRef = useRef(handleCleared);
  handleClearedRef.current = handleCleared;

  const handleClaimCheckin = useCallback(async () => {
    setProgressionBusyKey('checkin');
    try {
      const res = await api.claimDailyCheckin();
      fx.cue('checkin');
      setProgression(res.progression);
      flashProgressionToast(
        'ok',
        res.message || `打卡成功！+${res.xpAwarded} XP / +${res.coinsAwarded} 积分`
      );
      if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
        void handleSyncNow(true);
      }
    } catch (err) {
      flashProgressionToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      setProgressionBusyKey(null);
    }
  }, [flashProgressionToast, handleSyncNow]);

  const handleClaimReward = useCallback(
    async (claimKey: string) => {
      setProgressionBusyKey(claimKey);
      try {
        const res = await api.claimReward(claimKey);
        fx.cue(claimKey.startsWith('milestone:') ? 'milestone' : 'claim');
        setProgression(res.progression);
        if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
          void handleSyncNow(true);
        }
        flashProgressionToast(
          'ok',
          res.message || `领取成功！+${res.xpAwarded} XP / +${res.coinsAwarded} 积分`
        );
      } catch (err) {
        flashProgressionToast('err', err instanceof Error ? err.message : String(err));
      } finally {
        setProgressionBusyKey(null);
      }
    },
    [flashProgressionToast, handleSyncNow]
  );

  const handleClaimAchievementStages = useCallback(
    async (familyId: string) => {
      setProgressionBusyKey(familyId);
      try {
        const res = await api.claimAchievementStages(familyId);
        fx.cue('claim');
        setProgression(res.progression);
        if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
          void handleSyncNow(true);
        }
        flashProgressionToast(
          'ok',
          res.message || `已连续领取！+${res.xpAwarded} XP / +${res.coinsAwarded} 积分`
        );
      } catch (err) {
        flashProgressionToast('err', err instanceof Error ? err.message : String(err));
      } finally {
        setProgressionBusyKey(null);
      }
    },
    [flashProgressionToast, handleSyncNow]
  );

  const handleClaimAllRewards = useCallback(
    async (scope: 'achievements' | 'growth' | 'all') => {
      setProgressionBusyKey(`all:${scope}`);
      try {
        const res = await api.claimAllRewards(scope);
        fx.cue('milestone');
        setProgression(res.progression);
        if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
          void handleSyncNow(true);
        }
        flashProgressionToast(
          'ok',
          res.message || `已一键领取！+${res.xpAwarded} XP / +${res.coinsAwarded} 积分`
        );
      } catch (err) {
        flashProgressionToast('err', err instanceof Error ? err.message : String(err));
      } finally {
        setProgressionBusyKey(null);
      }
    },
    [flashProgressionToast, handleSyncNow]
  );

  const handleJump = useCallback(
    (intent: Omit<JumpIntent, 'nonce'>) => {
      if (!canLeaveExam(intent.tab)) return;
      setJumpIntent({ ...intent, nonce: Date.now() });
      setTab(intent.tab);
    },
    [canLeaveExam]
  );

  const handleConsumeJump = useCallback(() => {
    setJumpIntent(null);
  }, []);

  const updateItem = useCallback(
    async (operation: 'buy' | 'equip', itemId: string) => {
      // ShopView owns pending state and feedback, including failed purchases.
      const next = await (operation === 'buy' ? api.purchaseRewardItem(itemId) : api.equipRewardItem(itemId));
      if (operation === 'equip' && next.equipped.soundPack === itemId) adoptPack(itemId, true);
      fx.cue(operation === 'buy' ? 'buy' : 'equip');
      setProgression(next);
      if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
        void handleSyncNow(true);
      }
    },
    [handleSyncNow]
  );

  const handleSessionCompleted = useCallback(() => {
    dirtyRef.current.progression = true;
    void loadProgression();
    if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
      void handleSyncNow(true);
    } else if (syncStatusRef.current?.config.enabled) {
      void loadSyncStatus();
    }
  }, [handleSyncNow, loadProgression, loadSyncStatus]);

  const handleExamFinished = useCallback(
    (result: RankExamResult) => {
      dirtyRef.current = { overview: true, progression: false, fingers: true, wordbanks: true };
      setProgression(result.progression);
      setStatsVersion((v) => v + 1);
      fx.cue(result.passed ? 'pass' : 'fail');
      if (result.passed) {
        flashProgressionToast('ok', result.message || `恭喜通过 ${result.targetTierName} 晋级考核！`);
      } else if (result.message) {
        flashProgressionToast('err', result.message);
      }
      if (syncStatusRef.current?.config.enabled && syncStatusRef.current.config.autoSyncOnComplete) {
        void handleSyncNow(true);
      }
    },
    [flashProgressionToast, handleSyncNow]
  );

  const launchPractice = useCallback((bankId?: string) => {
    setPracticeLaunch((prev) => ({
      bankId: bankId ?? null,
      key: prev.key + 1
    }));
    setTab('practice');
  }, []);

  const launchRankExam = useCallback((tierId: RankTierId) => {
    setExamLaunch((prev) => ({
      tierId,
      key: prev.key + 1
    }));
    setTab('practice');
  }, []);

  const handleConsumeInitialBank = useCallback(() => {
    setPracticeLaunch((prev) => (prev.bankId === null ? prev : { ...prev, bankId: null }));
  }, []);

  const handleConsumeExam = useCallback(() => {
    setExamLaunch((prev) => (prev.tierId === null ? prev : { ...prev, tierId: null }));
  }, []);

  const equipped = progression?.equipped ?? DEFAULT_EQUIPPED_COSMETICS;
  const recentPbCpm = (() => {
    if (!overview) return 0;
    const maxDay = overview.trendSeries.reduce((best, p) => (p.avgCpm > best ? p.avgCpm : best), 0);
    return Math.round(Math.max(maxDay, overview.avgCpm || 0));
  })();

  return (
    <div className={`app-shell${isZen && tab === 'practice' ? ' is-zen' : ''}`}>
      <Navigation
        active={tab}
        onSelect={navigateTab}
        onJump={handleJump}
        onClaimAll={(scope) => void handleClaimAllRewards(scope)}
        theme={resolvedTheme}
        progression={progression}
        syncStatus={syncStatus}
        syncing={syncing}
        updateAvailableVersion={
          updateState.phase === 'available' || updateState.phase === 'downloading'
            ? (updateState.available?.version ?? null)
            : null
        }
        onQuickSync={() => void handleSyncNow(false)}
        toggleTheme={() => {
          setThemeError('');
          void handleUpdateSettings({
            ...settings,
            theme: resolvedTheme === 'light' ? 'dark' : 'light'
          }).catch((err) => setThemeError(String(err)));
        }}
        activeSession={overview?.activeSession ?? null}
        isPreview={isPreview}
      />

      <main ref={scroll} className={`main-scroll ${tab === 'practice' ? 'practice-mode' : ''}`}>
        {themeError && (
          <div role="alert" className="inline-alert is-error">
            <span>{themeError}</span>
            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '2px 10px', fontSize: 12 }}
              onClick={() => setThemeError('')}
            >
              关闭
            </button>
          </div>
        )}
        {tab === 'practice' && progressionToast && (
          <div
            role="status"
            aria-live="polite"
            className={`inline-alert page-toast ${progressionToast.kind === 'err' ? 'is-error' : 'is-celebrate'}`}
            style={{
              position: 'fixed',
              top: 64,
              right: 20,
              zIndex: 40,
              maxWidth: 380,
              margin: 0,
              pointerEvents: 'none',
              boxShadow: '0 8px 24px rgba(0,0,0,0.12)'
            }}
          >
            <span>{progressionToast.text}</span>
          </div>
        )}
        {(practiceMounted || tab === 'practice') && (
          <div className="pv-host" hidden={tab !== 'practice'}>
            <ErrorBoundary
              resetKey={tab === 'practice' ? 'practice-active' : 'practice-bg'}
              title="练习视图遇到异常"
              onFallbackAction={() => setTab('overview')}
              fallbackActionLabel="切换到总览"
            >
              <Suspense fallback={<ViewLoadingFallback />}>
                <PracticeView
                  key={practiceEpoch}
                  instanceEpoch={practiceEpoch}
                  discardBeforeEpochRef={discardPracticeBeforeEpochRef}
                  onNavigate={navigateTab}
                  onNavigateOverview={() => navigateTab('overview')}
                  onExamActiveChange={handleExamActiveChange}
                  theme={resolvedTheme}
                  initialBankId={practiceLaunch.bankId}
                  initialBankRequestKey={practiceLaunch.key}
                  onConsumeInitialBank={handleConsumeInitialBank}
                  active={tab === 'practice'}
                  equipped={equipped}
                  rewards={progression?.rewards}
                  recentPbCpm={recentPbCpm}
                  isZen={isZen && tab === 'practice'}
                  onToggleZen={() => setIsZen((z) => !z)}
                  onSessionCompleted={handleSessionCompleted}
                  onSessionSynced={handleSessionCompleted}
                  examTierId={examLaunch.tierId}
                  examRequestKey={examLaunch.key}
                  onConsumeExam={handleConsumeExam}
                  onExamFinished={handleExamFinished}
                />
              </Suspense>
            </ErrorBoundary>
          </div>
        )}

        {tab !== 'practice' && (
          <ErrorBoundary
            resetKey={tab}
            title="当前页面渲染失败"
            onFallbackAction={() => setTab('practice')}
            fallbackActionLabel="返回练习"
          >
            <Suspense fallback={<ViewLoadingFallback />}>
              <div className="page-in" data-view={tab} key={tab}>
                {tab !== 'overview' && tab !== 'progression' && progressionToast && (
                  <div
                    role="status"
                    aria-live="polite"
                    className={`inline-alert page-toast ${progressionToast.kind === 'err' ? 'is-error' : 'is-celebrate'}`}
                  >
                    <span>{progressionToast.text}</span>
                  </div>
                )}
                {tab === 'overview' && (
                  <OverviewView
                    data={overview}
                    progression={progression}
                    loading={overviewLoading}
                    error={overviewError}
                    theme={resolvedTheme}
                    active={tab === 'overview'}
                    isPreview={isPreview}
                    rangeDays={overviewRange}
                    speedUnit={speedUnit}
                    busyKey={progressionBusyKey}
                    toast={progressionToast}
                    onSpeedUnitChange={handleSpeedUnitChange}
                    onRangeChange={setOverviewRange}
                    onRetry={() => void loadOverview(overviewRange)}
                    onStartPractice={launchPractice}
                    onStartExam={launchRankExam}
                    onOpenProgression={() => setTab('progression')}
                    onJump={handleJump}
                    onClaimCheckin={() => void handleClaimCheckin()}
                    onClaimReward={(key) => void handleClaimReward(key)}
                    onSettings={() => setTab('settings')}
                  />
                )}
                {tab === 'progression' && (
                  <ProgressionView
                    data={progression}
                    loading={progressionLoading}
                    error={progressionError}
                    theme={resolvedTheme}
                    busyKey={progressionBusyKey}
                    toast={progressionToast}
                    jumpIntent={jumpIntent}
                    onConsumeJump={handleConsumeJump}
                    onJump={handleJump}
                    onRetry={() => void loadProgression()}
                    onClaimCheckin={() => void handleClaimCheckin()}
                    onClaimReward={(key) => void handleClaimReward(key)}
                    onClaimAllGrowth={() => void handleClaimAllRewards('growth')}
                    onStartPractice={launchPractice}
                    onStartExam={launchRankExam}
                    onNavigate={setTab}
                  />
                )}
                {tab === 'achievements' && (
                  <AchievementsView
                    progression={progression}
                    loading={progressionLoading}
                    error={progressionError}
                    jumpIntent={jumpIntent}
                    onConsumeJump={handleConsumeJump}
                    onRetry={() => void loadProgression()}
                    onClaimReward={handleClaimReward}
                    onClaimStages={handleClaimAchievementStages}
                    onClaimAllAchievements={() => handleClaimAllRewards('achievements')}
                  />
                )}
                {tab === 'shop' && (
                  <ShopView
                    progression={progression}
                    theme={resolvedTheme}
                    loading={progressionLoading}
                    error={progressionError}
                    onRetry={() => void loadProgression()}
                    onPurchase={(id) => updateItem('buy', id)}
                    onEquip={(id) => updateItem('equip', id)}
                  />
                )}
                {tab === 'fingers' && (
                  <FingersKeysView
                    data={fingerStats}
                    loading={fingerLoading}
                    error={fingerError}
                    rangeDays={fingerRange}
                    onRangeChange={setFingerRange}
                    onRetry={() => void loadFingerStats(fingerRange)}
                    onStartPractice={launchPractice}
                  />
                )}
                {tab === 'wordbanks' && (
                  <WordbanksView
                    data={wordbanks}
                    loading={wordbankLoading}
                    error={wordbankError}
                    onRetry={() => void loadWordbanks()}
                    onSelectBank={launchPractice}
                  />
                )}
                {tab === 'history' && <HistoryView statsVersion={statsVersion} />}
                {tab === 'settings' && (
                  <SettingsView
                    settings={settings}
                    syncStatus={syncStatus}
                    syncing={syncing}
                    updateState={updateState}
                    dataDir={dataDir}
                    isPreview={isPreview}
                    onUpdate={handleUpdateSettings}
                    onUpdateSyncConfig={handleUpdateSyncConfig}
                    onSyncNow={() => handleSyncNow(false)}
                    onCheckUpdate={() => void handleCheckForUpdate(false)}
                    onInstallUpdate={() => void handleInstallUpdate()}
                    onCleared={handleCleared}
                  />
                )}
              </div>
            </Suspense>
          </ErrorBoundary>
        )}
      </main>

      <AchievementUnlockToast
        items={achToasts}
        onInspect={(ach) => handleJump({ tab: 'achievements', targetId: ach.id })}
      />
    </div>
  );
}
