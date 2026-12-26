import { memo, useId } from 'react';
import type { Quality } from '../typing/soundEngine';

// Each outline is a complete silhouette. The card face is painted inside the
// same path so the cutouts stay transparent at every grid width.
const edges: Record<Quality,string> = {
  common:'M13 4H347L356 13V167L347 176H13L4 167V13Z',
  rare:'M26 6H92L100 10H260L268 6H334L354 26V65L350 73V107L354 115V154L334 174H268L260 170H100L92 174H26L6 154V115L10 107V73L6 65V26Z',
  epic:'M10 12L43 7L65 12H136L152 7L180 14L208 7L224 12H295L317 7L350 12L346 30L354 45V75L346 90L354 105V135L346 150L350 168L317 173L295 168H224L210 173H150L136 168H65L43 173L10 168L14 150L6 135V105L14 90L6 75V45L14 30Z',
  legendary:'M11 13H39L51 9H118Q150 9 161 14L180 6L199 14Q210 9 242 9H309L321 13H349Q349 28 354 35V65L349 78L355 90L349 102L354 115V145Q349 152 349 167H321L309 171H214L180 176L146 171H51L39 167H11Q11 152 6 145V115L11 102L5 90L11 78L6 65V35Q11 28 11 13Z'
};
const corners = ['','translate(360 0) scale(-1 1)','translate(0 180) scale(1 -1)','translate(360 180) scale(-1 -1)'];

export const RelicFrame = memo(function RelicFrame({tier}: {tier:Quality}) {
  const uid = 'art'+useId().replace(/[^a-z0-9_-]/gi,'');
  const paint = (part:string) => 'url(#'+uid+part+')';
  const metal = paint('m');
  const jewel = paint('j');
  const bright = tier === 'legendary' || tier === 'epic';
  return <svg aria-hidden="true" viewBox="0 0 360 180" preserveAspectRatio="none" className="relic-frame">
    <defs>
      <linearGradient id={uid+'m'} x2="30%" y2="100%">
        <stop stopColor="var(--foil)"/><stop offset=".12" stopColor="var(--edge)"/>
        <stop offset=".3" stopColor="var(--shadow-metal)"/><stop offset=".49" stopColor="var(--foil)"/>
        <stop offset=".56" stopColor="var(--edge)"/><stop offset=".78" stopColor="var(--shadow-metal)"/>
        <stop offset=".94" stopColor="var(--foil)"/><stop offset="1" stopColor="var(--edge)"/>
      </linearGradient>
      <linearGradient id={uid+'j'} x2="85%" y2="85%">
        <stop stopColor="white"/><stop offset=".36" stopColor="var(--stone)"/>
        <stop offset="1" stopColor="var(--deep)"/>
      </linearGradient>
      <linearGradient id={uid+'f'} x2="100%" y2="75%">
        <stop stopColor="var(--shade)"/><stop offset=".58" stopColor="var(--face)"/>
        <stop offset="1" stopColor="var(--shade)"/>
      </linearGradient>
    </defs>
    <path d={edges[tier]} stroke="var(--shadow-metal)" strokeWidth={bright?7:5} fill={paint('f')}/>
    <path d={edges[tier]} stroke={metal} strokeWidth={bright?4.5:3} fill="none"/>
    <path d={edges[tier]} stroke="var(--foil)" opacity=".6" strokeWidth=".8" fill="none"
      transform="translate(5.4 5.4) scale(.97 .94)"/>
    <path className="rim-trace" d={edges[tier]} pathLength="100" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round"/>
    {corners.map(tr=><g key={tr} transform={tr} strokeLinejoin="round" stroke="var(--shadow-metal)" strokeWidth=".8" fill={metal}>
      {tier==='common' && <>
        <path d="M1 27V11L11 1H40L32 7H15L7 15V31Z"/>
        <circle cx="12" cy="12" r="2.4" fill="var(--foil)"/>
      </>}
      {tier==='rare' && <>
        <path d="M2 53V23L23 2H81L71 11H29L11 29V44Z"/>
        <path d="M4 24L23 5H47L30 10L10 30L4 43Z" fill={jewel}/>
        <path d="M44 4L39 10M53 4L48 10M62 4L57 10" stroke="var(--foil)" strokeWidth="2.4"/>
        <path d="M7 57V68" stroke="var(--stone)" strokeWidth="3"/>
      </>}
      {tier==='epic' && <>
        <path d="M6 59L1 27L12 15L37 1L73 12L40 14L17 23Z"/>
        <path d="M4 3L37 13L19 20L11 40Z" fill={jewel}/>
        <path d="M4 3L19 20L12 30Z" fill="white" opacity=".65"/>
        <path d="M24 17L47 7L76 13L47 14Z" fill={metal}/>
        <path d="M9 66L16 40L7 51Z" fill={jewel}/>
      </>}
      {tier==='legendary' && <>
        <path d="M4 2Q16 11 40 3L75 9L46 14Q10 9 12 43L6 62L2 39L8 21Z"/>
        <path d="M6 6Q21 17 42 7L55 10Q27 21 6 6ZM6 6Q19 23 6 49Q11 23 6 6Z" fill="var(--foil)"/>
        <path d="M8 26Q18 10 33 12Q22 23 8 26Z" fill={jewel}/>
        <path d="M3 33Q16 1 48 12M26 15Q17 25 34 20Q22 18 44 11M15 20Q23 27 12 40" fill="none" stroke={metal} strokeWidth="2"/>
        <path d="M6 52L14 68L6 65Z" fill={metal}/>
      </>}
    </g>)}
    {bright && [0,1].map(i=><g key={i} transform={i?'translate(360 0) scale(-1 1)':''}>
      <path d="M9 68L17 90L9 112L1 90Z" fill={metal}/>
      <path d="M9 78L13 90L9 102L5 90Z" fill={jewel}/>
      <path d="M180 175L141 176L110 166L150 170Z" fill={metal}/>
    </g>)}
    {tier==='rare' && <path d="M127 6H233L224 14H136Z" fill={jewel} stroke={metal}/>}
    {tier==='epic' && <g fill={metal} stroke="var(--shadow-metal)" strokeWidth=".6">
      <path d="M180 17L137 2L145 10L105 8L151 18L166 16L180 23L194 16L209 18L255 8L215 10L223 2Z"/>
      <path d="M180 1L194 12L180 26L166 12Z" fill={jewel} stroke={metal} strokeWidth="2"/>
      <path d="M180 3L184 12L180 22L176 12Z" fill="white" opacity=".7"/>
    </g>}
    {tier==='legendary' && <g stroke="var(--shadow-metal)" strokeWidth=".8" fill={metal}>
      {[false,true].map(right=><g key={String(right)} transform={right?'translate(360 0) scale(-1 1)':''}>
        <path d="M184 19Q156 31 133 16L100 6Q136 13 155 11Q132 11 119 1L162 7Z"/>
        <path d="M173 19Q146 18 134 7L148 18L124 12Q155 26 173 19Z" fill="var(--foil)"/>
        <path d="M180 5L167 11L152 1L161 19L180 25Z"/>
        <path d="M158 6L167 14L163 16Z" fill={jewel}/>
      </g>)}
      <path d="M180 0L194 14L180 28L166 14Z" fill={metal}/>
      <path d="M180 4L189 14L180 24L171 14Z" fill={jewel}/>
      <path d="M180 4L179 13L171 14Z" fill="white" opacity=".82" stroke="none"/>
      <path d="M180 166L195 172L180 179L165 172Z" fill={jewel} stroke={metal} strokeWidth="2"/>
    </g>}
    {bright && <path className="gem-flash" d="M180 2L182 12L193 14L182 16L180 26L178 16L167 14L178 12Z" fill="white"/>}
  </svg>;
});

export function RankTrim() {
  return <span className="rank-trim" aria-hidden="true"><i/><i/><i/><i/><b/></span>;
}
