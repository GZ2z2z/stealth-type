import { drawMotif, type Motif } from './motifs';
export type KeyEffectTone = 'accent' | 'teal' | 'error';

export type FxKind =
  | 'motif'
  | 'flash'
  | 'ring'
  | 'spark'
  | 'dot'
  | 'petal'
  | 'shard'
  | 'square'
  | 'beam'
  | 'bolt'
  | 'star'
  | 'snow'
  | 'heart'
  | 'ribbon'
  | 'vortex';

export interface FxParticle {
  kind: FxKind;
  motif?: Motif;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ax?: number;
  ay?: number;
  drag?: number;
  age: number;
  life: number;
  delay?: number;
  size: number;
  sizeEnd?: number;
  rot?: number;
  vrot?: number;
  color: string;
  color2?: string;
  alpha: number;
  lineWidth?: number;
  ellipseY?: number;
  filled?: boolean;
  sway?: number;
  swayFreq?: number;
  points?: Array<{ x: number; y: number }>;
  orbitR?: number;
  orbitAngle?: number;
  orbitSpeed?: number;
  cx?: number;
  cy?: number;
  glow?: boolean;
}

export const rand = (a: number, b: number) => a + Math.random() * (b - a);
export const pick = <T,>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)]!;
export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function drawStar(ctx: CanvasRenderingContext2D, r: number, spikes = 4) {
  const inner = r * 0.3;
  ctx.beginPath();
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? r : inner;
    const ang = (i * Math.PI) / spikes;
    const px = Math.cos(ang) * rad;
    const py = Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
}

function drawSnowflake(ctx: CanvasRenderingContext2D, r: number) {
  ctx.beginPath();
  for (let i = 0; i < 6; i++) {
    const ang = (i * Math.PI) / 3;
    const ex = Math.cos(ang) * r;
    const ey = Math.sin(ang) * r;
    ctx.moveTo(0, 0);
    ctx.lineTo(ex, ey);
    const bx = Math.cos(ang) * r * 0.62;
    const by = Math.sin(ang) * r * 0.62;
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(ang + 0.7) * r * 0.28, by + Math.sin(ang + 0.7) * r * 0.28);
    ctx.moveTo(bx, by);
    ctx.lineTo(bx + Math.cos(ang - 0.7) * r * 0.28, by + Math.sin(ang - 0.7) * r * 0.28);
  }
}

function drawHeart(ctx: CanvasRenderingContext2D, s: number) {
  ctx.beginPath();
  ctx.moveTo(0, s * 0.35);
  ctx.bezierCurveTo(-s * 0.9, -s * 0.25, -s * 0.55, -s * 0.95, 0, -s * 0.42);
  ctx.bezierCurveTo(s * 0.55, -s * 0.95, s * 0.9, -s * 0.25, 0, s * 0.35);
  ctx.closePath();
}

export function stepAndDrawParticle(ctx: CanvasRenderingContext2D, p: FxParticle, dt: number): boolean {
  if (p.delay && p.delay > 0) {
    p.delay -= dt;
    return true;
  }
  p.age += dt;
  if (p.age >= p.life) return false;
  const t = clamp01(p.age / p.life);
  const easeOut = 1 - Math.pow(1 - t, 3);

  if (p.kind === 'vortex') {
    const cx = p.cx ?? p.x;
    const cy = p.cy ?? p.y;
    const baseR = p.orbitR ?? 28;
    const ang = (p.orbitAngle ?? 0) + (p.orbitSpeed ?? 8) * dt;
    p.orbitAngle = ang;
    // Inward spiral then gentle pop out near end
    const r = t < 0.7 ? baseR * (1 - (t / 0.7) * 0.85) : baseR * 0.15 + ((t - 0.7) / 0.3) * baseR * 1.1;
    p.x = cx + Math.cos(ang) * r;
    p.y = cy + Math.sin(ang) * r * 0.65;
  } else {
    if (p.drag) {
      const f = Math.pow(p.drag, dt * 60);
      p.vx *= f;
      p.vy *= f;
    }
    if (p.ax) p.vx += p.ax * dt;
    if (p.ay) p.vy += p.ay * dt;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    if (p.sway && p.swayFreq) {
      p.x += Math.sin(p.age * p.swayFreq) * p.sway * dt;
    }
    if (p.vrot) p.rot = (p.rot ?? 0) + p.vrot * dt;
  }

  const alpha = p.alpha * (1 - t);
  if (alpha <= 0.008) return true;
  const sz = p.sizeEnd !== undefined ? p.size + (p.sizeEnd - p.size) * easeOut : p.size;

  ctx.save();
  ctx.globalAlpha = clamp01(alpha);

  switch (p.kind) {
    case 'motif': {
      if (p.motif) {
        ctx.translate(p.x, p.y);
        ctx.scale(sz, sz);
        drawMotif(ctx, p.motif, t, p.color, p.color2 ?? p.color);
      }
      break;
    }
    case 'flash': {
      const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, Math.max(1, sz));
      grad.addColorStop(0, p.color);
      grad.addColorStop(0.55, p.color2 ?? p.color);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1, sz), 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'ring': {
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(0.6, (p.lineWidth ?? 2) * (1 - t * 0.7));
      ctx.beginPath();
      ctx.ellipse(p.x, p.y, Math.max(1, sz), Math.max(1, sz * (p.ellipseY ?? 1)), p.rot ?? 0, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
    case 'spark': {
      const len = Math.max(3, sz * (1 - t * 0.45));
      const ang = Math.atan2(p.vy, p.vx);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = p.lineWidth ?? 2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - Math.cos(ang) * len, p.y - Math.sin(ang) * len);
      ctx.lineTo(p.x, p.y);
      ctx.stroke();
      break;
    }
    case 'dot':
    case 'vortex': {
      if (p.filled === false) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.lineWidth ?? 1.4;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.8, sz), 0, Math.PI * 2);
        ctx.stroke();
        if (p.color2) {
          ctx.fillStyle = p.color2;
          ctx.globalAlpha = clamp01(alpha * 0.45);
          ctx.beginPath();
          ctx.arc(p.x - sz * 0.3, p.y - sz * 0.3, Math.max(0.6, sz * 0.25), 0, Math.PI * 2);
          ctx.fill();
        }
      } else {
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, Math.max(0.6, sz), 0, Math.PI * 2);
        ctx.fill();
      }
      break;
    }
    case 'petal': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      const wScale = 0.45 + 0.55 * Math.abs(Math.cos(p.age * 5));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.ellipse(0, 0, Math.max(1, sz * 0.55 * wScale), Math.max(1, sz), 0, 0, Math.PI * 2);
      ctx.fill();
      break;
    }
    case 'shard': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.moveTo(0, -sz);
      ctx.lineTo(sz * 0.58, sz * 0.4);
      ctx.lineTo(-sz * 0.45, sz * 0.65);
      ctx.closePath();
      ctx.fill();
      if (p.color2) {
        ctx.strokeStyle = p.color2;
        ctx.lineWidth = 0.9;
        ctx.stroke();
      }
      break;
    }
    case 'square': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      ctx.fillStyle = p.color;
      ctx.fillRect(-sz / 2, -sz / 2, sz, sz);
      break;
    }
    case 'beam': {
      const grad = ctx.createLinearGradient(p.x, p.y, p.x, p.y - sz);
      grad.addColorStop(0, p.color);
      grad.addColorStop(1, 'transparent');
      ctx.fillStyle = grad;
      const bw = p.lineWidth ?? 2.4;
      ctx.fillRect(p.x - bw / 2, p.y - sz, bw, sz);
      break;
    }
    case 'bolt': {
      if (p.points && p.points.length > 1) {
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.lineWidth ?? 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(p.points[0]!.x, p.points[0]!.y);
        for (let i = 1; i < p.points.length; i++) {
          ctx.lineTo(p.points[i]!.x, p.points[i]!.y);
        }
        ctx.stroke();
      }
      break;
    }
    case 'star': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      drawStar(ctx, Math.max(1, sz), 4);
      ctx.fillStyle = p.color;
      ctx.fill();
      break;
    }
    case 'snow': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      ctx.strokeStyle = p.color;
      ctx.lineWidth = 1.2;
      drawSnowflake(ctx, Math.max(1.5, sz));
      ctx.stroke();
      break;
    }
    case 'heart': {
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot ?? 0);
      drawHeart(ctx, Math.max(2, sz));
      ctx.fillStyle = p.color;
      ctx.fill();
      break;
    }
    case 'ribbon': {
      const span = sz;
      const curve = Math.sin(t * Math.PI) * 14;
      ctx.strokeStyle = p.color;
      ctx.lineWidth = Math.max(1.2, (p.lineWidth ?? 3.5) * (1 - t * 0.5));
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p.x - span * 0.6, p.y + (p.ellipseY ?? 0.5) * 6);
      ctx.quadraticCurveTo(p.x, p.y - curve, p.x + span * 0.6, p.y - (p.ellipseY ?? 0.5) * 6);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
  return true;
}
