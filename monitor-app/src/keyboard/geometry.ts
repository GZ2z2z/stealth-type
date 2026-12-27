import type { KeyboardStyleId } from '../types';
import type { KeyDef } from '../typing/fingerMap';

// Each silhouette uses a 40-unit square. On long keys anchor the edges
// and stretch the centre, preserving the small details at either end.
const dies = {
  ticket: 'M2 0 L38 0 L40 2 L40 15 C34 15 34 25 40 25 L40 38 L38 40 L2 40 L0 38 L0 25 C6 25 6 15 0 15 L0 2 Z',
  origami: 'M0 0 L27 0 L40 13 L40 38 L38 40 L0 40 Z',
  metro: 'M9 0 L31 0 Q40 0 40 9 L40 31 L34 31 L34 40 L6 40 L6 31 L0 31 L0 9 Q0 0 9 0 Z',
  comic: 'M0 0 L11 4 L17 0 L26 3 L40 1 L37 14 L40 21 L36 30 L39 40 L26 37 L18 40 L9 36 L1 39 L4 25 L0 19 L3 9 Z',
  stamp: 'M0 0 L40 0 L40 6 Q35 9 40 12 L40 17 Q35 20 40 23 L40 28 Q35 31 40 34 L40 40 L0 40 L0 34 Q5 31 0 28 L0 23 Q5 20 0 17 L0 12 Q5 9 0 6 Z',
  astrolabe: 'M0 12 Q20 -10 40 12 L40 34 L30 34 L20 40 L10 34 L0 34 Z',
  toast: 'M4 16 C-7 -3 47 -3 36 16 L36 36 Q36 40 32 40 L8 40 Q4 40 4 36 Z',
  jellycat: 'M1 12 L3 0 L13 6 Q20 4 27 6 L37 0 L39 12 Q45 40 20 40 Q-5 40 1 12 Z',
  shell: 'M11 39 L0 14 Q1 5 10 7 Q13 0 20 3 Q27 0 30 7 Q39 5 40 14 L29 39 Q20 41 11 39 Z',
  flask: 'M10 0 L30 0 L30 5 L27 5 L27 8 L40 32 Q42 40 34 40 L6 40 Q-2 40 0 32 L13 8 L13 5 L10 5 Z',
  lantern: 'M9 0 L31 0 L31 4 C43 7 43 33 31 36 L31 40 L9 40 L9 36 C-3 33 -3 7 9 4 Z',
  floating: 'M0 6 L11 0 L33 3 L40 10 L36 28 L31 34 L26 31 L20 40 L13 32 L6 34 L1 23 Z',
  cassette: 'M3 0 L37 0 L40 3 L40 36 L36 40 L34 32 L6 32 L4 40 L0 36 L0 3 Z',
  shogi: 'M0 40 L5 7 L20 0 L35 7 L40 40 Z',
  camera: 'M0 8 L9 8 L14 1 L26 1 L31 8 L40 8 L40 36 L36 40 L4 40 L0 36 Z',
  buckle: 'M4 0 L36 0 L36 7 L40 7 L40 33 L36 33 L36 40 L4 40 L4 33 L0 33 L0 7 L4 7 Z',
  piston: 'M0 0 L40 0 L40 5 L35 5 L35 8 L40 8 L40 12 L35 12 L35 15 L40 15 L40 33 L32 40 L8 40 L0 33 L0 15 L5 15 L5 12 L0 12 L0 8 L5 8 L5 5 L0 5 Z',
  fortress: 'M0 0 L8 0 L8 5 L16 5 L16 0 L24 0 L24 5 L32 5 L32 0 L40 0 L37 36 L40 40 L0 40 L3 36 Z',
  envelope: 'M0 10 L20 0 L40 10 L40 40 L0 40 Z',
  bandage: 'M0 9 Q0 0 12 4 L28 4 Q40 0 40 9 L40 31 Q40 40 28 36 L12 36 Q0 40 0 31 Z',
  pebble: 'M2 15 C8 -5 35 -5 39 17 C44 43 6 49 1 26 Z',
  bowtie: 'M0 3 Q20 11 40 3 Q34 20 40 37 Q20 29 0 37 Q6 20 0 3 Z',
  visor: 'M0 6 Q20 1 40 6 L36 32 Q30 40 24 35 Q20 25 16 35 Q10 40 4 32 Z',
  stingray: 'M0 0 Q20 10 40 0 L37 32 Q25 28 20 40 Q15 28 3 32 Z',
  washer: 'M9 0 L31 0 L40 20 L31 40 L9 40 L0 20 Z',
  viaduct: 'M0 0 L40 0 L40 40 L30 40 C30 30 10 30 10 40 L0 40 Z',
  razor: 'M7 0 L17 0 L20 5 L23 0 L40 0 L33 40 L23 40 L20 35 L17 40 L0 40 Z',
  vault: 'M9 2 L16 2 L16 0 L24 0 L24 2 L31 2 L38 9 L38 16 L40 16 L40 24 L38 24 L38 31 L31 38 L24 38 L24 40 L16 40 L16 38 L9 38 L2 31 L2 24 L0 24 L0 16 L2 16 L2 9 Z',
  pagoda: 'M0 2 Q7 6 20 0 Q33 6 40 2 L35 11 L35 33 L40 40 L0 40 L5 33 L5 11 Z',
  rocket: 'M0 38 L4 23 L8 20 L8 10 L20 0 L32 10 L32 20 L36 23 L40 38 L29 33 L27 40 L13 40 L11 33 Z'
};
type Die = keyof typeof dies;
function stamp(die: Die, w: number, h: number) {
  return dies[die].replace(/(-?\d+) (-?\d+)/g, (_, x, y) => {
    const n = Number(x);
    const scale = Math.min(w, h) / 40;
    const extra = w - scale * 40;
    const dx = n < 16 ? 0 : n > 24 ? extra : extra * (n - 16) / 8;
    return (n * scale + dx).toFixed(2) + ' ' + (Number(y) * h / 40).toFixed(2);
  });
}

type Profile = Die | 'paper' | 'chamfer' | 'ink' | 'square' | 'cut' | 'arch' | 'dish' | 'circle' |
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
  kbd_ticket: build('ticket','folio','center','print',0,0,1,'#e65c42','#178888','票根旅行'),
  kbd_origami: build('origami','draft','center','notches',4,-1,0,'#fd8259','#399dba','千纸折角'),
  kbd_metro: build('metro','rail','mono','dots',0,0,0,'#01b995','#f7aa21','地铁换乘'),
  kbd_comic: build('comic','arcade','stencil','print',3,-2,1,'#ec3a56','#ffc641','爆格漫画'),
  kbd_stamp: build('stamp','folio','type','inset',0,0,0,'#3289ce','#f76960','海岛邮局'),
  kbd_astrolabe: build('astrolabe','bevel','mono','ring',8,0,1,'#aa8bff','#49dee4','子午星图'),
  kbd_toast: build('toast','wave','center','sugar',12,1,0,'#f8ae43','#e67944','黄油吐司'),
  kbd_jellycat: build('jellycat','flange','center','glaze',8,0,.5,'#f68cae','#76ccca','猫咪果冻'),
  kbd_shell: build('shell','wave','type','ridge',18,-2,.6,'#18bec9','#fe91aa','海扇珍珠贝'),
  kbd_flask: build('flask','slab','center','glass',10,0,.7,'#32ccaa','#518ee4','极地实验室'),
  kbd_lantern: build('lantern','rail','type','light',15,0,1,'#ff8e39','#e94e53','上元灯会'),
  kbd_floating: build('floating','aero','stencil','facet',23,-3,.3,'#53dcd2','#bd93ff','浮空群岛'),
  kbd_cassette: build('cassette','chassis','front','rail',14,0,0,'#ee8544','#7ac5d0','录音带甲板'),
  kbd_shogi: build('shogi','folio','type','inset',16,0,.4,'#d09c53','#cb4f3b','将棋工房'),
  kbd_camera: build('camera','bevel','mono','notches',13,0,-.3,'#f7404e','#3ca79a','旁轴取景器'),
  kbd_buckle: build('buckle','chassis','stencil','reed',19,2,.2,'#eca335','#739e76','越野背带'),
  kbd_piston: build('piston','rail','front','reed',21,-2,-.4,'#fb632f','#78bbdd','直列引擎'),
  kbd_fortress: build('fortress','arcade','center','ridge',17,0,.7,'#e4b460','#b088cf','发条城堡'),
  kbd_envelope: build('envelope','folio','mono','paper',1,0,1,'#438ace','#e85756','航空信笺'),
  kbd_bandage: build('bandage','slab','center','dots',5,-1,1.6,'#fa9279','#5fc8b0','急救贴'),
  kbd_pebble: build('pebble','wave','center','glaze',6,2,1,'#48b7c7','#9cba79','潮间卵石'),
  kbd_bowtie: build('bowtie','aero','type','light',8,-1,1.2,'#db6bb5','#8578f0','蝴蝶结'),
  kbd_visor: build('visor','flange','mono','pulse',13,-2,1.6,'#28b4fb','#e379ab','飞行目镜'),
  kbd_stingray: build('stingray','aero','center','prism',17,3,1.1,'#1fe6d0','#507aff','深海蝠鲼'),
  kbd_washer: build('washer','bevel','mono','ring',18,0,1,'#fd803c','#778eab','六角螺帽'),
  kbd_viaduct: build('viaduct','rail','corner','rail',15,0,0,'#e29c44','#627ccf','铁路高架'),
  kbd_razor: build('razor','slab','stencil','pulse',21,-3,.5,'#5ec8ed','#fd6b49','剃刀锋线'),
  kbd_vault: build('vault','chassis','center','inset',16,0,.4,'#efb544','#41c7ab','金库密码盘'),
  kbd_pagoda: build('pagoda','wave','type','ridge',18,0,.7,'#e24f39','#efc162','飞檐斗拱'),
  kbd_rocket: build('rocket','aero','front','light',24,2,1,'#4acfeb','#ff8a37','深空推进器'),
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
    default: return stamp(profile, w, h);
  }
}
