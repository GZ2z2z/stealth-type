import { useEffect, useRef, useState } from 'react';
import { FolderOpen, Download, Database, Trash2 } from 'lucide-react';
import { api } from '../api';
import type { AppSettings } from '../types';

interface SettingsViewProps {
  settings: AppSettings;
  dataDir: string;
  onUpdate: (next: AppSettings) => Promise<void>;
  onCleared: () => Promise<void>;
}

export function SettingsView({ settings, dataDir, onUpdate, onCleared }: SettingsViewProps) {
  const [notice, setNotice] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [charsDraft, setCharsDraft] = useState(String(settings.dailyGoalChars));
  const [minsDraft, setMinsDraft] = useState(String(settings.dailyGoalMinutes));
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    setCharsDraft(String(settings.dailyGoalChars));
  }, [settings.dailyGoalChars]);

  useEffect(() => {
    setMinsDraft(String(settings.dailyGoalMinutes));
  }, [settings.dailyGoalMinutes]);

  const flash = (msg: string) => {
    setNotice(msg);
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    timerRef.current = window.setTimeout(() => {
      setNotice('');
      timerRef.current = null;
    }, 3500);
  };

  const handleExport = async (format: 'csv' | 'json') => {
    try {
      const dest = await api.exportData(format);
      flash(`已导出到 ${dest}`);
    } catch (err) {
      flash(`导出失败：${String(err)}`);
    }
  };

  const handleBackup = async () => {
    try {
      const dest = await api.backupDb();
      flash(`已备份到 ${dest}`);
    } catch (err) {
      flash(`备份失败：${String(err)}`);
    }
  };

  const handleClear = async () => {
    try {
      await api.clearHistory();
      setConfirmClear(false);
      await onCleared();
      flash('已清空全部历史数据并同步重置计数代际');
    } catch (err) {
      flash(`清空失败：${String(err)}`);
    }
  };

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">设置</h1>
          <p className="page-sub">管理外观、每日目标、数据目录与本地备份</p>
        </div>
        {notice && <span className="status-inline active">{notice}</span>}
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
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
                onClick={() => void onUpdate({ ...settings, theme: opt.id })}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">每日击键目标</div>
            <div className="settings-row-desc">用于总览页外环进度计算</div>
          </div>
          <input
            className="num-input"
            type="number"
            min={100}
            step={100}
            value={charsDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setCharsDraft(raw);
              const v = Number.parseInt(raw, 10);
              if (Number.isFinite(v) && v >= 100) {
                void onUpdate({ ...settings, dailyGoalChars: v });
              }
            }}
            onBlur={() => {
              const v = Number.parseInt(charsDraft, 10);
              if (Number.isFinite(v) && v >= 100) {
                void onUpdate({ ...settings, dailyGoalChars: v });
              } else {
                setCharsDraft(String(settings.dailyGoalChars));
              }
            }}
          />
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">每日时长目标（分钟）</div>
            <div className="settings-row-desc">用于总览页内环进度计算</div>
          </div>
          <input
            className="num-input"
            type="number"
            min={1}
            step={5}
            value={minsDraft}
            onChange={(e) => {
              const raw = e.target.value;
              setMinsDraft(raw);
              const v = Number.parseInt(raw, 10);
              if (Number.isFinite(v) && v >= 1) {
                void onUpdate({ ...settings, dailyGoalMinutes: v });
              }
            }}
            onBlur={() => {
              const v = Number.parseInt(minsDraft, 10);
              if (Number.isFinite(v) && v >= 1) {
                void onUpdate({ ...settings, dailyGoalMinutes: v });
              } else {
                setMinsDraft(String(settings.dailyGoalMinutes));
              }
            }}
          />
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">关闭窗口时最小化到系统托盘</div>
            <div className="settings-row-desc">后台持续接收 VS Code 实时击键推送</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.closeToTray}
            className={`switch ${settings.closeToTray ? 'on' : ''}`}
            onClick={() => void onUpdate({ ...settings, closeToTray: !settings.closeToTray })}
          />
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">开机自动启动</div>
            <div className="settings-row-desc">随系统登录静默驻留托盘</div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.autostart}
            className={`switch ${settings.autostart ? 'on' : ''}`}
            onClick={() => void onUpdate({ ...settings, autostart: !settings.autostart })}
          />
        </div>
      </div>

      <div className="settings-group">
        <div className="settings-row">
          <div>
            <div className="settings-row-label">本地数据目录</div>
            <div className="settings-row-desc">{dataDir || '%USERPROFILE%\\.stealth-type'}</div>
          </div>
          <button type="button" className="btn-secondary" onClick={() => void api.openDataDir()}>
            <FolderOpen size={15} />
            打开目录
          </button>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">导出报表</div>
            <div className="settings-row-desc">导出全部会话统计至数据目录下的 exports 文件夹</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn-secondary" onClick={() => void handleExport('csv')}>
              <Download size={15} />
              CSV
            </button>
            <button type="button" className="btn-secondary" onClick={() => void handleExport('json')}>
              <Download size={15} />
              JSON
            </button>
          </div>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">备份数据库</div>
            <div className="settings-row-desc">生成 SQLite 一致性快照至 backups 文件夹</div>
          </div>
          <button type="button" className="btn-secondary" onClick={() => void handleBackup()}>
            <Database size={15} />
            立即备份
          </button>
        </div>

        <div className="settings-row">
          <div>
            <div className="settings-row-label">清空历史数据</div>
            <div className="settings-row-desc">同时清空 stats.db 与 events.jsonl，无法撤销</div>
          </div>
          {confirmClear ? (
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setConfirmClear(false)}>取消</button>
              <button type="button" className="btn-danger btn-danger-solid" onClick={() => void handleClear()}>确认清空</button>
            </div>
          ) : (
            <button type="button" className="btn-danger" onClick={() => setConfirmClear(true)}>
              <Trash2 size={15} />
              清空历史
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
