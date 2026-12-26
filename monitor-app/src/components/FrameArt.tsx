import { memo } from 'react';
import type { RankFrameId } from '../types';

const metal: Record<RankFrameId,string[]> = {
  default:['#fff8e1','#d6dfeb','#63748a','#192a40'],
  ember_ring:['#fff6ae','#ffab28','#f23c11','#751429'],
  teal_prism:['#d9fff7','#44f5cd','#068888','#072e59'],
  frost_halo:['#ffffff','#8be9ff','#3398f9','#27339e'],
  obsidian_crown:['#fff7be','#ffcb48','#b8701d','#281427'],
  phoenix_wings:['#fffcd2','#ffba27','#fa4923','#960836']
};

// Separately forged outer silhouettes, leaving a clear centre for all eight tiers.
export const FrameArt = memo(function FrameArt({frame,uid}: {frame:RankFrameId;uid:string}) {
  const [shine,light,mid,deep] = metal[frame] ?? metal.default;
  const gold = 'url(#'+uid+'-metal)';
  const gem = 'url(#'+uid+'-jewel)';
  const sides = [false,true].map(right => <g key={String(right)} transform={right?'translate(100 0) scale(-1 1)':undefined}>
    {frame==='default' && <>
      <path d="M50 9 83 23 80 59Q72 81 50 92Q28 81 20 59L17 23Z" fill={gold} stroke={deep} strokeWidth="2"/>
      <path d="M50 15 76 26 74 57Q68 75 50 84Q32 75 26 57L24 26Z" fill={deep}/>
    </>}
    {frame==='ember_ring' && <>
      <path d="M49 93C31 95 4 81 8 52L14 60Q10 44 23 27L20 40Q36 28 36 10L48 26 57 5Q66 16 63 26L76 13Q81 25 78 36L91 26Q85 48 95 61 86 95 49 93Z" fill={gem} stroke={deep}/>
      <path d="M48 89Q11 81 18 49L24 58Q21 40 38 29L34 46 49 35Z" fill={light}/>
      <path d="M37 87Q9 73 14 57L20 68 27 69Z" fill={shine}/>
    </>}
    {frame==='teal_prism' && <>
      <path d="M50 2 91 25 96 61 69 86 50 98 31 86 4 61 9 25Z" fill={gold} stroke={deep} strokeWidth="1.8"/>
      <path d="M50 5 20 32 7 60 10 26Z" fill={shine}/>
      <path d="M7 60 20 32 27 68 50 95 30 82Z" fill={mid}/>
      <path d="M7 60 20 32 15 56 30 82Z" fill={light}/>
      <path d="M50 6 33 32 20 32Z" fill={deep}/>
      <path d="M5 48 16 41 10 62 2 55Z" fill={gem} stroke={shine}/>
    </>}
    {frame==='frost_halo' && <>
      <path d="M49 91Q5 80 11 44L17 28 18 53 27 38 28 72Z" fill={gold}/>
      <path d="M9 29L7 10 23 23 29 45 12 44Z" fill={gold} stroke={deep}/>
      <path d="M7 10 18 32 29 45 23 23Z" fill={shine}/>
      <path d="M3 49 21 38 18 57 25 71 10 66Z" fill={gem} stroke={mid}/>
      <path d="M4 49 18 57 21 38Z" fill={shine}/>
      <path d="M23 62 14 85 39 77Z" fill={gold}/>
    </>}
    {frame==='obsidian_crown' && <>
      <path d="M50 5 63 23 77 10 74 33 91 24 84 57 73 80 50 95 27 80 16 57 9 24 26 33 23 10 37 23Z" fill={gold} stroke={deep} strokeWidth="1.5"/>
      <path d="M50 11 40 29 27 17 33 40 14 30 21 58 32 77 50 90Z" fill="#231a30"/>
      <path d="M10 36 30 50 37 81 20 70Z" fill={gold} stroke={deep}/>
      <path d="M15 44 24 52 30 72 22 67Z" fill="#41314f"/>
      <path d="M12 51 26 62 28 75 16 66Z" fill={gold}/>
      <path d="M24 11 30 22 24 26 19 20Z" fill={gem} stroke={shine}/>
    </>}
    {frame==='phoenix_wings' && <g className="wing-plume">
      <path d="M49 89Q7 82 9 54L16 59Q1 42 2 12Q26 27 34 24L49 46Z" fill={gem} stroke={deep} strokeWidth="1.5"/>
      {['M34 51Q6 36 2 9Q14 24 33 29L43 43Z','M33 65Q8 55 2 34L29 48Z','M44 78Q15 77 7 54L35 66Z','M49 87Q29 91 18 74L41 79Z'].map((d,i)=>
        <path key={i} d={d} fill={gold} stroke={deep} strokeWidth="1.1"/>)}
      <path d="M6 18Q20 33 33 33L35 43ZM7 42 29 54 31 60ZM13 61 34 70 37 74Z" fill={mid}/>
      <path d="M7 19Q17 32 28 36M11 47 24 54M18 66 30 71" stroke={shine} strokeWidth="1.3"/>
    </g>}
  </g>);
  return <g strokeLinejoin="round">
    <defs>
      <linearGradient id={uid+'-metal'} x1="0%" y1="0%" x2="30%" y2="100%">
        <stop stopColor={shine}/><stop offset=".28" stopColor={light}/><stop offset=".46" stopColor={mid}/>
        <stop offset=".54" stopColor={shine}/><stop offset=".79" stopColor={light}/><stop offset="1" stopColor={deep}/>
      </linearGradient>
      <radialGradient id={uid+'-jewel'} cx=".4" cy=".3" r=".74">
        <stop stopColor={shine}/><stop offset=".48" stopColor={light}/><stop offset=".82" stopColor={mid}/><stop offset="1" stopColor={deep}/>
      </radialGradient>
    </defs>
    {frame==='frost_halo' && <g className="ice-wheel">
      <circle cx="50" cy="49" r="38" stroke={mid} strokeWidth="6" fill={deep}/>
      <circle cx="50" cy="49" r="40" stroke={shine} strokeWidth="2"/>
      {[0,45,90,135,180,225,270,315].map(a=><g key={a} transform={'rotate('+a+' 50 49)'}>
        <path d="M50 1 56 15 50 26 44 15Z" fill={gold} stroke={mid}/>
        <path d="M50 2 50 24 45 15Z" fill={shine}/>
      </g>)}
    </g>}
    {frame==='teal_prism' || frame==='default' ? sides[0] : sides}
    {frame==='teal_prism' && <g transform="translate(100 0) scale(-1 1)"><path d="M50 5 20 32 7 60 10 26Z" fill={mid}/>
      <path d="M7 60 20 32 27 68 50 95 30 82Z" fill={light}/><path d="M5 48 16 41 10 62 2 55Z" fill={gem} stroke={shine}/></g>}
    {frame==='ember_ring' && <><circle cx="50" cy="54" r="33" fill="#631521" stroke={gold} strokeWidth="6"/>
      <circle className="frame-orbit" cx="50" cy="54" r="35" stroke={shine} strokeWidth="2" strokeDasharray="29 7 4 70"/></>}
    {frame==='phoenix_wings' && <path d="M31 25Q43 17 40 8L48 15 53 3 58 15 66 9 62 27 50 36Z" fill={gold} stroke={deep}/>}
    {frame==='obsidian_crown' && <path d="M50 1 60 16 50 29 40 16Z" fill={gold} stroke={deep}/>}
    {frame==='default' && <g className="steel-trace" fill="none" stroke="#fff" strokeWidth="2.5" strokeLinecap="round">
      <path d="M50 88Q25 72 23 54L20 25 50 12 80 25 77 54Q75 72 50 88" pathLength="100" strokeDasharray="16 84"/>
    </g>}
    {frame==='ember_ring' && <g fill={shine}>
      {[12,80,27,66,90].map((x,i)=><path className="coal" key={x} d={'M'+x+' '+(i%2?45:62)+'l3 -8 1 7 -3 3Z'}
        style={{animationDelay:(-.57*i)+'s'}}/>)}
    </g>}
    {frame==='teal_prism' && <g fill={shine}>
      <path className="prism-pulse" d="M50 4 90 26 94 60 50 95 6 60 10 26Z" fill="none" stroke={shine} strokeWidth="2"/>
      <path className="facet-flash" d="M6 59 20 32 50 5 31 44 25 72Z"/>
      <path className="facet-flash" style={{animationDelay:'-1.65s'}} d="M94 59 80 32 50 5 69 44 75 72Z"/>
    </g>}
    {frame==='frost_halo' && <g className="ice-stars" fill="#fff">
      <path d="M14 20l1 7 6 1-6 1-1 7-2-7-5-1 5-1ZM84 57l2 8 6 1-6 2-2 9-2-9-6-2 6-1Z"/>
    </g>}
    {frame==='obsidian_crown' && <g fill="#fff8bb">
      {[24,50,76].map((x,i)=><path key={x} transform={'translate('+x+' '+(i===1?13:19)+')'} d="M0 -12 2 -2 11 0 2 2 0 12 -2 2 -11 0 -2 -2Z"
        className="regalia" style={{animationDelay:(.27*i)+'s'}}/>)}
    </g>}
    {frame!=='default' && <><path d="M39 81 50 75 61 81 50 96Z" fill={gold} stroke={deep}/>
      <path d="M50 78 56 82 50 91 44 82Z" fill={gem}/></>}
  </g>;
});
