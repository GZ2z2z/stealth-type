import { useState } from 'react';
import { KeyboardHeatmap } from '../components/KeyboardHeatmap';
import type { FingerKeyStats } from '../types';

interface FingersKeysViewProps {
  data: FingerKeyStats | null;
  rangeDays: number | null;
  onRangeChange: (days: number | null) => void;
}

export function FingersKeysView({ data, rangeDays, onRangeChange }: FingersKeysViewProps) {
  const [metric, setMetric] = useState<'errorRate' | 'latency'>('errorRate');

  const fingers = data?.fingers ?? [];
  const maxErr = Math.max(0.05, ...fingers.map((f) => f.errorRate));
  const maxLat = Math.max(200, ...fingers.map((f) => f.avgLatencyMs));

  return (
    <div>
      <div className="page-header">
        <div>
          <h1 className="page-title">指法与按键</h1>
          <p className="page-sub">定位十指弱项与易错键位，单独统计 Shift 组合键表现</p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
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
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">键盘热力图</h2>
        <KeyboardHeatmap keys={data?.keys ?? []} metric={metric} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">十指统计（按基础目标键归因）</h2>
        <div className="finger-grid">
          {fingers.map((f) => {
            const pct = metric === 'errorRate'
              ? Math.min(100, (f.errorRate / maxErr) * 100)
              : Math.min(100, (f.avgLatencyMs / maxLat) * 100);
            const fillColor = metric === 'errorRate'
              ? f.count === 0
                ? 'var(--border-strong)'
                : f.errorRate > 0.12
                  ? 'var(--red)'
                  : f.errorRate > 0.05
                    ? 'var(--amber)'
                    : 'var(--green)'
              : f.count === 0
                ? 'var(--border-strong)'
                : f.avgLatencyMs > 300
                  ? 'var(--amber)'
                  : 'var(--accent)';
            return (
              <div key={f.code} className="finger-row tabular">
                <div>
                  <span style={{ fontWeight: 600 }}>{f.code}</span>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{f.name.replace('左手', '').replace('右手', '')}</span>
                </div>
                <div className="finger-bar-track">
                  <div className="finger-bar-fill" style={{ width: `${Math.max(f.count > 0 ? 4 : 0, pct)}%`, background: fillColor }} />
                </div>
                <div style={{ textAlign: 'right', color: 'var(--text-secondary)' }}>
                  {f.count > 0
                    ? metric === 'errorRate'
                      ? `${(f.errorRate * 100).toFixed(1)}% · ${f.count}次`
                      : `${Math.round(f.avgLatencyMs)}ms · ${f.count}次`
                    : '暂无'}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">易错与最慢二连键（Bigram 转移）</h2>
        {(data?.bigrams.length ?? 0) === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            暂无二连键统计数据
          </div>
        ) : (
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
                  <td style={{ color: bg.sameFinger ? 'var(--amber)' : 'var(--text-muted)' }}>
                    {bg.sameFinger ? '同指跳转' : '异指衔接'}
                  </td>
                  <td>{bg.count}</td>
                  <td style={{ color: bg.errorCount > 0 ? 'var(--red)' : 'var(--text-muted)' }}>{bg.errorCount}</td>
                  <td>{(bg.errorRate * 100).toFixed(1)}%</td>
                  <td>{bg.avgLatencyMs > 0 ? `${Math.round(bg.avgLatencyMs)} ms` : '--'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="card">
        <h2 className="card-title">Shift 组合键专项统计</h2>
        {(data?.shiftCombos.length ?? 0) === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            暂无大写或符号 Shift 组合键记录
          </div>
        ) : (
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
                  <td>{sc.count}</td>
                  <td>{sc.errorCount}</td>
                  <td>{sc.possibleShiftMissCount}</td>
                  <td>{sc.count > 0 ? `${((sc.possibleShiftMissCount / sc.count) * 100).toFixed(1)}%` : '0.0%'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
