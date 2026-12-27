// Rebuild the synthesized half of the PCM bank without altering recorded slots.
// 32 kHz, mono, 16-bit. Six letters, two spaces, two deletes, two returns, four lifts.
import { readFileSync, writeFileSync } from 'node:fs';
const file = new URL('../public/keys.wav', import.meta.url);
const source = readFileSync(file);
const rate = 32000, frames = rate / 10, start = 44 + frames * 2 * 16 * 12;
if (source.readUInt32LE(24) !== rate || source.readUInt16LE(22) !== 1 ||
    source.toString('ascii', 36, 40) !== 'data' || source.length < start) throw Error('Unexpected source PCM');
const output = Buffer.alloc(start + frames * 2 * 16 * 12);
source.copy(output, 0, 0, start);
output.writeUInt32LE(output.length - 8, 4);
output.writeUInt32LE(output.length - 44, 40);
const tau = 2 * Math.PI;
function render(bank, slot) {
  let seed = 351003 + bank * 904 + slot * 117;
  const random = () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0) / 4294967296);
  const up = slot >= 12, space = slot === 6 || slot === 7;
  const back = slot === 8 || slot === 9, enter = slot === 10 || slot === 11;
  const pitch = (up ? 1.32 : space ? .63 : back ? 1.19 : enter ? .8 : 1) * (.94 + random()*.12);
  const wave = new Float64Array(frames);
  // Times are milliseconds. Every impact has an independent attack and decay.
  function add(offset, decay, level, sample) {
    const dt = 1000 / rate;
    for(let i = Math.ceil(offset/dt); i < frames; i++) {
      const t = i*dt-offset;
      wave[i] += level * Math.min(1,t*2.8) * Math.exp(-t/decay) * sample(t);
    }
  }
  function ring(f, decay, level, offset=0, slope=0) {
    add(offset,decay,level,t=>Math.sin(tau * pitch * (f*t+slope*t*t/2)/1000));
  }
  function friction(at,decay,level,cutoff=.65) {
    let lp=0, bass=0;
    add(at,decay,level,()=>{
      lp += cutoff*(random()*2-1-lp);
      bass += .07*(lp-bass);
      return lp-bass;
    });
  }
  function snap(at,strength) {
    friction(at,1.7,strength);
    ring(710,3,.54*strength,at);
    ring(1597,2,.34*strength,at);
  }
  switch(bank) {
    case 0: // felt
      ring(191,12,.74,0,-.9); ring(327,5,.21); friction(1,11,.7,.15); break;
    case 1: // compressed snow crystals
      friction(0,27,.48,.48);
      for(let n=0;n<29;n++) friction(random()*51,.4+random()*2,random()*.92,.82);
      ring(148,14,.12); break;
    case 2: // paper
      for(let n=0;n<7;n++) friction(n*6+random()*3,2+n*.32,up ? .3+n/9 : 1-n/9);
      if(!up) snap(3,.75); break;
    case 3: // shutter curtains and ratchet
      snap(0,1); ring(297,8,.38);
      if(!up) { snap(21+slot%3,1.24); ring(411,8,.43,23); }
      if(enter) for(let n=0;n<5;n++) snap(39+n*9,.39);
      break;
    case 4: // soda
      ring(520,6,.72,0,-13); friction(4,up?9:26,1.3,.8);
      for(let n=0;n<8;n++) ring(1300+random()*1300,1,.11,8+random()*49,18);
      break;
    case 5: // rubber
      ring(191,11,.5,0,-1); ring(up?970:445,13,.47,6,up?-10:14); friction(0,3,.38); break;
    case 6: // spring, exponentially decreasing bend
      add(0,26,.5,t=>Math.sin(tau*pitch*(.19*t+(up?-3.6:8)*(1-Math.exp(-t/12)))+.8*Math.sin(t*.43)));
      snap(0,.57); break;
    case 7: // stepped arcade bleeps
      for(let n=0;n<(up?1:enter?4:3);n++) {
        const f=480*pitch*1.31**(back?2-n:n);
        add(n*14,5,.29,t=>Math.tanh(3*Math.sin(tau*f*t/1000)));
      } break;
    case 8: // sonar
      for(let n=0;n<(up?1:3);n++) ring(884,10,.53*.48**n,n*29,-.6);
      ring(146,16,.4); break;
    case 9: // porcelain
      for(const [f,a] of [[1163,.32],[2107,.22],[3141,.105],[3880,.06]]) {
        ring(f,up?8:21,a); if(!up) ring(f*.98,8,a*.39,29);
      }
      snap(0,.63);break;
    case 10: // escapement
      snap(0,1); ring(slot%2?2810:1720,4,.33); snap(up?5:13,.45);
      if(space) for(let i=1;i<=6;i++) snap(13+i*9,.45);
      if(enter) ring(220,16,.7,22); break;
    case 11: // converging beams
      ring(1420,22,.34,0,-13); ring(310,24,.42,0,14); friction(0,6,.6);
  }
  if (space || enter) ring(space?112:164,13,.33,1,-.45);
  if (back) friction(9,4,.34);
  let peak=0, energy=0;
  for(let i=0;i<frames;i++){
    wave[i]*= Math.min(1,(frames-i-1)/300) * (up?Math.exp(-i/680):1);
    peak=Math.max(peak,Math.abs(wave[i]));
    energy+=wave[i]**2;
  }
  // Match the existing keys' perceived loudness and soften bright, sustained transients.
  const target=[.033,.048,.047,.052,.047,.046,.045,.036,.044,.038,.046,.04][bank];
  const gain=Math.min(.53/peak,target/Math.sqrt(energy/frames))*(up ? .34 : 1);
  for(let i=0;i<frames;i++) output.writeInt16LE(Math.round(wave[i]*gain*32767), start+2*((bank*16+slot)*frames+i));
}
for(let bank=0;bank<12;bank++) for(let slot=0;slot<16;slot++) render(bank,slot);
writeFileSync(file,output);
