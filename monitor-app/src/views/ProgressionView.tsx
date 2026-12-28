import { RankTrim, RelicFrame } from '../components/RelicFrame';
import {
  ArrowRight,
  Keyboard,
  BookOpen,
  Flame,
  AlignLeft,
  Award,
  Check,
  Coins,
  Crown,
  Gift,
  GraduationCap,
  Lock,
  Shield,
  Sparkles,
  Store,
  Target,
  Trophy,
  Zap
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { RankEmblem } from '../components/RankEmblem';
import type { JumpIntent, NavTab, ProgressionOverview, QuestItem, RankTierId } from '../types';
import {
  countUnclaimedAchievements,
  countUnclaimedAchievementStages,
  formatPercent,
  formatRankLabel,
  formatTodayGrowthResetHint
} from '../utils/dashboard';

interface ProgressionViewProps {
  data: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  busyKey: string | null;
  toast: { kind: 'ok' | 'err'; text: string } | null;
  jumpIntent?: JumpIntent | null;
  onConsumeJump?: () => void;
  onJump?: (intent: Omit<JumpIntent, 'nonce'>) => void;
  onRetry: () => void;
  onClaimCheckin: () => void;
  onClaimReward: (claimKey: string) => void;
  onClaimAllGrowth?: () => void;
  onStartPractice: (bankId?: string) => void;
  onStartExam: (tierId: RankTierId) => void;
  onNavigate: (tab: NavTab) => void;
}

export function ProgressionView({
  data,
  loading,
  error,
  theme,
  busyKey,
  toast,
  jumpIntent,
  onConsumeJump,
  onJump,
  onRetry,
  onClaimCheckin,
  onClaimReward,
  onClaimAllGrowth,
  onStartPractice,
  onStartExam,
  onNavigate
}: ProgressionViewProps) {
  const [flashSection, setFlashSection] = useState<string | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const jumpTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
        flashTimerRef.current = null;
      }
      if (jumpTimerRef.current !== null) {
        window.clearTimeout(jumpTimerRef.current);
        jumpTimerRef.current = null;
      }
    };
  }, []);

  const jumpToSection = useCallback((sectionId: string) => {
    setFlashSection(sectionId);
    window.requestAnimationFrame(() => {
      const el = document.getElementById(sectionId);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      flashTimerRef.current = null;
      setFlashSection((cur) => (cur === sectionId ? null : cur));
    }, 2600);
  }, []);

  useEffect(() => {
    if (!jumpIntent || jumpIntent.tab !== 'progression') return;
    if (jumpIntent.section) {
      const section = jumpIntent.section;
      if (jumpTimerRef.current !== null) {
        window.clearTimeout(jumpTimerRef.current);
      }
      jumpTimerRef.current = window.setTimeout(() => {
        jumpTimerRef.current = null;
        jumpToSection(section);
      }, 80);
    }
    onConsumeJump?.();
  }, [jumpIntent, onConsumeJump, jumpToSection]);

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

  const rankLabel = formatRankLabel(data.rank);
  const rankPct = Math.round(Math.min(1, Math.max(0, data.rank.progress)) * 100);
  const levelPct =
    data.levelNextXp > 0 ? Math.round(Math.min(1, Math.max(0, data.levelXp / data.levelNextXp)) * 100) : 100;
  const passedExamSet = new Set((data.passedExams ?? []).map((e) => e.targetTierId));
  const nextExam = data.nextExam ?? null;
  const examRpGap = nextExam ? Math.max(0, nextExam.requiredRp - nextExam.currentRp) : 0;
  const examRpPct =
    nextExam && nextExam.requiredRp > 0
      ? Math.min(100, Math.round((nextExam.currentRp / nextExam.requiredRp) * 100))
      : 100;
  const unlockedAchCount = data.achievements.filter((a) => a.unlocked || (a.claimedStageCount ?? 0) > 0).length;
  const readyDaily = data.dailyQuests.filter((q) => q.completed && !q.claimed).length;
  const readyWeekly = data.weeklyQuests.filter((q) => q.completed && !q.claimed).length;
  const readyMs = data.milestones.filter((m) => m.unlocked && !m.claimed).length;
  const readyCheckin = data.checkedInToday ? 0 : 1;
  const readyGrowthTotal = readyCheckin + readyDaily + readyWeekly + readyMs;
  const readyAch = countUnclaimedAchievements(data);
  const readyAchStages = countUnclaimedAchievementStages(data);
  const examReady = Boolean(nextExam && nextExam.eligible && !nextExam.passed);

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
                disabled={Boolean(busyKey)}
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
            {q.id === 'daily_keys' && (() => {
              const resetHint = formatTodayGrowthResetHint(data.growthStartedAt);
              return resetHint ? (
                <span
                  className="quest-reset-note"
                  title="每日任务自成长重置时刻起重新统计，次日 00:00 与今日目标自动对齐。"
                >
                  {resetHint}
                </span>
              ) : null;
            })()}
          </span>
          <span className="quest-reward-meta">
            +{q.xpReward} XP · +{q.coinReward} 积分
          </span>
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

      {/* 1. Pure Light / Pure Carbon Dark 8-Tier Rank Hero */}
      <section className="rank-hero stagger-1" data-rank={data.rank.tierId}>
        <RankTrim />
        <div className="rank-hero-main">
          <RankEmblem
            tierId={data.rank.tierId}
            frameId={data.equipped.rankFrame}
            size={74}
            theme={theme}
            label={`${rankLabel.primary} 段位徽章`}
          />
          <div className="rank-hero-info">
            <div className="rank-hero-title-row">
              <h1 className="rank-hero-title">{rankLabel.primary}</h1>
              {rankLabel.subtitle && <span className="rank-title-badge">{rankLabel.subtitle}</span>}
              <span className="coin-pill tabular">
                <Coins size={14} aria-hidden="true" />
                键力积分 {data.coins.toLocaleString()}
              </span>
              <span className="level-pill tabular">
                Lv.{data.level} ({levelPct}%)
              </span>
              <div className="rank-hero-links">
                <button type="button" className="rank-quick-link" onClick={() => onNavigate('achievements')}>
                  <Trophy size={13} aria-hidden="true" />
                  <span>
                    成就 {unlockedAchCount}/{data.achievements.length}
                  </span>
                </button>
                <button type="button" className="rank-quick-link" onClick={() => onNavigate('shop')}>
                  <Store size={13} aria-hidden="true" />
                  <span>键力商店</span>
                </button>
              </div>
            </div>
            <div className="rank-hero-sub tabular">
              <span title="段位分 RP 仅统计纯练习、每日坚持与段位晋级考试">
                {nextExam && (nextExam.blockedByExam || data.rank.blockedByExam)
                  ? `段位分已达标 · 还需通过 ${nextExam.targetTierName} 晋级考`
                  : `段位分 ${data.rank.rp.toLocaleString()} / ${data.rank.nextTierRp.toLocaleString()} RP（纯练习与考试）`}
              </span>
              <span>·</span>
              <span title="账号等级 XP 累计全部练习、签到、任务与成就活动">
                账号等级 {data.totalXp.toLocaleString()} XP（全活动累计）
              </span>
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

        {/* 8-Tier Rank Ladder (Bronze -> Challenger 王者) */}
        <div className="rank-ladder" aria-label="八大段位阶梯">
          {data.rankLadder.map((tier) => {
            const passed = tier.tierId === 'bronze' || passedExamSet.has(tier.tierId);
            const isChallenger = tier.tierId === 'challenger';
            return (
              <div key={tier.tierId} className="rank-ladder-item" data-rank={tier.tierId} aria-current={tier.current ? 'step' : undefined}>
                <span
                  className={`rank-ladder-pill ${tier.current ? 'is-current' : tier.unlocked ? 'is-unlocked' : ''} ${isChallenger ? 'is-challenger' : ''}`}
                  title={`${tier.name} · ${tier.title}（${tier.minRp.toLocaleString()} RP 起）`}
                >
                  <RankTrim />
                  <RankEmblem thumbnail tierId={tier.tierId} size={46} theme={theme} />
                  <strong>{tier.name}{tier.current && data.rank.division ? ' ' + data.rank.division : ''}</strong>
                  <small className="tabular">{tier.minRp.toLocaleString()} RP</small>
                  {passed && <Check size={12} aria-label="已达成" />}
                </span>
              </div>
            );
          })}
        </div>

        {/* Prominent Comprehensive Rank Promotion Exam Card */}
        {nextExam ? (
          <div
            id="rank-exam"
            data-rank={nextExam.targetTierId}
            className={`exam-card ${nextExam.eligible ? 'is-eligible' : 'is-locked'} ${flashSection === 'rank-exam' ? 'v12-anchor-flash' : ''}`}
          >
            <RankTrim />
            <div className="exam-card-left">
              <div className="exam-card-eyebrow">
                <span className={`exam-status-tag ${nextExam.eligible ? 'is-ready' : ''}`}>
                  <GraduationCap size={13} aria-hidden="true" />
                  {nextExam.passed ? '考核已通过 · 补足 RP 自动晋升' : nextExam.blockedByExam
                    ? '已达 RP 门槛 · 待晋级'
                    : nextExam.eligible
                      ? '晋级考已就绪'
                      : '下一段位综合考核'}
                </span>
                <span className="exam-reward-chip tabular">
                  通关奖励 +{nextExam.xpReward} XP · +{nextExam.coinReward} 积分
                </span>
              </div>

              <div className="exam-card-title-row">
                <h2 className="exam-card-title">
                  {nextExam.passed ? '晋升' : '挑战'} {nextExam.targetTierName}
                  <span>· {nextExam.targetTitle}</span>
                </h2>
              </div>
              <p className="exam-card-desc">{nextExam.description}</p>

              <div className="exam-criteria-row tabular">
                <span className="exam-criterion">
                  <Zap size={13} aria-hidden="true" />
                  速度要求 ≥ <b>{Math.round(nextExam.minCpm)} CPM</b>
                </span>
                <span className="exam-criterion">
                  <Target size={13} aria-hidden="true" />
                  一次准度 ≥ <b>{formatPercent(nextExam.minAccuracy)}</b>
                </span>
                <span className="exam-criterion">
                  综合题量 <b>{nextExam.lineCount} 题</b>
                </span>
                {nextExam.bestCpm !== null && nextExam.bestAccuracy !== null && (
                  <span className="exam-criterion is-best">
                    历史最佳 {Math.round(nextExam.bestCpm)} CPM / {formatPercent(nextExam.bestAccuracy)}
                  </span>
                )}
              </div>

              <div className="exam-bank-tags" aria-label="考核词库题型">
                {nextExam.bankLabels.map((label, idx) => (
                  <span key={`${nextExam.bankIds[idx] ?? idx}-${idx}`} className="exam-bank-chip">
                    {label}
                  </span>
                ))}
              </div>
            </div>

            <div className="exam-card-right">
              {nextExam.eligible ? (
                <button
                  type="button"
                  className="exam-launch-btn"
                  onClick={() => onStartExam(nextExam.targetTierId as RankTierId)}
                >
                  <GraduationCap size={16} aria-hidden="true" />
                  <span>立即参加晋级考试</span>
                  <ArrowRight size={15} aria-hidden="true" />
                </button>
              ) : (
                <div className="exam-rp-lock tabular">
                  <div className="exam-rp-lock-head">
                    <Lock size={14} aria-hidden="true" />
                    <span>还需 {examRpGap.toLocaleString()} RP {nextExam.passed ? '晋升' : '解锁考场'}</span>
                  </div>
                  <div className="prog-track">
                    <div className="prog-fill" style={{ width: `${examRpPct}%` }} />
                  </div>
                  <div className="exam-rp-lock-foot">
                    <span>
                      {nextExam.currentRp.toLocaleString()} / {nextExam.requiredRp.toLocaleString()} RP
                    </span>
                    <button type="button" className="go-btn is-xs" onClick={() => onStartPractice()}>
                      去练习攒 RP →
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="exam-card is-pinnacle" data-rank="challenger">
            <RankTrim />
            <div className="exam-card-left">
              <div className="exam-card-eyebrow">
                <span className="exam-status-tag is-ready">
                  <Crown size={13} aria-hidden="true" />
                  巅峰荣耀 · 已登顶键道王者
                </span>
              </div>
              <h2 className="exam-card-title">已通过全部七场晋级考核</h2>
              <p className="exam-card-desc">
                你已达成 StealthType 最高段位「王者 · 键道王者」，继续保持每日手感与更高极速纪录！
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Quick Claim Guide Strip */}
      {(readyGrowthTotal > 0 || readyAch > 0 || examReady) && (
        <div className="v12-guide-strip tabular" role="region" aria-label="待办奖励快速指引">
          <div className="v12-guide-chips">
            <span className="v12-guide-title">
              <Gift size={14} aria-hidden="true" />
              待领快速指引
            </span>
            {readyCheckin > 0 && (
              <button type="button" className="v12-guide-chip is-ready" onClick={() => jumpToSection('checkin')}>
                今日签到 (1)
              </button>
            )}
            {readyDaily > 0 && (
              <button type="button" className="v12-guide-chip is-ready" onClick={() => jumpToSection('daily-quests')}>
                每日任务 ({readyDaily})
              </button>
            )}
            {readyWeekly > 0 && (
              <button type="button" className="v12-guide-chip is-ready" onClick={() => jumpToSection('weekly-quests')}>
                每周挑战 ({readyWeekly})
              </button>
            )}
            {readyMs > 0 && (
              <button type="button" className="v12-guide-chip is-ready" onClick={() => jumpToSection('milestones')}>
                里程碑 ({readyMs})
              </button>
            )}
            {readyAch > 0 && (
              <button
                type="button"
                className="v12-guide-chip is-ready"
                onClick={() =>
                  onJump ? onJump({ tab: 'achievements', filter: 'claimable' }) : onNavigate('achievements')
                }
              >
                成就 ({readyAch} 项 / {readyAchStages} 阶) →
              </button>
            )}
            {examReady && nextExam && (
              <button type="button" className="v12-guide-chip" onClick={() => jumpToSection('rank-exam')}>
                {nextExam.targetTierName}晋级考就绪
              </button>
            )}
          </div>
          {readyGrowthTotal > 0 && onClaimAllGrowth && (
            <button
              type="button"
              className="v12-btn-claim-all"
              disabled={busyKey !== null}
              onClick={onClaimAllGrowth}
            >
              <Sparkles size={13} aria-hidden="true" />
              一键领完本页 ({readyGrowthTotal})
            </button>
          )}
        </div>
      )}

      {/* 2. Balanced 2-Column Workspace */}
      <section className="prog-balanced-grid stagger-2">
        <div className="prog-col-left">
          <div id="checkin" className={`card checkin-card ${flashSection === 'checkin' ? 'v12-anchor-flash' : ''}`}>
            <div className="section-head">
              <div className="head-with-pills">
                <h2>每日 7 天打卡</h2>
                <span className="soft-pill is-amber tabular">连续 {data.streakDays} 天</span>
                <span className="soft-pill tabular">保护卡 ×{data.streakShields}</span>
              </div>
              <button
                type="button"
                className={`checkin-cta ${data.checkedInToday ? 'is-done' : ''}`}
                disabled={data.checkedInToday || Boolean(busyKey)}
                onClick={onClaimCheckin}
              >
                {data.checkedInToday ? '今日已打卡 ✓' : busyKey === 'checkin' ? '打卡中…' : '立即打卡'}
              </button>
            </div>
            <div className="checkin-grid">
              {data.checkinWeek.map((d) => (
                <div key={d.day} className={`checkin-day is-${d.status} ${d.isBonusChest ? 'is-chest' : ''}`}>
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
                  <span className="checkin-day-xp tabular">{d.isBonusChest ? '宝箱' : `+${d.xpReward}`}</span>
                </div>
              ))}
            </div>
          </div>

          <div id="milestones" className={`card milestones-card ${flashSection === 'milestones' ? 'v12-anchor-flash' : ''}`}>
            <div className="section-head">
              <h2>生涯里程碑</h2>
              <span className="tabular">
                已达成 {data.milestones.filter((m) => m.unlocked).length} / {data.milestones.length}
              </span>
            </div>
            <div className="milestones-grid is-two-col">
              {data.milestones.map((m) => {
                const finish = m.xpReward >= 1000 ? 'legendary' : m.xpReward >= 500 ? 'epic' :
                  m.xpReward >= 250 ? 'rare' : 'common';
                const SymbolIcon = m.id.includes('streak') ? Flame : m.id.includes('lines') ? AlignLeft :
                  m.id.includes('perfect') ? Target : m.id.includes('banks') ? BookOpen : Keyboard;
                const pct = m.target > 0 ? Math.min(100, Math.floor((m.current / m.target) * 100)) : 0;
                const isClaiming = busyKey === m.claimKey;
                return (
                  <div
                    key={m.id}
                    data-kind={m.id.split('_')[1]}
                    className={`milestone-tile rarity-${finish} ${m.claimed ? 'is-claimed' : m.unlocked ? 'is-claimable' : ''}`}
                  >
                    <RelicFrame tier={finish} />
                    <div className="milestone-head">
                      <div className="milestone-gauge" aria-label={pct + '%'}>
                        <svg viewBox="0 0 48 48" aria-hidden="true">
                          <circle cx="24" cy="24" r="20" opacity=".16" />
                          <circle cx="24" cy="24" r="20" pathLength="100"
                            strokeDasharray={pct + ' 100'} strokeLinecap="round" />
                        </svg>
                        {m.claimed ? <Check size={18} /> : <SymbolIcon size={18} />}
                      </div>
                      <div>
                        <div className="milestone-title">{m.title}</div>
                        <div className="milestone-desc">{m.description}</div>
                      </div>
                    </div>
                    <div className="milestone-stats tabular">
                      <span>{Math.min(m.current, m.target).toLocaleString()} / {m.target.toLocaleString()} {m.unit}</span>
                      <b>{pct}%</b>
                    </div>
                    <div className="prog-track is-thin">
                      <div className="prog-fill" style={{ width: `${pct}%` }} />
                    </div>
                    <div className="milestone-foot tabular">
                      {m.claimed ? (
                        <span className="text-good">已领 +{m.xpReward} XP · +{m.coinReward} 积分</span>
                      ) : m.unlocked ? (
                        <button
                          type="button"
                          className="claim-btn is-xs"
                          disabled={Boolean(busyKey)}
                          onClick={() => onClaimReward(m.claimKey)}
                        >
                          {isClaiming ? '…' : `领取 +${m.xpReward} XP · +${m.coinReward} 积分`}
                        </button>
                      ) : (
                        <span className="text-muted">
                          +{m.xpReward} XP · +{m.coinReward} 积分
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div className="prog-col-right">
          <div id="daily-quests" className={`card quests-card ${flashSection === 'daily-quests' ? 'v12-anchor-flash' : ''}`}>
            <div className="section-head">
              <h2>每日任务</h2>
              <span className="tabular">
                已完成 {data.dailyQuests.filter((q) => q.completed).length} / {data.dailyQuests.length}
              </span>
            </div>
            <div className="quests-stack">{data.dailyQuests.map(renderQuestCard)}</div>
          </div>

          <div id="weekly-quests" className={`card quests-card ${flashSection === 'weekly-quests' ? 'v12-anchor-flash' : ''}`}>
            <div className="section-head">
              <h2>每周挑战</h2>
              <span className="tabular">
                已完成 {data.weeklyQuests.filter((q) => q.completed).length} / {data.weeklyQuests.length}
              </span>
            </div>
            <div className="quests-stack">{data.weeklyQuests.map(renderQuestCard)}</div>
          </div>
        </div>
      </section>
    </div>
  );
}
