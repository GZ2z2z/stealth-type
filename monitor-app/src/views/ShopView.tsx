import { kitContents, newItems } from '../atelier';
import { DeskArt } from '../components/DeskArt';
import { FrameSwitch, HandSettings, LightSelector, setVisuals } from '../components/VisualControls';
import { KeySample } from '../keyboard/Construction';
import { RankEmblem } from '../components/RankEmblem';
import { boards } from '../keyboard/geometry';
import { Audition, Engraving, Insignia, followLight } from '../components/CollectionArt';
import { KeyboardHandGuide } from '../components/KeyboardHandGuide';
import {
  KEYBOARD_FAMILY_META,
  KEYBOARD_FAMILY_ORDER,
  KEYBOARD_STYLES,
  resolveKeyboardStyle
} from '../keyboard/styles';
import { auditionSwitch, playSwitch, warmKeyboardSamples } from '../typing/mixer';
import { sharedSoundEngine as fx } from '../typing/soundEngine';
import {
  Check,
  Coins,
  Frame,
  Hand,
  Keyboard,
  Lock,
  Moon,
  Palette,
  Play,
  Shield,
  Sparkles,
  Store,
  Sun,
  Volume2,
  X
} from 'lucide-react';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  KEY_EFFECT_OPTIONS,
  KeyEffectCanvas,
  type KeyEffectCanvasHandle,
  type KeyEffectTone
} from '../components/KeyEffectCanvas';
import type {
  KeyboardStyleFamily,
  KeyboardStyleId,
  KeyEffectId,
  ProgressionOverview,
  RewardCategory,
  RewardItem
} from '../types';
import { RARITY_META, RARITY_ORDER, normalizeRarity, type RarityTierKey } from '../utils/dashboard';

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
  { id: 'keyboard_style', label: '键盘样式' },
  { id: 'key_effect', label: '按键特效' },
  { id: 'hand_material', label: '3D 手部材质' },
  { id: 'sound_pack', label: '键盘音色' },
  { id: 'desk_theme', label: '桌面主题' },
  { id: 'rank_frame', label: '段位框' },
  { id: 'consumable', label: '道具' }
];

const CATEGORY_LABEL: Record<RewardCategory, string> = {
  keyboard_style: '键盘样式工坊',
  key_effect: '按键特效',
  hand_material: '3D 手部材质',
  sound_pack: '键盘音色',
  desk_theme: '桌面主题',
  rank_frame: '段位框',
  consumable: '实用道具'
};

const RANK_TIER_ORDER = [
  'bronze',
  'silver',
  'gold',
  'platinum',
  'diamond',
  'master',
  'grandmaster',
  'challenger'
] as const;

const RANK_TIER_LABELS: Record<string, string> = {
  bronze: '青铜',
  silver: '白银',
  gold: '黄金',
  platinum: '铂金',
  diamond: '钻石',
  master: '大师',
  grandmaster: '宗师',
  challenger: '王者'
};

function formatUnlockRequirement(req: string | null | undefined): string | null {
  if (!req) return null;
  if (req.startsWith('rank:')) {
    const tier = req.slice(5);
    const label = RANK_TIER_LABELS[tier];
    return label ? `需达到${label}段位` : req;
  }
  return req;
}

function isUnlockRequirementMet(
  req: string | null | undefined,
  currentTierId: string
): boolean {
  if (!req) return true;
  if (req.startsWith('rank:')) {
    const reqTier = req.slice(5);
    const reqIdx = RANK_TIER_ORDER.indexOf(reqTier as (typeof RANK_TIER_ORDER)[number]);
    const curIdx = RANK_TIER_ORDER.indexOf(currentTierId as (typeof RANK_TIER_ORDER)[number]);
    if (reqIdx === -1) return true;
    return curIdx >= reqIdx;
  }
  return true;
}

const PREVIEW_KEYS = [
  { code: 'KeyW', label: 'W', tone: 'accent' as KeyEffectTone },
  { code: 'KeyE', label: 'E', tone: 'accent' as KeyEffectTone },
  { code: 'KeyR', label: 'R', tone: 'accent' as KeyEffectTone },
  { code: 'Enter', label: '↵', tone: 'teal' as KeyEffectTone }
] as const;

const BASE_SWATCH_STYLES: Record<string, { bg: string; ring: string }> = {
  // hand_material
  frost: { bg: 'linear-gradient(135deg, #e2e8f0, #f8fafc)', ring: 'rgba(148,163,184,0.45)' },
  aurora: { bg: 'linear-gradient(135deg, #2dd4bf, #0ea5e9)', ring: 'rgba(45,212,191,0.5)' },
  ember: { bg: 'linear-gradient(135deg, #ea580c, #fbbf24)', ring: 'rgba(234,88,12,0.5)' },
  obsidian_gold: { bg: 'linear-gradient(135deg, #1e293b, #d97706)', ring: 'rgba(217,119,6,0.5)' },
  jade_glass: { bg: 'linear-gradient(135deg, #059669, #a7f3d0)', ring: 'rgba(16,185,129,0.48)' },
  rose_quartz: { bg: 'linear-gradient(135deg, #ec4899, #fbcfe8)', ring: 'rgba(236,72,153,0.48)' },
  cobalt_neon: { bg: 'linear-gradient(135deg, #1d4ed8, #38bdf8)', ring: 'rgba(37,99,235,0.52)' },
  // desk_theme
  porcelain: { bg: 'linear-gradient(135deg, #ffffff, #e2e8f0)', ring: 'rgba(148,163,184,0.4)' },
  matcha: { bg: 'linear-gradient(135deg, #6b8f71, #c7d9c0)', ring: 'rgba(107,143,113,0.48)' },
  graphite: { bg: 'linear-gradient(135deg, #334155, #64748b)', ring: 'rgba(71,85,105,0.45)' },
  sunset: { bg: 'linear-gradient(135deg, #fb923c, #f43f5e)', ring: 'rgba(251,146,60,0.48)' },
  lavender: { bg: 'linear-gradient(135deg, #8b5cf6, #ddd6fe)', ring: 'rgba(139,92,246,0.46)' },
  ocean: { bg: 'linear-gradient(135deg, #0284c7, #7dd3fc)', ring: 'rgba(14,165,233,0.48)' },
  sakura: { bg: 'linear-gradient(135deg, #f472b6, #fce7f3)', ring: 'rgba(244,114,182,0.48)' },
  // sound_pack
  thock: { bg: 'linear-gradient(135deg, #475569, #94a3b8)', ring: 'rgba(71,85,105,0.42)' },
  click: { bg: 'linear-gradient(135deg, #0284c7, #38bdf8)', ring: 'rgba(2,132,199,0.45)' },
  soft: { bg: 'linear-gradient(135deg, #94a3b8, #cbd5e1)', ring: 'rgba(148,163,184,0.38)' },
  marble: { bg: 'linear-gradient(135deg, #14b8a6, #a7f3d0)', ring: 'rgba(20,184,166,0.45)' },
  tactile: { bg: 'linear-gradient(135deg, #d97706, #fde68a)', ring: 'rgba(217,119,6,0.45)' },
  typewriter: { bg: 'linear-gradient(135deg, #57534e, #d6d3d1)', ring: 'rgba(87,83,78,0.45)' },
  creamy: { bg: 'linear-gradient(135deg, #a78bfa, #fde68a)', ring: 'rgba(167,139,250,0.45)' },
  crystal: { bg: 'linear-gradient(135deg, #06b6d4, #e0f2fe)', ring: 'rgba(6,182,212,0.48)' },
  bamboo: { bg: 'linear-gradient(130deg,#156b55,#8ed68a)', ring: '#287969' },
  bubble: { bg: 'linear-gradient(130deg,#1d4ed8,#2dd4bf)', ring: '#1d4ed8' },
  copper: { bg: 'linear-gradient(130deg,#813008,#f6bd5b)', ring: '#cc824a' },
  prism: { bg: 'linear-gradient(130deg,#7532cb,#37d9d4)', ring: '#784bd4' },
  // rank_frame
  default: { bg: 'linear-gradient(135deg, #94a3b8, #e2e8f0)', ring: 'rgba(148,163,184,0.42)' },
  ember_ring: { bg: 'linear-gradient(135deg, #ff632a, #fb923c)', ring: 'rgba(255,99,42,0.5)' },
  teal_prism: { bg: 'linear-gradient(135deg, #0d9488, #2dd4bf)', ring: 'rgba(13,148,136,0.5)' },
  obsidian_crown: { bg: 'linear-gradient(135deg, #111827, #f59e0b)', ring: 'rgba(245,158,11,0.55)' },
  frost_halo: { bg: 'linear-gradient(135deg, #0ea5e9, #e0f2fe)', ring: 'rgba(14,165,233,0.5)' },
  phoenix_wings: { bg: 'linear-gradient(135deg, #dc2626, #fbbf24)', ring: 'rgba(220,38,38,0.52)' },
  // consumable
  streak_shield: { bg: 'linear-gradient(135deg, #3b82f6, #14b8a6)', ring: 'rgba(59,130,246,0.48)' },
  streak_shield_bundle: { bg: 'linear-gradient(135deg, #2563eb, #f59e0b)', ring: 'rgba(37,99,235,0.52)' }
};

const FX_OPTION_MAP = new Map(KEY_EFFECT_OPTIONS.map((o) => [o.id, o]));
const KBD_STYLE_MAP = new Map(KEYBOARD_STYLES.map((s) => [s.id, s]));
const INITIAL_SHOP_BATCH = 24;
const SHOP_GRID_MIN_CARD = 280;
const SHOP_GRID_COL_GAP = 14;
const SHOP_GRID_ROW_GAP = 16;

const SHOP_CONTENT_HEIGHT_COMPACT: Record<RewardCategory, number> = {
  keyboard_style: 126,
  key_effect: 126,
  hand_material: 170,
  sound_pack: 175,
  desk_theme: 170,
  rank_frame: 126,
  consumable: 133
};

const SHOP_CONTENT_HEIGHT_WIDE: Record<RewardCategory, number> = {
  keyboard_style: 148,
  key_effect: 138,
  hand_material: 187,
  sound_pack: 188,
  desk_theme: 180,
  rank_frame: 155,
  consumable: 158
};

function estimateCardBorderHeight(item: RewardItem, isWide: boolean): number {
  const rarity = normalizeRarity(item.rarity);
  const padY = rarity === 'epic' || rarity === 'legendary' ? 58 : 51;
  const content = (isWide ? SHOP_CONTENT_HEIGHT_WIDE : SHOP_CONTENT_HEIGHT_COMPACT)[item.category as RewardCategory] ?? 126;
  return content + padY;
}

function estimateRemainingHeight(
  items: readonly RewardItem[],
  startIdx: number,
  cols: number,
  isWide: boolean
): number {
  const safeCols = Math.max(1, cols);
  let total = 0;
  let rows = 0;
  for (let i = startIdx; i < items.length; i += safeCols) {
    let rowMax = 0;
    const end = Math.min(items.length, i + safeCols);
    for (let j = i; j < end; j++) {
      const h = estimateCardBorderHeight(items[j]!, isWide);
      if (h > rowMax) rowMax = h;
    }
    total += rowMax;
    rows += 1;
  }
  if (rows > 1) {
    total += (rows - 1) * SHOP_GRID_ROW_GAP;
  }
  return total;
}

function getSwatch(id: string): { bg: string; ring: string } {
  const design = newItems.get(id);
  if (design) return { bg: 'linear-gradient(135deg,'+design.a+','+design.b+')', ring: design.a+'77' };
  if (BASE_SWATCH_STYLES[id]) return BASE_SWATCH_STYLES[id]!;
  const fxOpt = FX_OPTION_MAP.get(id as KeyEffectId);
  if (fxOpt) {
    return {
      bg: `linear-gradient(135deg, ${fxOpt.previewAccent}, ${fxOpt.previewSecondary})`,
      ring: `${fxOpt.previewAccent}77`
    };
  }
  const kb = KBD_STYLE_MAP.get(id as KeyboardStyleId);
  if (kb) {
    return { bg: kb.swatch, ring: kb.light.trim };
  }
  return BASE_SWATCH_STYLES.default!;
}

function categoryIcon(category: RewardCategory | string) {
  switch (category) {
    case 'keyboard_style':
      return <Keyboard size={16} aria-hidden="true" />;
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
  const [onlyNew, setOnlyNew] = useState(false);
  const [tryOn, setTryOn] = useState<Partial<Record<RewardCategory,string>>>({});
  const [activeRarity, setActiveRarity] = useState<'all' | RarityTierKey>('all');
  const [kbdFamily, setKbdFamily] = useState<'all' | KeyboardStyleFamily>('all');
  const [previewFrame, setPreviewFrame] = useState<string | null>(null);
  const [previewTier, setPreviewTier] = useState<string | null>(null);
  const [previewKeyboard, setPreviewKeyboard] = useState<KeyboardStyleId>('kbd_3d_studio');
  const [workshopTheme, setWorkshopTheme] = useState<'light' | 'dark'>(theme);
  const [workshopHands, setWorkshopHands] = useState(false);
  const [previewEffect, setPreviewEffect] = useState<KeyEffectId>('spark_firework');
  const [fxQuery, setFxQuery] = useState('');
  const releaseTimers = useRef(new Map<string, number>());
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const pageRef = useRef<HTMLDivElement | null>(null);
  const workshopRef = useRef<HTMLElement | null>(null);
  const frameRef = useRef<HTMLElement | null>(null);
  const arenaRef = useRef<HTMLDivElement | null>(null);
  const keyRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const effectCanvasRef = useRef<KeyEffectCanvasHandle | null>(null);
  const holdTimersRef = useRef(new Set<number>());
  const toastTimerRef = useRef<number | null>(null);
  const busyRef = useRef<string | null>(null);
  const syncedInitialRef = useRef(false);
  const onPurchaseRef = useRef(onPurchase);
  const onEquipRef = useRef(onEquip);
  onPurchaseRef.current = onPurchase;
  onEquipRef.current = onEquip;

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setToast(null);
  }, []);

  const showToast = useCallback((kind: 'ok' | 'err', text: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ kind, text });
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToast(null);
    }, 4200);
  }, []);

  const [gridMetrics, setGridMetrics] = useState<{ cols: number; isWide: boolean }>({
    cols: 3,
    isWide: false
  });
  const filterKey = `${activeCategory}|${onlyNew ? 1 : 0}|${activeRarity}|${kbdFamily}`;
  const [mountWindow, setMountWindow] = useState<{ key: string; count: number }>({
    key: filterKey,
    count: INITIAL_SHOP_BATCH
  });
  if (mountWindow.key !== filterKey) {
    setMountWindow({ key: filterKey, count: INITIAL_SHOP_BATCH });
  }
  const mountedCount = mountWindow.key === filterKey ? mountWindow.count : INITIAL_SHOP_BATCH;

  useEffect(() => {
    setWorkshopTheme(theme);
  }, [theme]);

  useEffect(() => {
    warmKeyboardSamples();
  }, []);

  // Pre-warm rarity frame and etching SVGs off the scroll critical path (especially on narrow viewports).
  useEffect(() => {
    const isDark = theme === 'dark';
    const frameSvgs = [
      isDark ? '/frames/common.svg#dark' : '/frames/common.svg',
      isDark ? '/frames/rare.svg#dark' : '/frames/rare.svg',
      '/frames/epic.svg',
      '/frames/legendary.svg',
      '/frames/common-etch.svg',
      '/frames/rare-etch.svg',
      '/frames/epic-etch.svg',
      '/frames/legendary-etch.svg'
    ];
    for (const src of frameSvgs) {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    }
  }, [theme]);

  useEffect(() => {
    if (!progression || syncedInitialRef.current) return;
    syncedInitialRef.current = true;
    const eq = progression.equipped.keyEffect;
    setPreviewEffect(eq && eq !== 'none' ? eq : 'spark_firework');
    setPreviewKeyboard((progression.equipped.keyboardStyle as KeyboardStyleId) || 'kbd_3d_studio');
  }, [progression]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      for (const id of holdTimersRef.current) {
        window.clearTimeout(id);
      }
      holdTimersRef.current.clear();
    };
  }, []);

  const triggerKeyBurst = useCallback((code: string, tone: KeyEffectTone = 'accent', physicalCode?: string) => {
    playSwitch(physicalCode ?? code, Boolean(physicalCode));
    const arena = arenaRef.current;
    const btn = keyRefs.current[code];
    if (arena && btn) {
      const aRect = arena.getBoundingClientRect();
      const kRect = btn.getBoundingClientRect();
      const cx = kRect.left - aRect.left + kRect.width * 0.5;
      const cy = kRect.top - aRect.top + kRect.height * 0.45;
      effectCanvasRef.current?.trigger(cx, cy, tone);
    }

    // A preview press affects one cap, not the entire reward grid.
    if (!btn) return;
    const previous = releaseTimers.current.get(code);
    if (previous !== undefined) {
      window.clearTimeout(previous);
      holdTimersRef.current.delete(previous);
    }
    btn.classList.add('is-pressed');
    const timer = window.setTimeout(() => {
      btn.classList.remove('is-pressed');
      releaseTimers.current.delete(code);
      holdTimersRef.current.delete(timer);
    }, 150);
    releaseTimers.current.set(code, timer);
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

  const showPreviewStage = activeCategory === 'all' || activeCategory === 'key_effect';
  const showKeyboardWorkshop = activeCategory === 'keyboard_style';

  useEffect(() => {
    if (!showPreviewStage) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const mapped = e.code === 'NumpadEnter' ? 'Enter' : e.code;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable ||
          ((mapped === 'Enter' || e.key === ' ') &&
            Boolean(target.closest('button, a, [role="button"], [role="tab"]'))))
      ) {
        return;
      }
      const hit = PREVIEW_KEYS.find((k) => k.code === mapped);
      if (!hit) return;
      triggerKeyBurst(hit.code, hit.tone, e.code);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPreviewStage, triggerKeyBurst]);

  const rewards = useMemo(
    () => (progression?.rewards ?? []).filter((r) => r.isActive !== false),
    [progression?.rewards]
  );

  const itemById = useMemo(() => {
    const map = new Map<string, RewardItem>();
    for (const r of rewards) map.set(r.id, r);
    return map;
  }, [rewards]);

  const filteredFxOptions = useMemo(() => {
    const q = fxQuery.trim().toLowerCase();
    return KEY_EFFECT_OPTIONS.filter((o) => {
      if (onlyNew && !newItems.has(o.id)) return false;
      if (activeRarity !== 'all' && o.rarity !== activeRarity) return false;
      if (q && !o.name.toLowerCase().includes(q) && !o.tagline.toLowerCase().includes(q) && !o.series.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [activeRarity, fxQuery, onlyNew]);

  const handleSelectPreview = useCallback(
    (id: KeyEffectId) => {
      setPreviewEffect(id);
      const t = window.setTimeout(() => {
        holdTimersRef.current.delete(t);
        triggerKeyBurst('KeyE', 'accent');
      }, 30);
      holdTimersRef.current.add(t);
    },
    [triggerKeyBurst]
  );

  const handlePurchase = useCallback(async (item: RewardItem) => {
    if (busyRef.current !== null) return;
    busyRef.current = item.id;
    dismissToast();
    setBusyId(item.id);
    try {
      await onPurchaseRef.current(item.id);
      showToast('ok', `已兑换「${item.name}」`);
      if (item.category === 'key_effect') {
        handleSelectPreview(item.id as KeyEffectId);
      }
      if (item.category === 'keyboard_style') {
        setPreviewKeyboard(item.id as KeyboardStyleId);
      }
    } catch (err) {
      fx.cue('error');
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  }, [dismissToast, handleSelectPreview, showToast]);

  const handleEquip = useCallback(async (item: RewardItem) => {
    if (busyRef.current !== null) return;
    busyRef.current = item.id;
    dismissToast();
    setBusyId(item.id);
    try {
      await onEquipRef.current(item.id);
      if (item.category === 'hand_material') setVisuals({hands:'equipped'});
      showToast('ok', `已装备「${item.name}」`);
      if (item.category === 'key_effect') {
        handleSelectPreview(item.id as KeyEffectId);
      }
      if (item.category === 'keyboard_style') {
        setPreviewKeyboard(item.id as KeyboardStyleId);
      }
    } catch (err) {
      fx.cue('error');
      showToast('err', err instanceof Error ? err.message : String(err));
    } finally {
      busyRef.current = null;
      setBusyId(null);
    }
  }, [dismissToast, handleSelectPreview, showToast]);

  const handleCardKeyEffect = useCallback((id: KeyEffectId) => {
    arenaRef.current?.scrollIntoView({ block: 'nearest' });
    handleSelectPreview(id);
  }, [handleSelectPreview]);

  const handleCardKeyboard = useCallback((id: KeyboardStyleId) => {
    setPreviewKeyboard(id);
    setKbdFamily((curr) => {
      if (curr === 'all') return 'all';
      const spec = KBD_STYLE_MAP.get(id);
      return spec && spec.family === curr ? curr : 'all';
    });
    setActiveCategory((curr) => (curr === 'keyboard_style' ? curr : 'keyboard_style'));
    window.requestAnimationFrame(() => {
      workshopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  }, []);

  const handleCardFrame = useCallback((id: string) => {
    setPreviewFrame(id);
    setActiveCategory('rank_frame');
    window.requestAnimationFrame(() => frameRef.current?.scrollIntoView({ block: 'nearest' }));
  }, []);

  const handleCardTry = useCallback((category: RewardCategory, id: string) => {
    setTryOn((prev) => ({ ...prev, [category]: id }));
    setActiveCategory(category);
    window.requestAnimationFrame(() => workshopRef.current?.scrollIntoView({ block: 'nearest' }));
  }, []);

  const counts = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of rewards) {
      if (onlyNew && !newItems.has(item.id)) continue;
      totals.set(item.category, (totals.get(item.category) ?? 0) + 1);
      totals.set('all', (totals.get('all') ?? 0) + 1);
    }
    return totals;
  }, [rewards, onlyNew]);

  const groupedSections = useMemo(() => {
    const cats: RewardCategory[] =
      activeCategory === 'all'
        ? ['keyboard_style', 'key_effect', 'hand_material', 'sound_pack', 'desk_theme', 'rank_frame', 'consumable']
        : [activeCategory];
    return cats
      .map((cat) => ({
        category: cat,
        label: CATEGORY_LABEL[cat],
        items: rewards
          .filter((r) => {
            if (r.category !== cat || (onlyNew && !newItems.has(r.id))) return false;
            if (activeRarity !== 'all' && normalizeRarity(r.rarity) !== activeRarity) return false;
            if (activeCategory === 'keyboard_style' && cat === 'keyboard_style' && kbdFamily !== 'all' && r.seriesTag !== kbdFamily) return false;
            return true;
          })
          .sort((a, b) => (a.sortOrder ?? 999) - (b.sortOrder ?? 999))
      }))
      .filter((sec) => sec.items.length > 0);
  }, [activeCategory, activeRarity, kbdFamily, rewards, onlyNew]);

  const totalFilteredItems = useMemo(
    () => groupedSections.reduce((sum, sec) => sum + sec.items.length, 0),
    [groupedSections]
  );

  const frames = useMemo(
    () => rewards.filter((item) => item.category === 'rank_frame' && (!onlyNew || newItems.has(item.id))),
    [rewards, onlyNew]
  );

  const hasProgression = progression !== null;
  useEffect(() => {
    const el = pageRef.current;
    if (!el) return;
    const measure = () => {
      const width = el.clientWidth;
      if (!width) return;
      const singleCol = window.matchMedia('(max-width: 860px)').matches;
      const nextCols = singleCol
        ? 1
        : Math.max(1, Math.floor((width + SHOP_GRID_COL_GAP) / (SHOP_GRID_MIN_CARD + SHOP_GRID_COL_GAP)));
      const nextWide = width >= 1162;
      setGridMetrics((prev) =>
        prev.cols === nextCols && prev.isWide === nextWide ? prev : { cols: nextCols, isWide: nextWide }
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasProgression]);

  const mountProgressRef = useRef({
    mountedCount,
    totalFilteredItems,
    cols: gridMetrics.cols
  });
  mountProgressRef.current = {
    mountedCount,
    totalFilteredItems,
    cols: gridMetrics.cols
  };

  // Keep one stable passive scroll listener per filter to expand on-demand when scrolling toward the spacer.
  useEffect(() => {
    if (!hasProgression) return;
    const scrollRoot = pageRef.current?.closest('.main-scroll') as HTMLElement | null;
    if (!scrollRoot) return;
    const ensureNearViewport = () => {
      const { mountedCount: curMounted, totalFilteredItems: curTotal, cols } = mountProgressRef.current;
      if (curMounted >= curTotal) return;
      const spacer = pageRef.current?.querySelector('.shopv-grid-spacer') as HTMLElement | null;
      if (!spacer) return;
      const rootRect = scrollRoot.getBoundingClientRect();
      const spacerRect = spacer.getBoundingClientRect();
      const overshoot = rootRect.bottom + rootRect.height * 1.2 - spacerRect.top;
      if (overshoot > 0) {
        const extraRows = Math.ceil(overshoot / 180) + 2;
        const jump = extraRows * Math.max(1, cols);
        setMountWindow((prev) => {
          if (prev.key !== filterKey) return prev;
          return prev.count >= curTotal
            ? prev
            : { key: filterKey, count: Math.min(curTotal, prev.count + jump) };
        });
      }
    };
    scrollRoot.addEventListener('scroll', ensureNearViewport, { passive: true });
    return () => {
      scrollRoot.removeEventListener('scroll', ensureNearViewport);
    };
  }, [filterKey, hasProgression]);

  // Progressively mount remaining rows after first paint in small slices, pausing background work during scroll bursts.
  useEffect(() => {
    if (mountedCount >= totalFilteredItems) return;
    let rafId = 0;
    const batchSize = Math.max(12, gridMetrics.cols * 3);
    const step = () => {
      const scrollRoot = pageRef.current?.closest('.main-scroll');
      if (scrollRoot?.classList.contains('is-scrolling')) {
        rafId = window.requestAnimationFrame(step);
        return;
      }
      setMountWindow((prev) => {
        if (prev.key !== filterKey) return prev;
        return prev.count >= totalFilteredItems
          ? prev
          : { key: filterKey, count: Math.min(totalFilteredItems, prev.count + batchSize) };
      });
    };
    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [filterKey, mountedCount, totalFilteredItems, gridMetrics.cols]);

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
  const previewMeta = FX_OPTION_MAP.get(previewEffect) ?? KEY_EFFECT_OPTIONS[2]!;
  const previewItem = itemById.get(previewEffect);
  const previewKbdSpec = resolveKeyboardStyle(previewKeyboard);
  const trialCategory = activeCategory === 'hand_material' || activeCategory === 'desk_theme' ||
    activeCategory === 'sound_pack' ? activeCategory : null;
  const trials = trialCategory ? groupedSections[0]?.items ?? [] : [];
  const trial = trialCategory && (trials.find(r => r.id === tryOn[trialCategory]) ??
    trials.find(r => r.equipped) ?? trials[0]);
  const selectedFrame = frames.find(item => item.id === (previewFrame ?? eq.rankFrame)) ?? frames[0];
  const selectedTier = previewTier ?? progression.rank.tierId;
  const previewKbdItem = itemById.get(previewKeyboard);

  const getKitStatus = (item: RewardItem): 'none' | 'complete' | 'partial' => {
    const parts = item.category === 'consumable' ? kitContents[item.id] : undefined;
    if (!parts) return 'none';
    if (parts.every((id) => itemById.get(id)?.unlocked)) return 'complete';
    if (parts.some((id) => itemById.get(id)?.unlocked)) return 'partial';
    return 'none';
  };

  const renderActionControl = (item: RewardItem) => (
    <ShopActionControl
      item={item}
      isBusy={busyId === item.id}
      anyBusy={busyId !== null}
      canAfford={progression.coins >= item.costCoins}
      currentTierId={progression.rank.tierId}
      kitStatus={getKitStatus(item)}
      onPurchase={handlePurchase}
      onEquip={handleEquip}
    />
  );

  return (
    <div ref={pageRef} className="shopv-page">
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
          <button
            type="button"
            className="icon-btn"
            aria-label="关闭提示"
            onClick={dismissToast}
          >
            <X size={14} aria-hidden="true" />
          </button>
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
                共 {rewards.length} 件商品 · 60 把键盘 · 60 种击键特效 · 24 套键盘音色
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
            <Keyboard size={13} aria-hidden="true" />
            键盘样式：<strong>{equippedName(eq.keyboardStyle, '经典立体 · 工作室')}</strong>
          </span>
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
            键盘音色：<strong>{equippedName(eq.soundPack, '深空厚轴')}</strong>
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

      {/* Category Tabs + Rarity Tiers */}
      <nav className="shopv-tabs" aria-label="商店">
        <div className="shopv-categories" role="tablist" aria-label="商店分类">
          {SHOP_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={activeCategory === cat.id}
              className={`shopv-tab ${activeCategory === cat.id ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat.id)}
            >
              {cat.label} <small className="tabular">{counts.get(cat.id) ?? 0}</small>
            </button>
          ))}
        </div>
        <div className="shopv-filters" role="group" aria-label="商品筛选">
          <button type="button" className={'achv-pill'+(onlyNew?' active':'')} aria-pressed={onlyNew}
            onClick={() => {
              setOnlyNew(!onlyNew);
              setFxQuery('');
              setActiveRarity('all');
              if (!onlyNew) {
                setPreviewKeyboard('kbd_jellycat');
                setPreviewEffect('paw');
                setKbdFamily('all');
              }
            }}>
            <Sparkles size={13}/> 只看新品
          </button>
          <span className="shopv-tabs-sep" aria-hidden="true" />
          <button
            type="button"
            className={`achv-pill ${activeRarity === 'all' ? 'active' : ''}`}
            onClick={() => setActiveRarity('all')}
          >
            全部级别
          </button>
          {RARITY_ORDER.map((rar) => (
            <button
              key={rar}
              type="button"
              className={`achv-pill rarity-${rar} ${activeRarity === rar ? 'active' : ''}`}
              title={RARITY_META[rar].priceHint}
              onClick={() => setActiveRarity(rar)}
            >
              <span className={`rarity-dot rarity-${rar}`} aria-hidden="true" />
              {RARITY_META[rar].label}
            </button>
          ))}
        </div>
      </nav>

      {activeCategory === 'rank_frame' && selectedFrame && (
        <section ref={frameRef} className="frame-lab" aria-label="段位框试戴">
          <div className="frame-mount">
            <RankEmblem tierId={selectedTier} frameId={selectedFrame.id} size={150} theme={theme}/>
          </div>
          <div className="frame-picker">
            <header><h2>{selectedFrame.name}</h2>
              <select className="pv-select" aria-label="预览段位" value={selectedTier}
                onChange={e => setPreviewTier(e.target.value)}>
                {['bronze','silver','gold','platinum','diamond','master','grandmaster','challenger'].map((tier,i) =>
                  <option key={tier} value={tier}>{['青铜','白银','黄金','铂金','钻石','大师','宗师','王者'][i]}</option>)}
              </select>
              <FrameSwitch/>
              {renderActionControl(selectedFrame)}
            </header>
            <div className="frame-options">
              {frames.map(item => <button type="button" key={item.id} aria-pressed={item.id===selectedFrame.id}
                onClick={() => setPreviewFrame(item.id)}>
                <RankEmblem thumbnail tierId={selectedTier} frameId={item.id} theme={theme} size={60}/>
                {item.name}
              </button>)}
            </div>
          </div>
        </section>
      )}

      {trial && trialCategory && (
        <section className="kbd-workshop" ref={workshopRef} aria-label="实物试用">
          <div className="kbd-workshop-head">
            <div className="kbd-workshop-meta">
              <div className="shopv-stage-eyebrow">{trialCategory === 'sound_pack'
                ? '敲击键盘试听 · 试试空格、退格和回车' : '敲击键盘试用 · 不改变当前装备'}</div>
              <h2 className="kbd-workshop-title">{trial.name}</h2>
              <p className="kbd-workshop-desc">{trial.description}</p>
            </div>
            <div className="kbd-workshop-controls">
              <select className="pv-select" aria-label="选择试用商品" value={trial.id}
                onChange={e=>setTryOn({...tryOn,[trialCategory]:e.target.value})}>
                {trials.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              {trialCategory === 'sound_pack' && <div className="trial-audio"><Audition id={trial.id} name={trial.name}/></div>}
              {renderActionControl(trial)}
            </div>
          </div>
          <div className={'kbd-workshop-stage pv-lower is-'+theme} style={{position:'relative',overflow:'hidden',background:'var(--st-desk-bg)'}}
            data-desk={trialCategory==='desk_theme'?trial.id:eq.deskTheme}>
            <DeskArt id={trialCategory==='desk_theme'?trial.id:eq.deskTheme}/>
            <KeyboardBench expectedChar={null} showHands={trialCategory==='hand_material'}
              previewMaterial activeHandOnly={false} showFingerHint={false} hintMode="off"
              handMaterial={trialCategory==='hand_material'?trial.id:eq.handMaterial}
              trySound={trialCategory==='sound_pack'?trial.id:undefined}
              keyboardStyle={eq.keyboardStyle} keyEffect={eq.keyEffect} theme={theme}/>
          </div>
        </section>
      )}
      {!groupedSections.length && <p role="status">当前筛选下没有商品，请切换稀有度或分类。</p>}

      {/* Live Keyboard Style Workshop Preview Bench */}
      {showKeyboardWorkshop && (
        <section ref={workshopRef} className="kbd-workshop" aria-label="实时键盘工坊预览台">
          <div className="kbd-workshop-head">
            <div className="kbd-workshop-meta">
              <div className="shopv-stage-eyebrow">
                <Keyboard size={13} aria-hidden="true" />
                实时键盘工坊 · 直接敲击任意按键试打
              </div>
              <h2 className="kbd-workshop-title">
                {previewKbdSpec.name}
                <span className="shopv-kbd-badge">{KEYBOARD_FAMILY_META[previewKbdSpec.family].label}</span>
                <span className={`achv-rarity rarity-${previewKbdSpec.rarity}`}>{RARITY_META[previewKbdSpec.rarity].label}</span>
              </h2>
              <p className="kbd-workshop-desc">
                {previewKbdSpec.tagline} · 按压行程 {previewKbdSpec.pressTravelPx}px · 俯角 {boards[previewKbdSpec.id].pitch}°
              </p>
            </div>
            <div className="kbd-workshop-controls">
              <select aria-label="快速试用键盘" className="pv-select" value={previewKbdSpec.id}
                onChange={e => setPreviewKeyboard(e.target.value as KeyboardStyleId)}>
                {KEYBOARD_STYLES.filter(s => !onlyNew || newItems.has(s.id)).map(spec => <option key={spec.id} value={spec.id}>{spec.name}</option>)}
              </select>
              <LightSelector/>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setWorkshopTheme((t) => (t === 'light' ? 'dark' : 'light'))}
              >
                {workshopTheme === 'dark' ? <Sun size={13} aria-hidden="true" /> : <Moon size={13} aria-hidden="true" />}
                {workshopTheme === 'dark' ? '浅色预览' : '深色预览'}
              </button>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setWorkshopHands((h) => !h)}
              >
                <Hand size={13} aria-hidden="true" />
                {workshopHands ? '隐藏 3D 手部' : '叠加 3D 手部'}
              </button>
              {previewKbdItem && renderActionControl(previewKbdItem)}
            </div>
          </div>

          {workshopHands && <HandSettings/>}
          <div className="kbd-family-pills" role="tablist" aria-label="键盘样式类别筛选">
            <button
              type="button"
              role="tab"
              aria-selected={kbdFamily === 'all'}
              className={`achv-pill ${kbdFamily === 'all' ? 'active' : ''}`}
              onClick={() => setKbdFamily('all')}
            >
              全部样式 ({KEYBOARD_STYLES.filter(s => !onlyNew || newItems.has(s.id)).length})
            </button>
            {KEYBOARD_FAMILY_ORDER.map((fam) => (
              <button
                key={fam}
                type="button"
                role="tab"
                aria-selected={kbdFamily === fam}
                className={`achv-pill ${kbdFamily === fam ? 'active' : ''}`}
                onClick={() => setKbdFamily(fam)}
              >
                {KEYBOARD_FAMILY_META[fam].label} ({KEYBOARD_STYLES.filter(s => s.family === fam && (!onlyNew || newItems.has(s.id))).length})
              </button>
            ))}
          </div>

          <div className={`kbd-workshop-stage ${workshopTheme === 'dark' ? 'is-dark' : 'is-light'}`}>
            <KeyboardBench
              expectedChar={null}
              showHands={workshopHands}
              activeHandOnly={false}
              showFingerHint={false}
              hintMode="off"
              handMaterial={eq.handMaterial}
              deskTheme={eq.deskTheme}
              keyEffect={eq.keyEffect}
              keyboardStyle={previewKeyboard}
              active={showKeyboardWorkshop}
              theme={workshopTheme}
            />
          </div>
        </section>
      )}

      {/* Live Interactive Keystroke Effect Preview Stage */}
      {showPreviewStage && (
        <section className="shopv-stage-card" aria-label="按键特效实时试玩台">
          <div className="shopv-stage-info">
            <div>
              <div className="shopv-stage-eyebrow">
                <Sparkles size={13} aria-hidden="true" />
                按键特效试玩台（{counts.get('key_effect')} 款）
              </div>
              <h2 className="shopv-stage-title">{previewMeta.name}</h2>
              <p className="shopv-stage-desc">
                {previewMeta.tagline} · 系列：{previewMeta.series}
              </p>
            </div>

            <div className="shopv-fx-tools">
              <input
                type="search"
                className="shopv-fx-search"
                value={fxQuery}
                onChange={(e) => setFxQuery(e.target.value)}
                placeholder="搜索特效名称或系列…"
                aria-label="搜索特效"
              />
              <span className="shopv-section-count tabular">{filteredFxOptions.length} 款</span>
            </div>

            <div className="shopv-effect-pills" role="group" aria-label="选择预览特效">
              {filteredFxOptions.map((opt) => (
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
                    className={`shopv-keycap ${isEnter ? 'is-enter' : ''}`}
                    onClick={() => triggerKeyBurst(k.code, k.tone)}
                  >
                    <KeySample id={eq.keyboardStyle} theme={theme} label={isEnter ? '↵' : k.label}/>
                  </button>
                );
              })}
            </div>
            <div className="shopv-arena-hint">点击键帽或直接敲击键盘 W / E / R / Enter 实时预览</div>
          </div>
        </section>
      )}

      {/* Store Sections */}
      {(() => {
        let remainingBudget = mountedCount;
        const safeCols = Math.max(1, gridMetrics.cols);
        return groupedSections.map((sec) => {
          const take =
            remainingBudget <= 0
              ? 0
              : remainingBudget >= sec.items.length
                ? sec.items.length
                : Math.min(sec.items.length, Math.ceil(remainingBudget / safeCols) * safeCols);
          remainingBudget -= take;
          const visibleItems = take === sec.items.length ? sec.items : sec.items.slice(0, take);
          const unmountedHeight =
            take < sec.items.length
              ? estimateRemainingHeight(sec.items, take, gridMetrics.cols, gridMetrics.isWide)
              : 0;
          return (
            <section
              key={sec.category}
              data-category={sec.category}
              className="shopv-section"
              aria-label={sec.label}
            >
              <div className="shopv-section-head">
                <h2 className="shopv-section-title">
                  {categoryIcon(sec.category)}
                  {sec.label}
                </h2>
                <span className="shopv-section-count tabular">{sec.items.length} 件商品</span>
              </div>

              <div className="shopv-grid">
                {visibleItems.map((item) => {
                  const canTry =
                    item.category === 'desk_theme' ||
                    item.category === 'hand_material' ||
                    item.category === 'sound_pack';
                  const isPreviewing =
                    (canTry && trial?.id === item.id) ||
                    (item.category === 'rank_frame' && item.id === selectedFrame?.id) ||
                    (item.category === 'key_effect' && previewEffect === item.id) ||
                    (item.category === 'keyboard_style' && previewKeyboard === item.id);
                  const isShieldItem = item.id === 'streak_shield' || item.id === 'streak_shield_bundle';
                  return (
                    <ShopItemCard
                      key={item.id}
                      item={item}
                      theme={theme}
                      isPreviewing={isPreviewing}
                      isBusy={busyId === item.id}
                      anyBusy={busyId !== null}
                      canAfford={progression.coins >= item.costCoins}
                      currentTierId={progression.rank.tierId}
                      selectedTier={item.category === 'rank_frame' ? selectedTier : ''}
                      streakShields={isShieldItem ? progression.streakShields : 0}
                      kitStatus={getKitStatus(item)}
                      onPurchase={handlePurchase}
                      onEquip={handleEquip}
                      onSelectKeyEffect={handleCardKeyEffect}
                      onSelectKeyboard={handleCardKeyboard}
                      onSelectFrame={handleCardFrame}
                      onTryItem={handleCardTry}
                    />
                  );
                })}
                {unmountedHeight > 0 && (
                  <div
                    className="shopv-grid-spacer"
                    aria-hidden="true"
                    style={{ height: unmountedHeight }}
                  />
                )}
              </div>
            </section>
          );
        });
      })()}
    </div>
  );
}

interface ShopActionControlProps {
  item: RewardItem;
  isBusy: boolean;
  anyBusy: boolean;
  canAfford: boolean;
  currentTierId: string;
  kitStatus: 'none' | 'complete' | 'partial';
  onPurchase: (item: RewardItem) => void;
  onEquip: (item: RewardItem) => void;
}

function ShopActionControl({
  item,
  isBusy,
  anyBusy,
  canAfford,
  currentTierId,
  kitStatus,
  onPurchase,
  onEquip
}: ShopActionControlProps) {
  if (item.category === 'consumable') {
    if (kitStatus !== 'none') {
      return (
        <span className="shopv-equipped-tag">
          {kitStatus === 'complete' ? '套装已集齐' : '已拥有其中一件'}
        </span>
      );
    }
    return (
      <button
        type="button"
        className="shopv-btn-buy"
        disabled={anyBusy || isBusy || !canAfford}
        title={canAfford ? `消耗 ${item.costCoins} 积分兑换` : '键力积分不足'}
        onClick={(e) => {
          e.stopPropagation();
          onPurchase(item);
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
        disabled={anyBusy || isBusy}
        onClick={(e) => {
          e.stopPropagation();
          onEquip(item);
        }}
      >
        {isBusy ? '装备中…' : '装备使用'}
      </button>
    );
  }

  const reqLabel = formatUnlockRequirement(item.unlockRequirement);
  const reqMet = isUnlockRequirementMet(item.unlockRequirement, currentTierId);
  const blockedByReq = !item.unlocked && !reqMet;

  return (
    <button
      type="button"
      className="shopv-btn-buy"
      disabled={anyBusy || isBusy || !canAfford || blockedByReq}
      title={
        blockedByReq
          ? (reqLabel ?? '暂未满足解锁条件')
          : canAfford
            ? `消耗 ${item.costCoins} 积分兑换`
            : '键力积分不足'
      }
      onClick={(e) => {
        e.stopPropagation();
        onPurchase(item);
      }}
    >
      {isBusy ? '兑换中…' : blockedByReq ? (reqLabel ?? '未解锁') : `消耗 ${item.costCoins} 积分兑换`}
    </button>
  );
}

interface ShopItemCardProps {
  item: RewardItem;
  theme: 'light' | 'dark';
  isPreviewing: boolean;
  isBusy: boolean;
  anyBusy: boolean;
  canAfford: boolean;
  currentTierId: string;
  selectedTier: string;
  streakShields: number;
  kitStatus: 'none' | 'complete' | 'partial';
  onPurchase: (item: RewardItem) => void;
  onEquip: (item: RewardItem) => void;
  onSelectKeyEffect: (id: KeyEffectId) => void;
  onSelectKeyboard: (id: KeyboardStyleId) => void;
  onSelectFrame: (id: string) => void;
  onTryItem: (category: RewardCategory, id: string) => void;
}

const ShopItemCard = memo(function ShopItemCard({
  item,
  theme,
  isPreviewing,
  isBusy,
  anyBusy,
  canAfford,
  currentTierId,
  selectedTier,
  streakShields,
  kitStatus,
  onPurchase,
  onEquip,
  onSelectKeyEffect,
  onSelectKeyboard,
  onSelectFrame,
  onTryItem
}: ShopItemCardProps) {
  const isKeyEffect = item.category === 'key_effect';
  const isKbdStyle = item.category === 'keyboard_style';
  const isFrame = item.category === 'rank_frame';
  const canTry =
    item.category === 'desk_theme' ||
    item.category === 'hand_material' ||
    item.category === 'sound_pack';
  const isPreviewable = isKeyEffect || isKbdStyle || isFrame;
  const swatch = getSwatch(item.previewToken ?? item.id);
  const isShield = item.id === 'streak_shield' || item.id === 'streak_shield_bundle';
  const rarity = normalizeRarity(item.rarity);
  const rarityLabel = RARITY_META[rarity].label;

  const triggerPreview = () => {
    if (isKeyEffect) {
      onSelectKeyEffect(item.id as KeyEffectId);
    } else if (isKbdStyle) {
      onSelectKeyboard(item.id as KeyboardStyleId);
    } else if (isFrame) {
      onSelectFrame(item.id);
    }
  };

  return (
    <article
      onPointerMove={followLight}
      className={`shopv-item rarity-${rarity} ${item.equipped ? 'is-equipped' : ''} ${isPreviewable ? 'is-previewable' : ''} ${isPreviewing ? 'is-previewing' : ''}`}
      onClick={isPreviewable ? triggerPreview : undefined}
    >
      <Engraving tier={rarity} />
      <div className="shopv-item-top">
        <div
          className="shopv-swatch"
          style={{
            background: swatch.bg,
            boxShadow: `0 6px 16px -8px ${swatch.ring}`
          }}
          aria-hidden="true"
        >
          {isFrame ? (
            <RankEmblem thumbnail tierId={selectedTier} frameId={item.id} size={48} theme={theme} />
          ) : isKbdStyle ? (
            <KeySample id={item.id} theme={theme} />
          ) : (
            categoryIcon(item.category)
          )}
          <Insignia tier={rarity} />
        </div>

        <div className="shopv-item-copy">
          <div className="shopv-item-name-row">
            {isPreviewable ? (
              <button
                type="button"
                className="shopv-item-name shopv-preview-trigger"
                aria-label={`预览 ${item.name}`}
                aria-pressed={isPreviewing}
                onClick={(e) => {
                  e.stopPropagation();
                  triggerPreview();
                }}
              >
                {item.name}
              </button>
            ) : (
              <span className="shopv-item-name">{item.name}</span>
            )}
            <span className="shopv-item-pills">
              <span className={`achv-rarity rarity-${rarity}`}>{rarityLabel}</span>
              {item.badgeText && (
                <span className={`shopv-badge-pill rarity-${rarity}`}>{item.badgeText}</span>
              )}
              {!item.unlocked && item.unlockRequirement && (
                <span
                  className="shopv-badge-pill"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}
                >
                  <Lock size={10} aria-hidden="true" />
                  {formatUnlockRequirement(item.unlockRequirement)}
                </span>
              )}
              {isShield && <span className="shopv-qty-pill tabular">拥有 ×{streakShields}</span>}
              {isPreviewing && !item.equipped && <span className="shopv-preview-tag">预览中</span>}
            </span>
          </div>
          <div className="shopv-item-desc">{item.description}</div>
        </div>
      </div>

      {canTry && (
        <div className="trial-buttons">
          <button
            className="achv-pill"
            type="button"
            aria-label={'试用' + item.name}
            onClick={() => onTryItem(item.category as RewardCategory, item.id)}
          >
            {isPreviewing ? '正在试用' : item.category === 'sound_pack' ? '上键盘试打' : '上手预览'}
          </button>
          {item.category === 'sound_pack' && <Audition id={item.id} name={item.name} />}
        </div>
      )}
      <div className="shopv-item-foot tabular">
        {item.costCoins === 0 ? (
          <span className="shopv-price-meta is-free">默认免费解锁</span>
        ) : (
          <span className="shopv-price-meta">
            <Coins size={13} aria-hidden="true" />
            {item.costCoins.toLocaleString()} 积分
          </span>
        )}
        <ShopActionControl
          item={item}
          isBusy={isBusy}
          anyBusy={anyBusy}
          canAfford={canAfford}
          currentTierId={currentTierId}
          kitStatus={kitStatus}
          onPurchase={onPurchase}
          onEquip={onEquip}
        />
      </div>
    </article>
  );
});

// Keep high-frequency keyboard input inside the preview instead of reconciling
// the catalog on every keydown.
function KeyboardBench({trySound,...props}: React.ComponentProps<typeof KeyboardHandGuide> & {trySound?: string}) {
  const [workshopPressed, setWorkshopPressed] = useState<{ key: string; code?: string; correct: boolean; seq: number } | null>(null);
  const seqRef = useRef(0);
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (e.target instanceof HTMLElement && e.target.closest('input,textarea,select,[contenteditable=true]')) return;
      if (
        e.target instanceof Element &&
        e.target.closest('button, a, [role="button"], [role="tab"]') &&
        (e.key === ' ' || e.key === 'Enter')
      ) {
        return;
      }
      if (e.key === ' ') e.preventDefault();
      if (trySound) auditionSwitch(trySound, e.code || e.key);
      else playSwitch(e.code || e.key, true);
      setWorkshopPressed({ key: e.key, code: e.code, correct: true, seq: ++seqRef.current });
    };
    window.addEventListener('keydown', press);
    return () => window.removeEventListener('keydown', press);
  }, [trySound]);
  return <KeyboardHandGuide {...props} lastPressed={workshopPressed}/>;
}
