import { memo } from 'react';
import { computeActivityRingProgress, formatFixed, safeFinite } from '../utils/dashboard';

const RING_TICKS = Array.from({ length: 60 }, (_, i) => (
  <path
    key={i}
    d={i % 5 ? 'M84 1v3' : 'M84 0v6'}
    stroke="var(--text-muted)"
    strokeOpacity={i % 5 ? 0.38 : 0.8}
    transform={`rotate(${i * 6} 84 84)`}
  />
));

interface ActivityRingProps {
  charsDone: number;
  charsGoal: number;
  minutesDone: number;
  minutesGoal: number;
}

export const ActivityRing = memo(function ActivityRing({
  charsDone,
  charsGoal,
  minutesDone,
  minutesGoal
}: ActivityRingProps) {
  const { ringCharPct, displayCharPct, ringMinPct } = computeActivityRingProgress(
    charsDone,
    charsGoal,
    minutesDone,
    minutesGoal
  );

  const safeCharsDone = Math.max(0, Math.round(safeFinite(charsDone, 0)));
  const safeCharsGoal = Math.max(1, Math.round(safeFinite(charsGoal, 1500)));
  const safeMinutesDone = Math.max(0, safeFinite(minutesDone, 0));
  const safeMinutesGoal = Math.max(1, Math.round(safeFinite(minutesGoal, 15)));

  const rOuter = 68;
  const rInner = 51;

  return (
    <div className="ring-wrap">
      <svg
        width={168}
        height={168}
        viewBox="0 0 168 168"
        role="img"
        aria-label={`今日击键完成 ${displayCharPct}%，击键 ${safeCharsDone} / ${safeCharsGoal}，时长 ${formatFixed(safeMinutesDone)} / ${safeMinutesGoal} 分钟`}
      >
        {RING_TICKS}
        <g transform="rotate(-90 84 84)">
          <circle cx={84} cy={84} r={rOuter} fill="none" stroke="var(--accent-soft)" strokeWidth={11} />
          {ringCharPct > 0 && (
            <circle
              cx={84}
              cy={84}
              r={rOuter}
              fill="none"
              stroke="var(--accent)"
              strokeWidth={11}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - ringCharPct}
              className="ring-progress-arc"
            />
          )}
          <circle cx={84} cy={84} r={rInner} fill="none" stroke="var(--green-soft)" strokeWidth={11} />
          {ringMinPct > 0 && (
            <circle
              cx={84}
              cy={84}
              r={rInner}
              fill="none"
              stroke="var(--green)"
              strokeWidth={11}
              strokeLinecap="round"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - ringMinPct}
              className="ring-progress-arc"
            />
          )}
        </g>
        <text
          x={84}
          y={80}
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize={displayCharPct >= 1000 ? 18 : 22}
          fontWeight={700}
          className="tabular"
        >
          {displayCharPct}%
        </text>
        <text x={84} y={100} textAnchor="middle" fill="var(--text-muted)" fontSize={13}>
          今日击键
        </text>
      </svg>

      <div className="ring-legend tabular">
        <div className="ring-legend-row">
          <span className="ring-legend-label">
            <span className="ring-dot" style={{ background: 'var(--accent)' }} aria-hidden="true" />
            击键目标
          </span>
          <span className="ring-legend-val">
            {safeCharsDone.toLocaleString()} / {safeCharsGoal.toLocaleString()}
          </span>
        </div>
        <div className="ring-legend-row">
          <span className="ring-legend-label">
            <span className="ring-dot" style={{ background: 'var(--green)' }} aria-hidden="true" />
            时长目标
          </span>
          <span className="ring-legend-val">
            {formatFixed(safeMinutesDone)} / {safeMinutesGoal} 分钟
          </span>
        </div>
      </div>
    </div>
  );
});
