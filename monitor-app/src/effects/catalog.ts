import { effects } from '../atelier';
import type { ItemRarity, KeyEffectId } from '../types';

export interface KeyEffectOptionMeta {
  id: KeyEffectId;
  name: string;
  tagline: string;
  rarity: ItemRarity;
  series: string;
  previewAccent: string;
  previewSecondary: string;
}

export const KEY_EFFECT_OPTIONS: readonly KeyEffectOptionMeta[] = [
  // Common (6)
  { id: 'none', name: '极简纯净', tagline: '零粒子干扰，专注纯机械触底手感', rarity: 'common', series: '初始', previewAccent: '#8f98a8', previewSecondary: '#c7cdd8' },
  { id: 'soft_glow', name: '柔和光晕', tagline: '键帽中心散开温柔晕光，静谧不刺眼', rarity: 'common', series: '极简', previewAccent: '#94a3b8', previewSecondary: '#e2e8f0' },
  { id: 'paper_puff', name: '纸韵微尘', tagline: '轻盈雾白微尘自指尖扬起', rarity: 'common', series: '极简', previewAccent: '#cbd5e1', previewSecondary: '#f1f5f9' },
  { id: 'chalk_tap', name: '粉笔轻点', tagline: '哑光粉尘短距四散，干爽轻快', rarity: 'common', series: '极简', previewAccent: '#a8a29e', previewSecondary: '#e7e5e4' },
  { id: 'mint_dot', name: '薄荷气泡', tagline: '清凉薄荷微泡轻盈浮升', rarity: 'common', series: '自然', previewAccent: '#34d399', previewSecondary: '#a7f3d0' },
  { id: 'amber_pulse', name: '琥珀微环', tagline: '暖金细环瞬时收放，节奏鲜明', rarity: 'common', series: '暖光', previewAccent: '#f59e0b', previewSecondary: '#fde68a' },
  // Rare (7)
  { id: 'aqua_ripple', name: '清泉水波纹', tagline: '三重青碧水纹柔润扩散，轻盈清澈', rarity: 'rare', series: '自然', previewAccent: '#0d9488', previewSecondary: '#38bdf8' },
  { id: 'leaf_drift', name: '翠叶轻旋', tagline: '嫩绿细叶随落键螺旋飘落', rarity: 'rare', series: '自然', previewAccent: '#16a34a', previewSecondary: '#86efac' },
  { id: 'snow_flurry', name: '初雪微晶', tagline: '六角雪屑缓缓飘散，冷冽清澈', rarity: 'rare', series: '冰霜', previewAccent: '#60a5fa', previewSecondary: '#e0f2fe' },
  { id: 'rain_splash', name: '细雨溅珠', tagline: '竖直雨丝落点反弹细碎水珠', rarity: 'rare', series: '自然', previewAccent: '#0284c7', previewSecondary: '#7dd3fc' },
  { id: 'bamboo_wind', name: '竹影扫风', tagline: '翠竹弧线风刃掠过键面', rarity: 'rare', series: '东方', previewAccent: '#15803d', previewSecondary: '#bef264' },
  { id: 'pixel_pop', name: '像素方块', tagline: '8-bit 彩色方格弹跳消散', rarity: 'rare', series: '复古', previewAccent: '#8b5cf6', previewSecondary: '#22d3ee' },
  { id: 'confetti_mini', name: '彩屑轻扬', tagline: '迷你几何彩带向上翻飞庆典', rarity: 'rare', series: '庆典', previewAccent: '#f43f5e', previewSecondary: '#fbbf24' },
  // Epic (8)
  { id: 'spark_firework', name: '余烬烟花', tagline: '暖金炽橙火花四溅拖尾，微光绽放', rarity: 'epic', series: '炽焰', previewAccent: '#ff632a', previewSecondary: '#ffb340' },
  { id: 'plasma_ring', name: '霓虹冲击波', tagline: '双色高能震波环叠加星芒闪烁', rarity: 'epic', series: '赛博', previewAccent: '#6366f1', previewSecondary: '#ec4899' },
  { id: 'sakura_petals', name: '落樱微风', tagline: '柔粉樱瓣摇曳翻转飘散，温润诗意', rarity: 'epic', series: '樱霞', previewAccent: '#f472b6', previewSecondary: '#fda4af' },
  { id: 'maple_autumn', name: '霜枫晚照', tagline: '丹红枫叶随落键旋转散落', rarity: 'epic', series: '自然', previewAccent: '#dc2626', previewSecondary: '#fb923c' },
  { id: 'bubble_gum', name: '幻彩泡泡', tagline: '彩虹薄膜气泡胀破微光', rarity: 'epic', series: '幻梦', previewAccent: '#ec4899', previewSecondary: '#38bdf8' },
  { id: 'sonic_boom', name: '音爆气浪', tagline: '双椭圆压缩气浪横扫键帽', rarity: 'epic', series: '科幻', previewAccent: '#0ea5e9', previewSecondary: '#e2e8f0' },
  { id: 'prism_shards', name: '棱镜碎晶', tagline: '三角玻璃折射碎片迸射闪烁', rarity: 'epic', series: '晶曜', previewAccent: '#06b6d4', previewSecondary: '#a78bfa' },
  { id: 'heart_bloom', name: '绯心轻跃', tagline: '柔粉心形粒子轻弹淡出', rarity: 'epic', series: '樱霞', previewAccent: '#f43f5e', previewSecondary: '#fbcfe8' },
  // Legendary (9)
  { id: 'cyber_matrix', name: '代码光粒', tagline: '青翠光束与微矩阵方块垂直升腾', rarity: 'legendary', series: '赛博', previewAccent: '#14b8a6', previewSecondary: '#34d399' },
  { id: 'starlight_burst', name: '星河碎屑', tagline: '金蓝微星与流光闪烁散落，静谧绚烂', rarity: 'legendary', series: '星穹', previewAccent: '#3b82f6', previewSecondary: '#fbbf24' },
  { id: 'ink_splash', name: '水墨晕染', tagline: '东方淡墨宣纸涟漪与飞墨水滴扩散', rarity: 'legendary', series: '东方', previewAccent: '#334155', previewSecondary: '#64748b' },
  { id: 'lightning_arc', name: '紫电雷弧', tagline: '锐利紫青折线电弧瞬时划过键帽', rarity: 'legendary', series: '雷霆', previewAccent: '#8b5cf6', previewSecondary: '#22d3ee' },
  { id: 'aurora_ribbon', name: '极光绸带', tagline: '流光青紫弧带横曳键面', rarity: 'legendary', series: '星穹', previewAccent: '#2dd4bf', previewSecondary: '#a855f7' },
  { id: 'meteor_shower', name: '流星斜坠', tagline: '细长拖尾流星交叉划落', rarity: 'legendary', series: '星穹', previewAccent: '#60a5fa', previewSecondary: '#fde047' },
  { id: 'phoenix_ember', name: '凤凰羽火', tagline: '绯金双翼羽形焰屑炽烈升腾', rarity: 'legendary', series: '炽焰', previewAccent: '#ef4444', previewSecondary: '#facc15' },
  { id: 'frost_nova', name: '寒霜新星', tagline: '冰蓝辐射晶棘配合寒雾扩散', rarity: 'legendary', series: '冰霜', previewAccent: '#38bdf8', previewSecondary: '#e0f2fe' },
  { id: 'void_vortex', name: '虚空星旋', tagline: '紫金螺旋星尘向心坍缩后微爆', rarity: 'legendary', series: '终极', previewAccent: '#7c3aed', previewSecondary: '#fbbf24' },
  ...effects.map(o => ({ id: o.id, name: o.name, tagline: o.description, rarity: o.rarity,
    series: '造物', previewAccent: o.a, previewSecondary: o.b }))
];

export const KEY_EFFECT_IDS: readonly KeyEffectId[] = KEY_EFFECT_OPTIONS.map((o) => o.id);
