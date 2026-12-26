import { memo, useId } from 'react';

// Project each cap onto a common plane, stacking the 13 bevel skirt layers from back to front.
const caps = [
  [2, 0, 'R'],
  [1, 0, 'E'],
  [2, 1, 'F'],
  [0, 0, 'W'],
  [1, 1, 'D'],
  [0, 1, 'S'],
  [1, 2, '↵'],
  [0, 2, 'X']
] as const;

interface KeySculptureProps {
  theme: 'light' | 'dark';
}

export const KeySculpture = memo(function KeySculpture({ theme }: KeySculptureProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const isLight = theme === 'light';

  const palettes: ReadonlyArray<readonly [string, string, string, string, string]> = isLight
    ? [
        // Pure Light pearl-silver / porcelain-ivory / ember-orange sculpture
        ['rim', '#d6dce6', '#b8c0cf', '#939db0', '#cdd4df'],
        ['face', '#f6f8fb', '#eaedf4', '#dde3ec', '#eff2f7'],
        ['ivory', '#ffffff', '#fcfdff', '#e7ebf2', '#f6f8fb'],
        ['stone', '#e3e7ef', '#cbd2df', '#adb6c6', '#d7dde7'],
        ['hot', '#ff9c57', '#ff6b27', '#f54912', '#ff7b42'],
        ['ember', '#f86930', '#cb410e', '#9c290a', '#eb5312']
      ]
    : [
        // Pure Carbon Dark obsidian / warm-ivory / ember-orange sculpture
        ['rim', '#73767b', '#383a40', '#181a1e', '#535559'],
        ['face', '#52555a', '#3a3d42', '#32353b', '#414348'],
        ['ivory', '#ffffff', '#f6f5f0', '#d1d0cb', '#ededea'],
        ['stone', '#c3c4c4', '#999b9e', '#797b80', '#b3b4b0'],
        ['hot', '#ff9c57', '#ff6b27', '#fc4b10', '#ff7840'],
        ['ember', '#fa6831', '#c03d0d', '#93250b', '#ed4f0e']
      ];

  const gid = (name: string) => `${uid}-${name}`;

  return (
    <svg className="sculpture" viewBox="0 0 380 305" aria-hidden="true">
      <defs>
        {palettes.map(([id, a, b, c, d]) => (
          <linearGradient
            key={id}
            id={gid(id)}
            x2={id === 'face' || id === 'hot' || id === 'ivory' ? '30%' : '95%'}
            y2="90%"
          >
            <stop stopColor={a} />
            <stop offset=".35" stopColor={b} />
            <stop offset=".84" stopColor={c} />
            <stop offset="1" stopColor={d} />
          </linearGradient>
        ))}
        <filter id={gid('floor')} x="-40%" y="-50%" width="200%" height="220%">
          <feGaussianBlur stdDeviation="10" />
        </filter>
      </defs>
      <g transform="translate(36 113)" className="sculpture-float">
        <rect
          x="0"
          y="0"
          width="238"
          height="238"
          rx="21"
          transform="translate(2 34) matrix(.83 -.38 .5 .65 0 0)"
          fill={isLight ? 'rgba(30, 41, 59, 0.18)' : '#060708'}
          filter={`url(#${gid('floor')})`}
        />
        {caps.map(([x, y, label]) => {
          const enter = label === '↵';
          const pale = label === 'W' || label === 'E' || label === 'R';
          const width = enter ? 155 : 75;
          const rim = enter ? 'ember' : pale ? 'stone' : 'rim';
          const face = enter ? 'hot' : pale ? 'ivory' : 'face';
          const textFill = isLight
            ? pale
              ? '#3d4659'
              : '#1e2533'
            : pale
              ? '#363839'
              : '#faf9f4';

          return (
            <g key={label} transform={`translate(${x * 66.4 + y * 40} ${y * 52 - x * 30.4})`}>
              <g className={enter ? 'enter-cap' : 'key-cap'}>
                {Array.from({ length: 13 }, (_, i) => (
                  <rect
                    key={i}
                    rx="11"
                    x={i * 0.46}
                    y={i * 0.44}
                    width={width - i * 0.9}
                    height={75 - i * 0.9}
                    transform={`translate(0 ${24 - 2 * i}) matrix(.83 -.38 .5 .65 0 0)`}
                    fill={`url(#${gid(rim)})`}
                  />
                ))}
                <g transform="matrix(.83 -.38 .5 .65 0 0)">
                  <rect
                    x="5"
                    y="5"
                    width={width - 10}
                    height="65"
                    rx="11"
                    fill={`url(#${gid(face)})`}
                    stroke="white"
                    strokeOpacity={isLight ? '.55' : '.28'}
                  />
                  <path
                    d={`M9 15 Q10 7 19 7 H${width - 17}`}
                    fill="none"
                    stroke="white"
                    strokeOpacity={isLight ? '.65' : '.34'}
                  />
                  {enter ? (
                    <path
                      d="M108 23v17H50m12-12L50 40l12 12"
                      fill="none"
                      stroke="#fff6ed"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  ) : (
                    <text
                      x="37"
                      y="46"
                      fontSize="24"
                      fontWeight="500"
                      textAnchor="middle"
                      fill={textFill}
                    >
                      {label}
                    </text>
                  )}
                </g>
              </g>
            </g>
          );
        })}
      </g>
    </svg>
  );
});
