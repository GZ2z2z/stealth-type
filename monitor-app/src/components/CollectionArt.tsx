import { memo, useRef, type PointerEvent } from 'react';
import { RelicFrame } from './RelicFrame';
import { Play } from 'lucide-react';
import { sharedSoundEngine as fx, qualityOrder, type Quality } from '../typing/soundEngine';
import { useMix } from '../typing/mixer';

// Engraving profiles: machined arcs, refracted facets, orbits and a solar corona.
export const Engraving = memo(function Engraving({tier}: {tier: Quality}) {
  return <><RelicFrame tier={tier}/><svg aria-hidden="true" className="engraving" viewBox="0 0 160 140" fill="none" stroke="currentColor">
    <g transform="translate(104 66)">
      {tier === 'common' && [42,48,54,60].map(r => <circle key={r} r={r} strokeDasharray={r===48?'2 4':undefined}/>)}
      {tier === 'rare' && Array.from({length:6},(_,i) =>
        <path key={i} transform={'rotate('+i*60+')'} d="M0 -9 24 -49 0 -87 -24 -49Z M0 -9V-87 M-24 -49H24"/>)}
      {tier === 'epic' && <>
        {[20,75,130].map(a => <ellipse key={a} rx="82" ry="31" transform={'rotate('+a+')'} />)}
        <circle r="48" strokeDasharray="2 5" strokeWidth="3"/>
        <path d="M0 -54 Q3 -4 42 0 Q3 4 0 54 Q-3 4 -42 0 Q-3 -4 0 -54Z" fill="currentColor"/>
      </>}
      {tier === 'legendary' && <>
        {[28,32,59,70].map(r => <circle r={r} key={r}/>)}
        {Array.from({length:24},(_,i) => <path key={i} transform={'rotate('+i*15+')'}
          d={i%2?'M0 -34V-58':'M-4 -33 0 -85 4 -33Z'} fill={i%3?'none':'currentColor'}/>)}
      </>}
    </g>
  </svg></>;
});

export function Insignia({tier}: {tier: Quality}) {
  return <span className="insignia" aria-hidden="true">
    {qualityOrder.slice(0,qualityOrder.indexOf(tier)+1).map(q => <i key={q}/>)}
  </span>;
}

export function Audition({id,name}: {id:string;name:string}) {
  const { muted, master, keys } = useMix();
  const silent = muted || !master || !keys;
  const bars = useRef<HTMLSpanElement>(null);
  return <button type="button" data-audio="" className="audition" disabled={silent}
      aria-label={'试听'+name} title={silent?'请先在设置中开启总音量和键盘音量':'试听普通键和空格键'}
      onClick={() => {
        fx.preview(id);
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        Array.from(bars.current?.children ?? []).forEach((bar,i) => {
          bar.getAnimations().forEach(a=>a.cancel());
          bar.animate([{transform:'scaleY(.4)'},{transform:'scaleY(1.45)'},{transform:'scaleY(1)'}],
            {duration:230, delay:i*8});
        });
      }}>
    <Play size={12}/>{silent ? '已静音' : '试听'}
    <span ref={bars} aria-hidden="true">
      {Array.from({length:36},(_,i) => <i key={i} style={{height:3+((id.charCodeAt(i%id.length)*(i+7))%14)}} />)}
    </span>
  </button>;
}

// Move the highlight on the hovered surface only, outside React's render loop.
export function followLight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse' || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const el = event.currentTarget;
  const bounds = el.getBoundingClientRect();
  el.style.setProperty('--light-x', (event.clientX - bounds.left) + 'px');
  el.style.setProperty('--light-y', (event.clientY - bounds.top) + 'px');
}

export function Sparks() {
  return <span aria-hidden="true" className="reward-sparks">
    {Array.from({length:14},(_,i) =>
      <i key={i} style={{transform:'rotate('+i*360/14+'deg)'}}/>)}
  </span>;
}
