import { memo, useId } from 'react';
import { desks } from '../atelier';

const series = (n:number) => Array.from({length:n},(_,i)=>i);

// Keep the center quiet and draw the scenery outside the key legends.
export const DeskArt = memo(function DeskArt({id}:{id:string}) {
  const uid = useId().replace(/:/g,'');
  const design = desks.find(d=>d.id===id);
  if (!design) return null;
  const {a,b} = design;
  const pattern = uid+'-desk';
  return <svg aria-hidden="true" className="atelier-desk" viewBox="0 0 1000 300" preserveAspectRatio="none"
    style={{position:'absolute',inset:0,width:'100%',height:'100%',pointerEvents:'none'}}>
    <defs>
      <linearGradient id={uid+'-sky'} x2="0" y2="1">
        <stop stopColor={a} stopOpacity=".25"/><stop offset="1" stopColor={b} stopOpacity=".13"/>
      </linearGradient>
      <pattern id={pattern} width="68" height="36" patternUnits="userSpaceOnUse">
        {id==='window' && <path d="M11 4L5 18M44 10L34 34M60 0L56 9" stroke={b} strokeWidth="1.4" opacity=".43"/>}
        {id==='waves' && [-34,0,34,68].map((x,i)=>
          <g key={x} transform={'translate('+x+' '+(i%2?36:18)+')'}>
            {[34,27,20,13,6].map(r=><path key={r} d={'M-'+r+' 0a'+r+' '+r+' 0 0 1 '+2*r+' 0'} fill="none" stroke={r===34?b:a} strokeWidth="1.8"/>)}
          </g>)}
        {id==='bamboo_desk' && <path d="M0 0H68V36H0ZM4 4H64V32H4Z" fill="none" stroke={a} opacity=".28"/>}
      </pattern>
    </defs>
    <rect width="1000" height="300" fill={'url(#'+uid+'-sky)'}/>
    {id==='mountains' && <>
      <circle cx="863" cy="75" r="40" fill={b} opacity=".8"/>
      <path d="M0 110L72 40 247 192 482 117 725 191 885 88 921 130 1000 49V300H0Z" fill={a} opacity=".28"/>
      <path d="M0 155L40 123 162 209 240 173 611 263 858 175 899 198 1000 121V300H0Z" fill={a} opacity=".42"/>
      <path d="M0 195Q521 360 1000 187V300H0Z" fill="#222344" opacity=".55"/>
      {series(52).map(i=><path key={i} d="M0 -32L-7 -18H-4L-10 -8H-5L-12 0H12L5 -8H10L4 -18H7Z"
        transform={'translate('+20*i+' '+(199+81*Math.sin(i*.062))+') scale('+(1+.45*Math.sin(i*54))+')'} fill="#21213b" opacity=".67"/>)}
    </>}
    {id==='window' && series(40).map(i=><g key={i}>
      <rect x={i*26} y={185+42*Math.sin(i*15)} width="25" height="180" fill="#172549" opacity=".42"/>
      {series(6).map(j=><rect key={j} x={i*26+4+9*(j%2)} y={192+42*Math.sin(i*15)+Math.floor(j/2)*12}
        width="5" height="6" fill={(i+j)%3?'#9de8ff':'#ffc575'} opacity={(i+j)%4*.17}/>)}
    </g>)}
    <rect width="1000" height="300" fill={'url(#'+pattern+')'} opacity=".55"/>
    {[false,true].map(right=><g key={String(right)} transform={right?'translate(1000 300) rotate(180)':''}>
      {id==='bamboo_desk' && <g transform="rotate(12 64 150)" fill={a} opacity=".72">
        {series(5).map(i=><g key={i} transform={'translate(68 '+(72*i-8)+')'}>
          <path d="M-6 0Q-3 33 -6 69H6Q3 33 6 0Z"/>
          <path d="M4 3Q43 1 72 34Q34 26 4 3M27 12Q66 12 85 1Q52 -3 27 12M37 18Q35 54 52 60Q52 34 37 18" transform={i%2?'scale(-1 1)':''}/>
        </g>)}
      </g>}
      {id==='dunes' && series(22).map(i=><path key={i} d="M-60 45Q22 -8 98 66T210 126Q260 112 323 229T606 295"
        transform={'translate('+(-5*i)+' '+(10*i)+')'} fill="none" stroke={a} opacity={i%5?.33:.78} strokeWidth={i%5?1:2}/>)}
      {id==='tracks' && <g fill="none">
        <path d="M85 -4V105Q85 228 217 228H580" stroke={a} strokeWidth="79" opacity=".62"/>
        <path d="M85 -4V105Q85 228 217 228H580" stroke="#ffffff90" strokeWidth="2" strokeDasharray="13 11"/>
        <path d="M47 -4V105Q47 267 217 267H580" stroke="#fff" strokeWidth="7"/>
        <path d="M47 -4V105Q47 267 217 267H580" stroke={b} strokeWidth="7" strokeDasharray="14 14"/>
      </g>}
      {id==='starmap' && <>
        {[86,132,211,258].map(r=><circle key={r} cx="-28" cy="-10" r={r} fill="none" stroke={b} opacity=".34"/>)}
        <path d="M0 111L55 84 120 121 95 193 37 231 82 267 144 248M55 84L127 39 202 42" stroke={b} opacity=".72" fill="none"/>
        {[[55,84],[120,121],[95,193],[37,231],[82,267],[144,248],[127,39],[202,42]].map(([x,y])=>
          <path key={x} transform={'translate('+x+' '+y+')'} d="M0 -8L2 -2 7 0 2 2 0 8 -2 2 -7 0 -2 -2Z" fill={b}/>)}
        {series(80).map(i=><circle key={i} cx={i*71%521} cy={i*1537%299} r={.7+i%3*.36} fill={i%3?b:a}/>)}
      </>}
    </g>)}
  </svg>;
});
