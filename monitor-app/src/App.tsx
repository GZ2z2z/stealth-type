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

  const [overview, setOverview] = useState<OverviewStats | null>(null);
  const [fingerStats, setFingerStats] = useState<FingerKeyStats | null>(null);
  const [wordbanks, setWordbanks] = useState<WordbankOverview | null>(null);
  const [sessions, setSessions] = useState<SessionSummaryRow[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [dataDir, setDataDir] = useState('');

  // Apply system / light / dark theme cleanly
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

  const loadAll = useCallback(async () => {
    if (!isTauriEnv()) {
      return;
    }
    const [ov, fk, wb, sess, cfg, dir] = await Promise.all([
      api.getOverview(overviewRange),
      api.getFingerKeyStats(fingerRange),
      api.getWordbankStats(),
      api.getSessions(100, 0),
      api.getSettings(),
      api.getDataDirPath()
    ]);
    setOverview(ov);
    setFingerStats(fk);
    setWordbanks(wb);
    setSessions(sess);
    setSettings(cfg);
    setDataDir(dir);
  }, [overviewRange, fingerRange]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    void api.onStatsUpdated(() => {
      void loadAll();
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      if (unlisten) unlisten();
    };
  }, [loadAll]);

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
        {tab === 'history' && <HistoryView sessions={sessions} />}
        {tab === 'settings' && (
          <SettingsView
            settings={settings}
            dataDir={dataDir}
            onUpdate={handleUpdateSettings}
            onCleared={loadAll}
          />
        )}
      </main>
    </div>
  );
}
