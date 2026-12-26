import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import type { KeyEffectId } from '../types';

export type KeyEffectTone = 'accent' | 'teal' | 'error';

export interface KeyEffectCanvasHandle {
  trigger: (x: number, y: number, tone?: KeyEffectTone) => void;
}

export interface KeyEffectOptionMeta {
  id: KeyEffectId;
  name: string;
  tagline: string;
  previewAccent: string;
  previewSecondary: string;
}

export const KEY_EFFECT_OPTIONS: readonly KeyEffectOptionMeta[] = [
  {
    id: 'none',
    name: '极简纯净',
    tagline: '零粒子干扰，专注纯机械触底手感',
    previewAccent: '#8f98a8',
    previewSecondary: '#c7cdd8'
  },
  {
    id: 'aqua_ripple',
    name: '清泉水波纹',
    tagline: '三重青碧水纹柔润扩散，轻盈清澈',
    previewAccent: '#0d9488',
    previewSecondary: '#38bdf8'
  },
  {
    id: 'spark_firework',
    name: '余烬烟花',
    tagline: '暖金炽橙火花四溅拖尾，微光绽放',
    previewAccent: '#ff632a',
    previewSecondary: '#ffb340'
  },
  {
    id: 'plasma_ring',
    name: '霓虹冲击波',
    tagline: '双色高能震波环叠加六芒星芒闪烁',
    previewAccent: '#6366f1',
    previewSecondary: '#ec4899'
  },
  {
    id: 'sakura_petals',
    name: '落樱微风',
    tagline: '柔粉樱瓣摇曳翻转飘散，温润诗意',
    previewAccent: '#f472b6',
    previewSecondary: '#fda4af'
  },
  {
    id: 'cyber_matrix',
    name: '代码光粒',
    tagline: '青翠光束与微矩阵方块垂直升腾',
    previewAccent: '#14b8a6',
    previewSecondary: '#34d399'
  },
  {
    id: 'starlight_burst',
    name: '星河碎屑',
    tagline: '金蓝微星与流光闪烁散落，静谧绚烂',
    previewAccent: '#3b82f6',
    previewSecondary: '#fbbf24'
  },
  {
    id: 'ink_splash',
    name: '水墨晕染',
    tagline: '东方淡墨宣纸涟漪与飞墨水滴扩散',
    previewAccent: '#334155',
    previewSecondary: '#64748b'
  },
  {
    id: 'lightning_arc',
    name: '紫电雷弧',
    tagline: '锐利紫青折线电弧瞬时划过键帽',
    previewAccent: '#8b5cf6',
    previewSecondary: '#22d3ee'
  }
];

interface KeyEffectCanvasProps {
  effect: KeyEffectId;
  theme?: 'light' | 'dark';
  className?: string;
}

interface SparkParticle {
  kind: 'spark';
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  color: string;
  coreColor: string;
  gravity: number;
  drag: number;
}

interface FlashParticle {
  kind: 'flash';
  x: number;
  y: number;
  age: number;
  life: number;
  maxRadius: number;
  color: string;
}

interface RippleParticle {
  kind: 'ripple';
  x: number;
  y: number;
  age: number;
  delay: number;
  life: number;
  startR: number;
  endR: number;
  lineWidth: number;
  color: string;
  accentColor: string;
  withFill: boolean;
}

interface DropletParticle {
  kind: 'droplet';
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  radius: number;
  color: string;
}

interface PlasmaRingParticle {
  kind: 'plasma_ring';
  x: number;
  y: number;
  age: number;
  delay: number;
  life: number;
  startR: number;
  endR: number;
  lineWidth: number;
  color: string;
}

interface StarGlintParticle {
  kind: 'star';
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  rot: number;
  rotSpeed: number;
  color: string;
}

interface PetalParticle {
  kind: 'petal';
  originX: number;
  originY: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  age: number;
  life: number;
  size: number;
  rot: number;
  rotSpeed: number;
  spin: number;
  spinSpeed: number;
  swayAmp: number;
  swayFreq: number;
  swayPhase: number;
  color: string;
  shade: string;
}

interface MatrixBitParticle {
  kind: 'matrix_bit';
  x: number;
  y: number;
  vy: number;
  age: number;
  life: number;
  w: number;
  h: number;
  isDash: boolean;
  flickerPhase: number;
  flickerRate: number;
  color: string;
}

interface ScanbarParticle {
  kind: 'scanbar';
  x: number;
  y: number;
  age: number;
  life: number;
  halfWidth: number;
  color: string;
}

interface BoltParticle {
  kind: 'bolt';
  points: Array<{ x: number; y: number }>;
  age: number;
  life: number;
  width: number;
  color: string;
  glowColor: string;
}

type Particle =
  | SparkParticle
  | FlashParticle
  | RippleParticle
  | DropletParticle
  | PlasmaRingParticle
  | StarGlintParticle
  | PetalParticle
  | MatrixBitParticle
  | ScanbarParticle
  | BoltParticle;

const MAX_PARTICLES = 260;

function rand(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function easeOutCubic(t: number): number {
  return 1 - (1 - t) * (1 - t) * (1 - t);
}

function easeOutQuart(t: number): number {
  const u = 1 - t;
  return 1 - u * u * u * u;
}

function drawFourPointStar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  outerR: number,
  rotation: number
): void {
  const innerR = outerR * 0.24;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const r = i % 2 === 0 ? outerR : innerR;
    const angle = (i * Math.PI) / 4;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPetal(
  ctx: CanvasRenderingContext2D,
  p: PetalParticle,
  alpha: number
): void {
  const widthScale = 0.28 + 0.72 * Math.abs(Math.cos(p.spin));
  const w = p.size * 0.62 * widthScale;
  const h = p.size;

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = alpha;

  const grad = ctx.createLinearGradient(0, -h, 0, h * 0.6);
  grad.addColorStop(0, p.color);
  grad.addColorStop(1, p.shade);
  ctx.fillStyle = grad;

  ctx.beginPath();
  ctx.moveTo(0, h * 0.55);
  ctx.bezierCurveTo(-w * 1.3, h * 0.15, -w * 1.25, -h * 0.75, -w * 0.28, -h * 0.85);
  ctx.quadraticCurveTo(0, -h * 0.45, w * 0.28, -h * 0.85);
  ctx.bezierCurveTo(w * 1.25, -h * 0.75, w * 1.3, h * 0.15, 0, h * 0.55);
  ctx.closePath();
  ctx.fill();

  ctx.restore();
}

function spawnParticles(
  effect: KeyEffectId,
  x: number,
  y: number,
  tone: KeyEffectTone,
  isDark: boolean,
  reducedMotion: boolean
): Particle[] {
  if (effect === 'none') return [];
  const out: Particle[] = [];

  if (reducedMotion) {
    // Honor prefers-reduced-motion with a single calm soft pulse.
    const pulseColor =
      tone === 'error'
        ? isDark
          ? 'rgba(255, 105, 97, 0.55)'
          : 'rgba(224, 52, 43, 0.4)'
        : tone === 'teal'
          ? isDark
            ? 'rgba(72, 200, 178, 0.55)'
            : 'rgba(20, 150, 140, 0.38)'
          : isDark
            ? 'rgba(255, 145, 96, 0.55)'
            : 'rgba(232, 83, 27, 0.38)';
    out.push({
      kind: 'flash',
      x,
      y,
      age: 0,
      life: 0.24,
      maxRadius: 24,
      color: pulseColor
    });
    return out;
  }

  if (effect === 'spark_firework') {
    const palette =
      tone === 'error'
        ? isDark
          ? ['#ff6b6b', '#ff8787', '#ffa94d', '#ffd8a8']
          : ['#dc2626', '#e0342b', '#f97316', '#f59e0b']
        : tone === 'teal'
          ? isDark
            ? ['#5eead4', '#2dd4bf', '#38bdf8', '#e0f2fe']
            : ['#0d9488', '#0284c7', '#14b8a6', '#f59e0b']
          : isDark
            ? ['#ff7845', '#ff9f43', '#ffd43b', '#fff3bf']
            : ['#ea580c', '#f97316', '#d97706', '#f59e0b'];

    const flashColor =
      tone === 'error'
        ? isDark
          ? 'rgba(255, 107, 107, 0.65)'
          : 'rgba(224, 52, 43, 0.35)'
        : tone === 'teal'
          ? isDark
            ? 'rgba(94, 234, 212, 0.6)'
            : 'rgba(13, 148, 136, 0.32)'
          : isDark
            ? 'rgba(255, 179, 64, 0.68)'
            : 'rgba(249, 115, 22, 0.34)';

    out.push({
      kind: 'flash',
      x,
      y,
      age: 0,
      life: 0.2,
      maxRadius: 30,
      color: flashColor
    });

    const count = 16;
    for (let i = 0; i < count; i++) {
      const baseAngle = (Math.PI * 2 * i) / count + rand(-0.22, 0.22);
      // Slight upward bias so sparks clear the bottom keycap bezel naturally.
      const speed = rand(72, 168);
      const sx = x + Math.cos(baseAngle) * rand(4, 11);
      const sy = y + Math.sin(baseAngle) * rand(4, 11);
      const color = pick(palette);
      out.push({
        kind: 'spark',
        x: sx,
        y: sy,
        px: sx,
        py: sy,
        vx: Math.cos(baseAngle) * speed,
        vy: Math.sin(baseAngle) * speed - rand(14, 38),
        age: 0,
        life: rand(0.32, 0.56),
        size: rand(1.8, 3.1),
        color,
        coreColor: isDark ? '#fff9db' : '#ffffff',
        gravity: rand(170, 260),
        drag: rand(0.91, 0.945)
      });
    }
    return out;
  }

  if (effect === 'aqua_ripple') {
    const colors =
      tone === 'error'
        ? isDark
          ? ['#ff8787', '#ffa8a8']
          : ['#dc2626', '#f97316']
        : tone === 'teal'
          ? isDark
            ? ['#5eead4', '#67e8f9']
            : ['#0f766e', '#0891b2']
          : isDark
            ? ['#38bdf8', '#2dd4bf']
            : ['#0284c7', '#0d9488'];

    for (let i = 0; i < 3; i++) {
      out.push({
        kind: 'ripple',
        x,
        y,
        age: 0,
        delay: i * 0.075,
        life: 0.56 + i * 0.08,
        startR: 9 + i * 2,
        endR: 54 + i * 11,
        lineWidth: 2.6 - i * 0.55,
        color: colors[i % 2],
        accentColor: colors[(i + 1) % 2],
        withFill: i === 0
      });
    }
    for (let i = 0; i < 4; i++) {
      const angle = rand(-Math.PI * 0.95, -Math.PI * 0.05);
      const speed = rand(28, 62);
      out.push({
        kind: 'droplet',
        x: x + Math.cos(angle) * 10,
        y: y + Math.sin(angle) * 8,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 18,
        age: 0,
        life: rand(0.32, 0.48),
        radius: rand(1.6, 2.7),
        color: colors[i % 2]
      });
    }
    return out;
  }

  if (effect === 'plasma_ring') {
    const primary =
      tone === 'error'
        ? isDark
          ? '#ff5c54'
          : '#e11d48'
        : tone === 'teal'
          ? isDark
            ? '#2dd4bf'
            : '#0d9488'
          : isDark
            ? '#818cf8'
            : '#4f46e5';
    const secondary =
      tone === 'error'
        ? isDark
          ? '#ffb340'
          : '#ea580c'
        : tone === 'teal'
          ? isDark
            ? '#38bdf8'
            : '#0284c7'
          : isDark
            ? '#f472b6'
            : '#db2777';

    out.push({
      kind: 'flash',
      x,
      y,
      age: 0,
      life: 0.16,
      maxRadius: 28,
      color: isDark ? 'rgba(165, 180, 252, 0.5)' : 'rgba(99, 102, 241, 0.24)'
    });
    out.push({
      kind: 'plasma_ring',
      x,
      y,
      age: 0,
      delay: 0,
      life: 0.38,
      startR: 8,
      endR: 56,
      lineWidth: 2.8,
      color: primary
    });
    out.push({
      kind: 'plasma_ring',
      x,
      y,
      age: 0,
      delay: 0.04,
      life: 0.42,
      startR: 6,
      endR: 46,
      lineWidth: 1.8,
      color: secondary
    });

    const starCount = 6;
    const baseRot = rand(0, Math.PI / 3);
    for (let i = 0; i < starCount; i++) {
      const angle = baseRot + (Math.PI * 2 * i) / starCount + rand(-0.18, 0.18);
      const speed = rand(64, 108);
      out.push({
        kind: 'star',
        x: x + Math.cos(angle) * 10,
        y: y + Math.sin(angle) * 10,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: rand(0.32, 0.46),
        size: rand(5.2, 7.8),
        rot: rand(0, Math.PI / 2),
        rotSpeed: rand(-2.8, 2.8),
        color: i % 2 === 0 ? secondary : primary
      });
    }
    return out;
  }

  if (effect === 'sakura_petals') {
    const tones =
      tone === 'error'
        ? isDark
          ? [['#fca5a5', '#f87171'], ['#fecdd3', '#fb7185']]
          : [['#fb7185', '#e11d48'], ['#fda4af', '#f43f5e']]
        : isDark
          ? [
              ['#fce7f3', '#f472b6'],
              ['#fbcfe8', '#ec4899'],
              ['#ffe4e6', '#fb7185']
            ]
          : [
              ['#fbcfe8', '#ec4899'],
              ['#f9a8d4', '#db2777'],
              ['#fecdd3', '#f43f5e']
            ];

    const count = 9;
    for (let i = 0; i < count; i++) {
      const pair = pick(tones);
      const spreadAngle = rand(-Math.PI * 0.92, -Math.PI * 0.08);
      const speed = rand(36, 94);
      const ox = x + rand(-10, 10);
      const oy = y + rand(-6, 6);
      out.push({
        kind: 'petal',
        originX: ox,
        originY: oy,
        x: ox,
        y: oy,
        vx: Math.cos(spreadAngle) * speed + rand(6, 22),
        vy: Math.sin(spreadAngle) * speed - rand(10, 26),
        age: 0,
        life: rand(0.75, 1.15),
        size: rand(5.2, 7.8),
        rot: rand(0, Math.PI * 2),
        rotSpeed: rand(-3.4, 3.4),
        spin: rand(0, Math.PI * 2),
        spinSpeed: rand(4.5, 8.2),
        swayAmp: rand(7, 15),
        swayFreq: rand(4.5, 7.5),
        swayPhase: rand(0, Math.PI * 2),
        color: pair[0],
        shade: pair[1]
      });
    }
    return out;
  }

  if (effect === 'starlight_burst') {
    const palette =
      tone === 'error'
        ? isDark
          ? ['#fb7185', '#fda4af', '#fde68a']
          : ['#e11d48', '#f97316', '#f59e0b']
        : tone === 'teal'
          ? isDark
            ? ['#67e8f9', '#a5f3fc', '#fde68a']
            : ['#0891b2', '#0284c7', '#eab308']
          : isDark
            ? ['#93c5fd', '#c4b5fd', '#fde68a', '#ffffff']
            : ['#2563eb', '#6366f1', '#d97706', '#0ea5e9'];
    out.push({
      kind: 'flash',
      x,
      y,
      age: 0,
      life: 0.24,
      maxRadius: 34,
      color: isDark ? 'rgba(147, 197, 253, 0.45)' : 'rgba(59, 130, 246, 0.26)'
    });
    for (let i = 0; i < 12; i++) {
      const ang = (Math.PI * 2 * i) / 12 + rand(-0.24, 0.24);
      const spd = rand(48, 128);
      out.push({
        kind: 'star',
        x: x + Math.cos(ang) * rand(3, 9),
        y: y + Math.sin(ang) * rand(3, 9),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - rand(12, 28),
        age: 0,
        life: rand(0.42, 0.78),
        size: rand(4.2, 8.2),
        rot: rand(0, Math.PI),
        rotSpeed: rand(-4.5, 4.5),
        color: pick(palette)
      });
    }
    return out;
  }

  if (effect === 'ink_splash') {
    const primary =
      tone === 'error'
        ? isDark
          ? '#f87171'
          : '#b91c1c'
        : tone === 'teal'
          ? isDark
            ? '#5eead4'
            : '#115e59'
          : isDark
            ? '#cbd5e1'
            : '#1e293b';
    const secondary =
      tone === 'error'
        ? '#ef4444'
        : isDark
          ? '#94a3b8'
          : '#475569';
    for (let i = 0; i < 2; i++) {
      out.push({
        kind: 'ripple',
        x,
        y,
        age: 0,
        delay: i * 0.08,
        life: 0.56 + i * 0.14,
        startR: 6 + i * 4,
        endR: 44 + i * 18,
        lineWidth: 2.2 - i * 0.6,
        color: primary,
        accentColor: secondary,
        withFill: i === 0
      });
    }
    for (let i = 0; i < 12; i++) {
      const ang = rand(0, Math.PI * 2);
      const spd = rand(52, 138);
      out.push({
        kind: 'droplet',
        x: x + Math.cos(ang) * rand(4, 10),
        y: y + Math.sin(ang) * rand(4, 10),
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - rand(18, 42),
        age: 0,
        life: rand(0.32, 0.58),
        radius: rand(1.6, 3.8),
        color: i % 3 === 0 ? secondary : primary
      });
    }
    return out;
  }

  if (effect === 'lightning_arc') {
    const boltColor =
      tone === 'error'
        ? isDark
          ? '#fca5a5'
          : '#dc2626'
        : tone === 'teal'
          ? isDark
            ? '#a5f3fc'
            : '#0891b2'
          : isDark
            ? '#e9d5ff'
            : '#7c3aed';
    const glowColor =
      tone === 'error'
        ? '#ef4444'
        : isDark
          ? '#22d3ee'
          : '#06b6d4';
    out.push({
      kind: 'plasma_ring',
      x,
      y,
      age: 0,
      delay: 0,
      life: 0.28,
      startR: 6,
      endR: 38,
      lineWidth: 1.8,
      color: glowColor
    });
    const boltCount = 4;
    for (let b = 0; b < boltCount; b++) {
      const baseAng = (Math.PI * 2 * b) / boltCount + rand(-0.45, 0.45);
      const totalLen = rand(34, 58);
      const segs = 5;
      const pts: Array<{ x: number; y: number }> = [{ x, y }];
      for (let s = 1; s <= segs; s++) {
        const ratio = s / segs;
        const jitter = s === segs ? 0 : rand(-10, 10);
        const px = x + Math.cos(baseAng) * totalLen * ratio - Math.sin(baseAng) * jitter;
        const py = y + Math.sin(baseAng) * totalLen * ratio + Math.cos(baseAng) * jitter;
        pts.push({ x: px, y: py });
      }
      out.push({
        kind: 'bolt',
        points: pts,
        age: 0,
        life: rand(0.16, 0.26),
        width: rand(1.4, 2.2),
        color: boltColor,
        glowColor
      });
    }
    return out;
  }

  // cyber_matrix
  const matPalette =
    tone === 'error'
      ? isDark
        ? ['#ff6b6b', '#ff8787', '#ffa94d']
        : ['#dc2626', '#ef4444', '#ea580c']
      : tone === 'teal'
        ? isDark
          ? ['#5eead4', '#22d3ee', '#34d399']
          : ['#0f766e', '#0891b2', '#059669']
        : isDark
          ? ['#2dd4bf', '#34d399', '#22d3ee']
          : ['#0d9488', '#059669', '#0284c7'];

  out.push({
    kind: 'scanbar',
    x,
    y: y + 6,
    age: 0,
    life: 0.24,
    halfWidth: 26,
    color: matPalette[0]
  });

  const bitCount = 15;
  for (let i = 0; i < bitCount; i++) {
    const lane = Math.round(rand(-3, 3)) * 6.5;
    const isDash = i % 3 === 0;
    out.push({
      kind: 'matrix_bit',
      x: x + lane + rand(-1.5, 1.5),
      y: y + rand(-6, 8),
      vy: -rand(55, 145),
      age: 0,
      life: rand(0.32, 0.62),
      w: isDash ? 2 : rand(2.6, 4.2),
      h: isDash ? rand(10, 18) : rand(2.6, 4.2),
      isDash,
      flickerPhase: rand(0, Math.PI * 2),
      flickerRate: rand(24, 42),
      color: pick(matPalette)
    });
  }
  return out;
}

export const KeyEffectCanvas = forwardRef<KeyEffectCanvasHandle, KeyEffectCanvasProps>(
  function KeyEffectCanvas({ effect, theme = 'light', className }, ref) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const particlesRef = useRef<Particle[]>([]);
    const rafRef = useRef<number | null>(null);
    const lastTimeRef = useRef<number>(0);
    const sizeRef = useRef<{ w: number; h: number; dpr: number }>({ w: 0, h: 0, dpr: 1 });
    const effectRef = useRef<KeyEffectId>(effect);
    const themeRef = useRef<'light' | 'dark'>(theme);
    const reducedMotionRef = useRef<boolean>(false);

    useEffect(() => {
      effectRef.current = effect;
    }, [effect]);

    useEffect(() => {
      themeRef.current = theme;
    }, [theme]);

    useEffect(() => {
      if (typeof window === 'undefined' || !window.matchMedia) return;
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      reducedMotionRef.current = mq.matches;
      const onChange = (e: MediaQueryListEvent) => {
        reducedMotionRef.current = e.matches;
      };
      mq.addEventListener?.('change', onChange);
      return () => mq.removeEventListener?.('change', onChange);
    }, []);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const parent = canvas.parentElement;
      if (!parent) return;

      const syncSize = () => {
        const rect = parent.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(rect.width));
        const h = Math.max(1, Math.round(rect.height));
        sizeRef.current = { w, h, dpr };
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(h * dpr);
        canvas.style.width = `${w}px`;
        canvas.style.height = `${h}px`;
      };

      syncSize();
      const observer = new ResizeObserver(syncSize);
      observer.observe(parent);

      return () => {
        observer.disconnect();
        if (rafRef.current !== null) {
          cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        particlesRef.current = [];
      };
    }, []);

    const ensureLoopRef = useRef<() => void>(() => {});

    useEffect(() => {
      const renderFrame = (now: number) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          rafRef.current = null;
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          rafRef.current = null;
          return;
        }

        const dt = Math.min(0.05, Math.max(0.001, (now - lastTimeRef.current) / 1000));
        lastTimeRef.current = now;

        const { w, h, dpr } = sizeRef.current;
        const isDark = themeRef.current === 'dark';

        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);

        const active = particlesRef.current;
        let writeIdx = 0;

        for (let i = 0; i < active.length; i++) {
          const p = active[i];
          p.age += dt;

          if (p.kind === 'ripple' || p.kind === 'plasma_ring') {
            if (p.age < p.delay) {
              active[writeIdx++] = p;
              continue;
            }
            const localAge = p.age - p.delay;
            if (localAge >= p.life) continue;
            const t = localAge / p.life;
            const eased = p.kind === 'ripple' ? easeOutCubic(t) : easeOutQuart(t);
            const r = p.startR + (p.endR - p.startR) * eased;
            const alpha = (1 - t) * (1 - t) * (isDark ? 0.92 : 0.78);

            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            if (p.kind === 'ripple' && p.withFill) {
              const fillGrad = ctx.createRadialGradient(p.x, p.y, r * 0.25, p.x, p.y, r);
              fillGrad.addColorStop(0, 'rgba(0,0,0,0)');
              fillGrad.addColorStop(0.75, p.color);
              fillGrad.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.globalAlpha = alpha * 0.2;
              ctx.fillStyle = fillGrad;
              ctx.beginPath();
              ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
              ctx.fill();
            }

            ctx.globalAlpha = alpha;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(0.7, p.lineWidth * (1 - t * 0.55));
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.stroke();

            if (p.kind === 'ripple' && r > 12) {
              ctx.globalAlpha = alpha * 0.45;
              ctx.strokeStyle = p.accentColor;
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.arc(p.x, p.y, r * 0.84, 0, Math.PI * 2);
              ctx.stroke();
            }
            ctx.restore();

            active[writeIdx++] = p;
            continue;
          }

          if (p.age >= p.life) continue;
          const t = p.age / p.life;

          if (p.kind === 'flash') {
            const alpha = (1 - t) * (1 - t);
            const r = p.maxRadius * (0.35 + 0.65 * easeOutCubic(t));
            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
            grad.addColorStop(0, p.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.globalAlpha = alpha;
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(p.x, p.y, r, 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (p.kind === 'spark') {
            const dragFactor = Math.pow(p.drag, dt * 60);
            p.px = p.x;
            p.py = p.y;
            p.vx *= dragFactor;
            p.vy = p.vy * dragFactor + p.gravity * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;

            const alpha = (1 - t) * (1 - t * 0.25);
            const tx = p.x - p.vx * 0.048;
            const ty = p.y - p.vy * 0.048;

            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            ctx.globalAlpha = alpha * (isDark ? 0.92 : 0.85);
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(1, p.size * (1 - t * 0.5));
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(tx, ty);
            ctx.lineTo(p.x, p.y);
            ctx.stroke();

            ctx.fillStyle = p.coreColor;
            ctx.globalAlpha = alpha * 0.95;
            ctx.beginPath();
            ctx.arc(p.x, p.y, Math.max(0.8, p.size * 0.45 * (1 - t * 0.4)), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (p.kind === 'droplet') {
            p.vy += 120 * dt;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            const alpha = (1 - t) * (isDark ? 0.88 : 0.72);
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, p.radius * (1 - t * 0.35), 0, Math.PI * 2);
            ctx.fill();
            ctx.restore();
          } else if (p.kind === 'star') {
            const drag = Math.pow(0.92, dt * 60);
            p.vx *= drag;
            p.vy *= drag;
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.rot += p.rotSpeed * dt;
            // Pop scale: grow sharply then taper cleanly to zero.
            const scale = t < 0.28 ? easeOutCubic(t / 0.28) * 1.15 : 1.15 * (1 - (t - 0.28) / 0.72);
            const alpha = 1 - t * t;
            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            drawFourPointStar(ctx, p.x, p.y, Math.max(0.5, p.size * scale), p.rot);
            ctx.restore();
          } else if (p.kind === 'petal') {
            const drag = Math.pow(0.96, dt * 60);
            p.vx *= drag;
            p.vy = p.vy * drag + 68 * dt;
            p.originX += p.vx * dt;
            p.originY += p.vy * dt;
            p.x = p.originX + Math.sin(p.age * p.swayFreq + p.swayPhase) * p.swayAmp;
            p.y = p.originY;
            p.rot += p.rotSpeed * dt;
            p.spin += p.spinSpeed * dt;
            const alpha = t < 0.12 ? t / 0.12 : 1 - (t - 0.12) / 0.88;
            drawPetal(ctx, p, Math.max(0, alpha) * (isDark ? 0.92 : 0.86));
          } else if (p.kind === 'matrix_bit') {
            p.y += p.vy * dt;
            p.vy *= Math.pow(0.97, dt * 60);
            const flicker = 0.65 + 0.35 * Math.sin(p.age * p.flickerRate + p.flickerPhase);
            const alpha = (1 - t) * flicker * (isDark ? 0.95 : 0.84);
            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            ctx.globalAlpha = alpha;
            ctx.fillStyle = p.color;
            if (p.isDash) {
              const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y + p.h);
              grad.addColorStop(0, p.color);
              grad.addColorStop(1, 'rgba(0,0,0,0)');
              ctx.fillStyle = grad;
            }
            ctx.fillRect(p.x - p.w * 0.5, p.y - p.h * 0.5, p.w, p.h);
            ctx.restore();
          } else if (p.kind === 'bolt') {
            const alpha = (1 - t) * (t < 0.2 ? 1 : 0.85);
            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.beginPath();
            for (let k = 0; k < p.points.length; k++) {
              const pt = p.points[k];
              if (k === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            }
            ctx.globalAlpha = alpha * 0.45;
            ctx.strokeStyle = p.glowColor;
            ctx.lineWidth = p.width * 2.6;
            ctx.stroke();
            ctx.globalAlpha = alpha;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = p.width;
            ctx.stroke();
            ctx.restore();
          } else if (p.kind === 'scanbar') {
            const halfW = p.halfWidth * (0.4 + 0.8 * easeOutCubic(t));
            const alpha = (1 - t) * (isDark ? 0.8 : 0.58);
            ctx.save();
            ctx.globalCompositeOperation = isDark ? 'lighter' : 'source-over';
            ctx.globalAlpha = alpha;
            const grad = ctx.createLinearGradient(p.x - halfW, p.y, p.x + halfW, p.y);
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(0.5, p.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            ctx.fillStyle = grad;
            ctx.fillRect(p.x - halfW, p.y - 1.2, halfW * 2, 2.4);
            ctx.restore();
          }

          active[writeIdx++] = p;
        }

        active.length = writeIdx;

        if (writeIdx > 0) {
          rafRef.current = requestAnimationFrame(renderFrame);
        } else {
          ctx.clearRect(0, 0, w, h);
          rafRef.current = null;
        }
      };

      ensureLoopRef.current = () => {
        if (rafRef.current !== null) return;
        lastTimeRef.current = performance.now();
        rafRef.current = requestAnimationFrame(renderFrame);
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        trigger(x: number, y: number, tone: KeyEffectTone = 'accent') {
          const activeEffect = effectRef.current;
          if (activeEffect === 'none') return;
          if (!Number.isFinite(x) || !Number.isFinite(y)) return;

          const burst = spawnParticles(
            activeEffect,
            x,
            y,
            tone,
            themeRef.current === 'dark',
            reducedMotionRef.current
          );
          if (burst.length === 0) return;

          const pool = particlesRef.current;
          for (let i = 0; i < burst.length; i++) {
            pool.push(burst[i]);
          }
          if (pool.length > MAX_PARTICLES) {
            pool.splice(0, pool.length - MAX_PARTICLES);
          }
          ensureLoopRef.current();
        }
      }),
      []
    );

    return (
      <canvas
        ref={canvasRef}
        className={className ? `st-key-effect-canvas ${className}` : 'st-key-effect-canvas'}
        aria-hidden="true"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          pointerEvents: 'none',
          zIndex: 8
        }}
      />
    );
  }
);
