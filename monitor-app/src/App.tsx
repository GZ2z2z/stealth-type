import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { api, isTauriEnv } from './api';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Navigation } from './components/Navigation';
import type {
  AppSettings,
  FingerKeyStats,
  NavTab,
  OverviewStats,
  SpeedUnit,
  WordbankOverview
} from './types';
import {
  DEFAULT_SETTINGS,
  SPEED_UNIT_EVENT,
  clearStoredAutoCoach,
  readStoredSpeedUnit,
  resolveTheme,
  writeCachedResolvedTheme,
  writeStoredSpeedUnit
} from './utils/dashboard';

const PracticeView = lazy(() => import('./views/PracticeView').then((m) => ({ default: m.PracticeView })));
const OverviewView = lazy(() => import('./views/OverviewView').then((m) => ({ default: m.OverviewView })));
const FingersKeysView = lazy(() =>
  import('./views/FingersKeysView').then((m) => ({ default: m.FingersKeysView }))
);
const WordbanksView = lazy(() => import('./views/WordbanksView').then((m) => ({ default: m.WordbanksView })));
const HistoryView = lazy(() => import('./views/HistoryView').then((m) => ({ default: m.HistoryView })));
const SettingsView = lazy(() => import('./views/SettingsView').then((m) => ({ default: m.SettingsView })));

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
    // Defer the practice engine until first use, then preserve it across tab changes.
    if (tab === 'practice') setPracticeMounted(true);
  }, [tab]);
  const [overviewRange, setOverviewRange] = useState<number>(30);
  const [fingerRange, setFingerRange] = useState<number | null>(30);
  const [statsVersion, setStatsVersion] = useState(0);
  const [practiceEpoch, setPracticeEpoch] = useState(0);
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>(() => readStoredSpeedUnit());

  const [practiceLaunch, setPracticeLaunch] = useState<{ bankId: string | null; key: number }>({
    bankId: null,
    key: 0
  });

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [overviewLoading, setOverviewLoading] = useState(false);
  const [overviewError, setOverviewError] = useState<string | null>(null);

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

  const dirtyRef = useRef({ overview: true, fingers: true, wordbanks: true });
  const overviewReqRef = useRef(0);
  const fingerReqRef = useRef(0);
  const wordbankReqRef = useRef(0);
  const statsDebounceTimerRef = useRef<number | null>(null);

  const isPreview = !isTauriEnv();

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

  // Re-sync speed unit when returning from PracticeView to analytics
  useEffect(() => {
    if (tab === 'overview') {
      setSpeedUnit(readStoredSpeedUnit());
    }
  }, [tab]);

  const handleSpeedUnitChange = useCallback((next: SpeedUnit) => {
    setSpeedUnit(next);
    writeStoredSpeedUnit(next);
  }, []);

  // Load settings and data directory once on mount
  useEffect(() => {
    let cancelled = false;
    void Promise.all([api.getSettings(), api.getDataDirPath()])
      .then(([cfg, dir]) => {
        if (!cancelled) {
          setSettings(cfg);
          setDataDir(dir);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const loadOverview = useCallback(async (rangeDays: number) => {
    const reqId = ++overviewReqRef.current;
    setOverviewLoading(true);
    try {
      const ov = await api.getOverview(rangeDays);
      if (reqId !== overviewReqRef.current) {
        return;
      }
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

  const loadFingerStats = useCallback(async (rangeDays: number | null) => {
    const reqId = ++fingerReqRef.current;
    setFingerLoading(true);
    try {
      const fk = await api.getFingerKeyStats(rangeDays);
      if (reqId !== fingerReqRef.current) {
        return;
      }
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
      if (reqId !== wordbankReqRef.current) {
        return;
      }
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

  // Load overview on initial boot & whenever overviewRange changes
  useEffect(() => {
    dirtyRef.current.overview = true;
    void loadOverview(overviewRange);
  }, [overviewRange, loadOverview]);

  // Load finger stats only when fingerRange changes while on fingers tab (or mark dirty otherwise)
  useEffect(() => {
    dirtyRef.current.fingers = true;
    if (tabRef.current === 'fingers') {
      void loadFingerStats(fingerRange);
    }
  }, [fingerRange, loadFingerStats]);

  // Lazy-refresh dirty domain when user switches to an analytics tab
  useEffect(() => {
    if (tab === 'overview' && dirtyRef.current.overview && overview !== null) {
      void loadOverview(overviewRangeRef.current);
    } else if (tab === 'fingers' && (dirtyRef.current.fingers || fingerStats === null)) {
      void loadFingerStats(fingerRangeRef.current);
    } else if (tab === 'wordbanks' && (dirtyRef.current.wordbanks || wordbanks === null)) {
      void loadWordbanks();
    }
  }, [tab, overview, fingerStats, wordbanks, loadOverview, loadFingerStats, loadWordbanks]);

  // Refresh active view when Tauri emits stats-updated (debounced; non-active tabs deferred)
  const scheduleStatsRefresh = useCallback(() => {
    dirtyRef.current.overview = true;
    dirtyRef.current.fingers = true;
    dirtyRef.current.wordbanks = true;

    if (statsDebounceTimerRef.current !== null) {
      return;
    }
    // Use gentler refresh cadence while actively typing in Practice to minimize DB lock contention
    const delayMs = tabRef.current === 'practice' ? 1500 : 350;
    statsDebounceTimerRef.current = window.setTimeout(() => {
      statsDebounceTimerRef.current = null;
      setStatsVersion((v) => v + 1);
      const currentTab = tabRef.current;
      if (currentTab === 'overview' || currentTab === 'practice') {
        void loadOverview(overviewRangeRef.current);
      } else if (currentTab === 'fingers') {
        void loadFingerStats(fingerRangeRef.current);
      } else if (currentTab === 'wordbanks') {
        void loadWordbanks();
      }
    }, delayMs);
  }, [loadOverview, loadFingerStats, loadWordbanks]);

  const scheduleStatsRefreshRef = useRef(scheduleStatsRefresh);
  scheduleStatsRefreshRef.current = scheduleStatsRefresh;

  // Subscribe once on mount with StrictMode unmount guard and rejection safety
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void api
      .onStatsUpdated(() => {
        scheduleStatsRefreshRef.current();
      })
      .then((fn) => {
        if (cancelled) {
          fn();
        } else {
          unlisten = fn;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (statsDebounceTimerRef.current !== null) {
        window.clearTimeout(statsDebounceTimerRef.current);
        statsDebounceTimerRef.current = null;
      }
      if (unlisten) {
        unlisten();
      }
    };
  }, []);

  // Auto-clear stale "练习中" badge once 60s idle window elapses (zero idle polling otherwise)
  useEffect(() => {
    const activeSess = overview?.activeSession;
    if (!activeSess) {
      return;
    }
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
        if (tabRef.current === 'overview' || overview !== null) {
          void loadOverview(overviewRangeRef.current);
        }
      } catch (err) {
        setSettings(previous);
        throw err;
      }
    },
    [loadOverview, overview]
  );

  const handleCleared = useCallback(async () => {
    clearStoredAutoCoach();
    dirtyRef.current = { overview: true, fingers: true, wordbanks: true };
    setFingerStats(null);
    setWordbanks(null);
    setPracticeEpoch((e) => e + 1);
    setStatsVersion((v) => v + 1);
    await loadOverview(overviewRangeRef.current);
  }, [loadOverview]);

  const launchPractice = useCallback((bankId?: string) => {
    setPracticeLaunch((prev) => ({
      bankId: bankId ?? null,
      key: prev.key + 1
    }));
    setTab('practice');
  }, []);

  const handleConsumeInitialBank = useCallback(() => {
    setPracticeLaunch((prev) => (prev.bankId === null ? prev : { ...prev, bankId: null }));
  }, []);

  return (
    <div className="app-shell">
      <Navigation
        active={tab}
        onSelect={setTab}
        theme={resolvedTheme}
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
              <div className="page-in" key={tab}>
                {tab === 'overview' && (
                  <OverviewView
                    data={overview}
                    loading={overviewLoading}
                    error={overviewError}
                    rangeDays={overviewRange}
                    speedUnit={speedUnit}
                    onSpeedUnitChange={handleSpeedUnitChange}
                    onRangeChange={setOverviewRange}
                    onRetry={() => void loadOverview(overviewRange)}
                    onStartPractice={launchPractice}
                    onSettings={() => setTab('settings')}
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
                    dataDir={dataDir}
                    isPreview={isPreview}
                    onUpdate={handleUpdateSettings}
                    onCleared={handleCleared}
                  />
                )}
              </div>
            </Suspense>
          </ErrorBoundary>
        )}
      </main>
    </div>
  );
}
