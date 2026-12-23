import { useState } from 'react';
import { ActivityRing } from '../components/ActivityRing';
import { Heatmap365 } from '../components/Heatmap365';
import { TrendChart } from '../components/TrendChart';
import type { OverviewStats } from '../types';

interface OverviewViewProps {
  data: OverviewStats | null;
  rangeDays: number;
  onRangeChange: (days: number) => void;
}

export function OverviewView({ data, rangeDays, onRangeChange }: OverviewViewProps) {
  const [unit, setUnit] = useState<'cpm' | 'wpm'>('cpm');

  const todayMin = data ? data.todayDurationMs / 60000 : 0;
  const speedVal = data ? (unit === 'cpm' ? data.avgCpm : data.avgWpm) : 0;
  const altSpeedVal = data ? (unit === 'cpm' ? data.avgWpm : data.avgCpm) : 0;
  const hasRangeActivity = !!data && data.trendSeries.some((p) => p.avgCpm > 0);
  const prescription = data?.prescription ?? [];

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">总览</h1>
          <p className="page-sub">长期追踪每一次指法训练的速度、准确率与习惯曲线</p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <span className={`status-inline tabular ${data?.activeSession ? 'active' : ''}`}>
            <span className="status-dot" />
            {data?.activeSession
              ? `练习中 · ${data.activeSession.bankName} · ${Math.round(data.activeSession.recentCpm)} CPM`
              : '待机中 · VS Code 按 Alt+R 开始'}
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
        </div>
      </div>

      <div className="kpi-grid">
        <div className="card">
          <div className="kpi-label">今日击键</div>
          <div className="kpi-value">{(data?.todayKeystrokes ?? 0).toLocaleString()}</div>
          <div className="kpi-detail">时长 {todayMin.toFixed(1)} 分钟</div>
        </div>

        <div
          className="card"
          style={{ cursor: 'pointer' }}
          title="点击切换 CPM / WPM"
          onClick={() => setUnit((u) => (u === 'cpm' ? 'wpm' : 'cpm'))}
        >
          <div className="kpi-label">平均速度（{unit.toUpperCase()}）</div>
          <div className="kpi-value">{speedVal > 0 ? speedVal.toFixed(1) : '--'}</div>
          <div className="kpi-detail">
            {altSpeedVal > 0
              ? `约 ${altSpeedVal.toFixed(1)} ${unit === 'cpm' ? 'WPM' : 'CPM'}`
              : '点击切换 CPM / WPM'}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">一次准确率</div>
          <div className="kpi-value">
            {hasRangeActivity ? `${(data!.accuracy * 100).toFixed(1)}%` : '--'}
          </div>
          <div className="kpi-detail">
            {data && data.avgErrorLag > 0
              ? `平均滞后 ${data.avgErrorLag.toFixed(1)} 键退格`
              : `近 ${rangeDays} 天完成字符`}
          </div>
        </div>

        <div className="card">
          <div className="kpi-label">连续打卡</div>
          <div className="kpi-value">{data?.streakDays ?? 0} 天</div>
          <div className="kpi-detail">累计 {(data?.totalKeystrokes ?? 0).toLocaleString()} 键</div>
        </div>
      </div>

      <div className="overview-mid">
        <div className="card">
          <h2 className="card-title">速度与准确率趋势</h2>
          <TrendChart data={data?.trendSeries ?? []} />
        </div>

        <div className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between' }}>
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
          <h2 className="card-title">今日 18 分钟训练处方</h2>
          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {prescription.map((step, idx) => (
              <div
                key={idx}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 16,
                  padding: '12px 0',
                  borderBottom: idx < prescription.length - 1 ? '1px solid var(--border-hairline)' : 'none'
                }}
              >
                <div>
                  <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>{step.title}</div>
                  <div style={{ marginTop: 3, fontSize: 13, color: 'var(--text-muted)' }}>{step.detail}</div>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }} className="tabular">
                  <div style={{ fontSize: 15, fontWeight: 650, color: 'var(--accent)' }}>{step.minutes} 分钟</div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{step.shortcut}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
