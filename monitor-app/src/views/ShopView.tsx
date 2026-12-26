import {
  Check,
  Coins,
  CornerDownLeft,
  Frame,
  Hand,
  Palette,
  Play,
  Shield,
  Sparkles,
  Store,
  Volume2
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KEY_EFFECT_OPTIONS,
  KeyEffectCanvas,
  type KeyEffectCanvasHandle,
  type KeyEffectTone
} from '../components/KeyEffectCanvas';
import type { KeyEffectId, ProgressionOverview, RewardCategory, RewardItem } from '../types';

export interface ShopViewProps {
  progression: ProgressionOverview | null;
  theme: 'light' | 'dark';
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onPurchase: (itemId: string) => Promise<void>;
  onEquip: (itemId: string) => Promise<void>;
}

const SHOP_CATEGORIES: Array<{ id: 'all' | RewardCategory; label: string }> = [
  { id: 'all', label: '全部' },
  { id: 'key_effect', label: '按键特效' },
  { id: 'hand_material', label: '3D 手部材质' },
  { id: 'sound_pack', label: '机械轴音效' },
  { id: 'desk_theme', label: '桌面主题' },
  { id: 'rank_frame', label: '段位框' },
  { id: 'consumable', label: '道具' }
];

const CATEGORY_LABEL: Record<RewardCategory, string> = {
  key_effect: '按键特效',
  hand_material: '3D 手部材质',
  sound_pack: '机械轴音效',
  desk_theme: '桌面主题',
  rank_frame: '段位框',
  consumable: '实用道具'
};

const PREVIEW_KEYS = [
  { code: 'KeyW', label: 'W', tone: 'accent' as KeyEffectTone },
  { code: 'KeyE', label: 'E', tone: 'accent' as KeyEffectTone },
  { code: 'KeyR', label: 'R', tone: 'accent' as KeyEffectTone },
  { code: 'Enter', label: '↵', tone: 'teal' as KeyEffectTone }
] as const;

const SWATCH_STYLES: Record<string, { bg: string; ring: string }> = {
  // key_effect
  none: { bg: 'linear-gradient(135deg, #cbd5e1, #94a3b8)', ring: 'rgba(148,163,184,0.4)' },
  aqua_ripple: { bg: 'linear-gradient(135deg, #0d9488, #38bdf8)', ring: 'rgba(13,148,136,0.45)' },
  spark_firework: { bg: 'linear-gradient(135deg, #ff632a, #ffb340)', ring: 'rgba(255,99,42,0.5)' },
  plasma_ring: { bg: 'linear-gradient(135deg, #6366f1, #ec4899)', ring: 'rgba(99,102,241,0.48)' },
  sakura_petals: { bg: 'linear-gradient(135deg, #f472b6, #fda4af)', ring: 'rgba(244,114,182,0.48)' },
  cyber_matrix: { bg: 'linear-gradient(135deg, #0f766e, #34d399)', ring: 'rgba(20,184,166,0.5)' },
  // hand_material
  frost: { bg: 'linear-gradient(135deg, #e2e8f0, #f8fafc)', ring: 'rgba(148,163,184,0.45)' },
  aurora: { bg: 'linear-gradient(135deg, #2dd4bf, #0ea5e9)', ring: 'rgba(45,212,191,0.5)' },
  ember: { bg: 'linear-gradient(135deg, #ea580c, #fbbf24)', ring: 'rgba(234,88,12,0.5)' },
  obsidian_gold: { bg: 'linear-gradient(135deg, #1e293b, #d97706)', ring: 'rgba(217,119,6,0.5)' },
  // desk_theme
  porcelain: { bg: 'linear-gradient(135deg, #ffffff, #e2e8f0)', ring: 'rgba(148,163,184,0.4)' },
  matcha: { bg: 'linear-gradient(135deg, #6b8f71, #c7d9c0)', ring: 'rgba(107,143,113,0.48)' },
  graphite: { bg: 'linear-gradient(135deg, #334155, #64748b)', ring: 'rgba(71,85,105,0.45)' },
  sunset: { bg: 'linear-gradient(135deg, #fb923c, #f43f5e)', ring: 'rgba(251,146,60,0.48)' },
  // sound_pack
  thock: { bg: 'linear-gradient(135deg, #475569, #94a3b8)', ring: 'rgba(71,85,105,0.42)' },
  click: { bg: 'linear-gradient(135deg, #0284c7, #38bdf8)', ring: 'rgba(2,132,199,0.45)' },
  soft: { bg: 'linear-gradient(135deg, #94a3b8, #cbd5e1)', ring: 'rgba(148,163,184,0.38)' },
  marble: { bg: 'linear-gradient(135deg, #14b8a6, #a7f3d0)', ring: 'rgba(20,184,166,0.45)' },
  tactile: { bg: 'linear-gradient(135deg, #d97706, #fde68a)', ring: 'rgba(217,119,6,0.45)' },
  // rank_frame
  default: { bg: 'linear-gradient(135deg, #94a3b8, #e2e8f0)', ring: 'rgba(148,163,184,0.42)' },
  ember_ring: { bg: 'linear-gradient(135deg, #ff632a, #fb923c)', ring: 'rgba(255,99,42,0.5)' },
  teal_prism: { bg: 'linear-gradient(135deg, #0d9488, #2dd4bf)', ring: 'rgba(13,148,136,0.5)' },
  obsidian_crown: { bg: 'linear-gradient(135deg, #111827, #f59e0b)', ring: 'rgba(245,158,11,0.55)' },
  // consumable
  streak_shield: { bg: 'linear-gradient(135deg, #3b82f6, #14b8a6)', ring: 'rgba(59,130,246,0.48)' }
};

const SHOP_SCOPED_CSS = `
.shopv-page {
  display: flex;
  flex-direction: column;
  gap: 18px;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding-bottom: 24px;
}

.shopv-hero {
  border-radius: var(--radius-card);
  border: 1px solid var(--border-hairline);
  background:
    radial-gradient(circle at 86% 22%, rgba(255, 99, 42, 0.14), transparent 44%),
    radial-gradient(circle at 12% 84%, rgba(20, 150, 140, 0.12), transparent 42%),
    var(--bg-card);
  box-shadow: var(--shadow-card);
  padding: 22px 24px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}
[data-theme="dark"] .shopv-hero {
  background:
    radial-gradient(circle at 86% 22%, rgba(255, 120, 69, 0.15), transparent 46%),
    radial-gradient(circle at 12% 84%, rgba(72, 200, 178, 0.12), transparent 44%),
    var(--bg-card);
}

.shopv-hero-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 14px;
}

.shopv-title-group {
  display: flex;
  align-items: center;
  gap: 14px;
}

.shopv-hero-badge {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid rgba(255, 99, 42, 0.3);
}

.shopv-title {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
  color: var(--text-primary);
}

.shopv-subtitle {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-muted);
}

.shopv-balance-pill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 9px 18px;
  border-radius: 999px;
  background: linear-gradient(135deg, rgba(255, 179, 64, 0.2), rgba(255, 99, 42, 0.12));
  border: 1px solid rgba(245, 158, 11, 0.48);
  color: var(--text-amber);
  font-weight: 600;
  box-shadow: 0 6px 20px -10px rgba(245, 158, 11, 0.55);
}
.shopv-balance-label {
  font-size: 12px;
  opacity: 0.88;
}
.shopv-balance-val {
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.shopv-equipped-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--border-hairline);
}

.shopv-eq-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  background: var(--bg-elevated);
  border: 1px solid var(--border-hairline);
  font-size: 12px;
  color: var(--text-secondary);
}
.shopv-eq-pill strong {
  color: var(--text-primary);
  font-weight: 600;
}

.shopv-toast {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 10px 15px;
  border-radius: 12px;
  font-size: 13px;
  font-weight: 550;
}
.shopv-toast.is-ok {
  background: var(--green-soft);
  border: 1px solid rgba(20, 150, 140, 0.35);
  color: var(--text-green);
}
.shopv-toast.is-err {
  background: var(--red-soft);
  border: 1px solid rgba(224, 52, 43, 0.35);
  color: var(--text-red);
}

.shopv-tabs {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
  box-shadow: var(--shadow-card);
}

.shopv-tab {
  height: 32px;
  padding: 0 14px;
  border-radius: 999px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 150ms var(--ease), color 150ms var(--ease), border-color 150ms var(--ease);
}
.shopv-tab:hover {
  background: var(--bg-subtle);
  color: var(--text-primary);
}
.shopv-tab.active {
  background: var(--accent-soft);
  border-color: rgba(255, 99, 42, 0.45);
  color: var(--accent);
  font-weight: 600;
}

/* Live Interactive Key Effect Preview Stage */
.shopv-stage-card {
  border-radius: var(--radius-card);
  border: 1px solid var(--border-hairline);
  background: var(--bg-card);
  box-shadow: var(--shadow-card);
  padding: 18px 20px;
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) minmax(300px, 1fr);
  gap: 18px;
  align-items: stretch;
}

.shopv-stage-info {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 12px;
  min-width: 0;
}

.shopv-stage-eyebrow {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.04em;
  color: var(--accent);
}

.shopv-stage-title {
  margin: 4px 0 0;
  font-size: 19px;
  font-weight: 700;
  color: var(--text-primary);
}

.shopv-stage-desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--text-muted);
}

.shopv-effect-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.shopv-fx-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 29px;
  padding: 0 11px;
  border-radius: 999px;
  border: 1px solid var(--border-hairline);
  background: var(--bg-elevated);
  color: var(--text-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  transition: transform 140ms var(--ease), border-color 140ms var(--ease), color 140ms var(--ease);
}
.shopv-fx-pill:hover {
  transform: translateY(-1px);
  color: var(--text-primary);
  border-color: var(--border-strong);
}
.shopv-fx-pill.active {
  border-color: var(--accent);
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.shopv-fx-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.shopv-stage-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.shopv-arena {
  position: relative;
  min-height: 196px;
  border-radius: 15px;
  border: 1px solid var(--border-hairline);
  background:
    radial-gradient(rgba(15, 23, 42, 0.055) 1px, transparent 1px) 0 0 / 16px 16px,
    linear-gradient(145deg, #f8fafc 0%, #eef2f7 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 14px;
  overflow: hidden;
  padding: 20px;
}
[data-theme="dark"] .shopv-arena {
  background:
    radial-gradient(rgba(255, 255, 255, 0.055) 1px, transparent 1px) 0 0 / 16px 16px,
    linear-gradient(145deg, #161a22 0%, #0e1015 100%);
  border-color: rgba(255, 255, 255, 0.09);
}

.shopv-arena-hint {
  position: relative;
  z-index: 2;
  font-size: 11.5px;
  color: var(--text-muted);
  user-select: none;
}

.shopv-key-row {
  position: relative;
  z-index: 4;
  display: flex;
  align-items: center;
  gap: 12px;
}

.shopv-keycap {
  position: relative;
  width: 58px;
  height: 58px;
  border-radius: 13px;
  border: 1px solid var(--kbd-border);
  background: linear-gradient(180deg, var(--kbd-surface) 0%, var(--kbd-surface-alt) 100%);
  color: var(--text-primary);
  font-family: var(--font-mono);
  font-size: 19px;
  font-weight: 600;
  display: grid;
  place-items: center;
  cursor: pointer;
  user-select: none;
  box-shadow:
    0 6px 0 0 rgba(15, 23, 42, 0.14),
    0 10px 18px -6px rgba(15, 23, 42, 0.18),
    inset 0 1px 0 rgba(255, 255, 255, 0.9);
  transition: transform 80ms var(--ease), box-shadow 80ms var(--ease), border-color 120ms var(--ease), color 120ms var(--ease);
}
[data-theme="dark"] .shopv-keycap {
  box-shadow:
    0 6px 0 0 rgba(0, 0, 0, 0.62),
    0 10px 20px -6px rgba(0, 0, 0, 0.6),
    inset 0 1px 0 rgba(255, 255, 255, 0.12);
}

.shopv-keycap.is-enter {
  width: 72px;
  color: var(--text-green);
}

.shopv-keycap:hover {
  border-color: var(--accent);
}

.shopv-keycap.is-pressed,
.shopv-keycap:active {
  transform: translateY(5px);
  border-color: var(--accent);
  color: var(--accent);
  box-shadow:
    0 1px 0 0 rgba(15, 23, 42, 0.18),
    0 2px 6px rgba(255, 99, 42, 0.25),
    inset 0 1px 0 rgba(255, 255, 255, 0.4);
}
.shopv-keycap.is-enter.is-pressed,
.shopv-keycap.is-enter:active {
  border-color: var(--green);
  color: var(--text-green);
  box-shadow:
    0 1px 0 0 rgba(15, 23, 42, 0.18),
    0 2px 6px rgba(20, 150, 140, 0.28),
    inset 0 1px 0 rgba(255, 255, 255, 0.4);
}

.shopv-section {
  display: flex;
  flex-direction: column;
  gap: 11px;
}

.shopv-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.shopv-section-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 650;
  color: var(--text-primary);
  display: inline-flex;
  align-items: center;
  gap: 7px;
}

.shopv-section-count {
  font-size: 12px;
  color: var(--text-muted);
}

.shopv-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}

.shopv-item {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 13px;
  padding: 15px 16px;
  border-radius: 15px;
  background: var(--bg-card);
  border: 1px solid var(--border-hairline);
  box-shadow: var(--shadow-card);
  transition: transform 180ms var(--ease), box-shadow 180ms var(--ease), border-color 180ms var(--ease);
}

.shopv-item:hover {
  transform: translateY(-2px);
  box-shadow: var(--shadow-card-hover);
}

.shopv-item.is-previewable {
  cursor: pointer;
}

.shopv-item.is-previewing {
  border-color: rgba(255, 99, 42, 0.56);
  box-shadow: 0 0 0 1px rgba(255, 99, 42, 0.2), var(--shadow-card);
}

.shopv-item.is-equipped {
  border-color: rgba(20, 150, 140, 0.52);
  background: linear-gradient(155deg, var(--bg-card) 58%, rgba(20, 150, 140, 0.08));
}

.shopv-item-top {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.shopv-swatch {
  width: 44px;
  height: 44px;
  border-radius: 12px;
  display: grid;
  place-items: center;
  flex-shrink: 0;
  color: #ffffff;
  border: 1px solid rgba(255, 255, 255, 0.35);
}

.shopv-item-copy {
  min-width: 0;
  flex: 1;
}

.shopv-item-name-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.shopv-item-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--text-primary);
}

.shopv-qty-pill {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--amber-soft);
  color: var(--text-amber);
  white-space: nowrap;
}

.shopv-preview-tag {
  font-size: 11px;
  font-weight: 600;
  padding: 2px 7px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  white-space: nowrap;
}

.shopv-item-desc {
  margin-top: 4px;
  font-size: 12.5px;
  color: var(--text-muted);
  line-height: 1.42;
}

.shopv-item-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--border-hairline);
}

.shopv-price-meta {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12.5px;
  font-weight: 600;
  color: var(--text-amber);
}
.shopv-price-meta.is-free {
  color: var(--text-muted);
  font-weight: 500;
}

.shopv-btn-buy {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 13px;
  border-radius: 9px;
  border: none;
  background: linear-gradient(135deg, var(--orange), #f59e0b);
  color: #ffffff;
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: transform 140ms var(--ease), filter 140ms var(--ease);
}
.shopv-btn-buy:hover:not(:disabled) {
  transform: translateY(-1px);
  filter: brightness(1.05);
}
.shopv-btn-buy:disabled {
  background: var(--bg-subtle);
  color: var(--text-muted);
  cursor: not-allowed;
}

.shopv-btn-equip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 30px;
  padding: 0 13px;
  border-radius: 9px;
  border: 1px solid var(--border-strong);
  background: var(--bg-elevated);
  color: var(--text-primary);
  font-family: inherit;
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 140ms var(--ease), color 140ms var(--ease), background-color 140ms var(--ease);
}
.shopv-btn-equip:hover:not(:disabled) {
  border-color: var(--accent);
  color: var(--accent);
  background: var(--accent-soft);
}
.shopv-btn-equip:disabled {
  opacity: 0.6;
  cursor: progress;
}

.shopv-equipped-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 30px;
  padding: 0 11px;
  border-radius: 9px;
  background: var(--green-soft);
  color: var(--text-green);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
}

@media (max-width: 860px) {
  .shopv-stage-card {
    grid-template-columns: 1fr;
  }
  .shopv-grid {
    grid-template-columns: 1fr;
  }
}
`;

function categoryIcon(category: RewardCategory | string) {
  switch (category) {
    case 'key_effect':
      return <Sparkles size={16} aria-hidden="true" />;
    case 'hand_material':
      return <Hand size={16} aria-hidden="true" />;
    case 'sound_pack':
      return <Volume2 size={16} aria-hidden="true" />;
    case 'desk_theme':
      return <Palette size={16} aria-hidden="true" />;
    case 'rank_frame':
      return <Frame size={16} aria-hidden="true" />;
    case 'consumable':
      return <Shield size={16} aria-hidden="true" />;
    default:
      return <Sparkles size={16} aria-hidden="true" />;
  }
}

export function ShopView({
  progression,
  theme,
  loading,
  error,
  onRetry,
  onPurchase,
  onEquip
}: ShopViewProps) {
  const [activeCategory, setActiveCategory] = useState<'all' | RewardCategory>('all');
  const [previewEffect, setPreviewEffect] = useState<KeyEffectId>('spark_firework');
  const [pressedCodes, setPressedCodes] = useState<Set<string>>(() => new Set());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const arenaRef = useRef<HTMLDivElement | null>(null);
  const keyRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const effectCanvasRef = useRef<KeyEffectCanvasHandle | null>(null);
  const holdTimersRef = useRef(new Set<number>());
  const syncedInitialEffectRef = useRef(false);

  // Sync default preview effect once progression arrives.
  useEffect(() => {
    if (!progression || syncedInitialEffectRef.current) return;
    syncedInitialEffectRef.current = true;
    const eq = progression.equipped.keyEffect;
    setPreviewEffect(eq && eq !== 'none' ? eq : 'spark_firework');
  }, [progression]);

  useEffect(() => {
    return () => {
      for (const id of holdTimersRef.current) {
        window.clearTimeout(id);
      }
      holdTimersRef.current.clear();
    };
  }, []);

  const triggerKeyBurst = useCallback((code: string, tone: KeyEffectTone = 'accent') => {
    const arena = arenaRef.current;
    const btn = keyRefs.current[code];
    if (arena && btn) {
      const aRect = arena.getBoundingClientRect();
      const kRect = btn.getBoundingClientRect();
      const cx = kRect.left - aRect.left + kRect.width * 0.5;
      const cy = kRect.top - aRect.top + kRect.height * 0.45;
      effectCanvasRef.current?.trigger(cx, cy, tone);
    }

    setPressedCodes((prev) => {
      const next = new Set(prev);
      next.add(code);
      return next;
    });
    const timer = window.setTimeout(() => {
      holdTimersRef.current.delete(timer);
      setPressedCodes((prev) => {
        if (!prev.has(code)) return prev;
        const next = new Set(prev);
        next.delete(code);
        return next;
      });
    }, 150);
    holdTimersRef.current.add(timer);
  }, []);

  const fireShowcaseWave = useCallback(() => {
    PREVIEW_KEYS.forEach((k, idx) => {
      const t = window.setTimeout(() => {
        holdTimersRef.current.delete(t);
        triggerKeyBurst(k.code, k.tone);
      }, idx * 115);
      holdTimersRef.current.add(t);
    });
  }, [triggerKeyBurst]);

  // Listen to physical W / E / R / Enter while viewing the live preview stage.
  const showPreviewStage = activeCategory === 'all' || activeCategory === 'key_effect';
  useEffect(() => {
    if (!showPreviewStage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      const mapped = e.code === 'NumpadEnter' ? 'Enter' : e.code;
      const hit = PREVIEW_KEYS.find((k) => k.code === mapped);
      if (!hit) return;
      triggerKeyBurst(hit.code, hit.tone);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPreviewStage, triggerKeyBurst]);

  const rewards = useMemo(() => progression?.rewards ?? [], [progression?.rewards]);

  const itemById = useMemo(() => {
    const map = new Map<string, RewardItem>();
    for (const r of rewards) map.set(r.id, r);
    return map;
  }, [rewards]);

  const handleSelectPreview = useCallback(
    (id: KeyEffectId) => {
      setPreviewEffect(id);
      // Let React flush the updated effect prop before firing demo burst.
      const t = window.setTimeout(() => {
        holdTimersRef.current.delete(t);
        triggerKeyBurst('KeyE', 'accent');
      }, 30);
      holdTimersRef.current.add(t);
    },
    [triggerKeyBurst]
  );

  const handlePurchase = async (item: RewardItem) => {
    setToast(null);
    setBusyId(item.id);
    try {
      await onPurchase(item.id);
      setToast({ kind: 'ok', text: `已兑换「${item.name}」` });
      if (item.category === 'key_effect') {
        handleSelectPreview(item.id as KeyEffectId);
      }
    } catch (err) {
      setToast({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  };

  const handleEquip = async (item: RewardItem) => {
    setToast(null);
    setBusyId(item.id);
    try {
      await onEquip(item.id);
      setToast({ kind: 'ok', text: `已装备「${item.name}」` });
      if (item.category === 'key_effect') {
        handleSelectPreview(item.id as KeyEffectId);
      }
    } catch (err) {
      setToast({ kind: 'err', text: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusyId(null);
    }
  };

  const groupedSections = useMemo(() => {
    const cats: RewardCategory[] =
      activeCategory === 'all'
        ? ['key_effect', 'hand_material', 'sound_pack', 'desk_theme', 'rank_frame', 'consumable']
        : [activeCategory];
    return cats
      .map((cat) => ({
        category: cat,
        label: CATEGORY_LABEL[cat],
        items: rewards.filter((r) => r.category === cat)
      }))
      .filter((sec) => sec.items.length > 0);
  }, [activeCategory, rewards]);

  if (loading && !progression) {
    return (
      <div className="view-loading" role="status">
        <div className="view-loading-spinner" aria-hidden="true" />
        <span>正在加载键力兑换商店…</span>
      </div>
    );
  }

  if (error && !progression) {
    return (
      <div className="inline-alert is-error" role="alert">
        <span>商店数据加载失败：{error}</span>
        <button type="button" className="btn-secondary" onClick={onRetry}>
          重试
        </button>
      </div>
    );
  }

  if (!progression) return null;

  const eq = progression.equipped;
  const equippedName = (id: string, fallback: string) => itemById.get(id)?.name ?? fallback;
  const previewMeta =
    KEY_EFFECT_OPTIONS.find((o) => o.id === previewEffect) ?? KEY_EFFECT_OPTIONS[2];
  const previewItem = itemById.get(previewEffect);

  const renderActionControl = (item: RewardItem) => {
    const isBusy = busyId === item.id;
    const canAfford = progression.coins >= item.costCoins;

    if (item.category === 'consumable') {
      return (
        <button
          type="button"
          className="shopv-btn-buy"
          disabled={isBusy || !canAfford}
          title={canAfford ? `消耗 ${item.costCoins} 积分兑换` : '键力积分不足'}
          onClick={(e) => {
            e.stopPropagation();
            void handlePurchase(item);
          }}
        >
          {isBusy ? '兑换中…' : `消耗 ${item.costCoins} 积分兑换`}
        </button>
      );
    }

    if (item.equipped) {
      return (
        <span className="shopv-equipped-tag">
          <Check size={14} aria-hidden="true" />
          已装备
        </span>
      );
    }

    if (item.unlocked) {
      return (
        <button
          type="button"
          className="shopv-btn-equip"
          disabled={isBusy}
          onClick={(e) => {
            e.stopPropagation();
            void handleEquip(item);
          }}
        >
          {isBusy ? '装备中…' : '装备使用'}
        </button>
      );
    }

    return (
      <button
        type="button"
        className="shopv-btn-buy"
        disabled={isBusy || !canAfford}
        title={canAfford ? `消耗 ${item.costCoins} 积分兑换` : '键力积分不足'}
        onClick={(e) => {
          e.stopPropagation();
          void handlePurchase(item);
        }}
      >
        {isBusy ? '兑换中…' : `消耗 ${item.costCoins} 积分兑换`}
      </button>
    );
  };

  return (
    <div className="shopv-page">
      <style>{SHOP_SCOPED_CSS}</style>

      {error && (
        <div className="inline-alert is-error" role="alert">
          <span>{error}</span>
          <button type="button" className="btn-secondary" onClick={onRetry}>
            重试
          </button>
        </div>
      )}

      {toast && (
        <div
          className={`shopv-toast ${toast.kind === 'ok' ? 'is-ok' : 'is-err'}`}
          role="status"
          aria-live="polite"
        >
          <span>{toast.text}</span>
        </div>
      )}

      {/* Top Header + Coin Balance + Equipped Summary */}
      <section className="shopv-hero">
        <div className="shopv-hero-top">
          <div className="shopv-title-group">
            <div className="shopv-hero-badge" aria-hidden="true">
              <Store size={24} />
            </div>
            <div>
              <h1 className="shopv-title">键力兑换商店</h1>
              <p className="shopv-subtitle">
                用练键积攒的积分定制按键粒子特效、3D 手部琉璃、客制化轴音与工作室氛围
              </p>
            </div>
          </div>

          <div className="shopv-balance-pill tabular" aria-label={`当前键力积分 ${progression.coins}`}>
            <Coins size={19} aria-hidden="true" />
            <span className="shopv-balance-label">键力积分余额</span>
            <span className="shopv-balance-val">{progression.coins.toLocaleString()}</span>
          </div>
        </div>

        <div className="shopv-equipped-bar" aria-label="当前已装备外观">
          <span className="shopv-eq-pill">
            <Sparkles size={13} aria-hidden="true" />
            按键特效：<strong>{equippedName(eq.keyEffect, '极简纯净')}</strong>
          </span>
          <span className="shopv-eq-pill">
            <Hand size={13} aria-hidden="true" />
            手部材质：<strong>{equippedName(eq.handMaterial, '默认霜白')}</strong>
          </span>
          <span className="shopv-eq-pill">
            <Volume2 size={13} aria-hidden="true" />
            机械音效：<strong>{equippedName(eq.soundPack, '沉闷闷响')}</strong>
          </span>
          <span className="shopv-eq-pill">
            <Palette size={13} aria-hidden="true" />
            桌面主题：<strong>{equippedName(eq.deskTheme, '日光瓷白')}</strong>
          </span>
          <span className="shopv-eq-pill">
            <Frame size={13} aria-hidden="true" />
            段位框：<strong>{equippedName(eq.rankFrame, '标准段位徽章')}</strong>
          </span>
        </div>
      </section>

      {/* Category Tabs */}
      <nav className="shopv-tabs" role="tablist" aria-label="商店分类">
        {SHOP_CATEGORIES.map((cat) => (
          <button
            key={cat.id}
            type="button"
            role="tab"
            aria-selected={activeCategory === cat.id}
            className={`shopv-tab ${activeCategory === cat.id ? 'active' : ''}`}
            onClick={() => setActiveCategory(cat.id)}
          >
            {cat.label}
          </button>
        ))}
      </nav>

      {/* Live Interactive Keystroke Effect Preview Stage */}
      {showPreviewStage && (
        <section className="shopv-stage-card" aria-label="按键特效实时试玩台">
          <div className="shopv-stage-info">
            <div>
              <div className="shopv-stage-eyebrow">
                <Sparkles size={13} aria-hidden="true" />
                实时 60fps 按键特效试玩台
              </div>
              <h2 className="shopv-stage-title">{previewMeta.name}</h2>
              <p className="shopv-stage-desc">{previewMeta.tagline}</p>
            </div>

            <div className="shopv-effect-pills" role="group" aria-label="选择预览特效">
              {KEY_EFFECT_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`shopv-fx-pill ${previewEffect === opt.id ? 'active' : ''}`}
                  onClick={() => handleSelectPreview(opt.id)}
                >
                  <span
                    className="shopv-fx-dot"
                    style={{
                      background: `linear-gradient(135deg, ${opt.previewAccent}, ${opt.previewSecondary})`
                    }}
                    aria-hidden="true"
                  />
                  {opt.name}
                </button>
              ))}
            </div>

            <div className="shopv-stage-actions">
              <button type="button" className="btn-secondary" onClick={fireShowcaseWave}>
                <Play size={13} aria-hidden="true" />
                演示连击
              </button>
              {previewItem && renderActionControl(previewItem)}
            </div>
          </div>

          <div ref={arenaRef} className="shopv-arena">
            <KeyEffectCanvas ref={effectCanvasRef} effect={previewEffect} theme={theme} />
            <div className="shopv-key-row">
              {PREVIEW_KEYS.map((k) => {
                const isEnter = k.code === 'Enter';
                return (
                  <button
                    key={k.code}
                    ref={(el) => {
                      keyRefs.current[k.code] = el;
                    }}
                    type="button"
                    aria-label={`试按 ${k.label} 键`}
                    className={`shopv-keycap ${isEnter ? 'is-enter' : ''} ${pressedCodes.has(k.code) ? 'is-pressed' : ''}`}
                    onClick={() => triggerKeyBurst(k.code, k.tone)}
                  >
                    {isEnter ? <CornerDownLeft size={21} aria-hidden="true" /> : k.label}
                  </button>
                );
              })}
            </div>
            <div className="shopv-arena-hint">点击键帽或直接敲击键盘 W / E / R / Enter 实时预览</div>
          </div>
        </section>
      )}

      {/* Store Sections */}
      {groupedSections.map((sec) => (
        <section key={sec.category} className="shopv-section" aria-label={sec.label}>
          <div className="shopv-section-head">
            <h2 className="shopv-section-title">
              {categoryIcon(sec.category)}
              {sec.label}
            </h2>
            <span className="shopv-section-count tabular">{sec.items.length} 件商品</span>
          </div>

          <div className="shopv-grid">
            {sec.items.map((item) => {
              const isKeyEffect = item.category === 'key_effect';
              const isPreviewing = isKeyEffect && previewEffect === item.id;
              const swatch =
                SWATCH_STYLES[item.previewToken ?? item.id] ?? SWATCH_STYLES.default;
              const isShield = item.id === 'streak_shield';

              return (
                <article
                  key={item.id}
                  className={`shopv-item ${item.equipped ? 'is-equipped' : ''} ${isKeyEffect ? 'is-previewable' : ''} ${isPreviewing ? 'is-previewing' : ''}`}
                  onClick={
                    isKeyEffect ? () => handleSelectPreview(item.id as KeyEffectId) : undefined
                  }
                >
                  <div className="shopv-item-top">
                    <div
                      className="shopv-swatch"
                      style={{
                        background: swatch.bg,
                        boxShadow: `0 6px 16px -8px ${swatch.ring}`
                      }}
                      aria-hidden="true"
                    >
                      {categoryIcon(item.category)}
                    </div>

                    <div className="shopv-item-copy">
                      <div className="shopv-item-name-row">
                        <span className="shopv-item-name">{item.name}</span>
                        {isShield && (
                          <span className="shopv-qty-pill tabular">
                            拥有 ×{progression.streakShields}
                          </span>
                        )}
                        {isPreviewing && !item.equipped && (
                          <span className="shopv-preview-tag">试玩中</span>
                        )}
                      </div>
                      <div className="shopv-item-desc">{item.description}</div>
                    </div>
                  </div>

                  <div className="shopv-item-foot tabular">
                    {item.costCoins === 0 ? (
                      <span className="shopv-price-meta is-free">默认免费解锁</span>
                    ) : (
                      <span className="shopv-price-meta">
                        <Coins size={13} aria-hidden="true" />
                        {item.costCoins.toLocaleString()} 积分
                      </span>
                    )}
                    {renderActionControl(item)}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
