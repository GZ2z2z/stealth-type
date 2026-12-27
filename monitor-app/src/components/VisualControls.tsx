import {useEffect, useRef, useSyncExternalStore} from 'react';

const storageKey = 'stealthtype.visuals.v1';
const lighting = {off:'关闭', wave:'流光', breath:'呼吸', spectrum:'光谱', aurora:'极光'};
const finishes = {auto:'自动', natural:'自然肤色', equipped:'装备材质'};
const fontSizes = {sm:'小', md:'标准', lg:'大'};
const caretStyles = {underline:'下划线', bar:'竖线', block:'方块'};
type Visuals = {
  lights:keyof typeof lighting;
  frames:boolean;
  hands:keyof typeof finishes;
  opacity:number;
  vfxIntensity:number;
  fontSize:keyof typeof fontSizes;
  caretStyle:keyof typeof caretStyles;
};
const defaults:Visuals={
  lights:'wave',
  frames:true,
  hands:'auto',
  opacity:78,
  vfxIntensity:85,
  fontSize:'md',
  caretStyle:'underline'
};
function load():Visuals {
  try {
    const v=JSON.parse(localStorage.getItem(storageKey) || '{}');
    return {
      lights:Object.prototype.hasOwnProperty.call(lighting,v.lights)?v.lights:defaults.lights,
      frames:typeof v.frames==='boolean'?v.frames:true,
      hands:Object.prototype.hasOwnProperty.call(finishes,v.hands)?v.hands:defaults.hands,
      opacity:Number.isFinite(v.opacity)?Math.min(100,Math.max(25,v.opacity)):defaults.opacity,
      vfxIntensity:Number.isFinite(v.vfxIntensity)?Math.min(100,Math.max(30,v.vfxIntensity)):defaults.vfxIntensity,
      fontSize:Object.prototype.hasOwnProperty.call(fontSizes,v.fontSize)?v.fontSize:defaults.fontSize,
      caretStyle:Object.prototype.hasOwnProperty.call(caretStyles,v.caretStyle)?v.caretStyle:defaults.caretStyle
    };
  } catch { return defaults; }
}
let prefs=load();
const watchers=new Set<()=>void>();
function subscribe(fn:()=>void){
  watchers.add(fn);
  return ()=>{watchers.delete(fn);};
}
export function setVisuals(patch:Partial<Visuals>){
  prefs={...prefs,...patch};
  try { localStorage.setItem(storageKey,JSON.stringify(prefs)); } catch { /* session only */ }
  watchers.forEach(fn=>fn());
}
export function useVisuals(){
  return useSyncExternalStore(subscribe,()=>prefs);
}

// No per-frame JS or polling. Pause decorations when scrolled away or minimized.
export function useDecoration<T extends HTMLElement>(enabled:boolean){
  const ref=useRef<T>(null);
  useEffect(()=>{
    const el=ref.current;
    if(!el || !enabled) return;
    let visible=false;
    const sync=()=>el.toggleAttribute('data-motion-visible',visible&&!document.hidden);
    const observer=new IntersectionObserver(entries=>{
      visible=entries[entries.length-1].isIntersecting;
      sync();
    });
    observer.observe(el);
    document.addEventListener('visibilitychange',sync);
    return ()=>{
      observer.disconnect();
      document.removeEventListener('visibilitychange',sync);
      el.removeAttribute('data-motion-visible');
    };
  },[enabled]);
  return ref;
}

export function FrameSwitch(){
  const {frames}=useVisuals();
  return <button type="button" className="motion-toggle" role="switch" aria-checked={frames}
    aria-label="段位框动画" onClick={()=>setVisuals({frames:!frames})}>
    <i aria-hidden="true"/>{frames?'段位框动画开':'段位框动画关'}
  </button>;
}

export function LightSelector(){
  const {lights}=useVisuals();
  return <label className="light-select">灯效
    <select aria-label="键盘灯效" value={lights} onChange={e=>setVisuals({lights:e.target.value as Visuals['lights']})}>
      {Object.entries(lighting).map(([k,v])=><option value={k} key={k}>{v}</option>)}
    </select>
  </label>;
}

export function HandSettings(){
  const {hands,opacity}=useVisuals();
  return <div className="hand-controls">
    <select aria-label="手部外观" value={hands} onChange={e=>setVisuals({hands:e.target.value as Visuals['hands']})}>
      {Object.entries(finishes).map(([k,v])=><option key={k} value={k}>{v}</option>)}
    </select>
    <label>不透明度<input type="range" aria-label="手部不透明度" min={25} max={100} value={opacity}
      onChange={e=>setVisuals({opacity:e.target.valueAsNumber})}/><output>{opacity}%</output></label>
  </div>;
}
export function VfxIntensityControl(){
  const {vfxIntensity}=useVisuals();
  return <label className="hand-controls">
    <span>特效强度</span>
    <input type="range" aria-label="特效强度" min={30} max={100} value={vfxIntensity}
      onChange={e=>setVisuals({vfxIntensity:e.target.valueAsNumber})}/>
    <output>{vfxIntensity}%</output>
  </label>;
}
export function TypingErgonomicsControls(){
  const {fontSize,caretStyle}=useVisuals();
  return <div className="hand-controls">
    <select aria-label="练习字号" value={fontSize} onChange={e=>setVisuals({fontSize:e.target.value as Visuals['fontSize']})}>
      {Object.entries(fontSizes).map(([k,v])=><option key={k} value={k}>字号：{v}</option>)}
    </select>
    <select aria-label="光标样式" value={caretStyle} onChange={e=>setVisuals({caretStyle:e.target.value as Visuals['caretStyle']})}>
      {Object.entries(caretStyles).map(([k,v])=><option key={k} value={k}>光标：{v}</option>)}
    </select>
  </div>;
}
export function VisualControls(){
  return <>
    <div className="settings-row visual-row">
      <div className="settings-row-info">
        <div className="settings-row-label">键盘灯效与段位框</div>
        <div className="settings-row-desc">与按键提示独立，跟随系统减少动态效果。</div>
      </div>
      <div className="visual-inline"><LightSelector/><FrameSwitch/></div>
    </div>
    <div className="settings-row visual-row">
      <div className="settings-row-info">
        <div className="settings-row-label">3D 手部外观</div>
        <div className="settings-row-desc">自动模式使用自然肤色，装备彩色材质后跟随装备。</div>
      </div>
      <HandSettings/>
    </div>
    <div className="settings-row visual-row">
      <div className="settings-row-info">
        <div className="settings-row-label">按键特效强度与排版</div>
        <div className="settings-row-desc">高速 (&gt;450 CPM) 自动温和衰减粒子，保证键帽字符清晰可读。</div>
      </div>
      <div className="visual-inline"><VfxIntensityControl/><TypingErgonomicsControls/></div>
    </div>
  </>;
}
