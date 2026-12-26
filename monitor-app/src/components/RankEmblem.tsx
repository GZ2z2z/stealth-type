import { useDecoration, useVisuals } from './VisualControls';
import { FrameArt } from './FrameArt';
import { memo, useId } from 'react';
import type { RankFrameId, RankTierId } from '../types';

interface RankEmblemProps {
  tierId: RankTierId | string;
  frameId?: RankFrameId | string;
  size?: number;
  theme?: 'light' | 'dark';
  label?: string;
  /** Collection thumbnails animate only on hover or keyboard focus. */
  thumbnail?: boolean;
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
  label,
  thumbnail = false
}: RankEmblemProps) {
  const {frames}=useVisuals();
  const animated = frames && !thumbnail;
  const ref=useDecoration<HTMLDivElement>(animated);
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
  const plates = [
    'M36 5L60 15V34Q60 56 36 66Q12 56 12 34V15Z',
    'M36 4L64 20 60 50 36 67 12 50 8 20Z',
    'M36 5A30 30 0 1 1 35.99 5Z',
    'M36 2L49 12 62 13 66 36 55 54 36 69 17 54 6 36 10 13 23 12Z',
    'M36 3L67 26 60 45 36 69 12 45 5 26Z',
    'M36 1Q57 14 62 29L66 22Q72 52 36 68Q0 52 6 22L10 29Q15 14 36 1Z',
    'M36 2L49 17 65 9 60 47 36 69 12 47 7 9 23 17Z',
    'M36 1L46 15 65 5 62 25 70 31 59 48 36 69 13 48 2 31 10 25 7 5 26 15Z'
  ];
  const isLight = theme === 'light';
  const gid = (n: string) => `${uid}-${n}`;

  return (
    <div
      ref={ref} data-frame-motion={frames?animated?'live':'hover':'off'} data-rank={tierId} className={`rank-emblem frame-${frameId}`}
      style={{ width: size, height: size }}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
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

        <FrameArt frame={frameId as RankFrameId} uid={uid}/>
        <g transform={`translate(50 ${frameId==='obsidian_crown'||frameId==='ember_ring'?54:50}) scale(${frameId==='default'?1.03:.91}) translate(-36 -36)`} strokeLinejoin="round">
          <path d={plates[stage]} fill={`url(#${gid('rim')})`} stroke={pal.rimC} strokeWidth="2"/>
          <path d={plates[stage]} transform="translate(36 36) scale(.83) translate(-36 -36)"
            fill={`url(#${gid('face')})`} stroke={pal.rimA} strokeWidth="1.6"/>
          <path d={plates[stage]} transform="translate(36 36) scale(.73) translate(-36 -36)"
            fill={pal.rimB} fillOpacity=".12" stroke={pal.rimC} strokeWidth="1.2"/>
          <path d={glyphs[stage]} fill={`url(#${gid('gem')})`} stroke={pal.rimC} strokeWidth=".8"/>
          <path d={glyphs[stage]} fill="white" fillOpacity=".32" style={{clipPath:'inset(0 50% 0 0)'}}/>
          {stage === 4 && <path d="M21 29H51M29 20L33 29L36 50L41 29L44 20M33 29L36 20L41 29" stroke="white" opacity=".7"/>}
          {stage > 4 && <path d="M36 29L41 36L36 44L31 36Z" fill={pal.gemA}/>}
          {stage > 0 && <path d="M29 51L36 55L43 51L36 60Z" fill={pal.accent}/>}
        </g>
      </svg>

    </div>
  );
});
