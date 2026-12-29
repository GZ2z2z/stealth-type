import { VisualControls } from '../components/VisualControls';
import { SoundMixer } from '../components/SoundMixer';
import {
  ArrowUpCircle,
  Check,
  Cloud,
  CloudOff,
  Copy,
  Database,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Laptop,
  PlugZap,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Terminal,
  Trash2
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import type {
  AppSettings,
  SshTunnelConfig,
  SshTunnelStatus,
  SyncConfig,
  SyncStatus,
  SyncTestResult
} from '../types';
import {
  DAILY_GOAL_CHARS_MAX,
  DAILY_GOAL_CHARS_MIN,
  DAILY_GOAL_MINUTES_MAX,
  DAILY_GOAL_MINUTES_MIN,
  DEFAULT_SYNC_CONFIG,
  clampDailyGoalChars,
  clampDailyGoalMinutes,
  formatRelativeTime,
  sanitizeSyncConfig
} from '../utils/dashboard';
import { useDialogFocusTrap } from '../utils/useDialogFocusTrap';
import {
  computeUpdateProgress,
  formatBytes,
  formatUpdateDate,
  type AppUpdateState
} from '../utils/updater';

interface SettingsViewProps {
  settings: AppSettings;
  syncStatus: SyncStatus | null;
  syncing: boolean;
  updateState: AppUpdateState;
  dataDir: string;
  isPreview: boolean;
  onUpdate: (next: AppSettings) => Promise<void>;
  onUpdateSyncConfig: (next: SyncConfig) => Promise<SyncStatus>;
  onSyncNow: () => Promise<void>;
  onCheckUpdate: () => void;
  onInstallUpdate: () => void;
  onCleared: () => Promise<void>;
}

interface NoticeState {
  kind: 'ok' | 'err';
  text: string;
}

type BusyAction =
  | 'save'
  | 'sync-save'
  | 'sync-test'
  | 'ssh-save'
  | 'open-dir'
  | 'export-csv'
  | 'export-json'
  | 'backup'
  | 'clear'
  | null;

const DEFAULT_SSH_CONFIG: SshTunnelConfig = {
  enabled: false,
  host: '',
  sshPort: 22,
  username: '',
  identityFile: '',
  localPort: 37890,
  remoteHost: '127.0.0.1',
  remotePort: 37890,
  strictHostKey: true
};

export function SettingsView({
  settings,
  syncStatus,
  syncing,
  updateState,
  dataDir,
  isPreview,
  onUpdate,
  onUpdateSyncConfig,
  onSyncNow,
  onCheckUpdate,
  onInstallUpdate,
  onCleared
}: SettingsViewProps) {
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [charsDraft, setCharsDraft] = useState(String(settings.dailyGoalChars));
  const [minsDraft, setMinsDraft] = useState(String(settings.dailyGoalMinutes));

  const [syncDraft, setSyncDraft] = useState<SyncConfig>(
    () => syncStatus?.config ?? { ...DEFAULT_SYNC_CONFIG }
  );
  const [showToken, setShowToken] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [testResult, setTestResult] = useState<SyncTestResult | null>(null);
  const [sshStatus, setSshStatus] = useState<SshTunnelStatus | null>(null);
  const [sshDraft, setSshDraft] = useState<SshTunnelConfig>({ ...DEFAULT_SSH_CONFIG });
  const [sshPortDraft, setSshPortDraft] = useState(String(DEFAULT_SSH_CONFIG.sshPort));
  const [localPortDraft, setLocalPortDraft] = useState(String(DEFAULT_SSH_CONFIG.localPort));
  const [remotePortDraft, setRemotePortDraft] = useState(String(DEFAULT_SSH_CONFIG.remotePort));
  const sshSyncedOnceRef = useRef(false);
  const syncDirtyRef = useRef(false);
  const lastSyncedConfigKeyRef = useRef<string>(
    syncStatus?.config ? JSON.stringify(syncStatus.config) : ''
  );

  const charsInputId = useId();
  const minsInputId = useId();
  const serverUrlId = useId();
  const tokenId = useId();
  const deviceNameId = useId();
  const sshHostId = useId();
  const sshPortId = useId();
  const sshUserId = useId();
  const sshKeyId = useId();
  const sshLocalPortId = useId();
  const sshRemoteHostId = useId();
  const sshRemotePortId = useId();

  const timerRef = useRef<number | null>(null);
  const copyTimerRef = useRef<number | null>(null);
  const charsDebounceRef = useRef<number | null>(null);
  const minsDebounceRef = useRef<number | null>(null);
  const confirmDialogRef = useRef<HTMLDivElement | null>(null);
  const cancelClearBtnRef = useRef<HTMLButtonElement | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useDialogFocusTrap(confirmClear, confirmDialogRef, cancelClearBtnRef);

  useEffect(() => {
    if (!confirmClear) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && busy !== 'clear') {
        event.preventDefault();
        event.stopPropagation();
        setConfirmClear(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [confirmClear, busy]);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
      if (charsDebounceRef.current !== null) window.clearTimeout(charsDebounceRef.current);
      if (minsDebounceRef.current !== null) window.clearTimeout(minsDebounceRef.current);
    };
  }, []);

  useEffect(() => {
    setCharsDraft(String(settings.dailyGoalChars));
  }, [settings.dailyGoalChars]);

  useEffect(() => {
    setMinsDraft(String(settings.dailyGoalMinutes));
  }, [settings.dailyGoalMinutes]);

  useEffect(() => {
    if (!syncStatus?.config) return;
    const nextKey = JSON.stringify(syncStatus.config);
    if (!syncDirtyRef.current && nextKey !== lastSyncedConfigKeyRef.current) {
      lastSyncedConfigKeyRef.current = nextKey;
      setSyncDraft(syncStatus.config);
    }
  }, [syncStatus?.config]);

  const parsePortDraft = (raw: string, fallback: number): number => {
    const parsed = Number.parseInt(raw.trim(), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(65535, Math.max(1, Math.round(parsed)));
  };

  useEffect(() => {
    if (isPreview) return;
    let cancelled = false;
    let inFlight = false;
    const poll = () => {
      if (document.hidden || inFlight) return;
      inFlight = true;
      void api
        .getSshTunnelStatus()
        .then((st) => {
          if (cancelled) return;
          setSshStatus(prev => JSON.stringify(prev) === JSON.stringify(st) ? prev : st);
          if (!sshSyncedOnceRef.current) {
            sshSyncedOnceRef.current = true;
            setSshDraft(st.config);
            setSshPortDraft(String(st.config.sshPort));
            setLocalPortDraft(String(st.config.localPort));
            setRemotePortDraft(String(st.config.remotePort));
          }
        })
        .catch(() => undefined)
        .finally(() => {
          inFlight = false;
        });
    };
    poll();
    const timer = window.setInterval(poll, 2500);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [isPreview]);

  const saveSshDraft = async (next: SshTunnelConfig, silent = false) => {
    setBusy('ssh-save');
    try {
      const normalized: SshTunnelConfig = {
        ...next,
        host: next.host.trim(),
        username: next.username.trim(),
        identityFile: next.identityFile.trim(),
        remoteHost: next.remoteHost.trim() || '127.0.0.1',
        sshPort: parsePortDraft(sshPortDraft, 22),
        localPort: parsePortDraft(localPortDraft, 37890),
        remotePort: parsePortDraft(remotePortDraft, 37890)
      };
      setSshPortDraft(String(normalized.sshPort));
      setLocalPortDraft(String(normalized.localPort));
      setRemotePortDraft(String(normalized.remotePort));
      const st = await api.updateSshTunnelConfig(normalized);
      setSshStatus(st);
      setSshDraft(st.config);
      setSshPortDraft(String(st.config.sshPort));
      setLocalPortDraft(String(st.config.localPort));
      setRemotePortDraft(String(st.config.remotePort));
      if (!silent) {
        flash('ok', st.config.enabled ? '内置 SSH 隧道已保存并启动' : '内置 SSH 隧道已保存并停止');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `保存 SSH 隧道配置失败：${msg}`);
    } finally {
      setBusy((curr) => (curr === 'ssh-save' ? null : curr));
    }
  };

  const flash = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setNotice(null);
      timerRef.current = null;
    }, 4500);
  };

  const applySettingUpdate = async (next: AppSettings, errorPrefix = '保存设置失败') => {
    setBusy('save');
    try {
      await onUpdate(next);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `${errorPrefix}：${msg}`);
    } finally {
      setBusy((curr) => (curr === 'save' ? null : curr));
    }
  };

  const commitCharsDraft = (raw: string) => {
    if (charsDebounceRef.current !== null) {
      window.clearTimeout(charsDebounceRef.current);
      charsDebounceRef.current = null;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setCharsDraft(String(settingsRef.current.dailyGoalChars));
      return;
    }
    const clamped = clampDailyGoalChars(parsed);
    setCharsDraft(String(clamped));
    if (clamped !== settingsRef.current.dailyGoalChars) {
      void applySettingUpdate({ ...settingsRef.current, dailyGoalChars: clamped });
    }
  };

  const commitMinsDraft = (raw: string) => {
    if (minsDebounceRef.current !== null) {
      window.clearTimeout(minsDebounceRef.current);
      minsDebounceRef.current = null;
    }
    const parsed = Number.parseInt(raw, 10);
    if (!Number.isFinite(parsed)) {
      setMinsDraft(String(settingsRef.current.dailyGoalMinutes));
      return;
    }
    const clamped = clampDailyGoalMinutes(parsed);
    setMinsDraft(String(clamped));
    if (clamped !== settingsRef.current.dailyGoalMinutes) {
      void applySettingUpdate({ ...settingsRef.current, dailyGoalMinutes: clamped });
    }
  };

  const saveSyncDraft = async (nextDraft: SyncConfig, silent = false) => {
    setBusy('sync-save');
    try {
      const saved = await onUpdateSyncConfig(sanitizeSyncConfig(nextDraft));
      syncDirtyRef.current = false;
      lastSyncedConfigKeyRef.current = JSON.stringify(saved.config);
      setSyncDraft(saved.config);
      if (!silent) {
        flash('ok', '远程云端同步配置已保存');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `保存同步配置失败：${msg}`);
    } finally {
      setBusy((curr) => (curr === 'sync-save' ? null : curr));
    }
  };

  const handleTestConnection = async () => {
    setBusy('sync-test');
    setTestResult(null);
    try {
      const clean = sanitizeSyncConfig(syncDraft);
      const saved = await onUpdateSyncConfig(clean);
      syncDirtyRef.current = false;
      lastSyncedConfigKeyRef.current = JSON.stringify(saved.config);
      setSyncDraft(saved.config);
      const res = await api.testSyncConnection(clean.serverUrl, clean.token);
      setTestResult(res);
      flash(res.ok && res.authenticated ? 'ok' : 'err', res.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `连接测试失败：${msg}`);
    } finally {
      setBusy(null);
    }
  };

  const handleTriggerSync = async () => {
    try {
      const clean = sanitizeSyncConfig(syncDraft);
      const saved = await onUpdateSyncConfig(clean);
      syncDirtyRef.current = false;
      lastSyncedConfigKeyRef.current = JSON.stringify(saved.config);
      setSyncDraft(saved.config);
      await onSyncNow();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `同步失败：${msg}`);
    }
  };

  const handleCopyToken = async () => {
    if (!syncDraft.token) return;
    try {
      await navigator.clipboard.writeText(syncDraft.token);
      setCopiedToken(true);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null;
        setCopiedToken(false);
      }, 1800);
    } catch {
      flash('err', '复制令牌失败，请手动选中复制');
    }
  };

  const handleOpenDir = async () => {
    setBusy('open-dir');
    try {
      await api.openDataDir();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `无法打开目录：${msg}`);
    } finally {
      setBusy(null);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    setBusy(format === 'csv' ? 'export-csv' : 'export-json');
    try {
      const dest = await api.exportData(format);
      flash('ok', `已导出到 ${dest}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `导出失败：${msg}`);
    } finally {
      setBusy(null);
    }
  };

  const handleBackup = async () => {
    setBusy('backup');
    try {
      const dest = await api.backupDb();
      flash('ok', `已备份到 ${dest}`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `备份失败：${msg}`);
    } finally {
      setBusy(null);
    }
  };

  const handleClear = async () => {
    setBusy('clear');
    try {
      await api.clearHistory();
      setConfirmClear(false);
      await onCleared();
      flash('ok', '已清空全部历史数据并重置计数代际与自动强化进度');
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      flash('err', `清空失败：${msg}`);
    } finally {
      setBusy(null);
    }
  };

  const syncOnline = syncStatus?.state === 'synced' || syncStatus?.state === 'idle';
  const devices = syncStatus?.devices ?? [];
  const updateProgress = computeUpdateProgress(updateState.downloadedBytes, updateState.totalBytes);
  const canInstallUpdate =
    !isPreview &&
    updateState.available !== null &&
    (updateState.phase === 'available' || updateState.phase === 'error');
  const updateBusy =
    updateState.phase === 'checking' ||
    updateState.phase === 'downloading' ||
    updateState.phase === 'installed';
  const releaseDateLabel = formatUpdateDate(updateState.available?.date);

  return (
    <div className="settings-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">云端同步与设置</h1>
          <p className="page-sub">
            通过 OpenSSH 隧道直连 Windows 自建 <code>stealth-type-server.exe</code>，多机增量同步打字与成长档案
          </p>
        </div>
        {notice && (
          <span
            role="status"
            aria-live="polite"
            className={`status-inline ${notice.kind === 'ok' ? 'active' : 'error'}`}
          >
            {notice.text}
          </span>
        )}
      </div>

      {isPreview && (
        <div className="inline-alert" role="note">
          当前处于浏览器预览模式，数据目录、导出、备份与清空仅在 StealthType 桌面端可用；同步控件运行在本地模拟模式。
        </div>
      )}

      <SoundMixer />

      {/* Prominent Remote Cloud Sync Console */}
      <section className="sync-hero-card stagger-1">
        <div className="sync-hero-head">
          <div className="sync-hero-title-group">
            <div className={`sync-orb ${syncDraft.enabled && syncOnline ? 'is-online' : 'is-offline'}`}>
              {syncDraft.enabled && syncOnline ? (
                <Cloud size={20} aria-hidden="true" />
              ) : (
                <CloudOff size={20} aria-hidden="true" />
              )}
              {syncDraft.enabled && syncOnline && <span className="sync-orbit-dot" aria-hidden="true" />}
            </div>
            <div>
              <div className="sync-hero-title-row">
                <h2>云端增量同步总控</h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={syncDraft.enabled}
                  aria-label="启用云端同步"
                  disabled={busy === 'sync-save'}
                  className={`switch ${syncDraft.enabled ? 'on' : ''}`}
                  onClick={() => {
                    const next = { ...syncDraft, enabled: !syncDraft.enabled };
                    setSyncDraft(next);
                    void saveSyncDraft(next, true);
                  }}
                />
              </div>
              <div className="sync-hero-meta tabular">
                {syncDraft.enabled ? (
                  <>
                    <span className={syncStatus?.lastError ? 'text-bad' : 'text-good'}>
                      {syncStatus?.lastError
                        ? `离线：${syncStatus.lastError}`
                        : `状态正常 · 上次同步 ${formatRelativeTime(syncStatus?.lastSyncAt)}`}
                    </span>
                    {syncStatus?.serverVersion && <span>· 服务端 v{syncStatus.serverVersion}</span>}
                    <span>· 离线队列 {syncStatus?.pendingOutbox ?? 0} 条</span>
                  </>
                ) : (
                  <span className="text-muted">未开启 · 打开开关并填入 SSH 隧道地址与 Bearer Token 即可多机同步</span>
                )}
              </div>
            </div>
          </div>

          <div className="sync-hero-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={busy !== null || syncing}
              onClick={() => void handleTestConnection()}
            >
              <PlugZap size={15} aria-hidden="true" />
              {busy === 'sync-test' ? '测试中…' : '测试连接'}
            </button>
            <button
              type="button"
              className="sync-now-btn"
              disabled={busy !== null || syncing || !syncDraft.enabled}
              onClick={() => void handleTriggerSync()}
            >
              <RefreshCw size={15} className={syncing ? 'spin-icon' : ''} aria-hidden="true" />
              {syncing ? '增量同步中…' : '立即增量同步'}
            </button>
          </div>
        </div>

        {testResult && (
          <div className={`sync-test-banner ${testResult.ok && testResult.authenticated ? 'is-ok' : 'is-err'} tabular`}>
            <span>{testResult.message}</span>
            {testResult.ok && (
              <span>
                延迟 {testResult.latencyMs}ms · 服务端 v{testResult.serverVersion ?? '?'} · 已连 {testResult.devicesCount} 台设备 · 云端 {testResult.totalEvents.toLocaleString()} 事件
              </span>
            )}
          </div>
        )}

        <div className="sync-form-grid">
          <div className="sync-field sync-field-wide">
            <label htmlFor={serverUrlId}>服务器地址（SSH 隧道本地端口）</label>
            <input
              id={serverUrlId}
              className="text-input mono"
              type="text"
              value={syncDraft.serverUrl}
              placeholder="http://127.0.0.1:37890"
              onChange={(e) => {
                syncDirtyRef.current = true;
                setSyncDraft((prev) => ({ ...prev, serverUrl: e.target.value }));
              }}
              onBlur={() => {
                if (syncDirtyRef.current) void saveSyncDraft(syncDraft, true);
              }}
            />
            <span className="sync-field-hint">
              推荐复用 OpenSSH 本地转发 <code>ssh -N -L 37890:127.0.0.1:37890 user@host</code>，无需公网端口或域名
            </span>
          </div>

          <div className="sync-field">
            <label htmlFor={tokenId}>鉴权令牌 (Bearer Token)</label>
            <div className="input-with-actions">
              <input
                id={tokenId}
                className="text-input mono"
                type={showToken ? 'text' : 'password'}
                value={syncDraft.token}
                placeholder="来自服务端 data/server-token.txt"
                onChange={(e) => {
                  syncDirtyRef.current = true;
                  setSyncDraft((prev) => ({ ...prev, token: e.target.value }));
                }}
                onBlur={() => {
                  if (syncDirtyRef.current) void saveSyncDraft(syncDraft, true);
                }}
              />
              <button
                type="button"
                className="icon-btn"
                aria-label={showToken ? '隐藏令牌' : '显示令牌'}
                onClick={() => setShowToken((v) => !v)}
              >
                {showToken ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
              <button
                type="button"
                className="icon-btn"
                aria-label="复制令牌"
                disabled={!syncDraft.token}
                onClick={() => void handleCopyToken()}
              >
                {copiedToken ? <Check size={15} /> : <Copy size={15} />}
              </button>
            </div>
          </div>

          <div className="sync-field">
            <label htmlFor={deviceNameId}>本机设备名称</label>
            <input
              id={deviceNameId}
              className="text-input"
              type="text"
              value={syncDraft.deviceName}
              placeholder="公司主力机 · Win11"
              onChange={(e) => {
                syncDirtyRef.current = true;
                setSyncDraft((prev) => ({ ...prev, deviceName: e.target.value }));
              }}
              onBlur={() => {
                if (syncDirtyRef.current) void saveSyncDraft(syncDraft, true);
              }}
            />
          </div>
        </div>

        <div className="sync-policy-row">
          <label className="sync-policy-tile">
            <span>每分钟及练习完成时同步</span>
            <input
              type="checkbox"
              checked={syncDraft.autoSyncOnComplete}
              onChange={(e) => {
                const next = { ...syncDraft, autoSyncOnComplete: e.target.checked };
                setSyncDraft(next);
                void saveSyncDraft(next, true);
              }}
            />
          </label>
          <label className="sync-policy-tile">
            <span>应用启动时自动同步</span>
            <input
              type="checkbox"
              checked={syncDraft.autoSyncOnStartup}
              onChange={(e) => {
                const next = { ...syncDraft, autoSyncOnStartup: e.target.checked };
                setSyncDraft(next);
                void saveSyncDraft(next, true);
              }}
            />
          </label>
          <div className="sync-policy-tile is-readonly tabular">
            <span>离线队列自动缓存（断网不丢数据）</span>
            <strong className="text-good">待上传 {syncStatus?.pendingOutbox ?? 0}</strong>
          </div>
        </div>

        <div className="sync-devices-box">
          <div className="sync-devices-head">
            <span>已连接多端设备 ({devices.length})</span>
            <button
              type="button"
              className="btn-secondary is-compact"
              disabled={busy === 'sync-save'}
              onClick={() => void saveSyncDraft(syncDraft)}
            >
              {busy === 'sync-save' ? '保存中…' : '保存同步配置'}
            </button>
          </div>
          {devices.length === 0 ? (
            <div className="sync-devices-empty">
              暂无远程设备列表，点击「立即增量同步」后将在此显示全部已同步电脑。
            </div>
          ) : (
            <div className="sync-devices-list tabular">
              {devices.map((dev) => {
                const isSelf = dev.deviceId === syncDraft.deviceId;
                return (
                  <div key={dev.deviceId} className={`sync-device-row ${isSelf ? 'is-self' : ''}`}>
                    <div className="sync-device-name">
                      <Laptop size={15} aria-hidden="true" />
                      <span>{dev.deviceName}</span>
                      {isSelf && <span className="source-badge is-desktop">当前设备</span>}
                    </div>
                    <div className="sync-device-meta">
                      <span>{formatRelativeTime(dev.lastSyncAt)}</span>
                      <span>·</span>
                      <span>累计推送 {dev.totalEventsPushed.toLocaleString()} 事件</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Built-in Local-only OpenSSH Tunnel */}
      <section className="ssh-tunnel-card stagger-2" aria-label="内置 SSH 加密隧道">
        <div className="sync-hero-head">
          <div className="sync-hero-title-group">
            <div
              className={`update-orb ${
                sshStatus?.state === 'connected' || sshStatus?.state === 'reused'
                  ? 'is-ssh-ok'
                  : sshStatus?.state === 'error' ||
                      sshStatus?.state === 'invalid_config' ||
                      sshStatus?.state === 'missing_ssh' ||
                      sshStatus?.state === 'port_in_use'
                    ? 'is-error'
                    : ''
              }`}
            >
              <Terminal size={19} aria-hidden="true" />
            </div>
            <div>
              <div className="sync-hero-title-row">
                <h2>内置 SSH 加密隧道</h2>
                <button
                  type="button"
                  role="switch"
                  aria-checked={sshDraft.enabled}
                  aria-label="启用内置 SSH 加密隧道"
                  disabled={isPreview || busy === 'ssh-save'}
                  className={`switch ${sshDraft.enabled ? 'on' : ''}`}
                  onClick={() => {
                    const next = { ...sshDraft, enabled: !sshDraft.enabled };
                    setSshDraft(next);
                    void saveSshDraft(next);
                  }}
                />
              </div>
              <div className="sync-hero-meta tabular">
                <span
                  className={
                    sshStatus?.state === 'connected' || sshStatus?.state === 'reused'
                      ? 'text-good'
                      : sshStatus?.state === 'error' ||
                          sshStatus?.state === 'invalid_config' ||
                          sshStatus?.state === 'missing_ssh' ||
                          sshStatus?.state === 'port_in_use'
                        ? 'text-bad'
                        : 'text-muted'
                  }
                >
                  {isPreview
                    ? '仅桌面端可用 · 本地托管 OpenSSH（ssh.exe），无需单独计划任务'
                    : sshStatus?.message ?? 'SSH 内置隧道已关闭'}
                </span>
                {sshStatus && sshStatus.reconnectCount > 0 && (
                  <span>· 已重连 {sshStatus.reconnectCount} 次</span>
                )}
              </div>
            </div>
          </div>

          <div className="sync-hero-actions">
            <button
              type="button"
              className="btn-secondary is-compact"
              disabled={isPreview || busy === 'ssh-save'}
              onClick={() => void saveSshDraft(sshDraft)}
            >
              {busy === 'ssh-save' ? '应用中…' : '保存隧道配置'}
            </button>
          </div>
        </div>

        <div className="sync-form-grid ssh-form-grid">
          <div className="sync-field">
            <label htmlFor={sshHostId}>SSH 服务器地址</label>
            <input
              id={sshHostId}
              className="text-input mono"
              type="text"
              placeholder="例如 example.com 或公网 IP"
              value={sshDraft.host}
              disabled={isPreview}
              onChange={(e) => setSshDraft((p) => ({ ...p, host: e.target.value }))}
            />
          </div>
          <div className="sync-field">
            <label htmlFor={sshPortId}>SSH 端口</label>
            <input
              id={sshPortId}
              className="text-input mono"
              type="number"
              min={1}
              max={65535}
              value={sshPortDraft}
              disabled={isPreview}
              onChange={(e) => setSshPortDraft(e.target.value)}
              onBlur={() => {
                const port = parsePortDraft(sshPortDraft, 22);
                setSshPortDraft(String(port));
                setSshDraft((p) => ({ ...p, sshPort: port }));
              }}
            />
          </div>
          <div className="sync-field">
            <label htmlFor={sshUserId}>SSH 用户名</label>
            <input
              id={sshUserId}
              className="text-input mono"
              type="text"
              placeholder="例如 sync"
              value={sshDraft.username}
              disabled={isPreview}
              onChange={(e) => setSshDraft((p) => ({ ...p, username: e.target.value }))}
            />
          </div>
          <div className="sync-field sync-field-wide">
            <label htmlFor={sshKeyId}>私钥路径（可选，留空使用系统默认密钥 / ssh-agent）</label>
            <input
              id={sshKeyId}
              className="text-input mono"
              type="text"
              placeholder="例如 C:\\Users\\你的用户名\\.ssh\\id_ed25519"
              value={sshDraft.identityFile}
              disabled={isPreview}
              onChange={(e) => setSshDraft((p) => ({ ...p, identityFile: e.target.value }))}
            />
          </div>
          <div className="sync-field">
            <label htmlFor={sshLocalPortId}>本地监听端口</label>
            <input
              id={sshLocalPortId}
              className="text-input mono"
              type="number"
              min={1}
              max={65535}
              value={localPortDraft}
              disabled={isPreview}
              onChange={(e) => setLocalPortDraft(e.target.value)}
              onBlur={() => {
                const port = parsePortDraft(localPortDraft, 37890);
                setLocalPortDraft(String(port));
                setSshDraft((p) => ({ ...p, localPort: port }));
              }}
            />
          </div>
          <div className="sync-field">
            <label htmlFor={sshRemoteHostId}>远端目标主机</label>
            <input
              id={sshRemoteHostId}
              className="text-input mono"
              type="text"
              value={sshDraft.remoteHost}
              disabled={isPreview}
              onChange={(e) => setSshDraft((p) => ({ ...p, remoteHost: e.target.value }))}
            />
          </div>
          <div className="sync-field">
            <label htmlFor={sshRemotePortId}>远端目标端口</label>
            <input
              id={sshRemotePortId}
              className="text-input mono"
              type="number"
              min={1}
              max={65535}
              value={remotePortDraft}
              disabled={isPreview}
              onChange={(e) => setRemotePortDraft(e.target.value)}
              onBlur={() => {
                const port = parsePortDraft(remotePortDraft, 37890);
                setRemotePortDraft(String(port));
                setSshDraft((p) => ({ ...p, remotePort: port }));
              }}
            />
          </div>
        </div>

        <div className="ssh-tunnel-foot">
          <label className="ssh-check-label">
            <input
              type="checkbox"
              checked={sshDraft.strictHostKey}
              disabled={isPreview}
              onChange={(e) => setSshDraft((p) => ({ ...p, strictHostKey: e.target.checked }))}
            />
            严格校验主机指纹（StrictHostKeyChecking=yes）
          </label>
          <span className="ssh-hint">
            配置仅保存在本机。匹配的已有隧道会自动复用，关闭开关或退出时只停止本次由软件启动的 SSH 进程。
          </span>
        </div>
      </section>

      {/* Software Updater */}
      <section className="update-card stagger-2" id="software-update" aria-label="软件更新">
        <div className="update-card-head">
          <div className="update-card-title-group">
            <div
              className={`update-orb ${
                updateState.phase === 'available' || updateState.phase === 'downloading'
                  ? 'is-available'
                  : updateState.phase === 'error'
                    ? 'is-error'
                    : ''
              }`}
            >
              {updateState.phase === 'available' || updateState.phase === 'downloading' ? (
                <ArrowUpCircle size={20} aria-hidden="true" />
              ) : (
                <ShieldCheck size={20} aria-hidden="true" />
              )}
            </div>
            <div>
              <div className="update-card-title-row">
                <h2>软件更新</h2>
                <span className="update-version-chip tabular">
                  {updateState.currentVersion ? `当前 v${updateState.currentVersion}` : '预览模式'}
                </span>
                {updateState.available && (
                  <span className="update-version-chip is-new tabular">
                    新版 v{updateState.available.version}
                  </span>
                )}
              </div>
              <div className="update-card-meta tabular">
                {updateState.phase === 'checking' && <span>正在向 GitHub Releases 检查更新…</span>}
                {updateState.phase === 'up-to-date' && (
                  <span className="text-good">已是最新版本 · 通过 minisign 签名校验</span>
                )}
                {updateState.phase === 'available' && updateState.available && (
                  <span className="text-accent">
                    发现新版本 v{updateState.available.version}
                    {releaseDateLabel ? `（发布于 ${releaseDateLabel}）` : ''}
                    ，下载后将自动安装并重启
                  </span>
                )}
                {updateState.phase === 'downloading' && (
                  <span>
                    正在下载安装包… {formatBytes(updateState.downloadedBytes)}
                    {updateState.totalBytes ? ` / ${formatBytes(updateState.totalBytes)}` : ''}
                    {updateProgress !== null ? ` (${updateProgress}%)` : ''}
                  </span>
                )}
                {updateState.phase === 'installed' && (
                  <span className="text-good">下载完成，正在启动安装程序并重启应用…</span>
                )}
                {updateState.phase === 'error' && updateState.error && (
                  <span className="text-bad">{updateState.error}</span>
                )}
                {updateState.phase === 'idle' && (
                  <span>
                    {isPreview
                      ? '仅 StealthType 桌面端（NSIS 安装版）支持应用内自动更新'
                      : '来源：GitHub Releases · 启动时静默检查 · 升级前自动校验 minisign 签名'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="update-card-actions">
            <button
              type="button"
              className="btn-secondary"
              disabled={isPreview || updateBusy}
              onClick={onCheckUpdate}
            >
              <RefreshCw
                size={15}
                className={updateState.phase === 'checking' ? 'spin-icon' : ''}
                aria-hidden="true"
              />
              {updateState.phase === 'checking' ? '检查中…' : '检查更新'}
            </button>
            {canInstallUpdate && (
              <button type="button" className="sync-now-btn" onClick={onInstallUpdate}>
                <Download size={15} aria-hidden="true" />
                {updateState.phase === 'error' ? '重试下载并安装' : '下载并安装'}
              </button>
            )}
          </div>
        </div>

        {updateState.phase === 'downloading' && (
          <div className="update-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={updateProgress ?? undefined}>
            <div
              className={`update-progress-bar ${updateProgress === null ? 'is-indeterminate' : ''}`}
              style={updateProgress !== null ? { width: `${updateProgress}%` } : undefined}
            />
          </div>
        )}

        {updateState.available?.body && updateState.available.body.trim().length > 0 && (
          <div className="update-notes">
            <div className="update-notes-label">v{updateState.available.version} 更新内容</div>
            <pre className="update-notes-body">{updateState.available.body.trim()}</pre>
          </div>
        )}
      </section>

      {/* Preferences & Local Data Cards */}
      <div className="settings-layout stagger-2">
        <div className="settings-group">
          <h2>
            <SlidersHorizontal aria-hidden="true" />
            练习偏好
          </h2>
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">外观模式</div>
              <div className="settings-row-desc">纯净浅色工作室 / 黑曜碳黑深色</div>
            </div>
            <div className="segmented" role="tablist" aria-label="外观模式">
              {([
                { id: 'system', label: '跟随系统' },
                { id: 'light', label: '浅色' },
                { id: 'dark', label: '深色' }
              ] as const).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={settings.theme === opt.id}
                  className={settings.theme === opt.id ? 'active' : ''}
                  disabled={busy === 'save'}
                  onClick={() => void applySettingUpdate({ ...settings, theme: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <VisualControls/>
          <div className="settings-row">
            <div className="settings-row-info">
              <label htmlFor={charsInputId} className="settings-row-label">
                每日击键目标
              </label>
              <div className="settings-row-desc">
                目标范围（{DAILY_GOAL_CHARS_MIN}–{DAILY_GOAL_CHARS_MAX.toLocaleString()}）
              </div>
            </div>
            <input
              id={charsInputId}
              className="num-input"
              type="number"
              min={DAILY_GOAL_CHARS_MIN}
              max={DAILY_GOAL_CHARS_MAX}
              step={100}
              value={charsDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setCharsDraft(raw);
                if (charsDebounceRef.current !== null) {
                  window.clearTimeout(charsDebounceRef.current);
                }
                charsDebounceRef.current = window.setTimeout(() => {
                  charsDebounceRef.current = null;
                  const parsed = Number.parseInt(raw, 10);
                  if (Number.isFinite(parsed) && parsed >= DAILY_GOAL_CHARS_MIN) {
                    const clamped = clampDailyGoalChars(parsed);
                    if (clamped !== settingsRef.current.dailyGoalChars) {
                      void applySettingUpdate({ ...settingsRef.current, dailyGoalChars: clamped });
                    }
                  }
                }, 450);
              }}
              onBlur={() => commitCharsDraft(charsDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitCharsDraft(charsDraft);
                }
              }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <label htmlFor={minsInputId} className="settings-row-label">
                每日时长目标（分钟）
              </label>
              <div className="settings-row-desc">
                自动分配训练时间（{DAILY_GOAL_MINUTES_MIN}–{DAILY_GOAL_MINUTES_MAX}）
              </div>
            </div>
            <input
              id={minsInputId}
              className="num-input"
              type="number"
              min={DAILY_GOAL_MINUTES_MIN}
              max={DAILY_GOAL_MINUTES_MAX}
              step={5}
              value={minsDraft}
              onChange={(e) => {
                const raw = e.target.value;
                setMinsDraft(raw);
                if (minsDebounceRef.current !== null) {
                  window.clearTimeout(minsDebounceRef.current);
                }
                minsDebounceRef.current = window.setTimeout(() => {
                  minsDebounceRef.current = null;
                  const parsed = Number.parseInt(raw, 10);
                  if (Number.isFinite(parsed) && parsed >= DAILY_GOAL_MINUTES_MIN) {
                    const clamped = clampDailyGoalMinutes(parsed);
                    if (clamped !== settingsRef.current.dailyGoalMinutes) {
                      void applySettingUpdate({ ...settingsRef.current, dailyGoalMinutes: clamped });
                    }
                  }
                }, 450);
              }}
              onBlur={() => commitMinsDraft(minsDraft)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  commitMinsDraft(minsDraft);
                }
              }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">开机自动启动</div>
              <div className="settings-row-desc">登录时打开主窗口，关闭窗口后完全退出</div>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.autostart}
              aria-label="开机自动启动"
              disabled={busy === 'save'}
              className={`switch ${settings.autostart ? 'on' : ''}`}
              onClick={() =>
                void applySettingUpdate(
                  { ...settings, autostart: !settings.autostart },
                  '开机自启动设置失败'
                )
              }
            />
          </div>
        </div>

        <div className="settings-group">
          <h2>
            <Database aria-hidden="true" />
            本地数据
          </h2>
          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">本地数据目录</div>
              <div className="settings-row-desc is-path">
                {dataDir || '%USERPROFILE%\\.stealth-type'}
              </div>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy !== null}
              onClick={() => void handleOpenDir()}
            >
              <FolderOpen size={15} aria-hidden="true" />
              {busy === 'open-dir' ? '打开中…' : '打开目录'}
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">导出报表</div>
              <div className="settings-row-desc">导出全部会话统计至数据目录下的 exports 文件夹</div>
            </div>
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null}
                onClick={() => void handleExport('csv')}
              >
                <Download size={15} aria-hidden="true" />
                {busy === 'export-csv' ? '导出中…' : 'CSV'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null}
                onClick={() => void handleExport('json')}
              >
                <Download size={15} aria-hidden="true" />
                {busy === 'export-json' ? '导出中…' : 'JSON'}
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">备份数据库</div>
              <div className="settings-row-desc">生成 SQLite 一致性快照至 backups 文件夹</div>
            </div>
            <button
              type="button"
              className="btn-secondary"
              disabled={busy !== null}
              onClick={() => void handleBackup()}
            >
              <Database size={15} aria-hidden="true" />
              {busy === 'backup' ? '备份中…' : '立即备份'}
            </button>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-label">清空历史数据</div>
              <div className="settings-row-desc">
                清空历史、会话、签到、任务、考试与 RP（保留已购外观），无法撤销
              </div>
            </div>
            {confirmClear ? (
              <div
                ref={confirmDialogRef}
                tabIndex={-1}
                className="inline-alert is-error"
                role="alertdialog"
                aria-modal="true"
                aria-label="确认清空历史数据"
                style={{ flexDirection: 'column', alignItems: 'flex-start', gap: 10, maxWidth: 440, margin: 0 }}
              >
                <div style={{ fontSize: 12.5, lineHeight: 1.55 }}>
                  <strong>开启云同步时将同步影响所有已连接设备。</strong>
                  <div>• 将删除：历史记录、会话明细、签到进度、任务进度、段位考试记录、段位分 RP（余额将清零）。</div>
                  <div>• 将保留：已购外观与装备（新赚取的键力积分立即可用）。</div>
                  <div style={{ marginTop: 2, opacity: 0.9 }}>建议在执行清空前先备份数据库。</div>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy !== null}
                    onClick={() => void handleBackup()}
                  >
                    <Database size={14} aria-hidden="true" />
                    先备份数据库
                  </button>
                  <button
                    ref={cancelClearBtnRef}
                    type="button"
                    className="btn-secondary"
                    disabled={busy === 'clear'}
                    onClick={() => setConfirmClear(false)}
                  >
                    取消
                  </button>
                  <button
                    type="button"
                    className="btn-danger btn-danger-solid"
                    disabled={busy === 'clear'}
                    onClick={() => void handleClear()}
                  >
                    {busy === 'clear' ? '清空中…' : '确认清空'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                className="btn-danger"
                disabled={busy !== null}
                onClick={() => setConfirmClear(true)}
              >
                <Trash2 size={15} aria-hidden="true" />
                清空历史
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
