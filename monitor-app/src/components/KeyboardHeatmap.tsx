import { useMemo, useState } from 'react';
import type { KeyStat } from '../types';
import {
  ANSI_HEATMAP_ROWS,
  type AnsiHeatmapKeyDef,
  type MergedKeyStat,
  getKeyHeatTier,
  mergeKeyStats
} from '../utils/dashboard';

interface KeyboardHeatmapProps {
  keys: KeyStat[];
  metric: 'errorRate' | 'latency';
}

export function KeyboardHeatmap({ keys, metric }: KeyboardHeatmapProps) {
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
      : [
          { tier: 'empty', label: '无延迟' },
          { tier: 'good', label: '≤140ms' },
          { tier: 'info', label: '≤240ms' },
          { tier: 'warn', label: '≤380ms' },
          { tier: 'severe', label: '>380ms' }
        ];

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
                const ariaSummary =
                  stat.count > 0
                    ? `${def.label}，${def.finger}，敲击 ${stat.count} 次，错敲 ${stat.err} 次，错误率 ${((stat.err / stat.count) * 100).toFixed(1)}%，平均延迟 ${stat.hasLatency ? `${Math.round(stat.lat)} 毫秒` : '无数据'}`
                    : `${def.label}，${def.finger}，暂无敲击数据`;

                return (
                  <button
                    key={def.id}
                    type="button"
                    className={`kb-key kb-tier-${tier}`}
                    style={{ flex: `${def.u} 1 0%` }}
                    aria-label={ariaSummary}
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
            ? hovered.stat.count > 0
              ? `${hovered.def.label}${hovered.def.sub ? ` / ${hovered.def.sub}` : ''}（${hovered.def.finger}）· 敲击 ${hovered.stat.count.toLocaleString()} 次 · 错敲 ${hovered.stat.err} 次 (${((hovered.stat.err / hovered.stat.count) * 100).toFixed(1)}%) · 平均延迟 ${hovered.stat.hasLatency ? `${Math.round(hovered.stat.lat)} ms` : '--'}`
              : `${hovered.def.label}${hovered.def.sub ? ` / ${hovered.def.sub}` : ''}（${hovered.def.finger}）· 暂无敲击数据`
            : '悬停或聚焦任意按键查看敲击次数、错误率与响应延迟'}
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
