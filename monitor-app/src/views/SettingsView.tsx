import { Database, Download, FolderOpen, Trash2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { api } from '../api';
import type { AppSettings } from '../types';
import {
  DAILY_GOAL_CHARS_MAX,
  DAILY_GOAL_CHARS_MIN,
  DAILY_GOAL_MINUTES_MAX,
  DAILY_GOAL_MINUTES_MIN,
  clampDailyGoalChars,
  clampDailyGoalMinutes
} from '../utils/dashboard';

interface SettingsViewProps {
  settings: AppSettings;
  dataDir: string;
  isPreview: boolean;
  onUpdate: (next: AppSettings) => Promise<void>;
  onCleared: () => Promise<void>;
}

interface NoticeState {
  kind: 'ok' | 'err';
  text: string;
}

type BusyAction = 'save' | 'open-dir' | 'export-csv' | 'export-json' | 'backup' | 'clear' | null;

export function SettingsView({
  settings,
  dataDir,
  isPreview,
  onUpdate,
  onCleared
}: SettingsViewProps) {
  const [notice, setNotice] = useState<NoticeState | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [charsDraft, setCharsDraft] = useState(String(settings.dailyGoalChars));
  const [minsDraft, setMinsDraft] = useState(String(settings.dailyGoalMinutes));

  const charsInputId = useId();
  const minsInputId = useId();

  const timerRef = useRef<number | null>(null);
  const charsDebounceRef = useRef<number | null>(null);
  const minsDebounceRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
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

  const flash = (kind: 'ok' | 'err', text: string) => {
    setNotice({ kind, text });
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setNotice(null);
      timerRef.current = null;
    }, 4200);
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

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">设置</h1>
          <p className="page-sub">管理外观、每日目标、数据目录与本地备份</p>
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
          当前处于浏览器预览模式，数据目录、导出、备份与清空操作仅在 StealthType 桌面端可用。
        </div>
      )}

      <div className="settings-group">
        <div className="settings-row">
          <div className="settings-row-info">
            <div className="settings-row-label">外观模式</div>
            <div className="settings-row-desc">跟随系统自动切换浅色与深色</div>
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

        <div className="settings-row">
          <div className="settings-row-info">
            <label htmlFor={charsInputId} className="settings-row-label">
              每日击键目标
            </label>
            <div className="settings-row-desc">
              用于总览页外环进度计算（范围 {DAILY_GOAL_CHARS_MIN}–{DAILY_GOAL_CHARS_MAX.toLocaleString()}）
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
              用于总览页内环进度与训练处方时长分配（范围 {DAILY_GOAL_MINUTES_MIN}–{DAILY_GOAL_MINUTES_MAX}）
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
            <div className="settings-row-label">关闭窗口时最小化到系统托盘</div>
            <div className="settings-row-desc">后台持续接收 VS Code 实时击键推送</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.closeToTray}
            aria-label="关闭窗口时最小化到系统托盘"
            disabled={busy === 'save'}
            className={`switch ${settings.closeToTray ? 'on' : ''}`}
            onClick={() => void applySettingUpdate({ ...settings, closeToTray: !settings.closeToTray })}
          />
        </div>

        <div className="settings-row">
          <div className="settings-row-info">
            <div className="settings-row-label">开机自动启动</div>
            <div className="settings-row-desc">随系统登录静默驻留托盘</div>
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
            <div className="settings-row-desc">同时清空 stats.db、events.jsonl 与自动强化进度，无法撤销</div>
          </div>
          {confirmClear ? (
            <div style={{ display: 'flex', gap: 8, flexShrink: 0 }}>
              <button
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
  );
}
