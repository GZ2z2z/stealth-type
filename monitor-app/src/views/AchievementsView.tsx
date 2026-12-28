import { Engraving, Insignia, followLight } from '../components/CollectionArt';
import {
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Crown,
  Gift,
  Lock,
  Navigation as LocateIcon,
  Pin,
  Repeat,
  Sparkles,
  Trophy
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { AchievementItem, JumpIntent, ProgressionOverview } from '../types';
import { RARITY_META, RARITY_ORDER, normalizeRarity, type RarityTierKey } from '../utils/dashboard';

export interface AchievementsViewProps {
  progression: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  jumpIntent?: JumpIntent | null;
  onConsumeJump?: () => void;
  onRetry: () => void;
  onClaimReward: (claimKey: string) => Promise<void>;
  onClaimStages: (familyId: string) => Promise<void>;
  onClaimAllAchievements: () => Promise<void>;
}

const CATEGORY_OPTIONS = [
  { id: 'all', label: '全部' },
  { id: 'rank', label: '段位荣誉' },
  { id: 'speed', label: '速度突破' },
  { id: 'accuracy', label: '精准掌控' },
  { id: 'streak', label: '坚持打卡' },
  { id: 'finger', label: '十指专项' },
  { id: 'wordbank', label: '词库探索' },
  { id: 'hidden', label: '隐藏收藏' }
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
  focused: boolean;
  onClaim: (item: AchievementItem) => void;
  onClaimMulti: (item: AchievementItem) => void;
}

const AchievementCard = memo(function AchievementCard({
  item: a,
  eager,
  isClaiming,
  bulkClaiming,
  focused,
  onClaim,
  onClaimMulti
}: AchievementCardProps) {
  const [expanded, setExpanded] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const rarity = normalizeRarity(a.rarity);
  const rarityLabel = RARITY_META[rarity].label;
  const pendingCount = a.pendingStageCount ?? (a.unlocked && !a.claimed ? 1 : 0);
  const claimable = pendingCount > 0;
  const isFinale = a.id === 'ach_rank_climb' && (a.stage ?? 1) >= 7;
  const isLowerBetter = Boolean(a.lowerIsBetter);
  const pct = isLowerBetter
    ? a.current > 0 && a.current <= a.target
      ? 100
      : a.current > 0
        ? Math.max(8, Math.min(95, Math.round((a.target / a.current) * 100)))
        : 0
    : a.target > 0
      ? Math.min(100, Math.floor((a.current / a.target) * 100))
      : 0;
  const iconId = a.legacyIconId || null;
  const showImg = Boolean(iconId && !imgFailed);
  const stages = a.stageProgress ?? [];

  return (
    <article
      id={`ach-card-${a.id}`}
      onPointerMove={followLight}
      className={`achv-card rarity-${rarity} ${a.unlocked ? 'is-unlocked' : 'is-locked'} ${claimable ? 'is-claimable' : ''} ${isFinale ? 'is-finale' : ''} ${focused ? 'v12-card-focus' : ''}`}
    >
      <Engraving tier={rarity} />
      <div className={`achv-medal rarity-${rarity}`}>
        {showImg ? (
          <img
            src={`/icons/achievements/${iconId}.png`}
            alt=""
            width={42}
            height={42}
            loading={eager ? 'eager' : 'lazy'}
            decoding="async"
            className="achv-medal-img"
            draggable={false}
            onError={() => setImgFailed(true)}
          />
        ) : (
          <span className="achv-vector-medal" aria-hidden="true">
            <Award size={22} />
          </span>
        )}
        <Insignia tier={rarity} />
        {!a.unlocked && !claimable && (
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

        <div className="achv-stage-meta tabular">
          {a.stageLabel && <span className="achv-stage-pill">{a.stageLabel}</span>}
          {a.isRepeatable && (
            <span className="achv-stage-pill is-repeat">
              <Repeat size={10} aria-hidden="true" />
              可轮回
            </span>
          )}
          {pendingCount > 0 && (
            <span className="achv-stage-pill is-pending">
              待领 {pendingCount} 阶
            </span>
          )}
          {(a.claimedStageCount ?? 0) > 0 && (
            <span className="achv-stage-pill">已领 {a.claimedStageCount} 阶</span>
          )}
          {stages.length > 0 && (
            <button
              type="button"
              className="achv-expand-btn"
              onClick={() => setExpanded((e) => !e)}
            >
              {expanded ? (
                <>收起阶梯 <ChevronUp size={11} style={{ verticalAlign: 'middle' }} /></>
              ) : (
                <>阶段阶梯 <ChevronDown size={11} style={{ verticalAlign: 'middle' }} /></>
              )}
            </button>
          )}
        </div>

        <div className="achv-desc">{a.description}</div>

        <div className="achv-rewards tabular">
          <span className="achv-reward-chip is-xp">+{a.xpReward} XP</span>
          <span className="achv-reward-chip is-coin">
            <Coins size={11} aria-hidden="true" />+{a.coinReward} 积分
          </span>
        </div>

        <div className="achv-foot tabular">
          {claimable ? (
            pendingCount > 1 ? (
              <button
                type="button"
                className="achv-claim-btn is-multi"
                disabled={isClaiming || bulkClaiming}
                onClick={() => onClaimMulti(a)}
              >
                {isClaiming ? '领取中…' : `一键领 ${pendingCount} 阶`}
              </button>
            ) : (
              <button
                type="button"
                className="achv-claim-btn"
                disabled={isClaiming || bulkClaiming}
                onClick={() => onClaim(a)}
              >
                {isClaiming ? '领取中…' : '领取奖励'}
              </button>
            )
          ) : a.claimed && !a.isRepeatable && a.maxStage && (a.claimedStageCount ?? 0) >= a.maxStage ? (
            <span className="achv-claimed-tag">
              <Check size={14} aria-hidden="true" />
              全阶段已领取
            </span>
          ) : (
            <div className="achv-prog-wrap">
              <div className="achv-prog-track">
                <div className={`achv-prog-fill rarity-${rarity}`} style={{ width: `${pct}%` }} />
              </div>
              <span className="achv-prog-num">
                {isLowerBetter
                  ? a.current > 0
                    ? `当前 ${a.current} / 目标 ≤ ${a.target} ${a.unit ?? 'ms'}`
                    : `待采集 / 目标 ≤ ${a.target} ${a.unit ?? 'ms'}`
                  : `${Math.min(a.current, a.target).toLocaleString()} / ${a.target.toLocaleString()}`}
              </span>
            </div>
          )}
        </div>
      </div>

      {expanded && stages.length > 0 && (
        <div className="achv-stages-drawer tabular">
          {stages.map((st) => (
            <div key={st.stage} className={`achv-stage-node is-${st.status}`}>
              <strong>
                {st.isRepeat ? `轮回` : `阶段 ${st.stage}`}
                {st.status === 'claimed' ? ' · 已领' : st.status === 'claimable' ? ' · 可领' : ''}
              </strong>
              <span>目标 {isLowerBetter ? `≤${st.target}` : st.target.toLocaleString()}{a.unit ?? ''}</span>
              <span>+{st.xpReward} XP / +{st.coinReward} 积分</span>
            </div>
          ))}
        </div>
      )}
    </article>
  );
});

export function AchievementsView({
  progression,
  loading,
  error,
  jumpIntent,
  onConsumeJump,
  onRetry,
  onClaimReward,
  onClaimStages,
  onClaimAllAchievements
}: AchievementsViewProps) {
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [rarityFilter, setRarityFilter] = useState<'all' | RarityTierKey>('all');
  const [onlyClaimable, setOnlyClaimable] = useState(false);
  const [pinClaimable, setPinClaimable] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [bulkClaiming, setBulkClaiming] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [focusedId, setFocusedId] = useState<string | null>(null);
  const filterKey = `${categoryFilter}|${rarityFilter}|${onlyClaimable ? 1 : 0}|${pinClaimable ? 1 : 0}`;
  const [mountWindow, setMountWindow] = useState<{ key: string; count: number }>({
    key: filterKey,
    count: 24
  });
  if (mountWindow.key !== filterKey) {
    setMountWindow({ key: filterKey, count: 24 });
  }
  const mountedCount = mountWindow.key === filterKey ? mountWindow.count : 24;
  const pinClaimableRef = useRef(pinClaimable);
  pinClaimableRef.current = pinClaimable;
  const focusTimerRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const locateTimerRef = useRef<number | null>(null);
  const jumpTimerRef = useRef<number | null>(null);
  const locateIdxRef = useRef(0);

  useEffect(() => {
    return () => {
      if (focusTimerRef.current !== null) {
        window.clearTimeout(focusTimerRef.current);
        focusTimerRef.current = null;
      }
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
        scrollTimerRef.current = null;
      }
      if (locateTimerRef.current !== null) {
        window.clearTimeout(locateTimerRef.current);
        locateTimerRef.current = null;
      }
      if (jumpTimerRef.current !== null) {
        window.clearTimeout(jumpTimerRef.current);
        jumpTimerRef.current = null;
      }
    };
  }, []);

  const achievements = useMemo(() => progression?.achievements ?? [], [progression?.achievements]);

  const claimableList = useMemo(
    () => achievements.filter((a) => (a.pendingStageCount ?? (a.unlocked && !a.claimed ? 1 : 0)) > 0),
    [achievements]
  );

  const totalPendingStages = useMemo(
    () => claimableList.reduce((sum, a) => sum + (a.pendingStageCount ?? 1), 0),
    [claimableList]
  );

  const unlockedCount = useMemo(
    () => achievements.filter((a) => a.unlocked || (a.claimedStageCount ?? 0) > 0).length,
    [achievements]
  );

  const totalClaimedStages = useMemo(
    () => achievements.reduce((sum, a) => sum + (a.claimedStageCount ?? (a.claimed ? 1 : 0)), 0),
    [achievements]
  );

  const hiddenUnlockedCount = useMemo(
    () =>
      achievements.filter(
        (a) => a.category === 'hidden' && (a.unlocked || (a.claimedStageCount ?? 0) > 0)
      ).length,
    [achievements]
  );

  const hiddenTotalCount = useMemo(
    () => achievements.filter((a) => a.category === 'hidden').length,
    [achievements]
  );

  const earnedAchievementCoins = useMemo(
    () =>
      achievements.reduce(
        (sum, a) => sum + (a.totalCoinsEarned ?? (a.claimed ? a.coinReward : 0)),
        0
      ),
    [achievements]
  );

  const scrollFocusCard = useCallback((id: string) => {
    const targetFilterKey = `all|all|0|${pinClaimableRef.current ? 1 : 0}`;
    setCategoryFilter('all');
    setRarityFilter('all');
    setOnlyClaimable(false);
    setMountWindow({ key: targetFilterKey, count: Number.MAX_SAFE_INTEGER });
    setFocusedId(id);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      scrollTimerRef.current = null;
      const el = document.getElementById(`ach-card-${id}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 40);
    if (focusTimerRef.current !== null) {
      window.clearTimeout(focusTimerRef.current);
    }
    focusTimerRef.current = window.setTimeout(() => {
      focusTimerRef.current = null;
      setFocusedId((cur) => (cur === id ? null : cur));
    }, 1800);
  }, []);

  useEffect(() => {
    if (!jumpIntent || jumpIntent.tab !== 'achievements') return;
    if (jumpIntent.filter === 'claimable') {
      setCategoryFilter('all');
      setRarityFilter('all');
      setOnlyClaimable(true);
    }
    if (jumpIntent.targetId) {
      const targetId = jumpIntent.targetId;
      setCategoryFilter('all');
      setRarityFilter('all');
      setOnlyClaimable(false);
      if (jumpTimerRef.current !== null) {
        window.clearTimeout(jumpTimerRef.current);
      }
      jumpTimerRef.current = window.setTimeout(() => {
        jumpTimerRef.current = null;
        scrollFocusCard(targetId);
      }, 80);
    }
    onConsumeJump?.();
  }, [jumpIntent, onConsumeJump, scrollFocusCard]);

  const handleLocateNext = () => {
    if (claimableList.length === 0) return;
    const target = claimableList[locateIdxRef.current % claimableList.length]!;
    locateIdxRef.current = (locateIdxRef.current + 1) % claimableList.length;
    setCategoryFilter('all');
    setRarityFilter('all');
    setOnlyClaimable(false);
    if (locateTimerRef.current !== null) {
      window.clearTimeout(locateTimerRef.current);
    }
    locateTimerRef.current = window.setTimeout(() => {
      locateTimerRef.current = null;
      scrollFocusCard(target.id);
    }, 40);
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, { unlocked: number; total: number }> = {};
    for (const a of achievements) {
      const bucket = counts[a.category] ?? { unlocked: 0, total: 0 };
      bucket.total += 1;
      if (a.unlocked || (a.claimedStageCount ?? 0) > 0) bucket.unlocked += 1;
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
      if (a.unlocked || (a.claimedStageCount ?? 0) > 0) counts[rar].unlocked += 1;
    }
    return counts;
  }, [achievements]);

  const filtered = useMemo(() => {
    const list = achievements.filter((a) => {
      const pending = a.pendingStageCount ?? (a.unlocked && !a.claimed ? 1 : 0);
      if (onlyClaimable && pending === 0) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (rarityFilter !== 'all' && normalizeRarity(a.rarity) !== rarityFilter) return false;
      return true;
    });
    if (!pinClaimable) return list;
    return [...list].sort((x, y) => {
      const xp = (x.pendingStageCount ?? (x.unlocked && !x.claimed ? 1 : 0)) > 0 ? 0 : 1;
      const yp = (y.pendingStageCount ?? (y.unlocked && !y.claimed ? 1 : 0)) > 0 ? 0 : 1;
      return xp - yp;
    });
  }, [achievements, categoryFilter, rarityFilter, onlyClaimable, pinClaimable]);

  const tierGroups = useMemo(() => {
    if (pinClaimable && onlyClaimable) {
      const filteredPendingStages = filtered.reduce(
        (sum, a) => sum + (a.pendingStageCount ?? (a.unlocked && !a.claimed ? 1 : 0)),
        0
      );
      return filtered.length > 0
        ? [{ tier: 'legendary' as RarityTierKey, meta: { ...RARITY_META.legendary, label: '待领取奖励', colorName: `${filteredPendingStages} 阶` }, items: filtered }]
        : [];
    }
    const order: readonly RarityTierKey[] = rarityFilter === 'all' ? RARITY_ORDER : [rarityFilter];
    return order
      .map((tier) => ({
        tier,
        meta: RARITY_META[tier],
        items: filtered.filter((a) => normalizeRarity(a.rarity) === tier)
      }))
      .filter((g) => g.items.length > 0);
  }, [filtered, rarityFilter, pinClaimable, onlyClaimable]);

  const totalFilteredCount = filtered.length;
  useEffect(() => {
    if (mountedCount >= totalFilteredCount) return;
    const rafId = window.requestAnimationFrame(() => {
      setMountWindow((prev) => {
        if (prev.key !== filterKey) return prev;
        return prev.count >= totalFilteredCount
          ? prev
          : { key: filterKey, count: Math.min(totalFilteredCount, prev.count + 12) };
      });
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [filterKey, mountedCount, totalFilteredCount]);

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

  const handleClaimMulti = useCallback(async (a: AchievementItem) => {
    setLocalError(null);
    setBusyKey(a.id);
    try {
      await onClaimStages(a.id);
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyKey(null);
    }
  }, [onClaimStages]);

  const handleClaimAll = async () => {
    if (claimableList.length === 0 || bulkClaiming) return;
    setLocalError(null);
    setBulkClaiming(true);
    try {
      await onClaimAllAchievements();
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : String(err));
    } finally {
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
                共 {totalCount} 个独立多阶段成就家族（累积类支持无限轮回 ∞），阶段越高稀有度边框与奖励越丰厚
              </p>
            </div>
          </div>

          {claimableList.length > 0 && (
            <button
              type="button"
              className="achv-claim-all-btn"
              disabled={bulkClaiming || busyKey !== null}
              onClick={() => void handleClaimAll()}
            >
              <Sparkles size={15} aria-hidden="true" />
              {bulkClaiming ? '正在领取…' : `一键全部领取 (${totalPendingStages} 阶)`}
            </button>
          )}
        </div>

        <div className="achv-kpi-ribbon">
          <div className="achv-kpi-main">
            <div className="achv-kpi-main-row tabular">
              <div>
                <span className="achv-kpi-label">家族激活进度 · </span>
                <span className="achv-kpi-big">
                  已开启 {unlockedCount} <small>/ {totalCount}</small>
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
            <span className="achv-kpi-val">
              {claimableList.length} 项 / {totalPendingStages} 阶
            </span>
          </div>

          <div className="achv-kpi-cell tabular">
            <span className="achv-kpi-label">累计已领阶段</span>
            <span className="achv-kpi-val">
              {totalClaimedStages} 阶 · {earnedAchievementCoins.toLocaleString()} 积分
            </span>
          </div>

          <div className="achv-kpi-cell tabular">
            <span className="achv-kpi-label">隐藏收藏</span>
            <span className="achv-kpi-val">
              {hiddenUnlockedCount} / {hiddenTotalCount}
            </span>
          </div>
        </div>
      </section>

      {claimableList.length > 0 && (
        <div className="v12-guide-strip" role="region" aria-label="待领取成就快速指引">
          <div className="v12-guide-chips">
            <span className="v12-guide-title">
              <Gift size={14} aria-hidden="true" />
              你有 {claimableList.length} 个成就（共 {totalPendingStages} 阶）等待领取
            </span>
            {claimableList.slice(0, 4).map((a) => (
              <button
                key={a.id}
                type="button"
                className="v12-guide-chip is-ready"
                onClick={() => scrollFocusCard(a.id)}
              >
                {a.title}
              </button>
            ))}
          </div>
          <button
            type="button"
            className="v12-btn-claim-all"
            disabled={bulkClaiming}
            onClick={() => void handleClaimAll()}
          >
            <Sparkles size={13} aria-hidden="true" />
            一键领完 {totalPendingStages} 阶
          </button>
        </div>
      )}

      <section className="achv-filters" aria-label="成就筛选">
        <div className="achv-filter-row">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div role="group" aria-label="快捷筛选">
              <button
                type="button"
                aria-pressed={onlyClaimable}
                className={`achv-pill is-claimable-filter ${onlyClaimable ? 'active' : ''}`}
                onClick={() => setOnlyClaimable((v) => !v)}
              >
                <Gift size={12} aria-hidden="true" />
                <span>待领取</span>
                <span className="achv-pill-count tabular">{claimableList.length}</span>
              </button>
            </div>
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
                    aria-selected={categoryFilter === cat.id && !onlyClaimable}
                    className={`achv-pill ${categoryFilter === cat.id && !onlyClaimable ? 'active' : ''}`}
                    onClick={() => {
                      setOnlyClaimable(false);
                      setCategoryFilter(cat.id);
                    }}
                  >
                    <span>{cat.label}</span>
                    <span className="achv-pill-count tabular">
                      {stats.unlocked}/{stats.total}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              className={`achv-pin-toggle ${pinClaimable ? 'active' : ''}`}
              onClick={() => setPinClaimable((p) => !p)}
            >
              <Pin size={12} aria-hidden="true" />
              待领取置顶
            </button>
            <span className="achv-result-count tabular">当前展示 {filtered.length} 项</span>
          </div>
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
          {(() => {
            let remainingBudget = mountedCount;
            return tierGroups.map((group) => {
              const take = Math.max(0, Math.min(group.items.length, remainingBudget));
              remainingBudget -= take;
              const visibleItems = take === group.items.length ? group.items : group.items.slice(0, take);
              if (visibleItems.length === 0) return null;
              const tierUnlocked = group.items.filter((a) => a.unlocked || (a.claimedStageCount ?? 0) > 0).length;
              return (
                <section
                  key={`${group.tier}-${group.meta.label}`}
                  className={`achv-tier-section rarity-${group.tier}`}
                  aria-label={`${group.meta.label}成就`}
                >
                  <header className={`achv-tier-head rarity-${group.tier}`}>
                    <span className={`achv-tier-badge rarity-${group.tier}`}>
                      <span className={`rarity-dot rarity-${group.tier}`} aria-hidden="true" />
                      {group.meta.label} · {group.meta.colorName}
                    </span>
                    <span className="achv-tier-count tabular">
                      已开启 {tierUnlocked} / {group.items.length}
                    </span>
                  </header>
                  <div className="achv-grid">
                    {visibleItems.map((item) => {
                      const eager = runningIdx < 12;
                      runningIdx += 1;
                      return (
                        <AchievementCard
                          key={item.id}
                          item={item}
                          eager={eager}
                          isClaiming={busyKey === item.claimKey || busyKey === item.id}
                          bulkClaiming={bulkClaiming}
                          focused={focusedId === item.id}
                          onClaim={handleClaimOne}
                          onClaimMulti={handleClaimMulti}
                        />
                      );
                    })}
                  </div>
                </section>
              );
            });
          })()}
        </div>
      )}

      {claimableList.length > 0 && (
        <button
          type="button"
          className="v12-locate-fab tabular"
          onClick={handleLocateNext}
          title="平滑滚动定位到下一个待领取成就"
        >
          <LocateIcon size={14} aria-hidden="true" />
          定位下一项待领 ({claimableList.length})
        </button>
      )}
    </div>
  );
}
