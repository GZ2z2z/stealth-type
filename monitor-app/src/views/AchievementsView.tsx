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
      {(error || localError) && (
        <div className="inline-alert is-error" role="alert">
          <span>{localError ?? error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      <section className="achv-hero">
        <div className="achv-hero-top">
          <div className="achv-title-group">
            <div className="achv-hero-badge" aria-hidden="true">
              <Trophy size={24} />
            </div>
            <div>
              <h1 className="achv-title">成就勋章馆</h1>
              <p className="achv-subtitle">
                点亮 {totalCount} 枚专属立体勋章，记录速度、准度、毅力与十指进阶的高光时刻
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
            <span className="achv-kpi-val">{earnedAchievementCoins.toLocaleString()}</span>
          </div>

          <div className="achv-kpi-cell tabular">
            <span className="achv-kpi-label">隐藏彩蛋</span>
            <span className="achv-kpi-val">
              {hiddenUnlockedCount} / {hiddenTotalCount}
            </span>
          </div>
        </div>
      </section>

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
                    width={42}
                    height={42}
                    loading="lazy"
                    decoding="async"
                    className="achv-medal-img"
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
