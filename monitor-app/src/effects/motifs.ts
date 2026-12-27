import type { effects } from '../atelier';

export type Motif = typeof effects[number]['id'];
const paths = new Map<string, Path2D>();
const tau = Math.PI * 2;
const { sin, cos } = Math;

// Only constant vector artwork enters the cache. Motion is evaluated at the
// normalized age of each hit, independent of display refresh rate.
export function drawMotif(c: CanvasRenderingContext2D, motif: Motif, t: number, a: string, b: string) {
  const sweep = 1 - (1-t)**3;
  const pulse = sin(Math.PI*t);
  const spin = t*tau;
  c.lineJoin = c.lineCap = 'round';
  c.lineWidth = 1.65;
  function art(d: string, fill = '', stroke = '') {
    let p = paths.get(d);
    if (!p) { p = new Path2D(d); paths.set(d, p); }
    if (fill) { c.fillStyle = fill; c.fill(p); }
    if (stroke) { c.strokeStyle = stroke; c.stroke(p); }
  }
  function oval(x:number, y:number, rx:number, ry:number, color=a, outline=false, angle=0) {
    c.beginPath();
    c.ellipse(x,y,Math.abs(rx),Math.abs(ry),angle,0,tau);
    if (outline) { c.strokeStyle=color; c.stroke(); } else { c.fillStyle=color; c.fill(); }
  }
  function line(color:string,...v:number[]) {
    c.strokeStyle=color;
    c.beginPath(); c.moveTo(v[0],v[1]);
    for(let i=2;i<v.length;i+=2) c.lineTo(v[i],v[i+1]);
    c.stroke();
  }
  function place(x:number,y:number,angle:number,draw:()=>void) {
    c.save(); c.translate(x,y); c.rotate(angle); draw(); c.restore();
  }
  function repeat(n:number, draw:(i:number,r:number)=>void) {
    for(let i=0;i<n;i++) draw(i,i*tau/n);
  }
  switch (motif) {
    case 'paw':
      repeat(3,i=>{
        if(t<i*.19) return;
        place(i%2?7:-6,4-i*13-8*t,i%2?.4:-.35,()=>{
          oval(0,2,5,3.9,a);
          repeat(4,j=>oval(j*3.7-5.5,j===0||j===3?-2:-5,1.55,2,b));
        });
      }); break;
    case 'focus': {
      const r=26-15*sweep;
      repeat(4,(_,q)=>place(0,0,q,()=>line(a,-r+7,-r,-r,-r,-r,-r+7)));
      if(t>.25) oval(0,0,4*pulse,4*pulse,b); break;
    }
    case 'zip':
      repeat(12,i=>{
        const dir=i%2?1:-1;
        const x=dir*(2+Math.max(0,1+i*.18-t*5)*5);
        line(i%2?a:b,x,15-i*3,x+5*dir,15-i*3);
      }); break;
    case 'seed':
      line(a,0,6,0,-22*sweep);
      for(const side of [-1,1]) oval(7*side*sweep,-18*sweep,10*sweep,4*sweep,side===1?b:a,false,-side*.64);
      oval(0,6,5,2,b); break;
    case 'swing':
      repeat(5,i=>{
        const x=(i-2)*7, u=i===0?Math.min(0,-cos(spin)):i===4?Math.max(0,-cos(spin)):0;
        line(b,x,-17,x+u*15,3-u*u*7); oval(x+u*15,3-u*u*7,3.5,3.5,a);
      }); break;
    case 'seal': {
      const s=1.55-.7*Math.min(1,t*5)+.1*pulse; c.scale(s,s); c.rotate(.4*(1-sweep));
      art('M-14 -14H14V14H-14Z M-11 -11H11V11H-11Z M-7 7V-7H-2V2H-7 M2 -7H7V5H3 M2 -7V8','',a);
      break;
    }
    case 'frog':
      place(t*27-12,-26*pulse,.6*sin(spin),()=>{
        oval(0,0,8,6); for(const x of [-4,4]) { oval(x,-5,3,3,a); oval(x,-5,1.45,1.45,'#173d45'); }
        line(b,-9,4,-6,3,6,3,9,4);
      }); if(t>.65) oval(12,0,42*(t-.65),5,b,true); break;
    case 'fish':
      c.translate(39*t-18,-18*pulse); c.rotate(-.85*cos(t*3.14));
      oval(0,0,10,5,a);
      place(-8,0,.7*sin(spin*2),()=>art('M0 0L-9 -6Q-5 0 -9 6Z',b));
      oval(5,-1,1.6,1.6,'#fff'); break;
    case 'kite':
      c.translate(10*sin(spin),-27*sweep);
      art('M0 -12L9 -3 0 11 -9 -3Z',a); art('M0 -12L9 -3 0 11Z',b);
      line(a,0,10,5*sin(spin),17,-7*sin(spin),24);
      place(5*sin(spin),17,.45,()=>art('M-4 -3L4 3V-3L-4 3Z',b)); break;
    case 'plane':
      repeat(9,i=>{const k=i/9;if(k<t) oval(k*44-14,-32*k*k,1,1,b);});
      place(44*t-14,-32*t*t,-t,()=>{
        art('M-10 -8L13 0 -10 8 -5 0Z',a); art('M-5 0L13 0 -9 5Z',b);
      });break;
    case 'toast_pop':
      place(0,-25*pulse,spin,()=>{
        art('M-8 9V-3Q-15 -12 0 -11Q15 -12 8 -3V9Z','#ffdc95',b);
        art('M-3 -3H4V3H-3Z',a);
      });repeat(3,(i,q)=>oval(17*cos(q)*t,14*t-14*pulse,2,i+1,b)); break;
    case 'radar':
      oval(0,0,20,20,a,true); oval(0,0,10,10,b,true);
      repeat(5,i=>{const r=spin-i*.09;line(a,0,0,19*cos(r),19*sin(r))});
      if(t>.18) oval(6,12,3,3,b); if(t>.56) oval(-14,-6,3,3,b); break;
    case 'dna':
      repeat(10,i=>{
        const x=10*sin(i*.64+spin),y=13-i*4-11*t;
        line(b,-x,y,x,y); oval(x,y,2.5,2.5,a); oval(-x,y,2.3,2.3,b);
      });break;
    case 'yo_yo':
      line(b,0,-18,8*t,26*pulse-17);
      place(8*t,26*pulse-17,spin*2,()=>{oval(0,0,9,9);oval(0,0,6,6,b,true);line(b,-5,0,5,0)});break;
    case 'comet_cat':
      c.translate(38*t-10,-19*pulse);
      repeat(9,i=>oval(-i*3,3*sin(i*.7+spin),4-i*.34,3-i*.26,b));
      art('M-8 0L-8 -10 -3 -6H3L8 -10V0Q8 8 0 8T-8 0Z',a);
      for(const x of [-3,3]) oval(x,0,1,2,'#fff');break;
    case 'pacific':
      place(t*26-12,-8-5*sin(spin),.3*cos(spin),()=>{
        art('M-12 1H12L7 6H-7Z',a);art('M-1 -16V-1H-11Z M1 -12L9 -1H1Z',b);
      });repeat(16,i=>line(a,i*3-24,3*sin(i+spin),i*3-21,3*sin(i+1+spin)));break;
    case 'bloom':
      repeat(5,(i,q)=>place(0,0,q+t,()=>oval(0,-8*sweep,5*Math.min(1,Math.max(0,6*t-i*.52)),9*sweep,a)));
      oval(0,0,4,4,b);break;
    case 'circuit':
      repeat(4,(i,q)=>place(0,0,q,()=>{
        const k=Math.min(1,Math.max(0,4*t-i*.5));
        line(a,2,2,12*k,2,12*k,10*k,21*k,10*k);
        if(k>=.95) oval(21,10,3,3,b);
      })); break;
    case 'shutter':
      repeat(6,(i,q)=>place(0,0,q+spin/3,()=>{c.translate(0,-10*pulse);art('M0 0L-14 -8 0 -17 14 -8Z',i%2?a:b)}));
      break;
    case 'lantern_fx':
      c.translate(6*sin(spin),-28*t);c.rotate(.2*sin(spin));oval(0,0,10,13);
      oval(sin(spin)*2,2,4,7,b);line(b,-6,-12,6,-12);line(b,-6,12,6,12);
      repeat(3,i=>line(b,i*2-2,12,i*2-2+5*sin(spin),20));break;
    case 'crane':
      c.translate(22*t,-25*t);
      art('M-14 -4L1 7 12 -10 17 -8 12 -7 6 5Z',b);
      for(const dir of [-1,1]) place(0,3,dir*.7*sin(spin*2),()=>{c.scale(dir,1);art('M0 0L-18 -17 -7 1Z',a)});break;
    case 'hourglass':
      c.rotate(Math.PI*Math.min(1,3*t));art('M-10 -14H10L-10 14H10Z','',a);
      line(b,0,-3,0,11);oval(0,-9,7*t,3*t,b);oval(0,9,7*(1-t),3*(1-t),b);break;
    case 'saturn':
      c.rotate(-.42);oval(0,0,12,12);
      oval(0,0,22,5+2*sin(spin),b,true);oval(22*cos(spin),7*sin(spin),3,3,b);break;
    case 'butterfly':
      c.translate(9*sin(spin),-25*t); c.scale(.28+.72*Math.abs(cos(spin*2)),1);
      for(const s of [-1,1]) {oval(s*8,-5,7,11,a,false,s*.67);oval(s*6,6,6,7,b);oval(s*11,-7,3,3,b);}
      line(b,0,-8,0,10);break;
    case 'carousel':
      art('M-19 -8L0 -18 19 -8Z',a);line(b,0,-8,0,10,-9,10,9,10);
      repeat(4,(_,q)=>{const x=16*cos(q+spin),y=7*sin(q+spin);line(b,x,-8,x,y);oval(x,y,4,2,a)});break;
    case 'tunnel':
      repeat(6,(i,q)=>place(0,0,q/5+t,()=>{
        const d=26*((i/6+t)%1);c.strokeStyle=i%2?a:b;c.strokeRect(-d,-d,d*2,d*2);
      }));break;
    case 'dragon':
      for(let i=13;i>=0;i--) {
        const x=t*37-3*i,y=6*sin(t*10-i*.6)-t*21;
        oval(x,y,6-i*.32,5-i*.3,i%2?b:a);
        if(!i){line(b,x-6,y-10,x,y-4,x+3,y-10);oval(x+3,y-1,1,1,'#fff');}
      } break;
    case 'eclipse':
      oval(0,0,13,13,a); oval(38*t-19,0,12,12,'#26213e');
      oval(0,0,14,14,b,true);
      if(t>.32) {line('#fff',5,-10,17,-10);line('#fff',11,-16,11,-4);}
      break;
    case 'orrery':
      repeat(3,(i,q)=>place(0,0,q,()=>{
        const ang=spin*(1+i*.4);oval(0,0,21,7,a,true);oval(21*cos(ang),7*sin(ang),3,3,b);
      }));oval(0,0,4,4,b);break;
    case 'mandala':
      for(const dir of [-1,1]) repeat(8,(_,q)=>place(0,0,q+dir*t,()=>{
        const s=dir===1?sweep:.7*pulse;c.scale(s,s);art('M0 0L-6 -11 0 -26 6 -11Z','',dir===1?a:b);
      }));break;
  }
}
