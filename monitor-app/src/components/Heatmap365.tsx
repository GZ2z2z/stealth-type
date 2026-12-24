import { useEffect, useMemo, useRef, useState } from 'react';
import type { DailyPoint } from '../types';
import { buildCalendarColumns, getHeatmapLevel, safeFinite } from '../utils/dashboard';

interface Heatmap365Props {
  data: DailyPoint[];
}

const WEEKDAY_LABELS = ['', '一', '', '三', '', '五', ''];
const LEVEL_VARS = [
  'var(--heat-0)',
  'var(--heat-1)',
  'var(--heat-2)',
  'var(--heat-3)',
  'var(--heat-4)'
] as const;

export function Heatmap365({ data }: Heatmap365Props) {
  const [hover, setHover] = useState<DailyPoint | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const maxVal = useMemo(
    () => Math.max(1, ...data.map((d) => safeFinite(d.keystrokes, 0))),
    [data]
  );

  const { columns, monthLabels } = useMemo(() => buildCalendarColumns(data), [data]);

  const monthByCol = useMemo(() => {
    const map = new Map<number, string>();
    for (const m of monthLabels) {
      map.set(m.colIndex, m.label);
    }
    return map;
  }, [monthLabels]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && el.scrollWidth > el.clientWidth) {
      el.scrollLeft = el.scrollWidth;
    }
  }, [columns.length]);

  if (data.length === 0) {
    return (
      <div className="empty-state" style={{ padding: '24px 12px' }}>
        暂无年度练习热力图数据
      </div>
    );
  }

  return (
    <div>
      <div className="hm-scroll" ref={scrollRef}>
        <div className="hm-grid-shell">
          <div className="hm-weekdays" aria-hidden="true">
            <div className="hm-month-spacer" />
            {WEEKDAY_LABELS.map((lbl, idx) => (
              <span key={idx} className="hm-weekday-label">
                {lbl}
              </span>
            ))}
          </div>

          <div className="hm-columns">
            {columns.map((col, ci) => {
              const monthLabel = monthByCol.get(ci);
              return (
                <div key={ci} className="hm-col">
                  <div className="hm-month-slot" aria-hidden="true">
                    {monthLabel ?? ''}
                  </div>
                  {col.map((day, ri) => {
                    if (!day) {
                      return <div key={`empty-${ci}-${ri}`} className="hm-cell is-empty" aria-hidden="true" />;
                    }
                    const level = getHeatmapLevel(day.keystrokes, maxVal);
                    const detail =
                      day.keystrokes > 0
                        ? `${day.date} · ${day.keystrokes.toLocaleString()} 键${day.avgCpm > 0 ? ` · ${Math.round(day.avgCpm)} CPM` : ''}`
                        : `${day.date} · 无练习记录`;
                    return (
                      <button
                        key={day.date}
                        type="button"
                        className="hm-cell"
                        style={{ background: LEVEL_VARS[level] }}
                        aria-label={detail}
                        title={detail}
                        onMouseEnter={() => setHover(day)}
                        onMouseLeave={() => setHover((curr) => (curr?.date === day.date ? null : curr))}
                        onFocus={() => setHover(day)}
                        onBlur={() => setHover((curr) => (curr?.date === day.date ? null : curr))}
                      />
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="hm-footer">
        <span className="tabular" aria-live="polite">
          {hover
            ? hover.keystrokes > 0
              ? `${hover.date} · ${hover.keystrokes.toLocaleString()} 键${hover.avgCpm > 0 ? ` · ${Math.round(hover.avgCpm)} CPM` : ''}`
              : `${hover.date} · 无练习记录`
            : '最近 365 天练习热力图（周日 → 周六对齐）'}
        </span>
        <span className="hm-legend" aria-hidden="true">
          <span>少</span>
          {LEVEL_VARS.map((c, idx) => (
            <span key={idx} className="hm-legend-swatch" style={{ background: c }} />
          ))}
          <span>多</span>
        </span>
      </div>
    </div>
  );
}
