import { memo } from 'react';
import type { Quality } from '../typing/soundEngine';

// Each outline is a complete silhouette. The card face is painted inside the
// same path so the cutouts stay transparent at every grid width.
const edges: Record<Quality,string> = {
  common:'M13 4H347L356 13V167L347 176H13L4 167V13Z',
  rare:'M26 6H92L100 10H260L268 6H334L354 26V65L350 73V107L354 115V154L334 174H268L260 170H100L92 174H26L6 154V115L10 107V73L6 65V26Z',
  epic:'M10 12L43 7L65 12H136L152 7L180 14L208 7L224 12H295L317 7L350 12L346 30L354 45V75L346 90L354 105V135L346 150L350 168L317 173L295 168H224L210 173H150L136 168H65L43 173L10 168L14 150L6 135V105L14 90L6 75V45L14 30Z',
  legendary:'M11 13H39L51 9H118Q150 9 161 14L180 6L199 14Q210 9 242 9H309L321 13H349Q349 28 354 35V65L349 78L355 90L349 102L354 115V145Q349 152 349 167H321L309 171H214L180 176L146 171H51L39 167H11Q11 152 6 145V115L11 102L5 90L11 78L6 65V35Q11 28 11 13Z'
};

// Rasterize the stationary artwork once per size. Keep only the interactive
// highlights in the live SVG, above the cached background.
export const RelicFrame = memo(function RelicFrame({tier}: {tier:Quality}) {
  const bright = tier === 'legendary' || tier === 'epic';
  return <svg aria-hidden="true" viewBox="0 0 360 180" preserveAspectRatio="none" className="relic-frame">
    <path className="rim-trace" d={edges[tier]} pathLength="100" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round"/>
    {bright && <path className="gem-flash" d="M180 2L182 12L193 14L182 16L180 26L178 16L167 14L178 12Z" fill="white"/>}
  </svg>;
});

export function RankTrim() {
  return <span className="rank-trim" aria-hidden="true"><i/><i/><i/><i/><b/></span>;
}
