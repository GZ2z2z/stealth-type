import { atelier, kitContents } from './atelier';
import type {
  ClaimResult,
  DailyPoint,
  FingerKeyStats,
  KeyEffectId,
  OverviewStats,
  ProgressionOverview,
  PromptToken,
  RankExamResult,
  RankExamSession,
  RankExamSubmission,
  RankExamSummary,
  RankTierId,
  SessionSummaryRow,
  SyncConfig,
  SyncRunResult,
  SyncStatus,
  SyncTestResult,
  WordbankData,
  WordbankItem,
  WordbankMeta,
  WordbankOverview
} from './types';
import { KEY_EFFECT_OPTIONS } from './effects/catalog';
import { KEYBOARD_STYLES } from './keyboard/styles';
import {
  countUnclaimedAchievements,
  countUnclaimedAchievementStages,
  countUnclaimedProgression,
  normalizeKeyboardStyle,
  normalizeKeyEffect,
  sanitizeSyncConfig
} from './utils/dashboard';

function makeTextItem(text: string): WordbankItem {
  const tokens: PromptToken[] = [];
  let i = 0;
  while (i < text.length) {
    if (text[i] === ' ') {
      tokens.push({ display: ' ', keys: ' ', kind: 'space' });
      i += 1;
      continue;
    }
    let end = i + 1;
    while (end < text.length && text[end] !== ' ') {
      end += 1;
    }
    const part = text.slice(i, end);
    const kind = /^[0-9]+$/.test(part)
      ? 'num'
      : /^[A-Za-z0-9]+$/.test(part)
        ? 'en'
        : 'punct';
    tokens.push({ display: part, keys: part, kind });
    i = end;
  }
  return {
    tokens,
    promptText: text,
    targetText: text,
    hanziCount: 0
  };
}

function makeZhItem(tokens: PromptToken[]): WordbankItem {
  const promptText = tokens.map((t) => t.display).join('');
  const targetText = tokens.map((t) => t.keys).join('');
  const hanziCount = Array.from(promptText).filter((ch) => /[\u4e00-\u9fff]/.test(ch)).length;
  return { tokens, promptText, targetText, hanziCount };
}

export const CANONICAL_BANK_CATALOG: ReadonlyArray<{
  id: string;
  name: string;
  mode: 'zh' | 'en' | 'mixed';
  description: string;
}> = [
  { id: 'num-pure', name: '纯数字', mode: 'en', description: '仅 0-9，专注顶排十指盲打' },
  { id: 'sym-pure', name: '纯符号', mode: 'en', description: '仅 ASCII 符号，覆盖全部 32 个美式键盘符号' },
  { id: 'num-ladder', name: '数字回弹', mode: 'en', description: '数字行往返归位，强化食指与中指伸展' },
  { id: 'pinky-symbols', name: '右小指符号', mode: 'en', description: "右小指高频符号往返，巩固 [] \\ / ' ; - =" },
  { id: 'right-shift', name: '右 Shift', mode: 'en', description: '右手 Shift 配合左半区大写与符号' },
  { id: 'left-shift', name: '左 Shift', mode: 'en', description: '左手 Shift 配合右半区大写与符号' },
  { id: 'weak-drill', name: '强化弱项', mode: 'mixed', description: '浏览器预览模式示例（连接桌面端后读取 stats.db）' },
  { id: 'zh-common', name: '中文常用', mode: 'zh', description: '日常高频短句，带声调拼音引导' },
  { id: 'zh-words', name: '中文高频词', mode: 'zh', description: '常用双字与多字词组连打' },
  { id: 'zh-literature', name: '诗词成语', mode: 'zh', description: '诗词名句与经典成语练习' },
  { id: 'zh-tech', name: '中文技术', mode: 'zh', description: '软件开发与系统中文术语' },
  { id: 'en-common', name: '英文常用', mode: 'en', description: '日常高频英文短句' },
  { id: 'en-words', name: '英文高频词', mode: 'en', description: '常用英文核心词汇连打' },
  { id: 'en-tech', name: '英文编程', mode: 'en', description: '编程关键词、API 与代码短语' },
  { id: 'punct-zh-en', name: '标点符号', mode: 'mixed', description: '中英文常用标点节奏切换' },
  { id: 'numbers-symbols', name: '数字与符号', mode: 'en', description: '数字与常见符号混合实战' },
  { id: 'mixed-all', name: '综合混打', mode: 'mixed', description: '中英数与符号综合混打' }
];

const PREVIEW_ITEMS: Record<string, WordbankItem[]> = {
  'zh-common': [
    makeZhItem([
      { display: '你', keys: 'ni', kind: 'zh', pinyin: 'nǐ' },
      { display: '试', keys: 'shi', kind: 'zh', pinyin: 'shì' },
      { display: '想', keys: 'xiang', kind: 'zh', pinyin: 'xiǎng' },
      { display: '想', keys: 'xiang', kind: 'zh', pinyin: 'xiǎng' },
      { display: '，', keys: ',', kind: 'punct' },
      { display: '秋', keys: 'qiu', kind: 'zh', pinyin: 'qiū' },
      { display: '收', keys: 'shou', kind: 'zh', pinyin: 'shōu' },
      { display: '过', keys: 'guo', kind: 'zh', pinyin: 'guò' },
      { display: '后', keys: 'hou', kind: 'zh', pinyin: 'hòu' },
      { display: '，', keys: ',', kind: 'punct' }
    ]),
    makeZhItem([
      { display: '大', keys: 'da', kind: 'zh', pinyin: 'dà' },
      { display: '家', keys: 'jia', kind: 'zh', pinyin: 'jiā' },
      { display: '都', keys: 'dou', kind: 'zh', pinyin: 'dōu' },
      { display: '觉', keys: 'jue', kind: 'zh', pinyin: 'jué' },
      { display: '得', keys: 'de', kind: 'zh', pinyin: 'de' },
      { display: '这', keys: 'zhe', kind: 'zh', pinyin: 'zhè' },
      { display: '行', keys: 'hang', kind: 'zh', pinyin: 'háng' },
      { display: '代', keys: 'dai', kind: 'zh', pinyin: 'dài' },
      { display: '码', keys: 'ma', kind: 'zh', pinyin: 'mǎ' },
      { display: '很', keys: 'hen', kind: 'zh', pinyin: 'hěn' },
      { display: '简', keys: 'jian', kind: 'zh', pinyin: 'jiǎn' },
      { display: '洁', keys: 'jie', kind: 'zh', pinyin: 'jié' },
      { display: '。', keys: '.', kind: 'punct' }
    ]),
    makeZhItem([
      { display: '春', keys: 'chun', kind: 'zh', pinyin: 'chūn' },
      { display: '风', keys: 'feng', kind: 'zh', pinyin: 'fēng' },
      { display: '拂', keys: 'fu', kind: 'zh', pinyin: 'fú' },
      { display: '面', keys: 'mian', kind: 'zh', pinyin: 'miàn' },
      { display: '，', keys: ',', kind: 'punct' },
      { display: '万', keys: 'wan', kind: 'zh', pinyin: 'wàn' },
      { display: '物', keys: 'wu', kind: 'zh', pinyin: 'wù' },
      { display: '开', keys: 'kai', kind: 'zh', pinyin: 'kāi' },
      { display: '始', keys: 'shi', kind: 'zh', pinyin: 'shǐ' },
      { display: '苏', keys: 'su', kind: 'zh', pinyin: 'sū' },
      { display: '醒', keys: 'xing', kind: 'zh', pinyin: 'xǐng' },
      { display: '。', keys: '.', kind: 'punct' }
    ])
  ],
  'num-pure': [
    makeTextItem('1234 5678 9012 3456'),
    makeTextItem('1902 8374 6510 2948'),
    makeTextItem('5607 4819 2036 9154'),
    makeTextItem('0987 6543 2109 8765')
  ],
  'sym-pure': [
    makeTextItem("[] \\ / ' ; - = {} | : \""),
    makeTextItem('<> ? ! @ # $ % ^ & * ( )'),
    makeTextItem('` ~ _ + [] {} | \\ ; :'),
    makeTextItem("' \" , . < > / ? = - +")
  ],
  'num-ladder': [
    makeTextItem('f4 f5 j7 j6 d3 k8 s2 l9 a1 ;0'),
    makeTextItem('1a 2s 3d 4f 5f 6j 7j 8k 9l 0;')
  ],
  'pinky-symbols': [
    makeTextItem("p; p' p[ p] p- p= p/ p\\"),
    makeTextItem("['a', 'b'] = {k: 1}; a - b / c")
  ],
  'right-shift': [
    makeTextItem('! @ # $ % Q W E R T'),
    makeTextItem('A S D F G Z X C V B'),
    makeTextItem('!Q @W #E $R %T A S D'),
    makeTextItem('~ ! @ # $ % Q W G F V')
  ],
  'left-shift': [
    makeTextItem('^ & * ( ) _ + { } |'),
    makeTextItem('Y U I O P H J K L :'),
    makeTextItem('N M < > ? " : { } |'),
    makeTextItem('&U *I (O )P _H +J ?')
  ],
  'weak-drill': [
    makeTextItem('0192 8374 {} [] \\ | ; :'),
    makeTextItem('fn(cfg) => cfg?.port ?? 8080;'),
    makeTextItem('!@# $%^ &*() _+-= {}[]'),
    makeTextItem('map.get(key) ?? defaultVal;')
  ],
  'en-tech': [
    makeTextItem('const result = items.filter((x) => x.ready);'),
    makeTextItem('Keep your wrists relaxed over the home row keys.'),
    makeTextItem('Measure latency per finger before increasing speed.')
  ]
};

export function getPreviewWordbankMetas(): WordbankMeta[] {
  return CANONICAL_BANK_CATALOG.map((meta) => ({
    id: meta.id,
    name: meta.name,
    mode: meta.mode,
    itemCount: (PREVIEW_ITEMS[meta.id] ?? PREVIEW_ITEMS['en-tech']).length,
    description: meta.description
  }));
}

export function getPreviewWordbankData(bankId: string): WordbankData {
  const meta =
    CANONICAL_BANK_CATALOG.find((b) => b.id === bankId) ?? CANONICAL_BANK_CATALOG[0];
  const fallbackItems =
    meta.mode === 'zh' ? PREVIEW_ITEMS['zh-common'] : PREVIEW_ITEMS['en-tech'];
  return {
    id: meta.id,
    name: meta.name,
    mode: meta.mode,
    description: meta.description,
    items: PREVIEW_ITEMS[meta.id] ?? fallbackItems
  };
}

function isoDateOffset(offsetDays: number): string {
  const today = new Date();
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offsetDays);
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

function buildPreviewSeries(days: number): DailyPoint[] {
  const out: DailyPoint[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const active = offset === 0 || offset % 2 === 0 || offset % 5 === 0;
    const wave = (offset * 17) % 9;
    const keystrokes = offset === 0 ? 1860 : active ? 620 + wave * 210 : 0;
    const durationMs = keystrokes > 0 ? Math.round((keystrokes / (245 + wave * 6)) * 60_000) : 0;
    const avgCpm = keystrokes > 0 ? Math.round((245 + wave * 6) * 10) / 10 : 0;
    const accuracy = keystrokes > 0 ? Math.min(0.992, 0.935 + wave * 0.006) : 1;
    out.push({
      date: isoDateOffset(offset),
      keystrokes,
      durationMs,
      avgCpm,
      avgWpm: Math.round((avgCpm / 5) * 10) / 10,
      accuracy
    });
  }
  return out;
}

export function getPreviewOverview(rangeDays: number): OverviewStats {
  const heatmap365 = buildPreviewSeries(365);
  const clamped = Math.max(1, Math.min(365, rangeDays));
  const trendSeries = heatmap365.slice(-clamped);
  const today = trendSeries[trendSeries.length - 1];
  return {
    todayKeystrokes: today?.keystrokes ?? 1860,
    todayDurationMs: today?.durationMs ?? 720_000,
    totalKeystrokes: 48_920,
    avgCpm: 274.6,
    avgWpm: 54.9,
    accuracy: 0.964,
    avgErrorLag: 1.2,
    streakDays: 14,
    dailyGoalChars: 1500,
    dailyGoalMinutes: 15,
    activeSession: null,
    prescription: [
      {
        title: '热身归位 · 自动 7 阶段全套强化',
        detail: '按纯数字 → 纯符号 → 右 Shift → 左 Shift → 强化弱项 → 英文 → 中文自动推进',
        minutes: 3,
        shortcut: '桌面练习 / Alt+R'
      },
      {
        title: '强化弱项 · 易错词与连击集训',
        detail: '自动聚集你错率最高的词组、单键和最慢二连键，连续 3 次全对自动毕业',
        minutes: 7,
        shortcut: '桌面练习 / Alt+W',
        targetBankId: 'weak-drill'
      },
      {
        title: '实战巩固 · 右小指符号',
        detail: '强化 [] \\ / \' ; - = 归位节奏，保持 96%+ 一次准确率收尾训练',
        minutes: 5,
        shortcut: '桌面练习 / Alt+T',
        targetBankId: 'pinky-symbols'
      }
    ],
    trendSeries,
    heatmap365
  };
}

const PREVIEW_FINGERS: ReadonlyArray<{ code: string; name: string; count: number; err: number; lat: number }> = [
  { code: '左1', name: '左手小指', count: 1420, err: 64, lat: 224 },
  { code: '左2', name: '左手无名指', count: 1860, err: 52, lat: 178 },
  { code: '左3', name: '左手中指', count: 2450, err: 48, lat: 142 },
  { code: '左4', name: '左手食指', count: 3180, err: 74, lat: 136 },
  { code: '左5', name: '左手拇指', count: 0, err: 0, lat: 0 },
  { code: '右1', name: '右手拇指', count: 2940, err: 22, lat: 118 },
  { code: '右2', name: '右手食指', count: 3290, err: 82, lat: 139 },
  { code: '右3', name: '右手中指', count: 2310, err: 68, lat: 152 },
  { code: '右4', name: '右手无名指', count: 1640, err: 86, lat: 196 },
  { code: '右5', name: '右手小指', count: 1580, err: 148, lat: 268 }
];

export function getPreviewFingerKeyStats(): FingerKeyStats {
  return {
    keys: [
      { key: "'", count: 320, errorCount: 28, errorRate: 0.0875, firstTryRate: 0.9125, avgLatencyMs: 312, p50LatencyMs: 284, p90LatencyMs: 420, relativeLatencyRatio: 1.97, finger: '右5' },
      { key: '[', count: 280, errorCount: 21, errorRate: 0.075, firstTryRate: 0.925, avgLatencyMs: 288, p50LatencyMs: 262, p90LatencyMs: 390, relativeLatencyRatio: 1.82, finger: '右5' },
      { key: '=', count: 260, errorCount: 16, errorRate: 0.0615, firstTryRate: 0.9385, avgLatencyMs: 274, p50LatencyMs: 250, p90LatencyMs: 365, relativeLatencyRatio: 1.74, finger: '右5' },
      { key: 'o', count: 640, errorCount: 24, errorRate: 0.0375, firstTryRate: 0.9625, avgLatencyMs: 168, p50LatencyMs: 158, p90LatencyMs: 238, relativeLatencyRatio: 1.1, finger: '右4' },
      { key: 'p', count: 480, errorCount: 22, errorRate: 0.0458, firstTryRate: 0.9542, avgLatencyMs: 212, p50LatencyMs: 196, p90LatencyMs: 310, relativeLatencyRatio: 1.36, finger: '右5' },
      { key: '0', count: 290, errorCount: 14, errorRate: 0.048, firstTryRate: 0.952, avgLatencyMs: 245, p50LatencyMs: 228, p90LatencyMs: 340, relativeLatencyRatio: 1.58, finger: '右5' },
      { key: 'a', count: 980, errorCount: 12, errorRate: 0.012, firstTryRate: 0.988, avgLatencyMs: 134, p50LatencyMs: 128, p90LatencyMs: 192, relativeLatencyRatio: 0.89, finger: '左1' },
      { key: 's', count: 1040, errorCount: 10, errorRate: 0.0096, firstTryRate: 0.9904, avgLatencyMs: 128, p50LatencyMs: 122, p90LatencyMs: 182, relativeLatencyRatio: 0.85, finger: '左2' },
      { key: 'd', count: 1120, errorCount: 8, errorRate: 0.007, firstTryRate: 0.993, avgLatencyMs: 122, p50LatencyMs: 118, p90LatencyMs: 175, relativeLatencyRatio: 0.82, finger: '左3' },
      { key: 'f', count: 1180, errorCount: 0, errorRate: 0, firstTryRate: 1, avgLatencyMs: 114, p50LatencyMs: 110, p90LatencyMs: 162, relativeLatencyRatio: 0.76, finger: '左4' },
      { key: 'j', count: 1210, errorCount: 0, errorRate: 0, firstTryRate: 1, avgLatencyMs: 118, p50LatencyMs: 112, p90LatencyMs: 168, relativeLatencyRatio: 0.78, finger: '右2' },
      { key: 'k', count: 1060, errorCount: 9, errorRate: 0.0085, firstTryRate: 0.9915, avgLatencyMs: 126, p50LatencyMs: 120, p90LatencyMs: 180, relativeLatencyRatio: 0.83, finger: '右3' },
      { key: 'l', count: 920, errorCount: 14, errorRate: 0.015, firstTryRate: 0.985, avgLatencyMs: 142, p50LatencyMs: 136, p90LatencyMs: 205, relativeLatencyRatio: 0.94, finger: '右4' },
      { key: ' ', count: 2940, errorCount: 22, errorRate: 0.0075, firstTryRate: 0.9925, avgLatencyMs: 118, p50LatencyMs: 112, p90LatencyMs: 166, relativeLatencyRatio: 0.78, finger: '右1' }
    ],
    fingers: PREVIEW_FINGERS.map((f) => ({
      code: f.code,
      name: f.name,
      count: f.count,
      errorCount: f.err,
      errorRate: f.count > 0 ? f.err / f.count : 0,
      avgLatencyMs: f.lat,
      p50LatencyMs: f.lat > 0 ? Math.round(f.lat * 0.92) : 0,
      dragScore: f.count > 0 ? Math.round(((f.err / f.count) * 140 + Math.max(0, (f.lat * 0.92) / 144 - 1) * 80) * 10) / 10 : 0
    })),
    shiftCombos: [
      { shiftFinger: '左1', count: 420, errorCount: 24, possibleShiftMissCount: 15 },
      { shiftFinger: '右5', count: 380, errorCount: 28, possibleShiftMissCount: 19 }
    ],
    bigrams: [
      { pair: "p'", count: 62, errorCount: 9, errorRate: 0.145, avgLatencyMs: 326, sameFinger: true },
      { pair: '[]', count: 84, errorCount: 10, errorRate: 0.119, avgLatencyMs: 294, sameFinger: true },
      { pair: 'de', count: 240, errorCount: 11, errorRate: 0.046, avgLatencyMs: 224, sameFinger: true }
    ],
    globalP50LatencyMs: 144,
    globalP90LatencyMs: 256,
    consistency: 79.4,
    ikiP50Ms: 144,
    ikiP90Ms: 256,
    confusionPairs: [
      { expected: 'o', actual: 'p', count: 14, keyErrorShare: 0.58, expectedFinger: '右4', actualFinger: '右5', category: '邻键误触' },
      { expected: "'", actual: ';', count: 11, keyErrorShare: 0.39, expectedFinger: '右5', actualFinger: '右5', category: '同指滑偏' },
      { expected: '[', actual: 'p', count: 9, keyErrorShare: 0.43, expectedFinger: '右5', actualFinger: '右5', category: '同指滑偏' }
    ],
    keyConfusions: {
      o: [{ expected: 'o', actual: 'p', count: 14, keyErrorShare: 0.58, expectedFinger: '右4', actualFinger: '右5', category: '邻键误触' }],
      "'": [{ expected: "'", actual: ';', count: 11, keyErrorShare: 0.39, expectedFinger: '右5', actualFinger: '右5', category: '同指滑偏' }]
    }
  };
}

export function getPreviewWordbankOverview(): WordbankOverview {
  const now = Date.now();
  return {
    banks: CANONICAL_BANK_CATALOG.map((b, idx) => {
      const practiced = idx < 11;
      return {
        bankId: b.id,
        bankName: b.name,
        linesCount: practiced ? 12 + idx * 3 : 0,
        totalChars: practiced ? 680 + idx * 240 : 0,
        totalHanzi: practiced && b.mode === 'zh' ? 220 + idx * 40 : 0,
        avgCpm: practiced ? 238 + (idx % 5) * 14 : 0,
        avgWpm: practiced ? (238 + (idx % 5) * 14) / 5 : 0,
        accuracy: practiced ? 0.935 + (idx % 4) * 0.015 : 1,
        lastPracticedAt: practiced ? now - idx * 7_200_000 : null
      };
    }),
    topMissed: [
      { key: "'", finger: '右5', errorCount: 28, totalCount: 320, errorRate: 0.0875, possibleShiftMissCount: 8 },
      { key: '[', finger: '右5', errorCount: 21, totalCount: 280, errorRate: 0.075, possibleShiftMissCount: 5 },
      { key: '=', finger: '右5', errorCount: 16, totalCount: 260, errorRate: 0.0615, possibleShiftMissCount: 4 }
    ]
  };
}

export function getPreviewSessions(
  limit = 50,
  offset = 0,
  source?: 'desktop' | 'vscode',
  bankId?: string
): SessionSummaryRow[] {
  const now = Date.now();
  const rows: SessionSummaryRow[] = [
    {
      id: 'preview-s1',
      startedAt: now - 1_800_000,
      endedAt: now - 1_420_000,
      durationMs: 380_000,
      bankId: 'zh-common',
      bankName: '中文常用',
      languageId: 'stealthtype-studio',
      totalChars: 1420,
      totalKeystrokes: 1486,
      errorCount: 38,
      correctedCount: 31,
      avgCpm: 284.2,
      avgWpm: 56.8,
      accuracy: 0.978,
      keystrokeAccuracy: 0.974,
      linesCount: 8,
      consistency: 81.2,
      ikiP50Ms: 142,
      ikiP90Ms: 238
    },
    {
      id: 'preview-s2',
      startedAt: now - 9_600_000,
      endedAt: now - 9_210_000,
      durationMs: 390_000,
      bankId: 'pinky-symbols',
      bankName: '右小指符号',
      languageId: 'typescript',
      totalChars: 980,
      totalKeystrokes: 1054,
      errorCount: 46,
      correctedCount: 37,
      avgCpm: 232.0,
      avgWpm: 46.4,
      accuracy: 0.962,
      keystrokeAccuracy: 0.956,
      linesCount: 6,
      consistency: 74.6,
      ikiP50Ms: 168,
      ikiP90Ms: 312
    }
  ];
  const filtered = rows.filter((r) => {
    if (source === 'desktop' && r.languageId !== 'stealthtype-studio') return false;
    if (source === 'vscode' && r.languageId === 'stealthtype-studio') return false;
    if (bankId && r.bankId !== bankId) return false;
    return true;
  });
  return filtered.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(0, limit));
}

// Interactive stateful browser-preview progression & sync stores so Playwright & dev testing
// exercise full check-in, quest claiming, 8-tier rank promotion exam, reward shop, and cloud sync flows.
let previewProgression: ProgressionOverview | null = null;
let previewSyncStatus: SyncStatus | null = null;

interface PreviewTierSpec {
  tierId: RankTierId;
  name: string;
  title: string;
  minRp: number;
  colorToken: string;
  hasDivisions: boolean;
  exam?: {
    bankIds: string[];
    minCpm: number;
    minAccuracy: number;
    xpReward: number;
    coinReward: number;
    description: string;
  };
}

const PREVIEW_RANK_TIERS: readonly PreviewTierSpec[] = [
  { tierId: 'bronze', name: '青铜', title: '键海启程', minRp: 0, colorToken: 'amber', hasDivisions: true },
  {
    tierId: 'silver',
    name: '白银',
    title: '盲打初成',
    minRp: 5000,
    colorToken: 'slate',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-common', 'en-words', 'num-pure', 'punct-zh-en'],
      minCpm: 100,
      minAccuracy: 0.88,
      xpReward: 180,
      coinReward: 80,
      description: '中英基础、数字与标点综合考核（入门盲打标准）'
    }
  },
  {
    tierId: 'gold',
    name: '黄金',
    title: '十指律动',
    minRp: 15000,
    colorToken: 'amber',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-words', 'en-common', 'num-ladder', 'pinky-symbols', 'punct-zh-en'],
      minCpm: 140,
      minAccuracy: 0.91,
      xpReward: 260,
      coinReward: 120,
      description: '连词节奏、顶排数字与右小指符号综合考核'
    }
  },
  {
    tierId: 'platinum',
    name: '铂金',
    title: '全域行者',
    minRp: 35000,
    colorToken: 'teal',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-common', 'en-tech', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 185,
      minAccuracy: 0.93,
      xpReward: 360,
      coinReward: 160,
      description: '双侧 Shift、编程术语与全键域综合考核'
    }
  },
  {
    tierId: 'diamond',
    name: '钻石',
    title: '稳健熟手',
    minRp: 80000,
    colorToken: 'blue',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-tech', 'en-common', 'zh-literature', 'sym-pure', 'punct-zh-en', 'mixed-all'],
      minCpm: 230,
      minAccuracy: 0.945,
      xpReward: 500,
      coinReward: 220,
      description: '日常打字目标（≈46 WPM），覆盖中英技术、诗词与全符号'
    }
  },
  {
    tierId: 'master',
    name: '大师',
    title: '疾风高手',
    minRp: 160000,
    colorToken: 'orange',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-tech', 'en-tech', 'num-pure', 'sym-pure', 'right-shift', 'left-shift', 'zh-literature', 'mixed-all'],
      minCpm: 290,
      minAccuracy: 0.955,
      xpReward: 750,
      coinReward: 320,
      description: '进阶高速精准盲打标准（≈58 WPM），8 题全域高压综合测试'
    }
  },
  {
    tierId: 'grandmaster',
    name: '宗师',
    title: '无影宗师',
    minRp: 300000,
    colorToken: 'orange',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-literature', 'en-tech', 'pinky-symbols', 'num-ladder', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 360,
      minAccuracy: 0.965,
      xpReward: 1200,
      coinReward: 500,
      description: '高手级极速盲打标准（≈72 WPM），8 题高难综合考验'
    }
  },
  {
    tierId: 'challenger',
    name: '王者',
    title: '键道王者',
    minRp: 500000,
    colorToken: 'gold',
    hasDivisions: false,
    exam: {
      bankIds: ['zh-tech', 'en-tech', 'zh-literature', 'en-common', 'num-pure', 'sym-pure', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 450,
      minAccuracy: 0.975,
      xpReward: 2500,
      coinReward: 1000,
      description: '顶尖综合速度目标（≈90 WPM），10 题多词库考核'
    }
  }
];

function bankLabelFor(bankId: string): string {
  return CANONICAL_BANK_CATALOG.find((b) => b.id === bankId)?.name ?? bankId;
}

function recomputePreviewDerived(prog: ProgressionOverview): void {
  const passedMap = new Map(prog.passedExams.map((e) => [e.targetTierId, e]));
  const rp = prog.rank.rp;
  let currentIdx = 0;
  for (let i = 1; i < PREVIEW_RANK_TIERS.length; i += 1) {
    const t = PREVIEW_RANK_TIERS[i];
    if (rp >= t.minRp && passedMap.has(t.tierId)) {
      currentIdx = i;
    } else {
      break;
    }
  }
  const cur = PREVIEW_RANK_TIERS[currentIdx];
  const next = PREVIEW_RANK_TIERS[currentIdx + 1] ?? null;

  let division = '';
  let progress = 1;
  let nextTierRp = cur.minRp;
  let blockedByExam = false;
  if (next) {
    nextTierRp = next.minRp;
    const span = Math.max(1, next.minRp - cur.minRp);
    blockedByExam = rp >= next.minRp && !passedMap.has(next.tierId);
    progress = blockedByExam ? 1 : Math.min(1, Math.max(0, (rp - cur.minRp) / span));
    if (cur.hasDivisions) {
      division = blockedByExam || progress >= 2 / 3 ? 'I' : progress >= 1 / 3 ? 'II' : 'III';
    }
  }

  prog.rank = {
    tierId: cur.tierId,
    tierName: cur.name,
    division,
    title: cur.title,
    rp,
    nextTierRp,
    progress,
    colorToken: cur.colorToken,
    blockedByExam
  };

  prog.rankLadder = PREVIEW_RANK_TIERS.map((t, i) => ({
    tierId: t.tierId,
    name: t.name,
    title: t.title,
    minRp: t.minRp,
    unlocked: i <= currentIdx,
    current: i === currentIdx
  }));

  if (next && next.exam) {
    const rec = passedMap.get(next.tierId);
    const eligible = rp >= next.minRp;
    const examSummary: RankExamSummary = {
      targetTierId: next.tierId,
      targetTierName: next.name,
      targetTitle: next.title,
      requiredRp: next.minRp,
      currentRp: rp,
      minCpm: next.exam.minCpm,
      minAccuracy: next.exam.minAccuracy,
      lineCount: next.exam.bankIds.length,
      bankIds: [...next.exam.bankIds],
      bankLabels: next.exam.bankIds.map(bankLabelFor),
      xpReward: next.exam.xpReward,
      coinReward: next.exam.coinReward,
      description: next.exam.description,
      eligible,
      blockedByExam: eligible && !rec,
      passed: Boolean(rec),
      bestCpm: rec?.bestCpm ?? null,
      bestAccuracy: rec?.bestAccuracy ?? null
    };
    prog.nextExam = examSummary;
  } else {
    prog.nextExam = null;
  }

  prog.unclaimedQuestCount =
    prog.dailyQuests.filter((q) => q.completed && !q.claimed).length +
    prog.weeklyQuests.filter((q) => q.completed && !q.claimed).length;
  prog.unclaimedMilestoneCount = prog.milestones.filter((m) => m.unlocked && !m.claimed).length;
  prog.unclaimedAchievementStageCount = countUnclaimedAchievementStages(prog);
  prog.unclaimedAchievementCount = countUnclaimedAchievements(prog);
  prog.unclaimedCount = countUnclaimedProgression(prog);
}

function createInitialPreviewProgression(): ProgressionOverview {
  const now = Date.now();
  const prog: ProgressionOverview = {
    totalXp: 85000,
    level: 28,
    levelXp: 420,
    levelNextXp: 650,
    coins: 1280,
    streakDays: 14,
    bestStreakDays: 21,
    streakShields: 2,
    checkedInToday: false,
    checkinCycleDay: 4,
    checkinWeek: [
      { day: 1, label: '第1天', xpReward: 60, coinReward: 20, isBonusChest: false, status: 'claimed', date: isoDateOffset(3) },
      { day: 2, label: '第2天', xpReward: 80, coinReward: 25, isBonusChest: false, status: 'claimed', date: isoDateOffset(2) },
      { day: 3, label: '第3天', xpReward: 100, coinReward: 30, isBonusChest: false, status: 'claimed', date: isoDateOffset(1) },
      { day: 4, label: '第4天', xpReward: 120, coinReward: 40, isBonusChest: false, status: 'today', date: isoDateOffset(0) },
      { day: 5, label: '第5天', xpReward: 140, coinReward: 50, isBonusChest: false, status: 'upcoming', date: null },
      { day: 6, label: '第6天', xpReward: 160, coinReward: 60, isBonusChest: false, status: 'upcoming', date: null },
      { day: 7, label: '第7天', xpReward: 300, coinReward: 150, isBonusChest: true, status: 'upcoming', date: null }
    ],
    rank: {
      tierId: 'platinum',
      tierName: '铂金',
      division: 'I',
      title: '全域行者',
      rp: 85000,
      nextTierRp: 80000,
      progress: 1,
      colorToken: 'teal'
    },
    rankLadder: [],
    nextExam: null,
    passedExams: [
      { targetTierId: 'silver', passedAt: now - 86_400_000 * 24, bestCpm: 168.4, bestAccuracy: 0.942 },
      { targetTierId: 'gold', passedAt: now - 86_400_000 * 14, bestCpm: 204.2, bestAccuracy: 0.955 },
      { targetTierId: 'platinum', passedAt: now - 86_400_000 * 5, bestCpm: 238.6, bestAccuracy: 0.961 }
    ],
    dailyQuests: [
      {
        id: 'daily_keys',
        claimKey: `daily_keys:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '今日击键达标',
        description: '完成今日 1,500 次有效击键目标',
        current: 1860,
        target: 1500,
        unit: '键',
        xpReward: 80,
        coinReward: 30,
        completed: true,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'daily_lines',
        claimKey: `daily_lines:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '完成 8 行练习',
        description: '今日在桌面或 VS Code 完成至少 8 整行训练',
        current: 6,
        target: 8,
        unit: '行',
        xpReward: 60,
        coinReward: 25,
        completed: false,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'daily_precision',
        claimKey: `daily_precision:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '高准度节奏',
        description: '今日达成至少 1 行一次准确率 ≥ 96%',
        current: 1,
        target: 1,
        unit: '行',
        xpReward: 90,
        coinReward: 35,
        completed: true,
        claimed: true,
        targetBankId: null
      },
      {
        id: 'daily_weak',
        claimKey: `daily_weak:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '弱项定向攻坚',
        description: '今日在「强化弱项」或专项指法词库完成 3 行',
        current: 1,
        target: 3,
        unit: '行',
        xpReward: 85,
        coinReward: 30,
        completed: false,
        claimed: false,
        targetBankId: 'weak-drill'
      },
      {
        id: 'daily_speed',
        claimKey: `daily_speed:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '疾风冲刺',
        description: '今日至少完成 1 行速度 ≥ 180 CPM 的练习',
        current: 1,
        target: 1,
        unit: '行',
        xpReward: 75,
        coinReward: 30,
        completed: true,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'daily_variety',
        claimKey: `daily_variety:${isoDateOffset(0)}`,
        scope: 'daily',
        title: '多元词库热身',
        description: '今日体验至少 2 套不同词库（词池/诗词/名言/代码等）',
        current: 1,
        target: 2,
        unit: '套',
        xpReward: 80,
        coinReward: 35,
        completed: false,
        claimed: false,
        targetBankId: 'full-benchmark'
      }
    ],
    weeklyQuests: [
      {
        id: 'weekly_days',
        claimKey: 'weekly_days:2026-W52',
        scope: 'weekly',
        title: '本周坚持五日',
        description: '本自然周累计练习或打卡满 5 天',
        current: 5,
        target: 5,
        unit: '天',
        xpReward: 260,
        coinReward: 100,
        completed: true,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'weekly_keys',
        claimKey: 'weekly_keys:2026-W52',
        scope: 'weekly',
        title: '本周万键冲刺',
        description: '本自然周累计完成 10,000 次击键',
        current: 7640,
        target: 10000,
        unit: '键',
        xpReward: 320,
        coinReward: 120,
        completed: false,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'weekly_banks',
        claimKey: 'weekly_banks:2026-W52',
        scope: 'weekly',
        title: '多维词库巡礼',
        description: '本自然周体验至少 4 套不同词库',
        current: 3,
        target: 4,
        unit: '套',
        xpReward: 200,
        coinReward: 80,
        completed: false,
        claimed: false,
        targetBankId: 'mixed-all'
      },
      {
        id: 'weekly_perfect',
        claimKey: 'weekly_perfect:2026-W52',
        scope: 'weekly',
        title: '本周精准连击',
        description: '本自然周累计完成 5 行一次准确率 ≥ 98% 的练习',
        current: 4,
        target: 5,
        unit: '行',
        xpReward: 240,
        coinReward: 95,
        completed: false,
        claimed: false,
        targetBankId: null
      },
      {
        id: 'weekly_lines',
        claimKey: 'weekly_lines:2026-W52',
        scope: 'weekly',
        title: '本周五十行',
        description: '本自然周累计完成 50 行练习',
        current: 34,
        target: 50,
        unit: '行',
        xpReward: 280,
        coinReward: 115,
        completed: false,
        claimed: false,
        targetBankId: null
      }
    ],
    milestones: [
      { id: 'ms_keys_1k', claimKey: 'milestone:ms_keys_1k', title: '初露锋芒 · 1,000 键', description: '生涯累计敲击 1,000 次有效按键', current: 1000, target: 1000, unit: '键', xpReward: 100, coinReward: 40, unlocked: true, claimed: true },
      { id: 'ms_keys_10k', claimKey: 'milestone:ms_keys_10k', title: '指尖渐熟 · 1 万键', description: '生涯累计敲击 10,000 次有效按键', current: 10000, target: 10000, unit: '键', xpReward: 260, coinReward: 100, unlocked: true, claimed: true },
      { id: 'ms_keys_25k', claimKey: 'milestone:ms_keys_25k', title: '两万五千键进阶', description: '生涯累计敲击 25,000 次有效按键', current: 25000, target: 25000, unit: '键', xpReward: 360, coinReward: 150, unlocked: true, claimed: false },
      { id: 'ms_keys_50k', claimKey: 'milestone:ms_keys_50k', title: '键盘常客 · 5 万键', description: '生涯累计敲击 50,000 次有效按键', current: 48920, target: 50000, unit: '键', xpReward: 520, coinReward: 200, unlocked: false, claimed: false },
      { id: 'ms_keys_100k', claimKey: 'milestone:ms_keys_100k', title: '十万键里程碑', description: '生涯累计敲击 100,000 次有效按键', current: 48920, target: 100000, unit: '键', xpReward: 900, coinReward: 360, unlocked: false, claimed: false },
      { id: 'ms_keys_250k', claimKey: 'milestone:ms_keys_250k', title: '二十五万键精进', description: '生涯累计敲击 250,000 次有效按键', current: 48920, target: 250000, unit: '键', xpReward: 1500, coinReward: 600, unlocked: false, claimed: false },
      { id: 'ms_keys_500k', claimKey: 'milestone:ms_keys_500k', title: '半百万键宗师路', description: '生涯累计敲击 500,000 次有效按键', current: 48920, target: 500000, unit: '键', xpReward: 2400, coinReward: 960, unlocked: false, claimed: false },
      { id: 'ms_keys_1m', claimKey: 'milestone:ms_keys_1m', title: '百万键传奇', description: '生涯累计敲击 1,000,000 次有效按键', current: 48920, target: 1000000, unit: '键', xpReward: 5000, coinReward: 2000, unlocked: false, claimed: false },
      { id: 'ms_lines_100', claimKey: 'milestone:ms_lines_100', title: '百行积淀', description: '生涯累计完成 100 行练习', current: 100, target: 100, unit: '行', xpReward: 180, coinReward: 75, unlocked: true, claimed: true },
      { id: 'ms_lines_500', claimKey: 'milestone:ms_lines_500', title: '五百整行', description: '生涯累计完成 500 行练习', current: 218, target: 500, unit: '行', xpReward: 420, coinReward: 180, unlocked: false, claimed: false },
      { id: 'ms_lines_1000', claimKey: 'milestone:ms_lines_1000', title: '千行大成', description: '生涯累计完成 1,000 行练习', current: 218, target: 1000, unit: '行', xpReward: 860, coinReward: 360, unlocked: false, claimed: false },
      { id: 'ms_perfect_25', claimKey: 'milestone:ms_perfect_25', title: '二十五行零误', description: '生涯累计完成 25 行 100% 零失误练习', current: 18, target: 25, unit: '行', xpReward: 460, coinReward: 190, unlocked: false, claimed: false },
      { id: 'ms_streak_7', claimKey: 'milestone:ms_streak_7', title: '七日连击习惯', description: '达成连续 7 天每日练习或打卡', current: 7, target: 7, unit: '天', xpReward: 220, coinReward: 90, unlocked: true, claimed: true },
      { id: 'ms_streak_14', claimKey: 'milestone:ms_streak_14', title: '十四日持之以恒', description: '达成连续 14 天每日练习或打卡', current: 14, target: 14, unit: '天', xpReward: 420, coinReward: 175, unlocked: true, claimed: true },
      { id: 'ms_streak_30', claimKey: 'milestone:ms_streak_30', title: '三十日钢铁自律', description: '达成连续 30 天每日练习或打卡', current: 21, target: 30, unit: '天', xpReward: 880, coinReward: 360, unlocked: false, claimed: false },
      { id: 'ms_streak_60', claimKey: 'milestone:ms_streak_60', title: '六十日键坛常青', description: '达成连续 60 天每日练习或打卡', current: 21, target: 60, unit: '天', xpReward: 1600, coinReward: 680, unlocked: false, claimed: false },
      { id: 'ms_banks_16', claimKey: 'milestone:ms_banks_16', title: '全词库首通成就', description: '完成全部 16 套内置词库各至少 1 行', current: 11, target: 16, unit: '套', xpReward: 680, coinReward: 280, unlocked: false, claimed: false },
      { id: 'ms_banks_24', claimKey: 'milestone:ms_banks_24', title: '二十四库博学者', description: '完成 24 套不同内置或扩展词库', current: 11, target: 24, unit: '套', xpReward: 720, coinReward: 300, unlocked: false, claimed: false }
    ],
    // Exact 108 canonical achievement IDs matching Rust progression.rs & public/icons/achievements/*.png
    achievements: [
      { id: 'ach_speed_100', claimKey: 'achievement:ach_speed_100', category: 'speed', rarity: 'common', title: "速度起步", description: "单行速度达到 100 CPM", icon: 'gauge', current: 100, target: 100, unlocked: true, claimed: true, xpReward: 60, coinReward: 25 },
      { id: 'ach_speed_140', claimKey: 'achievement:ach_speed_140', category: 'speed', rarity: 'common', title: "节奏渐起", description: "单行速度达到 140 CPM", icon: 'gauge', current: 140, target: 140, unlocked: true, claimed: true, xpReward: 80, coinReward: 35 },
      { id: 'ach_speed_180', claimKey: 'achievement:ach_speed_180', category: 'speed', rarity: 'common', title: "行云初现", description: "单行速度达到 180 CPM", icon: 'zap', current: 180, target: 180, unlocked: true, claimed: true, xpReward: 110, coinReward: 45 },
      { id: 'ach_speed_220', claimKey: 'achievement:ach_speed_220', category: 'speed', rarity: 'common', title: "流畅盲打", description: "单行速度达到 220 CPM", icon: 'zap', current: 220, target: 220, unlocked: true, claimed: false, xpReward: 130, coinReward: 55 },
      { id: 'ach_speed_260', claimKey: 'achievement:ach_speed_260', category: 'speed', rarity: 'rare', title: "疾风指影", description: "单行速度达到 260 CPM", icon: 'wind', current: 117, target: 260, unlocked: false, claimed: false, xpReward: 200, coinReward: 80 },
      { id: 'ach_speed_300', claimKey: 'achievement:ach_speed_300', category: 'speed', rarity: 'rare', title: "三百俱乐部", description: "单行速度达到 300 CPM", icon: 'wind', current: 135, target: 300, unlocked: false, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_speed_avg_180', claimKey: 'achievement:ach_speed_avg_180', category: 'speed', rarity: 'rare', title: "稳态巡航", description: "累计 ≥ 20 行且生涯均速 ≥ 180 CPM", icon: 'plane', current: 180, target: 180, unlocked: true, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_speed_350', claimKey: 'achievement:ach_speed_350', category: 'speed', rarity: 'epic', title: "音速键盘", description: "单行速度达到 350 CPM", icon: 'flame', current: 157, target: 350, unlocked: false, claimed: false, xpReward: 360, coinReward: 150 },
      { id: 'ach_speed_400', claimKey: 'achievement:ach_speed_400', category: 'speed', rarity: 'epic', title: "四百破风", description: "单行速度达到 400 CPM", icon: 'flame', current: 180, target: 400, unlocked: false, claimed: false, xpReward: 440, coinReward: 190 },
      { id: 'ach_speed_avg_240', claimKey: 'achievement:ach_speed_avg_240', category: 'speed', rarity: 'epic', title: "巡航高速", description: "累计 ≥ 20 行且生涯均速 ≥ 240 CPM", icon: 'plane', current: 108, target: 240, unlocked: false, claimed: false, xpReward: 420, coinReward: 180 },
      { id: 'ach_speed_450', claimKey: 'achievement:ach_speed_450', category: 'speed', rarity: 'legendary', title: "无影神手", description: "单行速度达到 450 CPM", icon: 'crown', current: 202, target: 450, unlocked: false, claimed: false, xpReward: 640, coinReward: 280 },
      { id: 'ach_speed_500', claimKey: 'achievement:ach_speed_500', category: 'speed', rarity: 'legendary', title: "五百极限", description: "单行速度达到 500 CPM", icon: 'zap', current: 225, target: 500, unlocked: false, claimed: false, xpReward: 760, coinReward: 340 },
      { id: 'ach_speed_550', claimKey: 'achievement:ach_speed_550', category: 'speed', rarity: 'legendary', title: "破界闪电", description: "单行速度达到 550 CPM", icon: 'zap', current: 247, target: 550, unlocked: false, claimed: false, xpReward: 880, coinReward: 380 },
      { id: 'ach_speed_600', claimKey: 'achievement:ach_speed_600', category: 'speed', rarity: 'legendary', title: "光速传奇", description: "单行速度达到 600 CPM", icon: 'sparkles', current: 270, target: 600, unlocked: false, claimed: false, xpReward: 1100, coinReward: 480 },
      { id: 'ach_speed_avg_320', claimKey: 'achievement:ach_speed_avg_320', category: 'speed', rarity: 'legendary', title: "疾驰常态", description: "累计 ≥ 20 行且生涯均速 ≥ 320 CPM", icon: 'plane', current: 144, target: 320, unlocked: false, claimed: false, xpReward: 780, coinReward: 340 },
      { id: 'ach_acc_perfect_1', claimKey: 'achievement:ach_acc_perfect_1', category: 'accuracy', rarity: 'common', title: "零失误起手", description: "完成 1 行 100% 一次准确率练习", icon: 'target', current: 1, target: 1, unlocked: true, claimed: false, xpReward: 70, coinReward: 30 },
      { id: 'ach_acc_95_10', claimKey: 'achievement:ach_acc_95_10', category: 'accuracy', rarity: 'common', title: "稳步精准", description: "累计完成 10 行准确率 ≥ 95% 的练习", icon: 'check-circle', current: 10, target: 10, unlocked: true, claimed: true, xpReward: 90, coinReward: 40 },
      { id: 'ach_acc_98_5', claimKey: 'achievement:ach_acc_98_5', category: 'accuracy', rarity: 'common', title: "精准控键", description: "累计完成 5 行准确率 ≥ 98% 的练习", icon: 'check-circle', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 120, coinReward: 50 },
      { id: 'ach_acc_95_50', claimKey: 'achievement:ach_acc_95_50', category: 'accuracy', rarity: 'rare', title: "精益求精", description: "累计完成 50 行准确率 ≥ 95% 的练习", icon: 'crosshair', current: 50, target: 50, unlocked: true, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_acc_98_20', claimKey: 'achievement:ach_acc_98_20', category: 'accuracy', rarity: 'rare', title: "稳定输出", description: "累计完成 20 行准确率 ≥ 98% 的练习", icon: 'crosshair', current: 9, target: 20, unlocked: false, claimed: false, xpReward: 240, coinReward: 95 },
      { id: 'ach_acc_perfect_10', claimKey: 'achievement:ach_acc_perfect_10', category: 'accuracy', rarity: 'rare', title: "十次完美", description: "累计完成 10 行 100% 零失误练习", icon: 'star', current: 4, target: 10, unlocked: false, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_acc_98_50', claimKey: 'achievement:ach_acc_98_50', category: 'accuracy', rarity: 'epic', title: "五十行精工", description: "累计完成 50 行准确率 ≥ 98% 的练习", icon: 'microscope', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 420, coinReward: 180 },
      { id: 'ach_acc_perfect_25', claimKey: 'achievement:ach_acc_perfect_25', category: 'accuracy', rarity: 'epic', title: "二十五行无瑕", description: "累计完成 25 行 100% 零失误练习", icon: 'ring', current: 11, target: 25, unlocked: false, claimed: false, xpReward: 380, coinReward: 160 },
      { id: 'ach_acc_perfect_50', claimKey: 'achievement:ach_acc_perfect_50', category: 'accuracy', rarity: 'epic', title: "五十行无瑕", description: "累计完成 50 行 100% 零失误练习", icon: 'medal', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 480, coinReward: 210 },
      { id: 'ach_acc_career_95', claimKey: 'achievement:ach_acc_career_95', category: 'accuracy', rarity: 'epic', title: "精密仪轨", description: "累计完成 ≥ 20 行且生涯一次准确率 ≥ 95%", icon: 'shield-check', current: 42, target: 95, unlocked: false, claimed: false, xpReward: 340, coinReward: 140 },
      { id: 'ach_acc_career_97', claimKey: 'achievement:ach_acc_career_97', category: 'accuracy', rarity: 'epic', title: "大师准心", description: "累计完成 ≥ 20 行且生涯一次准确率 ≥ 97%", icon: 'telescope', current: 97, target: 97, unlocked: true, claimed: true, xpReward: 480, coinReward: 210 },
      { id: 'ach_acc_98_100', claimKey: 'achievement:ach_acc_98_100', category: 'accuracy', rarity: 'legendary', title: "百行如一", description: "累计完成 100 行准确率 ≥ 98% 的练习", icon: 'gem', current: 45, target: 100, unlocked: false, claimed: false, xpReward: 820, coinReward: 360 },
      { id: 'ach_acc_perfect_100', claimKey: 'achievement:ach_acc_perfect_100', category: 'accuracy', rarity: 'legendary', title: "百行完美殿堂", description: "累计完成 100 行 100% 零失误练习", icon: 'trophy', current: 45, target: 100, unlocked: false, claimed: false, xpReward: 960, coinReward: 420 },
      { id: 'ach_acc_streak_5', claimKey: 'achievement:ach_acc_streak_5', category: 'accuracy', rarity: 'legendary', title: "连贯零误", description: "连续 5 行达成 100% 零失误冲刺", icon: 'sparkles', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 520, coinReward: 220 },
      { id: 'ach_acc_streak_10', claimKey: 'achievement:ach_acc_streak_10', category: 'accuracy', rarity: 'legendary', title: "十连零误神迹", description: "连续 10 行达成 100% 零失误冲刺", icon: 'sparkles', current: 4, target: 10, unlocked: false, claimed: false, xpReward: 850, coinReward: 360 },
      { id: 'ach_acc_streak_15', claimKey: 'achievement:ach_acc_streak_15', category: 'accuracy', rarity: 'legendary', title: "十五连神迹", description: "连续 15 行达成 100% 零失误冲刺", icon: 'sparkles', current: 6, target: 15, unlocked: false, claimed: false, xpReward: 1200, coinReward: 520 },
      { id: 'ach_streak_first', claimKey: 'achievement:ach_streak_first', category: 'streak', rarity: 'common', title: "初次打卡", description: "完成你的第一次每日签到打卡", icon: 'calendar-check', current: 1, target: 1, unlocked: true, claimed: true, xpReward: 50, coinReward: 20 },
      { id: 'ach_streak_check_5', claimKey: 'achievement:ach_streak_check_5', category: 'streak', rarity: 'common', title: "五次签到", description: "累计完成 5 次每日签到打卡", icon: 'calendar-check', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 75, coinReward: 30 },
      { id: 'ach_streak_3', claimKey: 'achievement:ach_streak_3', category: 'streak', rarity: 'common', title: "三日成习", description: "历史最长连续练习达到 3 天", icon: 'flame', current: 3, target: 3, unlocked: true, claimed: false, xpReward: 90, coinReward: 35 },
      { id: 'ach_daily_500', claimKey: 'achievement:ach_daily_500', category: 'streak', rarity: 'common', title: "每日热身", description: "单日累计击键达到 500 次", icon: 'keyboard', current: 500, target: 500, unlocked: true, claimed: true, xpReward: 60, coinReward: 25 },
      { id: 'ach_daily_1500', claimKey: 'achievement:ach_daily_1500', category: 'streak', rarity: 'common', title: "千五冲量", description: "单日累计击键达到 1,500 次", icon: 'keyboard', current: 1500, target: 1500, unlocked: true, claimed: true, xpReward: 110, coinReward: 45 },
      { id: 'ach_lines_10', claimKey: 'achievement:ach_lines_10', category: 'streak', rarity: 'common', title: "十行起步", description: "生涯累计完成 10 行练习", icon: 'file-text', current: 10, target: 10, unlocked: true, claimed: true, xpReward: 55, coinReward: 25 },
      { id: 'ach_lines_50', claimKey: 'achievement:ach_lines_50', category: 'streak', rarity: 'common', title: "五十行练习", description: "生涯累计完成 50 行练习", icon: 'file-text', current: 50, target: 50, unlocked: true, claimed: true, xpReward: 100, coinReward: 40 },
      { id: 'ach_streak_check_15', claimKey: 'achievement:ach_streak_check_15', category: 'streak', rarity: 'rare', title: "半月打卡", description: "累计完成 15 次每日签到打卡", icon: 'clock', current: 6, target: 15, unlocked: false, claimed: false, xpReward: 200, coinReward: 85 },
      { id: 'ach_streak_7', claimKey: 'achievement:ach_streak_7', category: 'streak', rarity: 'rare', title: "七日自律", description: "历史最长连续练习达到 7 天", icon: 'award', current: 7, target: 7, unlocked: true, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_daily_3000', claimKey: 'achievement:ach_daily_3000', category: 'streak', rarity: 'rare', title: "单日三千键", description: "单日累计击键达到 3,000 次", icon: 'keyboard', current: 1350, target: 3000, unlocked: false, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_lines_200', claimKey: 'achievement:ach_lines_200', category: 'streak', rarity: 'rare', title: "二百行耕耘", description: "生涯累计完成 200 行练习", icon: 'book', current: 90, target: 200, unlocked: false, claimed: false, xpReward: 220, coinReward: 95 },
      { id: 'ach_streak_check_30', claimKey: 'achievement:ach_streak_check_30', category: 'streak', rarity: 'epic', title: "满月签到", description: "累计完成 30 次每日签到打卡", icon: 'hourglass', current: 13, target: 30, unlocked: false, claimed: false, xpReward: 400, coinReward: 170 },
      { id: 'ach_streak_14', claimKey: 'achievement:ach_streak_14', category: 'streak', rarity: 'epic', title: "双周恒心", description: "历史最长连续练习达到 14 天", icon: 'medal', current: 6, target: 14, unlocked: false, claimed: false, xpReward: 340, coinReward: 140 },
      { id: 'ach_daily_5000', claimKey: 'achievement:ach_daily_5000', category: 'streak', rarity: 'epic', title: "单日五千键", description: "单日累计击键达到 5,000 次", icon: 'battery', current: 2250, target: 5000, unlocked: false, claimed: false, xpReward: 360, coinReward: 150 },
      { id: 'ach_lines_500', claimKey: 'achievement:ach_lines_500', category: 'streak', rarity: 'epic', title: "五百行精进", description: "生涯累计完成 500 行练习", icon: 'ledger', current: 500, target: 500, unlocked: true, claimed: true, xpReward: 460, coinReward: 200 },
      { id: 'ach_streak_30', claimKey: 'achievement:ach_streak_30', category: 'streak', rarity: 'legendary', title: "月度常青", description: "历史最长连续练习达到 30 天", icon: 'trophy', current: 13, target: 30, unlocked: false, claimed: false, xpReward: 680, coinReward: 300 },
      { id: 'ach_streak_60', claimKey: 'achievement:ach_streak_60', category: 'streak', rarity: 'legendary', title: "两月如一日", description: "历史最长连续练习达到 60 天", icon: 'trophy', current: 27, target: 60, unlocked: false, claimed: false, xpReward: 1100, coinReward: 480 },
      { id: 'ach_streak_90', claimKey: 'achievement:ach_streak_90', category: 'streak', rarity: 'legendary', title: "九十日长跑", description: "历史最长连续练习达到 90 天", icon: 'tree', current: 40, target: 90, unlocked: false, claimed: false, xpReward: 1600, coinReward: 700 },
      { id: 'ach_daily_10000', claimKey: 'achievement:ach_daily_10000', category: 'streak', rarity: 'legendary', title: "单日万键狂潮", description: "单日累计击键达到 10,000 次", icon: 'flame', current: 4500, target: 10000, unlocked: false, claimed: false, xpReward: 720, coinReward: 320 },
      { id: 'ach_lines_1500', claimKey: 'achievement:ach_lines_1500', category: 'streak', rarity: 'legendary', title: "千五百行宗师", description: "生涯累计完成 1,500 行练习", icon: 'building', current: 675, target: 1500, unlocked: false, claimed: false, xpReward: 1050, coinReward: 460 },
      { id: 'ach_keys_total_500', claimKey: 'achievement:ach_keys_total_500', category: 'finger', rarity: 'common', title: "五百次敲击", description: "生涯累计有效击键 500 次", icon: 'pin', current: 500, target: 500, unlocked: true, claimed: false, xpReward: 50, coinReward: 20 },
      { id: 'ach_keys_total_5k', claimKey: 'achievement:ach_keys_total_5k', category: 'finger', rarity: 'common', title: "五千次敲击", description: "生涯累计有效击键 5,000 次", icon: 'paperclip', current: 5000, target: 5000, unlocked: true, claimed: true, xpReward: 100, coinReward: 45 },
      { id: 'ach_finger_weak_drill', claimKey: 'achievement:ach_finger_weak_drill', category: 'finger', rarity: 'common', title: "直面弱项", description: "在「强化弱项」完成 3 行练习", icon: 'bandage', current: 3, target: 3, unlocked: true, claimed: true, xpReward: 80, coinReward: 35 },
      { id: 'ach_finger_pinky', claimKey: 'achievement:ach_finger_pinky', category: 'finger', rarity: 'rare', title: "右小指征服者", description: "在「右小指符号」完成 5 行且准确率 ≥ 92%", icon: 'hand', current: 5, target: 5, unlocked: true, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_lshift', claimKey: 'achievement:ach_finger_lshift', category: 'finger', rarity: 'rare', title: "左 Shift 掌控", description: "在「左 Shift」完成 5 行且准确率 ≥ 92%", icon: 'arrow-up-circle', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_rshift', claimKey: 'achievement:ach_finger_rshift', category: 'finger', rarity: 'rare', title: "右 Shift 掌控", description: "在「右 Shift」完成 5 行且准确率 ≥ 92%", icon: 'arrow-up-circle', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_num', claimKey: 'achievement:ach_finger_num', category: 'finger', rarity: 'rare', title: "顶排盲打大师", description: "在「纯数字」完成 5 行且准确率 ≥ 94%", icon: 'hash', current: 5, target: 5, unlocked: true, claimed: false, xpReward: 190, coinReward: 80 },
      { id: 'ach_finger_sym_pure', claimKey: 'achievement:ach_finger_sym_pure', category: 'finger', rarity: 'rare', title: "符号盲打达人", description: "在「纯符号」完成 5 行且准确率 ≥ 92%", icon: 'puzzle', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 190, coinReward: 80 },
      { id: 'ach_finger_num_ladder', claimKey: 'achievement:ach_finger_num_ladder', category: 'finger', rarity: 'rare', title: "数字回弹精熟", description: "在「数字回弹」完成 5 行且准确率 ≥ 92%", icon: 'ladder', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 190, coinReward: 80 },
      { id: 'ach_keys_total_25k', claimKey: 'achievement:ach_keys_total_25k', category: 'finger', rarity: 'rare', title: "两万五千键", description: "生涯累计有效击键 25,000 次", icon: 'toolbox', current: 25000, target: 25000, unlocked: true, claimed: false, xpReward: 260, coinReward: 110 },
      { id: 'ach_finger_all9', claimKey: 'achievement:ach_finger_all9', category: 'finger', rarity: 'epic', title: "全指觉醒", description: "全部 9 根主击键手指均累计 ≥ 50 次敲击", icon: 'fingerprint', current: 4, target: 9, unlocked: false, claimed: false, xpReward: 280, coinReward: 120 },
      { id: 'ach_finger_all9_200', claimKey: 'achievement:ach_finger_all9_200', category: 'finger', rarity: 'epic', title: "九指稳健协同", description: "全部 9 根主击键手指均累计 ≥ 200 次敲击", icon: 'hand', current: 4, target: 9, unlocked: false, claimed: false, xpReward: 380, coinReward: 165 },
      { id: 'ach_finger_mixed_all', claimKey: 'achievement:ach_finger_mixed_all', category: 'finger', rarity: 'epic', title: "全键域统御", description: "在「综合混打」完成 10 行且准确率 ≥ 94%", icon: 'chess', current: 4, target: 10, unlocked: false, claimed: false, xpReward: 360, coinReward: 155 },
      { id: 'ach_keys_total_100k', claimKey: 'achievement:ach_keys_total_100k', category: 'finger', rarity: 'epic', title: "十万键铁指", description: "生涯累计有效击键 100,000 次", icon: 'hammer', current: 45000, target: 100000, unlocked: false, claimed: false, xpReward: 560, coinReward: 240 },
      { id: 'ach_finger_all9_500', claimKey: 'achievement:ach_finger_all9_500', category: 'finger', rarity: 'legendary', title: "十指均臻化境", description: "全部 9 根主击键手指均累计 ≥ 500 次敲击", icon: 'keyboard', current: 4, target: 9, unlocked: false, claimed: false, xpReward: 580, coinReward: 240 },
      { id: 'ach_keys_total_500k', claimKey: 'achievement:ach_keys_total_500k', category: 'finger', rarity: 'legendary', title: "半百万键魂", description: "生涯累计有效击键 500,000 次", icon: 'swords', current: 225000, target: 500000, unlocked: false, claimed: false, xpReward: 1300, coinReward: 560 },
      { id: 'ach_bank_2', claimKey: 'achievement:ach_bank_2', category: 'wordbank', rarity: 'common', title: "初窥门径", description: "完成 2 套不同内置词库", icon: 'bookmark', current: 2, target: 2, unlocked: true, claimed: true, xpReward: 50, coinReward: 20 },
      { id: 'ach_bank_4', claimKey: 'achievement:ach_bank_4', category: 'wordbank', rarity: 'common', title: "词库初探", description: "完成 4 套不同内置词库", icon: 'book-open', current: 4, target: 4, unlocked: true, claimed: true, xpReward: 80, coinReward: 30 },
      { id: 'ach_bank_en_5', claimKey: 'achievement:ach_bank_en_5', category: 'wordbank', rarity: 'common', title: "英文热身", description: "在英文类词库累计完成 5 行", icon: 'book', current: 5, target: 5, unlocked: true, claimed: false, xpReward: 70, coinReward: 30 },
      { id: 'ach_bank_zh_5', claimKey: 'achievement:ach_bank_zh_5', category: 'wordbank', rarity: 'common', title: "中文热身", description: "在中文类词库累计完成 5 行", icon: 'lantern', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 70, coinReward: 30 },
      { id: 'ach_bank_8', claimKey: 'achievement:ach_bank_8', category: 'wordbank', rarity: 'rare', title: "博闻强识", description: "完成 8 套不同内置词库", icon: 'layers', current: 3, target: 8, unlocked: false, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_bank_bilingual', claimKey: 'achievement:ach_bank_bilingual', category: 'wordbank', rarity: 'rare', title: "中英双修", description: "中文类与英文类词库各完成至少 10 行", icon: 'languages', current: 20, target: 20, unlocked: true, claimed: false, xpReward: 200, coinReward: 85 },
      { id: 'ach_bank_zh_50', claimKey: 'achievement:ach_bank_zh_50', category: 'wordbank', rarity: 'rare', title: "汉字行云", description: "在中文类词库累计完成 50 行", icon: 'brush', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_bank_en_50', claimKey: 'achievement:ach_bank_en_50', category: 'wordbank', rarity: 'rare', title: "英文如流", description: "在英文类词库累计完成 50 行", icon: 'book', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_bank_poetry', claimKey: 'achievement:ach_bank_poetry', category: 'wordbank', rarity: 'rare', title: "诗韵指尖", description: "在诗词成语类词库累计完成 10 行", icon: 'scroll', current: 10, target: 10, unlocked: true, claimed: false, xpReward: 200, coinReward: 85 },
      { id: 'ach_bank_idioms', claimKey: 'achievement:ach_bank_idioms', category: 'wordbank', rarity: 'rare', title: "出口成章", description: "在四字成语词库累计完成 10 行", icon: 'feather', current: 4, target: 10, unlocked: false, claimed: false, xpReward: 210, coinReward: 90 },
      { id: 'ach_bank_quotes', claimKey: 'achievement:ach_bank_quotes', category: 'wordbank', rarity: 'rare', title: "名言拾萃", description: "在英文名言/格言词库累计完成 10 行", icon: 'quote', current: 4, target: 10, unlocked: false, claimed: false, xpReward: 210, coinReward: 90 },
      { id: 'ach_bank_dev', claimKey: 'achievement:ach_bank_dev', category: 'wordbank', rarity: 'rare', title: "码上生花", description: "在代码/技术类词库累计完成 15 行", icon: 'wrench', current: 15, target: 15, unlocked: true, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_bank_12', claimKey: 'achievement:ach_bank_12', category: 'wordbank', rarity: 'epic', title: "全能键客", description: "完成 12 套不同内置词库", icon: 'compass', current: 5, target: 12, unlocked: false, claimed: false, xpReward: 320, coinReward: 130 },
      { id: 'ach_bank_poetry_30', claimKey: 'achievement:ach_bank_poetry_30', category: 'wordbank', rarity: 'epic', title: "腹有诗书", description: "在诗词成语类词库累计完成 30 行", icon: 'pen', current: 30, target: 30, unlocked: true, claimed: true, xpReward: 380, coinReward: 160 },
      { id: 'ach_bank_dev_50', claimKey: 'achievement:ach_bank_dev_50', category: 'wordbank', rarity: 'epic', title: "代码工匠", description: "在代码/技术类词库累计完成 50 行", icon: 'monitor', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 440, coinReward: 190 },
      { id: 'ach_bank_benchmark', claimKey: 'achievement:ach_bank_benchmark', category: 'wordbank', rarity: 'epic', title: "全能体检官", description: "在「全面测试」中完成至少 20 题", icon: 'bar-chart', current: 9, target: 20, unlocked: false, claimed: false, xpReward: 260, coinReward: 110 },
      { id: 'ach_bank_benchmark_60', claimKey: 'achievement:ach_bank_benchmark_60', category: 'wordbank', rarity: 'epic', title: "体检常客", description: "在「全面测试」中累计完成 60 题", icon: 'clipboard', current: 27, target: 60, unlocked: false, claimed: false, xpReward: 420, coinReward: 180 },
      { id: 'ach_bank_16', claimKey: 'achievement:ach_bank_16', category: 'wordbank', rarity: 'legendary', title: "词库大满贯", description: "16 套内置词库全部通关", icon: 'gem', current: 7, target: 16, unlocked: false, claimed: false, xpReward: 600, coinReward: 260 },
      { id: 'ach_bank_24', claimKey: 'achievement:ach_bank_24', category: 'wordbank', rarity: 'legendary', title: "词海漫游者", description: "体验 24 套不同词库（含 12 万词扩展词池）", icon: 'map', current: 10, target: 24, unlocked: false, claimed: false, xpReward: 660, coinReward: 280 },
      { id: 'ach_bank_32', claimKey: 'achievement:ach_bank_32', category: 'wordbank', rarity: 'legendary', title: "万卷藏书阁", description: "体验 32 套不同词库（含 12 万词扩展词池）", icon: 'tabs', current: 14, target: 32, unlocked: false, claimed: false, xpReward: 920, coinReward: 400 },
      { id: 'ach_spec_lunch_break', claimKey: 'achievement:ach_spec_lunch_break', category: 'hidden', rarity: 'common', title: "午休小练", description: "在 12:00–13:59 午间时段完成至少 1 行练习", icon: 'sandwich', current: 1, target: 1, unlocked: true, claimed: false, xpReward: 70, coinReward: 30 },
      { id: 'ach_spec_evening', claimKey: 'achievement:ach_spec_evening', category: 'hidden', rarity: 'common', title: "晚间专注", description: "在 19:00–21:59 晚间时段完成至少 1 行练习", icon: 'sunset', current: 1, target: 1, unlocked: true, claimed: true, xpReward: 70, coinReward: 30 },
      { id: 'ach_spec_collector_1', claimKey: 'achievement:ach_spec_collector_1', category: 'hidden', rarity: 'common', title: "首次兑换", description: "在键力商店首次解锁 1 件外观或特效", icon: 'bag', current: 1, target: 1, unlocked: true, claimed: true, xpReward: 90, coinReward: 40 },
      { id: 'ach_spec_night_owl', claimKey: 'achievement:ach_spec_night_owl', category: 'hidden', rarity: 'rare', title: "深夜敲击者", description: "在 23:00–04:59 深夜时段完成至少 1 行练习", icon: 'moon', current: 1, target: 1, unlocked: true, claimed: false, xpReward: 150, coinReward: 65 },
      { id: 'ach_spec_early_bird', claimKey: 'achievement:ach_spec_early_bird', category: 'hidden', rarity: 'rare', title: "晨间唤醒者", description: "在 05:00–07:59 清晨时段完成至少 1 行练习", icon: 'sunrise', current: 0, target: 1, unlocked: false, claimed: false, xpReward: 150, coinReward: 65 },
      { id: 'ach_spec_weekend_warrior', claimKey: 'achievement:ach_spec_weekend_warrior', category: 'hidden', rarity: 'rare', title: "周末不停键", description: "在周六或周日累计完成至少 20 行练习", icon: 'gamepad', current: 9, target: 20, unlocked: false, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_spec_double_goal', claimKey: 'achievement:ach_spec_double_goal', category: 'hidden', rarity: 'epic', title: "双倍超额", description: "单日击键达到每日目标的 200%", icon: 'rocket', current: 1350, target: 3000, unlocked: false, claimed: false, xpReward: 280, coinReward: 120 },
      { id: 'ach_spec_dual_end', claimKey: 'achievement:ach_spec_dual_end', category: 'hidden', rarity: 'epic', title: "双端联动", description: "同时在 VS Code 插件与桌面端 Studio 完成练习", icon: 'link', current: 0, target: 2, unlocked: false, claimed: false, xpReward: 300, coinReward: 130 },
      { id: 'ach_spec_collector', claimKey: 'achievement:ach_spec_collector', category: 'hidden', rarity: 'epic', title: "典藏鉴赏家", description: "在键力商店累计解锁 6 件外观或特效", icon: 'gift', current: 6, target: 6, unlocked: true, claimed: true, xpReward: 380, coinReward: 160 },
      { id: 'ach_spec_collector_12', claimKey: 'achievement:ach_spec_collector_12', category: 'hidden', rarity: 'epic', title: "收藏大家", description: "在键力商店累计解锁 12 件外观或特效", icon: 'coins', current: 5, target: 12, unlocked: false, claimed: false, xpReward: 540, coinReward: 230 },
      { id: 'ach_level_5', claimKey: 'achievement:ach_level_5', category: 'rank', rarity: 'common', title: "初阶行者", description: "成长等级达到 Lv.5", icon: 'herb', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 100, coinReward: 45 },
      { id: 'ach_rank_silver', claimKey: 'achievement:ach_rank_silver', category: 'rank', rarity: 'common', title: "白银启封", description: "通过白银考核并达到「白银」段位", icon: 'medal', current: 1, target: 1, unlocked: true, claimed: true, xpReward: 140, coinReward: 60 },
      { id: 'ach_level_15', claimKey: 'achievement:ach_level_15', category: 'rank', rarity: 'rare', title: "熟练键士", description: "成长等级达到 Lv.15", icon: 'clover', current: 15, target: 15, unlocked: true, claimed: false, xpReward: 260, coinReward: 115 },
      { id: 'ach_rank_gold', claimKey: 'achievement:ach_rank_gold', category: 'rank', rarity: 'rare', title: "黄金律动", description: "通过黄金考核并达到「黄金」段位", icon: 'medal', current: 0, target: 2, unlocked: false, claimed: false, xpReward: 280, coinReward: 120 },
      { id: 'ach_rank_platinum', claimKey: 'achievement:ach_rank_platinum', category: 'rank', rarity: 'rare', title: "铂金行者", description: "通过铂金考核并达到「铂金」段位", icon: 'mirror', current: 1, target: 3, unlocked: false, claimed: false, xpReward: 420, coinReward: 180 },
      { id: 'ach_level_30', claimKey: 'achievement:ach_level_30', category: 'rank', rarity: 'epic', title: "精锐宗匠", description: "成长等级达到 Lv.30", icon: 'ribbon', current: 13, target: 30, unlocked: false, claimed: false, xpReward: 540, coinReward: 235 },
      { id: 'ach_rank_diamond', claimKey: 'achievement:ach_rank_diamond', category: 'rank', rarity: 'epic', title: "钻石熟手", description: "通过钻石考核并达到「钻石」段位", icon: 'snowflake', current: 1, target: 4, unlocked: false, claimed: false, xpReward: 640, coinReward: 280 },
      { id: 'ach_rank_master', claimKey: 'achievement:ach_rank_master', category: 'rank', rarity: 'epic', title: "疾风大师", description: "通过大师考核并达到「大师」段位", icon: 'medal', current: 2, target: 5, unlocked: false, claimed: false, xpReward: 920, coinReward: 400 },
      { id: 'ach_level_50', claimKey: 'achievement:ach_level_50', category: 'rank', rarity: 'legendary', title: "满阶传说", description: "成长等级达到 Lv.50", icon: 'sun', current: 22, target: 50, unlocked: false, claimed: false, xpReward: 1200, coinReward: 520 },
      { id: 'ach_rank_grandmaster', claimKey: 'achievement:ach_rank_grandmaster', category: 'rank', rarity: 'legendary', title: "无影宗师", description: "通过宗师考核并达到「宗师」段位", icon: 'rosette', current: 2, target: 6, unlocked: false, claimed: false, xpReward: 1500, coinReward: 650 },
      { id: 'ach_rank_challenger', claimKey: 'achievement:ach_rank_challenger', category: 'rank', rarity: 'legendary', title: "王者降临", description: "最终成就 · 通过巅峰考核并达到「王者」段位", icon: 'dragon', current: 3, target: 7, unlocked: false, claimed: false, xpReward: 3000, coinReward: 1500 }
    ],
    rewards: [
      { id: 'none', category: 'key_effect', rarity: 'common', name: "极简纯净", description: "无额外粒子覆盖，专注纯粹的机械键帽下压与回弹反馈", costCoins: 0, unlocked: true, equipped: true, repeatable: false, previewToken: 'none', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 10, isLimited: false, isActive: true },
      { id: 'aqua_ripple', category: 'key_effect', rarity: 'rare', name: "清泉水波纹", description: "每次敲击绽放三层柔滑青碧水波涟漪，静谧通透", costCoins: 550, unlocked: false, equipped: false, repeatable: false, previewToken: 'aqua_ripple', unlockRequirement: null, seriesTag: "nature", badgeText: null, sortOrder: 20, isLimited: false, isActive: true },
      { id: 'spark_firework', category: 'key_effect', rarity: 'epic', name: "余烬烟花", description: "炽橙与琥珀金火星自键帽四周迸射，自带微重力弧线拖尾", costCoins: 800, unlocked: false, equipped: false, repeatable: false, previewToken: 'spark_firework', unlockRequirement: null, seriesTag: "ember", badgeText: null, sortOrder: 30, isLimited: false, isActive: true },
      { id: 'plasma_ring', category: 'key_effect', rarity: 'epic', name: "霓虹冲击波", description: "高能双色能量冲击环叠加星芒闪烁，高速连击极具张力", costCoins: 960, unlocked: false, equipped: false, repeatable: false, previewToken: 'plasma_ring', unlockRequirement: null, seriesTag: "cyber", badgeText: null, sortOrder: 40, isLimited: false, isActive: true },
      { id: 'sakura_petals', category: 'key_effect', rarity: 'epic', name: "落樱微风", description: "半透明樱瓣随每次落键轻盈旋舞飘散，浪漫灵动", costCoins: 1200, unlocked: false, equipped: false, repeatable: false, previewToken: 'sakura_petals', unlockRequirement: null, seriesTag: "sakura", badgeText: null, sortOrder: 50, isLimited: false, isActive: true },
      { id: 'cyber_matrix', category: 'key_effect', rarity: 'legendary', name: "代码光粒", description: "赛博青绿像素光粒与上升流光线条自键位升腾", costCoins: 1600, unlocked: false, equipped: false, repeatable: false, previewToken: 'cyber_matrix', unlockRequirement: null, seriesTag: "cyber", badgeText: "典藏", sortOrder: 60, isLimited: false, isActive: true },
      { id: 'starlight_burst', category: 'key_effect', rarity: 'legendary', name: "星河碎屑", description: "金蓝微星与流光闪烁散落，静谧绚烂", costCoins: 1800, unlocked: false, equipped: false, repeatable: false, previewToken: 'starlight_burst', unlockRequirement: null, seriesTag: "cosmos", badgeText: "典藏", sortOrder: 70, isLimited: false, isActive: true },
      { id: 'ink_splash', category: 'key_effect', rarity: 'legendary', name: "水墨晕染", description: "东方淡墨宣纸涟漪与飞墨水滴扩散", costCoins: 1900, unlocked: false, equipped: false, repeatable: false, previewToken: 'ink_splash', unlockRequirement: null, seriesTag: "oriental", badgeText: "典藏", sortOrder: 80, isLimited: false, isActive: true },
      { id: 'lightning_arc', category: 'key_effect', rarity: 'legendary', name: "紫电雷弧", description: "锐利紫青折线电弧瞬时划过键帽，极客张力十足", costCoins: 2400, unlocked: false, equipped: false, repeatable: false, previewToken: 'lightning_arc', unlockRequirement: null, seriesTag: "storm", badgeText: "限定", sortOrder: 90, isLimited: false, isActive: true },
      { id: 'frost', category: 'hand_material', rarity: 'common', name: "默认霜白", description: "柔和半透明磨砂玻璃手部材质，适配浅色与深色工作室", costCoins: 0, unlocked: true, equipped: true, repeatable: false, previewToken: 'frost', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 110, isLimited: false, isActive: true },
      { id: 'aurora', category: 'hand_material', rarity: 'rare', name: "极光青璃", description: "冷调青碧琉璃折射材质，自带精准青色边缘菲涅尔高光", costCoins: 480, unlocked: false, equipped: false, repeatable: false, previewToken: 'aurora', unlockRequirement: null, seriesTag: "nature", badgeText: null, sortOrder: 120, isLimited: false, isActive: true },
      { id: 'jade_glass', category: 'hand_material', rarity: 'epic', name: "温润翡翠", description: "清透玉质翠绿半透玻璃与柔润白边高光", costCoins: 820, unlocked: false, equipped: false, repeatable: false, previewToken: 'jade_glass', unlockRequirement: null, seriesTag: "oriental", badgeText: null, sortOrder: 130, isLimited: false, isActive: true },
      { id: 'ember', category: 'hand_material', rarity: 'epic', name: "熔岩炽橙", description: "暖阳琥珀熏玻璃质感，击键时透出炽热余烬光泽", costCoins: 980, unlocked: false, equipped: false, repeatable: false, previewToken: 'ember', unlockRequirement: null, seriesTag: "ember", badgeText: null, sortOrder: 140, isLimited: false, isActive: true },
      { id: 'rose_quartz', category: 'hand_material', rarity: 'epic', name: "绯樱粉晶", description: "浪漫玫瑰晶石质感与珠光樱粉菲涅尔边", costCoins: 1150, unlocked: false, equipped: false, repeatable: false, previewToken: 'rose_quartz', unlockRequirement: null, seriesTag: "sakura", badgeText: null, sortOrder: 150, isLimited: false, isActive: true },
      { id: 'obsidian_gold', category: 'hand_material', rarity: 'legendary', name: "曜石流金", description: "深邃黑曜烟熏玻璃搭配香槟金轮廓反光", costCoins: 2000, unlocked: false, equipped: false, repeatable: false, previewToken: 'obsidian_gold', unlockRequirement: null, seriesTag: "royal", badgeText: "典藏", sortOrder: 160, isLimited: false, isActive: true },
      { id: 'cobalt_neon', category: 'hand_material', rarity: 'legendary', name: "钴蓝全息", description: "深海电光蓝全息镀膜与冰青锐利轮廓", costCoins: 2200, unlocked: false, equipped: false, repeatable: false, previewToken: 'cobalt_neon', unlockRequirement: null, seriesTag: "cyber", badgeText: "典藏", sortOrder: 170, isLimited: false, isActive: true },
      { id: 'porcelain', category: 'desk_theme', rarity: 'common', name: "默认日光瓷白", description: "温润白瓷桌面与精雕点阵纹理，清透耐看", costCoins: 0, unlocked: true, equipped: true, repeatable: false, previewToken: 'porcelain', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 210, isLimited: false, isActive: true },
      { id: 'matcha', category: 'desk_theme', rarity: 'rare', name: "静谧抹茶", description: "低饱和静谧茶绿桌面氛围，长时间盲打更护眼", costCoins: 400, unlocked: false, equipped: false, repeatable: false, previewToken: 'matcha', unlockRequirement: null, seriesTag: "nature", badgeText: null, sortOrder: 220, isLimited: false, isActive: true },
      { id: 'lavender', category: 'desk_theme', rarity: 'rare', name: "暮霭薰衣草", description: "淡雅雾紫柔光工作台，柔和放松", costCoins: 450, unlocked: false, equipped: false, repeatable: false, previewToken: 'lavender', unlockRequirement: null, seriesTag: "nature", badgeText: null, sortOrder: 230, isLimited: false, isActive: true },
      { id: 'graphite', category: 'desk_theme', rarity: 'rare', name: "极简石墨", description: "冷灰阳极氧化铝桌垫与极简网格线条", costCoins: 550, unlocked: false, equipped: false, repeatable: false, previewToken: 'graphite', unlockRequirement: null, seriesTag: "studio", badgeText: null, sortOrder: 240, isLimited: false, isActive: true },
      { id: 'ocean', category: 'desk_theme', rarity: 'epic', name: "深海蔚蓝", description: "冷静湖蓝点阵与清冽海洋气息台面", costCoins: 880, unlocked: false, equipped: false, repeatable: false, previewToken: 'ocean', unlockRequirement: null, seriesTag: "cosmos", badgeText: null, sortOrder: 250, isLimited: false, isActive: true },
      { id: 'sakura', category: 'desk_theme', rarity: 'epic', name: "绯樱雾粉", description: "柔和樱霞暖粉点阵台面，搭配落樱特效绝配", costCoins: 1050, unlocked: false, equipped: false, repeatable: false, previewToken: 'sakura', unlockRequirement: null, seriesTag: "sakura", badgeText: null, sortOrder: 260, isLimited: false, isActive: true },
      { id: 'sunset', category: 'desk_theme', rarity: 'epic', name: "暖阳余烬", description: "落日暖调橙金工作台光影，充满律动活力", costCoins: 1280, unlocked: false, equipped: false, repeatable: false, previewToken: 'sunset', unlockRequirement: null, seriesTag: "ember", badgeText: null, sortOrder: 270, isLimited: false, isActive: true },
      { id: 'thock', category: 'sound_pack', rarity: 'common', name: "深空厚轴", description: "厚润低频腔体闷响，柔和不刺耳", costCoins: 0, unlocked: true, equipped: true, repeatable: false, previewToken: 'thock', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 310, isLimited: false, isActive: true },
      { id: 'click', category: 'sound_pack', rarity: 'common', name: "清脆青轴", description: "明快利落的高频段落敲击声", costCoins: 0, unlocked: true, equipped: false, repeatable: false, previewToken: 'click', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 320, isLimited: false, isActive: true },
      { id: 'soft', category: 'sound_pack', rarity: 'common', name: "轻柔静音", description: "极低音量微阻尼触感音，适合夜间专注", costCoins: 0, unlocked: true, equipped: false, repeatable: false, previewToken: 'soft', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 330, isLimited: false, isActive: true },
      { id: 'typewriter', category: 'sound_pack', rarity: 'rare', name: "复古打字机", description: "老式打字机键盘的干脆触底声，叠加机械回响", costCoins: 520, unlocked: false, equipped: false, repeatable: false, previewToken: 'typewriter', unlockRequirement: null, seriesTag: "retro", badgeText: null, sortOrder: 340, isLimited: false, isActive: true },
      { id: 'marble', category: 'sound_pack', rarity: 'rare', name: "麻将音 HiFi", description: "坚实饱满的触底声，尾音清亮短促", costCoins: 600, unlocked: false, equipped: false, repeatable: false, previewToken: 'marble', unlockRequirement: null, seriesTag: "hifi", badgeText: null, sortOrder: 350, isLimited: false, isActive: true },
      { id: 'tactile', category: 'sound_pack', rarity: 'epic', name: "提前段落茶轴", description: "茶轴实录，段落清晰，回弹温和", costCoins: 850, unlocked: false, equipped: false, repeatable: false, previewToken: 'tactile', unlockRequirement: null, seriesTag: "hifi", badgeText: null, sortOrder: 360, isLimited: false, isActive: true },
      { id: 'creamy', category: 'sound_pack', rarity: 'epic', name: "糯米麻薯轴", description: "温润绵密线性闷音，顺滑饱满无杂音", costCoins: 1000, unlocked: false, equipped: false, repeatable: false, previewToken: 'creamy', unlockRequirement: null, seriesTag: "hifi", badgeText: null, sortOrder: 370, isLimited: false, isActive: true },
      { id: 'crystal', category: 'sound_pack', rarity: 'legendary', name: "冰晶微光轴", description: "晶莹剔透高频泛音与清冽短促触底声", costCoins: 1650, unlocked: false, equipped: false, repeatable: false, previewToken: 'crystal', unlockRequirement: null, seriesTag: "cosmos", badgeText: "典藏", sortOrder: 380, isLimited: false, isActive: true },
      { id: 'bamboo', category: 'sound_pack', rarity: 'common', name: "竹林空响", description: "竹节轻叩，带一丝空心回弹", costCoins: 0, unlocked: true, equipped: false, repeatable: false, previewToken: 'bamboo', unlockRequirement: null, seriesTag: "resonance", badgeText: "新声", sortOrder: 381, isLimited: false, isActive: true },
      { id: 'bubble', category: 'sound_pack', rarity: 'rare', name: "深海气泡", description: "圆润轻快的键帽音，空格带一声低沉的轻叩", costCoins: 420, unlocked: false, equipped: false, repeatable: false, previewToken: 'bubble', unlockRequirement: null, seriesTag: "resonance", badgeText: "新声", sortOrder: 382, isLimited: false, isActive: true },
      { id: 'copper', category: 'sound_pack', rarity: 'epic', name: "黄铜齿轮", description: "复古机械键的金属撞击，尾音略长", costCoins: 800, unlocked: false, equipped: false, repeatable: false, previewToken: 'copper', unlockRequirement: null, seriesTag: "resonance", badgeText: "新声", sortOrder: 383, isLimited: false, isActive: true },
      { id: 'prism', category: 'sound_pack', rarity: 'legendary', name: "极光折射", description: "清亮的双层键帽声，松键轻盈", costCoins: 1350, unlocked: false, equipped: false, repeatable: false, previewToken: 'prism', unlockRequirement: null, seriesTag: "resonance", badgeText: "新声", sortOrder: 384, isLimited: false, isActive: true },
      { id: 'default', category: 'rank_frame', rarity: 'common', name: "标准段位徽章", description: "经典多面体金属段位纹章边框", costCoins: 0, unlocked: true, equipped: true, repeatable: false, previewToken: 'default', unlockRequirement: null, seriesTag: "starter", badgeText: null, sortOrder: 410, isLimited: false, isActive: true },
      { id: 'ember_ring', category: 'rank_frame', rarity: 'rare', name: "余烬光环", description: "炽橙光晕环绕段位徽章，彰显高能连击状态", costCoins: 600, unlocked: false, equipped: false, repeatable: false, previewToken: 'ember_ring', unlockRequirement: null, seriesTag: "ember", badgeText: null, sortOrder: 420, isLimited: false, isActive: true },
      { id: 'frost_halo', category: 'rank_frame', rarity: 'epic', name: "冰霜圣环", description: "双层晶蓝雪光圆环，冷静优雅", costCoins: 900, unlocked: false, equipped: false, repeatable: false, previewToken: 'frost_halo', unlockRequirement: null, seriesTag: "cosmos", badgeText: null, sortOrder: 430, isLimited: false, isActive: true },
      { id: 'teal_prism', category: 'rank_frame', rarity: 'epic', name: "青棱晶体", description: "精密切割青绿棱镜边框，随光影流转折射", costCoins: 1100, unlocked: false, equipped: false, repeatable: false, previewToken: 'teal_prism', unlockRequirement: null, seriesTag: "cyber", badgeText: null, sortOrder: 440, isLimited: false, isActive: true },
      { id: 'obsidian_crown', category: 'rank_frame', rarity: 'legendary', name: "大师鎏金冠", description: "曜石黑底与鎏金冠冕边框，大师级荣耀象征", costCoins: 2800, unlocked: false, equipped: false, repeatable: false, previewToken: 'obsidian_crown', unlockRequirement: 'rank:master', seriesTag: "royal", badgeText: "典藏", sortOrder: 450, isLimited: false, isActive: true },
      { id: 'phoenix_wings', category: 'rank_frame', rarity: 'legendary', name: "赤凰羽翼", description: "绯金双翼环绕段位纹章，王者风范", costCoins: 3200, unlocked: false, equipped: false, repeatable: false, previewToken: 'phoenix_wings', unlockRequirement: 'rank:challenger', seriesTag: "royal", badgeText: "至尊", sortOrder: 460, isLimited: false, isActive: true },
      { id: 'streak_shield', category: 'consumable', rarity: 'common', name: "连胜保护卡 +1", description: "漏打 1 天时在次日打卡自动抵扣，守住连续打卡记录（可重复兑换）", costCoins: 240, unlocked: true, equipped: false, repeatable: true, previewToken: 'streak_shield', unlockRequirement: null, seriesTag: "utility", badgeText: null, sortOrder: 510, isLimited: false, isActive: true },
      { id: 'streak_shield_bundle', category: 'consumable', rarity: 'rare', name: "连胜保护卡 ×3 礼盒", description: "一次补充 3 张连胜保护卡，立省 70 积分（可重复兑换）", costCoins: 650, unlocked: true, equipped: false, repeatable: true, previewToken: 'streak_shield_bundle', unlockRequirement: null, seriesTag: "utility", badgeText: "超值", sortOrder: 520, isLimited: false, isActive: true }
    ],
    equipped: {
      handMaterial: 'frost',
      deskTheme: 'porcelain',
      soundPack: 'thock',
      rankFrame: 'default',
      keyEffect: 'none',
      keyboardStyle: 'kbd_3d_studio'
    },
    unclaimedQuestCount: 0,
    unclaimedMilestoneCount: 0,
    unclaimedAchievementCount: 0,
    unclaimedAchievementStageCount: 0
  };
  for (const { id, name, description, costCoins, category, rarity, seriesTag, sortOrder } of atelier) {
    prog.rewards.push({
      id, name, description, costCoins, category, rarity, seriesTag, sortOrder,
      unlocked: costCoins === 0, equipped: false, repeatable: category === 'consumable' && !(id in kitContents),
      previewToken: id, badgeText: '新品', isActive: true, isLimited: false
    });
  }
  const existingIds = new Set(prog.rewards.map((r) => r.id));
  const fxPrices: Record<string, number> = {
    soft_glow: 160, paper_puff: 200, chalk_tap: 240, mint_dot: 280, amber_pulse: 300,
    leaf_drift: 420, snow_flurry: 460, rain_splash: 500, bamboo_wind: 540, pixel_pop: 580, confetti_mini: 620,
    maple_autumn: 840, bubble_gum: 920, sonic_boom: 1020, prism_shards: 1120, heart_bloom: 1220,
    aurora_ribbon: 1500, meteor_shower: 1750, phoenix_ember: 2000, frost_nova: 2300, void_vortex: 2800
  };
  KEY_EFFECT_OPTIONS.forEach((opt, idx) => {
    if (existingIds.has(opt.id)) return;
    prog.rewards.push({
      id: opt.id,
      category: 'key_effect',
      rarity: opt.rarity,
      name: opt.name,
      description: opt.tagline,
      costCoins: fxPrices[opt.id] ?? 300,
      unlocked: false,
      equipped: false,
      repeatable: false,
      previewToken: opt.id,
      seriesTag: opt.series,
      badgeText: opt.rarity === 'legendary' ? '新·典藏' : '新',
      sortOrder: 50 + idx,
      isLimited: opt.id === 'void_vortex',
      isActive: true
    });
  });
  KEYBOARD_STYLES.forEach((kb, idx) => {
    if (existingIds.has(kb.id)) return;
    prog.rewards.push({
      id: kb.id,
      category: 'keyboard_style',
      rarity: kb.rarity,
      name: kb.name,
      description: kb.tagline,
      costCoins: kb.costCoins,
      unlocked: kb.costCoins === 0,
      equipped: kb.id === 'kbd_3d_studio',
      repeatable: false,
      previewToken: kb.id,
      seriesTag: kb.family,
      badgeText: kb.family === '2d' ? '2D' : kb.family === '3d' ? '3D' : kb.family === 'mechanical' ? '机械' : kb.family === 'membrane' ? '薄膜' : '铝合金',
      sortOrder: 100 + idx,
      isLimited: kb.id === 'kbd_alu_obsidian_gold',
      isActive: true
    });
  });
  // Populate staged metadata on preview achievements for visual preview testing
  prog.achievements = prog.achievements.map((a, idx) => {
    const claimable = a.unlocked && !a.claimed;
    return {
      ...a,
      stage: idx % 3 === 0 ? 2 : 1,
      maxStage: idx % 2 === 0 ? null : 6,
      isRepeatable: idx % 2 === 0,
      stageLabel: idx % 2 === 0 ? `阶段 ${idx % 3 === 0 ? 'II' : 'I'} / ∞` : `阶段 ${idx % 3 === 0 ? 'II' : 'I'} / 6`,
      legacyIconId: a.id,
      pendingStageCount: claimable ? (idx % 4 === 0 ? 3 : 1) : 0,
      claimedStageCount: a.claimed ? 2 : 0,
      stageProgress: [
        { stage: 1, target: Math.max(1, Math.round(a.target * 0.3)), xpReward: Math.round(a.xpReward * 0.5), coinReward: Math.round(a.coinReward * 0.5), rarity: 'common', status: a.claimed || claimable ? 'claimed' : 'locked', isRepeat: false },
        { stage: 2, target: a.target, xpReward: a.xpReward, coinReward: a.coinReward, rarity: a.rarity, status: a.claimed ? 'claimed' : claimable ? 'claimable' : 'locked', isRepeat: false },
        { stage: 3, target: Math.round(a.target * 2), xpReward: Math.round(a.xpReward * 1.6), coinReward: Math.round(a.coinReward * 1.6), rarity: 'epic', status: 'locked', isRepeat: false }
      ]
    };
  });
  prog.unclaimedAchievementStageCount = countUnclaimedAchievementStages(prog);
  recomputePreviewDerived(prog);
  return prog;
}

function getOrCreatePreviewProgression(): ProgressionOverview {
  if (!previewProgression) {
    previewProgression = createInitialPreviewProgression();
  }
  return previewProgression;
}

function cloneProgression(prog: ProgressionOverview): ProgressionOverview {
  recomputePreviewDerived(prog);
  return JSON.parse(JSON.stringify(prog)) as ProgressionOverview;
}

export function getPreviewProgression(): ProgressionOverview {
  return cloneProgression(getOrCreatePreviewProgression());
}

export function claimPreviewDailyCheckin(): ClaimResult {
  const prog = getOrCreatePreviewProgression();
  if (prog.checkedInToday) {
    return {
      progression: cloneProgression(prog),
      xpAwarded: 0,
      coinsAwarded: 0,
      message: '今日已完成打卡'
    };
  }
  const todayItem = prog.checkinWeek.find((d) => d.status === 'today') ?? prog.checkinWeek[0];
  const xp = todayItem?.xpReward ?? 120;
  const coins = todayItem?.coinReward ?? 40;
  if (todayItem) {
    todayItem.status = 'claimed';
  }
  prog.checkedInToday = true;
  prog.streakDays += 1;
  prog.bestStreakDays = Math.max(prog.bestStreakDays, prog.streakDays);
  prog.totalXp += xp;
  prog.rank.rp += xp;
  prog.coins += coins;
  if (todayItem?.isBonusChest) {
    prog.streakShields += 1;
  }
  return {
    progression: cloneProgression(prog),
    xpAwarded: xp,
    coinsAwarded: coins,
    message: `打卡成功！获得 +${xp} XP、+${coins} 积分`
  };
}

export function claimPreviewReward(claimKey: string): ClaimResult {
  const prog = getOrCreatePreviewProgression();
  const lists = [prog.dailyQuests, prog.weeklyQuests, prog.milestones, prog.achievements];
  for (const list of lists) {
    const found = list.find((item) => item.claimKey === claimKey);
    if (found && !found.claimed) {
      found.claimed = true;
      if ('pendingStageCount' in found) {
        const claimedStages = Math.max(1, found.pendingStageCount ?? 1);
        found.pendingStageCount = 0;
        found.claimedStageCount = (found.claimedStageCount ?? 0) + claimedStages;
      }
      prog.totalXp += found.xpReward;
      prog.coins += found.coinReward;
      return {
        progression: cloneProgression(prog),
        xpAwarded: found.xpReward,
        coinsAwarded: found.coinReward,
        message: `已领取「${found.title}」：+${found.xpReward} XP、+${found.coinReward} 积分`
      };
    }
  }
  return {
    progression: cloneProgression(prog),
    xpAwarded: 0,
    coinsAwarded: 0,
    message: '该奖励已领取或暂未满足条件'
  };
}

export function claimPreviewAchievementStages(familyId: string): ClaimResult {
  const prog = getOrCreatePreviewProgression();
  const ach = prog.achievements.find((a) => a.id === familyId);
  if (!ach || ach.claimed || !ach.unlocked) {
    return { progression: cloneProgression(prog), xpAwarded: 0, coinsAwarded: 0, message: '暂无可领取阶段' };
  }
  const n = Math.max(1, ach.pendingStageCount ?? 1);
  const xp = ach.xpReward * n;
  const coins = ach.coinReward * n;
  ach.claimed = true;
  ach.pendingStageCount = 0;
  ach.claimedStageCount = (ach.claimedStageCount ?? 0) + n;
  prog.totalXp += xp;
  prog.coins += coins;
  return {
    progression: cloneProgression(prog),
    xpAwarded: xp,
    coinsAwarded: coins,
    message: `已连续领取 ${n} 个阶段（+${xp} XP / +${coins} 积分）`
  };
}

export function claimPreviewAllRewards(scope: 'achievements' | 'growth' | 'all'): ClaimResult {
  const prog = getOrCreatePreviewProgression();
  let xp = 0;
  let coins = 0;
  let extraXp = 0;
  let extraCoins = 0;
  let count = 0;
  if (scope === 'growth' || scope === 'all') {
    if (!prog.checkedInToday) {
      // claimPreviewDailyCheckin() already credits prog.totalXp and prog.coins.
      const r = claimPreviewDailyCheckin();
      xp += r.xpAwarded;
      coins += r.coinsAwarded;
      count += 1;
    }
    for (const q of [...prog.dailyQuests, ...prog.weeklyQuests]) {
      if (q.completed && !q.claimed) {
        q.claimed = true;
        xp += q.xpReward;
        coins += q.coinReward;
        extraXp += q.xpReward;
        extraCoins += q.coinReward;
        count += 1;
      }
    }
    for (const m of prog.milestones) {
      if (m.unlocked && !m.claimed) {
        m.claimed = true;
        xp += m.xpReward;
        coins += m.coinReward;
        extraXp += m.xpReward;
        extraCoins += m.coinReward;
        count += 1;
      }
    }
  }
  if (scope === 'achievements' || scope === 'all') {
    for (const a of prog.achievements) {
      if (a.unlocked && !a.claimed) {
        const n = Math.max(1, a.pendingStageCount ?? 1);
        a.claimed = true;
        a.pendingStageCount = 0;
        a.claimedStageCount = (a.claimedStageCount ?? 0) + n;
        const axp = a.xpReward * n;
        const acoins = a.coinReward * n;
        xp += axp;
        coins += acoins;
        extraXp += axp;
        extraCoins += acoins;
        count += n;
      }
    }
  }
  prog.totalXp += extraXp;
  prog.coins += extraCoins;
  return {
    progression: cloneProgression(prog),
    xpAwarded: xp,
    coinsAwarded: coins,
    message: count > 0 ? `已一键领取 ${count} 项奖励（+${xp} XP / +${coins} 积分）` : '当前没有可领取的奖励'
  };
}

export function purchasePreviewRewardItem(itemId: string): ProgressionOverview {
  const prog = getOrCreatePreviewProgression();
  const item = prog.rewards.find((r) => r.id === itemId);
  if (!item) {
    throw new Error('未找到该奖励物品');
  }
  if (!item.repeatable && item.unlocked) {
    return cloneProgression(prog);
  }
  if (item.unlockRequirement?.startsWith('rank:')) {
    const reqTier = item.unlockRequirement.slice(5);
    const reqIdx = PREVIEW_RANK_TIERS.findIndex((t) => t.tierId === reqTier);
    const curIdx = PREVIEW_RANK_TIERS.findIndex((t) => t.tierId === prog.rank.tierId);
    if (reqIdx !== -1 && curIdx < reqIdx) {
      throw new Error(`需达到${PREVIEW_RANK_TIERS[reqIdx]!.name}段位后解锁兑换`);
    }
  }
  if (prog.coins < item.costCoins) {
    throw new Error(`键力积分不足（需要 ${item.costCoins}，当前 ${prog.coins}）`);
  }
  const kit = kitContents[item.id];
  if (kit) {
    const parts = kit.map(id => prog.rewards.find(r => r.id === id));
    if (parts.some(r => !r || r.unlocked)) throw new Error('已拥有套装中的商品，无法重复兑换');
    parts.forEach(part => { part!.unlocked = true; });
    prog.coins -= item.costCoins;
    return cloneProgression(prog);
  }
  prog.coins -= item.costCoins;
  if (item.id === 'streak_shield' || item.id === 'streak_shield_bundle') {
    prog.streakShields += item.id === 'streak_shield_bundle' ? 3 : 1;
  } else {
    item.unlocked = true;
  }
  return cloneProgression(prog);
}

export function equipPreviewRewardItem(itemId: string): ProgressionOverview {
  const prog = getOrCreatePreviewProgression();
  const item = prog.rewards.find((r) => r.id === itemId);
  if (!item || !item.unlocked || item.category === 'consumable') {
    throw new Error('该物品尚未解锁或不可装备');
  }
  for (const r of prog.rewards) {
    if (r.category === item.category) {
      r.equipped = r.id === item.id;
    }
  }
  if (item.category === 'hand_material') prog.equipped.handMaterial = item.id;
  if (item.category === 'desk_theme') prog.equipped.deskTheme = item.id;
  if (item.category === 'sound_pack') prog.equipped.soundPack = item.id;
  if (item.category === 'rank_frame') prog.equipped.rankFrame = item.id;
  if (item.category === 'key_effect') prog.equipped.keyEffect = normalizeKeyEffect(item.id) as KeyEffectId;
  if (item.category === 'keyboard_style') prog.equipped.keyboardStyle = normalizeKeyboardStyle(item.id);
  return cloneProgression(prog);
}

export function getPreviewRankExam(targetTierId: RankTierId | string): RankExamSession {
  const prog = getPreviewProgression();
  const spec = PREVIEW_RANK_TIERS.find(t => t.tierId === targetTierId);
  if (!spec?.exam || (!(prog.nextExam?.eligible && prog.nextExam.targetTierId === targetTierId)
      && !prog.passedExams.some(e => e.targetTierId === targetTierId))) {
    throw new Error('请先达到所需 RP 并依次通过前置段位考试');
  }
  const exam = spec.exam;
  const items: WordbankItem[] = exam.bankIds.map((bankId, idx) => {
    const bank = getPreviewWordbankData(bankId);
    const chosen = bank.items[idx % bank.items.length];
    return JSON.parse(JSON.stringify(chosen)) as WordbankItem;
  });
  return {
    examId: `preview-exam-${spec.tierId}-${Date.now()}`,
    targetTierId: spec.tierId,
    targetTierName: spec.name,
    targetTitle: spec.title,
    minCpm: exam.minCpm,
    minAccuracy: exam.minAccuracy,
    xpReward: exam.xpReward,
    coinReward: exam.coinReward,
    description: exam.description,
    bankIds: [...exam.bankIds],
    bankLabels: exam.bankIds.map(bankLabelFor),
    items
  };
}

export function submitPreviewRankExam(submission: RankExamSubmission): RankExamResult {
  const prog = getOrCreatePreviewProgression();
  const spec = PREVIEW_RANK_TIERS.find((t) => t.tierId === submission.targetTierId && t.exam);
  if (!spec || !spec.exam) {
    throw new Error(`未知段位考核目标：${submission.targetTierId}`);
  }
  const exam = spec.exam;
  if (!(prog.nextExam?.eligible && prog.nextExam.targetTierId === spec.tierId)
      && !prog.passedExams.some(e => e.targetTierId === spec.tierId)) {
    throw new Error('请先达到所需 RP 并依次通过前置段位考试');
  }
  const passed =
    submission.durationMs > 0 && submission.totalKeystrokes > 0 &&
    submission.linesCompleted === exam.bankIds.length &&
    submission.avgCpm >= exam.minCpm &&
    submission.accuracy >= exam.minAccuracy;

  const prevTierId = prog.rank.tierId;
  let xpAwarded = 0;
  let coinsAwarded = 0;

  if (passed) {
    const existing = prog.passedExams.find((e) => e.targetTierId === spec.tierId);
    if (existing) {
      existing.bestCpm = Math.max(existing.bestCpm, submission.avgCpm);
      existing.bestAccuracy = Math.max(existing.bestAccuracy, submission.accuracy);
    } else {
      prog.passedExams.push({
        targetTierId: spec.tierId,
        passedAt: Date.now(),
        bestCpm: submission.avgCpm,
        bestAccuracy: submission.accuracy
      });
      xpAwarded = exam.xpReward;
      coinsAwarded = exam.coinReward;
      prog.totalXp += xpAwarded;
      prog.rank.rp += xpAwarded;
      prog.coins += coinsAwarded;
    }
  }

  const nextProg = cloneProgression(prog);
  const promoted = passed && nextProg.rank.tierId !== prevTierId;

  return {
    passed,
    promoted,
    targetTierId: spec.tierId,
    targetTierName: spec.name,
    targetTitle: spec.title,
    minCpm: exam.minCpm,
    minAccuracy: exam.minAccuracy,
    actualCpm: submission.avgCpm,
    actualAccuracy: submission.accuracy,
    xpAwarded,
    coinsAwarded,
    message: passed
      ? promoted
        ? `恭喜晋升「${spec.name} · ${spec.title}」！获得 +${xpAwarded} XP、+${coinsAwarded} 积分`
        : `已通过「${spec.name}」综合考核！`
      : `暂未达标（要求 ≥ ${Math.round(exam.minCpm)} CPM 且一次准度 ≥ ${(exam.minAccuracy * 100).toFixed(1)}%），再接再厉！`,
    progression: nextProg
  };
}

function getOrCreatePreviewSyncStatus(): SyncStatus {
  if (!previewSyncStatus) {
    const now = Date.now();
    previewSyncStatus = {
      config: {
        enabled: true,
        serverUrl: 'http://127.0.0.1:37890',
        token: 'st_preview_demo_token_9f2a4c',
        deviceId: 'preview-win11-primary',
        deviceName: '公司主力机 · Win11',
        autoSyncOnComplete: true,
        autoSyncOnStartup: true
      },
      state: 'synced',
      pendingOutbox: 0,
      lastSyncAt: now - 120_000,
      lastError: null,
      serverVersion: '0.6.0',
      devices: [
        {
          deviceId: 'preview-win11-primary',
          deviceName: '公司主力机 · Win11',
          platform: 'windows',
          appVersion: '0.6.0',
          lastSeenAt: now - 120_000,
          lastSyncAt: now - 120_000,
          totalEventsPushed: 12_480
        },
        {
          deviceId: 'preview-win11-home',
          deviceName: '家里台式机 · Win11',
          platform: 'windows',
          appVersion: '0.6.0',
          lastSeenAt: now - 7_200_000,
          lastSyncAt: now - 7_200_000,
          totalEventsPushed: 8_340
        }
      ]
    };
  }
  return previewSyncStatus;
}

export function getPreviewSyncStatus(): SyncStatus {
  return JSON.parse(JSON.stringify(getOrCreatePreviewSyncStatus())) as SyncStatus;
}

export function updatePreviewSyncConfig(config: SyncConfig): SyncStatus {
  const status = getOrCreatePreviewSyncStatus();
  status.config = sanitizeSyncConfig(config, status.config);
  status.state = status.config.enabled ? 'synced' : 'disabled';
  return getPreviewSyncStatus();
}

export function testPreviewSyncConnection(serverUrl: string, token: string): SyncTestResult {
  return {
    ok: Boolean(serverUrl.trim()),
    latencyMs: 16,
    serverVersion: '0.6.0',
    devicesCount: 2,
    totalEvents: 20_820,
    authenticated: token.trim().length > 0,
    message: token.trim().length > 0 ? '浏览器预览模拟连接成功（16ms）' : '请先填写 Bearer Token'
  };
}

export function runPreviewSyncNow(): SyncRunResult {
  const status = getOrCreatePreviewSyncStatus();
  status.lastSyncAt = Date.now();
  status.pendingOutbox = 0;
  status.state = status.config.enabled ? 'synced' : 'disabled';
  status.lastError = null;
  return {
    ok: true,
    pushed: 0,
    pulled: 0,
    duplicates: 0,
    progressionMerged: false,
    epochRealigned: false,
    status: getPreviewSyncStatus(),
    message: '预览模式增量同步完成（已与云端保持一致）'
  };
}
