import { useLayoutEffect, useRef } from 'react';
import {
  Award,
  ChartNoAxesCombined,
  Cloud,
  CloudOff,
  Coins,
  Fingerprint,
  History,
  Keyboard,
  Library,
  Moon,
  RefreshCw,
  Settings2,
  Store,
  Sun,
  Trophy
} from 'lucide-react';
import { ArrowUpCircle } from 'lucide-react';
import type { ActiveSessionInfo, NavTab, ProgressionOverview, SyncStatus } from '../types';
import {
  countUnclaimedAchievements,
  countUnclaimedGrowth,
  getSyncBadgeSummary
} from '../utils/dashboard';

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
  updateAvailableVersion: string | null;
  onQuickSync: () => void;
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  isPreview: boolean;
}

export function Navigation({
  active,
  onSelect,
  progression,
  syncStatus,
  syncing,
  updateAvailableVersion,
  onQuickSync,
  theme,
  toggleTheme
}: Props) {
  const nav = useRef<HTMLElement>(null);
  const unclaimedGrowth = countUnclaimedGrowth(progression);
  const unclaimedAch = countUnclaimedAchievements(progression);
  const syncBadge = getSyncBadgeSummary(syncStatus, syncing);
  const isUtilityTab = active === 'settings' || active === 'achievements' || active === 'shop';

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
  }, [active, unclaimedGrowth]);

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

        <nav ref={nav} aria-label="主导航" className={isUtilityTab ? 'no-marker' : ''}>
          {pages.map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-current={active === id ? 'page' : undefined}
              onClick={() => onSelect(id)}
            >
              <Icon size={16} strokeWidth={1.9} aria-hidden="true" />
              <span>{label}</span>
              {id === 'progression' && unclaimedGrowth > 0 && (
                <span className="nav-dot-badge" aria-label={`${unclaimedGrowth} 项成长奖励待领取`}>
                  {unclaimedGrowth > 9 ? '9+' : unclaimedGrowth}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="tools">
          <button
            type="button"
            className="mast-quick-btn is-ach"
            title="成就勋章馆"
            aria-label="成就勋章馆"
            aria-current={active === 'achievements' ? 'page' : undefined}
            onClick={() => onSelect('achievements')}
          >
            <Trophy size={14} strokeWidth={2} aria-hidden="true" />
            <span>成就</span>
            {unclaimedAch > 0 && (
              <span className="nav-dot-badge is-compact" aria-label={`${unclaimedAch} 项成就待领取`}>
                {unclaimedAch > 9 ? '9+' : unclaimedAch}
              </span>
            )}
          </button>

          <button
            type="button"
            className="mast-quick-btn is-shop tabular"
            title="键力兑换商店（特效、材质、音效与桌垫）"
            aria-label="键力兑换商店"
            aria-current={active === 'shop' ? 'page' : undefined}
            onClick={() => onSelect('shop')}
          >
            <Store size={14} strokeWidth={2} aria-hidden="true" />
            <span>商店</span>
            {progression && (
              <span className="mast-coin-chip">
                <Coins size={11} aria-hidden="true" />
                {progression.coins.toLocaleString()}
              </span>
            )}
          </button>

          {updateAvailableVersion && (
            <button
              type="button"
              className="mast-pill is-update tabular"
              title={`发现新版本 v${updateAvailableVersion}，前往设置页下载并安装`}
              aria-label={`发现新版本 v${updateAvailableVersion}`}
              onClick={() => onSelect('settings')}
            >
              <ArrowUpCircle size={13} aria-hidden="true" />
              <span>v{updateAvailableVersion}</span>
            </button>
          )}

          <button
            type="button"
            aria-label={syncBadge.label}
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
