import { useState } from 'react';
import type { DailyPoint } from '../types';

interface TrendChartProps {
  data: DailyPoint[];
}

function buildSmoothPath(points: Array<{ x: number; y: number }>): string {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  return d;
}

export function TrendChart({ data }: TrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const w = 640;
  const h = 216;
  const padL = 42;
  const padR = 42;
  const padT = 18;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const hasData = data.some((p) => p.avgCpm > 0 || p.keystrokes > 0);
  if (!hasData) {
    return (
      <div className="empty-state" style={{ padding: '56px 16px' }}>
        暂无该周期趋势数据，在 VS Code 中按 Alt+R 开始练习即可自动记录。
      </div>
    );
  }

  const maxCpm = Math.max(100, ...data.map((p) => p.avgCpm)) * 1.15;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;

  const cpmPts = data.map((p, i) => ({
    x: padL + i * stepX,
    y: padT + innerH - (p.avgCpm / maxCpm) * innerH
  }));

  const accPts = data.map((p, i) => {
    const pct = p.keystrokes > 0 ? p.accuracy : 1;
    const clamped = Math.max(0.5, Math.min(1, pct));
    return {
      x: padL + i * stepX,
      y: padT + innerH - ((clamped - 0.5) / 0.5) * innerH
    };
  });

  const cpmPath = buildSmoothPath(cpmPts);
  const accPath = buildSmoothPath(accPts);
  const areaPath = cpmPts.length > 1
    ? `${cpmPath} L ${cpmPts[cpmPts.length - 1].x} ${padT + innerH} L ${cpmPts[0].x} ${padT + innerH} Z`
    : '';

  const hovered = hoverIdx !== null ? data[hoverIdx] : null;
  const xLabelStep = Math.max(1, Math.ceil(data.length / 6));

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8, fontSize: 13 }}>
        <div style={{ display: 'flex', gap: 16, color: 'var(--text-secondary)' }}>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 3, borderRadius: 2, background: 'var(--accent)' }} />
            速度 (CPM)
          </span>
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 10, height: 3, borderRadius: 2, background: 'var(--green)' }} />
            一次准确率 (%)
          </span>
        </div>
        <div className="tabular" style={{ color: 'var(--text-muted)', minHeight: 18 }}>
          {hovered
            ? `${hovered.date} · ${hovered.avgCpm.toFixed(0)} CPM · ${(hovered.accuracy * 100).toFixed(1)}% · ${hovered.keystrokes} 键`
            : '悬停查看每日明细'}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        style={{ width: '100%', height: 'auto', display: 'block' }}
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id="cpmGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--border-hairline)" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={11} fill="var(--text-muted)" className="tabular">
                {Math.round(maxCpm * t)}
              </text>
              <text x={w - padR + 8} y={y + 4} textAnchor="start" fontSize={11} fill="var(--text-muted)" className="tabular">
                {Math.round(50 + 50 * t)}%
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill="url(#cpmGrad)" />}
        <path d={cpmPath} fill="none" stroke="var(--accent)" strokeWidth={2.4} strokeLinecap="round" />
        <path d={accPath} fill="none" stroke="var(--green)" strokeWidth={2} strokeLinecap="round" opacity={0.9} />

        {data.map((p, i) => {
          const showLabel = i === 0 || i === data.length - 1 || i % xLabelStep === 0;
          const x = padL + i * stepX;
          return (
            <g key={p.date}>
              {showLabel && (
                <text x={x} y={h - 8} textAnchor="middle" fontSize={11} fill="var(--text-muted)" className="tabular">
                  {p.date.slice(5)}
                </text>
              )}
              <rect
                x={x - Math.max(8, stepX / 2)}
                y={padT}
                width={Math.max(16, stepX)}
                height={innerH}
                fill="transparent"
                onMouseEnter={() => setHoverIdx(i)}
              />
            </g>
          );
        })}

        {hoverIdx !== null && (
          <g pointerEvents="none">
            <line
              x1={cpmPts[hoverIdx].x}
              y1={padT}
              x2={cpmPts[hoverIdx].x}
              y2={padT + innerH}
              stroke="var(--border-strong)"
            />
            <circle cx={cpmPts[hoverIdx].x} cy={cpmPts[hoverIdx].y} r={4.5} fill="var(--accent)" stroke="var(--bg-card-solid)" strokeWidth={2} />
            <circle cx={accPts[hoverIdx].x} cy={accPts[hoverIdx].y} r={4} fill="var(--green)" stroke="var(--bg-card-solid)" strokeWidth={2} />
          </g>
        )}
      </svg>
    </div>
  );
}
