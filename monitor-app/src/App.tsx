import { useCallback, useEffect, useState } from 'react';
import { api, isTauriEnv } from './api';
import { Sidebar } from './components/Sidebar';
import type {
  AppSettings,
  FingerKeyStats,
  NavTab,
  OverviewStats,
  SessionSummaryRow,
  WordbankOverview
} from './types';
import { FingersKeysView } from './views/FingersKeysView';
import { HistoryView } from './views/HistoryView';
import { OverviewView } from './views/OverviewView';
import { SettingsView } from './views/SettingsView';
import { WordbanksView } from './views/WordbanksView';

const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  dailyGoalChars: 1500,
  dailyGoalMinutes: 15,
  closeToTray: true,
  autostart: false
};

export function App() {
  const [tab, setTab] = useState<NavTab>('overview');
  const [overviewRange, setOverviewRange] = useState<number>(30);
  const [fingerRange, setFingerRange] = useState<number | null>(30);
  const [statsVersion, setStatsVersion] = useState(0);

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [fingerStats, setFingerStats] = useState<FingerKeyStats | null>(null);
  const [wordbanks, setWordbanks] = useState<WordbankOverview | null>(null);
  const [sessions, setSessions] = useState<SessionSummaryRow[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [dataDir, setDataDir] = useState('');

  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = settings.theme === 'system' ? (mq.matches ? 'dark' : 'light') : settings.theme;
      document.documentElement.setAttribute('data-theme', resolved);
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Load settings and data directory once (avoid hitting Windows Registry on every keystroke flush)
  useEffect(() => {
    if (!isTauriEnv()) {
      return;
    }
    void Promise.all([api.getSettings(), api.getDataDirPath()])
      .then(([cfg, dir]) => {
        setSettings(cfg);
        setDataDir(dir);
      })
      .catch(() => {});
  }, []);

  const loadStats = useCallback(async () => {
    if (!isTauriEnv()) {
      return;
    }
    try {
      const [ov, fk, wb, sess] = await Promise.all([
        api.getOverview(overviewRange),
        api.getFingerKeyStats(fingerRange),
        api.getWordbankStats(),
        api.getSessions(100, 0)
      ]);
      setOverview(ov);
      setFingerStats(fk);
      setWordbanks(wb);
      setSessions(sess);
      setStatsVersion((v) => v + 1);
    } catch {
      // Keep previous snapshot visible if a transient read error occurs
    }
  }, [overviewRange, fingerRange]);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  // Guard async unlisten so StrictMode remounts never leak duplicate listeners
  useEffect(() => {
    let cancelled = false;
    let unlisten: (() => void) | undefined;
    void api.onStatsUpdated(() => {
      void loadStats();
    }).then((fn) => {
      if (cancelled) {
        fn();
      } else {
        unlisten = fn;
      }
    });
    return () => {
      cancelled = true;
      if (unlisten) {
        unlisten();
      }
    };
  }, [loadStats]);

  const handleUpdateSettings = async (next: AppSettings) => {
    setSettings(next);
    if (isTauriEnv()) {
      const saved = await api.updateSettings(next);
      setSettings(saved);
      const ov = await api.getOverview(overviewRange);
      setOverview(ov);
    }
  };

  return (
    <div className="app-shell">
      <Sidebar
        active={tab}
        onSelect={setTab}
        totalKeystrokes={overview?.totalKeystrokes ?? 0}
        streakDays={overview?.streakDays ?? 0}
      />

      <main className="main-scroll">
        {tab === 'overview' && (
          <OverviewView
            data={overview}
            rangeDays={overviewRange}
            onRangeChange={setOverviewRange}
          />
        )}
        {tab === 'fingers' && (
          <FingersKeysView
            data={fingerStats}
            rangeDays={fingerRange}
            onRangeChange={setFingerRange}
          />
        )}
        {tab === 'wordbanks' && <WordbanksView data={wordbanks} />}
        {tab === 'history' && <HistoryView sessions={sessions} statsVersion={statsVersion} />}
        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            dataDir={dataDir}
            onUpdate={handleUpdateSettings}
            onCleared={loadStats}
          />
        )}
      </main>
    </div>
  );
}
