import { useMemo, useState } from 'react';
import type { KeyStat } from '../types';
import {
  ANSI_HEATMAP_ROWS,
  type AnsiHeatmapKeyDef,
  type HeatmapMetric,
  type MergedKeyStat,
  getKeyHeatTier,
  mergeKeyStats
} from '../utils/dashboard';

interface KeyboardHeatmapProps {
  keys: KeyStat[];
  metric: HeatmapMetric;
  selectedKeyId?: string | null;
  onSelectKey?: (selection: { def: AnsiHeatmapKeyDef; stat: MergedKeyStat } | null) => void;
}

export function KeyboardHeatmap({
  keys,
  metric,
  selectedKeyId,
  onSelectKey
}: KeyboardHeatmapProps) {
  const [hovered, setHovered] = useState<{ def: AnsiHeatmapKeyDef; stat: MergedKeyStat } | null>(null);

  const byKey = useMemo(() => {
    const map = new Map<string, KeyStat>();
    for (const k of keys) {
      map.set(k.key, k);
    }
    return map;
  }, [keys]);

  const legendItems =
    metric === 'errorRate'
      ? [
          { tier: 'empty', label: '暂无' },
          { tier: 'good', label: '0%' },
          { tier: 'warn', label: '<6%' },
          { tier: 'bad', label: '<14%' },
          { tier: 'severe', label: '≥14%' }
        ]
      : metric === 'drag'
        ? [
            { tier: 'empty', label: '无基线' },
            { tier: 'good', label: '≤1.0×' },
            { tier: 'info', label: '≤1.25×' },
            { tier: 'warn', label: '≤1.6×' },
            { tier: 'severe', label: '>1.6×' }
          ]
        : [
            { tier: 'empty', label: '无延迟' },
            { tier: 'good', label: '≤140ms' },
            { tier: 'info', label: '≤240ms' },
            { tier: 'warn', label: '≤380ms' },
            { tier: 'severe', label: '>380ms' }
          ];

  const formatSummary = (def: AnsiHeatmapKeyDef, stat: MergedKeyStat): string => {
    if (stat.count <= 0) {
      return `${def.label}${def.sub ? ` / ${def.sub}` : ''}（${def.finger}）· 暂无敲击数据`;
    }
    const p50Text = stat.hasLatency ? `${Math.round(stat.p50 > 0 ? stat.p50 : stat.lat)} ms` : '--';
    const p90Text = stat.p90 > 0 ? ` / P90 ${Math.round(stat.p90)} ms` : '';
    const relText = stat.relRatio > 0 ? ` · 相对基线 ${stat.relRatio.toFixed(2)}×` : '';
    return `${def.label}${def.sub ? ` / ${def.sub}` : ''}（${def.finger}）· 敲击 ${stat.count.toLocaleString()} 次 · 错敲 ${stat.err} (${((stat.err / stat.count) * 100).toFixed(1)}%) · P50 ${p50Text}${p90Text}${relText}`;
  };

  return (
    <div>
      <div className="kb-scroll">
        <div className="kb-board" role="group" aria-label="美式 ANSI 键盘按键热力图">
          {ANSI_HEATMAP_ROWS.map((row, ri) => (
            <div key={ri} className="kb-row">
              {row.map((def) => {
                if (def.decorative || !def.match) {
                  return (
                    <div
                      key={def.id}
                      className="kb-key is-mod"
                      style={{ flex: `${def.u} 1 0%` }}
                      aria-hidden="true"
                    >
                      <span className="kb-key-mod-label">{def.label}</span>
                    </div>
                  );
                }

                const stat = mergeKeyStats(def.match, byKey);
                const tier = getKeyHeatTier(stat, metric);
                const isHomeKey = def.id === 'f' || def.id === 'j';
                const isSelected = selectedKeyId === def.id;
                const ariaSummary = formatSummary(def, stat);

                return (
                  <button
                    key={def.id}
                    type="button"
                    aria-pressed={onSelectKey ? isSelected : undefined}
                    className={`kb-key kb-tier-${tier}${isSelected ? ' is-selected' : ''}`}
                    style={{ flex: `${def.u} 1 0%` }}
                    aria-label={ariaSummary}
                    onClick={() => onSelectKey?.(isSelected ? null : { def, stat })}
                    onMouseEnter={() => setHovered({ def, stat })}
                    onMouseLeave={() => setHovered((curr) => (curr?.def.id === def.id ? null : curr))}
                    onFocus={() => setHovered({ def, stat })}
                    onBlur={() => setHovered((curr) => (curr?.def.id === def.id ? null : curr))}
                  >
                    {def.sub && <span className="kb-key-shift-sub">{def.sub}</span>}
                    <span className="kb-key-main">{def.label}</span>
                    {def.finger && <span className="kb-key-sub">{def.finger}</span>}
                    {isHomeKey && <span className="kb-home-bump" aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          ))}
        </div>
      </div>

      <div className="kb-footer">
        <div className="tooltip-bar" aria-live="polite">
          {hovered
            ? formatSummary(hovered.def, hovered.stat)
            : '悬停查看指标，点击任意按键可查看易错映射与关联慢连击'}
        </div>

        <div className="kb-legend" aria-hidden="true">
          {legendItems.map((item) => (
            <span key={item.label} className="kb-legend-item">
              <span className={`kb-legend-swatch kb-tier-${item.tier}`} />
              <span>{item.label}</span>
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
