import { memo, useId } from 'react';
import type { RankFrameId, RankTierId } from '../types';

interface RankEmblemProps {
  tierId: RankTierId | string;
  frameId?: RankFrameId | string;
  size?: number;
  theme?: 'light' | 'dark';
  label?: string;
}

const TIER_PALETTES: Record<
  string,
  { rimA: string; rimB: string; rimC: string; gemA: string; gemB: string; gemC: string; accent: string }
> = {
  bronze: {
    rimA: '#f2c39b',
    rimB: '#c47b47',
    rimC: '#7b411d',
    gemA: '#ffd8b8',
    gemB: '#d98448',
    gemC: '#8b461c',
    accent: '#c47b47'
  },
  silver: {
    rimA: '#ffffff',
    rimB: '#b9c4d4',
    rimC: '#6b778a',
    gemA: '#f4f8ff',
    gemB: '#9fb0c9',
    gemC: '#5d6b82',
    accent: '#8ea2bf'
  },
  gold: {
    rimA: '#fff1ba',
    rimB: '#ffb324',
    rimC: '#a86100',
    gemA: '#fff7d6',
    gemB: '#ff9f1c',
    gemC: '#b85c00',
    accent: '#ff9500'
  },
  platinum: {
    rimA: '#d9fff8',
    rimB: '#38c7b5',
    rimC: '#0e6f66',
    gemA: '#ecfffe',
    gemB: '#18a395',
    gemC: '#09524c',
    accent: '#14968c'
  },
  diamond: {
    rimA: '#e0f4ff',
    rimB: '#4da8ff',
    rimC: '#1a57b8',
    gemA: '#f2fbff',
    gemB: '#3b9eff',
    gemC: '#15479c',
    accent: '#3b9eff'
  },
  master: {
    rimA: '#ffd6c4',
    rimB: '#ff6d38',
    rimC: '#a82a08',
    gemA: '#ffece3',
    gemB: '#ff5d26',
    gemC: '#9c2206',
    accent: '#ff632a'
  },
  grandmaster: {
    rimA: '#fce6ff', rimB: '#c388ff', rimC: '#6424b4',
    gemA: '#ffffff', gemB: '#bc5fff', gemC: '#5621b5', accent: '#ac58ed'
  },
  challenger: {
    rimA: '#fff7d6',
    rimB: '#ffb830',
    rimC: '#b8240c',
    gemA: '#ffffff',
    gemB: '#ff5d26',
    gemC: '#9e1708',
    accent: '#ffaa1d'
  }
};

export const RankEmblem = memo(function RankEmblem({
  tierId,
  frameId = 'default',
  size = 64,
  theme = 'light',
  label
}: RankEmblemProps) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const pal = TIER_PALETTES[tierId] ?? TIER_PALETTES.platinum;
  const stages = ['bronze','silver','gold','platinum','diamond','master','grandmaster','challenger'];
  const stage = Math.max(0, stages.indexOf(tierId));
  const glyphs = [
    'M24 26L36 33L48 26V35L36 44L24 35Z',
    'M23 21L36 28L49 21V28L36 36L23 28Z M25 33L36 40L47 33V39L36 48L25 39Z',
    'M36 17L40 28L52 29L43 37L46 49L36 42L26 49L29 37L20 29L32 28Z',
    'M36 16L41 28L52 33L41 38L36 51L31 38L20 33L31 28Z',
    'M21 29L28 20H44L51 29L36 50Z',
    'M36 51Q15 43 27 27L31 34Q38 26 35 15Q46 20 43 34L48 28Q55 44 36 51Z',
    'M22 23L30 30L36 16L42 30L50 23L46 40L36 48L26 40Z',
    'M36 14L41 26L51 20L46 35L50 39L40 42L36 52L32 42L22 39L26 35L21 20L31 26Z'
  ];
  const isLight = theme === 'light';
  const gid = (n: string) => `${uid}-${n}`;

  return (
    <div
      data-rank={tierId} className={`rank-emblem frame-${frameId}`}
      style={{ width: size, height: size }}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      <svg width={size} height={size} viewBox="0 0 72 72" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={gid('rim')} x1="10" y1="6" x2="62" y2="66" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.rimA} />
            <stop offset="40%" stopColor={pal.rimB} />
            <stop offset="78%" stopColor={pal.rimC} />
            <stop offset="100%" stopColor={pal.rimA} />
          </linearGradient>
          <linearGradient id={gid('face')} x1="16" y1="10" x2="56" y2="60" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={isLight ? '#ffffff' : '#2c313d'} />
            <stop offset="52%" stopColor={isLight ? '#f3f6fa' : '#20242e'} />
            <stop offset="100%" stopColor={isLight ? '#dfe6f0' : '#151820'} />
          </linearGradient>
          <linearGradient id={gid('gem')} x1="26" y1="18" x2="46" y2="50" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.gemA} />
            <stop offset="45%" stopColor={pal.gemB} />
            <stop offset="100%" stopColor={pal.gemC} />
          </linearGradient>
        </defs>

        {frameId === 'ember_ring' && (
          <circle cx="36" cy="36" r="34" stroke="#ff632a" strokeWidth="1.8" strokeDasharray="4 3" opacity="0.82" />
        )}
        {frameId === 'teal_prism' && (
          <polygon
            points="36,1 67,18 67,54 36,71 5,54 5,18"
            stroke="#14968c"
            strokeWidth="1.6"
            fill="none"
            opacity="0.75"
          />
        )}
        {frameId === 'obsidian_crown' && (
          <path
            d="M20 11L27 5L36 10L45 5L52 11"
            stroke="#ffb340"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {frameId === 'frost_halo' && (
          <g fill="none" opacity="0.88">
            <circle cx="36" cy="36" r="33.5" stroke="#38bdf8" strokeWidth="1.7" />
            <circle cx="36" cy="36" r="30.2" stroke="#bae6fd" strokeWidth="1" strokeDasharray="3 4" />
          </g>
        )}
        {frameId === 'phoenix_wings' && (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.92">
            <path d="M12 22C4 18 2 28 7 35C4 39 7 46 13 47" stroke="#ff632a" strokeWidth="2.2" />
            <path d="M11 28C6 27 6 33 10 38" stroke="#ffb340" strokeWidth="1.6" />
            <path d="M60 22C68 18 70 28 65 35C68 39 65 46 59 47" stroke="#ff632a" strokeWidth="2.2" />
            <path d="M61 28C66 27 66 33 62 38" stroke="#ffb340" strokeWidth="1.6" />
          </g>
        )}
        {tierId === 'challenger' && (
          <g opacity="0.92">
            <path
              d="M17 12L25 4L36 9.5L47 4L55 12"
              stroke="#ffb830"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <circle cx="36" cy="3.5" r="2.2" fill="#ff632a" />
            <circle cx="25" cy="4" r="1.6" fill="#ffd970" />
            <circle cx="47" cy="4" r="1.6" fill="#ffd970" />
          </g>
        )}

        <path
          d="M36 5L60 15V34C60 49.5 49.8 61.6 36 66C22.2 61.6 12 49.5 12 34V15L36 5Z"
          fill={`url(#${gid('rim')})`}
        />
        <path
          d="M36 9.5L56 17.8V33.8C56 46.8 47.4 57 36 61C24.6 57 16 46.8 16 33.8V17.8L36 9.5Z"
          fill={`url(#${gid('face')})`}
        />
        <path
          d="M36 9.5L56 17.8V33.8C56 46.8 47.4 57 36 61V9.5Z"
          fill={isLight ? '#d6e0ec' : '#0b0d12'}
          fillOpacity={isLight ? '0.32' : '0.35'}
        />
        <path
          d="M36 14L51 20.4V33.2C51 43.4 44.3 51.6 36 55C27.7 51.6 21 43.4 21 33.2V20.4L36 14Z"
          fill="none"
          stroke={pal.accent}
          strokeWidth="1.4"
          strokeOpacity="0.62"
        />
        <g strokeLinejoin="round">
          {stage >= 2 && [false,true].map(flip =>
            <g key={String(flip)} transform={flip ? 'translate(72 0) scale(-1 1)' : undefined}
               fill={`url(#${gid('rim')})`} stroke={pal.rimC} strokeWidth=".55">
              <path d="M19 31L2 19L7 32L19 40Z"/>
              {stage >= 3 && <path d="M20 42L5 34L11 45L23 50Z"/>}
              {stage >= 5 && <path d="M17 26L4 13L7 4L22 23Z M24 52L11 47L19 57L32 61Z"/>}
              {stage >= 6 && <path d="M13 19L20 4L28 16L23 20L20 12Z"/>}
            </g>)}
          <path d={glyphs[stage]} fill={`url(#${gid('gem')})`} stroke={pal.rimC} strokeWidth=".8"/>
          <path d={glyphs[stage]} fill="white" fillOpacity=".32" style={{clipPath:'inset(0 50% 0 0)'}}/>
          {stage === 4 && <path d="M21 29H51M29 20L33 29L36 50L41 29L44 20M33 29L36 20L41 29" stroke="white" opacity=".7"/>}
          {stage > 4 && <path d="M36 29L41 36L36 44L31 36Z" fill={pal.gemA}/>}
          {stage > 0 && <path d="M29 51L36 55L43 51L36 60Z" fill={pal.accent}/>}
        </g>
      </svg>
      <div className="rank-emblem-sheen" aria-hidden="true" />
    </div>
  );
});
