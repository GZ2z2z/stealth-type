import { Activity, Gauge, Target } from 'lucide-react';
import { useMemo, useState } from 'react';
import { KeyboardHeatmap } from '../components/KeyboardHeatmap';
import type { ConfusionPairStat, FingerKeyStats, KeyStat } from '../types';
import { getFingerInfo } from '../typing/fingerMap';
import { computeStabilityRatio, formatConsistencyLabel } from '../utils/analytics';
import {
  type AnsiHeatmapKeyDef,
  type HeatmapMetric,
  computeKeyDragScore,
  formatPercent,
  mergeKeyStats,
  safeFinite
} from '../utils/dashboard';

interface FingersKeysViewProps {
  data: FingerKeyStats | null;
  loading: boolean;
  error: string | null;
  rangeDays: number | null;
  onRangeChange: (days: number | null) => void;
  onRetry: () => void;
  onStartPractice: (bankId?: string) => void;
}

function prettyKey(raw: string): string {
  if (raw === ' ') return '空格';
  return raw;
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
  const [metric, setMetric] = useState<HeatmapMetric>('drag');
  const [selectedKeyDef, setSelectedKeyDef] = useState<AnsiHeatmapKeyDef | null>(null);

  const byKey = useMemo(() => {
    const map = new Map<string, KeyStat>();
    for (const k of data?.keys ?? []) {
      map.set(k.key, k);
    }
    return map;
  }, [data?.keys]);

  const selectedKey = useMemo(() => {
    if (!selectedKeyDef) return null;
    const stat = mergeKeyStats(selectedKeyDef.match ?? [], byKey);
    return { def: selectedKeyDef, stat };
  }, [selectedKeyDef, byKey]);

  const fingers = data?.fingers ?? [];
  const confusions = data?.confusionPairs ?? [];
  const globalP50 = data?.globalP50LatencyMs ?? 0;
  const globalP90 = data?.globalP90LatencyMs ?? 0;
  const stabilityRatio = computeStabilityRatio(globalP50, globalP90);

  const maxErr = Math.max(0.05, ...fingers.map((f) => safeFinite(f.errorRate, 0)));
  const maxLat = Math.max(200, ...fingers.map((f) => safeFinite(f.p50LatencyMs ?? f.avgLatencyMs, 0)));
  const maxDrag = Math.max(10, ...fingers.map((f) => safeFinite(f.dragScore ?? 0, 0)));

  const slowestFinger = useMemo(() => {
    const active = fingers.filter((f) => f.count > 0 && safeFinite(f.dragScore ?? 0) > 0);
    if (active.length === 0) return null;
    return active.reduce((best, curr) =>
      safeFinite(curr.dragScore ?? 0) > safeFinite(best.dragScore ?? 0) ? curr : best
    );
  }, [fingers]);

  const ranking = useMemo(() => {
    const all = data?.keys ?? [];
    return all
      .filter((k) => {
        if (!k.count) return false;
        if (metric === 'errorRate') return k.errorCount > 0;
        if (metric === 'drag') return computeKeyDragScore(k) > 0;
        return (k.p50LatencyMs ?? k.avgLatencyMs) > 0;
      })
      .sort((a, b) => {
        if (metric === 'errorRate') return b.errorRate - a.errorRate || b.count - a.count;
        if (metric === 'drag') {
          return computeKeyDragScore(b) - computeKeyDragScore(a) || b.count - a.count;
        }
        return (b.p50LatencyMs ?? b.avgLatencyMs) - (a.p50LatencyMs ?? a.avgLatencyMs);
      })
      .slice(0, 6);
  }, [data?.keys, metric]);

  const selectedKeyConfusions = useMemo<ConfusionPairStat[]>(() => {
    if (!selectedKey?.def.match || !data?.keyConfusions) return [];
    const out: ConfusionPairStat[] = [];
    for (const ch of selectedKey.def.match) {
      const list = data.keyConfusions[ch];
      if (list) out.push(...list);
    }
    return out.sort((a, b) => b.count - a.count).slice(0, 4);
  }, [selectedKey, data?.keyConfusions]);

  const selectedKeyBigrams = useMemo(() => {
    if (!selectedKey?.def.match || !data?.bigrams) return [];
    const chars = new Set(selectedKey.def.match);
    return data.bigrams.filter((bg) => Array.from(bg.pair).some((c) => chars.has(c))).slice(0, 3);
  }, [selectedKey, data?.bigrams]);

  return (
    <div className="finger-page">
      <div className="page-header">
        <div>
          <h1 className="page-title">指法分析</h1>
          <p className="page-sub">定位拖后腿手指、易错键位映射与打字节奏一致性</p>
        </div>

        <div className="page-header-actions">
          <div className="segmented" role="tablist" aria-label="着色指标">
            {([
              { id: 'drag', label: '拖后腿指数' },
              { id: 'latency', label: '中位延迟 P50' },
              { id: 'errorRate', label: '错误率' }
            ] as const).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="tab"
                aria-selected={metric === opt.id}
                className={metric === opt.id ? 'active' : ''}
                onClick={() => setMetric(opt.id)}
              >
                {opt.label}
              </button>
            ))}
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

      <div className="finger-kpi-strip tabular">
        <div className="card finger-kpi-tile">
          <span className="finger-kpi-label">
            <Activity size={14} aria-hidden="true" /> 击键一致性
          </span>
          <strong>{formatConsistencyLabel(data?.consistency)}</strong>
          <small>
            {data?.consistency != null
              ? data.consistency >= 80
                ? '节奏均匀丝滑'
                : data.consistency >= 60
                  ? '节奏基本稳定'
                  : '忽快忽慢需稳节奏'
              : '样本短'}
          </small>
        </div>
        <div className="card finger-kpi-tile">
          <span className="finger-kpi-label">
            <Gauge size={14} aria-hidden="true" /> 中位延迟 P50 / P90
          </span>
          <strong>
            {globalP50 > 0 ? `${Math.round(globalP50)} ms` : '--'}
            {globalP90 > 0 && <span className="finger-kpi-sub"> / {Math.round(globalP90)}</span>}
          </strong>
          <small>排除 &gt;2s 停顿的真实响应</small>
        </div>
        <div className="card finger-kpi-tile">
          <span className="finger-kpi-label">节奏稳定度 (P90/P50)</span>
          <strong>{stabilityRatio !== null ? `${stabilityRatio.toFixed(2)}×` : '--'}</strong>
          <small>
            {stabilityRatio === null
              ? '样本不足'
              : stabilityRatio <= 1.8
                ? '分布紧致'
                : '存在卡顿长尾'}
          </small>
        </div>
        <div className="card finger-kpi-tile">
          <span className="finger-kpi-label">最拖后腿手指</span>
          <strong>{slowestFinger ? `${slowestFinger.code} ${slowestFinger.name.replace('左手', '').replace('右手', '')}` : '--'}</strong>
          <small>
            {slowestFinger
              ? `阻力分 ${(slowestFinger.dragScore ?? 0).toFixed(1)} · 错率 ${formatPercent(slowestFinger.errorRate)}`
              : '暂无足够数据'}
          </small>
        </div>
      </div>

      <div className="key-report">
        <div className="card">
          <h2 className="card-title">单键延迟与错误热力图</h2>
          <KeyboardHeatmap
            keys={data?.keys ?? []}
            metric={metric}
            selectedKeyId={selectedKeyDef?.id ?? null}
            onSelectKey={(selection) => setSelectedKeyDef(selection?.def ?? null)}
          />
        </div>

        <section className="card key-rank">
          <h2 className="card-title">
            {selectedKey
              ? `按键「${selectedKey.def.label}」下钻`
              : metric === 'errorRate'
                ? '易错按键'
                : metric === 'drag'
                  ? '最拖后腿的按键'
                  : '反应最慢的按键'}
          </h2>
          {selectedKey ? (
            <div className="key-drilldown tabular">
              <div className="key-drilldown-head">
                <kbd>{selectedKey.def.label}</kbd>
                <div>
                  <strong>{selectedKey.def.finger}</strong>
                  <small>
                    {selectedKey.stat.count.toLocaleString()} 次 · 错率{' '}
                    {formatPercent(selectedKey.stat.errRate)}
                  </small>
                </div>
                <button
                  type="button"
                  className="btn-secondary is-compact"
                  onClick={() => setSelectedKeyDef(null)}
                >
                  返回排行
                </button>
              </div>
              <div className="key-drilldown-metrics">
                <span>P50：{selectedKey.stat.p50 > 0 ? `${Math.round(selectedKey.stat.p50)} ms` : '--'}</span>
                <span>P90：{selectedKey.stat.p90 > 0 ? `${Math.round(selectedKey.stat.p90)} ms` : '--'}</span>
                <span>基线比：{selectedKey.stat.relRatio > 0 ? `${selectedKey.stat.relRatio.toFixed(2)}×` : '--'}</span>
              </div>
              <div className="key-drilldown-block">
                <div className="key-drilldown-title">最常误敲成</div>
                {selectedKeyConfusions.length === 0 ? (
                  <small className="text-muted">暂无误敲映射</small>
                ) : (
                  selectedKeyConfusions.map((c) => (
                    <div key={`${c.expected}-${c.actual}`} className="key-drilldown-row">
                      <span>
                        <kbd>{prettyKey(c.expected)}</kbd> → <kbd>{prettyKey(c.actual)}</kbd>
                      </span>
                      <span className="text-muted">{c.category}</span>
                      <strong>{c.count} 次</strong>
                    </div>
                  ))
                )}
              </div>
              {selectedKeyBigrams.length > 0 && (
                <div className="key-drilldown-block">
                  <div className="key-drilldown-title">关联慢连击</div>
                  {selectedKeyBigrams.map((b) => (
                    <div key={b.pair} className="key-drilldown-row">
                      <span style={{ fontWeight: 600 }}>{b.pair}</span>
                      <span className="text-muted">{b.sameFinger ? '同指' : '异指'}</span>
                      <strong>{Math.round(b.avgLatencyMs)} ms</strong>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              {!ranking.length && (
                <div className="empty-state">{loading ? '正在读取记录…' : '暂无相应记录'}</div>
              )}
              {ranking.map((k) => (
                <div className="rank-row" key={k.key}>
                  <kbd>{prettyKey(k.key)}</kbd>
                  <div>
                    {k.finger}
                    <small>{k.count.toLocaleString()} 次</small>
                  </div>
                  <b>
                    {metric === 'errorRate'
                      ? formatPercent(k.errorRate)
                      : metric === 'drag'
                        ? `${computeKeyDragScore(k).toFixed(1)} 分`
                        : `${Math.round(k.p50LatencyMs ?? k.avgLatencyMs)} ms`}
                  </b>
                </div>
              ))}
            </>
          )}
        </section>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">易错键位映射表（Confusion Matrix）</h2>
        {confusions.length === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            暂无误敲映射记录，继续练习后将自动识别你常混淆的按键对
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>预期 → 误敲</th>
                  <th>次数</th>
                  <th>占该键错误比</th>
                  <th>归因类型</th>
                  <th>涉及手指</th>
                  <th>针对练习</th>
                </tr>
              </thead>
              <tbody>
                {confusions.map((c) => (
                  <tr key={`${c.expected}-${c.actual}`}>
                    <td className="confusion-pair-cell">
                      <kbd>{prettyKey(c.expected)}</kbd>
                      <span className="text-muted"> → </span>
                      <kbd className="is-wrong">{prettyKey(c.actual)}</kbd>
                    </td>
                    <td className="text-bad">{c.count}</td>
                    <td>{formatPercent(c.keyErrorShare)}</td>
                    <td className={c.category === '邻键误触' || c.category === '漏按 Shift' ? 'text-warn' : 'text-muted'}>
                      {c.category}
                    </td>
                    <td className="text-muted">
                      {c.expectedFinger} → {c.actualFinger}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn-secondary is-compact"
                        onClick={() => {
                          if (c.category === '漏按 Shift' || c.category === '误按 Shift/大写') {
                            const sf =
                              getFingerInfo(c.expected).shiftFinger ??
                              getFingerInfo(c.actual).shiftFinger;
                            onStartPractice(sf === '左1' ? 'left-shift' : 'right-shift');
                          } else {
                            onStartPractice(
                              `confusion:${encodeURIComponent(c.expected)}:${encodeURIComponent(c.actual)}`
                            );
                          }
                        }}
                      >
                        专练此对
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h2 className="card-title">十指表现与阻力对比</h2>
        {fingers.length === 0 ? (
          <div className="empty-state" style={{ padding: '20px 12px' }}>
            {loading ? '正在加载十指统计…' : '暂无十指统计数据'}
          </div>
        ) : (
          <div className="finger-grid">
            {fingers.map((f) => {
              const p50 = safeFinite(f.p50LatencyMs ?? f.avgLatencyMs, 0);
              const drag = safeFinite(f.dragScore ?? 0, 0);
              const hasLat = f.count > 0 && p50 > 0;
              const pct =
                metric === 'errorRate'
                  ? Math.min(100, (safeFinite(f.errorRate) / maxErr) * 100)
                  : metric === 'drag'
                    ? Math.min(100, (drag / maxDrag) * 100)
                    : hasLat
                      ? Math.min(100, (p50 / maxLat) * 100)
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
                  : metric === 'drag'
                    ? f.count === 0
                      ? 'var(--border-strong)'
                      : drag > 25
                        ? 'var(--red)'
                        : drag > 12
                          ? 'var(--amber)'
                          : 'var(--green)'
                    : !hasLat
                      ? 'var(--border-strong)'
                      : p50 > 300
                        ? 'var(--amber)'
                        : 'var(--accent)';
              const barWidth =
                metric === 'errorRate'
                  ? Math.max(f.count > 0 ? 4 : 0, pct)
                  : metric === 'drag'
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
                        : metric === 'drag'
                          ? `阻力 ${drag.toFixed(1)} · ${hasLat ? `${Math.round(p50)}ms` : '--'}`
                          : hasLat
                            ? `P50 ${Math.round(p50)}ms · ${f.count}次`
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
