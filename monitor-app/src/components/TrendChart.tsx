import { useId, useRef, useState } from 'react';
import type { DailyPoint } from '../types';
import {
  buildSegmentedSmoothPaths,
  buildSmoothPath,
  formatPercent,
  hasDailyPractice,
  isDailyPointActive,
  safeFinite,
  shouldShowXAxisLabel
} from '../utils/dashboard';

interface TrendChartProps {
  data: DailyPoint[];
  speedUnit: 'cpm' | 'wpm';
}

export function TrendChart({ data, speedUnit }: TrendChartProps) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [activeIdx, setActiveIdx] = useState<number>(() => Math.max(0, data.length - 1));
  const itemRefs = useRef<Array<SVGRectElement | null>>([]);
  const gradId = `cpmGrad-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const safeActiveIdx = data.length === 0 ? 0 : Math.min(activeIdx, data.length - 1);

  const w = 640;
  const h = 180;
  const padL = 32;
  const padR = 42;
  const padT = 18;
  const padB = 30;
  const innerW = w - padL - padR;
  const innerH = h - padT - padB;

  const hasData = data.some(hasDailyPractice);
  if (!hasData) {
    return (
      <div className="empty-state" style={{ padding: '52px 16px' }}>
        暂无该周期趋势数据，可在「练习」页开始或于 VS Code 中按 Alt+R 自动记录。
      </div>
    );
  }

  const divisor = speedUnit === 'wpm' ? 5 : 1;
  const maxCpm = Math.ceil(Math.max(100, ...data.map(p=>safeFinite(p.avgCpm))) * 1.1 / 40) * 40;
  const stepX = data.length > 1 ? innerW / (data.length - 1) : 0;
  const xFor = (i: number) => (data.length === 1 ? padL + innerW / 2 : padL + i * stepX);

  const cpmPts = data.map((p, i) => ({
    x: xFor(i),
    y: padT + innerH - (Math.max(0, safeFinite(p.avgCpm, 0)) / maxCpm) * innerH
  }));

  const accPtsNullable = data.map((p, i) => {
    if (!isDailyPointActive(p)) {
      return null;
    }
    const clamped = Math.max(0.5, Math.min(1, safeFinite(p.accuracy, 1)));
    return {
      x: xFor(i),
      y: padT + innerH - ((clamped - 0.5) / 0.5) * innerH
    };
  });

  const cpmPath = buildSmoothPath(cpmPts);
  const areaPath =
    cpmPts.length > 1
      ? `${cpmPath} L ${cpmPts[cpmPts.length - 1].x} ${padT + innerH} L ${cpmPts[0].x} ${padT + innerH} Z`
      : '';
  const { paths: accPaths, isolatedPoints: accIsolated } = buildSegmentedSmoothPaths(accPtsNullable);

  const hovered = hoverIdx !== null && hoverIdx < data.length ? data[hoverIdx] : null;
  const hoveredAccPt = hoverIdx !== null && hoverIdx < accPtsNullable.length ? accPtsNullable[hoverIdx] : null;
  const xLabelStep = Math.max(1, Math.ceil(data.length / 6));

  const formatHoverSummary = (point: DailyPoint): string => {
    if (!hasDailyPractice(point)) {
      return `${point.date} · 无练习记录`;
    }
    if (!isDailyPointActive(point)) {
      return `${point.date} · ${point.keystrokes.toLocaleString()} 键（无完整行）`;
    }
    return `${point.date} · ${Math.round(safeFinite(point.avgCpm) / divisor)} ${speedUnit.toUpperCase()} · ${formatPercent(point.accuracy)} · ${point.keystrokes.toLocaleString()} 键`;
  };

  return (
    <div>
      <div className="trend-header">
        <div className="trend-legend">
          <span className="trend-legend-item">
            <span className="trend-swatch" style={{ background: 'var(--accent)' }} aria-hidden="true" />
            速度 ({speedUnit.toUpperCase()})
          </span>
          <span className="trend-legend-item">
            <span className="trend-swatch" style={{ background: 'var(--green)' }} aria-hidden="true" />
            一次准确率 (%)
          </span>
        </div>
        <div className="trend-readout tabular" aria-live="polite">
          {hovered ? formatHoverSummary(hovered) : ''}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${w} ${h}`}
        className="trend-svg"
        role="img"
        aria-label="速度与一次准确率趋势折线图"
        onMouseLeave={() => setHoverIdx(null)}
      >
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {[0, 0.25, 0.5, 0.75, 1].map((t) => {
          const y = padT + innerH * (1 - t);
          return (
            <g key={t}>
              <line x1={padL} y1={y} x2={w - padR} y2={y} stroke="var(--border-hairline)" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 4} textAnchor="end" fontSize={13} fill="var(--text-muted)" className="tabular">
                {Math.round(maxCpm * t / divisor)}
              </text>
              <text x={w - padR + 8} y={y + 4} textAnchor="start" fontSize={13} fill="var(--text-muted)" className="tabular">
                {Math.round(50 + 50 * t)}%
              </text>
            </g>
          );
        })}

        {areaPath && <path d={areaPath} fill={`url(#${gradId})`} />}
        {cpmPts.length > 1 && (
          <path d={cpmPath} fill="none" stroke="var(--accent)" strokeWidth={2.4} strokeLinecap="round" />
        )}
        {cpmPts.length === 1 && (
          <circle cx={cpmPts[0].x} cy={cpmPts[0].y} r={4.5} fill="var(--accent)" stroke="var(--bg-card-solid)" strokeWidth={2} />
        )}

        {accPaths.map((d, idx) => (
          <path
            key={`acc-seg-${idx}`}
            d={d}
            fill="none"
            stroke="var(--green)"
            strokeWidth={2}
            strokeLinecap="round"
            opacity={0.92}
          />
        ))}
        {accIsolated.map((pt, idx) => (
          <circle
            key={`acc-dot-${idx}`}
            cx={pt.x}
            cy={pt.y}
            r={3.5}
            fill="var(--green)"
            stroke="var(--bg-card-solid)"
            strokeWidth={1.6}
          />
        ))}

        {data.map((p, i) => {
          const showLabel = shouldShowXAxisLabel(i, data.length, xLabelStep);
          const x = xFor(i);
          const hitW = data.length === 1 ? innerW : Math.max(12, stepX);
          return (
            <g key={p.date}>
              {showLabel && (
                <text x={x} y={h - 8} textAnchor="middle" fontSize={11} fill="var(--text-muted)" className="tabular">
                  {p.date.slice(5)}
                </text>
              )}
              <rect
                ref={(el) => {
                  itemRefs.current[i] = el;
                }}
                x={Math.max(padL, x - hitW / 2)}
                y={padT}
                width={hitW}
                height={innerH}
                fill="transparent"
                tabIndex={i === safeActiveIdx ? 0 : -1}
                role="button"
                aria-label={formatHoverSummary(p)}
                onMouseEnter={() => setHoverIdx(i)}
                onFocus={() => {
                  setActiveIdx(i);
                  setHoverIdx(i);
                }}
                onBlur={() => setHoverIdx((curr) => (curr === i ? null : curr))}
                onKeyDown={(e) => {
                  let next = i;
                  if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                    next = Math.max(0, i - 1);
                  } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                    next = Math.min(data.length - 1, i + 1);
                  } else if (e.key === 'Home') {
                    next = 0;
                  } else if (e.key === 'End') {
                    next = data.length - 1;
                  } else {
                    return;
                  }
                  e.preventDefault();
                  if (next !== i) {
                    setActiveIdx(next);
                    setHoverIdx(next);
                    itemRefs.current[next]?.focus();
                  }
                }}
              />
            </g>
          );
        })}

        {hoverIdx !== null && hoverIdx < cpmPts.length && (
          <g pointerEvents="none">
            <line
              x1={cpmPts[hoverIdx].x}
              y1={padT}
              x2={cpmPts[hoverIdx].x}
              y2={padT + innerH}
              stroke="var(--border-strong)"
            />
            <circle
              cx={cpmPts[hoverIdx].x}
              cy={cpmPts[hoverIdx].y}
              r={4.5}
              fill="var(--accent)"
              stroke="var(--bg-card-solid)"
              strokeWidth={2}
            />
            {hoveredAccPt && (
              <circle
                cx={hoveredAccPt.x}
                cy={hoveredAccPt.y}
                r={4}
                fill="var(--green)"
                stroke="var(--bg-card-solid)"
                strokeWidth={2}
              />
            )}
          </g>
        )}
      </svg>
    </div>
  );
}
