import { getVersion } from '@tauri-apps/api/app';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { Update } from '@tauri-apps/plugin-updater';
import type {
  AdaptiveCoachPlan,
  AppSettings,
  ClaimResult,
  FingerKeyStats,
  LineDetailRow,
  OverviewStats,
  ProgressionOverview,
  RankExamResult,
  RankExamSession,
  RankExamSubmission,
  RankTierId,
  SessionSummaryRow,
  SshTunnelConfig,
  SshTunnelStatus,
  SyncConfig,
  SyncRunResult,
  SyncStatus,
  SyncTestResult,
  TypingEventPayload,
  WordbankData,
  WordbankMeta,
  WordbankOverview
} from './types';
import {
  DEFAULT_SETTINGS,
  sanitizeLocalEvents,
  sanitizeSettings,
  sanitizeSyncConfig
} from './utils/dashboard';

export function isTauriEnv(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

const DESKTOP_ONLY_ERROR = '仅在 StealthType 桌面端可用';

let previewModulePromise: Promise<typeof import('./previewData')> | null = null;
function loadPreviewModule(): Promise<typeof import('./previewData')> {
  if (!previewModulePromise) {
    previewModulePromise = import('./previewData').catch((err) => {
      previewModulePromise = null;
      throw err;
    });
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
  getSessions: async (
    limit = 50,
    offset = 0,
    source?: 'desktop' | 'vscode',
    bankId?: string
  ): Promise<SessionSummaryRow[]> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewSessions(limit, offset, source, bankId);
    }
    const payload: {
      limit: number;
      offset: number;
      source?: 'desktop' | 'vscode';
      bankId?: string;
    } = { limit, offset };
    if (source) payload.source = source;
    if (bankId) payload.bankId = bankId;
    return invoke<SessionSummaryRow[]>('get_sessions', payload);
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
  getAdaptiveCoachPlan: async (): Promise<AdaptiveCoachPlan> => {
    if (!isTauriEnv()) {
      return {
        isColdStart: false,
        sampledKeystrokes: 48920,
        globalP50Ms: 144,
        weakFingers: ['右5', '右4'],
        slowKeys: ["'", '[', '=', 'p'],
        topConfusion: { expected: 'o', actual: 'p', count: 14 },
        diagnosisBullets: [
          '最需关照手指：右5（中位延迟 246 ms，基线 144 ms）',
          '最高频易混键位：「o → p」近期误触 14 次',
          "相对最慢按键：' / [ / = / p"
        ],
        stages: [
          {
            id: 'adaptive-warmup',
            label: '热身 · 弱指激活',
            bankId: 'pinky-symbols',
            targetLines: 2,
            tip: "先唤醒右小指 [] \\ / ' ; - =",
            reason: '预览模拟数据'
          },
          {
            id: 'adaptive-blast',
            label: '靶向弱项爆破',
            bankId: 'weak-drill',
            targetLines: 5,
            tip: '重点纠正「o → p」误触与慢连击',
            reason: '五维综合打分'
          },
          {
            id: 'adaptive-transfer',
            label: '实战 · 中英混排',
            bankId: 'mixed-all',
            targetLines: 3,
            tip: '把刚矫正的肌肉记忆迁入真实语境',
            reason: '综合巩固'
          }
        ]
      };
    }
    return invoke<AdaptiveCoachPlan>('get_adaptive_coach_plan');
  },
  getConfusionDrill: async (expected: string, actual: string, lines = 14): Promise<WordbankData> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewWordbankData('weak-drill');
    }
    return invoke<WordbankData>('get_confusion_drill', { expected, actual, lines });
  },
  importCustomWordbank: async (
    name: string,
    content: string,
    mode: 'en' | 'zh' | 'mixed'
  ): Promise<WordbankMeta> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<WordbankMeta>('import_custom_wordbank', { name, content, mode });
  },
  ingestLocalEvents: async (events: ReadonlyArray<TypingEventPayload>): Promise<void> => {
    if (!isTauriEnv() || events.length === 0) {
      return;
    }
    const sanitized = sanitizeLocalEvents(events);
    if (sanitized.length === 0) {
      return;
    }
    return invoke<void>('ingest_local_events', { events: sanitized });
  },
  // v0.6.0 Gamification / Progression IPC
  getProgression: async (): Promise<ProgressionOverview> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewProgression();
    }
    return invoke<ProgressionOverview>('get_progression');
  },
  claimDailyCheckin: async (): Promise<ClaimResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.claimPreviewDailyCheckin();
    }
    return invoke<ClaimResult>('claim_daily_checkin');
  },
  claimReward: async (claimKey: string): Promise<ClaimResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.claimPreviewReward(claimKey);
    }
    return invoke<ClaimResult>('claim_reward', { claimKey });
  },
  claimAchievementStages: async (familyId: string): Promise<ClaimResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.claimPreviewAchievementStages(familyId);
    }
    return invoke<ClaimResult>('claim_achievement_stages', { familyId });
  },
  claimAllRewards: async (scope: 'achievements' | 'growth' | 'all'): Promise<ClaimResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.claimPreviewAllRewards(scope);
    }
    return invoke<ClaimResult>('claim_all_rewards', { scope });
  },
  purchaseRewardItem: async (itemId: string): Promise<ProgressionOverview> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.purchasePreviewRewardItem(itemId);
    }
    return invoke<ProgressionOverview>('purchase_reward_item', { itemId });
  },
  equipRewardItem: async (itemId: string): Promise<ProgressionOverview> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.equipPreviewRewardItem(itemId);
    }
    return invoke<ProgressionOverview>('equip_reward_item', { itemId });
  },
  getRankExam: async (targetTierId: RankTierId | string): Promise<RankExamSession> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewRankExam(targetTierId);
    }
    return invoke<RankExamSession>('get_rank_exam', { targetTierId });
  },
  submitRankExam: async (submission: RankExamSubmission): Promise<RankExamResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.submitPreviewRankExam(submission);
    }
    return invoke<RankExamResult>('submit_rank_exam', { submission });
  },
  // v0.6.0 Remote Cloud Sync IPC
  getSyncStatus: async (): Promise<SyncStatus> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.getPreviewSyncStatus();
    }
    return invoke<SyncStatus>('get_sync_status');
  },
  updateSyncConfig: async (config: SyncConfig): Promise<SyncStatus> => {
    const clean = sanitizeSyncConfig(config);
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.updatePreviewSyncConfig(clean);
    }
    return invoke<SyncStatus>('update_sync_config', { config: clean });
  },
  testSyncConnection: async (serverUrl: string, token: string): Promise<SyncTestResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.testPreviewSyncConnection(serverUrl, token);
    }
    return invoke<SyncTestResult>('test_sync_connection', {
      serverUrl: serverUrl.trim(),
      token: token.trim()
    });
  },
  syncNow: async (): Promise<SyncRunResult> => {
    if (!isTauriEnv()) {
      const mod = await loadPreviewModule();
      return mod.runPreviewSyncNow();
    }
    return invoke<SyncRunResult>('sync_now');
  },
  getSshTunnelStatus: async (): Promise<SshTunnelStatus> => {
    if (!isTauriEnv()) {
      return {
        config: {
          enabled: false,
          host: '',
          sshPort: 22,
          username: '',
          identityFile: '',
          localPort: 37890,
          remoteHost: '127.0.0.1',
          remotePort: 37890,
          strictHostKey: true
        },
        state: 'disabled',
        pid: null,
        reconnectCount: 0,
        lastError: null,
        sshBinary: null,
        message: '仅在桌面端支持内置 SSH 隧道'
      };
    }
    return invoke<SshTunnelStatus>('get_ssh_tunnel_status');
  },
  updateSshTunnelConfig: async (config: SshTunnelConfig): Promise<SshTunnelStatus> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    return invoke<SshTunnelStatus>('update_ssh_tunnel_config', { config });
  },
  getAppVersion: async (): Promise<string> => {
    if (!isTauriEnv()) {
      return '';
    }
    return getVersion();
  },
  checkForAppUpdate: async (): Promise<Update | null> => {
    if (!isTauriEnv()) {
      throw new Error(DESKTOP_ONLY_ERROR);
    }
    const { check } = await import('@tauri-apps/plugin-updater');
    return check({ timeout: 15_000 });
  },
  onStatsUpdated: (cb: () => void): Promise<() => void> => {
    if (!isTauriEnv()) {
      return Promise.resolve(() => {});
    }
    return listen('stats-updated', () => cb());
  }
};
