import { memo, useId, type ReactNode } from 'react';
import type { RankFrameId, RankTierId } from '../types';
import { FrameArt } from './FrameArt';
import { useDecoration, useVisuals } from './VisualControls';

interface RankEmblemProps {
  tierId: RankTierId | string;
  frameId?: RankFrameId | string;
  size?: number;
  theme?: 'light' | 'dark';
  label?: string;
  /** Collection thumbnails animate only on hover or keyboard focus. */
  thumbnail?: boolean;
}

interface TierPalette {
  metalHi: string;
  metalMid: string;
  metalLo: string;
  metalEdge: string;
  coreDark: string;
  coreMid: string;
  gemHi: string;
  gemMid: string;
  gemLo: string;
  accent: string;
  glow: string;
  trimHi?: string;
  trimMid?: string;
  trimLo?: string;
}

const TIER_PALETTES: Record<string, TierPalette> = {
  bronze: {
    metalHi: '#e6a87c',
    metalMid: '#ab6436',
    metalLo: '#613116',
    metalEdge: '#3b1c0b',
    coreDark: '#26150d',
    coreMid: '#3d2214',
    gemHi: '#ffd0a6',
    gemMid: '#c4713b',
    gemLo: '#6c3415',
    accent: '#d48652',
    glow: '#c47b47'
  },
  silver: {
    metalHi: '#f4f8ff',
    metalMid: '#a7b8cf',
    metalLo: '#53647c',
    metalEdge: '#2f3b4d',
    coreDark: '#172130',
    coreMid: '#26354a',
    gemHi: '#ffffff',
    gemMid: '#9ec2e8',
    gemLo: '#41658e',
    accent: '#b8d3f2',
    glow: '#9bbbe0'
  },
  gold: {
    metalHi: '#fff5bf',
    metalMid: '#f2ac29',
    metalLo: '#995300',
    metalEdge: '#522900',
    coreDark: '#291a0d',
    coreMid: '#472c12',
    gemHi: '#fffbe0',
    gemMid: '#ffb82e',
    gemLo: '#b35300',
    accent: '#ffd45e',
    glow: '#ffaa1d'
  },
  platinum: {
    metalHi: '#e2fff8',
    metalMid: '#2bc9b4',
    metalLo: '#0c5e5a',
    metalEdge: '#063332',
    coreDark: '#072226',
    coreMid: '#0e3c40',
    gemHi: '#f5ffff',
    gemMid: '#3cf0da',
    gemLo: '#0b7873',
    accent: '#63ffe7',
    glow: '#24e3cb'
  },
  diamond: {
    metalHi: '#d8f3ff',
    metalMid: '#2d9dff',
    metalLo: '#1144b8',
    metalEdge: '#071d5c',
    coreDark: '#061538',
    coreMid: '#0e2c70',
    gemHi: '#ffffff',
    gemMid: '#2cc8ff',
    gemLo: '#1254e6',
    accent: '#63e3ff',
    glow: '#24adff',
    trimHi: '#f0f8ff',
    trimMid: '#7cb5ff',
    trimLo: '#1f54ad'
  },
  master: {
    metalHi: '#ffe5fa',
    metalMid: '#bc5aff',
    metalLo: '#531394',
    metalEdge: '#27074a',
    coreDark: '#170829',
    coreMid: '#2f1152',
    gemHi: '#ffffff',
    gemMid: '#e16eff',
    gemLo: '#6a19c7',
    accent: '#f09cff',
    glow: '#c952ff',
    trimHi: '#fff0bd',
    trimMid: '#f2b844',
    trimLo: '#874f08'
  },
  grandmaster: {
    metalHi: '#ffe6d9',
    metalMid: '#ff3b30',
    metalLo: '#8a0a18',
    metalEdge: '#3d040c',
    coreDark: '#1d060b',
    coreMid: '#3e0c15',
    gemHi: '#fff8d4',
    gemMid: '#ff6429',
    gemLo: '#a30816',
    accent: '#ff8a42',
    glow: '#ff382e',
    trimHi: '#fff0b3',
    trimMid: '#f5b338',
    trimLo: '#7d4406'
  },
  challenger: {
    metalHi: '#fffbe0',
    metalMid: '#ffbe2b',
    metalLo: '#a65900',
    metalEdge: '#4d2600',
    coreDark: '#0b1c3d',
    coreMid: '#153a75',
    gemHi: '#ffffff',
    gemMid: '#2be0ff',
    gemLo: '#1660f2',
    accent: '#7ef3ff',
    glow: '#38d8ff',
    trimHi: '#fffef0',
    trimMid: '#ffd659',
    trimLo: '#b86800'
  }
};

function mirrorX(node: ReactNode): ReactNode {
  return (
    <>
      {node}
      <g transform="translate(100 0) scale(-1 1)">{node}</g>
    </>
  );
}

/**
 * LoL-inspired 8-tier forged crest system:
 * - Bronze / Silver: grounded, modest iron & steel heater/kite shields
 * - Gold / Platinum: refined mid-size winged crests with crowns and jewels
 * - Diamond / Master / Grandmaster / Challenger: wide multi-tier wings, horns,
 *   crowns, faceted cores, halos, and subtle hover/live energy motion.
 */
export const RankEmblem = memo(function RankEmblem({
  tierId,
  frameId = 'default',
  size = 64,
  theme = 'light',
  label,
  thumbnail = false
}: RankEmblemProps) {
  const { frames } = useVisuals();
  const animated = frames && !thumbnail;
  const ref = useDecoration<HTMLDivElement>(animated);
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const pal = TIER_PALETTES[tierId] ?? TIER_PALETTES.platinum;
  const isLight = theme === 'light';
  const isDefaultFrame = !frameId || frameId === 'default';
  const gid = (n: string) => `${uid}-${n}`;

  const metal = `url(#${gid('metal')})`;
  const metalRev = `url(#${gid('metal-rev')})`;
  const trim = `url(#${gid('trim')})`;
  const gem = `url(#${gid('gem')})`;
  const core = `url(#${gid('core')})`;
  const wingEnergy = `url(#${gid('energy')})`;
  const aura = `url(#${gid('aura')})`;

  const coreTop =
    tierId === 'bronze' || tierId === 'silver'
      ? isLight
        ? pal.coreMid
        : pal.coreDark
      : pal.coreMid;
  const coreBot = pal.coreDark;

  const isHighTier =
    tierId === 'diamond' ||
    tierId === 'master' ||
    tierId === 'grandmaster' ||
    tierId === 'challenger';

  // Fit crest inside ornate shop frames while letting default crests span the full canvas.
  const nestedScale =
    isHighTier ? 0.69 : tierId === 'platinum' || tierId === 'gold' ? 0.74 : 0.78;
  const crestTransform = isDefaultFrame
    ? undefined
    : `translate(50 ${frameId === 'obsidian_crown' || frameId === 'ember_ring' ? 54 : 51}) scale(${nestedScale}) translate(-50 -50)`;

  const renderTierCrest = () => {
    switch (tierId) {
      case 'bronze':
        // Humble hammered copper-bronze heater shield, no wings or crown.
        return (
          <g strokeLinejoin="round">
            {/* Subtle top brow lug */}
            <path d="M44 13 L50 9 L56 13 L55 18 H45 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.5" />
            {/* Main shield outer rim */}
            <path
              d="M50 15 L77 24 L75 51 Q73 74 50 87 Q27 74 25 51 L23 24 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            {/* Right-half shadow bevel */}
            <path
              d="M50 15 L77 24 L75 51 Q73 74 50 87 Z"
              fill={pal.metalLo}
              fillOpacity="0.34"
            />
            {/* Dark iron recessed plate */}
            <path
              d="M50 22 L70 29 L68.5 50 Q67 68 50 79 Q33 68 31.5 50 L30 29 Z"
              fill={core}
              stroke={pal.metalEdge}
              strokeWidth="1.5"
            />
            {/* Inner forged bronze chevron */}
            <path
              d="M35 37 L50 47 L65 37 V48 L50 61 L35 48 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="1.2"
            />
            <path d="M50 47 L65 37 V48 L50 61 Z" fill={pal.metalLo} fillOpacity="0.38" />
            {/* Center ridge rivet */}
            <path d="M50 26 L54 32 L50 38 L46 32 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="0.9" />
            {/* Modest bronze corner rivets */}
            {mirrorX(
              <g fill={pal.metalHi} stroke={pal.metalEdge} strokeWidth="0.7">
                <circle cx="29" cy="27" r="2" />
                <circle cx="31" cy="52" r="1.7" />
              </g>
            )}
            <circle cx="50" cy="80" r="2.2" fill={pal.accent} stroke={pal.metalEdge} strokeWidth="0.8" />
            {/* Subtle hammered highlight */}
            <path d="M27 27 L49 19" stroke={pal.metalHi} strokeWidth="1.4" strokeOpacity="0.65" strokeLinecap="round" />
          </g>
        );

      case 'silver':
        // Crisp forged-steel knight shield with compact swept shoulder guards.
        return (
          <g strokeLinejoin="round">
            {/* Small forged steel shoulder winglets */}
            {mirrorX(
              <g>
                <path
                  d="M25 27 L13 21 L16 33 L24 38 Z"
                  fill={metal}
                  stroke={pal.metalEdge}
                  strokeWidth="1.4"
                />
                <path d="M24 38 L16 33 L18 42 L25 46 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M16 24 L23 28" stroke={pal.metalHi} strokeWidth="1.1" strokeOpacity="0.8" />
              </g>
            )}
            {/* Top spear finial */}
            <path d="M50 7 L56 17 L50 23 L44 17 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 7 L56 17 L50 23 Z" fill={pal.metalLo} fillOpacity="0.32" />
            {/* Hexagonal shield body */}
            <path
              d="M50 14 L79 26 L75 56 L50 88 L25 56 L21 26 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            <path d="M50 14 L79 26 L75 56 L50 88 Z" fill={pal.metalLo} fillOpacity="0.28" />
            {/* Slate navy inner plate */}
            <path
              d="M50 21 L72 30.5 L68.5 54.5 L50 79.5 L31.5 54.5 L28 30.5 Z"
              fill={core}
              stroke={pal.metalHi}
              strokeWidth="1"
              strokeOpacity="0.65"
            />
            {/* Twin stacked steel chevrons */}
            <path d="M34 34 L50 43 L66 34 V41 L50 51 L34 41 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1" />
            <path d="M36 47 L50 55.5 L64 47 V53.5 L50 63.5 L36 53.5 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1" />
            {/* Small icy kite jewel */}
            <path d="M50 25 L56.5 34 L50 42 L43.5 34 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1" />
            <path d="M50 25 L50 42 L43.5 34 Z" fill="#ffffff" fillOpacity="0.38" />
            <path d="M50 68 L54 73 L50 79 L46 73 Z" fill={pal.accent} stroke={pal.metalEdge} strokeWidth="0.8" />
          </g>
        );

      case 'gold':
        // Imperial gold crest with sculpted 2-blade wings and a 3-point crown.
        return (
          <g strokeLinejoin="round">
            {/* Layered golden wings */}
            {mirrorX(
              <g>
                <path
                  d="M27 32 L6 16 L11 33 L24 44 Z"
                  fill={metal}
                  stroke={pal.metalEdge}
                  strokeWidth="1.5"
                />
                <path d="M10 21 L23 32 L21 37 L12 31 Z" fill={pal.metalHi} fillOpacity="0.5" />
                <path
                  d="M26 42 L9 36 L14 48 L25 56 Z"
                  fill={metalRev}
                  stroke={pal.metalEdge}
                  strokeWidth="1.3"
                />
                <path
                  d="M28 53 L16 52 L22 62 L32 69 Z"
                  fill={metal}
                  stroke={pal.metalEdge}
                  strokeWidth="1.2"
                />
              </g>
            )}
            {/* 3-point royal crown */}
            <path
              d="M35 21 L32 10 L43 16 L50 5 L57 16 L68 10 L65 21 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="1.5"
            />
            <path d="M50 5 L57 16 L68 10 L65 21 H50 Z" fill={pal.metalLo} fillOpacity="0.3" />
            {/* Lower ribbon tail */}
            <path d="M40 76 L50 93 L60 76 L50 82 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
            {/* Beveled gold shield plate */}
            <path
              d="M50 14 L78 24 L80 34 L73 61 L50 86 L27 61 L20 34 L22 24 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            <path d="M50 14 L78 24 L80 34 L73 61 L50 86 Z" fill={pal.metalLo} fillOpacity="0.26" />
            {/* Recessed royal dark shield well */}
            <path
              d="M50 22 L71 30 L72 36 L66 57 L50 76 L34 57 L28 36 L29 30 Z"
              fill={core}
              stroke={pal.metalHi}
              strokeWidth="1.1"
              strokeOpacity="0.8"
            />
            {/* Sunburst rays inside core */}
            <path
              d="M50 26 L53 45 L66 37 L55 49 L64 60 L51 54 L50 70 L49 54 L36 60 L45 49 L34 37 L47 45 Z"
              fill={pal.metalMid}
              fillOpacity="0.28"
            />
            {/* Bold faceted gold star-gem */}
            <path d="M50 28 L61 45 L50 66 L39 45 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.2" />
            <path d="M50 28 L50 66 L39 45 Z" fill="#fffdf0" fillOpacity="0.45" />
            <path d="M39 45 H61" stroke="#fff7cc" strokeWidth="1.1" strokeOpacity="0.7" />
            {/* Crown jewel */}
            <circle cx="50" cy="14" r="3" fill={gem} stroke={pal.metalEdge} strokeWidth="0.9" />
          </g>
        );

      case 'platinum':
        // Sleek crystalline seafoam-platinum crest with 3 swept blade wings & trident spire.
        return (
          <g strokeLinejoin="round">
            {/* Soft cool sheen halo behind crest */}
            <circle className="emblem-aura" cx="50" cy="49" r="36" fill={aura} opacity="0.32" />
            {/* 3-blade swept upward elven wings */}
            {mirrorX(
              <g>
                <path d="M30 31 L4 11 L10 29 L26 42 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
                <path d="M7 16 L24 31 L22 36 L11 28 Z" fill={pal.metalHi} fillOpacity="0.6" />
                <path d="M27 40 L6 33 L13 46 L25 54 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M28 51 L12 50 L20 62 L32 68 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
                {/* Shoulder pauldron guard */}
                <path d="M23 23 L17 17 L29 19 L34 27 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.2" />
              </g>
            )}
            {/* Tall crystalline trident crown */}
            <path d="M50 3 L57 18 L50 26 L43 18 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 3 L50 26 L43 18 Z" fill="#ffffff" fillOpacity="0.45" />
            {mirrorX(
              <path d="M40 20 L34 8 L45 16 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
            )}
            {/* Sleek lower pike */}
            <path d="M41 75 L50 96 L59 75 L50 81 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
            {/* Angled platinum crest body */}
            <path
              d="M50 14 L77 24 L81 39 L70 63 L50 86 L30 63 L19 39 L23 24 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            <path d="M50 14 L77 24 L81 39 L70 63 L50 86 Z" fill={pal.metalLo} fillOpacity="0.28" />
            {/* Deep abyssal teal cavity */}
            <path
              d="M50 22 L70 30 L73 41 L64 59 L50 76 L36 59 L27 41 L30 30 Z"
              fill={core}
              stroke={pal.metalHi}
              strokeWidth="1.2"
              strokeOpacity="0.82"
            />
            {/* Glowing 4-point aqua crystal star */}
            <path
              d="M50 26 L56 41 L69 47 L56 53 L50 70 L44 53 L31 47 L44 41 Z"
              fill={gem}
              stroke={pal.metalEdge}
              strokeWidth="1.1"
            />
            <path d="M50 26 L56 41 L50 47 L44 41 Z" fill="#ffffff" fillOpacity="0.62" />
            <path d="M50 47 L69 47 L56 53 L50 70 Z" fill={pal.gemLo} fillOpacity="0.45" />
            <path d="M36 47 H64 M50 30 V66" stroke="#e8fffd" strokeWidth="1" strokeOpacity="0.72" />
          </g>
        );

      case 'diamond':
        // Iconic LoL Diamond prestige: wide crystal-chrome wings, forked crown, 8-facet diamond core.
        return (
          <g strokeLinejoin="round">
            <circle className="emblem-aura" cx="50" cy="49" r="44" fill={aura} opacity="0.58" />
            {/* Wide crystal wings */}
            {mirrorX(
              <g>
                {/* Outer long crystal pinion */}
                <path d="M32 30 L2 9 L9 26 L26 42 Z" fill={wingEnergy} stroke={pal.metalEdge} strokeWidth="1.4" />
                <path d="M5 13 L25 29 L21 34 L10 25 Z" fill="#ffffff" fillOpacity="0.62" />
                {/* Mid blade */}
                <path d="M29 38 L3 30 L11 44 L26 53 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M6 34 L25 43 L23 47 L12 42 Z" fill={pal.metalHi} fillOpacity="0.55" />
                {/* Lower feather */}
                <path d="M30 49 L9 49 L18 61 L30 66 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.2" />
                {/* Trailing shard */}
                <path d="M33 61 L18 65 L28 74 L37 73 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.1" />
                {/* Forked diamond crown horn */}
                <path d="M40 20 L29 4 L43 13 L45 21 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M33 9 L42 15 L40 19 Z" fill="#ffffff" fillOpacity="0.55" />
              </g>
            )}
            {/* Floating azure crystal finial */}
            <path d="M50 2 L57 14 L50 24 L43 14 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.3" />
            <path d="M50 2 L50 24 L43 14 Z" fill="#ffffff" fillOpacity="0.6" />
            {/* Faceted lower pike */}
            <path d="M40 74 L50 98 L60 74 L50 82 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 82 L60 74 L50 98 Z" fill={pal.metalLo} fillOpacity="0.38" />
            {/* Armored diamond-chrome shield frame */}
            <path
              d="M50 15 L77 25 L82 42 L68 65 L50 86 L32 65 L18 42 L23 25 Z"
              fill={trim}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            <path
              d="M50 18 L74 27 L78 42 L65.5 63 L50 82 L34.5 63 L22 42 L26 27 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="1.2"
            />
            {/* Cosmic sapphire inner cavity */}
            <path
              d="M50 24 L69 31.5 L72 43 L62 60 L50 75 L38 60 L28 43 L31 31.5 Z"
              fill={core}
              stroke={pal.metalHi}
              strokeWidth="1.2"
              strokeOpacity="0.88"
            />
            {/* Iconic multi-facet brilliant-cut diamond centerpiece */}
            <g>
              <path d="M35 43 L42 32 H58 L65 43 L50 69 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.3" />
              {/* Crown facets */}
              <polygon points="42,32 58,32 55,43 45,43" fill="#ffffff" fillOpacity="0.72" />
              <polygon points="35,43 42,32 45,43" fill="#d8f6ff" fillOpacity="0.65" />
              <polygon points="65,43 58,32 55,43" fill={pal.metalMid} fillOpacity="0.55" />
              {/* Pavilion facets */}
              <polygon points="35,43 45,43 50,69" fill="#8ce4ff" fillOpacity="0.48" />
              <polygon points="45,43 55,43 50,69" fill="#ffffff" fillOpacity="0.24" />
              <polygon points="55,43 65,43 50,69" fill={pal.metalLo} fillOpacity="0.6" />
              <path d="M35 43 H65 M45 43 L50 32 L55 43" stroke="#ffffff" strokeWidth="1" strokeOpacity="0.85" fill="none" />
            </g>
            {/* Subtle sparkle accents */}
            <path className="emblem-spark" d="M50 27 L51.6 31.4 L56 33 L51.6 34.6 L50 39 L48.4 34.6 L44 33 L48.4 31.4 Z" fill="#ffffff" />
            <path className="emblem-spark" style={{ animationDelay: '-1.3s' }} d="M22 20 L23 23 L26 24 L23 25 L22 28 L21 25 L18 24 L21 23 Z" fill="#ffffff" />
          </g>
        );

      case 'master':
        // Fierce LoL Master: obsidian-gold war horns, 4-blade amethyst energy wings, arcane halo ring.
        return (
          <g strokeLinejoin="round">
            <circle className="emblem-aura" cx="50" cy="49" r="46" fill={aura} opacity="0.68" />
            {/* Rotating arcane ring */}
            <g className="emblem-halo">
              <circle cx="50" cy="49" r="35" fill="none" stroke={pal.accent} strokeWidth="1.2" strokeOpacity="0.6" strokeDasharray="6 6 2 6" />
            </g>
            {/* 4-blade swept crescent wings with glowing violet seams */}
            {mirrorX(
              <g>
                <path d="M30 33 L1 6 L8 25 L26 42 Z" fill={wingEnergy} stroke={pal.metalEdge} strokeWidth="1.4" />
                <path d="M5 11 L23 30 L20 34 L9 24 Z" fill={pal.metalHi} fillOpacity="0.7" />
                <path d="M29 41 L2 28 L9 43 L26 53 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M29 50 L6 46 L14 59 L28 65 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M32 60 L15 62 L24 72 L36 74 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.1" />
                {/* Curved obsidian-gold war horn */}
                <path
                  d="M39 24 Q24 17 22 3 Q33 10 43 19 Z"
                  fill={trim}
                  stroke={pal.metalEdge}
                  strokeWidth="1.4"
                />
                <path d="M26 7 Q33 12 40 20" stroke={pal.metalHi} strokeWidth="1.1" fill="none" strokeOpacity="0.75" />
                {/* Lower hanging talon */}
                <path d="M38 73 L33 90 L44 80 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.2" />
              </g>
            )}
            {/* Floating violet crown prism */}
            <path d="M50 2 L57 15 L50 25 L43 15 Z" fill={gem} stroke={pal.trimHi ?? pal.metalHi} strokeWidth="1.3" />
            <path d="M50 2 L50 25 L43 15 Z" fill="#ffffff" fillOpacity="0.58" />
            {/* Obsidian-gold lower pike */}
            <path d="M40 73 L50 98 L60 73 L50 81 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.4" />
            {/* Armored helm-shield frame */}
            <path
              d="M50 15 L77 24 L83 39 L72 64 L50 85 L28 64 L17 39 L23 24 Z"
              fill={trim}
              stroke={pal.metalEdge}
              strokeWidth="2"
            />
            <path
              d="M50 20 L73 28 L78 40 L68 62 L50 80 L32 62 L22 40 L27 28 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="1.2"
            />
            {/* Deep plum obsidian cavity */}
            <path
              d="M50 26 L68 33 L72 42 L63 59 L50 74 L37 59 L28 42 L32 33 Z"
              fill={core}
              stroke={pal.trimHi ?? pal.metalHi}
              strokeWidth="1.1"
              strokeOpacity="0.82"
            />
            {/* Golden claw cradle + radiant amethyst star core */}
            {mirrorX(
              <path d="M36 47 L42 35 L46 47 L42 59 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="0.9" />
            )}
            <path d="M50 28 L59 43 L66 47 L59 51 L50 69 L41 51 L34 47 L41 43 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.2" />
            <path d="M50 28 L55 44 L50 47 L45 44 Z" fill="#ffffff" fillOpacity="0.72" />
            <path d="M50 47 L66 47 L59 51 L50 69 Z" fill={pal.gemLo} fillOpacity="0.45" />
            <circle cx="50" cy="47" r="4" fill="#ffffff" fillOpacity="0.92" />
            {/* Arcane drifting motes */}
            <path className="emblem-spark" d="M18 19 L19.5 23 L23.5 24.5 L19.5 26 L18 30 L16.5 26 L12.5 24.5 L16.5 23 Z" fill="#ffe6ff" />
            <path className="emblem-spark" style={{ animationDelay: '-1.5s' }} d="M82 32 L83.4 35.5 L87 37 L83.4 38.5 L82 42 L80.6 38.5 L77 37 L80.6 35.5 Z" fill="#ffe6ff" />
            <circle className="emblem-spark" style={{ animationDelay: '-0.8s' }} cx="32" cy="11" r="1.8" fill="#ffffff" />
            <circle className="emblem-spark" style={{ animationDelay: '-2.1s' }} cx="68" cy="11" r="1.8" fill="#ffffff" />
          </g>
        );

      case 'grandmaster':
        // Blazing LoL Grandmaster: crimson-and-gold 5-blade war wings, twin horned crown, molten solar heart.
        return (
          <g strokeLinejoin="round">
            <circle className="emblem-aura" cx="50" cy="49" r="47" fill={aura} opacity="0.76" />
            {/* Blazing flare ring */}
            <g className="emblem-halo">
              <circle cx="50" cy="49" r="36.5" fill="none" stroke={pal.trimHi ?? pal.accent} strokeWidth="1.3" strokeOpacity="0.6" strokeDasharray="10 5 3 5" />
            </g>
            {/* 5-blade ferocious crimson & gold armored wings */}
            {mirrorX(
              <g>
                <path d="M31 32 L1 4 L8 22 L27 38 Z" fill={wingEnergy} stroke={pal.metalEdge} strokeWidth="1.4" />
                <path d="M4 9 L24 27 L21 31 L10 21 Z" fill={pal.trimHi ?? '#fff0b3'} fillOpacity="0.78" />
                <path d="M29 38 L1 24 L8 39 L26 48 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M28 46 L4 41 L12 54 L27 60 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M29 55 L10 56 L19 67 L32 70 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M34 65 L20 71 L29 80 L40 78 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.1" />
                {/* Spiked pauldron */}
                <path d="M26 23 L16 14 L30 16 L36 25 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.3" />
                {/* Heavy spiked obsidian-gold horn */}
                <path d="M41 21 L29 3 L45 14 L46 21 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.4" />
                <path d="M33 7 L43 15 L40 19 Z" fill="#fff5cc" fillOpacity="0.68" />
              </g>
            )}
            {/* Crown flame spire */}
            <path d="M50 1 L59 16 L50 26 L41 16 Z" fill={gem} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 1 L54 15 L50 24 L46 15 Z" fill="#fffbe6" fillOpacity="0.75" />
            {/* Fierce lower battle-fangs & lance */}
            <path d="M38 72 L50 99 L62 72 L50 81 Z" fill={trim} stroke={pal.metalEdge} strokeWidth="1.5" />
            <path d="M50 81 L62 72 L50 99 Z" fill={pal.trimLo ?? pal.metalLo} fillOpacity="0.45" />
            {mirrorX(
              <path d="M37 70 L30 84 L43 79 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
            )}
            {/* Heavy forged gold-obsidian crimson war-shield */}
            <path
              d="M50 15 L78 24 L84 40 L72 64 L50 86 L28 64 L16 40 L22 24 Z"
              fill={trim}
              stroke={pal.metalEdge}
              strokeWidth="2.1"
            />
            <path
              d="M50 19 L74 27.5 L79 41 L68 62 L50 81 L32 62 L21 41 L26 27.5 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="1.3"
            />
            <path d="M50 19 L74 27.5 L79 41 L68 62 L50 81 Z" fill={pal.metalLo} fillOpacity="0.34" />
            {/* Obsidian battle core */}
            <path
              d="M50 25 L69 32.5 L73 42.5 L63.5 59.5 L50 74 L36.5 59.5 L27 42.5 L31 32.5 Z"
              fill={core}
              stroke={pal.trimHi ?? '#ffdf88'}
              strokeWidth="1.2"
            />
            {/* Flame-vein cracks radiating from molten core */}
            {mirrorX(
              <path
                d="M44 46 L34 39 L38 47 L32 54 L43 52"
                fill="none"
                stroke={pal.accent}
                strokeWidth="1.5"
                strokeOpacity="0.85"
              />
            )}
            {/* Incandescent solar-crimson heart crystal */}
            <path d="M50 27 L61 45 L50 69 L39 45 Z" fill={gem} stroke={pal.trimHi ?? '#ffeaa0'} strokeWidth="1.2" />
            <polygon points="50,27 56,45 50,51 44,45" fill="#fffde0" fillOpacity="0.85" />
            <polygon points="50,51 61,45 50,69" fill={pal.metalLo} fillOpacity="0.58" />
            <circle cx="50" cy="45" r="4.5" fill="#ffffff" fillOpacity="0.95" />
            {/* Rising ember sparks */}
            <path className="emblem-spark" d="M17 20 L19 25 L17 28 L15 25 Z" fill="#ffdf8a" />
            <path className="emblem-spark" style={{ animationDelay: '-0.9s' }} d="M83 22 L85 27 L83 30 L81 27 Z" fill="#ffdf8a" />
            <circle className="emblem-spark" style={{ animationDelay: '-1.6s' }} cx="14" cy="48" r="1.8" fill="#ffe6b0" />
            <circle className="emblem-spark" style={{ animationDelay: '-0.4s' }} cx="86" cy="46" r="1.8" fill="#ffe6b0" />
          </g>
        );

      default:
        // Challenger: Apex LoL celestial gold + electric sapphire-cyan wings, imperial 5-spire crown, rotating halo.
        return (
          <g strokeLinejoin="round">
            <circle className="emblem-aura" cx="50" cy="49" r="48" fill={aura} opacity="0.86" />
            {/* Celestial rotating halo & starburst rays */}
            <g className="emblem-halo">
              <circle cx="50" cy="49" r="39" fill="none" stroke={pal.trimHi ?? '#fff5c2'} strokeWidth="1.4" strokeOpacity="0.72" strokeDasharray="8 4 2 4" />
              <circle cx="50" cy="49" r="33.5" fill="none" stroke={pal.accent} strokeWidth="1.1" strokeOpacity="0.65" strokeDasharray="3 6" />
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg) => (
                <path
                  key={deg}
                  transform={`rotate(${deg} 50 49)`}
                  d="M50 5 L52 14 L50 18 L48 14 Z"
                  fill={deg % 90 === 0 ? '#fffbe0' : pal.accent}
                  fillOpacity={deg % 90 === 0 ? '0.88' : '0.52'}
                />
              ))}
            </g>
            {/* Double-tiered celestial angel/dragon wings (outer gold + inner electric cyan plumes) */}
            {mirrorX(
              <g>
                {/* Inner radiant electric-cyan energy feathers */}
                <path d="M31 32 L1 3 L9 24 L27 39 Z" fill={wingEnergy} stroke="#0a285c" strokeWidth="1.2" />
                <path d="M29 41 L2 25 L10 42 L26 52 Z" fill={wingEnergy} stroke="#0a285c" strokeWidth="1.1" />
                {/* Outer sculpted celestial gold feathers */}
                <path d="M31 28 L4 8 L15 26 L29 36 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M7 12 L26 28 L23 32 L12 22 Z" fill="#fffef2" fillOpacity="0.75" />
                <path d="M28 40 L4 32 L14 46 L27 54 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M28 50 L8 50 L18 62 L31 66 Z" fill={metalRev} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M33 61 L17 66 L27 77 L38 76 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.1" />
                {/* Lower wing-spur & golden tassel */}
                <path d="M39 73 L30 91 L43 81 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.2" />
                <path d="M40 73 L34 86 L43 81 Z" fill={wingEnergy} fillOpacity="0.65" />
                {/* Imperial side crown horns */}
                <path d="M39 22 L28 4 L43 13 L45 21 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.3" />
                <path d="M32 8 L42 15 L40 19 Z" fill="#fffef2" fillOpacity="0.78" />
                <path d="M34 25 L21 15 L32 18 L38 26 Z" fill={wingEnergy} stroke="#0a285c" strokeWidth="1.1" />
              </g>
            )}
            {/* Suspended apex imperial crown spire with sapphire star-gem */}
            <path d="M50 1 L59 15 L50 26 L41 15 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 3 L55 15 L50 23 L45 15 Z" fill={gem} />
            <path d="M50 3 L50 23 L45 15 Z" fill="#ffffff" fillOpacity="0.72" />
            {/* Grand golden lower pike */}
            <path d="M39 74 L50 99 L61 74 L50 82 Z" fill={metal} stroke={pal.metalEdge} strokeWidth="1.4" />
            <path d="M50 74 L56 80 L50 95 L44 80 Z" fill={gem} />
            {/* Sculpted royal gold shield housing */}
            <path
              d="M50 16 L77 25 L83 41 L71 64 L50 85 L29 64 L17 41 L23 25 Z"
              fill={metal}
              stroke={pal.metalEdge}
              strokeWidth="2.1"
            />
            <path d="M50 16 L77 25 L83 41 L71 64 L50 85 Z" fill={pal.metalLo} fillOpacity="0.28" />
            {/* Celestial royal-sapphire cavity */}
            <path
              d="M50 23 L70 31 L74 42 L64 60 L50 76 L36 60 L26 42 L30 31 Z"
              fill={core}
              stroke="#fff8cc"
              strokeWidth="1.4"
            />
            {/* Golden filigree cradle arcs */}
            {mirrorX(
              <path
                d="M36 36 Q41 47 38 58 L46 65"
                fill="none"
                stroke="#ffe17d"
                strokeWidth="1.6"
                strokeOpacity="0.92"
              />
            )}
            {/* Dazzling multi-facet electric-sapphire & pearl-white star heart */}
            <path
              d="M50 25 L59 41 L70 47 L59 53 L50 71 L41 53 L30 47 L41 41 Z"
              fill={gem}
              stroke="#fffbe0"
              strokeWidth="1.3"
            />
            <polygon points="50,25 57,43 50,47 43,43" fill="#ffffff" fillOpacity="0.88" />
            <polygon points="50,47 70,47 59,53 50,71" fill="#0d4dc7" fillOpacity="0.52" />
            <polygon points="30,47 41,41 50,47 41,53" fill="#c7fbff" fillOpacity="0.62" />
            {/* Inner dazzling starburst */}
            <path d="M50 32 L52.5 44.5 L65 47 L52.5 49.5 L50 62 L47.5 49.5 L35 47 L47.5 44.5 Z" fill="#ffffff" fillOpacity="0.95" />
            {/* Twinkling celestial starlight motes */}
            <path className="emblem-spark" d="M18 16 L20 21 L25 23 L20 25 L18 30 L16 25 L11 23 L16 21 Z" fill="#ffffff" />
            <path className="emblem-spark" style={{ animationDelay: '-1.1s' }} d="M82 16 L84 21 L89 23 L84 25 L82 30 L80 25 L75 23 L80 21 Z" fill="#fffbe0" />
            <path className="emblem-spark" style={{ animationDelay: '-2.0s' }} d="M15 58 L16.4 61.5 L20 63 L16.4 64.5 L15 68 L13.6 64.5 L10 63 L13.6 61.5 Z" fill="#b3fbff" />
            <path className="emblem-spark" style={{ animationDelay: '-0.5s' }} d="M85 58 L86.4 61.5 L90 63 L86.4 64.5 L85 68 L83.6 64.5 L80 63 L83.6 61.5 Z" fill="#b3fbff" />
          </g>
        );
    }
  };

  return (
    <div
      ref={ref}
      data-frame-motion={frames ? (animated ? 'live' : 'hover') : 'off'}
      data-rank={tierId}
      className={`rank-emblem frame-${frameId}${isHighTier ? ' is-high-tier' : ''}`}
      style={{ width: size, height: size }}
      aria-label={label}
      role={label ? 'img' : undefined}
    >
      <svg width={size} height={size} viewBox="0 0 100 100" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id={gid('metal')} x1="18" y1="6" x2="82" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.metalHi} />
            <stop offset="32%" stopColor={pal.metalMid} />
            <stop offset="52%" stopColor={pal.metalHi} />
            <stop offset="76%" stopColor={pal.metalLo} />
            <stop offset="100%" stopColor={pal.metalEdge} />
          </linearGradient>
          <linearGradient id={gid('metal-rev')} x1="82" y1="10" x2="18" y2="90" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.metalHi} />
            <stop offset="45%" stopColor={pal.metalMid} />
            <stop offset="100%" stopColor={pal.metalLo} />
          </linearGradient>
          <linearGradient id={gid('trim')} x1="14" y1="6" x2="86" y2="92" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.trimHi ?? pal.metalHi} />
            <stop offset="42%" stopColor={pal.trimMid ?? pal.metalMid} />
            <stop offset="78%" stopColor={pal.trimLo ?? pal.metalLo} />
            <stop offset="100%" stopColor={pal.metalEdge} />
          </linearGradient>
          <linearGradient id={gid('core')} x1="50" y1="20" x2="50" y2="82" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={coreTop} />
            <stop offset="100%" stopColor={coreBot} />
          </linearGradient>
          <linearGradient id={gid('gem')} x1="34" y1="22" x2="66" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor={pal.gemHi} />
            <stop offset="46%" stopColor={pal.gemMid} />
            <stop offset="100%" stopColor={pal.gemLo} />
          </linearGradient>
          <linearGradient id={gid('energy')} x1="10" y1="10" x2="48" y2="72" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="30%" stopColor={pal.accent} />
            <stop offset="75%" stopColor={pal.gemMid} />
            <stop offset="100%" stopColor={pal.gemLo} />
          </linearGradient>
          <radialGradient id={gid('aura')} cx="50%" cy="48%" r="50%">
            <stop offset="0%" stopColor={pal.gemHi} stopOpacity="0.88" />
            <stop offset="42%" stopColor={pal.glow} stopOpacity="0.48" />
            <stop offset="76%" stopColor={pal.glow} stopOpacity="0.14" />
            <stop offset="100%" stopColor={pal.glow} stopOpacity="0" />
          </radialGradient>
        </defs>

        {!isDefaultFrame && <FrameArt frame={frameId as RankFrameId} uid={uid} />}
        <g transform={crestTransform}>{renderTierCrest()}</g>
      </svg>
    </div>
  );
});
