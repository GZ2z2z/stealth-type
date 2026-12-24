import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  AppSettings,
  FingerKeyStats,
  LineDetailRow,
  OverviewStats,
  SessionSummaryRow,
  TypingEventPayload,
  WordbankData,
  WordbankMeta,
  WordbankOverview
} from './types';
import { DEFAULT_SETTINGS, sanitizeLocalEvents, sanitizeSettings } from './utils/dashboard';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const DESKTOP_ONLY_ERROR = '仅在 StealthType 桌面端可用';

let previewModulePromise: Promise<typeof import('./previewData')> | null = null;
function loadPreviewModule(): Promise<typeof import('./previewData')> {
  if (!previewModulePromise) {
    previewModulePromise = import('./previewData');
  }
  return previewModulePromise;
}

export const api = {
  getOverview: async (rangeDays: number): Promise<OverviewStats> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewOverview(rangeDays);
    }
    return invoke<OverviewStats>('get_overview', { rangeDays });
  },
  getFingerKeyStats: async (rangeDays: number | null): Promise<FingerKeyStats> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewFingerKeyStats();
    }
    return invoke<FingerKeyStats>('get_finger_key_stats', { rangeDays });
  },
  getWordbankStats: async (): Promise<WordbankOverview> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewWordbankOverview();
    }
    return invoke<WordbankOverview>('get_wordbank_stats');
  },
  getSessions: async (limit = 50, offset = 0): Promise<SessionSummaryRow[]> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewSessions();
    }
    return invoke<SessionSummaryRow[]>('get_sessions', { limit, offset });
  },
  getSessionDetail: async (sessionId: string): Promise<LineDetailRow[]> => {
    if (!isTauriEnv()) {
      return [];
    }
    return invoke<LineDetailRow[]>('get_session_detail', { sessionId });
  },
  getSettings: async (): Promise<AppSettings> => {
    if (!isTauriEnv()) {
      return { ...DEFAULT_SETTINGS };
    }
    const raw = await invoke<AppSettings>('get_settings');
    return sanitizeSettings(raw, DEFAULT_SETTINGS);
  },
  updateSettings: async (settings: AppSettings): Promise<AppSettings> => {
    const clean = sanitizeSettings(settings, DEFAULT_SETTINGS);
    if (!isTauriEnv()) {
      return clean;
    }
    const saved = await invoke<AppSettings>('update_settings', { settings: clean });
    return sanitizeSettings(saved, clean);
  },
  openDataDir: async (): Promise<void> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<void>('open_data_dir');
  },
  getDataDirPath: async (): Promise<string> => {
    if (!isTauriEnv()) {
      return '';
    }
    return invoke<string>('get_data_dir_path');
  },
  exportData: async (format: 'csv' | 'json'): Promise<string> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<string>('export_data', { format });
  },
  backupDb: async (): Promise<string> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<string>('backup_db');
  },
  clearHistory: async (): Promise<number> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<number>('clear_history');
  },
  listWordbanks: async (): Promise<WordbankMeta[]> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewWordbankMetas();
    }
    return invoke<WordbankMeta[]>('list_wordbanks');
  },
  getWordbankItems: async (bankId: string): Promise<WordbankData> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewWordbankData(bankId);
    }
    return invoke<WordbankData>('get_wordbank_items', { bankId });
  },
  ingestLocalEvents: async (events: ReadonlyArray<TypingEventPayload>): Promise<void> => {
    if (!isTauriEnv() || events.length === 0) {
      return;
    }
    // Omit local default epoch so Rust backend stamps the active reset_epoch.
    const sanitized = sanitizeLocalEvents(events);
    return invoke<void>('ingest_local_events', { events: sanitized });
  },
  onStatsUpdated: (cb: () => void): Promise<() => void> => {
    if (!isTauriEnv()) {
      return Promise.resolve(() => {});
    }
    return listen('stats-updated', () => cb());
  }
};
