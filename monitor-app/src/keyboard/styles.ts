import { boards as workshopBoards } from '../atelier';
import type { ItemRarity, KeyboardStyleFamily, KeyboardStyleId } from '../types';

export interface KeyboardPalette {
  caseWall: [string, string, string];
  caseDeck: [string, string, string];
  plate: [string, string];
  skirt: [string, string, string, string];
  face: [string, string, string, string];
  modSkirt: [string, string, string, string];
  modFace: [string, string, string, string];
  accentEsc?: string;
  accentEnter?: string;
  legend: string;
  modLegend: string;
  trim: string;
  glow: string;
  keyBorder: string;
}

export interface KeyboardStyleSpec {
  id: KeyboardStyleId;
  family: KeyboardStyleFamily;
  name: string;
  tagline: string;
  rarity: ItemRarity;
  costCoins: number;
  pressTravelPx: number;
  keyGapDelta: number;
  keyRadius: number;
  skirtDepthPx: number;
  caseRadius: number;
  caseStrokeWidth: number;
  surfaceFx: 'none' | 'grid' | 'ink' | 'pixel' | 'neon' | 'bauhaus' | 'pudding' | 'clay' | 'holo' | 'gasket' | 'acrylic' | 'rgb' | 'brass' | 'chiclet' | 'silicone' | 'brushed' | 'anodized' | 'side-led' | 'cnc-gold';
  backlight: 'none' | 'white' | 'teal' | 'amber' | 'rgb' | 'rose' | 'gold';
  swatch: string;
  light: KeyboardPalette;
  dark: KeyboardPalette;
}

export const KEYBOARD_FAMILY_META: Record<
  KeyboardStyleFamily,
  { label: string; shortLabel: string; desc: string }
> = {
  '2d': { label: '2D 平面矢量', shortLabel: '2D', desc: '极简零厚重投影、清晰几何轮廓与设计感线稿' },
  '3d': { label: '3D 立体透视', shortLabel: '3D', desc: '高立体键帽裙边、细腻光影折射与sculpted手感' },
  mechanical: { label: '机械键盘', shortLabel: '机械', desc: 'PBT 阶梯键帽、Gasket 定位板与长键程回弹' },
  membrane: { label: '薄膜键盘', shortLabel: '薄膜', desc: '超薄剪刀脚/巧克力圆角低键程与轻柔静音观感' },
  aluminum: { label: '铝合金键盘', shortLabel: '铝合金', desc: 'CNC 阳极氧化/拉丝厚框、精密倒角与黄铜配重' }
};

export const KEYBOARD_FAMILY_ORDER: readonly KeyboardStyleFamily[] = [
  '2d',
  '3d',
  'mechanical',
  'membrane',
  'aluminum'
];

function makeStyle(
  id: KeyboardStyleId,
  family: KeyboardStyleFamily,
  name: string,
  tagline: string,
  rarity: ItemRarity,
  costCoins: number,
  surfaceFx: KeyboardStyleSpec['surfaceFx'],
  backlight: KeyboardStyleSpec['backlight'],
  swatch: string,
  light: KeyboardPalette,
  dark: KeyboardPalette,
  overrides?: Partial<Pick<KeyboardStyleSpec, 'pressTravelPx' | 'keyGapDelta' | 'keyRadius' | 'skirtDepthPx' | 'caseRadius' | 'caseStrokeWidth'>>
): KeyboardStyleSpec {
  const defaults = {
    '2d': { pressTravelPx: 1.2, keyGapDelta: 0.6, keyRadius: 4, skirtDepthPx: 0, caseRadius: 10, caseStrokeWidth: 1.8 },
    '3d': { pressTravelPx: 4.4, keyGapDelta: 0, keyRadius: 7, skirtDepthPx: 7, caseRadius: 18, caseStrokeWidth: 1.2 },
    mechanical: { pressTravelPx: 4.0, keyGapDelta: -0.4, keyRadius: 5, skirtDepthPx: 6, caseRadius: 14, caseStrokeWidth: 1.4 },
    membrane: { pressTravelPx: 1.6, keyGapDelta: 1.8, keyRadius: 6, skirtDepthPx: 2, caseRadius: 16, caseStrokeWidth: 1.0 },
    aluminum: { pressTravelPx: 3.8, keyGapDelta: 0, keyRadius: 5, skirtDepthPx: 5.5, caseRadius: 12, caseStrokeWidth: 2.0 }
  }[family];
  return {
    id,
    family,
    name,
    tagline,
    rarity,
    costCoins,
    surfaceFx,
    backlight,
    swatch,
    light,
    dark,
    ...defaults,
    ...overrides
  };
}

// Mix each board's pigments with paper or graphite while keeping the
// legends at full contrast. Highlight, face and skirt get independent stops.
function workshopPalette(a: string, b: string, dark: boolean): KeyboardPalette {
  const tint = (hex: string, value: number, amount: number) => {
    const rgb = [1, 3, 5].map(i => Math.round(parseInt(hex.slice(i, i + 2), 16) * amount + value * (1 - amount)));
    return 'rgb(' + rgb.join(',') + ')';
  };
  const stops = (color: string, base: number, ratio: number): KeyboardPalette['face'] =>
    [tint(color,base+12,ratio), tint(color,base,ratio), tint(color,base-6,ratio), tint(color,base-16,ratio)];
  const deck = dark ? 18 : 203;
  return {
    caseWall:[tint(b,deck,.4),tint(a,deck,.38),tint(b,deck-16,.34)],
    caseDeck:[tint(a,deck,.36),tint(a,deck-12,.25),tint(b,deck-16,.38)],
    plate:[tint(b,dark?9:105,.14),tint(a,dark?6:132,.22)],
    skirt:stops(a,dark?23:165,.28), modSkirt:stops(b,dark?22:140,.34),
    face:stops(a,dark?34:242,dark?.16:.11), modFace:stops(b,dark?27:234,dark?.26:.32),
    legend:dark?'#fffefa':'#131c29', modLegend:dark?'#fffdfa':'#102035',
    trim:a, glow:b, keyBorder:tint(a,dark?90:62,.36)
  };
}

export const KEYBOARD_STYLES: readonly KeyboardStyleSpec[] = [
  // ==================== 1. 2D 平面矢量 (6) ====================
  makeStyle(
    'kbd_2d_paper', '2d', '纸感平面 · 素白', '极简无阴影线稿键帽，如绘于素白稿纸之上', 'common', 0, 'none', 'none',
    'linear-gradient(135deg,#f8fafc,#cbd5e1)',
    { caseWall: ['#f1f5f9','#f8fafc','#e2e8f0'], caseDeck: ['#ffffff','#f8fafc','#f1f5f9'], plate: ['#e2e8f0','#f1f5f9'], skirt: ['#e2e8f0','#e2e8f0','#cbd5e1','#cbd5e1'], face: ['#ffffff','#ffffff','#f8fafc','#f8fafc'], modSkirt: ['#cbd5e1','#cbd5e1','#94a3b8','#94a3b8'], modFace: ['#f1f5f9','#f1f5f9','#e2e8f0','#e2e8f0'], legend: '#1e293b', modLegend: '#475569', trim: '#94a3b8', glow: 'transparent', keyBorder: '#94a3b8' },
    { caseWall: ['#181c24','#1e2430','#12161e'], caseDeck: ['#1e2430','#1a202b','#151922'], plate: ['#11151d','#161b24'], skirt: ['#28303e','#28303e','#1f2632','#1f2632'], face: ['#232a36','#232a36','#1f2530','#1f2530'], modSkirt: ['#1b212b','#1b212b','#141922','#141922'], modFace: ['#181d27','#181d27','#151a22','#151a22'], legend: '#e2e8f0', modLegend: '#94a3b8', trim: '#475569', glow: 'transparent', keyBorder: '#475569' }
  ),
  makeStyle(
    'kbd_2d_blueprint', '2d', '工程蓝图', '制图青蓝细线与坐标刻度底纹，理工浪漫', 'common', 180, 'grid', 'none',
    'linear-gradient(135deg,#0c4a6e,#38bdf8)',
    { caseWall: ['#0369a1','#0284c7','#075985'], caseDeck: ['#0c4a6e','#0b4264','#082f49'], plate: ['#082f49','#0c4a6e'], skirt: ['#075985','#075985','#0369a1','#0369a1'], face: ['#0d5278','#0c4a6e','#0a3f5e','#0a3f5e'], modSkirt: ['#083754','#083754','#062a42','#062a42'], modFace: ['#093d5d','#083754','#072d46','#072d46'], legend: '#e0f2fe', modLegend: '#7dd3fc', trim: '#38bdf8', glow: 'rgba(56,189,248,0.28)', keyBorder: '#7dd3fc' },
    { caseWall: ['#082f49','#0c4a6e','#051f33'], caseDeck: ['#06243a','#051e30','#041827'], plate: ['#031524','#06243a'], skirt: ['#0c4a6e','#0c4a6e','#075985','#075985'], face: ['#082f49','#072a42','#062338','#062338'], modSkirt: ['#062338','#062338','#041827','#041827'], modFace: ['#062033','#051c2d','#041624','#041624'], legend: '#bae6fd', modLegend: '#38bdf8', trim: '#38bdf8', glow: 'rgba(56,189,248,0.34)', keyBorder: '#38bdf8' }
  ),
  makeStyle(
    'kbd_2d_mono_ink', '2d', '墨线速写', '粗描边黑白漫画平涂风格，轮廓锐利分明', 'common', 260, 'ink', 'none',
    'linear-gradient(135deg,#0f172a,#f8fafc)',
    { caseWall: ['#0f172a','#1e293b','#0f172a'], caseDeck: ['#ffffff','#fefefe','#f8fafc'], plate: ['#e2e8f0','#f8fafc'], skirt: ['#0f172a','#0f172a','#0f172a','#0f172a'], face: ['#ffffff','#ffffff','#fafafa','#fafafa'], modSkirt: ['#0f172a','#0f172a','#0f172a','#0f172a'], modFace: ['#e2e8f0','#e2e8f0','#cbd5e1','#cbd5e1'], accentEsc: '#0f172a', legend: '#0f172a', modLegend: '#0f172a', trim: '#0f172a', glow: 'transparent', keyBorder: '#0f172a' },
    { caseWall: ['#f8fafc','#e2e8f0','#f8fafc'], caseDeck: ['#0a0a0c','#111114','#09090b'], plate: ['#18181b','#0f0f12'], skirt: ['#f8fafc','#f8fafc','#cbd5e1','#cbd5e1'], face: ['#111114','#111114','#18181b','#18181b'], modSkirt: ['#e2e8f0','#e2e8f0','#94a3b8','#94a3b8'], modFace: ['#27272a','#27272a','#1f1f23','#1f1f23'], legend: '#fafafa', modLegend: '#e4e4e7', trim: '#fafafa', glow: 'transparent', keyBorder: '#e4e4e7' },
    { caseStrokeWidth: 2.6, keyRadius: 2 }
  ),
  makeStyle(
    'kbd_2d_retro_ui', '2d', '复古像素板', '经典 90 年代灰白直角立体窗框像素风', 'rare', 480, 'pixel', 'none',
    'linear-gradient(135deg,#008080,#c0c0c0)',
    { caseWall: ['#808080','#c0c0c0','#404040'], caseDeck: ['#c0c0c0','#d4d0c8','#b8b4ac'], plate: ['#9e9a92','#b8b4ac'], skirt: ['#808080','#808080','#404040','#404040'], face: ['#dfdfdf','#d4d0c8','#cfcbc3','#c0c0c0'], modSkirt: ['#6e6e6e','#6e6e6e','#3b3b3b','#3b3b3b'], modFace: ['#b8b4ac','#b0aca4','#a8a49c','#9e9a92'], accentEsc: '#008080', legend: '#000000', modLegend: '#000080', trim: '#008080', glow: 'transparent', keyBorder: '#ffffff' },
    { caseWall: ['#3b3b3b','#525252','#1f1f1f'], caseDeck: ['#2b2d30','#26282b','#1e2022'], plate: ['#17181a','#1f2124'], skirt: ['#525252','#525252','#1f1f1f','#1f1f1f'], face: ['#383a3e','#323438','#2c2e32','#26282b'], modSkirt: ['#404040','#404040','#1a1a1a','#1a1a1a'], modFace: ['#282a2e','#242629','#202225','#1c1e20'], accentEsc: '#00a3a3', legend: '#f4f4f5', modLegend: '#5eead4', trim: '#14b8a6', glow: 'transparent', keyBorder: '#71717a' },
    { keyRadius: 0, caseRadius: 2 }
  ),
  makeStyle(
    'kbd_2d_neon_wire', '2d', '霓虹线框', '纯暗矢量底色搭配青粉双色发光轮廓', 'epic', 880, 'neon', 'rgb',
    'linear-gradient(135deg,#090518,#22d3ee,#ec4899)',
    { caseWall: ['#1e1b4b','#312e81','#0f172a'], caseDeck: ['#0f172a','#1e1b4b','#0b0f1f'], plate: ['#050814','#0f172a'], skirt: ['#22d3ee','#22d3ee','#ec4899','#ec4899'], face: ['#0f172a','#131b35','#17153b','#11162c'], modSkirt: ['#ec4899','#ec4899','#a855f7','#a855f7'], modFace: ['#1e1038','#190e2f','#140b26','#140b26'], legend: '#67e8f9', modLegend: '#f472b6', trim: '#22d3ee', glow: 'rgba(34,211,238,0.45)', keyBorder: '#22d3ee' },
    { caseWall: ['#0f0a24','#1e1040','#090616'], caseDeck: ['#080614','#0c0920','#070511'], plate: ['#04030b','#080614'], skirt: ['#22d3ee','#22d3ee','#ec4899','#ec4899'], face: ['#0c0a1f','#0f0c26','#120d2e','#0a0819'], modSkirt: ['#ec4899','#ec4899','#8b5cf6','#8b5cf6'], modFace: ['#190b2e','#150927','#110720','#110720'], legend: '#a5f3fc', modLegend: '#f9a8d4', trim: '#ec4899', glow: 'rgba(236,72,153,0.42)', keyBorder: '#22d3ee' }
  ),
  makeStyle(
    'kbd_2d_bauhaus', '2d', '包豪斯构成', '红黄蓝几何色块艺术分区，极具设计收藏感', 'legendary', 1600, 'bauhaus', 'none',
    'linear-gradient(135deg,#dc2626,#eab308,#2563eb)',
    { caseWall: ['#18181b','#27272a','#09090b'], caseDeck: ['#faf5eb','#f5efe2','#ede5d4'], plate: ['#e3dac6','#ede5d4'], skirt: ['#18181b','#18181b','#18181b','#18181b'], face: ['#ffffff','#fcfaf5','#f7f2e8','#f0e9da'], modSkirt: ['#18181b','#18181b','#18181b','#18181b'], modFace: ['#2563eb','#1d4ed8','#1e40af','#1e3a8a'], accentEsc: '#dc2626', accentEnter: '#eab308', legend: '#18181b', modLegend: '#ffffff', trim: '#dc2626', glow: 'rgba(234,179,8,0.22)', keyBorder: '#18181b' },
    { caseWall: ['#09090b','#18181b','#000000'], caseDeck: ['#1c1917','#171412','#12100f'], plate: ['#0c0a09','#171412'], skirt: ['#f5efe2','#e7dfd0','#d6cbb6','#c2b6a0'], face: ['#292524','#24201f','#1f1c1b','#1a1817'], modSkirt: ['#2563eb','#1d4ed8','#1e40af','#1e3a8a'], modFace: ['#2563eb','#1d4ed8','#1e40af','#1e3a8a'], accentEsc: '#ef4444', accentEnter: '#facc15', legend: '#faf5eb', modLegend: '#ffffff', trim: '#eab308', glow: 'rgba(239,68,68,0.25)', keyBorder: '#e7dfd0' },
    { keyRadius: 1, caseStrokeWidth: 2.2 }
  ),

  // ==================== 2. 3D 立体透视 (6) ====================
  makeStyle(
    'kbd_3d_studio', '3d', '经典立体 · 工作室', 'StealthType 标志性 3D 雕刻 PBT 键帽与铝合金壳体', 'common', 0, 'none', 'none',
    'linear-gradient(135deg,#e2e8f0,#94a3b8)',
    { caseWall: ['#dfe3eb','#c9cfda','#aeb6c6'], caseDeck: ['#f5f7fa','#ebedf2','#dfe3eb'], plate: ['#cfd4de','#dfe3eb'], skirt: ['#dce0e8','#cbd1dc','#b7bfcd','#a6afbf'], face: ['#ffffff','#fafbfc','#f2f4f8','#e7ebf2'], modSkirt: ['#cbd2de','#bac2d1','#a7b1c2','#95a0b3'], modFace: ['#eef1f6','#e4e8f0','#d9dfe9','#ced6e2'], legend: '#1e293b', modLegend: '#475569', trim: '#cbd5e1', glow: 'transparent', keyBorder: '#cbd5e1' },
    { caseWall: ['#272b36','#1d2029','#13161d'], caseDeck: ['#232732','#1c2029','#161922'], plate: ['#12141b','#181b23'], skirt: ['#343947','#2b303c','#212530','#191c25'], face: ['#2f3442','#282c38','#222630','#1c1f28'], modSkirt: ['#282c38','#20242e','#191c24','#13151c'], modFace: ['#232732','#1d212b','#181b24','#14161e'], legend: '#f1f5f9', modLegend: '#94a3b8', trim: '#3f4556', glow: 'transparent', keyBorder: '#3b4150' }
  ),
  makeStyle(
    'kbd_3d_ceramic', '3d', '温润陶瓷白', '高光釉面厚壁弧面键帽，温润如白瓷器皿', 'common', 240, 'clay', 'white',
    'linear-gradient(135deg,#ffffff,#e7e5e4)',
    { caseWall: ['#f5f5f4','#e7e5e4','#d6d3d1'], caseDeck: ['#fafaf9','#f5f5f4','#ecebe8'], plate: ['#e7e5e4','#f5f5f4'], skirt: ['#f5f5f4','#e7e5e4','#d6d3d1','#c4bfbc'], face: ['#ffffff','#fefefe','#fafaf9','#f1f0ee'], modSkirt: ['#e7e5e4','#d6d3d1','#c7c2be','#b3ada8'], modFace: ['#f5f5f4','#eceae7','#e2dfdb','#d6d3d1'], legend: '#292524', modLegend: '#57534e', trim: '#d6d3d1', glow: 'rgba(255,255,255,0.65)', keyBorder: '#e7e5e4' },
    { caseWall: ['#44403c','#292524','#1c1917'], caseDeck: ['#2e2a27','#262220','#1c1917'], plate: ['#181614','#211e1c'], skirt: ['#d6d3d1','#b5b0ab','#8c8680','#69635d'], face: ['#fafaf9','#f0eeeb','#e2dfdb','#d6d3d1'], modSkirt: ['#a8a29e','#8a847e','#69635d','#504b46'], modFace: ['#e7e5e4','#d6d3d1','#c5c0bb','#b5b0ab'], legend: '#1c1917', modLegend: '#44403c', trim: '#a8a29e', glow: 'rgba(255,255,255,0.2)', keyBorder: '#e7e5e4' },
    { keyRadius: 9 }
  ),
  makeStyle(
    'kbd_3d_pudding', '3d', '冰晶布丁键', '上层哑光、下层半透裙边渐变，光感通透', 'rare', 450, 'pudding', 'teal',
    'linear-gradient(135deg,#0f172a,#e0f2fe,#2dd4bf)',
    { caseWall: ['#cbd5e1','#94a3b8','#64748b'], caseDeck: ['#f1f5f9','#e2e8f0','#cbd5e1'], plate: ['#bae6fd','#e0f2fe'], skirt: ['#e0f2fe','#bae6fd','#7dd3fc','#2dd4bf'], face: ['#ffffff','#f8fafc','#f1f5f9','#e2e8f0'], modSkirt: ['#ddd6fe','#c4b5fd','#93c5fd','#38bdf8'], modFace: ['#f8fafc','#eef2ff','#e0e7ff','#c7d2fe'], legend: '#0f172a', modLegend: '#0f766e', trim: '#38bdf8', glow: 'rgba(45,212,191,0.45)', keyBorder: '#bae6fd' },
    { caseWall: ['#1e293b','#0f172a','#020617'], caseDeck: ['#0f172a','#111827','#090d16'], plate: ['#0e7490','#155e75'], skirt: ['#cffafe','#67e8f9','#22d3ee','#0ea5e9'], face: ['#1e293b','#172033','#0f172a','#0b1120'], modSkirt: ['#f5d0fe','#c084fc','#67e8f9','#2dd4bf'], modFace: ['#172033','#111827','#0c1220','#080d18'], legend: '#e0f2fe', modLegend: '#67e8f9', trim: '#22d3ee', glow: 'rgba(34,211,238,0.52)', keyBorder: '#67e8f9' }
  ),
  makeStyle(
    'kbd_3d_clay', '3d', '软萌粘土风', '圆润膨化莫兰迪糖霜色块与柔和立体投影', 'rare', 620, 'clay', 'rose',
    'linear-gradient(135deg,#fda4af,#fde68a,#bfdbfe)',
    { caseWall: ['#f3e8df','#e4d4c8','#d4bfb0'], caseDeck: ['#fdf8f4','#f7eee7','#efe2d7'], plate: ['#e7d8cc','#efe2d7'], skirt: ['#f4dcd6','#e7c6be','#d8afa5','#c8998d'], face: ['#fffaf7','#fff3ee','#fceae2','#f6dfd4'], modSkirt: ['#cfe1ea','#b4cdd9','#9ab8c7','#83a5b6'], modFace: ['#eff7fa','#e3eff4','#d7e7ee','#cbdfe8'], accentEsc: '#fb7185', accentEnter: '#fcd34d', legend: '#4a3d38', modLegend: '#35505e', trim: '#f4c7bc', glow: 'rgba(251,113,133,0.2)', keyBorder: '#f6e1d7' },
    { caseWall: ['#3d3538','#2e272a','#211c1e'], caseDeck: ['#2a2427','#231e20','#1c181a'], plate: ['#181416','#221c1f'], skirt: ['#6d545c','#5a444b','#48363c','#382a2f'], face: ['#4e3f45','#44373c','#3b3034','#33292d'], modSkirt: ['#4a6270','#3c515d','#2f404a','#25333b'], modFace: ['#3c505c','#344650','#2c3c45','#25323a'], accentEsc: '#fb7185', accentEnter: '#f59e0b', legend: '#fef2f2', modLegend: '#e0f2fe', trim: '#fda4af', glow: 'rgba(253,164,175,0.26)', keyBorder: '#6e5860' },
    { keyRadius: 11, skirtDepthPx: 8 }
  ),
  makeStyle(
    'kbd_3d_obsidian', '3d', '曜石浮雕', '深灰立体倒角键帽配合琥珀金侧壁反光', 'epic', 1100, 'cnc-gold', 'amber',
    'linear-gradient(135deg,#0f172a,#334155,#d97706)',
    { caseWall: ['#334155','#1e293b','#0f172a'], caseDeck: ['#1e293b','#161e2e','#0f172a'], plate: ['#b45309','#d97706'], skirt: ['#475569','#334155','#1e293b','#0f172a'], face: ['#334155','#293548','#1e293b','#172033'], modSkirt: ['#92400e','#78350f','#451a03','#1e293b'], modFace: ['#1e293b','#172033','#111827','#0b101c'], accentEsc: '#f59e0b', legend: '#fef3c7', modLegend: '#fbbf24', trim: '#f59e0b', glow: 'rgba(245,158,11,0.34)', keyBorder: '#d97706' },
    { caseWall: ['#27272a','#18181b','#09090b'], caseDeck: ['#18181b','#121215','#09090b'], plate: ['#b45309','#78350f'], skirt: ['#52525b','#3f3f46','#27272a','#18181b'], face: ['#27272a','#202023','#18181b','#121215'], modSkirt: ['#b45309','#92400e','#451a03','#18181b'], modFace: ['#18181b','#141417','#0f0f12','#0a0a0c'], accentEsc: '#fbbf24', legend: '#fde68a', modLegend: '#f59e0b', trim: '#fbbf24', glow: 'rgba(251,191,36,0.42)', keyBorder: '#b45309' }
  ),
  makeStyle(
    'kbd_3d_holo_prism', '3d', '全息棱镜立方', '多面折射虹彩立体键帽搭配悬浮底光', 'legendary', 2200, 'holo', 'rgb',
    'linear-gradient(135deg,#38bdf8,#a855f7,#f472b6,#fde047)',
    { caseWall: ['#c4b5fd','#93c5fd','#67e8f9'], caseDeck: ['#eef2ff','#e0f2fe','#fae8ff'], plate: ['#c084fc','#38bdf8'], skirt: ['#38bdf8','#a855f7','#f472b6','#fbbf24'], face: ['#ffffff','#f5f3ff','#ecfeff','#fdf2f8'], modSkirt: ['#a855f7','#6366f1','#0ea5e9','#14b8a6'], modFace: ['#f5f3ff','#e0e7ff','#cffafe','#fae8ff'], legend: '#1e1b4b', modLegend: '#6d28d9', trim: '#a855f7', glow: 'rgba(168,85,247,0.42)', keyBorder: '#c084fc' },
    { caseWall: ['#312e81','#1e1b4b','#0f172a'], caseDeck: ['#140d2b','#0c1229','#1b0c2e'], plate: ['#4c1d95','#0e7490'], skirt: ['#38bdf8','#a855f7','#ec4899','#fbbf24'], face: ['#1e1b4b','#1b2548','#2a164a','#141936'], modSkirt: ['#f472b6','#8b5cf6','#22d3ee','#34d399'], modFace: ['#2e1065','#1e1b4b','#164e63','#1e1b4b'], legend: '#f5f3ff', modLegend: '#67e8f9', trim: '#ec4899', glow: 'rgba(236,72,153,0.5)', keyBorder: '#a855f7' },
    { skirtDepthPx: 8.5, pressTravelPx: 5.0 }
  ),

  // ==================== 3. 机械键盘 (6) ====================
  makeStyle(
    'kbd_mech_classic', 'mechanical', '经典灰白 60%', '传统 PBT 灰白双色阶梯键帽搭配亮橙 Esc', 'common', 0, 'none', 'none',
    'linear-gradient(135deg,#f8fafc,#94a3b8,#ea580c)',
    { caseWall: ['#cbd5e1','#b1bcc9','#94a3b8'], caseDeck: ['#e2e8f0','#d5dce6','#c4ceda'], plate: ['#94a3b8','#adb8c6'], skirt: ['#d6d3d1','#c2bdb8','#aba59f','#928c86'], face: ['#fafaf9','#f4f3f1','#eae7e2','#dedad4'], modSkirt: ['#a8a29e','#918b86','#78716c','#625c57'], modFace: ['#d6d3d1','#cac6c2','#bdb8b3','#afaaa4'], accentEsc: '#ea580c', accentEnter: '#ea580c', legend: '#1c1917', modLegend: '#292524', trim: '#ea580c', glow: 'transparent', keyBorder: '#b8b2ac' },
    { caseWall: ['#3f3f46','#27272a','#18181b'], caseDeck: ['#2a2a2e','#222226','#1a1a1d'], plate: ['#141417','#1d1d21'], skirt: ['#52525b','#424249','#323238','#25252a'], face: ['#3f3f46','#36363c','#2e2e33','#27272b'], modSkirt: ['#323238','#27272c','#1e1e22','#161619'], modFace: ['#27272a','#212124','#1b1b1e','#161618'], accentEsc: '#f97316', accentEnter: '#f97316', legend: '#f4f4f5', modLegend: '#d4d4d8', trim: '#f97316', glow: 'transparent', keyBorder: '#52525b' }
  ),
  makeStyle(
    'kbd_mech_gasket_tea', 'mechanical', '抹茶 Gasket', '奶白与抹茶绿撞色高框体，内陷定位板层次丰富', 'common', 280, 'gasket', 'none',
    'linear-gradient(135deg,#ecfdf5,#6b8f71,#365314)',
    { caseWall: ['#6b8f71','#56775c','#3f5944'], caseDeck: ['#7ea084','#6b8f71','#5a7b60'], plate: ['#365314','#4d7c0f'], skirt: ['#dfe6d8','#ccd6c3','#b5c4a8','#9eb08f'], face: ['#fbfcf8','#f3f6ee','#e8efe0','#dbe6cf'], modSkirt: ['#6b8f71','#57795d','#46644c','#364e3b'], modFace: ['#7fa385','#6b8f71','#5a7c60','#4c6b52'], accentEsc: '#4d7c0f', legend: '#1f2d21', modLegend: '#f7fee7', trim: '#bef264', glow: 'transparent', keyBorder: '#a3b899' },
    { caseWall: ['#364c3a','#263629','#19241b'], caseDeck: ['#243327','#1d2a20','#162018'], plate: ['#101812','#18241b'], skirt: ['#4b6550','#3b513f','#2d3f31','#223025'], face: ['#354738','#2c3c2f','#253328','#1f2a21'], modSkirt: ['#2b3b2e','#212e24','#18221b','#121a14'], modFace: ['#233126','#1c281f','#162018','#111913'], accentEsc: '#84cc16', legend: '#ecfccb', modLegend: '#a3e635', trim: '#84cc16', glow: 'rgba(132,204,22,0.18)', keyBorder: '#4b6550' }
  ),
  makeStyle(
    'kbd_mech_retro_9009', 'mechanical', '复古米灰 9009', '经典热升华复古米灰与红绿点缀功能键', 'rare', 520, 'gasket', 'none',
    'linear-gradient(135deg,#e7dfd3,#d97777,#7ea18a)',
    { caseWall: ['#d0c5b6','#bfb3a3','#a69a8a'], caseDeck: ['#e8dfd3','#ddd3c5','#d0c5b6'], plate: ['#b0a493','#c4b8a8'], skirt: ['#dfd8cc','#cec6b8','#b8b0a2','#a29a8c'], face: ['#f7f3eb','#efe9de','#e6dfd2','#dbd3c5'], modSkirt: ['#b9b0a1','#a59b8d','#8f8578','#7b7166'], modFace: ['#d2c9ba','#c6bcae','#bab0a1','#aea495'], accentEsc: '#cf6d6d', accentEnter: '#6b947b', legend: '#3a352f', modLegend: '#474038', trim: '#cf6d6d', glow: 'transparent', keyBorder: '#b8b0a2' },
    { caseWall: ['#524c44','#3d3832','#2a2622'], caseDeck: ['#36312c','#2e2a25','#26221e'], plate: ['#1f1c18','#2a2622'], skirt: ['#c7beb0','#b0a697','#968c7e','#7d7467'], face: ['#ede7dc','#e2dbce','#d6cebf','#c9c0b0'], modSkirt: ['#8c8376','#786f63','#635c51','#504940'], modFace: ['#aba193','#9d9385','#8f8578','#82786b'], accentEsc: '#e07a7a', accentEnter: '#7ab08f', legend: '#292521', modLegend: '#26221e', trim: '#7ab08f', glow: 'transparent', keyBorder: '#968c7e' }
  ),
  makeStyle(
    'kbd_mech_clear_pc', 'mechanical', '全透亚克力 PC', '半透磨砂 PC 壳体搭配柔和冰青底灯透光', 'epic', 920, 'acrylic', 'teal',
    'linear-gradient(135deg,#e2e8f0,#cffafe,#06b6d4)',
    { caseWall: ['#cffafe','#e2e8f0','#bae6fd'], caseDeck: ['rgba(240,249,255,0.86)','rgba(224,242,254,0.8)','rgba(207,250,254,0.86)'], plate: ['#a5f3fc','#e0f2fe'], skirt: ['#e0f2fe','#bae6fd','#7dd3fc','#67e8f9'], face: ['#ffffff','#f0f9ff','#e0f2fe','#cffafe'], modSkirt: ['#cbd5e1','#94a3b8','#7dd3fc','#38bdf8'], modFace: ['#f8fafc','#e0f2fe','#dbeafe','#bae6fd'], legend: '#0c4a6e', modLegend: '#0369a1', trim: '#06b6d4', glow: 'rgba(6,182,212,0.42)', keyBorder: '#7dd3fc' },
    { caseWall: ['#164e63','#0e7490','#083344'], caseDeck: ['rgba(8,51,68,0.88)','rgba(14,74,99,0.75)','rgba(8,47,73,0.9)'], plate: ['#06b6d4','#0891b2'], skirt: ['#67e8f9','#22d3ee','#0891b2','#164e63'], face: ['#164e63','#113d4f','#0c2d3b','#09222d'], modSkirt: ['#38bdf8','#0284c7','#0369a1','#082f49'], modFace: ['#0f3448','#0b2938','#081e29','#061720'], legend: '#ecfeff', modLegend: '#67e8f9', trim: '#22d3ee', glow: 'rgba(34,211,238,0.52)', keyBorder: '#22d3ee' }
  ),
  makeStyle(
    'kbd_mech_cyber_rgb', 'mechanical', '赛博侧刻 RGB', '黑曜键帽搭配侧刻字符与流光缝隙灯效', 'epic', 1280, 'rgb', 'rgb',
    'linear-gradient(135deg,#09090b,#22d3ee,#a855f7,#f43f5e)',
    { caseWall: ['#27272a','#18181b','#09090b'], caseDeck: ['#18181b','#141418','#0d0d11'], plate: ['#09090b','#18181b'], skirt: ['#22d3ee','#a855f7','#f43f5e','#3b82f6'], face: ['#27272a','#202024','#18181b','#121215'], modSkirt: ['#ec4899','#8b5cf6','#06b6d4','#10b981'], modFace: ['#18181b','#141417','#101013','#0b0b0d'], legend: '#f8fafc', modLegend: '#67e8f9', trim: '#a855f7', glow: 'rgba(168,85,247,0.48)', keyBorder: '#6366f1' },
    { caseWall: ['#18181b','#09090b','#000000'], caseDeck: ['#0c0c0f','#09090c','#050507'], plate: ['#050507','#0c0c10'], skirt: ['#22d3ee','#c084fc','#fb7185','#38bdf8'], face: ['#1f1f24','#19191e','#131317','#0d0d10'], modSkirt: ['#f472b6','#a855f7','#22d3ee','#34d399'], modFace: ['#141418','#101014','#0b0b0e','#070709'], legend: '#f8fafc', modLegend: '#f472b6', trim: '#22d3ee', glow: 'rgba(34,211,238,0.52)', keyBorder: '#8b5cf6' }
  ),
  makeStyle(
    'kbd_mech_brass_relic', 'mechanical', '铜定位典藏', '黑金球帽、露边黄铜定位板与暖金氛围背光', 'legendary', 2600, 'brass', 'gold',
    'linear-gradient(135deg,#09090b,#ca8a04,#fde047)',
    { caseWall: ['#451a03','#292524','#1c1917'], caseDeck: ['#1c1917','#171412','#0c0a09'], plate: ['#eab308','#ca8a04'], skirt: ['#a16207','#854d0e','#422006','#1c1917'], face: ['#292524','#23201e','#1c1917','#141210'], modSkirt: ['#ca8a04','#a16207','#713f12','#422006'], modFace: ['#1c1917','#171412','#110f0d','#0a0807'], accentEsc: '#eab308', accentEnter: '#eab308', legend: '#fef08a', modLegend: '#facc15', trim: '#eab308', glow: 'rgba(234,179,8,0.45)', keyBorder: '#ca8a04' },
    { caseWall: ['#292524','#1c1917','#09090b'], caseDeck: ['#14110f','#0e0c0b','#070605'], plate: ['#facc15','#a16207'], skirt: ['#ca8a04','#a16207','#713f12','#292524'], face: ['#201d1b','#1a1715','#141210','#0e0c0a'], modSkirt: ['#facc15','#eab308','#a16207','#422006'], modFace: ['#141210','#100e0d','#0c0a09','#080605'], accentEsc: '#facc15', accentEnter: '#facc15', legend: '#fef9c3', modLegend: '#fde047', trim: '#facc15', glow: 'rgba(250,204,21,0.5)', keyBorder: '#eab308' },
    { keyRadius: 9, skirtDepthPx: 7.5 }
  ),

  // ==================== 4. 薄膜键盘 (6) ====================
  makeStyle(
    'kbd_mem_slim', 'membrane', '轻薄剪刀脚 · 银灰', '超薄笔记本宽缝巧克力短键程布局，利落紧凑', 'common', 0, 'chiclet', 'none',
    'linear-gradient(135deg,#e2e8f0,#64748b)',
    { caseWall: ['#e5e7eb','#d1d5db','#bcc3cc'], caseDeck: ['#f3f4f6','#eceff2','#e5e7eb'], plate: ['#d1d5db','#e5e7eb'], skirt: ['#d1d5db','#c3c8d0','#b3b9c2','#a1a8b3'], face: ['#ffffff','#fdfdfe','#f7f8fa','#eef0f3'], modSkirt: ['#cbd2da','#bac2cc','#a8b1bd','#96a0ad'], modFace: ['#f3f4f6','#ebeef2','#e2e6eb','#d8dde4'], legend: '#1f2937', modLegend: '#4b5563', trim: '#9ca3af', glow: 'transparent', keyBorder: '#d1d5db' },
    { caseWall: ['#374151','#1f2937','#111827'], caseDeck: ['#272c35','#21252d','#1a1e24'], plate: ['#13161b','#1a1e24'], skirt: ['#374151','#2f3744','#262d38','#1f242d'], face: ['#313640','#2b3039','#252932','#20242c'], modSkirt: ['#2c333f','#252b35','#1e232c','#181c23'], modFace: ['#252a33','#20242c','#1b1f26','#171a20'], legend: '#f3f4f6', modLegend: '#9ca3af', trim: '#4b5563', glow: 'transparent', keyBorder: '#3f4654' }
  ),
  makeStyle(
    'kbd_mem_office', 'membrane', '静音办公白', '一体式微弧低矮圆角键帽，温和安静', 'common', 200, 'chiclet', 'none',
    'linear-gradient(135deg,#ffffff,#e2e8f0)',
    { caseWall: ['#eef2f6','#e2e8f0','#cbd5e1'], caseDeck: ['#f8fafc','#f1f5f9','#e8eef5'], plate: ['#e2e8f0','#edf2f7'], skirt: ['#e2e8f0','#d8e0ea','#c9d3df','#bac5d3'], face: ['#ffffff','#fefeff','#f8fafc','#f1f5f9'], modSkirt: ['#d8e0ea','#cbd5e1','#bcc7d6','#adb9ca'], modFace: ['#f1f5f9','#e8eef5','#dfe6ef','#d5dde8'], legend: '#334155', modLegend: '#64748b', trim: '#cbd5e1', glow: 'transparent', keyBorder: '#e2e8f0' },
    { caseWall: ['#334155','#252f3f','#1e293b'], caseDeck: ['#232a36','#1d242e','#181e27'], plate: ['#131820','#1a2029'], skirt: ['#475569','#3d4a5c','#334050','#2a3442'], face: ['#334155','#2c384a','#263141','#212a38'], modSkirt: ['#334155','#2b3748','#242e3d','#1d2531'], modFace: ['#273242','#222c3a','#1d2632','#19202b'], legend: '#f1f5f9', modLegend: '#94a3b8', trim: '#475569', glow: 'transparent', keyBorder: '#475569' },
    { keyRadius: 9 }
  ),
  makeStyle(
    'kbd_mem_milk_tea', 'membrane', '燕麦奶茶扁平', '温润暖米色圆角矮帽与柔顺短行程按压反馈', 'rare', 420, 'chiclet', 'none',
    'linear-gradient(135deg,#f5ebe0,#d5bdaf)',
    { caseWall: ['#e3d5ca','#d5bdaf','#c3a697'], caseDeck: ['#f5ebe0','#efe2d5','#e8d7c7'], plate: ['#d6ccc2','#e3d5ca'], skirt: ['#e3d5ca','#d5bdaf','#c4a99b','#b09485'], face: ['#fffaf5','#f8efe6','#f0e4d7','#e6d7c8'], modSkirt: ['#d5bdaf','#c4a99b','#b09485','#9c7f70'], modFace: ['#e6d5c8','#dbc7b7','#cfb8a6','#c3a895'], legend: '#4a372e', modLegend: '#6b5346', trim: '#c4a99b', glow: 'transparent', keyBorder: '#dfcec0' },
    { caseWall: ['#4a3d36','#382e29','#29211d'], caseDeck: ['#302722','#28201c','#201a17'], plate: ['#1b1513','#241d19'], skirt: ['#635249','#54453d','#453932','#382e28'], face: ['#473b34','#3e332d','#362c27','#2f2621'], modSkirt: ['#52423a','#453730','#382d27','#2d241f'], modFace: ['#3a2f29','#322823','#2b221e','#251d19'], legend: '#f5ebe0', modLegend: '#d5bdaf', trim: '#c4a99b', glow: 'transparent', keyBorder: '#635249' },
    { keyRadius: 10, keyGapDelta: 2.2 }
  ),
  makeStyle(
    'kbd_mem_slate_pro', 'membrane', '深空灰工作站', '极窄边框深灰背光剪刀脚，冷静专业', 'rare', 580, 'chiclet', 'white',
    'linear-gradient(135deg,#334155,#0f172a)',
    { caseWall: ['#94a3b8','#64748b','#475569'], caseDeck: ['#cbd5e1','#b8c4d4','#a4b3c6'], plate: ['#64748b','#94a3b8'], skirt: ['#334155','#283446','#1e293b','#161e2e'], face: ['#334155','#2c384b','#242f40','#1e293b'], modSkirt: ['#1e293b','#161e2e','#0f172a','#0b1120'], modFace: ['#1e293b','#192231','#141c28','#101620'], legend: '#f8fafc', modLegend: '#cbd5e1', trim: '#64748b', glow: 'rgba(255,255,255,0.28)', keyBorder: '#475569' },
    { caseWall: ['#2e3440','#1d222b','#12151b'], caseDeck: ['#1c2028','#161a21','#11141a'], plate: ['#0e1015','#14171e'], skirt: ['#242933','#1e222b','#171b22','#12151b'], face: ['#1a1e26','#161a21','#12151b','#0e1116'], modSkirt: ['#1c2028','#161920','#111318','#0c0e12'], modFace: ['#14171d','#111318','#0d0f13','#0a0b0e'], legend: '#e2e8f0', modLegend: '#94a3b8', trim: '#475569', glow: 'rgba(241,245,249,0.28)', keyBorder: '#334155' },
    { caseRadius: 12, keyGapDelta: 2.0 }
  ),
  makeStyle(
    'kbd_mem_waterproof', 'membrane', '雾透硅胶膜', '半透柔软硅胶覆膜波纹质感，防水防尘美学', 'epic', 960, 'silicone', 'teal',
    'linear-gradient(135deg,#99f6e4,#0ea5e9,#e0f2fe)',
    { caseWall: ['#99f6e4','#5eead4','#2dd4bf'], caseDeck: ['#f0fdfa','#e6fffb','#ccfbf1'], plate: ['#99f6e4','#ccfbf1'], skirt: ['#99f6e4','#5eead4','#2dd4bf','#14b8a6'], face: ['rgba(255,255,255,0.88)','rgba(240,253,250,0.9)','rgba(204,251,241,0.92)','rgba(153,246,228,0.85)'], modSkirt: ['#5eead4','#2dd4bf','#14b8a6','#0d9488'], modFace: ['rgba(224,242,254,0.9)','rgba(204,251,241,0.92)','rgba(153,246,228,0.9)','rgba(94,234,212,0.82)'], legend: '#0f766e', modLegend: '#115e59', trim: '#14b8a6', glow: 'rgba(20,184,166,0.34)', keyBorder: '#5eead4' },
    { caseWall: ['#115e59','#0f766e','#042f2e'], caseDeck: ['#0b3330','#082725','#051d1b'], plate: ['#0f766e','#115e59'], skirt: ['#2dd4bf','#14b8a6','#0d9488','#0f766e'], face: ['rgba(17,94,89,0.78)','rgba(15,78,74,0.82)','rgba(11,61,58,0.85)','rgba(8,47,45,0.88)'], modSkirt: ['#14b8a6','#0d9488','#0f766e','#115e59'], modFace: ['rgba(13,70,66,0.84)','rgba(10,55,52,0.86)','rgba(8,43,41,0.88)','rgba(6,33,31,0.9)'], legend: '#ccfbf1', modLegend: '#5eead4', trim: '#2dd4bf', glow: 'rgba(45,212,191,0.44)', keyBorder: '#2dd4bf' },
    { keyRadius: 10, pressTravelPx: 1.4 }
  ),
  makeStyle(
    'kbd_mem_prism_ultra', 'membrane', '超薄幻影翼', '纤薄玻璃触控边条搭配流光单键背光', 'legendary', 1850, 'side-led', 'rgb',
    'linear-gradient(135deg,#0ea5e9,#c084fc,#f472b6)',
    { caseWall: ['#e0e7ff','#c7d2fe','#a5b4fc'], caseDeck: ['#f8fafc','#f1f5f9','#e0e7ff'], plate: ['#c7d2fe','#e0f2fe'], skirt: ['#38bdf8','#818cf8','#e879f9','#f472b6'], face: ['#ffffff','#fafaff','#f0f4ff','#e6ecff'], modSkirt: ['#818cf8','#c084fc','#f472b6','#38bdf8'], modFace: ['#f5f3ff','#eef2ff','#e0e7ff','#d6d3ff'], legend: '#1e1b4b', modLegend: '#6d28d9', trim: '#818cf8', glow: 'rgba(129,140,248,0.4)', keyBorder: '#a5b4fc' },
    { caseWall: ['#1e1b4b','#111827','#090d16'], caseDeck: ['#0f172a','#111827','#090d16'], plate: ['#312e81','#1e3a8a'], skirt: ['#38bdf8','#a855f7','#f472b6','#2dd4bf'], face: ['#1e293b','#172033','#111827','#0b1120'], modSkirt: ['#a855f7','#38bdf8','#ec4899','#2dd4bf'], modFace: ['#171a30','#121526','#0d101c','#090b14'], legend: '#f8fafc', modLegend: '#a5f3fc', trim: '#a855f7', glow: 'rgba(56,189,248,0.48)', keyBorder: '#818cf8' },
    { keyRadius: 7, keyGapDelta: 2.0, pressTravelPx: 1.5 }
  ),

  // ==================== 5. 铝合金键盘 (6) ====================
  makeStyle(
    'kbd_alu_silver', 'aluminum', '阳极银铝坨坨', '冷冽银白喷砂铝合金厚框搭配精密高光倒角', 'common', 0, 'anodized', 'none',
    'linear-gradient(135deg,#f8fafc,#94a3b8,#e2e8f0)',
    { caseWall: ['#f1f5f9','#cbd5e1','#94a3b8'], caseDeck: ['#e2e8f0','#d5dde6','#c4ced9'], plate: ['#94a3b8','#b8c2ce'], skirt: ['#cbd5e1','#b8c2ce','#a3aebc','#8e9aab'], face: ['#ffffff','#f4f6f9','#e8ecf1','#dce2e9'], modSkirt: ['#94a3b8','#7f8c9e','#6a7788','#576373'], modFace: ['#cbd5e1','#bec8d4','#b0bcc9','#a2afb9'], legend: '#0f172a', modLegend: '#1e293b', trim: '#ffffff', glow: 'transparent', keyBorder: '#cbd5e1' },
    { caseWall: ['#64748b','#475569','#334155'], caseDeck: ['#334155','#293548','#1e293b'], plate: ['#172033','#243044'], skirt: ['#475569','#3a4759','#2e3948','#232c38'], face: ['#3b4656','#333d4b','#2b3440','#242c37'], modSkirt: ['#2e3744','#252d38','#1d232d','#161b23'], modFace: ['#27303c','#212933','#1b222a','#161b22'], legend: '#f1f5f9', modLegend: '#cbd5e1', trim: '#94a3b8', glow: 'transparent', keyBorder: '#64748b' }
  ),
  makeStyle(
    'kbd_alu_titanium', 'aluminum', '钛灰拉丝', '金属横向细拉丝纹理机身与冷灰 PBT 键帽', 'common', 300, 'brushed', 'none',
    'linear-gradient(135deg,#94a3b8,#475569,#cbd5e1)',
    { caseWall: ['#a8b1bc','#8792a0','#667180'], caseDeck: ['#9ca6b2','#8e99a6','#7f8a98'], plate: ['#5b6573','#707b8a'], skirt: ['#cbd5e1','#b6c0cc','#a0aab8','#8b95a4'], face: ['#f1f5f9','#e6ebf0','#dae1e8','#cdd5de'], modSkirt: ['#64748b','#556274','#475364','#3a4453'], modFace: ['#7f8c9e','#717e90','#647182','#576373'], legend: '#0f172a', modLegend: '#f8fafc', trim: '#e2e8f0', glow: 'transparent', keyBorder: '#94a3b8' },
    { caseWall: ['#525a65','#3d444e','#292e36'], caseDeck: ['#3a4049','#30363e','#272c33'], plate: ['#1e2228','#2a2f37'], skirt: ['#5a6370','#4a525e','#3b424c','#2e333b'], face: ['#474f5a','#3e454f','#353c44','#2d333b'], modSkirt: ['#383e47','#2e333b','#24292f','#1c2025'], modFace: ['#2e333b','#272c33','#21252b','#1b1f24'], legend: '#f1f5f9', modLegend: '#cbd5e1', trim: '#94a3b8', glow: 'transparent', keyBorder: '#64748b' }
  ),
  makeStyle(
    'kbd_alu_forest', 'aluminum', '墨绿阳极氧化', '客制化经典墨绿阳极铝壳搭配拉丝金饰条', 'rare', 600, 'anodized', 'gold',
    'linear-gradient(135deg,#064e3b,#065f46,#d97706)',
    { caseWall: ['#065f46','#064e3b','#022c22'], caseDeck: ['#064e3b','#053f30','#043227'], plate: ['#b45309','#d97706'], skirt: ['#ebe5d8','#dad2c2','#c6bdaa','#b2a895'], face: ['#fdfbf7','#f5f1e8','#ece6da','#e2dbcc'], modSkirt: ['#065f46','#054c38','#043b2c','#032c21'], modFace: ['#047857','#065f46','#064e3b','#053d2e'], accentEsc: '#d97706', legend: '#064e3b', modLegend: '#fef3c7', trim: '#d97706', glow: 'rgba(217,119,6,0.22)', keyBorder: '#047857' },
    { caseWall: ['#065f46','#043b2c','#021f17'], caseDeck: ['#042f24','#03251c','#021c15'], plate: ['#d97706','#92400e'], skirt: ['#065f46','#054c38','#043b2c','#022c22'], face: ['#064e3b','#054030','#043326','#03281d'], modSkirt: ['#b45309','#92400e','#78350f','#451a03'], modFace: ['#043528','#032b20','#022219','#021a13'], accentEsc: '#fbbf24', legend: '#fef3c7', modLegend: '#fde68a', trim: '#fbbf24', glow: 'rgba(251,191,36,0.28)', keyBorder: '#0f766e' }
  ),
  makeStyle(
    'kbd_alu_copper_wave', 'aluminum', '玫瑰金铜配重', '暖粉玫瑰金 CNC 倒角与侧翼黄铜配重饰边', 'epic', 1080, 'brass', 'rose',
    'linear-gradient(135deg,#f9a8d4,#d97757,#fbbf24)',
    { caseWall: ['#f5c2b8','#dfa094','#b87366'], caseDeck: ['#f3d4cd','#e8bfb7','#d9a89f'], plate: ['#d97706','#f59e0b'], skirt: ['#f5ebe6','#e6d5cd','#d4beb3','#c0a699'], face: ['#fffaf8','#faf1ed','#f2e5de','#e8d7ce'], modSkirt: ['#c98b7f','#b5776b','#9e6256','#874f44'], modFace: ['#e3aba0','#d69a8e','#c8897c','#ba796c'], accentEsc: '#d97706', legend: '#4a251d', modLegend: '#fff7ed', trim: '#f59e0b', glow: 'rgba(245,158,11,0.28)', keyBorder: '#d69a8e' },
    { caseWall: ['#8f5549','#6b3f36','#472923'], caseDeck: ['#4a2d28','#3b2420','#2d1b18'], plate: ['#d97706','#92400e'], skirt: ['#9e6357','#855147','#6b4037','#52302a'], face: ['#5e3832','#4f2f2a','#422723','#36201c'], modSkirt: ['#b45309','#92400e','#6b3f36','#472923'], modFace: ['#3e2521','#341f1c','#2b1917','#221412'], accentEsc: '#fbbf24', legend: '#ffedd5', modLegend: '#fde68a', trim: '#fbbf24', glow: 'rgba(251,191,36,0.34)', keyBorder: '#b87366' }
  ),
  makeStyle(
    'kbd_alu_e_white', 'aluminum', '电泳白旗舰', '丝滑电泳乳白厚框搭配冰蓝侧翼灯带', 'epic', 1250, 'side-led', 'teal',
    'linear-gradient(135deg,#ffffff,#e2e8f0,#38bdf8)',
    { caseWall: ['#ffffff','#f1f5f9','#dbe3ed'], caseDeck: ['#fcfdff','#f5f8fc','#edf2f7'], plate: ['#cbd5e1','#38bdf8'], skirt: ['#e2e8f0','#d3dce8','#c0ccdc','#acb9cc'], face: ['#ffffff','#fefeff','#f7f9fc','#eef2f7'], modSkirt: ['#cbd5e1','#b8c6d8','#a3b4c9','#8ea2ba'], modFace: ['#f1f5f9','#e6ecf5','#dbe3ef','#cfd9e8'], accentEsc: '#0ea5e9', accentEnter: '#0ea5e9', legend: '#0f172a', modLegend: '#0369a1', trim: '#38bdf8', glow: 'rgba(56,189,248,0.38)', keyBorder: '#e2e8f0' },
    { caseWall: ['#e2e8f0','#cbd5e1','#94a3b8'], caseDeck: ['#dce4ee','#cfd9e6','#c1cedd'], plate: ['#0ea5e9','#38bdf8'], skirt: ['#cbd5e1','#b8c6d8','#9fb0c4','#899bb2'], face: ['#f8fafc','#edf2f7','#e2e8f0','#d6e0ec'], modSkirt: ['#94a3b8','#7d8ea3','#66788e','#526277'], modFace: ['#dbe3ee','#cdd7e5','#becbd9','#afbece'], accentEsc: '#0284c7', accentEnter: '#0284c7', legend: '#0f172a', modLegend: '#075985', trim: '#0ea5e9', glow: 'rgba(56,189,248,0.45)', keyBorder: '#cbd5e1' }
  ),
  makeStyle(
    'kbd_alu_obsidian_gold', 'aluminum', '黑金 CNC 巅峰', '哑光黑阳极氧化机身、24K 金斜切腰线与呼吸底灯', 'legendary', 3200, 'cnc-gold', 'gold',
    'linear-gradient(135deg,#09090b,#18181b,#f59e0b,#fef08a)',
    { caseWall: ['#27272a','#18181b','#09090b'], caseDeck: ['#141417','#101013','#09090b'], plate: ['#facc15','#a16207'], skirt: ['#3f3f46','#27272a','#18181b','#09090b'], face: ['#27272a','#202024','#18181b','#111114'], modSkirt: ['#eab308','#ca8a04','#854d0e','#422006'], modFace: ['#18181b','#141417','#101013','#09090b'], accentEsc: '#facc15', accentEnter: '#eab308', legend: '#fef9c3', modLegend: '#facc15', trim: '#facc15', glow: 'rgba(250,204,21,0.52)', keyBorder: '#ca8a04' },
    { caseWall: ['#18181b','#09090b','#000000'], caseDeck: ['#0c0c0f','#09090b','#050507'], plate: ['#fde047','#b45309'], skirt: ['#3f3f46','#27272a','#18181b','#09090b'], face: ['#1f1f23','#19191d','#131316','#0c0c0e'], modSkirt: ['#fde047','#eab308','#a16207','#422006'], modFace: ['#121215','#0e0e11','#0a0a0c','#060608'], accentEsc: '#fde047', accentEnter: '#facc15', legend: '#fef9c3', modLegend: '#fde047', trim: '#fde047', glow: 'rgba(253,224,71,0.58)', keyBorder: '#eab308' },
    { caseStrokeWidth: 2.2 }
  ),
  ...workshopBoards.map(({ id, seriesTag, name, description, costCoins, rarity, a, b }, i) =>
    makeStyle(id, seriesTag, name, description, rarity, costCoins,
      (['ink','holo','gasket','silicone','brushed'] as const)[Math.floor(i/6)],
      (['none','amber','white','teal','rose','gold'] as const)[i%6],
      'linear-gradient(120deg,'+a+', '+b+')', workshopPalette(a,b,false), workshopPalette(a,b,true),
      { pressTravelPx: ([100,350,400,120,320][Math.floor(i/6)] + i%6*18)/100, keyGapDelta: .2 + (i%3)*.4 }))
];

export const KEYBOARD_STYLE_IDS: readonly KeyboardStyleId[] = KEYBOARD_STYLES.map((s) => s.id);

export const KEYBOARD_STYLE_MAP = new Map<string, KeyboardStyleSpec>(
  KEYBOARD_STYLES.map((s) => [s.id, s])
);

export function resolveKeyboardStyle(id: string | undefined | null): KeyboardStyleSpec {
  if (id && KEYBOARD_STYLE_MAP.has(id)) {
    return KEYBOARD_STYLE_MAP.get(id)!;
  }
  return KEYBOARD_STYLE_MAP.get('kbd_3d_studio')!;
}
