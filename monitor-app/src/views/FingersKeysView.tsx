import { Target } from 'lucide-react';
import { useState } from 'react';
import { KeyboardHeatmap } from '../components/KeyboardHeatmap';
import type { FingerKeyStats } from '../types';
import { formatPercent, safeFinite } from '../utils/dashboard';

interface FingersKeysViewProps {
  data: FingerKeyStats | null;
  loading: boolean;
  error: string | null;
  rangeDays: number | null;
  onRangeChange: (days: number | null) => void;
  onRetry: () => void;
  onStartPractice: (bankId?: string) => void;
}

export function FingersKeysView({
  data,
  loading,
  error,
  rangeDays,
  onRangeChange,
  onRetry,
  onStartPractice
}: FingersKeysViewProps) {
  const [metric, setMetric] = useState<'errorRate' | 'latency'>('errorRate');

  const fingers = data?.fingers ?? [];
  const maxErr = Math.max(0.05, ...fingers.map((f) => safeFinite(f.errorRate, 0)));
  const maxLat = Math.max(200, ...fingers.map((f) => safeFinite(f.avgLatencyMs, 0)));

  const ranking = (data?.keys ?? []).filter(k=>k.count && (metric==='errorRate'?k.errorCount:k.avgLatencyMs))
    .sort((a,b)=>metric==='errorRate' ? b.errorRate-a.errorRate || b.count-a.count : b.avgLatencyMs-a.avgLatencyMs)
    .slice(0,5);
  return (
    <div className="finger-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">指法分析</h1>
          <p className="page-sub">比较左右手的速度与准确率</p>
        </div>

        <div className="page-header-actions">
          <div className="segmented" role="tablist" aria-label="着色指标">
            <button
              type="button"
              role="tab"
              aria-selected={metric === 'errorRate'}
              className={metric === 'errorRate' ? 'active' : ''}
              onClick={() => setMetric('errorRate')}
            >
              错误率
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={metric === 'latency'}
              className={metric === 'latency' ? 'active' : ''}
              onClick={() => setMetric('latency')}
            >
              平均延迟
            </button>
          </div>

          <div className="segmented" role="tablist" aria-label="统计周期">
            {([
              { label: '近 7 天', value: 7 },
              { label: '近 30 天', value: 30 },
              { label: '全部', value: null }
            ] as const).map((opt) => (
              <button
                key={opt.label}
                type="button"
                role="tab"
                aria-selected={rangeDays === opt.value}
                className={rangeDays === opt.value ? 'active' : ''}
                onClick={() => onRangeChange(opt.value)}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            className="btn-primary"
            onClick={() => onStartPractice('weak-drill')}
          >
            <Target size={14} aria-hidden="true" />
            强化弱项练习
          </button>
        </div>
      </div>

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>指法统计加载失败：{error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      <div className="key-report">
      <div className="card">
        <h2 className="card-title">键盘热力图</h2>
        <KeyboardHeatmap keys={data?.keys ?? []} metric={metric} />
      </div>
      <section className="card key-rank">
        <h2 className="card-title">{metric==='errorRate'?'易错按键':'反应最慢的按键'}</h2>
        {!ranking.length && <div className="empty-state">{loading?'正在读取记录…':'暂无相应记录'}</div>}
        {ranking.map(k=><div className="rank-row" key={k.key}>
          <kbd>{k.key===' '?'空格':k.key}</kbd>
          <div>{k.finger}<small>{k.count.toLocaleString()} 次</small></div>
          <b>{metric==='errorRate'?formatPercent(k.errorRate):Math.round(k.avgLatencyMs)+' ms'}</b>
        </div>)}
      </section>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">十指表现</h2>
        {fingers.length === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            {loading ? '正在加载十指统计…' : '暂无十指统计数据'}
          </div>
        ) : (
          <div className="finger-grid">
            {fingers.map((f) => {
              const hasLat = f.count > 0 && safeFinite(f.avgLatencyMs) > 0;
              const pct =
                metric === 'errorRate'
                  ? Math.min(100, (safeFinite(f.errorRate) / maxErr) * 100)
                  : hasLat
                    ? Math.min(100, (safeFinite(f.avgLatencyMs) / maxLat) * 100)
                    : 0;
              const fillColor =
                metric === 'errorRate'
                  ? f.count === 0
                    ? 'var(--border-strong)'
                    : f.errorRate > 0.12
                      ? 'var(--red)'
                      : f.errorRate > 0.05
                        ? 'var(--amber)'
                        : 'var(--green)'
                  : !hasLat
                    ? 'var(--border-strong)'
                    : f.avgLatencyMs > 300
                      ? 'var(--amber)'
                      : 'var(--accent)';
              const barWidth =
                metric === 'errorRate'
                  ? Math.max(f.count > 0 ? 4 : 0, pct)
                  : hasLat
                    ? Math.max(4, pct)
                    : 0;
              const emptyText = f.code === '左5' ? '备用拇指' : '暂无';

              return (
                <div key={f.code} className="finger-row tabular">
                  <div>
                    <span style={{ fontWeight: 600 }}>{f.code}</span>{' '}
                    <span style={{ color: 'var(--text-muted)' }}>
                      {f.name.replace('左手', '').replace('右手', '')}
                    </span>
                  </div>
                  <div className="finger-bar-track">
                    <div
                      className="finger-bar-fill"
                      style={{ width: `${barWidth}%`, background: fillColor }}
                    />
                  </div>
                  <div className="finger-row-val">
                    {f.count > 0
                      ? metric === 'errorRate'
                        ? `${formatPercent(f.errorRate)} · ${f.count}次`
                        : hasLat
                          ? `${Math.round(f.avgLatencyMs)}ms · ${f.count}次`
                          : `-- · ${f.count}次`
                      : emptyText}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">易错与较慢的连续按键</h2>
        {(data?.bigrams.length ?? 0) === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            暂无二连键统计数据
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>二连键</th>
                  <th>特征</th>
                  <th>敲击数</th>
                  <th>错敲次数</th>
                  <th>错误率</th>
                  <th>平均延迟</th>
                </tr>
              </thead>
              <tbody>
                {data!.bigrams.map((bg) => (
                  <tr key={bg.pair}>
                    <td style={{ fontWeight: 650, letterSpacing: '0.06em' }}>{bg.pair}</td>
                    <td className={bg.sameFinger ? 'text-warn' : 'text-muted'}>
                      {bg.sameFinger ? '同指跳转' : '异指衔接'}
                    </td>
                    <td>{bg.count.toLocaleString()}</td>
                    <td className={bg.errorCount > 0 ? 'text-bad' : 'text-muted'}>
                      {bg.errorCount}
                    </td>
                    <td>{formatPercent(bg.errorRate)}</td>
                    <td>{bg.avgLatencyMs > 0 ? `${Math.round(bg.avgLatencyMs)} ms` : '--'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Shift 组合键</h2>
        {(data?.shiftCombos.length ?? 0) === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            暂无大写或符号 Shift 组合键记录
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>配合小指</th>
                  <th>敲击总数</th>
                  <th>错敲次数</th>
                  <th>可能漏按 Shift</th>
                  <th>漏按占比</th>
                </tr>
              </thead>
              <tbody>
                {data!.shiftCombos.map((sc) => (
                  <tr key={sc.shiftFinger}>
                    <td style={{ fontWeight: 600 }}>{sc.shiftFinger} Shift</td>
                    <td>{sc.count.toLocaleString()}</td>
                    <td className={sc.errorCount > 0 ? 'text-bad' : 'text-muted'}>
                      {sc.errorCount}
                    </td>
                    <td>{sc.possibleShiftMissCount}</td>
                    <td>
                      {sc.count > 0
                        ? formatPercent(sc.possibleShiftMissCount / sc.count)
                        : '0.0%'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
