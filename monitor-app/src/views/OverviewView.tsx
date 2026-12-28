import { RankTrim } from '../components/RelicFrame';
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  Award,
  Check,
  Clock3,
  Flame,
  Gift,
  GraduationCap,
  Keyboard,
  Play,
  Repeat2,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Target,
  X,
  Zap
} from 'lucide-react';
import { useState } from 'react';
import { ActivityRing } from '../components/ActivityRing';
import { Heatmap365 } from '../components/Heatmap365';
import { KeySculpture } from '../components/KeySculpture';
import { RankEmblem } from '../components/RankEmblem';
import { TrendChart } from '../components/TrendChart';
import type { JumpIntent, OverviewStats, ProgressionOverview, RankTierId, SpeedUnit } from '../types';
import {
  countUnclaimedAchievements,
  countUnclaimedGrowth,
  formatFixed,
  formatPercent,
  formatRankLabel,
  formatTodayGrowthResetHint,
  hasOverviewRangeActivity,
  normalizeKeyEffect,
  resolvePrescriptionTargetBank,
  safeFinite
} from '../utils/dashboard';

interface OverviewViewProps {
  data: OverviewStats | null;
  progression: ProgressionOverview | null;
  loading: boolean;
  error: string | null;
  theme: 'light' | 'dark';
  active?: boolean;
  isPreview?: boolean;
  rangeDays: number;
  speedUnit: SpeedUnit;
  busyKey: string | null;
  toast: { kind: 'ok' | 'err'; text: string } | null;
  onSpeedUnitChange: (unit: SpeedUnit) => void;
  onRangeChange: (days: number) => void;
  onRetry: () => void;
  onStartPractice: (bankId?: string) => void;
  onStartExam: (tierId: RankTierId) => void;
  onOpenProgression: () => void;
  onJump?: (intent: Omit<JumpIntent, 'nonce'>) => void;
  onClaimCheckin: () => void;
  onClaimReward: (claimKey: string) => void;
  onSettings: () => void;
}

export function OverviewView({
  data,
  progression,
  loading,
  error,
  theme,
  active = true,
  isPreview = false,
  rangeDays,
  speedUnit,
  busyKey,
  toast,
  onSpeedUnitChange,
  onRangeChange,
  onRetry,
  onStartPractice,
  onStartExam,
  onOpenProgression,
  onJump,
  onClaimCheckin,
  onClaimReward,
  onSettings
}: OverviewViewProps) {
  const minutes = safeFinite(data?.todayDurationMs ?? 0) / 60000;
  const speed = data ? safeFinite(speedUnit === 'cpm' ? data.avgCpm : data.avgWpm) : 0;
  const plan = data?.prescription ?? [];
  const current = data?.activeSession;
  const days = data?.heatmap365.filter((p) => p.keystrokes > 0).length ?? 0;
  const date = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });

  const todayCheckin = progression?.checkinWeek.find((d) => d.status === 'today');
  const dailyQuests = progression?.dailyQuests ?? [];
  const rankPct = progression
    ? Math.round(Math.min(1, Math.max(0, progression.rank.progress)) * 100)
    : 0;
  const rankLabel = progression ? formatRankLabel(progression.rank) : null;
  const nextExam = progression?.nextExam ?? null;
  const keyEffect = normalizeKeyEffect(progression?.equipped?.keyEffect);
  const [onboardingDismissed, setOnboardingDismissed] = useState(() => {
    try {
      return typeof localStorage !== 'undefined' &&
        localStorage.getItem('stealthtype.onboardingDismissed.v1') === '1';
    } catch {
      return false;
    }
  });
  const showOnboarding =
    Boolean(data) && !loading && (data?.totalKeystrokes ?? 0) === 0 && !isPreview && !onboardingDismissed;

  const dismissOnboarding = () => {
    setOnboardingDismissed(true);
    try {
      localStorage.setItem('stealthtype.onboardingDismissed.v1', '1');
    } catch {
      // Ignore storage failures
    }
  };

  return (
    <div className="overview">
      {showOnboarding && (
        <section className="onboarding-banner stagger-1" aria-label="新手快速上手">
          <div className="onboarding-banner-main">
            <span className="onboarding-badge">30 秒上手</span>
            <div className="onboarding-copy">
              <strong>欢迎来到 StealthType 盲打工作室</strong>
              <div className="onboarding-steps">
                <span>1. 切到系统英文键盘</span>
                <span>2. 看声调拼音直接盲打中文</span>
                <span>3. <code>Ctrl+1..6</code> 切页 · <code>Ctrl+Shift+Z</code> 专注模式</span>
              </div>
            </div>
          </div>
          <div className="onboarding-actions">
            <button type="button" className="start-button onboarding-cta" onClick={() => onStartPractice('zh-common')}>
              <Play fill="currentColor" size={13} aria-hidden="true" />
              开始首轮练习
            </button>
            <button
              type="button"
              className="icon-btn"
              aria-label="关闭新手引导"
              title="关闭引导"
              onClick={dismissOnboarding}
            >
              <X size={15} />
            </button>
          </div>
        </section>
      )}
      {toast && (
        <div
          className={`inline-alert ${toast.kind === 'err' ? 'is-error' : 'is-celebrate'}`}
          role="status"
          aria-live="polite"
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

      {/* Row 1 Left: Pure Light / Pure Carbon Dark Tactile Hero with Interactive 3D Keycap Sculpture */}
      <section className="daily stagger-1">
        <KeySculpture theme={theme} active={active} keyEffect={keyEffect} />
        <div className="daily-content">
          <h1>
            <Keyboard size={18} aria-hidden="true" />
            今日击键 <span>{date}</span>
          </h1>
          <div className="big-count tabular">
            {loading && !data ? '···' : (data?.todayKeystrokes ?? 0).toLocaleString()}
            <small>次</small>
          </div>
          <div className="day-meta tabular">
            <span>
              <Clock3 aria-hidden="true" />
              {formatFixed(minutes)} 分钟
            </span>
            <span>
              <Flame aria-hidden="true" />
              连续 {progression?.streakDays ?? data?.streakDays ?? 0} 天
            </span>
          </div>

          {progression && rankLabel && (
            <button
              type="button"
              className="hero-rank-pill" data-rank={progression.rank.tierId}
              onClick={onOpenProgression}
              title="点击前往成长中心"
            >
              <RankTrim/>
              <RankEmblem
                tierId={progression.rank.tierId}
                frameId={progression.equipped.rankFrame}
                size={26}
                theme={theme}
              />
              <span className="hero-rank-name">
                {rankLabel.primary}
                {rankLabel.subtitle ? ` · ${rankLabel.subtitle}` : ''}
              </span>
              <span className="hero-rank-rp tabular">
                {progression.rank.rp.toLocaleString()} / {progression.rank.nextTierRp.toLocaleString()} RP
              </span>
              <span className="hero-rank-bar" aria-hidden="true">
                <span className="hero-rank-bar-fill" style={{ width: `${rankPct}%` }} />
              </span>
            </button>
          )}

          <div className="hero-cta-row">
            <button type="button" className="start-button" onClick={() => onStartPractice()}>
              <Play fill="currentColor" size={14} aria-hidden="true" />
              开始练习
              <ArrowRight size={15} aria-hidden="true" />
            </button>
            {nextExam && nextExam.eligible && !nextExam.passed && (
              <button
                type="button"
                className="exam-quick-cta" data-rank={nextExam.targetTierId}
                onClick={() => onStartExam(nextExam.targetTierId as RankTierId)}
                title={`立即参加 ${nextExam.targetTierName} 晋级综合考试（≥${Math.round(nextExam.minCpm)} CPM · ≥${formatPercent(nextExam.minAccuracy)}）`}
              >
                <RankTrim/>
                <GraduationCap size={15} aria-hidden="true" />
                参加 {nextExam.targetTierName} 晋级考
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Row 1 Right: Radial Tick-Marked Activity Ring */}
      <section className="card goal stagger-1">
        <div className="section-head">
          <h2>今日目标</h2>
          <button
            type="button"
            className="icon-btn"
            title="调整每日目标"
            aria-label="调整每日目标"
            onClick={onSettings}
          >
            <SlidersHorizontal size={16} />
          </button>
        </div>
        <ActivityRing
          charsDone={data?.todayKeystrokes ?? 0}
          charsGoal={data?.dailyGoalChars ?? 1500}
          minutesDone={minutes}
          minutesGoal={data?.dailyGoalMinutes ?? 15}
        />
        <div className="lifetime">
          <Activity size={16} aria-hidden="true" />
          {current ? `${current.bankName} · ${Math.round(current.recentCpm)} CPM` : '累计击键'}{' '}
          <b>{current ? '练习中' : (data?.totalKeystrokes ?? 0).toLocaleString()}</b>
        </div>
      </section>

      {/* Row 2: Compact Unclaimed Banner + 7-Day Daily Check-in Strip + Daily Quests */}
      {progression && (() => {
        const gCount = countUnclaimedGrowth(progression);
        const aCount = countUnclaimedAchievements(progression);
        const total = gCount + aCount;
        if (total === 0) return null;
        return (
          <div className="v12-overview-banner tabular" role="status">
            <span className="v12-guide-title">
              <Gift size={15} aria-hidden="true" />
              你有 {total} 项奖励待领取
              {gCount > 0 && `（成长 ${gCount} 项）`}
              {aCount > 0 && `（成就 ${aCount} 项）`}
            </span>
            <div className="v12-guide-chips">
              {gCount > 0 && (
                <button
                  type="button"
                  className="v12-guide-chip is-ready"
                  onClick={() => (onJump ? onJump({ tab: 'progression', section: progression.checkedInToday ? 'daily-quests' : 'checkin' }) : onOpenProgression())}
                >
                  前往成长页领奖 →
                </button>
              )}
              {aCount > 0 && (
                <button
                  type="button"
                  className="v12-guide-chip is-ready"
                  onClick={() => (onJump ? onJump({ tab: 'achievements', filter: 'claimable' }) : onOpenProgression())}
                >
                  前往成就页领奖 →
                </button>
              )}
            </div>
          </div>
        );
      })()}
      {progression && (
        <div className="overview-gamify stagger-2">
          <section className="card checkin-card">
            <div className="section-head">
              <div className="head-with-pills">
                <h2>每日打卡</h2>
                <span className="soft-pill is-amber tabular">连续 {progression.streakDays} 天</span>
                <span className="soft-pill tabular">
                  <Shield size={12} aria-hidden="true" />
                  保护卡 ×{progression.streakShields}
                </span>
              </div>
              <button
                type="button"
                className={`checkin-cta ${progression.checkedInToday ? 'is-done' : ''}`}
                disabled={progression.checkedInToday || Boolean(busyKey)}
                onClick={onClaimCheckin}
              >
                {progression.checkedInToday
                  ? '今日已打卡 ✓'
                  : busyKey === 'checkin'
                    ? '打卡中…'
                    : `今日打卡 +${todayCheckin?.xpReward ?? 120} XP`}
              </button>
            </div>
            <div className="checkin-grid">
              {progression.checkinWeek.map((d) => (
                <div
                  key={d.day}
                  className={`checkin-day is-${d.status} ${d.isBonusChest ? 'is-chest' : ''}`}
                >
                  <span className="checkin-day-label">{d.label}</span>
                  <span className="checkin-day-icon" aria-hidden="true">
                    {d.status === 'claimed' ? (
                      <Check size={15} />
                    ) : d.isBonusChest ? (
                      <Gift size={15} />
                    ) : d.status === 'today' ? (
                      <Sparkles size={15} />
                    ) : (
                      <Award size={14} />
                    )}
                  </span>
                  <span className="checkin-day-xp tabular">
                    {d.isBonusChest ? '宝箱' : `+${d.xpReward}`}
                  </span>
                </div>
              ))}
            </div>
          </section>

          <section className="card daily-quests-card">
            <div className="section-head">
              <div className="head-with-pills">
                <h2>每日任务</h2>
                <span className="tabular">
                  已完成 {dailyQuests.filter((q) => q.completed).length} / {dailyQuests.length}
                </span>
              </div>
              <button type="button" className="text-link-btn" onClick={onOpenProgression}>
                全部任务与考级
                <ArrowUpRight size={14} aria-hidden="true" />
              </button>
            </div>
            <div className="daily-quests-grid">
              {dailyQuests.map((q) => {
                const pct = q.target > 0 ? Math.min(100, Math.round((q.current / q.target) * 100)) : 0;
                const isClaiming = busyKey === q.claimKey;
                return (
                  <div
                    key={q.claimKey}
                    className={`mini-quest ${q.completed && !q.claimed ? 'is-claimable' : ''} ${q.claimed ? 'is-claimed' : ''}`}
                  >
                    <div className="mini-quest-top">
                      <div className="mini-quest-copy">
                        <span className="mini-quest-title">{q.title}</span>
                        <span className="mini-quest-sub tabular">
                          {Math.min(q.current, q.target).toLocaleString()} / {q.target.toLocaleString()} {q.unit}
                          {q.id === 'daily_keys' && (() => {
                            const resetHint = formatTodayGrowthResetHint(progression?.growthStartedAt);
                            return resetHint ? (
                              <span
                                className="mini-quest-note"
                                title="今日总览包含今日 00:00 起的全部击键；每日任务自成长重置时刻起重新统计，次日 00:00 自动对齐。"
                              >
                                {resetHint}
                              </span>
                            ) : null;
                          })()}
                        </span>
                      </div>
                      {q.claimed ? (
                        <span className="status-pill is-done">已领</span>
                      ) : q.completed ? (
                        <button
                          type="button"
                          className="claim-btn is-xs"
                          disabled={Boolean(busyKey)}
                          onClick={() => onClaimReward(q.claimKey)}
                        >
                          {isClaiming ? '…' : `领 +${q.xpReward}`}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="go-btn is-xs"
                          onClick={() => onStartPractice(q.targetBankId ?? undefined)}
                        >
                          去完成 →
                        </button>
                      )}
                    </div>
                    <div className="prog-track is-thin">
                      <div className="prog-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* Row 3: Trend Chart + Training Prescription */}
      <section className="card trend-card stagger-3">
        <div className="section-head">
          <h2>表现趋势</h2>
          <div className="segmented" aria-label="时间范围">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                aria-pressed={rangeDays === d}
                className={rangeDays === d ? 'active' : ''}
                onClick={() => onRangeChange(d)}
              >
                {d} 天
              </button>
            ))}
          </div>
        </div>
        <div className="chart-metrics">
          <button
            type="button"
            title="切换 CPM / WPM"
            onClick={() => onSpeedUnitChange(speedUnit === 'cpm' ? 'wpm' : 'cpm')}
          >
            <span>
              平均速度 <Repeat2 size={14} aria-hidden="true" />
            </span>
            <strong>{speed ? formatFixed(speed) : '–'}</strong> {speedUnit.toUpperCase()}
          </button>
          <div>
            <span>一次准确率</span>
            <strong>{data && hasOverviewRangeActivity(data) ? formatPercent(data.accuracy) : '–'}</strong>
          </div>
          <div>
            <span>错后退格延迟</span>
            <strong>{data && hasOverviewRangeActivity(data) ? formatFixed(data.avgErrorLag) : '–'}</strong> 键
          </div>
        </div>
        <TrendChart data={data?.trendSeries ?? []} speedUnit={speedUnit} />
      </section>

      <section className="card training stagger-3">
        <div className="section-head">
          <h2>今日训练</h2>
          <span>{plan.reduce((sum, step) => sum + step.minutes, 0)} 分钟</span>
        </div>
        <div className="steps">
          {plan.map((step, i) => {
            const Icon = [Zap, Target, Keyboard][i] ?? Keyboard;
            const [title, detail] = step.title.split(' · ');
            return (
              <button
                key={i}
                type="button"
                title={step.detail}
                onClick={() => onStartPractice(resolvePrescriptionTargetBank(step))}
              >
                <span className="step-icon">
                  <Icon size={20} aria-hidden="true" />
                </span>
                <span className="step-copy">
                  <b>{title}</b>
                  <span>{detail ?? step.detail}</span>
                </span>
                <span>{step.minutes} 分钟</span>
                <ArrowUpRight className="step-arrow" size={16} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      </section>

      {/* Row 4: 365-Day Ember Heatmap */}
      <section className="card calendar stagger-3">
        <div className="section-head">
          <h2>练习日历</h2>
          <span>
            过去一年练习了 <b>{days}</b> 天
          </span>
        </div>
        <Heatmap365 data={data?.heatmap365 ?? []} />
      </section>
    </div>
  );
}
