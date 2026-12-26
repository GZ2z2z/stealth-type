import type { KeyboardStyleId } from '../types';
import type { KeyDef } from '../typing/fingerMap';

type Profile = 'paper' | 'chamfer' | 'ink' | 'square' | 'cut' | 'arch' | 'dish' | 'circle' |
  'crystal' | 'pillow' | 'facet' | 'hex' | 'sculpt' | 'dome' | 'step' | 'glass' | 'blade' |
  'coin' | 'slim' | 'tile' | 'capsule' | 'slot' | 'bubble' | 'wing' | 'machined' | 'trapezoid' |
  'shield' | 'pearl' | 'bridge' | 'crest';
export type Housing = 'folio' | 'draft' | 'arcade' | 'rail' | 'wave' | 'bevel' | 'flange' | 'chassis' | 'slab' | 'aero';
type Legend = 'center' | 'corner' | 'front' | 'type' | 'stencil' | 'mono';
type Finish = 'paper' | 'notches' | 'print' | 'pixel' | 'pulse' | 'dots' | 'ridge' | 'glaze' |
  'light' | 'sugar' | 'facet' | 'prism' | 'inset' | 'ring' | 'rail' | 'glass' | 'slot' | 'reed';
function build(profile: Profile, housing: Housing, legend: Legend, finish: Finish,
               pitch: number, skew: number, inset: number, accent: string, second: string, label: string) {
  return { profile, housing, legend, finish, pitch, skew, inset, accent, second, label };
}
export type Construction = ReturnType<typeof build>;

// The deck, moving switch body and legends use the same profile. Keep physical
// switch centres unchanged so the hand solver can target every collection.
export const boards: Record<KeyboardStyleId, Construction> = {
  kbd_2d_paper: build('paper','folio','corner','paper',0,0,1,'#c65634','#eddaae','折角纸签'),
  kbd_2d_blueprint: build('chamfer','draft','mono','notches',0,0,1.7,'#1489be','#40d8ee','制图刻线'),
  kbd_2d_mono_ink: build('ink','folio','type','print',0,-2,1,'#202024','#fd534d','错版墨印'),
  kbd_2d_retro_ui: build('square','arcade','mono','pixel',0,0,-.4,'#2454bb','#d9bf82','像素浮窗'),
  kbd_2d_neon_wire: build('cut','aero','stencil','pulse',12,-3,1.2,'#22ecff','#ff57d4','断线光轨'),
  kbd_2d_bauhaus: build('arch','slab','corner','dots',0,0,.3,'#ea4434','#2057bd','几何拼贴'),

  kbd_3d_studio: build('dish','bevel','center','ridge',10,0,0,'#f96636','#046b69','阶梯弧面'),
  kbd_3d_ceramic: build('circle','wave','type','glaze',6,0,1,'#569ec7','#c9e7eb','青瓷圆帽'),
  kbd_3d_pudding: build('crystal','flange','center','light',20,2,.2,'#37e1ef','#bc91ff','透光夹层'),
  kbd_3d_clay: build('pillow','wave','type','sugar',7,-2,1.1,'#fcaca4','#a8dcca','糖霜软糖'),
  kbd_3d_obsidian: build('facet','chassis','stencil','facet',16,3,.2,'#f8b245','#a06625','曜石切面'),
  kbd_3d_holo_prism: build('hex','aero','mono','prism',21,-3,0,'#66eaff','#ec8aff','六棱光谱'),

  kbd_mech_classic: build('sculpt','rail','corner','inset',14,0,-.5,'#ff6c25','#65646b','高低阶梯'),
  kbd_mech_gasket_tea: build('dome','wave','center','ring',9,2,.5,'#719257','#bbd578','茶盏凹面'),
  kbd_mech_retro_9009: build('step','arcade','corner','rail',17,-1,-.6,'#df8581','#79aa87','复古高帽'),
  kbd_mech_clear_pc: build('glass','flange','mono','glass',11,0,.9,'#11bfc8','#71e1f5','透明轴座'),
  kbd_mech_cyber_rgb: build('blade','chassis','front','slot',24,-3,.1,'#00ebec','#fb43b2','斜切侧刻'),
  kbd_mech_brass_relic: build('coin','rail','type','ring',15,0,1,'#e4b25d','#fff0ad','黄铜打字机'),

  kbd_mem_slim: build('slim','slab','center','paper',5,0,1.8,'#405066','#74859b','悬浮剪刀脚'),
  kbd_mem_office: build('tile','folio','corner','rail',0,0,-1.4,'#98b7d5','#546688','一体拼板'),
  kbd_mem_milk_tea: build('capsule','wave','type','inset',6,1,2,'#cb875d','#f1c692','燕麦胶囊'),
  kbd_mem_slate_pro: build('slot','rail','mono','slot',15,0,1.2,'#86b7ec','#a6bfd5','矩阵触条'),
  kbd_mem_waterproof: build('bubble','flange','center','glaze',4,-2,.1,'#42dfd0','#69beef','水滴薄膜'),
  kbd_mem_prism_ultra: build('wing','aero','corner','prism',18,3,1.8,'#75ecfd','#e3a6ff','漂浮翼片'),

  kbd_alu_silver: build('machined','bevel','mono','inset',17,0,.4,'#3a72a7','#97abbf','铣削双边'),
  kbd_alu_titanium: build('trapezoid','draft','stencil','reed',23,2,-.4,'#ff813e','#bdc9d4','钛金拉丝'),
  kbd_alu_forest: build('shield','chassis','type','notches',12,-2,.4,'#ebc975','#307867','盾形金缮'),
  kbd_alu_copper_wave: build('pearl','wave','center','glaze',18,-3,.5,'#b76450','#ffcdad','玫瑰波纹'),
  kbd_alu_e_white: build('bridge','flange','front','light',20,0,.6,'#2cb3f4','#3566c6','冰蓝悬桥'),
  kbd_alu_obsidian_gold: build('crest','bevel','stencil','facet',22,0,.1,'#f7c664','#a57429','鎏金冠脊')
};

export function keyTint(board: Construction, key: KeyDef) {
  const { profile, accent, second } = board;
  const { id, row, x } = key;
  if (id === '`') return accent;
  if (id === 'enter') return profile === 'dish' ? '#157c80' : second;
  switch (profile) {
    case 'arch':
      return id === ' ' ? '#f3bd29' : x < 2 && row < 3 ? accent :
        x >= 10 && row === 3 ? '#f3bd29' : (row === 0 && x >= 9) || (row === 4 && x <= 3) ? second : undefined;
    case 'pillow':
      return ['#ffdfae','#f7bdc6','#d6c2fa','#b1e0e1','#c7e69b'][Math.floor((x + row * 1.6)/3) % 5];
    case 'ink': return id === ' ' ? '#24242a' : id === 'backspace' ? second : undefined;
    case 'step': return id.includes('shift') ? second : id === 'backspace' ? accent : undefined;
    case 'dome': return row === 4 || id === 'backspace' ? accent : row === 0 ? '#d6e5ad' : undefined;
    case 'capsule': return key.isModifier ? (id === ' ' ? second : '#cd9879') : undefined;
    case 'tile': return row === 0 ? '#abc1d6' : undefined;
    case 'sculpt': return id === ' ' ? '#e6e0d1' : ['w','a','s','d'].includes(id) ? second : undefined;
    case 'machined': return id === ' ' || id === 'backspace' ? second : undefined;
    case 'pearl': return id.includes('shift') || id === ' ' ? second : undefined;
    case 'shield': return id === ' ' ? accent : undefined;
    case 'cut': case 'blade': case 'crest': case 'facet': case 'coin':
      return id === 'backspace' ? accent : undefined;
    case 'crystal': return row === 4 ? '#bddafa' : undefined;
    case 'bridge': return row === 4 ? '#cde5f9' : undefined;
    case 'circle': return row === 4 ? second : undefined;
    case 'square': return id === ' ' ? '#1e45a5' : undefined;
    default: return undefined;
  }
}

export function outline(profile: Profile, w: number, h: number, row: number) {
  const round = (r: number, b = r) =>
    `M${r} 0H${w-r}Q${w} 0 ${w} ${r}V${h-b}Q${w} ${h} ${w-b} ${h}H${b}Q0 ${h} 0 ${h-b}V${r}Q0 0 ${r} 0Z`;
  const cut = (a: number, b = a) =>
    `M${a} 0H${w-b}L${w} ${b}V${h-a}L${w-a} ${h}H${b}L0 ${h-b}V${a}Z`;
  switch(profile) {
    case 'paper': return cut(1,6);
    case 'chamfer': return cut(7,0);
    case 'ink': return `M1 2L${w-2} 0L${w} ${h-3}L2 ${h}Z`;
    case 'square': return cut(0);
    case 'cut': return cut(10,2);
    case 'arch': return row%2 ? round(16,1) : round(1,16);
    case 'dish': return round(6,9);
    case 'circle': case 'coin': return `M${h/2} 0H${w-h/2}a${h/2} ${h/2} 0 0 1 0 ${h}H${h/2}a${h/2} ${h/2} 0 0 1 0 -${h}Z`;
    case 'crystal': return cut(4,8);
    case 'pillow': return round(15,14);
    case 'facet': return cut(8);
    case 'hex': return `M${w/2} 0L${w} 6V${h-6}L${w/2} ${h}L0 ${h-6}V6Z`;
    case 'sculpt': case 'trapezoid': {
      const edge = profile === 'sculpt' ? 1.2 + Math.abs(2-row) : 5;
      return `M${edge} 1Q${w/2} 3 ${w-edge} 1L${w} ${h-2}Q${w/2} ${h+2} 0 ${h-2}Z`;
    }
    case 'dome': return round(13,5);
    case 'step': return round(2,4);
    case 'glass': return cut(6,3);
    case 'blade': return `M6 0H${w}L${w-5} ${h}H0Z`;
    case 'slim': return round(4);
    case 'tile': return round(1.5);
    case 'capsule': return round(h/2);
    case 'slot': return cut(2);
    case 'bubble': return round(11,17);
    case 'wing': return cut(2,12);
    case 'machined': return cut(4);
    case 'shield': return `M0 5L6 0H${w-6}L${w} 5V${h-8}L${w/2} ${h}L0 ${h-8}Z`;
    case 'pearl': return `M0 8Q${w/2} -7 ${w} 8V${h-6}Q${w/2} ${h+5} 0 ${h-6}Z`;
    case 'bridge': return round(2,12);
    case 'crest': return `M0 6L${w/2} 0L${w} 6V${h-4}L${w-6} ${h}H6L0 ${h-4}Z`;
  }
}
