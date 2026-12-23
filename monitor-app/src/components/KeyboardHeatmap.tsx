import { useState } from 'react';
import type { KeyStat } from '../types';

interface KeyboardHeatmapProps {
  keys: KeyStat[];
  metric: 'errorRate' | 'latency';
}

interface KeyDef {
  label: string;
  match: string[];
  finger: string;
  w?: number;
}

const ROWS: KeyDef[][] = [
  [
    { label: '`', match: ['`', '~'], finger: '左1' },
    { label: '1', match: ['1', '!'], finger: '左1' },
    { label: '2', match: ['2', '@'], finger: '左2' },
    { label: '3', match: ['3', '#'], finger: '左3' },
    { label: '4', match: ['4', '$'], finger: '左4' },
    { label: '5', match: ['5', '%'], finger: '左4' },
    { label: '6', match: ['6', '^'], finger: '右2' },
    { label: '7', match: ['7', '&'], finger: '右2' },
    { label: '8', match: ['8', '*'], finger: '右3' },
    { label: '9', match: ['9', '('], finger: '右4' },
    { label: '0', match: ['0', ')'], finger: '右5' },
    { label: '-', match: ['-', '_'], finger: '右5' },
    { label: '=', match: ['=', '+'], finger: '右5' }
  ],
  [
    { label: 'Q', match: ['q', 'Q'], finger: '左1' },
    { label: 'W', match: ['w', 'W'], finger: '左2' },
    { label: 'E', match: ['e', 'E'], finger: '左3' },
    { label: 'R', match: ['r', 'R'], finger: '左4' },
    { label: 'T', match: ['t', 'T'], finger: '左4' },
    { label: 'Y', match: ['y', 'Y'], finger: '右2' },
    { label: 'U', match: ['u', 'U'], finger: '右2' },
    { label: 'I', match: ['i', 'I'], finger: '右3' },
    { label: 'O', match: ['o', 'O'], finger: '右4' },
    { label: 'P', match: ['p', 'P'], finger: '右5' },
    { label: '[', match: ['[', '{'], finger: '右5' },
    { label: ']', match: [']', '}'], finger: '右5' },
    { label: '\\', match: ['\\', '|'], finger: '右5' }
  ],
  [
    { label: 'A', match: ['a', 'A'], finger: '左1' },
    { label: 'S', match: ['s', 'S'], finger: '左2' },
    { label: 'D', match: ['d', 'D'], finger: '左3' },
    { label: 'F', match: ['f', 'F'], finger: '左4' },
    { label: 'G', match: ['g', 'G'], finger: '左4' },
    { label: 'H', match: ['h', 'H'], finger: '右2' },
    { label: 'J', match: ['j', 'J'], finger: '右2' },
    { label: 'K', match: ['k', 'K'], finger: '右3' },
    { label: 'L', match: ['l', 'L'], finger: '右4' },
    { label: ';', match: [';', ':'], finger: '右5' },
    { label: "'", match: ["'", '"'], finger: '右5' }
  ],
  [
    { label: 'Z', match: ['z', 'Z'], finger: '左1' },
    { label: 'X', match: ['x', 'X'], finger: '左2' },
    { label: 'C', match: ['c', 'C'], finger: '左3' },
    { label: 'V', match: ['v', 'V'], finger: '左4' },
    { label: 'B', match: ['b', 'B'], finger: '左4' },
    { label: 'N', match: ['n', 'N'], finger: '右2' },
    { label: 'M', match: ['m', 'M'], finger: '右2' },
    { label: ',', match: [',', '<'], finger: '右3' },
    { label: '.', match: ['.', '>'], finger: '右4' },
    { label: '/', match: ['/', '?'], finger: '右5' }
  ],
  [
    { label: 'Space', match: [' '], finger: '右1', w: 280 }
  ]
];

export function KeyboardHeatmap({ keys, metric }: KeyboardHeatmapProps) {
  const [hovered, setHovered] = useState<{ def: KeyDef; count: number; err: number; lat: number } | null>(null);

  const byKey = new Map<string, KeyStat>();
  for (const k of keys) {
    byKey.set(k.key, k);
  }

  const mergeKey = (def: KeyDef) => {
    let count = 0;
    let err = 0;
    let latSum = 0;
    let latCount = 0;
    for (const ch of def.match) {
      const st = byKey.get(ch);
      if (st) {
        count += st.count;
        err += st.errorCount;
        if (st.avgLatencyMs > 0) {
          latSum += st.avgLatencyMs * st.count;
          latCount += st.count;
        }
      }
    }
    return {
      count,
      err,
      errRate: count > 0 ? err / count : 0,
      lat: latCount > 0 ? latSum / latCount : 0
    };
  };

  const getColor = (count: number, errRate: number, lat: number): { bg: string; fg: string } => {
    if (count === 0) {
      return { bg: 'var(--bg-subtle)', fg: 'var(--text-muted)' };
    }
    if (metric === 'errorRate') {
      if (errRate === 0) return { bg: 'var(--green-soft)', fg: 'var(--green)' };
      if (errRate < 0.06) return { bg: 'rgba(255, 149, 0, 0.16)', fg: 'var(--amber)' };
      if (errRate < 0.14) return { bg: 'rgba(255, 100, 50, 0.24)', fg: 'var(--red)' };
      return { bg: 'rgba(255, 59, 48, 0.34)', fg: 'var(--red)' };
    }
    if (lat <= 140) return { bg: 'var(--green-soft)', fg: 'var(--green)' };
    if (lat <= 240) return { bg: 'var(--accent-soft)', fg: 'var(--accent)' };
    if (lat <= 380) return { bg: 'var(--amber-soft)', fg: 'var(--amber)' };
    return { bg: 'var(--red-soft)', fg: 'var(--red)' };
  };

  return (
    <div>
      <div className="kb-wrap">
        {ROWS.map((row, ri) => (
          <div key={ri} className="kb-row">
            {row.map((def) => {
              const stat = mergeKey(def);
              const color = getColor(stat.count, stat.errRate, stat.lat);
              return (
                <div
                  key={def.label}
                  className="kb-key"
                  style={{
                    width: def.w ?? 48,
                    background: color.bg,
                    color: color.fg
                  }}
                  onMouseEnter={() => setHovered({ def, count: stat.count, err: stat.err, lat: stat.lat })}
                  onMouseLeave={() => setHovered(null)}
                >
                  <span>{def.label}</span>
                  <span className="kb-key-sub">{def.finger}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>

      <div className="tooltip-bar">
        {hovered
          ? hovered.count > 0
            ? `${hovered.def.label}（${hovered.def.finger}）· 敲击 ${hovered.count} 次 · 错敲 ${hovered.err} 次 (${((hovered.err / hovered.count) * 100).toFixed(1)}%) · 平均延迟 ${Math.round(hovered.lat)} ms`
            : `${hovered.def.label}（${hovered.def.finger}）· 暂无敲击数据`
          : '悬停任意按键查看敲击次数、错误率与响应延迟'}
      </div>
    </div>
  );
}
