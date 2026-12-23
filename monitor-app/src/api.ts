import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type {
  AppSettings,
  FingerKeyStats,
  LineDetailRow,
  OverviewStats,
  SessionSummaryRow,
  WordbankOverview
} from './types';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

export const api = {
  getOverview: (rangeDays: number) =>
    invoke<OverviewStats>('get_overview', { rangeDays }),
  getFingerKeyStats: (rangeDays: number | null) =>
    invoke<FingerKeyStats>('get_finger_key_stats', { rangeDays }),
  getWordbankStats: () =>
    invoke<WordbankOverview>('get_wordbank_stats'),
  getSessions: (limit = 100, offset = 0) =>
    invoke<SessionSummaryRow[]>('get_sessions', { limit, offset }),
  getSessionDetail: (sessionId: string) =>
    invoke<LineDetailRow[]>('get_session_detail', { sessionId }),
  getSettings: () =>
    invoke<AppSettings>('get_settings'),
  updateSettings: (settings: AppSettings) =>
    invoke<AppSettings>('update_settings', { settings }),
  openDataDir: () =>
    invoke<void>('open_data_dir'),
  getDataDirPath: () =>
    invoke<string>('get_data_dir_path'),
  exportData: (format: 'csv' | 'json') =>
    invoke<string>('export_data', { format }),
  backupDb: () =>
    invoke<string>('backup_db'),
  clearHistory: () =>
    invoke<number>('clear_history'),
  onStatsUpdated: (cb: () => void) => {
    if (!isTauriEnv()) {
      return Promise.resolve(() => {});
    }
    return listen('stats-updated', () => cb());
  }
};
