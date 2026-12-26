import { adoptPack, attachAudio } from './typing/mixer';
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
import {
  INITIAL_UPDATE_STATE,
  formatUpdateError,
  type AppUpdateState
} from './utils/updater';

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
  loadAchievementsView,
  loadPracticeView,
  loadProgressionView,
  loadShopView,
  loadWordbanksView,
  loadFingersKeysView,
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
  const [themeError, setThemeError] = useState('');
  const scroll = useRef<HTMLElement>(null);

  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    if (tab === 'practice') setPracticeMounted(true);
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
          // Warm the two tiny 3D hand models (~94 KB each) and first-screen achievement PNGs.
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
        }
        return;
      }
      const run = () => {
        if (cancelled || index >= IDLE_VIEW_PREFETCHERS.length) return;
        const loader = IDLE_VIEW_PREFETCHERS[index++];
        void loader().catch(() => undefined);
        scheduleNext();
      };
      if (typeof win.requestIdleCallback === 'function') {
        idleId = win.requestIdleCallback(run, { timeout: 900 });
      } else {
        timerId = window.setTimeout(run, 120);
      }
    };

    timerId = window.setTimeout(scheduleNext, 250);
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

  const dirtyRef = useRef({ overview: true, progression: true, fingers: true, wordbanks: true });
  const overviewReqRef = useRef(0);
  const progressionReqRef = useRef(0);
  const fingerReqRef = useRef(0);
  const wordbankReqRef = useRef(0);
  const statsDebounceTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const seenUnlockedAchRef = useRef<Set<string> | null>(null);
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

  // Diff newly unlocked achievements whenever progression updates (silent on first load).
  useEffect(() => {
    if (!progression) return;
    const unlocked = progression.achievements.filter((a) => a.unlocked);
    if (seenUnlockedAchRef.current === null) {
      seenUnlockedAchRef.current = new Set(unlocked.map((a) => a.id));
      return;
    }
    const newlyUnlocked = unlocked.filter((a) => !seenUnlockedAchRef.current!.has(a.id));
    if (newlyUnlocked.length === 0) return;
    const highest = Math.max(...newlyUnlocked.map(a => qualityOrder.indexOf(normalizeRarity(a.rarity))));
    fx.award(qualityOrder[highest]);
    for (const a of newlyUnlocked) {
      seenUnlockedAchRef.current.add(a.id);
    }
    setAchToasts((prev) => {
      const existing = new Set(prev.map((x) => x.id));
      const additions = newlyUnlocked.filter((x) => !existing.has(x.id));
      return additions.length > 0 ? [...additions, ...prev].slice(0, 6) : prev;
    });
    for (const a of newlyUnlocked) {
      if (achToastTimersRef.current.has(a.id)) continue;
      const t = window.setTimeout(() => {
        achToastTimersRef.current.delete(a.id);
        setAchToasts((prev) => prev.filter((x) => x.id !== a.id));
      }, 4200);
      achToastTimersRef.current.set(a.id, t);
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
    setOverviewLoading(true);
    try {
      const ov = await api.getOverview(rangeDays);
      if (reqId !== overviewReqRef.current) return;
      dirtyRef.current.overview = false;
      setOverview(ov);
      setOverviewError(null);
    } catch (err) {
      if (reqId === overviewReqRef.current) {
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
    setProgressionLoading(true);
    try {
      const prog = await api.getProgression();
      if (reqId !== progressionReqRef.current) return;
      dirtyRef.current.progression = false;
      setProgression(prog);
      setProgressionError(null);
    } catch (err) {
      if (reqId === progressionReqRef.current) {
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
      setSyncStatus(st);
      return st;
    } catch {
      return null;
    }
  }, []);

  const loadFingerStats = useCallback(async (rangeDays: number | null) => {
    const reqId = ++fingerReqRef.current;
    setFingerLoading(true);
    try {
      const fk = await api.getFingerKeyStats(rangeDays);
      if (reqId !== fingerReqRef.current) return;
      dirtyRef.current.fingers = false;
      setFingerStats(fk);
      setFingerError(null);
    } catch (err) {
      if (reqId === fingerReqRef.current) {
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
    setWordbankLoading(true);
    try {
      const wb = await api.getWordbankStats();
      if (reqId !== wordbankReqRef.current) return;
      dirtyRef.current.wordbanks = false;
      setWordbanks(wb);
      setWordbankError(null);
    } catch (err) {
      if (reqId === wordbankReqRef.current) {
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
        return;
      }
      syncingRef.current = true;
      setSyncing(true);
      try {
        do {
          syncRequestedRef.current = false;
          const res = await api.syncNow();
          setSyncStatus(res.status);
          if (res.pulled > 0 || res.progressionMerged) {
            dirtyRef.current = { overview: true, progression: true, fingers: true, wordbanks: true };
            setStatsVersion((v) => v + 1);
            void loadOverview(overviewRangeRef.current);
            void loadProgression();
          }
          if (!silent) {
            fx.cue(res.ok ? 'sync' : 'error');
            flashProgressionToast(res.ok ? 'ok' : 'err', res.message);
          }
        } while (syncRequestedRef.current && syncStatusRef.current?.config.enabled);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        void loadSyncStatus();
        if (!silent) {
          flashProgressionToast('err', `同步失败：${msg}`);
        }
      } finally {
        syncingRef.current = false;
        setSyncing(false);
      }
    },
    [flashProgressionToast, loadOverview, loadProgression, loadSyncStatus]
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

  // Initial load: settings, dataDir, progression, syncStatus (and auto-sync on startup if enabled)
  useEffect(() => {
    let cancelled = false;
    void Promise.all([
      api.getSettings(),
      api.getDataDirPath(),
      api.getProgression().catch(() => null),
      api.getSyncStatus().catch(() => null)
    ])
      .then(([cfg, dir, prog, sync]) => {
        if (cancelled) return;
        setSettings(cfg);
        setDataDir(dir);
        if (prog) {
          dirtyRef.current.progression = false;
          setProgression(prog);
        }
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

  // Load overview on boot & range change
  useEffect(() => {
    dirtyRef.current.overview = true;
    void loadOverview(overviewRange);
  }, [overviewRange, loadOverview]);

  // Load finger stats only when active on fingers tab
  useEffect(() => {
    dirtyRef.current.fingers = true;
    if (tabRef.current === 'fingers') {
      void loadFingerStats(fingerRange);
    }
  }, [fingerRange, loadFingerStats]);

  // Lazy-refresh dirty domains on tab visit
  useEffect(() => {
    if (tab === 'overview') {
      if (dirtyRef.current.overview && overview !== null) void loadOverview(overviewRangeRef.current);
      if (dirtyRef.current.progression || progression === null) void loadProgression();
    } else if (tab === 'progression' || tab === 'achievements' || tab === 'shop') {
      if (dirtyRef.current.progression || progression === null) void loadProgression();
    } else if (tab === 'fingers') {
      if (dirtyRef.current.fingers || fingerStats === null) void loadFingerStats(fingerRangeRef.current);
    } else if (tab === 'wordbanks') {
      if (dirtyRef.current.wordbanks || wordbanks === null) void loadWordbanks();
    } else if (tab === 'settings') {
      void loadSyncStatus();
    }
  }, [
    tab,
    overview,
    progression,
    fingerStats,
    wordbanks,
    loadOverview,
    loadProgression,
    loadFingerStats,
    loadWordbanks,
    loadSyncStatus
  ]);

  const scheduleStatsRefresh = useCallback(() => {
    dirtyRef.current = { overview: true, progression: true, fingers: true, wordbanks: true };
    if (statsDebounceTimerRef.current !== null) return;
    const delayMs = tabRef.current === 'practice' ? 1500 : 350;
    statsDebounceTimerRef.current = window.setTimeout(() => {
      statsDebounceTimerRef.current = null;
      setStatsVersion((v) => v + 1);
      const currentTab = tabRef.current;
      if (currentTab === 'overview' || currentTab === 'practice') {
        void loadOverview(overviewRangeRef.current);
        void loadProgression();
      } else if (currentTab === 'progression' || currentTab === 'achievements' || currentTab === 'shop') {
        void loadProgression();
      } else if (currentTab === 'fingers') {
        void loadFingerStats(fingerRangeRef.current);
      } else if (currentTab === 'wordbanks') {
        void loadWordbanks();
      }
      if (syncStatusRef.current?.config.enabled) {
        void loadSyncStatus();
      }
    }, delayMs);
  }, [loadOverview, loadProgression, loadFingerStats, loadWordbanks, loadSyncStatus]);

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
      const previous = settingsRef.current;
      setSettings(next);
      try {
        const saved = await api.updateSettings(next);
        setSettings(saved);
        dirtyRef.current.overview = true;
        dirtyRef.current.progression = true;
        if (tabRef.current === 'overview' || overview !== null) {
          void loadOverview(overviewRangeRef.current);
          void loadProgression();
        }
      } catch (err) {
        setSettings(previous);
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

  const handleCleared = useCallback(async () => {
    clearStoredAutoCoach();
    seenUnlockedAchRef.current = null;
    for (const timer of achToastTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    achToastTimersRef.current.clear();
    setAchToasts([]);
    dirtyRef.current = { overview: true, progression: true, fingers: true, wordbanks: true };
    setFingerStats(null);
    setWordbanks(null);
    setPracticeEpoch((e) => e + 1);
    setStatsVersion((v) => v + 1);
    await Promise.all([loadOverview(overviewRangeRef.current), loadProgression(), loadSyncStatus()]);
  }, [loadOverview, loadProgression, loadSyncStatus]);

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

  return (
    <div className="app-shell">
      <Navigation
        active={tab}
        onSelect={setTab}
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
            {themeError}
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
                  onNavigate={setTab}
                  onNavigateOverview={() => setTab('overview')}
                  theme={resolvedTheme}
                  initialBankId={practiceLaunch.bankId}
                  initialBankRequestKey={practiceLaunch.key}
                  onConsumeInitialBank={handleConsumeInitialBank}
                  active={tab === 'practice'}
                  equipped={equipped}
                  rewards={progression?.rewards}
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
                {(tab === 'achievements' || tab === 'shop') && progressionToast && (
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
                    onRetry={() => void loadProgression()}
                    onClaimCheckin={() => void handleClaimCheckin()}
                    onClaimReward={(key) => void handleClaimReward(key)}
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
                    onRetry={() => void loadProgression()}
                    onClaimReward={handleClaimReward}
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

      <AchievementUnlockToast items={achToasts} onInspect={() => setTab('achievements')} />
    </div>
  );
}
