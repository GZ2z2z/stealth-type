import { Engraving, Insignia, followLight } from '../components/CollectionArt';
import { Check, Coins, Crown, Lock, Sparkles, Trophy } from 'lucide-react';
import { memo, useCallback, useMemo, useState } from 'react';
import type { AchievementItem, ProgressionOverview } from '../types';
import { RARITY_META, RARITY_ORDER, normalizeRarity, type RarityTierKey } from '../utils/dashboard';

export interface AchievementsViewProps {
  progression: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onClaimReward: (claimKey: string) => Promise<void>;
}

const CATEGORY_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'rank', label: '段位荣誉' },
  { id: 'speed', label: '速度突破' },
  { id: 'accuracy', label: '精准掌控' },
  { id: 'streak', label: '坚持打卡' },
  { id: 'finger', label: '十指专项' },
  { id: 'wordbank', label: '词库探索' },
  { id: 'hidden', label: '隐藏彩蛋' }
] as const;

const RARITY_OPTIONS: Array<{ id: 'all' | RarityTierKey; label: string }> = [
  { id: 'all', label: '全部级别' },
  { id: 'common', label: '普通' },
  { id: 'rare', label: '稀有' },
  { id: 'epic', label: '史诗' },
  { id: 'legendary', label: '传说' }
];

interface AchievementCardProps {
  item: AchievementItem;
  eager: boolean;
  isClaiming: boolean;
  bulkClaiming: boolean;
  onClaim: (item: AchievementItem) => void;
}

const AchievementCard = memo(function AchievementCard({
  item: a,
  eager,
  isClaiming,
  bulkClaiming,
  onClaim
}: AchievementCardProps) {
  const rarity = normalizeRarity(a.rarity);
  const rarityLabel = RARITY_META[rarity].label;
  const pct = a.target > 0 ? Math.min(100, Math.floor((a.current / a.target) * 100)) : 0;
  const claimable = a.unlocked && !a.claimed;
  const isFinale = a.id === 'ach_rank_challenger';

  return (
    <article
      onPointerMove={followLight}
      className={`achv-card rarity-${rarity} ${a.unlocked ? 'is-unlocked' : 'is-locked'} ${claimable ? 'is-claimable' : ''} ${isFinale ? 'is-finale' : ''}`}
    >
      <Engraving tier={rarity}/>
      <div className={`achv-medal rarity-${rarity}`}>
        <img
          src={`/icons/achievements/${a.id}.png`}
          alt=""
          width={42}
          height={42}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          className="achv-medal-img"
          draggable={false}
        />
        <Insignia tier={rarity}/>
        {!a.unlocked && (
          <span className="achv-lock-badge" aria-hidden="true">
            <Lock size={11} />
          </span>
        )}
        {claimable && <span className="achv-pulse-dot" aria-hidden="true" />}
      </div>

      <div className="achv-body">
        <div className="achv-head">
          <span className="achv-name">
            {isFinale && <Crown size={13} className="achv-finale-icon" aria-hidden="true" />}
            {a.title}
          </span>
          <span className={`achv-rarity rarity-${rarity}`}>
            {isFinale ? '终极 · 传说' : rarityLabel}
          </span>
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
              onClick={() => onClaim(a)}
            >
              {isClaiming ? '领取中…' : '领取奖励'}
            </button>
          ) : (
            <div className="achv-prog-wrap">
              <div className="achv-prog-track">
                <div className={`achv-prog-fill rarity-${rarity}`} style={{ width: `${pct}%` }} />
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
});

export function AchievementsView({
  progression,
  loading,
  error,
  onRetry,
  onClaimReward
}: AchievementsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | RarityTierKey>('all');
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

  const rarityCounts = useMemo(() => {
    const counts: Record<RarityTierKey, { unlocked: number; total: number }> = {
      common: { unlocked: 0, total: 0 },
      rare: { unlocked: 0, total: 0 },
      epic: { unlocked: 0, total: 0 },
      legendary: { unlocked: 0, total: 0 }
    };
    for (const a of achievements) {
      const rar = normalizeRarity(a.rarity);
      counts[rar].total += 1;
      if (a.unlocked) counts[rar].unlocked += 1;
    }
    return counts;
  }, [achievements]);

  const filtered = useMemo(() => {
    return achievements.filter((a) => {
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (rarityFilter !== 'all' && normalizeRarity(a.rarity) !== rarityFilter) return false;
      return true;
    });
  }, [achievements, categoryFilter, rarityFilter]);

  const tierGroups = useMemo(() => {
    const order: readonly RarityTierKey[] =
      rarityFilter === 'all' ? RARITY_ORDER : [rarityFilter];
    return order
      .map((tier) => ({
        tier,
        meta: RARITY_META[tier],
        items: filtered.filter((a) => normalizeRarity(a.rarity) === tier)
      }))
      .filter((g) => g.items.length > 0);
  }, [filtered, rarityFilter]);

  const handleClaimOne = useCallback(async (a: AchievementItem) => {
    setLocalError(null);
    setBusyKey(a.claimKey);
    try {
      await onClaimReward(a.claimKey);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [onClaimReward]);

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
  let runningIdx = 0;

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
                按难度分为普通（白）、稀有（蓝）、史诗（紫）、传说（橙），共 {totalCount} 枚，终极目标：达到王者段位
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

        <div className="achv-pill-group" role="tablist" aria-label="难度级别筛选">
          {RARITY_OPTIONS.map((rar) => {
            const stats =
              rar.id === 'all'
                ? { unlocked: unlockedCount, total: totalCount }
                : rarityCounts[rar.id];
            return (
              <button
                key={rar.id}
                type="button"
                role="tab"
                aria-selected={rarityFilter === rar.id}
                className={`achv-pill rarity-${rar.id} ${rarityFilter === rar.id ? 'active' : ''}`}
                onClick={() => setRarityFilter(rar.id)}
              >
                {rar.id !== 'all' && <span className={`rarity-dot rarity-${rar.id}`} aria-hidden="true" />}
                <span>{rar.label}</span>
                <span className="achv-pill-count tabular">
                  {stats.unlocked}/{stats.total}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {tierGroups.length === 0 ? (
        <div className="achv-empty">当前筛选条件下暂无成就勋章</div>
      ) : (
        <div className="achv-tiers-stack">
          {tierGroups.map((group) => {
            const tierUnlocked = group.items.filter((a) => a.unlocked).length;
            return (
              <section
                key={group.tier}
                className={`achv-tier-section rarity-${group.tier}`}
                aria-label={`${group.meta.label}成就`}
              >
                <header className={`achv-tier-head rarity-${group.tier}`}>
                  <span className={`achv-tier-badge rarity-${group.tier}`}>
                    <span className={`rarity-dot rarity-${group.tier}`} aria-hidden="true" />
                    {group.meta.label} · {group.meta.colorName}
                  </span>
                  <span className="achv-tier-count tabular">
                    已解锁 {tierUnlocked} / {group.items.length}
                  </span>
                </header>

                <div className="achv-grid">
                  {group.items.map((a) => {
                    const idx = runningIdx++;
                    return (
                      <AchievementCard
                        key={a.id}
                        item={a}
                        eager={idx < 12}
                        isClaiming={busyKey === a.claimKey}
                        bulkClaiming={bulkClaiming}
                        onClaim={handleClaimOne}
                      />
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
