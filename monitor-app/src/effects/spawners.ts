import { newItems } from '../atelier';
import type { KeyEffectId } from '../types';
import { type FxParticle, type KeyEffectTone, pick, rand } from './primitives';

function tonePalette(tone: KeyEffectTone, dark: boolean, primary: string, secondary: string): [string, string] {
  if (tone === 'error') return dark ? ['#fb7185', '#f43f5e'] : ['#e11d48', '#fb7185'];
  if (tone === 'teal') return dark ? ['#2dd4bf', '#38bdf8'] : ['#0d9488', '#0284c7'];
  return [primary, secondary];
}

function makeBoltPoints(x: number, y: number, ang: number, len: number, segs = 5) {
  const pts = [{ x, y }];
  let cx = x;
  let cy = y;
  const dx = Math.cos(ang);
  const dy = Math.sin(ang);
  const nx = -dy;
  const ny = dx;
  for (let i = 1; i <= segs; i++) {
    const step = len / segs;
    const jitter = i === segs ? 0 : rand(-10, 10);
    cx += dx * step + nx * jitter;
    cy += dy * step + ny * jitter;
    pts.push({ x: cx, y: cy });
  }
  return pts;
}

export function spawnEffect(
  effect: KeyEffectId,
  x: number,
  y: number,
  tone: KeyEffectTone,
  theme: 'light' | 'dark'
): FxParticle[] {
  const dark = theme === 'dark';
  const out: FxParticle[] = [];

  const design = newItems.get(effect);
  if (design?.category === 'key_effect') {
    const [color, color2] = tone === 'error' ? tonePalette(tone, dark, design.a, design.b) : [design.a, design.b];
    return [{ kind: 'motif', motif: design.id, x, y, vx: 0, vy: -6, age: 0,
      life: design.rarity === 'common' ? .52 : .76, size: .95, sizeEnd: 1.15,
      color, color2, alpha: 1 }];
  }

  switch (effect) {
    case 'none':
      return out;

    // ---- Common (5 new) ----
    case 'soft_glow': {
      const [c1, c2] = tonePalette(tone, dark, dark ? '#cbd5e1' : '#64748b', 'transparent');
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.36, size: 12, sizeEnd: 38, color: c1, color2: c2, alpha: dark ? 0.34 : 0.24 });
      return out;
    }
    case 'paper_puff': {
      const c = dark ? '#cbd5e1' : '#94a3b8';
      for (let i = 0; i < 6; i++) {
        const ang = rand(-Math.PI, 0);
        const spd = rand(18, 44);
        out.push({ kind: 'dot', x: x + rand(-6, 6), y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, drag: 0.92, age: 0, life: rand(0.35, 0.55), size: rand(2.5, 4.5), sizeEnd: 0.6, color: c, alpha: 0.5 });
      }
      return out;
    }
    case 'chalk_tap': {
      const cols = dark ? ['#e7e5e4', '#d6d3d1', '#fafaf9'] : ['#78716c', '#a8a29e', '#57534e'];
      for (let i = 0; i < 9; i++) {
        const ang = rand(0, Math.PI * 2);
        const spd = rand(28, 72);
        out.push({ kind: 'square', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 60, drag: 0.9, rot: rand(0, 6), vrot: rand(-4, 4), age: 0, life: rand(0.24, 0.42), size: rand(2.2, 3.6), color: pick(cols), alpha: 0.65 });
      }
      return out;
    }
    case 'mint_dot': {
      const [c1, c2] = tonePalette(tone, dark, '#34d399', '#6ee7b7');
      for (let i = 0; i < 5; i++) {
        out.push({ kind: 'dot', filled: false, x: x + rand(-10, 10), y: y + rand(-3, 5), vx: rand(-16, 16), vy: rand(-58, -32), age: 0, life: rand(0.42, 0.65), size: rand(3, 5.5), sizeEnd: rand(5, 8), color: i % 2 === 0 ? c1 : c2, color2: '#fff', lineWidth: 1.4, alpha: 0.8 });
      }
      return out;
    }
    case 'amber_pulse': {
      const [c1] = tonePalette(tone, dark, '#f59e0b', '#fde68a');
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.34, size: 8, sizeEnd: 34, ellipseY: 0.68, color: c1, lineWidth: 2, alpha: 0.8 });
      return out;
    }

    // ---- Rare (7) ----
    case 'aqua_ripple': {
      const [c1, c2] = tonePalette(tone, dark, dark ? '#2dd4bf' : '#0d9488', dark ? '#38bdf8' : '#0284c7');
      for (let i = 0; i < 3; i++) {
        out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, delay: i * 0.06, life: 0.56, size: 6, sizeEnd: 38 + i * 10, ellipseY: 0.62, color: i === 1 ? c2 : c1, lineWidth: 2.2 - i * 0.4, alpha: 0.78 - i * 0.14 });
      }
      return out;
    }
    case 'leaf_drift': {
      const cols = ['#16a34a', '#22c55e', '#4ade80', '#84cc16'];
      for (let i = 0; i < 6; i++) {
        out.push({ kind: 'petal', x: x + rand(-8, 8), y: y + rand(-4, 4), vx: rand(-48, 48), vy: rand(-68, -22), ay: 75, drag: 0.96, sway: rand(18, 34), swayFreq: rand(5, 8), rot: rand(0, 6), vrot: rand(-5, 5), age: 0, life: rand(0.65, 1.05), size: rand(4.5, 7), color: pick(cols), alpha: 0.9 });
      }
      return out;
    }
    case 'snow_flurry': {
      const cols = dark ? ['#e0f2fe', '#bae6fd', '#ffffff'] : ['#0284c7', '#38bdf8', '#60a5fa'];
      for (let i = 0; i < 6; i++) {
        out.push({ kind: 'snow', x: x + rand(-12, 12), y: y + rand(-6, 6), vx: rand(-34, 34), vy: rand(-44, 10), ay: 34, sway: rand(12, 24), swayFreq: rand(4, 7), rot: rand(0, 6), vrot: rand(-2, 2), age: 0, life: rand(0.68, 1.05), size: rand(4, 6.5), color: pick(cols), alpha: 0.85 });
      }
      return out;
    }
    case 'rain_splash': {
      const [c1, c2] = tonePalette(tone, dark, '#38bdf8', '#0284c7');
      out.push({ kind: 'beam', x, y: y + 4, vx: 0, vy: 20, age: 0, life: 0.16, size: 22, color: c1, lineWidth: 1.8, alpha: 0.7 });
      for (let i = 0; i < 7; i++) {
        const ang = rand(-Math.PI * 0.9, -Math.PI * 0.1);
        const spd = rand(48, 92);
        out.push({ kind: 'dot', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 220, age: 0, life: rand(0.28, 0.48), size: rand(1.8, 3), color: i % 2 === 0 ? c1 : c2, alpha: 0.85 });
      }
      out.push({ kind: 'ring', x, y: y + 2, vx: 0, vy: 0, age: 0, life: 0.34, size: 4, sizeEnd: 24, ellipseY: 0.48, color: c1, lineWidth: 1.4, alpha: 0.65 });
      return out;
    }
    case 'bamboo_wind': {
      const [c1, c2] = tonePalette(tone, dark, '#4ade80', '#16a34a');
      out.push({ kind: 'ribbon', x, y, vx: rand(18, 42), vy: rand(-18, -6), age: 0, life: 0.34, size: 46, ellipseY: 0.45, color: c1, lineWidth: 3.2, alpha: 0.88 });
      out.push({ kind: 'ribbon', x: x - 6, y: y + 6, vx: rand(26, 48), vy: rand(-12, 2), age: 0, delay: 0.04, life: 0.3, size: 32, ellipseY: -0.35, color: c2, lineWidth: 2, alpha: 0.72 });
      for (let i = 0; i < 4; i++) {
        out.push({ kind: 'petal', x, y, vx: rand(20, 88), vy: rand(-48, 12), drag: 0.95, rot: rand(0, 3), vrot: rand(-6, 6), age: 0, life: 0.55, size: rand(4, 6), color: c1, alpha: 0.82 });
      }
      return out;
    }
    case 'pixel_pop': {
      const cols = ['#8b5cf6', '#22d3ee', '#f472b6', '#facc15', '#34d399'];
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI * 2 * i) / 10 + rand(-0.2, 0.2);
        const spd = rand(52, 118);
        out.push({ kind: 'square', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 20, ay: 180, drag: 0.94, age: 0, life: rand(0.32, 0.54), size: pick([4, 5, 6]), color: pick(cols), alpha: 0.95 });
      }
      return out;
    }
    case 'confetti_mini': {
      const cols = ['#f43f5e', '#fbbf24', '#38bdf8', '#34d399', '#a855f7'];
      for (let i = 0; i < 12; i++) {
        const ang = rand(-Math.PI * 0.92, -Math.PI * 0.08);
        const spd = rand(58, 126);
        out.push({ kind: 'square', x: x + rand(-4, 4), y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 190, drag: 0.95, rot: rand(0, 6), vrot: rand(-10, 10), age: 0, life: rand(0.55, 0.85), size: rand(3.5, 5.5), color: pick(cols), alpha: 0.92 });
      }
      return out;
    }

    // ---- Epic (8) ----
    case 'spark_firework': {
      const [c1, c2] = tonePalette(tone, dark, '#ff632a', '#ffb340');
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.24, size: 8, sizeEnd: 34, color: c2, color2: c1, alpha: 0.55 });
      const cols = [c1, c2, dark ? '#fde68a' : '#f97316'];
      for (let i = 0; i < 16; i++) {
        const ang = (Math.PI * 2 * i) / 16 + rand(-0.2, 0.2);
        const spd = rand(72, 168);
        out.push({ kind: 'spark', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 14, ay: 165, drag: 0.94, age: 0, life: rand(0.32, 0.58), size: rand(7, 13), lineWidth: rand(1.6, 2.5), color: pick(cols), alpha: 0.95 });
      }
      return out;
    }
    case 'plasma_ring': {
      const [c1, c2] = tonePalette(tone, dark, '#6366f1', '#ec4899');
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.42, size: 8, sizeEnd: 46, ellipseY: 0.65, color: c1, lineWidth: 3.2, alpha: 0.9 });
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, delay: 0.05, life: 0.44, size: 6, sizeEnd: 38, ellipseY: 0.65, color: c2, lineWidth: 2, alpha: 0.85 });
      for (let i = 0; i < 6; i++) {
        const ang = (Math.PI * 2 * i) / 6 + rand(-0.2, 0.2);
        const spd = rand(66, 112);
        out.push({ kind: 'star', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, drag: 0.92, rot: rand(0, 3), vrot: rand(-5, 5), age: 0, life: rand(0.32, 0.5), size: rand(4, 6.5), color: i % 2 === 0 ? c2 : '#e0e7ff', alpha: 0.92 });
      }
      return out;
    }
    case 'sakura_petals': {
      const cols = dark ? ['#f472b6', '#fda4af', '#fce7f3'] : ['#ec4899', '#f472b6', '#fb7185'];
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.28, size: 6, sizeEnd: 26, color: '#fda4af', color2: 'transparent', alpha: 0.36 });
      for (let i = 0; i < 9; i++) {
        const ang = rand(-Math.PI * 0.92, -Math.PI * 0.08);
        const spd = rand(38, 92);
        out.push({ kind: 'petal', x: x + rand(-8, 8), y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 68, sway: rand(18, 30), swayFreq: rand(4.5, 7), rot: rand(0, 6), vrot: rand(-4, 4), age: 0, life: rand(0.7, 1.15), size: rand(4.5, 7.2), color: pick(cols), alpha: 0.88 });
      }
      return out;
    }
    case 'maple_autumn': {
      const cols = ['#dc2626', '#ea580c', '#f59e0b', '#b91c1c'];
      for (let i = 0; i < 8; i++) {
        const ang = rand(-Math.PI * 0.95, -Math.PI * 0.05);
        const spd = rand(44, 102);
        out.push({ kind: 'shard', x: x + rand(-6, 6), y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 82, drag: 0.96, sway: rand(16, 28), swayFreq: rand(5, 7.5), rot: rand(0, 6), vrot: rand(-6, 6), age: 0, life: rand(0.65, 1.05), size: rand(5.5, 8.5), color: pick(cols), alpha: 0.92 });
      }
      return out;
    }
    case 'bubble_gum': {
      const cols = ['#f472b6', '#38bdf8', '#a78bfa', '#34d399', '#fbbf24'];
      for (let i = 0; i < 7; i++) {
        out.push({ kind: 'dot', filled: false, x: x + rand(-14, 14), y: y + rand(-6, 6), vx: rand(-28, 28), vy: rand(-68, -22), drag: 0.97, age: 0, life: rand(0.45, 0.78), size: rand(3.5, 6), sizeEnd: rand(8, 13), color: pick(cols), color2: '#ffffff', lineWidth: 1.8, alpha: 0.88 });
      }
      return out;
    }
    case 'sonic_boom': {
      const [c1, c2] = tonePalette(tone, dark, '#38bdf8', '#e2e8f0');
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.32, size: 10, sizeEnd: 58, ellipseY: 0.44, color: c1, lineWidth: 3.6, alpha: 0.92 });
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, delay: 0.04, life: 0.28, size: 8, sizeEnd: 46, ellipseY: 0.44, color: c2, lineWidth: 2, alpha: 0.78 });
      for (let i = 0; i < 8; i++) {
        const ang = i % 2 === 0 ? rand(-0.35, 0.35) : Math.PI + rand(-0.35, 0.35);
        const spd = rand(110, 185);
        out.push({ kind: 'spark', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, drag: 0.9, age: 0, life: 0.22, size: rand(10, 18), lineWidth: 1.6, color: c2, alpha: 0.85 });
      }
      return out;
    }
    case 'prism_shards': {
      const cols = ['#06b6d4', '#8b5cf6', '#f472b6', '#38bdf8', '#fde047'];
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.22, size: 8, sizeEnd: 30, color: '#ffffff', color2: '#38bdf8', alpha: 0.55 });
      for (let i = 0; i < 12; i++) {
        const ang = (Math.PI * 2 * i) / 12 + rand(-0.2, 0.2);
        const spd = rand(68, 146);
        out.push({ kind: 'shard', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, ay: 120, drag: 0.94, rot: rand(0, 6), vrot: rand(-9, 9), age: 0, life: rand(0.36, 0.6), size: rand(4.5, 8), color: pick(cols), color2: 'rgba(255,255,255,0.65)', alpha: 0.92 });
      }
      return out;
    }
    case 'heart_bloom': {
      const cols = ['#f43f5e', '#fb7185', '#f472b6', '#fda4af'];
      for (let i = 0; i < 6; i++) {
        out.push({ kind: 'heart', x: x + rand(-10, 10), y, vx: rand(-42, 42), vy: rand(-86, -34), ay: 65, sway: rand(8, 16), swayFreq: rand(5, 8), rot: rand(-0.4, 0.4), vrot: rand(-1.5, 1.5), age: 0, life: rand(0.55, 0.9), size: rand(5.5, 9), color: pick(cols), alpha: 0.9 });
      }
      return out;
    }

    // ---- Legendary (9) ----
    case 'cyber_matrix': {
      const [c1, c2] = tonePalette(tone, dark, '#14b8a6', '#34d399');
      out.push({ kind: 'beam', x, y: y + 6, vx: 0, vy: -95, age: 0, life: 0.38, size: 42, color: c2, lineWidth: 2.8, alpha: 0.72 });
      for (let i = 0; i < 12; i++) {
        out.push({ kind: 'square', x: x + rand(-18, 18), y: y + rand(-4, 6), vx: rand(-12, 12), vy: rand(-130, -52), age: 0, life: rand(0.36, 0.68), size: rand(2.5, 4.8), color: i % 3 === 0 ? '#a7f3d0' : i % 2 === 0 ? c1 : c2, alpha: 0.9 });
      }
      return out;
    }
    case 'starlight_burst': {
      const cols = ['#fbbf24', '#60a5fa', '#e0f2fe', '#f59e0b'];
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.3, size: 8, sizeEnd: 38, color: '#fde68a', color2: '#3b82f6', alpha: 0.58 });
      for (let i = 0; i < 10; i++) {
        const ang = (Math.PI * 2 * i) / 10 + rand(-0.22, 0.22);
        const spd = rand(52, 134);
        out.push({ kind: 'star', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 10, drag: 0.93, rot: rand(0, 3), vrot: rand(-4, 4), age: 0, life: rand(0.45, 0.78), size: rand(4.5, 8.5), color: pick(cols), alpha: 0.96 });
      }
      return out;
    }
    case 'ink_splash': {
      const c = dark ? '#94a3b8' : '#1e293b';
      const c2 = dark ? '#64748b' : '#475569';
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.58, size: 5, sizeEnd: 44, ellipseY: 0.72, color: c, lineWidth: 3.5, alpha: 0.65 });
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, delay: 0.06, life: 0.64, size: 3, sizeEnd: 34, ellipseY: 0.72, color: c2, lineWidth: 1.8, alpha: 0.45 });
      for (let i = 0; i < 11; i++) {
        const ang = rand(0, Math.PI * 2);
        const spd = rand(40, 118);
        out.push({ kind: 'dot', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, drag: 0.89, age: 0, life: rand(0.32, 0.58), size: rand(1.8, 5.2), sizeEnd: 0.8, color: i % 2 === 0 ? c : c2, alpha: 0.82 });
      }
      return out;
    }
    case 'lightning_arc': {
      const [c1, c2] = tonePalette(tone, dark, '#a78bfa', '#22d3ee');
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.2, size: 10, sizeEnd: 36, color: '#e0f2fe', color2: c1, alpha: 0.68 });
      for (let i = 0; i < 4; i++) {
        const ang = rand(0, Math.PI * 2);
        out.push({ kind: 'bolt', x, y, vx: 0, vy: 0, age: 0, delay: i * 0.025, life: 0.24, size: 1, lineWidth: i % 2 === 0 ? 2.4 : 1.5, color: i % 2 === 0 ? c2 : c1, alpha: 0.96, points: makeBoltPoints(x, y, ang, rand(34, 58), 5) });
      }
      return out;
    }
    case 'aurora_ribbon': {
      const cols = ['#2dd4bf', '#38bdf8', '#a855f7', '#818cf8'];
      for (let i = 0; i < 3; i++) {
        out.push({ kind: 'ribbon', x: x + rand(-8, 8), y: y + (i - 1) * 7, vx: rand(-22, 22), vy: rand(-34, -14), age: 0, delay: i * 0.04, life: 0.64, size: 64 + i * 10, ellipseY: i % 2 === 0 ? 0.55 : -0.45, color: cols[i % cols.length]!, lineWidth: 4 - i * 0.7, alpha: 0.78 });
      }
      for (let i = 0; i < 5; i++) {
        out.push({ kind: 'star', x: x + rand(-24, 24), y: y + rand(-12, 8), vx: rand(-18, 18), vy: rand(-48, -16), age: 0, life: 0.56, size: rand(3.5, 5.5), color: pick(cols), alpha: 0.85 });
      }
      return out;
    }
    case 'meteor_shower': {
      const cols = ['#60a5fa', '#fde047', '#e0f2fe'];
      for (let i = 0; i < 5; i++) {
        const ox = x + rand(-24, 24);
        const oy = y - rand(22, 42);
        out.push({ kind: 'spark', x: ox, y: oy, vx: rand(120, 190), vy: rand(110, 170), age: 0, delay: i * 0.035, life: 0.34, size: rand(16, 26), lineWidth: rand(1.8, 2.8), color: pick(cols), alpha: 0.96 });
      }
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, life: 0.28, size: 8, sizeEnd: 32, color: '#fde047', color2: '#60a5fa', alpha: 0.5 });
      return out;
    }
    case 'phoenix_ember': {
      const cols = ['#ef4444', '#f97316', '#facc15', '#fef08a'];
      out.push({ kind: 'ribbon', x, y, vx: -18, vy: -42, age: 0, life: 0.44, size: 42, ellipseY: 0.6, color: '#f97316', lineWidth: 3.4, alpha: 0.88 });
      out.push({ kind: 'ribbon', x, y, vx: 18, vy: -42, age: 0, life: 0.44, size: 42, ellipseY: -0.6, color: '#facc15', lineWidth: 3.4, alpha: 0.88 });
      for (let i = 0; i < 12; i++) {
        out.push({ kind: 'petal', x: x + rand(-14, 14), y, vx: rand(-54, 54), vy: rand(-118, -42), drag: 0.95, rot: rand(0, 6), vrot: rand(-7, 7), age: 0, life: rand(0.42, 0.72), size: rand(4, 7), color: pick(cols), alpha: 0.95 });
      }
      return out;
    }
    case 'frost_nova': {
      const c1 = '#38bdf8';
      const c2 = dark ? '#e0f2fe' : '#0284c7';
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.48, size: 8, sizeEnd: 52, ellipseY: 0.68, color: c1, lineWidth: 3, alpha: 0.88 });
      for (let i = 0; i < 8; i++) {
        const ang = (Math.PI * 2 * i) / 8;
        const spd = rand(76, 128);
        out.push({ kind: 'shard', x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd, drag: 0.92, rot: ang + Math.PI / 2, age: 0, life: 0.44, size: rand(6, 10), color: i % 2 === 0 ? c1 : c2, color2: '#ffffff', alpha: 0.94 });
      }
      for (let i = 0; i < 4; i++) {
        out.push({ kind: 'snow', x: x + rand(-12, 12), y: y + rand(-8, 8), vx: rand(-26, 26), vy: rand(-26, 10), rot: rand(0, 6), vrot: rand(-3, 3), age: 0, life: 0.66, size: 6, color: c2, alpha: 0.88 });
      }
      return out;
    }
    case 'void_vortex': {
      const cols = ['#7c3aed', '#a855f7', '#fbbf24', '#c084fc'];
      out.push({ kind: 'ring', x, y, vx: 0, vy: 0, age: 0, life: 0.56, size: 44, sizeEnd: 6, ellipseY: 0.65, color: '#a855f7', lineWidth: 2.6, alpha: 0.86 });
      out.push({ kind: 'flash', x, y, vx: 0, vy: 0, age: 0, delay: 0.28, life: 0.28, size: 6, sizeEnd: 40, color: '#fde68a', color2: '#7c3aed', alpha: 0.7 });
      for (let i = 0; i < 14; i++) {
        out.push({ kind: 'vortex', x, y, cx: x, cy: y, vx: 0, vy: 0, orbitR: rand(26, 46), orbitAngle: (Math.PI * 2 * i) / 14, orbitSpeed: rand(8, 12), age: 0, life: rand(0.52, 0.72), size: rand(2.4, 4.2), sizeEnd: 0.8, color: pick(cols), alpha: 0.96 });
      }
      return out;
    }
  }
  return out;
}
