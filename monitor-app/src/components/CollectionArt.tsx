import { memo, useRef, type PointerEvent } from 'react';
import { RelicFrame } from './RelicFrame';
import { Play } from 'lucide-react';
import { sharedSoundEngine as fx, qualityOrder, type Quality } from '../typing/soundEngine';
import { useMix } from '../typing/mixer';

export const Engraving = memo(function Engraving({tier}: {tier: Quality}) {
  return <><RelicFrame tier={tier}/><span aria-hidden="true" className="engraving"/></>;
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
      aria-label={'试听'+name} title={silent?'请先在设置中开启总音量和键盘音量':'试听普通键、空格、退格与回车'}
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
let lightFrame = 0;
export function followLight(event: PointerEvent<HTMLElement>) {
  if (event.pointerType !== 'mouse') return;
  const { currentTarget: el, clientX, clientY } = event;
  cancelAnimationFrame(lightFrame);
  lightFrame = requestAnimationFrame(() => {
    if (!el.isConnected || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const bounds = el.getBoundingClientRect();
    el.style.setProperty('--light-x', Math.round(clientX - bounds.left) + 'px');
    el.style.setProperty('--light-y', Math.round(clientY - bounds.top) + 'px');
  });
}

export function Sparks() {
  return <span aria-hidden="true" className="reward-sparks">
    {Array.from({length:14},(_,i) =>
      <i key={i} style={{transform:'rotate('+i*360/14+'deg)'}}/>)}
  </span>;
}
