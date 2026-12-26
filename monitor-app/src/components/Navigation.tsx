import { useLayoutEffect, useRef } from 'react';
import {
  Award,
  ChartNoAxesCombined,
  Cloud,
  CloudOff,
  Fingerprint,
  Flame,
  History,
  Keyboard,
  Library,
  Moon,
  RefreshCw,
  Settings2,
  Sun
} from 'lucide-react';
import type { ActiveSessionInfo, NavTab, ProgressionOverview, SyncStatus } from '../types';
import { countUnclaimedProgression, getSyncBadgeSummary } from '../utils/dashboard';

const pages = [
  ['overview', '总览', ChartNoAxesCombined],
  ['practice', '练习', Keyboard],
  ['progression', '成长', Award],
  ['fingers', '指法分析', Fingerprint],
  ['wordbanks', '词库', Library],
  ['history', '历史记录', History]
] as const;

interface Props {
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  activeSession: ActiveSessionInfo | null;
  progression: ProgressionOverview | null;
  syncStatus: SyncStatus | null;
  syncing: boolean;
  onQuickSync: () => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  isPreview: boolean;
}

export function Navigation({
  active,
  onSelect,
  activeSession,
  progression,
  syncStatus,
  syncing,
  onQuickSync,
  theme,
  toggleTheme,
  isPreview
}: Props) {
  const nav = useRef<HTMLElement>(null);
  const unclaimed = countUnclaimedProgression(progression);
  const syncBadge = getSyncBadgeSummary(syncStatus, syncing);

  useLayoutEffect(() => {
    const el = nav.current;
    if (!el) return;
    const update = () => {
      const item = el.querySelector<HTMLElement>('[aria-current]');
      if (!item) return;
      el.style.setProperty('--x', `${item.offsetLeft}px`);
      el.style.setProperty('--w', `${item.offsetWidth}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [active, unclaimed]);

  const rankPillLabel = progression
    ? `${progression.rank.tierName}${progression.rank.division ? ` ${progression.rank.division}` : ''} · ${progression.streakDays}天`
    : activeSession
      ? '记录中'
      : isPreview
        ? '预览模式'
        : '成长档案';

  return (
    <header className="mast">
      <div className="mast-inner">
        <button
          type="button"
          className="wordmark"
          onClick={() => onSelect('overview')}
          aria-label="StealthType 总览"
        >
          <svg viewBox="0 0 36 34" width="32" height="30" aria-hidden="true">
            <path fill="currentColor" d="M13 3h21l-4 8H14l-2 3h14l-4 7H1L11 5q1-2 2-2ZM1 24h20l-4 7H0Z" />
            <path fill="var(--orange)" d="M29 14h7L26 31h-7Z" />
          </svg>
          <span>StealthType</span>
        </button>

        <nav ref={nav} aria-label="主导航" className={active === 'settings' ? 'no-marker' : ''}>
          {pages.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => onSelect(id)}
            >
              <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
              {id === 'progression' && unclaimed > 0 && (
                <span className="nav-dot-badge" aria-label={`${unclaimed} 项待领取奖励`}>
                  {unclaimed > 9 ? '9+' : unclaimed}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="tools">
          <button
            type="button"
            className="mast-pill is-rank tabular"
            title="前往成长中心查看段位、任务与成就"
            onClick={() => onSelect('progression')}
          >
            <Flame size={14} className={progression && progression.streakDays > 0 ? 'combo-flame-icon' : ''} aria-hidden="true" />
            <span>{rankPillLabel}</span>
          </button>

          <button
            type="button"
            className={`mast-pill is-sync is-${syncBadge.tone} tabular`}
            title={
              syncStatus?.config.enabled
                ? '点击立即增量同步，或在设置页配置远程同步'
                : '前往设置页开启云端同步'
            }
            onClick={() => {
              if (syncStatus?.config.enabled && !syncing) {
                onQuickSync();
              } else {
                onSelect('settings');
              }
            }}
          >
            {syncBadge.tone === 'syncing' ? (
              <RefreshCw size={13} className="spin-icon" aria-hidden="true" />
            ) : syncBadge.tone === 'offline' ? (
              <CloudOff size={13} aria-hidden="true" />
            ) : (
              <Cloud size={13} aria-hidden="true" />
            )}
            <span>{syncBadge.label}</span>
          </button>

          <span className="mast-sep" aria-hidden="true" />

          <button
            type="button"
            className="icon-btn"
            title={theme === 'dark' ? '切换纯净浅色' : '切换黑曜深色'}
            aria-label={theme === 'dark' ? '切换浅色模式' : '切换深色模式'}
            onClick={toggleTheme}
          >
            {theme === 'dark' ? <Sun size={17} /> : <Moon size={17} />}
          </button>

          <button
            type="button"
            className="icon-btn"
            title="云端同步与设置"
            aria-label="设置"
            aria-current={active === 'settings' ? 'page' : undefined}
            onClick={() => onSelect('settings')}
          >
            <Settings2 size={18} />
          </button>
        </div>
      </div>
    </header>
  );
}
