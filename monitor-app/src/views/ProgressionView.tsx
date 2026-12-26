import {
  ArrowRight,
  Award,
  BookOpen,
  CalendarCheck,
  Check,
  Coins,
  Crown,
  Flame,
  Gift,
  Hand,
  Lock,
  Moon,
  Shield,
  Sparkles,
  Target,
  Trophy,
  Zap
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { RankEmblem } from '../components/RankEmblem';
import type {
  AchievementItem,
  ProgressionOverview,
  QuestItem,
  RewardItem
} from '../types';

interface ProgressionViewProps {
  data: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  busyKey: string | null;
  toast: { kind: 'ok' | 'err'; text: string } | null;
  onRetry: () => void;
  onClaimCheckin: () => void;
  onClaimReward: (claimKey: string) => void;
  onPurchaseItem: (itemId: string) => void;
  onEquipItem: (itemId: string) => void;
  onStartPractice: (bankId?: string) => void;
}

const ACH_CATEGORIES = [
  { id: 'all', label: '全部' },
  { id: 'speed', label: '速度突破' },
  { id: 'accuracy', label: '精准掌控' },
  { id: 'streak', label: '坚持打卡' },
  { id: 'finger', label: '十指专项' },
  { id: 'wordbank', label: '词库探索' },
  { id: 'hidden', label: '隐藏彩蛋' }
] as const;

const RARITY_LABELS: Record<string, string> = {
  common: '普通',
  rare: '稀有',
  epic: '史诗',
  legendary: '传说'
};

const REWARD_GROUPS = [
  { id: 'all', label: '全部' },
  { id: 'hand_material', label: '3D 手部材质' },
  { id: 'desk_theme', label: '工作室桌垫' },
  { id: 'sound_pack', label: '机械轴音效' },
  { id: 'rank_frame', label: '段位框' },
  { id: 'consumable', label: '道具' }
] as const;

function AchievementIcon({ icon }: { icon: string }) {
  switch (icon) {
    case 'zap':
    case 'bolt':
      return <Zap size={18} aria-hidden="true" />;
    case 'flame':
      return <Flame size={18} aria-hidden="true" />;
    case 'target':
      return <Target size={18} aria-hidden="true" />;
    case 'crown':
      return <Crown size={18} aria-hidden="true" />;
    case 'calendar':
      return <CalendarCheck size={18} aria-hidden="true" />;
    case 'hand':
      return <Hand size={18} aria-hidden="true" />;
    case 'book':
      return <BookOpen size={18} aria-hidden="true" />;
    case 'moon':
      return <Moon size={18} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles size={18} aria-hidden="true" />;
    default:
      return <Trophy size={18} aria-hidden="true" />;
  }
}

export function ProgressionView({
  data,
  loading,
  error,
  theme,
  busyKey,
  toast,
  onRetry,
  onClaimCheckin,
  onClaimReward,
  onPurchaseItem,
  onEquipItem,
  onStartPractice
}: ProgressionViewProps) {
  const [achFilter, setAchFilter] = useState<string>('all');
  const [rewardFilter, setRewardFilter] = useState<string>('all');

  const achievements = data?.achievements ?? [];
  const filteredAchievements = useMemo(() => {
    if (achFilter === 'all') return achievements;
    return achievements.filter((a) => a.category === achFilter);
  }, [achievements, achFilter]);

  const rewards = data?.rewards ?? [];
  const filteredRewards = useMemo(() => {
    if (rewardFilter === 'all') return rewards;
    return rewards.filter((r) => r.category === rewardFilter);
  }, [rewards, rewardFilter]);

  const unlockedAchCount = useMemo(
    () => achievements.filter((a) => a.unlocked).length,
    [achievements]
  );

  if (loading && !data) {
    return (
      <div className="view-loading" role="status">
        <div className="view-loading-spinner" aria-hidden="true" />
        <span>正在加载成长档案…</span>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="inline-alert is-error" role="alert">
        <span>成长档案加载失败：{error}</span>
        <button type="button" className="btn-secondary" onClick={onRetry}>
          重试
        </button>
      </div>
    );
  }

  if (!data) {
    return null;
  }

  const rankPct = Math.round(Math.min(1, Math.max(0, data.rank.progress)) * 100);
  const levelPct =
    data.levelNextXp > 0
      ? Math.round(Math.min(1, Math.max(0, data.levelXp / data.levelNextXp)) * 100)
      : 100;

  const renderQuestCard = (q: QuestItem) => {
    const pct = q.target > 0 ? Math.min(100, Math.round((q.current / q.target) * 100)) : 0;
    const isClaiming = busyKey === q.claimKey;
    return (
      <div
        key={q.claimKey}
        className={`quest-item ${q.completed && !q.claimed ? 'is-claimable' : ''} ${q.claimed ? 'is-claimed' : ''}`}
      >
        <div className="quest-item-head">
          <div className="quest-item-copy">
            <div className="quest-item-title">{q.title}</div>
            <div className="quest-item-desc">{q.description}</div>
          </div>
          <div className="quest-item-action">
            {q.claimed ? (
              <span className="status-pill is-done">
                <Check size={13} aria-hidden="true" />
                已领取
              </span>
            ) : q.completed ? (
              <button
                type="button"
                className="claim-btn"
                disabled={isClaiming}
                onClick={() => onClaimReward(q.claimKey)}
              >
                {isClaiming ? '领取中…' : `领取 +${q.xpReward} XP`}
              </button>
            ) : (
              <button
                type="button"
                className="go-btn"
                onClick={() => onStartPractice(q.targetBankId ?? undefined)}
              >
                去完成
                <ArrowRight size={13} aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
        <div className="quest-bar-row tabular">
          <div className="prog-track">
            <div className="prog-fill" style={{ width: `${pct}%` }} />
          </div>
          <span className="quest-progress-text">
            {Math.min(q.current, q.target).toLocaleString()} / {q.target.toLocaleString()} {q.unit}
          </span>
          <span className="quest-reward-meta">
            +{q.xpReward} XP · +{q.coinReward} 积分
          </span>
        </div>
      </div>
    );
  };

  const renderAchievementCard = (a: AchievementItem) => {
    const pct = a.target > 0 ? Math.min(100, Math.round((a.current / a.target) * 100)) : 0;
    const isClaiming = busyKey === a.claimKey;
    const rarityLabel = RARITY_LABELS[a.rarity] ?? '普通';
    return (
      <div
        key={a.id}
        className={`ach-card rarity-${a.rarity} ${a.unlocked ? 'is-unlocked' : 'is-locked'} ${a.unlocked && !a.claimed ? 'is-claimable' : ''}`}
      >
        <div className={`ach-icon rarity-${a.rarity}`}>
          {a.unlocked ? <AchievementIcon icon={a.icon} /> : <Lock size={16} aria-hidden="true" />}
        </div>
        <div className="ach-body">
          <div className="ach-head">
            <span className="ach-title">{a.title}</span>
            <span className={`rarity-pill rarity-${a.rarity}`}>
              {rarityLabel} · +{a.xpReward} XP
            </span>
          </div>
          <div className="ach-desc">{a.description}</div>
          <div className="ach-foot tabular">
            {a.claimed ? (
              <span className="text-good">已解锁并领取 (+{a.coinReward} 积分)</span>
            ) : a.unlocked ? (
              <button
                type="button"
                className="claim-btn is-sm"
                disabled={isClaiming}
                onClick={() => onClaimReward(a.claimKey)}
              >
                {isClaiming ? '领取中…' : `领取 +${a.xpReward} XP / +${a.coinReward} 积分`}
              </button>
            ) : (
              <>
                <div className="prog-track is-thin">
                  <div className="prog-fill" style={{ width: `${pct}%` }} />
                </div>
                <span className="text-muted">
                  {a.current.toLocaleString()} / {a.target.toLocaleString()}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderRewardCard = (item: RewardItem) => {
    const isBusy = busyKey === item.id;
    const canAfford = data.coins >= item.costCoins;
    const isShield = item.id === 'streak_shield';
    return (
      <div
        key={item.id}
        className={`vault-item ${item.equipped ? 'is-equipped' : ''} ${item.unlocked ? 'is-unlocked' : ''}`}
      >
        <div className="vault-item-copy">
          <div className="vault-item-head">
            <span className="vault-item-name">{item.name}</span>
            {isShield && (
              <span className="vault-qty tabular">拥有 ×{data.streakShields}</span>
            )}
          </div>
          <div className="vault-item-desc">{item.description}</div>
        </div>
        <div className="vault-item-action">
          {item.category === 'consumable' ? (
            <button
              type="button"
              className="btn-primary is-compact"
              disabled={isBusy || !canAfford}
              onClick={() => onPurchaseItem(item.id)}
            >
              {isBusy ? '兑换中…' : `${item.costCoins} 积分`}
            </button>
          ) : item.equipped ? (
            <span className="status-pill is-done">
              <Check size={13} aria-hidden="true" />
              已装备
            </span>
          ) : item.unlocked ? (
            <button
              type="button"
              className="btn-secondary is-compact"
              disabled={isBusy}
              onClick={() => onEquipItem(item.id)}
            >
              {isBusy ? '装备中…' : '立即装备'}
            </button>
          ) : (
            <button
              type="button"
              className="btn-primary is-compact"
              disabled={isBusy || !canAfford}
              title={canAfford ? `消耗 ${item.costCoins} 键力积分兑换` : '键力积分不足'}
              onClick={() => onPurchaseItem(item.id)}
            >
              {isBusy ? '解锁中…' : `${item.costCoins} 积分`}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="progression-page">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`inline-alert ${toast.kind === 'err' ? 'is-error' : 'is-celebrate'}`}
        >
          <span>{toast.text}</span>
        </div>
      )}

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      {/* 1. Pure Light / Pure Carbon Dark Rank Hero */}
      <section className="rank-hero stagger-1">
        <div className="rank-hero-main">
          <RankEmblem
            tierId={data.rank.tierId}
            frameId={data.equipped.rankFrame}
            size={74}
            theme={theme}
            label={`${data.rank.tierName} ${data.rank.division} 段位徽章`}
          />
          <div className="rank-hero-info">
            <div className="rank-hero-title-row">
              <h1 className="rank-hero-title">
                {data.rank.tierName}
                {data.rank.division ? ` ${data.rank.division}` : ''} · {data.rank.title}
              </h1>
              <span className="coin-pill tabular">
                <Coins size={14} aria-hidden="true" />
                键力积分 {data.coins.toLocaleString()}
              </span>
              <span className="level-pill tabular">
                Lv.{data.level} ({levelPct}%)
              </span>
            </div>
            <div className="rank-hero-sub tabular">
              <span>
                {data.rank.rp.toLocaleString()} / {data.rank.nextTierRp.toLocaleString()} RP
              </span>
              <span>·</span>
              <span>累计 {data.totalXp.toLocaleString()} XP</span>
              <span>·</span>
              <span>
                连胜 {data.streakDays} 天（最高 {data.bestStreakDays} 天）
              </span>
              <span>·</span>
              <span className="inline-flex-gap">
                <Shield size={13} aria-hidden="true" />
                保护卡 ×{data.streakShields}
              </span>
            </div>
            <div className="rank-rp-track">
              <div className="rank-rp-fill" style={{ width: `${rankPct}%` }}>
                <span className="rank-rp-shimmer" aria-hidden="true" />
              </div>
            </div>
          </div>
        </div>

        {/* 7-Tier Rank Ladder */}
        <div className="rank-ladder" aria-label="七大段位阶梯">
          {data.rankLadder.map((tier, idx) => (
            <div key={tier.tierId} className="rank-ladder-item">
              <span
                className={`rank-ladder-pill ${tier.current ? 'is-current' : tier.unlocked ? 'is-unlocked' : ''}`}
                title={`${tier.title}（${tier.minRp.toLocaleString()} RP 起）`}
              >
                {tier.name}
                {tier.current && data.rank.division ? ` ${data.rank.division}` : ''}
                {tier.unlocked && !tier.current ? ' ✓' : ''}
              </span>
              {idx < data.rankLadder.length - 1 && (
                <span className="rank-ladder-arrow" aria-hidden="true">
                  →
                </span>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* 2. Daily Check-in + Daily/Weekly Quests */}
      <section className="prog-row-two stagger-2">
        <div className="card checkin-card">
          <div className="section-head">
            <div className="head-with-pills">
              <h2>每日 7 天打卡</h2>
              <span className="soft-pill is-amber tabular">连续 {data.streakDays} 天</span>
              <span className="soft-pill tabular">保护卡 ×{data.streakShields}</span>
            </div>
            <button
              type="button"
              className={`checkin-cta ${data.checkedInToday ? 'is-done' : ''}`}
              disabled={data.checkedInToday || busyKey === 'checkin'}
              onClick={onClaimCheckin}
            >
              {data.checkedInToday
                ? '今日已打卡 ✓'
                : busyKey === 'checkin'
                  ? '打卡中…'
                  : '立即打卡'}
            </button>
          </div>
          <div className="checkin-grid">
            {data.checkinWeek.map((d) => (
              <div
                key={d.day}
                className={`checkin-day is-${d.status} ${d.isBonusChest ? 'is-chest' : ''}`}
              >
                <span className="checkin-day-label">{d.label}</span>
                <span className="checkin-day-icon" aria-hidden="true">
                  {d.status === 'claimed' ? (
                    <Check size={16} />
                  ) : d.isBonusChest ? (
                    <Gift size={16} />
                  ) : d.status === 'today' ? (
                    <Sparkles size={16} />
                  ) : (
                    <Award size={15} />
                  )}
                </span>
                <span className="checkin-day-xp tabular">
                  {d.isBonusChest ? '宝箱' : `+${d.xpReward}`}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div className="card quests-card">
          <div className="section-head">
            <h2>每日 & 每周任务</h2>
            <span className="tabular">
              每日 {data.dailyQuests.filter((q) => q.completed).length}/{data.dailyQuests.length} · 每周{' '}
              {data.weeklyQuests.filter((q) => q.completed).length}/{data.weeklyQuests.length}
            </span>
          </div>
          <div className="quests-stack">
            {data.dailyQuests.map(renderQuestCard)}
            {data.weeklyQuests.map(renderQuestCard)}
          </div>
        </div>
      </section>

      {/* 3. Career Milestones Timeline */}
      <section className="card milestones-card stagger-2">
        <div className="section-head">
          <h2>生涯里程碑</h2>
          <span className="tabular">
            已达成 {data.milestones.filter((m) => m.unlocked).length} / {data.milestones.length}
          </span>
        </div>
        <div className="milestones-grid">
          {data.milestones.map((m) => {
            const pct = m.target > 0 ? Math.min(100, Math.round((m.current / m.target) * 100)) : 0;
            const isClaiming = busyKey === m.claimKey;
            return (
              <div
                key={m.id}
                className={`milestone-tile ${m.claimed ? 'is-claimed' : m.unlocked ? 'is-claimable' : ''}`}
              >
                <div className="milestone-head">
                  <span className="milestone-title">{m.title}</span>
                  <span className="milestone-pct tabular">{pct}%</span>
                </div>
                <div className="milestone-desc">{m.description}</div>
                <div className="prog-track is-thin">
                  <div className="prog-fill" style={{ width: `${pct}%` }} />
                </div>
                <div className="milestone-foot tabular">
                  {m.claimed ? (
                    <span className="text-good">已领 +{m.xpReward} XP</span>
                  ) : m.unlocked ? (
                    <button
                      type="button"
                      className="claim-btn is-xs"
                      disabled={isClaiming}
                      onClick={() => onClaimReward(m.claimKey)}
                    >
                      {isClaiming ? '…' : `领取 +${m.coinReward}积分`}
                    </button>
                  ) : (
                    <span className="text-muted">
                      奖励 +{m.xpReward} XP · +{m.coinReward} 积分
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Multi-Category Achievements Gallery + Rewards Vault */}
      <section className="prog-bottom-grid stagger-3">
        <div className="card achievements-card">
          <div className="section-head" style={{ flexWrap: 'wrap' }}>
            <div className="head-with-pills">
              <h2>成就墙</h2>
              <span className="soft-pill tabular">
                已解锁 {unlockedAchCount} / {achievements.length}
              </span>
            </div>
            <div className="pill-filter-bar" role="tablist" aria-label="成就分类筛选">
              {ACH_CATEGORIES.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  role="tab"
                  aria-selected={achFilter === cat.id}
                  className={`pill-filter ${achFilter === cat.id ? 'active' : ''}`}
                  onClick={() => setAchFilter(cat.id)}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          </div>

          <div className="ach-grid">
            {filteredAchievements.map(renderAchievementCard)}
          </div>
        </div>

        <div className="card vault-card">
          <div className="section-head" style={{ flexWrap: 'wrap' }}>
            <h2>奖励库</h2>
            <span className="coin-pill is-sm tabular">
              <Coins size={13} aria-hidden="true" />
              {data.coins.toLocaleString()} 积分
            </span>
          </div>

          <div className="pill-filter-bar" role="tablist" aria-label="奖励分类">
            {REWARD_GROUPS.map((grp) => (
              <button
                key={grp.id}
                type="button"
                role="tab"
                aria-selected={rewardFilter === grp.id}
                className={`pill-filter ${rewardFilter === grp.id ? 'active' : ''}`}
                onClick={() => setRewardFilter(grp.id)}
              >
                {grp.label}
              </button>
            ))}
          </div>

          <div className="vault-list">
            {filteredRewards.map(renderRewardCard)}
          </div>
        </div>
      </section>
    </div>
  );
}
