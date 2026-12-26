import { Check, Coins, Lock, Sparkles, Trophy } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { AchievementItem, ProgressionOverview } from '../types';

export interface AchievementsViewProps {
  progression: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClaimReward: (claimKey: string) => Promise<void>;
}

const CATEGORY_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'speed', label: '速度突破' },
  { id: 'accuracy', label: '精准掌控' },
  { id: 'streak', label: '坚持打卡' },
  { id: 'finger', label: '十指专项' },
  { id: 'wordbank', label: '词库探索' },
  { id: 'hidden', label: '隐藏彩蛋' }
] as const;

const RARITY_OPTIONS = [
  { id: 'all', label: '全部稀有度' },
  { id: 'common', label: '普通' },
  { id: 'rare', label: '稀有' },
  { id: 'epic', label: '史诗' },
  { id: 'legendary', label: '传说' }
] as const;

const RARITY_META: Record<string, { label: string }> = {
  common: { label: '普通' },
  rare: { label: '稀有' },
  epic: { label: '史诗' },
  legendary: { label: '传说' }
};

const ACHIEVEMENTS_SCOPED_CSS = `
.achv-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding-bottom: 24px;
}

.achv-hero {
  position: relative;
  border-radius: var(--radius-card);
  border: 1px solid var(--border-hairline);
  background:
    radial-gradient(circle at 88% 18%, rgba(255, 149, 0, 0.14), transparent 44%),
    radial-gradient(circle at 14% 86%, rgba(20, 150, 140, 0.11), transparent 42%),
    var(--bg-card);
  box-shadow: var(--shadow-card);
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
[data-theme="dark"] .achv-hero {
  background:
    radial-gradient(circle at 88% 18%, rgba(255, 179, 64, 0.14), transparent 46%),
    radial-gradient(circle at 14% 86%, rgba(72, 200, 178, 0.1), transparent 44%),
    var(--bg-card);
}

.achv-hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
}

.achv-title-group {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.achv-hero-badge {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  color: var(--text-amber);
  background: linear-gradient(145deg, rgba(255, 179, 64, 0.24), rgba(255, 99, 42, 0.14));
  border: 1px solid rgba(255, 149, 0, 0.34);
  box-shadow: 0 6px 16px -8px rgba(255, 149, 0, 0.45);
}

.achv-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--text-primary);
}

.achv-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-muted);
}

.achv-claim-all-btn {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 36px;
  padding: 0 16px;
  border-radius: 999px;
  border: 1px solid rgba(255, 149, 0, 0.42);
  background: linear-gradient(135deg, var(--orange), #f59e0b);
  color: #ffffff;
  font-family: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  box-shadow: 0 6px 18px -6px rgba(255, 99, 42, 0.5);
  transition: transform 160ms var(--ease), filter 160ms var(--ease), box-shadow 160ms var(--ease);
}
.achv-claim-all-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.05);
  box-shadow: 0 9px 22px -6px rgba(255, 99, 42, 0.6);
}
.achv-claim-all-btn:active:not(:disabled) {
  transform: translateY(0);
}
.achv-claim-all-btn:disabled {
  opacity: 0.65;
  cursor: progress;
}

.achv-kpi-ribbon {
  display: grid;
  grid-template-columns: minmax(220px, 1.4fr) repeat(3, minmax(120px, 1fr));
  gap: 12px;
  align-items: stretch;
}

.achv-kpi-main {
  padding: 13px 16px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-hairline);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 8px;
}

.achv-kpi-main-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 10px;
}

.achv-kpi-label {
  font-size: 12px;
  color: var(--text-muted);
}

.achv-kpi-big {
  font-size: 20px;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: -0.02em;
}

.achv-kpi-big small {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-muted);
}

.achv-kpi-pct {
  font-size: 13px;
  font-weight: 600;
  color: var(--accent);
}

.achv-overall-track {
  width: 100%;
  height: 8px;
  border-radius: 999px;
  background: var(--bg-segment);
  overflow: hidden;
}

.achv-overall-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--orange), #f59e0b, var(--green));
  transition: width 460ms var(--ease);
}

.achv-kpi-cell {
  padding: 13px 15px;
  border-radius: 12px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-hairline);
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 4px;
}

.achv-kpi-cell.is-highlight {
  background: var(--amber-soft);
  border-color: rgba(255, 149, 0, 0.38);
}

.achv-kpi-val {
  font-size: 19px;
  font-weight: 700;
  color: var(--text-primary);
  letter-spacing: -0.02em;
}
.achv-kpi-cell.is-highlight .achv-kpi-val {
  color: var(--text-amber);
}

.achv-filters {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
  box-shadow: var(--shadow-card);
}

.achv-filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
}

.achv-pill-group {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.achv-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 30px;
  padding: 0 12px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: var(--bg-subtle);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms var(--ease), color 150ms var(--ease), border-color 150ms var(--ease);
}
.achv-pill:hover {
  background: var(--bg-hover);
  color: var(--text-primary);
}
.achv-pill.active {
  background: var(--accent-soft);
  border-color: rgba(255, 99, 42, 0.45);
  color: var(--accent);
  font-weight: 600;
}
.achv-pill.rarity-rare.active {
  background: var(--green-soft);
  border-color: rgba(20, 150, 140, 0.45);
  color: var(--text-green);
}
.achv-pill.rarity-epic.active {
  background: rgba(124, 58, 237, 0.12);
  border-color: rgba(124, 58, 237, 0.42);
  color: #7c3aed;
}
[data-theme="dark"] .achv-pill.rarity-epic.active {
  background: rgba(167, 139, 250, 0.18);
  border-color: rgba(167, 139, 250, 0.48);
  color: #c4b5fd;
}
.achv-pill.rarity-legendary.active {
  background: var(--amber-soft);
  border-color: rgba(255, 149, 0, 0.5);
  color: var(--text-amber);
}

.achv-pill-count {
  font-size: 11px;
  opacity: 0.78;
}

.achv-result-count {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
}

.achv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 13px;
}

.achv-card {
  position: relative;
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 15px 16px;
  border-radius: 15px;
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
  box-shadow: var(--shadow-card);
  transition: transform 220ms var(--ease), box-shadow 220ms var(--ease), border-color 220ms var(--ease);
}

.achv-card:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-card-hover);
}

.achv-card.is-unlocked.rarity-common {
  border-color: rgba(100, 116, 139, 0.28);
}
.achv-card.is-unlocked.rarity-rare {
  border-color: rgba(20, 150, 140, 0.42);
}
.achv-card.is-unlocked.rarity-epic {
  border-color: rgba(124, 58, 237, 0.42);
  background: linear-gradient(155deg, var(--bg-card) 58%, rgba(124, 58, 237, 0.06));
}
[data-theme="dark"] .achv-card.is-unlocked.rarity-epic {
  border-color: rgba(167, 139, 250, 0.45);
  background: linear-gradient(155deg, var(--bg-card) 58%, rgba(167, 139, 250, 0.08));
}
.achv-card.is-unlocked.rarity-legendary {
  border-color: rgba(245, 158, 11, 0.58);
  background: linear-gradient(155deg, var(--bg-card) 48%, rgba(255, 179, 64, 0.11));
}

.achv-card.is-claimable {
  border-color: rgba(255, 149, 0, 0.62);
  box-shadow: 0 0 0 1px rgba(255, 149, 0, 0.2), var(--shadow-card);
}

.achv-card.is-locked {
  background: var(--bg-elevated);
}

.achv-medal {
  position: relative;
  width: 62px;
  height: 62px;
  border-radius: 17px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  border: 1.5px solid var(--border-hairline);
  background: var(--bg-subtle);
  transition: transform 260ms var(--ease), box-shadow 260ms var(--ease);
}

.achv-card:hover .achv-medal {
  transform: translateY(-2px) scale(1.06);
}

.achv-card.is-unlocked .achv-medal.rarity-common {
  background: radial-gradient(circle at 35% 28%, rgba(255, 255, 255, 0.72), rgba(148, 163, 184, 0.16));
  border-color: rgba(148, 163, 184, 0.45);
}
[data-theme="dark"] .achv-card.is-unlocked .achv-medal.rarity-common {
  background: radial-gradient(circle at 35% 28%, rgba(255, 255, 255, 0.16), rgba(100, 116, 139, 0.22));
}

.achv-card.is-unlocked .achv-medal.rarity-rare {
  background: radial-gradient(circle at 35% 28%, rgba(94, 234, 212, 0.34), rgba(20, 150, 140, 0.14));
  border-color: rgba(20, 150, 140, 0.52);
  box-shadow: 0 8px 18px -10px rgba(20, 150, 140, 0.55);
}

.achv-card.is-unlocked .achv-medal.rarity-epic {
  background: radial-gradient(circle at 35% 28%, rgba(196, 181, 253, 0.38), rgba(124, 58, 237, 0.16));
  border-color: rgba(124, 58, 237, 0.52);
  box-shadow: 0 8px 20px -10px rgba(124, 58, 237, 0.55);
}

.achv-card.is-unlocked .achv-medal.rarity-legendary {
  background: radial-gradient(circle at 35% 28%, rgba(254, 240, 138, 0.52), rgba(245, 158, 11, 0.22));
  border-color: rgba(245, 158, 11, 0.68);
  box-shadow: 0 10px 24px -10px rgba(245, 158, 11, 0.65);
}

.achv-medal-img {
  width: 42px;
  height: 42px;
  object-fit: contain;
  user-select: none;
  pointer-events: none;
  transition: filter 220ms var(--ease), transform 220ms var(--ease);
}

.achv-card.is-locked .achv-medal-img {
  filter: grayscale(0.92) opacity(0.36);
}

.achv-lock-badge {
  position: absolute;
  right: -4px;
  bottom: -4px;
  width: 20px;
  height: 20px;
  border-radius: 999px;
  display: grid;
  place-items: center;
  background: var(--bg-card);
  border: 1px solid var(--border-strong);
  color: var(--text-muted);
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
}

.achv-pulse-dot {
  position: absolute;
  top: -3px;
  right: -3px;
  width: 11px;
  height: 11px;
  border-radius: 50%;
  background: #f59e0b;
  border: 2px solid var(--bg-card);
  box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.55);
  animation: achvPulse 1.8s ease-out infinite;
}

@keyframes achvPulse {
  0% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0.55); }
  70% { box-shadow: 0 0 0 7px rgba(245, 158, 11, 0); }
  100% { box-shadow: 0 0 0 0 rgba(245, 158, 11, 0); }
}

.achv-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.achv-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.achv-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.achv-rarity {
  flex-shrink: 0;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.achv-rarity.rarity-common {
  background: var(--bg-subtle);
  color: var(--text-secondary);
}
.achv-rarity.rarity-rare {
  background: var(--green-soft);
  color: var(--text-green);
}
.achv-rarity.rarity-epic {
  background: rgba(124, 58, 237, 0.12);
  color: #7c3aed;
}
[data-theme="dark"] .achv-rarity.rarity-epic {
  background: rgba(167, 139, 250, 0.18);
  color: #c4b5fd;
}
.achv-rarity.rarity-legendary {
  background: var(--amber-soft);
  color: var(--text-amber);
}

.achv-desc {
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.4;
}

.achv-rewards {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.achv-reward-chip {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 550;
  background: var(--bg-subtle);
  color: var(--text-secondary);
}
.achv-reward-chip.is-xp {
  background: var(--green-soft);
  color: var(--text-green);
}
.achv-reward-chip.is-coin {
  background: var(--amber-soft);
  color: var(--text-amber);
}

.achv-foot {
  margin-top: 4px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.achv-prog-wrap {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
}

.achv-prog-track {
  flex: 1;
  min-width: 60px;
  height: 6px;
  border-radius: 999px;
  background: var(--bg-segment);
  overflow: hidden;
}

.achv-prog-fill {
  height: 100%;
  border-radius: 999px;
  background: linear-gradient(90deg, var(--orange), var(--amber));
  transition: width 360ms var(--ease);
}

.achv-prog-num {
  font-size: 11.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.achv-claim-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 12px;
  border-radius: 999px;
  border: none;
  background: linear-gradient(135deg, var(--orange), #f59e0b);
  color: #ffffff;
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 140ms var(--ease), filter 140ms var(--ease);
}
.achv-claim-btn:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.06);
}
.achv-claim-btn:disabled {
  opacity: 0.65;
  cursor: progress;
}

.achv-claimed-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  font-weight: 550;
  color: var(--text-green);
}

.achv-empty {
  padding: 40px 20px;
  border-radius: 14px;
  border: 1px dashed var(--border-strong);
  text-align: center;
  color: var(--text-muted);
  font-size: 13.5px;
}

@media (max-width: 820px) {
  .achv-kpi-ribbon {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .achv-grid {
    grid-template-columns: 1fr;
  }
}
`;

export function AchievementsView({
  progression,
  loading,
  error,
  onRetry,
  onClaimReward
}: AchievementsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<string>('all');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkClaiming, setBulkClaiming] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const achievements = useMemo(() => progression?.achievements ?? [], [progression?.achievements]);

  const unlockedCount = useMemo(
    () => achievements.filter((a) => a.unlocked).length,
    [achievements]
  );

  const claimableList = useMemo(
    () => achievements.filter((a) => a.unlocked && !a.claimed),
    [achievements]
  );

  const hiddenUnlockedCount = useMemo(
    () => achievements.filter((a) => a.category === 'hidden' && a.unlocked).length,
    [achievements]
  );

  const hiddenTotalCount = useMemo(
    () => achievements.filter((a) => a.category === 'hidden').length,
    [achievements]
  );

  const earnedAchievementCoins = useMemo(
    () => achievements.filter((a) => a.claimed).reduce((sum, a) => sum + a.coinReward, 0),
    [achievements]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<string, { unlocked: number; total: number }> = {};
    for (const a of achievements) {
      const bucket = counts[a.category] ?? { unlocked: 0, total: 0 };
      bucket.total += 1;
      if (a.unlocked) bucket.unlocked += 1;
      counts[a.category] = bucket;
    }
    return counts;
  }, [achievements]);

  const filtered = useMemo(() => {
    return achievements.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (rarityFilter !== 'all' && a.rarity !== rarityFilter) return false;
      return true;
    });
  }, [achievements, categoryFilter, rarityFilter]);

  const handleClaimOne = async (a: AchievementItem) => {
    setLocalError(null);
    setBusyKey(a.claimKey);
    try {
      await onClaimReward(a.claimKey);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  };

  const handleClaimAll = async () => {
    if (claimableList.length === 0 || bulkClaiming) return;
    setLocalError(null);
    setBulkClaiming(true);
    try {
      for (const a of claimableList) {
        setBusyKey(a.claimKey);
        await onClaimReward(a.claimKey);
      }
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
      setBulkClaiming(false);
    }
  };

  if (loading && !progression) {
    return (
      <div className="view-loading" role="status">
        <div className="view-loading-spinner" aria-hidden="true" />
        <span>正在加载成就勋章馆…</span>
      </div>
    );
  }

  if (error && !progression) {
    return (
      <div className="inline-alert is-error" role="alert">
        <span>成就数据加载失败：{error}</span>
        <button type="button" className="btn-secondary" onClick={onRetry}>
          重试
        </button>
      </div>
    );
  }

  if (!progression) return null;

  const totalCount = achievements.length;
  const overallPct = totalCount > 0 ? Math.round((unlockedCount / totalCount) * 100) : 0;

  return (
    <div className="achv-page">
      <style>{ACHIEVEMENTS_SCOPED_CSS}</style>

      {(error || localError) && (
        <div className="inline-alert is-error" role="alert">
          <span>{localError ?? error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      {/* Header + Summary KPI Ribbon */}
      <section className="achv-hero">
        <div className="achv-hero-top">
          <div className="achv-title-group">
            <div className="achv-hero-badge" aria-hidden="true">
              <Trophy size={24} />
            </div>
            <div>
              <h1 className="achv-title">成就勋章馆</h1>
              <p className="achv-subtitle">
                点亮 30 枚专属立体勋章，记录速度、准度、毅力与十指进阶的高光时刻
              </p>
            </div>
          </div>

          {claimableList.length > 1 && (
            <button
              type="button"
              className="achv-claim-all-btn"
              disabled={bulkClaiming || busyKey !== null}
              onClick={() => void handleClaimAll()}
            >
              <Sparkles size={15} aria-hidden="true" />
              {bulkClaiming ? '正在领取…' : `一键全部领取 (${claimableList.length})`}
            </button>
          )}
        </div>

        <div className="achv-kpi-ribbon">
          <div className="achv-kpi-main">
            <div className="achv-kpi-main-row tabular">
              <div>
                <span className="achv-kpi-label">总成就进度 · </span>
                <span className="achv-kpi-big">
                  已解锁 {unlockedCount} <small>/ {totalCount}</small>
                </span>
              </div>
              <span className="achv-kpi-pct">{overallPct}%</span>
            </div>
            <div className="achv-overall-track">
              <div className="achv-overall-fill" style={{ width: `${overallPct}%` }} />
            </div>
          </div>

          <div className={`achv-kpi-cell tabular ${claimableList.length > 0 ? 'is-highlight' : ''}`}>
            <span className="achv-kpi-label">待领取奖励</span>
            <span className="achv-kpi-val">{claimableList.length} 项</span>
          </div>

          <div className="achv-kpi-cell tabular">
            <span className="achv-kpi-label">累计勋章积分</span>
            <span className="achv-kpi-val">
              {earnedAchievementCoins.toLocaleString()}
            </span>
          </div>

          <div className="achv-kpi-cell tabular">
            <span className="achv-kpi-label">隐藏彩蛋</span>
            <span className="achv-kpi-val">
              {hiddenUnlockedCount} / {hiddenTotalCount}
            </span>
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <section className="achv-filters" aria-label="成就筛选">
        <div className="achv-filter-row">
          <div className="achv-pill-group" role="tablist" aria-label="成就分类">
            {CATEGORY_OPTIONS.map((cat) => {
              const stats =
                cat.id === 'all'
                  ? { unlocked: unlockedCount, total: totalCount }
                  : (categoryCounts[cat.id] ?? { unlocked: 0, total: 0 });
              return (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={categoryFilter === cat.id}
                  className={`achv-pill ${categoryFilter === cat.id ? 'active' : ''}`}
                  onClick={() => setCategoryFilter(cat.id)}
                >
                  <span>{cat.label}</span>
                  <span className="achv-pill-count tabular">
                    {stats.unlocked}/{stats.total}
                  </span>
                </button>
              );
            })}
          </div>
          <span className="achv-result-count tabular">当前展示 {filtered.length} 枚</span>
        </div>

        <div className="achv-pill-group" role="tablist" aria-label="稀有度筛选">
          {RARITY_OPTIONS.map((rar) => (
            <button
              key={rar.id}
              type="button"
              role="tab"
              aria-selected={rarityFilter === rar.id}
              className={`achv-pill rarity-${rar.id} ${rarityFilter === rar.id ? 'active' : ''}`}
              onClick={() => setRarityFilter(rar.id)}
            >
              {rar.label}
            </button>
          ))}
        </div>
      </section>

      {/* Sculpted Medal Grid */}
      {filtered.length === 0 ? (
        <div className="achv-empty">当前筛选条件下暂无成就勋章</div>
      ) : (
        <section className="achv-grid" aria-label="成就列表">
          {filtered.map((a) => {
            const pct = a.target > 0 ? Math.min(100, Math.round((a.current / a.target) * 100)) : 0;
            const isClaiming = busyKey === a.claimKey;
            const claimable = a.unlocked && !a.claimed;
            const rarityLabel = RARITY_META[a.rarity]?.label ?? '普通';

            return (
              <article
                key={a.id}
                className={`achv-card rarity-${a.rarity} ${a.unlocked ? 'is-unlocked' : 'is-locked'} ${claimable ? 'is-claimable' : ''}`}
              >
                <div className={`achv-medal rarity-${a.rarity}`}>
                  <img
                    src={`/icons/achievements/${a.id}.svg`}
                    alt=""
                    className="achv-medal-img"
                    decoding="async"
                    draggable={false}
                  />
                  {!a.unlocked && (
                    <span className="achv-lock-badge" aria-hidden="true">
                      <Lock size={11} />
                    </span>
                  )}
                  {claimable && <span className="achv-pulse-dot" aria-hidden="true" />}
                </div>

                <div className="achv-body">
                  <div className="achv-head">
                    <span className="achv-name">{a.title}</span>
                    <span className={`achv-rarity rarity-${a.rarity}`}>{rarityLabel}</span>
                  </div>

                  <div className="achv-desc">{a.description}</div>

                  <div className="achv-rewards tabular">
                    <span className="achv-reward-chip is-xp">+{a.xpReward} XP</span>
                    <span className="achv-reward-chip is-coin">
                      <Coins size={11} aria-hidden="true" />+{a.coinReward} 积分
                    </span>
                  </div>

                  <div className="achv-foot tabular">
                    {a.claimed ? (
                      <span className="achv-claimed-tag">
                        <Check size={14} aria-hidden="true" />
                        已解锁并领取
                      </span>
                    ) : claimable ? (
                      <button
                        type="button"
                        className="achv-claim-btn"
                        disabled={isClaiming || bulkClaiming}
                        onClick={() => void handleClaimOne(a)}
                      >
                        {isClaiming ? '领取中…' : '领取奖励'}
                      </button>
                    ) : (
                      <div className="achv-prog-wrap">
                        <div className="achv-prog-track">
                          <div className="achv-prog-fill" style={{ width: `${pct}%` }} />
                        </div>
                        <span className="achv-prog-num">
                          {Math.min(a.current, a.target).toLocaleString()} / {a.target.toLocaleString()}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </section>
      )}
    </div>
  );
}
