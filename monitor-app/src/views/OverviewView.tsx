import {
  ArrowRight,
  ArrowUpRight,
  Clock3,
  Flame,
  Activity,
  Keyboard,
  Play,
  Target,
  Zap,
  Repeat2,
  SlidersHorizontal
} from 'lucide-react';
import { ActivityRing } from '../components/ActivityRing';
import { Heatmap365 } from '../components/Heatmap365';
import { KeySculpture } from '../components/KeySculpture';
import { TrendChart } from '../components/TrendChart';
import type { OverviewStats, SpeedUnit } from '../types';
import {
  formatFixed,
  formatPercent,
  hasOverviewRangeActivity,
  resolvePrescriptionTargetBank,
  safeFinite
} from '../utils/dashboard';

interface OverviewViewProps {
  data: OverviewStats | null;
  loading: boolean;
  error: string | null;
  rangeDays: number;
  speedUnit: SpeedUnit;
  onSpeedUnitChange: (unit: SpeedUnit) => void;
  onRangeChange: (days: number) => void;
  onRetry: () => void;
  onStartPractice: (bankId?: string) => void;
  onSettings: () => void;
}

export function OverviewView({
  data,
  loading,
  error,
  rangeDays,
  speedUnit,
  onSpeedUnitChange,
  onRangeChange,
  onRetry,
  onStartPractice,
  onSettings
}: OverviewViewProps) {
  const minutes = safeFinite(data?.todayDurationMs ?? 0) / 60000;
  const speed = data ? safeFinite(speedUnit === 'cpm' ? data.avgCpm : data.avgWpm) : 0;
  const plan = data?.prescription ?? [];
  const current = data?.activeSession;
  const days = data?.heatmap365.filter((p) => p.keystrokes > 0).length ?? 0;
  const date = new Date().toLocaleDateString('zh-CN', { month: 'long', day: 'numeric', weekday: 'long' });
  return (
    <div className="overview">
      {error && (
        <div className="inline-alert is-error" role="alert">
          {error}
          <button className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}
      <section className="daily">
        <KeySculpture />
        <div className="daily-content">
          <h1>
            <Keyboard size={19} />
            今日击键 <span>{date}</span>
          </h1>
          <div className="big-count">
            {loading && !data ? '···' : (data?.todayKeystrokes ?? 0).toLocaleString()}
            <small>次</small>
          </div>
          <div className="day-meta">
            <span>
              <Clock3 />
              {formatFixed(minutes)} 分钟
            </span>
            <span>
              <Flame />
              连续 {data?.streakDays ?? 0} 天
            </span>
          </div>
          <button className="start-button" onClick={() => onStartPractice()}>
            <Play fill="currentColor" size={15} />
            开始练习
            <ArrowRight size={16} />
          </button>
        </div>
      </section>
      <section className="card goal">
        <div className="section-head">
          <h2>今日目标</h2>
          <button className="icon-btn" title="调整每日目标" aria-label="调整每日目标" onClick={onSettings}>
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
          <Activity size={16} />
          {current ? `${current.bankName} · ${Math.round(current.recentCpm)} CPM` : '累计击键'}{' '}
          <b>{current ? '练习中' : (data?.totalKeystrokes ?? 0).toLocaleString()}</b>
        </div>
      </section>
      <section className="card trend-card">
        <div className="section-head">
          <h2>表现趋势</h2>
          <div className="segmented" aria-label="时间范围">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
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
            title="切换 CPM / WPM"
            onClick={() => onSpeedUnitChange(speedUnit === 'cpm' ? 'wpm' : 'cpm')}
          >
            <span>
              平均速度 <Repeat2 size={14} />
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
      <section className="card training">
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
                title={step.detail}
                onClick={() => onStartPractice(resolvePrescriptionTargetBank(step))}
              >
                <span className="step-icon">
                  <Icon size={20} />
                </span>
                <span className="step-copy">
                  <b>{title}</b>
                  <span>{detail ?? step.detail}</span>
                </span>
                <span>{step.minutes} 分钟</span>
                <ArrowUpRight className="step-arrow" size={16} />
              </button>
            );
          })}
        </div>
      </section>
      <section className="card calendar">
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
