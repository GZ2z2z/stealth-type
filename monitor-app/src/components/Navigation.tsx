import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowUpCircle,
  Award,
  ChartNoAxesCombined,
  Cloud,
  CloudOff,
  Coins,
  Fingerprint,
  Gift,
  GraduationCap,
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
import type { ActiveSessionInfo, JumpIntent, NavTab, ProgressionOverview, SyncStatus } from '../types';
import {
  countUnclaimedAchievements,
  countUnclaimedAchievementStages,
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
  onJump: (intent: Omit<JumpIntent, 'nonce'>) => void;
  onClaimAll?: (scope: 'achievements' | 'growth' | 'all') => void;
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
  onJump,
  onClaimAll,
  progression,
  syncStatus,
  syncing,
  updateAvailableVersion,
  onQuickSync,
  theme,
  toggleTheme
}: Props) {
  const nav = useRef<HTMLElement>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const [popOpen, setPopOpen] = useState(false);

  const unclaimedGrowth = countUnclaimedGrowth(progression);
  const unclaimedAch = countUnclaimedAchievements(progression);
  const unclaimedAchStages = countUnclaimedAchievementStages(progression);
  const unclaimedTotal = unclaimedGrowth + unclaimedAch;
  const readyDaily = progression?.dailyQuests.filter((q) => q.completed && !q.claimed).length ?? 0;
  const readyWeekly = progression?.weeklyQuests.filter((q) => q.completed && !q.claimed).length ?? 0;
  const readyMs = progression?.milestones.filter((m) => m.unlocked && !m.claimed).length ?? 0;
  const examReady = Boolean(progression?.nextExam?.eligible && !progression.nextExam.passed);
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

  useEffect(() => {
    if (!popOpen) return;
    const onDown = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setPopOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setPopOpen(false);
      }
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [popOpen]);

  const jumpClose = (intent: Omit<JumpIntent, 'nonce'>) => {
    setPopOpen(false);
    onJump(intent);
  };

  return (
    <header className="mast">
      <div className="mast-inner">
        <button
          type="button"
          className="wordmark"
          onClick={() => onSelect('overview')}
          aria-label="StealthType 总览"
        >
          <img src="/logo.svg" width="30" height="30" alt="" aria-hidden="true" style={{ display: 'block', borderRadius: 0 }} />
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
                <span className="nav-dot-badge is-pulse" aria-label={`${unclaimedGrowth} 项成长奖励待领取`}>
                  {unclaimedGrowth > 9 ? '9+' : unclaimedGrowth}
                </span>
              )}
            </button>
          ))}
        </nav>

        <div className="tools">
          {(unclaimedTotal > 0 || examReady) && (
            <div ref={popRef} className="v12-claim-wrap">
              <button
                type="button"
                className="v12-claim-trigger tabular"
                aria-expanded={popOpen}
                onClick={() => setPopOpen((o) => !o)}
              >
                <Gift size={13} aria-hidden="true" />
                <span>待领 {unclaimedTotal}</span>
              </button>
              {popOpen && (
                <div className="v12-claim-popover" role="menu" aria-label="待领取奖励快捷导航">
                  <div className="v12-claim-popover-head">
                    <span>可领取奖励指引</span>
                    {onClaimAll && unclaimedTotal > 0 && (
                      <button
                        type="button"
                        role="menuitem"
                        className="v12-btn-claim-all"
                        style={{ padding: '3px 9px', fontSize: 11 }}
                        onClick={() => {
                          setPopOpen(false);
                          onClaimAll('all');
                        }}
                      >
                        全部领取
                      </button>
                    )}
                  </div>
                  {progression && !progression.checkedInToday && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'progression', section: 'checkin' })}>
                      <span>今日签到打卡</span>
                      <b>去打卡 <ArrowRight size={11} /></b>
                    </button>
                  )}
                  {readyDaily > 0 && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'progression', section: 'daily-quests' })}>
                      <span>每日任务已完成</span>
                      <b>{readyDaily} 项 <ArrowRight size={11} /></b>
                    </button>
                  )}
                  {readyWeekly > 0 && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'progression', section: 'weekly-quests' })}>
                      <span>每周挑战已完成</span>
                      <b>{readyWeekly} 项 <ArrowRight size={11} /></b>
                    </button>
                  )}
                  {readyMs > 0 && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'progression', section: 'milestones' })}>
                      <span>生涯里程碑已达成</span>
                      <b>{readyMs} 项 <ArrowRight size={11} /></b>
                    </button>
                  )}
                  {unclaimedAch > 0 && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'achievements', filter: 'claimable' })}>
                      <span>成就勋章待领取</span>
                      <b>{unclaimedAch} 项 / {unclaimedAchStages} 阶 <ArrowRight size={11} /></b>
                    </button>
                  )}
                  {examReady && progression?.nextExam && (
                    <button type="button" role="menuitem" className="v12-claim-row" onClick={() => jumpClose({ tab: 'progression', section: 'rank-exam' })}>
                      <span><GraduationCap size={12} /> {progression.nextExam.targetTierName}晋级考已就绪</span>
                      <b>去挑战 <ArrowRight size={11} /></b>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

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
              <span className="nav-dot-badge is-compact is-pulse" aria-label={`${unclaimedAch} 项成就待领取`}>
                {unclaimedAch > 9 ? '9+' : unclaimedAch}
              </span>
            )}
          </button>

          <button
            type="button"
            className="mast-quick-btn is-shop tabular"
            title="键力兑换商店（特效、键盘样式、材质、音效与桌垫）"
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
