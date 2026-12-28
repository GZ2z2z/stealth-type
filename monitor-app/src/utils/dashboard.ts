import { KEY_EFFECT_IDS } from '../effects/catalog';
import { KEYBOARD_STYLE_IDS } from '../keyboard/styles';
import type {
  AppSettings,
  DailyPoint,
  EquippedCosmetics,
  KeyboardStyleId,
  KeyEffectId,
  KeyStat,
  OverviewStats,
  PrescriptionStep,
  ProgressionOverview,
  RankInfo,
  SpeedUnit,
  SyncConfig,
  SyncStatus,
  TypingEventPayload
} from '../types';

export const DAILY_GOAL_CHARS_MIN = 100;
export const DAILY_GOAL_CHARS_MAX = 500_000;
export const DAILY_GOAL_MINUTES_MIN = 1;
export const DAILY_GOAL_MINUTES_MAX = 1440;

export const THEME_STORAGE_KEY = 'stealthtype.resolvedTheme.v1';
export const PRACTICE_PREFS_STORAGE_KEY = 'stealthtype.practicePrefs.v1';
export const AUTO_COACH_STORAGE_KEY = 'stealthtype.autoCoach.v1';
export const SPEED_UNIT_EVENT = 'stealthtype:speed-unit';

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'system',
  dailyGoalChars: 1500,
  dailyGoalMinutes: 15,
  autostart: false
};

export const DEFAULT_EQUIPPED_COSMETICS: EquippedCosmetics = {
  handMaterial: 'frost',
  deskTheme: 'porcelain',
  soundPack: 'thock',
  rankFrame: 'default',
  keyEffect: 'none',
  keyboardStyle: 'kbd_3d_studio'
};

export { KEY_EFFECT_IDS, KEYBOARD_STYLE_IDS };

export function normalizeKeyEffect(raw: unknown): KeyEffectId {
  if (typeof raw === 'string' && (KEY_EFFECT_IDS as readonly string[]).includes(raw)) {
    return raw as KeyEffectId;
  }
  return 'none';
}

export function normalizeKeyboardStyle(raw: unknown): KeyboardStyleId {
  if (typeof raw === 'string' && (KEYBOARD_STYLE_IDS as readonly string[]).includes(raw)) {
    return raw as KeyboardStyleId;
  }
  return 'kbd_3d_studio';
}

export const DEFAULT_SYNC_CONFIG: SyncConfig = {
  enabled: false,
  serverUrl: 'http://127.0.0.1:37890',
  token: '',
  deviceId: '',
  deviceName: 'Windows 主力机',
  autoSyncOnComplete: true,
  autoSyncOnStartup: true
};

export function safeFinite(value: number, fallback = 0): number {
  return Number.isFinite(value) ? value : fallback;
}

export function clampInt(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.round(value)));
}

export function clampDailyGoalChars(value: number): number {
  return clampInt(value, DAILY_GOAL_CHARS_MIN, DAILY_GOAL_CHARS_MAX, DEFAULT_SETTINGS.dailyGoalChars);
}

export function clampDailyGoalMinutes(value: number): number {
  return clampInt(value, DAILY_GOAL_MINUTES_MIN, DAILY_GOAL_MINUTES_MAX, DEFAULT_SETTINGS.dailyGoalMinutes);
}

export function sanitizeTheme(value: unknown): AppSettings['theme'] {
  if (value === 'light' || value === 'dark' || value === 'system') {
    return value;
  }
  return 'system';
}

export function resolveTheme(theme: AppSettings['theme'], prefersDark: boolean): 'light' | 'dark' {
  if (theme === 'light' || theme === 'dark') {
    return theme;
  }
  return prefersDark ? 'dark' : 'light';
}

export function sanitizeSettings(
  raw: Partial<AppSettings> | null | undefined,
  fallback: AppSettings = DEFAULT_SETTINGS
): AppSettings {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  return {
    theme: sanitizeTheme(raw.theme ?? fallback.theme),
    dailyGoalChars: clampDailyGoalChars(
      typeof raw.dailyGoalChars === 'number' ? raw.dailyGoalChars : fallback.dailyGoalChars
    ),
    dailyGoalMinutes: clampDailyGoalMinutes(
      typeof raw.dailyGoalMinutes === 'number' ? raw.dailyGoalMinutes : fallback.dailyGoalMinutes
    ),
    autostart: typeof raw.autostart === 'boolean' ? raw.autostart : fallback.autostart
  };
}

export function sanitizeSyncConfig(
  raw: Partial<SyncConfig> | null | undefined,
  fallback: SyncConfig = DEFAULT_SYNC_CONFIG
): SyncConfig {
  if (!raw || typeof raw !== 'object') {
    return { ...fallback };
  }
  const url = typeof raw.serverUrl === 'string' ? raw.serverUrl.trim().replace(/\/+$/, '') : fallback.serverUrl;
  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : fallback.enabled,
    serverUrl: url || DEFAULT_SYNC_CONFIG.serverUrl,
    token: typeof raw.token === 'string' ? raw.token.trim() : fallback.token,
    deviceId: typeof raw.deviceId === 'string' ? raw.deviceId.trim() : fallback.deviceId,
    deviceName:
      typeof raw.deviceName === 'string' && raw.deviceName.trim().length > 0
        ? raw.deviceName.trim()
        : fallback.deviceName,
    autoSyncOnComplete:
      typeof raw.autoSyncOnComplete === 'boolean' ? raw.autoSyncOnComplete : fallback.autoSyncOnComplete,
    autoSyncOnStartup:
      typeof raw.autoSyncOnStartup === 'boolean' ? raw.autoSyncOnStartup : fallback.autoSyncOnStartup
  };
}

export function sanitizeLocalEvents(
  events: ReadonlyArray<TypingEventPayload>
): Array<Record<string, unknown>> {
  return events.map((ev) => {
    const { epoch: _epoch, ...rest } = ev;
    return rest;
  });
}

export function countUnclaimedAchievements(prog: ProgressionOverview | null | undefined): number {
  if (!prog) {
    return 0;
  }
  return prog.achievements.filter((a) =>
    a.pendingStageCount !== undefined ? a.pendingStageCount > 0 : a.unlocked && !a.claimed
  ).length;
}

export function countUnclaimedAchievementStages(prog: ProgressionOverview | null | undefined): number {
  if (!prog) {
    return 0;
  }
  if (prog.achievements.length === 0) {
    return prog.unclaimedAchievementStageCount ?? 0;
  }
  return prog.achievements.reduce(
    (sum, a) => sum + (a.pendingStageCount ?? (a.unlocked && !a.claimed ? 1 : 0)),
    0
  );
}

export function countUnclaimedGrowth(prog: ProgressionOverview | null | undefined): number {
  if (!prog) {
    return 0;
  }
  const checkIn = prog.checkedInToday ? 0 : 1;
  const daily = prog.dailyQuests.filter((q) => q.completed && !q.claimed).length;
  const weekly = prog.weeklyQuests.filter((q) => q.completed && !q.claimed).length;
  const milestones = prog.milestones.filter((m) => m.unlocked && !m.claimed).length;
  return checkIn + daily + weekly + milestones;
}

export function countUnclaimedProgression(prog: ProgressionOverview | null | undefined): number {
  if (!prog) {
    return 0;
  }
  return countUnclaimedGrowth(prog) + countUnclaimedAchievements(prog);
}

export const RARITY_ORDER = ['common', 'rare', 'epic', 'legendary'] as const;

export type RarityTierKey = (typeof RARITY_ORDER)[number];

export const RARITY_META: Record<
  RarityTierKey,
  { label: string; colorName: string; rank: number; priceHint: string }
> = {
  common: { label: '普通', colorName: '白', rank: 0, priceHint: '0 – 300 积分' },
  rare: { label: '稀有', colorName: '蓝', rank: 1, priceHint: '400 – 650 积分' },
  epic: { label: '史诗', colorName: '紫', rank: 2, priceHint: '800 – 1,300 积分' },
  legendary: { label: '传说', colorName: '橙', rank: 3, priceHint: '1,350 – 3,200 积分' }
};

export function normalizeRarity(raw: string | undefined | null): RarityTierKey {
  if (raw === 'rare' || raw === 'epic' || raw === 'legendary') {
    return raw;
  }
  return 'common';
}

export function formatTodayGrowthResetHint(
  growthStartedAt: number | null | undefined,
  nowMs = Date.now()
): string | null {
  if (!growthStartedAt || !Number.isFinite(growthStartedAt) || growthStartedAt <= 0) {
    return null;
  }
  const now = new Date(nowMs);
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (growthStartedAt <= startOfToday || growthStartedAt > nowMs + 60_000) {
    return null;
  }
  const d = new Date(growthStartedAt);
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `自 ${hh}:${mm} 重置起`;
}

export function formatRankLabel(rank: Pick<RankInfo, 'tierName' | 'division' | 'title'>): {
  primary: string;
  subtitle: string;
} {
  const tierName = (rank.tierName || '').trim();
  const division = (rank.division || '').trim();
  const primary = division ? `${tierName} ${division}` : tierName;
  const rawTitle = (rank.title || '').trim();
  const subtitle =
    !rawTitle || rawTitle === primary || rawTitle === tierName ? '' : rawTitle;
  return { primary, subtitle };
}

export function formatRelativeTime(ts: number | null | undefined, nowMs = Date.now()): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return '尚未同步';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 30) return '刚刚';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分钟前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小时前`;
  return `${Math.floor(diffSec / 86400)} 天前`;
}

export function getSyncBadgeSummary(
  status: SyncStatus | null | undefined,
  syncing = false
): { label: string; tone: 'synced' | 'pending' | 'offline' | 'disabled' | 'syncing' } {
  if (syncing || status?.state === 'syncing') {
    return { label: '同步中', tone: 'syncing' };
  }
  if (!status || !status.config.enabled) {
    return { label: '未启用同步', tone: 'disabled' };
  }
  if (status.state === 'offline' || status.state === 'error') {
    return {
      label: status.pendingOutbox > 0 ? `离线 · 待传 ${status.pendingOutbox}` : '同步离线',
      tone: 'offline'
    };
  }
  if (status.pendingOutbox > 0) {
    return { label: `待同步 ${status.pendingOutbox}`, tone: 'pending' };
  }
  const count = status.devices.length;
  return { label: count > 0 ? `已同步 · ${count}台` : '已同步', tone: 'synced' };
}

export function readCachedResolvedTheme(): 'light' | 'dark' | null {
  try {
    if (typeof localStorage === 'undefined') {
      return null;
    }
    const raw = localStorage.getItem(THEME_STORAGE_KEY);
    return raw === 'light' || raw === 'dark' ? raw : null;
  } catch {
    return null;
  }
}

export function writeCachedResolvedTheme(resolved: 'light' | 'dark'): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(THEME_STORAGE_KEY, resolved);
    }
  } catch {
    // Ignore storage failures
  }
}

export function readStoredSpeedUnit(): SpeedUnit {
  try {
    if (typeof localStorage === 'undefined') {
      return 'cpm';
    }
    const raw = localStorage.getItem(PRACTICE_PREFS_STORAGE_KEY);
    if (!raw) {
      return 'cpm';
    }
    const parsed = JSON.parse(raw) as { speedUnit?: unknown };
    return parsed.speedUnit === 'wpm' ? 'wpm' : 'cpm';
  } catch {
    return 'cpm';
  }
}

export function writeStoredSpeedUnit(unit: SpeedUnit): void {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(PRACTICE_PREFS_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const next =
        typeof parsed === 'object' && parsed !== null ? { ...parsed, speedUnit: unit } : { speedUnit: unit };
      localStorage.setItem(PRACTICE_PREFS_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    // Ignore storage failures
  }
  if (typeof window !== 'undefined' && typeof CustomEvent !== 'undefined') {
    window.dispatchEvent(new CustomEvent<SpeedUnit>(SPEED_UNIT_EVENT, { detail: unit }));
  }
}

export function clearStoredAutoCoach(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(AUTO_COACH_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures
  }
}

export function formatFixed(value: number, digits = 1): string {
  const safe = safeFinite(value, 0);
  return safe.toFixed(digits);
}

export function formatPercent(ratio: number, digits = 1): string {
  const safe = Math.min(1, Math.max(0, safeFinite(ratio, 0)));
  return `${(safe * 100).toFixed(digits)}%`;
}

export function formatDateTime(ts: number): string {
  if (!Number.isFinite(ts) || ts <= 0) {
    return '--';
  }
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) {
    return '--';
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

export function formatLastPracticed(ts: number | null, nowYear = new Date().getFullYear()): string {
  if (!ts || !Number.isFinite(ts) || ts <= 0) {
    return '尚未练习';
  }
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) {
    return '尚未练习';
  }
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  if (yyyy !== nowYear) {
    return `${yyyy}-${mm}-${dd}`;
  }
  return `${mm}-${dd} ${hh}:${mi}`;
}

export function formatDuration(ms: number): string {
  const safe = Math.max(0, safeFinite(ms, 0));
  const secs = Math.round(safe / 1000);
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return m > 0 ? `${m}分${s}秒` : `${s}秒`;
}

export function classifySessionSource(languageId: string): 'desktop' | 'vscode' {
  return languageId === 'stealthtype-studio' ? 'desktop' : 'vscode';
}

export interface ActivityRingProgress {
  rawCharPct: number;
  ringCharPct: number;
  displayCharPct: number;
  ringMinPct: number;
}

export function computeActivityRingProgress(
  charsDone: number,
  charsGoal: number,
  minutesDone: number,
  minutesGoal: number
): ActivityRingProgress {
  const safeChars = Math.max(0, safeFinite(charsDone, 0));
  const safeCharsGoal = Math.max(0, safeFinite(charsGoal, 0));
  const safeMins = Math.max(0, safeFinite(minutesDone, 0));
  const safeMinsGoal = Math.max(0, safeFinite(minutesGoal, 0));

  const rawCharPct = safeCharsGoal > 0 ? safeChars / safeCharsGoal : 0;
  const rawMinPct = safeMinsGoal > 0 ? safeMins / safeMinsGoal : 0;
  return {
    rawCharPct,
    ringCharPct: Math.min(1, Math.max(0, rawCharPct)),
    displayCharPct: Math.round(rawCharPct * 100),
    ringMinPct: Math.min(1, Math.max(0, rawMinPct))
  };
}

export function isDailyPointActive(point: DailyPoint): boolean {
  return safeFinite(point.durationMs) > 0 || safeFinite(point.avgCpm) > 0;
}

export function hasDailyPractice(point: DailyPoint): boolean {
  return safeFinite(point.keystrokes) > 0 || isDailyPointActive(point);
}

export function hasOverviewRangeActivity(data: OverviewStats | null): boolean {
  if (!data) {
    return false;
  }
  return safeFinite(data.avgCpm) > 0 || data.trendSeries.some(isDailyPointActive);
}

export function resolvePrescriptionTargetBank(step: PrescriptionStep): string | undefined {
  if (step.targetBankId && step.targetBankId.trim().length > 0) {
    return step.targetBankId.trim();
  }
  const sc = step.shortcut.trim().toLowerCase();
  if (sc.includes('alt+r')) {
    return '__auto__';
  }
  if (sc === 'alt+w') {
    return 'weak-drill';
  }
  if (sc === 'alt+t') {
    return 'mixed-all';
  }
  return undefined;
}

export interface ChartPoint {
  x: number;
  y: number;
}

export function buildSmoothPath(points: ReadonlyArray<ChartPoint>): string {
  if (points.length === 0) {
    return '';
  }
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y}`;
  }
  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length; i += 1) {
    const prev = points[i - 1];
    const curr = points[i];
    const cx = (prev.x + curr.x) / 2;
    d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
  }
  return d;
}

export interface SegmentedChartPaths {
  paths: string[];
  isolatedPoints: ChartPoint[];
}

export function buildSegmentedSmoothPaths(
  points: ReadonlyArray<ChartPoint | null>
): SegmentedChartPaths {
  const paths: string[] = [];
  const isolatedPoints: ChartPoint[] = [];
  let segment: ChartPoint[] = [];

  const flush = () => {
    if (segment.length === 1) {
      isolatedPoints.push(segment[0]);
    } else if (segment.length > 1) {
      paths.push(buildSmoothPath(segment));
    }
    segment = [];
  };

  for (const pt of points) {
    if (pt === null) {
      flush();
    } else {
      segment.push(pt);
    }
  }
  flush();

  return { paths, isolatedPoints };
}

export function shouldShowXAxisLabel(index: number, total: number, step: number): boolean {
  if (total <= 1) {
    return true;
  }
  if (index === 0 || index === total - 1) {
    return true;
  }
  if (step <= 0 || index % step !== 0) {
    return false;
  }
  return total - 1 - index >= Math.max(1, Math.ceil(step * 0.6));
}

export function parseIsoLocalDate(iso: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) {
    return null;
  }
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const d = new Date(year, month - 1, day);
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) {
    return null;
  }
  return d;
}

export interface CalendarGrid {
  columns: Array<Array<DailyPoint | null>>;
  monthLabels: Array<{ colIndex: number; label: string }>;
}

export function buildCalendarColumns(data: ReadonlyArray<DailyPoint>): CalendarGrid {
  if (data.length === 0) {
    return { columns: [], monthLabels: [] };
  }
  const firstDate = parseIsoLocalDate(data[0].date);
  const startWeekday = firstDate ? firstDate.getDay() : 0; // 0 = Sun .. 6 = Sat

  const padded: Array<DailyPoint | null> = [];
  for (let i = 0; i < startWeekday; i += 1) {
    padded.push(null);
  }
  for (const item of data) {
    padded.push(item);
  }
  while (padded.length % 7 !== 0) {
    padded.push(null);
  }

  const columns: Array<Array<DailyPoint | null>> = [];
  for (let i = 0; i < padded.length; i += 7) {
    columns.push(padded.slice(i, i + 7));
  }

  const monthLabels: Array<{ colIndex: number; label: string }> = [];
  let lastMonth = -1;
  let lastLabelCol = -4;
  for (let ci = 0; ci < columns.length; ci += 1) {
    const firstNonNull = columns[ci].find((cell): cell is DailyPoint => cell !== null);
    if (!firstNonNull) {
      continue;
    }
    const d = parseIsoLocalDate(firstNonNull.date);
    if (!d) {
      continue;
    }
    const month = d.getMonth() + 1;
    if (month !== lastMonth) {
      if (ci - lastLabelCol >= 3) {
        monthLabels.push({ colIndex: ci, label: `${month}月` });
        lastLabelCol = ci;
      }
      lastMonth = month;
    }
  }

  return { columns, monthLabels };
}

export function getHeatmapLevel(count: number, maxVal: number): 0 | 1 | 2 | 3 | 4 {
  const safeCount = safeFinite(count, 0);
  if (safeCount <= 0) {
    return 0;
  }
  const denom = Math.max(1, safeFinite(maxVal, 1));
  const ratio = safeCount / denom;
  if (ratio < 0.25) return 1;
  if (ratio < 0.5) return 2;
  if (ratio < 0.78) return 3;
  return 4;
}

export interface AnsiHeatmapKeyDef {
  id: string;
  label: string;
  sub?: string;
  match?: readonly string[];
  finger?: string;
  u: number;
  decorative?: boolean;
}

export const ANSI_HEATMAP_ROWS: ReadonlyArray<ReadonlyArray<AnsiHeatmapKeyDef>> = [
  [
    { id: '`', label: '`', sub: '~', match: ['`', '~'], finger: '左1', u: 1 },
    { id: '1', label: '1', sub: '!', match: ['1', '!'], finger: '左1', u: 1 },
    { id: '2', label: '2', sub: '@', match: ['2', '@'], finger: '左2', u: 1 },
    { id: '3', label: '3', sub: '#', match: ['3', '#'], finger: '左3', u: 1 },
    { id: '4', label: '4', sub: '$', match: ['4', '$'], finger: '左4', u: 1 },
    { id: '5', label: '5', sub: '%', match: ['5', '%'], finger: '左4', u: 1 },
    { id: '6', label: '6', sub: '^', match: ['6', '^'], finger: '右2', u: 1 },
    { id: '7', label: '7', sub: '&', match: ['7', '&'], finger: '右2', u: 1 },
    { id: '8', label: '8', sub: '*', match: ['8', '*'], finger: '右3', u: 1 },
    { id: '9', label: '9', sub: '(', match: ['9', '('], finger: '右4', u: 1 },
    { id: '0', label: '0', sub: ')', match: ['0', ')'], finger: '右5', u: 1 },
    { id: '-', label: '-', sub: '_', match: ['-', '_'], finger: '右5', u: 1 },
    { id: '=', label: '=', sub: '+', match: ['=', '+'], finger: '右5', u: 1 },
    { id: 'backspace', label: '⌫', u: 2, decorative: true }
  ],
  [
    { id: 'tab', label: 'Tab', u: 1.5, decorative: true },
    { id: 'q', label: 'Q', match: ['q', 'Q'], finger: '左1', u: 1 },
    { id: 'w', label: 'W', match: ['w', 'W'], finger: '左2', u: 1 },
    { id: 'e', label: 'E', match: ['e', 'E'], finger: '左3', u: 1 },
    { id: 'r', label: 'R', match: ['r', 'R'], finger: '左4', u: 1 },
    { id: 't', label: 'T', match: ['t', 'T'], finger: '左4', u: 1 },
    { id: 'y', label: 'Y', match: ['y', 'Y'], finger: '右2', u: 1 },
    { id: 'u', label: 'U', match: ['u', 'U'], finger: '右2', u: 1 },
    { id: 'i', label: 'I', match: ['i', 'I'], finger: '右3', u: 1 },
    { id: 'o', label: 'O', match: ['o', 'O'], finger: '右4', u: 1 },
    { id: 'p', label: 'P', match: ['p', 'P'], finger: '右5', u: 1 },
    { id: '[', label: '[', sub: '{', match: ['[', '{'], finger: '右5', u: 1 },
    { id: ']', label: ']', sub: '}', match: [']', '}'], finger: '右5', u: 1 },
    { id: '\\', label: '\\', sub: '|', match: ['\\', '|'], finger: '右5', u: 1.5 }
  ],
  [
    { id: 'caps', label: 'Caps', u: 1.75, decorative: true },
    { id: 'a', label: 'A', match: ['a', 'A'], finger: '左1', u: 1 },
    { id: 's', label: 'S', match: ['s', 'S'], finger: '左2', u: 1 },
    { id: 'd', label: 'D', match: ['d', 'D'], finger: '左3', u: 1 },
    { id: 'f', label: 'F', match: ['f', 'F'], finger: '左4', u: 1 },
    { id: 'g', label: 'G', match: ['g', 'G'], finger: '左4', u: 1 },
    { id: 'h', label: 'H', match: ['h', 'H'], finger: '右2', u: 1 },
    { id: 'j', label: 'J', match: ['j', 'J'], finger: '右2', u: 1 },
    { id: 'k', label: 'K', match: ['k', 'K'], finger: '右3', u: 1 },
    { id: 'l', label: 'L', match: ['l', 'L'], finger: '右4', u: 1 },
    { id: ';', label: ';', sub: ':', match: [';', ':'], finger: '右5', u: 1 },
    { id: "'", label: "'", sub: '"', match: ["'", '"'], finger: '右5', u: 1 },
    { id: 'enter', label: 'Enter', u: 2.25, decorative: true }
  ],
  [
    { id: 'shift-left', label: 'Shift', u: 2.25, decorative: true },
    { id: 'z', label: 'Z', match: ['z', 'Z'], finger: '左1', u: 1 },
    { id: 'x', label: 'X', match: ['x', 'X'], finger: '左2', u: 1 },
    { id: 'c', label: 'C', match: ['c', 'C'], finger: '左3', u: 1 },
    { id: 'v', label: 'V', match: ['v', 'V'], finger: '左4', u: 1 },
    { id: 'b', label: 'B', match: ['b', 'B'], finger: '左4', u: 1 },
    { id: 'n', label: 'N', match: ['n', 'N'], finger: '右2', u: 1 },
    { id: 'm', label: 'M', match: ['m', 'M'], finger: '右2', u: 1 },
    { id: ',', label: ',', sub: '<', match: [',', '<'], finger: '右3', u: 1 },
    { id: '.', label: '.', sub: '>', match: ['.', '>'], finger: '右4', u: 1 },
    { id: '/', label: '/', sub: '?', match: ['/', '?'], finger: '右5', u: 1 },
    { id: 'shift-right', label: 'Shift', u: 2.75, decorative: true }
  ],
  [
    { id: 'ctrl-l', label: 'Ctrl', u: 1.25, decorative: true },
    { id: 'win-l', label: 'Win', u: 1.25, decorative: true },
    { id: 'alt-l', label: 'Alt', u: 1.25, decorative: true },
    { id: 'space', label: 'Space', match: [' '], finger: '右1', u: 6.25 },
    { id: 'alt-r', label: 'Alt', u: 1.25, decorative: true },
    { id: 'fn', label: 'Fn', u: 1.25, decorative: true },
    { id: 'menu', label: 'Menu', u: 1.25, decorative: true },
    { id: 'ctrl-r', label: 'Ctrl', u: 1.25, decorative: true }
  ]
];

export interface MergedKeyStat {
  count: number;
  err: number;
  errRate: number;
  lat: number;
  hasLatency: boolean;
  p50: number;
  p90: number;
  relRatio: number;
}

export function mergeKeyStats(
  matchChars: ReadonlyArray<string>,
  byKey: ReadonlyMap<string, KeyStat>
): MergedKeyStat {
  let count = 0;
  let err = 0;
  let latSum = 0;
  let latCount = 0;
  let p50Sum = 0;
  let p50Count = 0;
  let p90Max = 0;
  let relSum = 0;
  let relCount = 0;
  for (const ch of matchChars) {
    const st = byKey.get(ch);
    if (!st) {
      continue;
    }
    const c = Math.max(0, safeFinite(st.count, 0));
    const e = Math.max(0, safeFinite(st.errorCount, 0));
    const l = safeFinite(st.avgLatencyMs, 0);
    const p50 = safeFinite(st.p50LatencyMs ?? 0, 0);
    const p90 = safeFinite(st.p90LatencyMs ?? 0, 0);
    const rel = safeFinite(st.relativeLatencyRatio ?? 0, 0);
    count += c;
    err += e;
    if (l > 0 && c > 0) {
      latSum += l * c;
      latCount += c;
    }
    if (p50 > 0 && c > 0) {
      p50Sum += p50 * c;
      p50Count += c;
    }
    if (p90 > p90Max) {
      p90Max = p90;
    }
    if (rel > 0 && c > 0) {
      relSum += rel * c;
      relCount += c;
    }
  }
  const lat = latCount > 0 ? latSum / latCount : 0;
  const p50 = p50Count > 0 ? p50Sum / p50Count : lat;
  const relRatio = relCount > 0 ? relSum / relCount : 0;
  return {
    count,
    err,
    errRate: count > 0 ? err / count : 0,
    lat,
    hasLatency: (latCount > 0 && lat > 0) || (p50Count > 0 && p50 > 0),
    p50,
    p90: p90Max,
    relRatio
  };
}

export type KeyHeatTier = 'empty' | 'good' | 'info' | 'warn' | 'bad' | 'severe';

export type HeatmapMetric = 'errorRate' | 'latency' | 'drag';

export function computeKeyDragScore(stat: {
  errorRate: number;
  relativeLatencyRatio?: number;
  count?: number;
}): number {
  const rawErrRate = Math.max(0, safeFinite(stat.errorRate, 0));
  const count = stat.count;
  const EB_PRIOR = 0.04;
  const EB_ALPHA = 10;
  const errRate =
    count !== undefined && Number.isFinite(count) && count > 0 && count < 15 && rawErrRate > EB_PRIOR
      ? (rawErrRate * count + EB_PRIOR * EB_ALPHA) / (count + EB_ALPHA)
      : rawErrRate;
  const ratio = Math.max(0, safeFinite(stat.relativeLatencyRatio ?? 0, 0));
  return Math.round((140 * errRate + 80 * Math.max(0, ratio - 1)) * 10) / 10;
}

export function getKeyHeatTier(
  stat: MergedKeyStat,
  metric: HeatmapMetric
): KeyHeatTier {
  if (stat.count <= 0) {
    return 'empty';
  }
  if (metric === 'errorRate') {
    if (stat.errRate === 0) return 'good';
    if (stat.errRate < 0.06) return 'warn';
    if (stat.errRate < 0.14) return 'bad';
    return 'severe';
  }
  if (metric === 'drag') {
    if (!stat.hasLatency && stat.errRate <= 0) return 'empty';
    const score = computeKeyDragScore({
      errorRate: stat.errRate,
      relativeLatencyRatio: stat.relRatio,
      count: stat.count
    });
    if (score <= 0) return 'good';
    if (score <= 12) return 'info';
    if (score <= 25) return 'warn';
    return 'severe';
  }
  if (!stat.hasLatency) {
    return 'empty';
  }
  const val = stat.p50 > 0 ? stat.p50 : stat.lat;
  if (val <= 140) return 'good';
  if (val <= 240) return 'info';
  if (val <= 380) return 'warn';
  return 'severe';
}
