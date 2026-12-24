import { ArrowRight, Play } from 'lucide-react';
import { ActivityRing } from '../components/ActivityRing';
import { Heatmap365 } from '../components/Heatmap365';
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
  onStartPractice
}: OverviewViewProps) {
  const todayMin = data ? safeFinite(data.todayDurationMs) / 60000 : 0;
  const speedVal = data ? safeFinite(speedUnit === 'cpm' ? data.avgCpm : data.avgWpm) : 0;
  const altSpeedVal = data ? safeFinite(speedUnit === 'cpm' ? data.avgWpm : data.avgCpm) : 0;
  const hasRangeActivity = hasOverviewRangeActivity(data);
  const prescription = data?.prescription ?? [];
  const totalPlanMinutes = prescription.reduce((acc, s) => acc + Math.max(0, safeFinite(s.minutes)), 0);

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">总览</h1>
          <p className="page-sub">长期追踪桌面练习与 VS Code 隐蔽训练的速度、准确率与习惯曲线</p>
        </div>

        <div className="page-header-actions">
          <span className={`status-inline tabular ${data?.activeSession ? 'active' : ''}`}>
            <span className="status-dot" aria-hidden="true" />
            {data?.activeSession
              ? `练习中 · ${data.activeSession.bankName} · ${Math.round(safeFinite(data.activeSession.recentCpm))} CPM`
              : '待机中 · 可直接开始练习或在 VS Code 按 Alt+R'}
          </span>

          <div className="segmented" role="tablist" aria-label="时间范围">
            {[7, 30, 90].map((d) => (
              <button
                key={d}
                type="button"
                role="tab"
                aria-selected={rangeDays === d}
                className={rangeDays === d ? 'active' : ''}
                onClick={() => onRangeChange(d)}
              >
                近 {d} 天
              </button>
            ))}
          </div>

          <button type="button" className="btn-primary" onClick={() => onStartPractice()}>
            <Play size={14} aria-hidden="true" />
            开始练习
          </button>
        </div>
      </div>

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>数据加载失败：{error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">今日击键</div>
          <div className="kpi-value">
            {loading && !data ? '--' : (data?.todayKeystrokes ?? 0).toLocaleString()}
          </div>
          <div className="kpi-detail">时长 {formatFixed(todayMin)} 分钟</div>
        </div>

        <button
          type="button"
          className="card card-interactive"
          aria-label={`当前平均速度单位 ${speedUnit.toUpperCase()}，点击切换为 ${speedUnit === 'cpm' ? 'WPM' : 'CPM'}`}
          onClick={() => onSpeedUnitChange(speedUnit === 'cpm' ? 'wpm' : 'cpm')}
        >
          <div className="kpi-label">平均速度（{speedUnit.toUpperCase()}）</div>
          <div className="kpi-value">{speedVal > 0 ? formatFixed(speedVal) : '--'}</div>
          <div className="kpi-detail">
            {altSpeedVal > 0
              ? `约 ${formatFixed(altSpeedVal)} ${speedUnit === 'cpm' ? 'WPM' : 'CPM'} · 点击切换`
              : '点击切换 CPM / WPM'}
          </div>
        </button>

        <div className="card">
          <div className="kpi-label">一次准确率</div>
          <div className="kpi-value">
            {hasRangeActivity && data ? formatPercent(data.accuracy) : '--'}
          </div>
          <div className="kpi-detail">
            {data && safeFinite(data.avgErrorLag) > 0
              ? `平均滞后 ${formatFixed(data.avgErrorLag)} 键退格`
              : `近 ${rangeDays} 天完成字符`}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">连续打卡</div>
          <div className="kpi-value">{loading && !data ? '--' : `${data?.streakDays ?? 0} 天`}</div>
          <div className="kpi-detail">累计 {(data?.totalKeystrokes ?? 0).toLocaleString()} 键</div>
        </div>
      </div>

      <div className="overview-mid">
        <div className="card">
          <h2 className="card-title">速度与准确率趋势</h2>
          <TrendChart data={data?.trendSeries ?? []} />
        </div>

        <div className="card ring-card">
          <h2 className="card-title" style={{ marginBottom: 6 }}>今日目标</h2>
          <ActivityRing
            charsDone={data?.todayKeystrokes ?? 0}
            charsGoal={data?.dailyGoalChars ?? 1500}
            minutesDone={todayMin}
            minutesGoal={data?.dailyGoalMinutes ?? 15}
          />
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">年度练习热力图</h2>
        <Heatmap365 data={data?.heatmap365 ?? []} />
      </div>

      {prescription.length > 0 && (
        <div className="card">
          <div className="card-header-row">
            <h2 className="card-title" style={{ marginBottom: 0 }}>
              今日 {totalPlanMinutes > 0 ? `${totalPlanMinutes} 分钟` : ''}训练处方
            </h2>
            <span className="card-header-hint">点击任意阶段立即开始练习</span>
          </div>
          <div className="prescription-list">
            {prescription.map((step, idx) => {
              const targetBank = resolvePrescriptionTargetBank(step);
              return (
                <button
                  key={`${step.title}-${idx}`}
                  type="button"
                  className="prescription-row"
                  onClick={() => onStartPractice(targetBank)}
                >
                  <div className="prescription-copy">
                    <div className="prescription-title">{step.title}</div>
                    <div className="prescription-detail">{step.detail}</div>
                  </div>
                  <div className="prescription-meta tabular">
                    <div className="prescription-mins">{step.minutes} 分钟</div>
                    <div className="prescription-shortcut">
                      <span>{step.shortcut}</span>
                      <ArrowRight size={13} aria-hidden="true" />
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
