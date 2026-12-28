import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { KEY_EFFECT_OPTIONS, type KeyEffectOptionMeta } from '../effects/catalog';
import { type FxParticle, type KeyEffectTone, stepAndDrawParticle } from '../effects/primitives';
import { spawnEffect } from '../effects/spawners';
import type { KeyEffectId } from '../types';

export { KEY_EFFECT_OPTIONS, type KeyEffectOptionMeta, type KeyEffectTone };

export interface KeyEffectCanvasHandle {
  trigger: (x: number, y: number, tone?: KeyEffectTone) => void;
}

interface KeyEffectCanvasProps {
  effect: KeyEffectId;
  theme?: 'light' | 'dark';
  intensity?: number;
  cpm?: number;
  flowLevel?: number;
  className?: string;
}

const MAX_PARTICLES = 280;

export const KeyEffectCanvas = forwardRef<KeyEffectCanvasHandle, KeyEffectCanvasProps>(
  function KeyEffectCanvas(
    { effect, theme = 'light', intensity = 0.85, cpm = 0, flowLevel = 0, className },
    ref
  ) {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const particlesRef = useRef<FxParticle[]>([]);
    const rafRef = useRef<number | null>(null);
    const lastTimeRef = useRef<number>(0);
    const effectRef = useRef<KeyEffectId>(effect);
    const themeRef = useRef<'light' | 'dark'>(theme);
    const intensityRef = useRef<number>(intensity);
    const cpmRef = useRef<number>(cpm);
    const flowLevelRef = useRef<number>(flowLevel);
    const reducedMotionRef = useRef(false);

    effectRef.current = effect;
    themeRef.current = theme;
    intensityRef.current = Math.min(1, Math.max(0.3, intensity));
    cpmRef.current = cpm;
    flowLevelRef.current = flowLevel;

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
      return () => {
        if (rafRef.current !== null) {
          window.cancelAnimationFrame(rafRef.current);
          rafRef.current = null;
        }
        particlesRef.current = [];
      };
    }, []);

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const syncSize = () => {
        const parent = canvas.parentElement;
        if (!parent) return;
        const rect = parent.getBoundingClientRect();
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const w = Math.max(1, Math.round(rect.width * dpr));
        const h = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
      };
      syncSize();
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(syncSize) : null;
      if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
      window.addEventListener('resize', syncSize);
      return () => {
        ro?.disconnect();
        window.removeEventListener('resize', syncSize);
      };
    }, []);

    const ensureLoop = () => {
      if (rafRef.current !== null) return;
      lastTimeRef.current = performance.now();
      const tick = (now: number) => {
        const canvas = canvasRef.current;
        if (!canvas) {
          rafRef.current = null;
          return;
        }
        if (document.hidden || canvas.width < 2 || canvas.height < 2) {
          particlesRef.current.length = 0;
          rafRef.current = null;
          canvas.getContext('2d')?.clearRect(0, 0, canvas.width, canvas.height);
          return;
        }
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          rafRef.current = null;
          return;
        }
        const dt = Math.min(0.05, Math.max(0.004, (now - lastTimeRef.current) / 1000));
        lastTimeRef.current = now;

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        let alive = 0;
        const list = particlesRef.current;
        for (let i = 0; i < list.length; i++) {
          const p = list[i]!;
          if (stepAndDrawParticle(ctx, p, dt)) {
            list[alive++] = p;
          }
        }
        list.length = alive;

        if (alive > 0) {
          rafRef.current = window.requestAnimationFrame(tick);
        } else {
          rafRef.current = null;
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      };
      rafRef.current = window.requestAnimationFrame(tick);
    };

    useImperativeHandle(
      ref,
      () => ({
        trigger: (x: number, y: number, tone: KeyEffectTone = 'accent') => {
          const activeEffect = effectRef.current;
          if (activeEffect === 'none' || !Number.isFinite(x) || !Number.isFinite(y)) return;
          if (reducedMotionRef.current && activeEffect !== 'soft_glow' && activeEffect !== 'amber_pulse') {
            return;
          }
          const spawned = spawnEffect(activeEffect, x, y, tone, themeRef.current);
          if (spawned.length === 0) return;
          const speedAttenuation =
            cpmRef.current > 450
              ? Math.max(0.45, 1 - (cpmRef.current - 450) / 550)
              : 1;
          const flowBoost = 1 + Math.min(3, Math.max(0, flowLevelRef.current)) * 0.06;
          const alphaScale = Math.min(0.92, intensityRef.current * speedAttenuation * flowBoost);
          for (const p of spawned) {
            p.alpha *= alphaScale;
          }
          const keepCount =
            intensityRef.current < 0.65
              ? Math.max(1, Math.ceil(spawned.length * intensityRef.current))
              : spawned.length;
          const pool = particlesRef.current;
          if (keepCount >= spawned.length) {
            pool.push(...spawned);
          } else {
            const step = spawned.length / keepCount;
            for (let i = 0; i < keepCount; i++) {
              pool.push(spawned[Math.min(spawned.length - 1, Math.floor(i * step))]!);
            }
          }
          if (pool.length > MAX_PARTICLES) {
            pool.splice(0, pool.length - MAX_PARTICLES);
          }
          ensureLoop();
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
          zIndex: 6
        }}
      />
    );
  }
);
