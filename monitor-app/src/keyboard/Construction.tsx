import { memo, useId } from 'react';
import { boards, outline, type Construction, type Housing } from './geometry';
import { resolveKeyboardStyle } from './styles';

// Profiles use local coordinates so a wide modifier keeps its own bevel width.
export function KeyFinish({ board, w, h, edge }: {board:Construction; w:number; h:number; edge:string}) {
  const {accent, second, finish} = board;
  const inset = <path d={edge} transform={`translate(2.2 2.2) scale(${1-4.4/w} ${1-4.4/h})`}
    fill="none" stroke={finish === 'ring' ? accent : 'currentColor'} strokeOpacity=".64" strokeWidth=".9"/>;
  switch(finish) {
    case 'notches': return <path d={`M3 12V8L8 3H14 M${w-4} ${h-12}v4l-4 4h-6`} fill="none" stroke={accent} strokeWidth="1.4"/>;
    case 'dots': return <circle cx={w-9} cy={h/2} r={4.2} fill={accent} stroke="#fff8"/>;
    case 'print': return <path d={`M4 ${h-4}l6 -6m-2 6l5 -5m-1 5l4 -4`} stroke="currentColor" opacity=".6"/>;
    case 'pixel': return <><path d={`M1 ${h}V1H${w}`} stroke="#fff" strokeWidth="3" fill="none"/>
      <path d={`M0 ${h-1}H${w-1}V0`} stroke="#202636" strokeWidth="3" fill="none"/></>;
    case 'pulse': return <path d={`M2 13L13 2H${w*.64}M${w-2} ${h-13}l-11 11h-12`} stroke={accent} strokeWidth="2" fill="none"/>;
    case 'ridge': return <path d={`M3 9Q4 2 9 2H${w-9}Q${w-3} 2 ${w-3} 9`} stroke="white" opacity=".65" fill="none"/>;
    case 'glaze': return <><path d={`M5 12Q${w/2} -5 ${w-5} 12Q${w/2} 5 5 12`} fill="#ffffffbc"/>
      <path d={`M7 ${h-8}Q${w/2} ${h+2} ${w-7} ${h-8}`} stroke={accent} fill="none" opacity=".56"/></>;
    case 'light': return <path d={`M6 ${h-1}H${w-6}`} stroke={accent} strokeWidth="3" strokeLinecap="round"/>;
    case 'sugar': return <ellipse cx="9" cy="7" rx="4" ry="2" transform="rotate(-34 9 7)" fill="#fffc"/>;
    case 'facet': case 'prism': return <>
      <path d={`M0 8L${w/2} 0L${w-5} 7L${w/2} 5L4 10L5 ${h-8}Z`} fill={finish==='facet'?'#fff':second} opacity=".35"/>
      <path d={`M${w} 8V${h-7}L${w/2} ${h}L5 ${h-6}L${w/2} ${h-5}L${w-4} ${h-10}Z`} fill={accent} opacity=".66"/></>;
    case 'ring': case 'inset': return inset;
    case 'rail': return <path d={`M3 ${h-3}H${w-3}`} stroke="#0003" strokeWidth="2"/>;
    case 'glass': return <>{inset}<path d={`M5 8L10 3H${w-9}L8 ${h-4}H5Z`} fill="#ffffff50"/></>;
    case 'slot': return <path d={`M${w*.32} 4H${w*.68}`} stroke={accent} strokeWidth="1.8" strokeLinecap="round"/>;
    case 'reed': return <path d={`M8 5H${w-8}M8 7H${w-8}M5 ${h-4}H${w-5}`} stroke="#fff5" strokeWidth=".8"/>;
    default: return null;
  }
}

const shells: Record<Housing,string> = {
  folio: 'M-3 -3H741L763 19V248H-3Z',
  draft: 'M-9 8L3 -4H739L768 16V238L757 250H8L-9 235Z',
  arcade: 'M-6 -6H766V247H744V255H16V247H-6Z',
  rail: 'M-7 -4H767V254H-7Z',
  wave: 'M17 -4H743Q770 -4 770 25V220Q770 256 735 255Q380 246 25 255Q-10 256 -10 220V25Q-10 -4 17 -4Z',
  bevel: 'M5 -5H755L770 10V240L753 255H7L-10 240V10Z',
  flange: 'M-6 -4H766Q772 -4 772 6V240Q772 251 760 251H0Q-12 251 -12 240V6Q-12 -4 -6 -4Z',
  chassis: 'M3 -6H757L775 15V94L767 104V149L775 159V228L748 254H492L477 247H283L268 254H12L-15 228V159L-7 149V104L-15 94V15Z',
  slab: 'M0 0H760V244H0Z',
  aero: 'M9 -5H751L763 7L782 78L773 210L745 248H503L485 255H275L257 248H15L-13 210L-22 78L-3 7Z'
};
export const Deck = memo(function Deck({board, uid}: { board: Construction; uid:string }) {
  const { housing, accent, second } = board;
  const rim = shells[housing];
  const paint = (name:string) => 'url(#'+uid+'-'+name+')';
  return <g className="deck" strokeLinejoin="round">
    <defs>
      <linearGradient id={uid+'-stripe'}>
        <stop stopColor={accent}/><stop offset=".35" stopColor={second}/><stop offset=".52" stopColor="#fff"/>
        <stop offset=".68" stopColor={second}/><stop offset="1" stopColor={accent}/>
      </linearGradient>
      <pattern id={uid+'-knurl'} width="5" height="3" patternUnits="userSpaceOnUse">
        <path d="M0 1H5" stroke="#fff5" strokeWidth=".7"/>
      </pattern>
    </defs>
    <path d={rim} transform={`translate(0 ${board.pitch > 12 ? 9 : 4})`} fill={paint('caseWall')} stroke="#0004" strokeWidth="2"/>
    <path d={rim} fill={paint('caseDeck')} stroke="var(--kbd-trim)" strokeWidth="2"/>
    <rect x="2" y="3" width="756" height="238" rx={housing==='wave'?14:4}
      stroke={board.finish==='light'||board.finish==='ring'?accent:'#02071044'} strokeWidth="2" fill={paint('plate')}/>
    {housing==='draft' && <path d="M0 245H760M-5 8V240M765 8V240" stroke={accent} strokeWidth="6" strokeDasharray="1 9"/>}
    {housing==='arcade' && <><path d="M20 248H740" stroke="#16162370" strokeWidth="5" strokeDasharray="3 3"/>
      <path d="M26 248H120" stroke={accent} strokeWidth="6"/></>}
    {housing==='folio' && <path d="M4 244H756" stroke={second} strokeWidth="3" strokeDasharray="7 3"/>}
    {housing==='rail' && <><path d="M-3 0V248H761V0" stroke={accent} strokeWidth="3" fill="none"/>
      <path d="M20 247H115M645 247H740" stroke={second} strokeWidth="8" strokeDasharray="2 4"/></>}
    {housing==='wave' && <path d="M3 242Q140 254 282 246T570 246T753 242" stroke={paint('stripe')} strokeWidth="3" fill="none"/>}
    {housing==='bevel' && <><path d="M-5 9L6 0H754L765 9" stroke="#fff9" fill="none" strokeWidth="3"/>
      <path d="M4 245H265L276 251H484L495 245H756" stroke={paint('stripe')} strokeWidth="4" fill="none"/></>}
    {housing==='flange' && <path d={rim} fill="none" stroke={paint('stripe')} strokeWidth="5" opacity=".82"/>}
    {housing==='chassis' && <path d="M-9 22V86L-4 91M769 22V86L764 91M-8 206L15 246H172M768 206L745 246H588" fill="none" stroke={paint('stripe')} strokeWidth="6"/>}
    {housing==='aero' && <path d="M-1 16L-17 82L-9 201L17 244H235M761 16L777 82L769 201L743 244H525" stroke={paint('stripe')} strokeWidth="5" fill="none"/>}
    {board.finish==='reed' && <path d={rim} fill={paint('knurl')} opacity=".44"/>}
    {['bevel','chassis','flange','rail'].includes(housing) && [8,752].map(x=>
      <g key={x}><circle cx={x} cy="246" r="3" fill="#243143" stroke="#fff8"/>
        <path d={`M${x-1.5} 247.5l3 -3`} stroke="#fff9"/></g>)}
  </g>;
});

// The store and effect tester share the profiles used by the practice keyboard.
export const KeySample = memo(function KeySample({id, theme, label = 'A'}: {
  id: string; theme:'light' | 'dark'; label?: string;
}) {
  const uid = useId().replace(/[^a-z0-9_-]/gi, '');
  const spec = resolveKeyboardStyle(id);
  const board = boards[spec.id];
  const colors = spec[theme];
  const enter = label === '↵';
  const width = enter ? 56 : 43;
  const height = 41 - spec.skirtDepthPx;
  const path = outline(board.profile, width, height, 2);
  const corner = board.legend === 'corner';
  return <svg className="key-sample" aria-hidden="true" viewBox={`-3 -2 ${width+6} 49`}>
    <defs>
      <linearGradient id={uid+'-sample'} x2=".2" y2="1">
        {colors.face.map((c,i)=><stop key={i} offset={i/3} stopColor={c}/>)}
      </linearGradient>
    </defs>
    <g transform={`translate(${board.skew < 0 ? 2 : 0} 0) skewX(${board.skew})`}>
      <path d={path} transform={`translate(0 ${spec.skirtDepthPx+1})`} fill={colors.skirt[3]} stroke={colors.trim}/>
      <path d={path} fill={enter ? board.second : 'url(#'+uid+'-sample)'} stroke={colors.keyBorder} strokeWidth="1.3"/>
      <g color={colors.keyBorder}><KeyFinish board={board} w={width} h={height} edge={path}/></g>
      {enter ? <path d="M37 12V20H18M24 14L18 20 24 26" fill="none" stroke="#17243c" strokeWidth="2.8"
        style={{filter:'drop-shadow(0 0 1.5px white)'}}/> :
        <text x={corner ? 9 : width/2} y={corner ? 17 : height/2+(board.legend==='front'?10:6)}
          textAnchor={corner ? 'start' : 'middle'} fill={colors.legend} fontWeight="650"
          fontFamily={board.legend==='type'?'Georgia,serif':'monospace'} fontSize="17">{label}</text>}
    </g>
  </svg>;
});
