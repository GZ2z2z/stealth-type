import { useState } from 'react';
import type { DailyPoint } from '../types';

interface Heatmap365Props {
  data: DailyPoint[];
}

export function Heatmap365({ data }: Heatmap365Props) {
  const [hover, setHover] = useState<DailyPoint | null>(null);
  const maxVal = Math.max(1, ...data.map((d) => d.keystrokes));

  const levelColor = (count: number) => {
    if (count <= 0) return 'var(--heat-0)';
    const ratio = count / maxVal;
    if (ratio < 0.25) return 'var(--heat-1)';
    if (ratio < 0.5) return 'var(--heat-2)';
    if (ratio < 0.78) return 'var(--heat-3)';
    return 'var(--heat-4)';
  };

  // Group into 7-row columns (Sunday -> Saturday alignment approximation from trailing 365 days)
  const columns: DailyPoint[][] = [];
  for (let i = 0; i < data.length; i += 7) {
    columns.push(data.slice(i, i + 7));
  }

  return (
    <div>
      <div style={{ overflowX: 'auto', paddingBottom: 4 }}>
        <div style={{ display: 'flex', gap: 3, minWidth: 740 }}>
          {columns.map((col, ci) => (
            <div key={ci} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              {col.map((day) => (
                <div
                  key={day.date}
                  onMouseEnter={() => setHover(day)}
                  onMouseLeave={() => setHover(null)}
                  style={{
                    width: 11,
                    height: 11,
                    borderRadius: 3,
                    background: levelColor(day.keystrokes),
                    cursor: 'default'
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, fontSize: 13, color: 'var(--text-muted)' }}>
        <span className="tabular">
          {hover
            ? `${hover.date} · ${hover.keystrokes} 键${hover.avgCpm > 0 ? ` · ${hover.avgCpm.toFixed(0)} CPM` : ''}`
            : '最近 365 天练习热力图'}
        </span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <span>少</span>
          {['var(--heat-0)', 'var(--heat-1)', 'var(--heat-2)', 'var(--heat-3)', 'var(--heat-4)'].map((c, idx) => (
            <span key={idx} style={{ width: 10, height: 10, borderRadius: 2.5, background: c, display: 'inline-block' }} />
          ))}
          <span>多</span>
        </span>
      </div>
    </div>
  );
}
