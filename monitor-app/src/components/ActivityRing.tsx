interface ActivityRingProps {
  charsDone: number;
  charsGoal: number;
  minutesDone: number;
  minutesGoal: number;
}

export function ActivityRing({
  charsDone,
  charsGoal,
  minutesDone,
  minutesGoal
}: ActivityRingProps) {
  const charPct = Math.min(1, Math.max(0, charsGoal > 0 ? charsDone / charsGoal : 0));
  const minPct = Math.min(1, Math.max(0, minutesGoal > 0 ? minutesDone / minutesGoal : 0));

  const rOuter = 68;
  const rInner = 49;
  const cOuter = 2 * Math.PI * rOuter;
  const cInner = 2 * Math.PI * rInner;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
      <svg width={168} height={168} viewBox="0 0 168 168" role="img" aria-label="今日练习目标环">
        <g transform="rotate(-90 84 84)">
          <circle cx={84} cy={84} r={rOuter} fill="none" stroke="var(--accent-soft)" strokeWidth={14} />
          <circle
            cx={84}
            cy={84}
            r={rOuter}
            fill="none"
            stroke="var(--accent)"
            strokeWidth={14}
            strokeLinecap="round"
            strokeDasharray={cOuter}
            strokeDashoffset={cOuter * (1 - charPct)}
            style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
          <circle cx={84} cy={84} r={rInner} fill="none" stroke="var(--green-soft)" strokeWidth={14} />
          <circle
            cx={84}
            cy={84}
            r={rInner}
            fill="none"
            stroke="var(--green)"
            strokeWidth={14}
            strokeLinecap="round"
            strokeDasharray={cInner}
            strokeDashoffset={cInner * (1 - minPct)}
            style={{ transition: 'stroke-dashoffset 450ms cubic-bezier(0.22, 1, 0.36, 1)' }}
          />
        </g>
        <text
          x={84}
          y={80}
          textAnchor="middle"
          fill="var(--text-primary)"
          fontSize={22}
          fontWeight={700}
          className="tabular"
        >
          {Math.round(charPct * 100)}%
        </text>
        <text
          x={84}
          y={100}
          textAnchor="middle"
          fill="var(--text-muted)"
          fontSize={12}
        >
          今日击键
        </text>
      </svg>

      <div style={{ width: '100%', display: 'flex', flexDirection: 'column', gap: 8, fontSize: 13 }} className="tabular">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent)' }} />
            击键目标
          </span>
          <span style={{ fontWeight: 600 }}>{charsDone.toLocaleString()} / {charsGoal.toLocaleString()}</span>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ color: 'var(--text-secondary)', display: 'inline-flex', alignItems: 'center', gap: 7 }}>
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)' }} />
            时长目标
          </span>
          <span style={{ fontWeight: 600 }}>{minutesDone.toFixed(1)} / {minutesGoal} 分钟</span>
        </div>
      </div>
    </div>
  );
}
