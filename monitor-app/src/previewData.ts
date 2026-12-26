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
import {
  countUnclaimedAchievements,
  countUnclaimedProgression,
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

export function getPreviewSessions(): SessionSummaryRow[] {
  const now = Date.now();
  return [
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
    minRp: 2500,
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
    minRp: 8000,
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
    minRp: 18000,
    colorToken: 'teal',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-common', 'en-tech', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 190,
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
    minRp: 35000,
    colorToken: 'blue',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-tech', 'en-common', 'zh-literature', 'sym-pure', 'punct-zh-en', 'mixed-all'],
      minCpm: 250,
      minAccuracy: 0.945,
      xpReward: 500,
      coinReward: 220,
      description: '日常打字目标（≈50 WPM），覆盖中英技术、诗词与全符号'
    }
  },
  {
    tierId: 'master',
    name: '大师',
    title: '疾风高手',
    minRp: 65000,
    colorToken: 'orange',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-tech', 'en-tech', 'num-pure', 'sym-pure', 'right-shift', 'left-shift', 'zh-literature', 'mixed-all'],
      minCpm: 330,
      minAccuracy: 0.96,
      xpReward: 750,
      coinReward: 320,
      description: '进阶高速精准盲打标准（≈66 WPM），8 题全域高压综合测试'
    }
  },
  {
    tierId: 'grandmaster',
    name: '宗师',
    title: '无影宗师',
    minRp: 115000,
    colorToken: 'orange',
    hasDivisions: true,
    exam: {
      bankIds: ['zh-literature', 'en-tech', 'pinky-symbols', 'num-ladder', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 430,
      minAccuracy: 0.97,
      xpReward: 1200,
      coinReward: 500,
      description: '高手级极速盲打标准（≈86 WPM），8 题高难综合考验'
    }
  },
  {
    tierId: 'challenger',
    name: '王者',
    title: '键道王者',
    minRp: 200000,
    colorToken: 'gold',
    hasDivisions: false,
    exam: {
      bankIds: ['zh-tech', 'en-tech', 'zh-literature', 'en-common', 'num-pure', 'sym-pure', 'right-shift', 'left-shift', 'numbers-symbols', 'mixed-all'],
      minCpm: 560,
      minAccuracy: 0.98,
      xpReward: 2500,
      coinReward: 1000,
      description: '顶尖综合速度目标（≈112 WPM），10 题多词库考核'
    }
  }
];

function bankLabelFor(bankId: string): string {
  return CANONICAL_BANK_CATALOG.find((b) => b.id === bankId)?.name ?? bankId;
}

function recomputePreviewDerived(prog: ProgressionOverview): void {
  const passedMap = new Map(prog.passedExams.map((e) => [e.targetTierId, e]));
  let currentIdx = 0;
  for (let i = 1; i < PREVIEW_RANK_TIERS.length; i += 1) {
    const t = PREVIEW_RANK_TIERS[i];
    if (prog.totalXp >= t.minRp && passedMap.has(t.tierId)) {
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
  if (next) {
    nextTierRp = next.minRp;
    const span = Math.max(1, next.minRp - cur.minRp);
    const blocked = prog.totalXp >= next.minRp && !passedMap.has(next.tierId);
    progress = blocked ? 1 : Math.min(1, Math.max(0, (prog.totalXp - cur.minRp) / span));
    if (cur.hasDivisions) {
      division = blocked || progress >= 2 / 3 ? 'I' : progress >= 1 / 3 ? 'II' : 'III';
    }
  }

  prog.rank = {
    tierId: cur.tierId,
    tierName: cur.name,
    division,
    title: cur.title,
    rp: prog.totalXp,
    nextTierRp,
    progress,
    colorToken: cur.colorToken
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
    const eligible = prog.totalXp >= next.minRp;
    const examSummary: RankExamSummary = {
      targetTierId: next.tierId,
      targetTierName: next.name,
      targetTitle: next.title,
      requiredRp: next.minRp,
      currentRp: prog.totalXp,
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
  prog.unclaimedAchievementCount = countUnclaimedAchievements(prog);
  prog.unclaimedCount = countUnclaimedProgression(prog);
}

function createInitialPreviewProgression(): ProgressionOverview {
  const now = Date.now();
  const prog: ProgressionOverview = {
    totalXp: 36200,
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
      rp: 36200,
      nextTierRp: 35000,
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
        title: '弱项专项突破',
        description: '在「强化弱项」或专项词库完成 3 行训练',
        current: 1,
        target: 3,
        unit: '行',
        xpReward: 85,
        coinReward: 30,
        completed: false,
        claimed: false,
        targetBankId: 'weak-drill'
      }
    ],
    weeklyQuests: [
      {
        id: 'weekly_days',
        claimKey: 'weekly_days:2026-W52',
        scope: 'weekly',
        title: '每周坚持 5 天',
        description: '本周累计至少 5 天保持练习或打卡',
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
        description: '本周累计击键达到 10,000 次',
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
        title: '多词库巡航',
        description: '本周练习至少 4 个不同词库',
        current: 3,
        target: 4,
        unit: '套',
        xpReward: 200,
        coinReward: 80,
        completed: false,
        claimed: false,
        targetBankId: 'mixed-all'
      }
    ],
    milestones: [
      { id: 'ms_keys_1k', claimKey: 'milestone:ms_keys_1k', title: '千键启程', description: '累计击键 1,000 次', current: 48920, target: 1000, unit: '键', xpReward: 80, coinReward: 40, unlocked: true, claimed: true },
      { id: 'ms_keys_10k', claimKey: 'milestone:ms_keys_10k', title: '万键成势', description: '累计击键 10,000 次', current: 48920, target: 10000, unit: '键', xpReward: 180, coinReward: 90, unlocked: true, claimed: true },
      { id: 'ms_keys_25k', claimKey: 'milestone:ms_keys_25k', title: '指尖熟稔', description: '累计击键 25,000 次', current: 48920, target: 25000, unit: '键', xpReward: 260, coinReward: 120, unlocked: true, claimed: false },
      { id: 'ms_keys_50k', claimKey: 'milestone:ms_keys_50k', title: '五万里程', description: '累计击键 50,000 次', current: 48920, target: 50000, unit: '键', xpReward: 380, coinReward: 180, unlocked: false, claimed: false },
      { id: 'ms_keys_100k', claimKey: 'milestone:ms_keys_100k', title: '十万键盘侠', description: '累计击键 100,000 次', current: 48920, target: 100000, unit: '键', xpReward: 600, coinReward: 300, unlocked: false, claimed: false },
      { id: 'ms_streak_7', claimKey: 'milestone:ms_streak_7', title: '七日习惯', description: '最高连续打卡 7 天', current: 21, target: 7, unit: '天', xpReward: 160, coinReward: 80, unlocked: true, claimed: true },
      { id: 'ms_streak_30', claimKey: 'milestone:ms_streak_30', title: '月度铁人', description: '最高连续打卡 30 天', current: 21, target: 30, unit: '天', xpReward: 500, coinReward: 240, unlocked: false, claimed: false },
      { id: 'ms_banks_8', claimKey: 'milestone:ms_banks_8', title: '半数词库', description: '体验 8 套不同词库', current: 11, target: 8, unit: '套', xpReward: 180, coinReward: 80, unlocked: true, claimed: true },
      { id: 'ms_banks_16', claimKey: 'milestone:ms_banks_16', title: '全库大师', description: '体验全部 16 套内置词库', current: 11, target: 16, unit: '套', xpReward: 420, coinReward: 200, unlocked: false, claimed: false },
      { id: 'ms_lines_100', claimKey: 'milestone:ms_lines_100', title: '百行积淀', description: '累计完成 100 行练习', current: 218, target: 100, unit: '行', xpReward: 180, coinReward: 75, unlocked: true, claimed: true },
      { id: 'ms_lines_500', claimKey: 'milestone:ms_lines_500', title: '五百整行', description: '累计完成 500 行练习', current: 218, target: 500, unit: '行', xpReward: 420, coinReward: 180, unlocked: false, claimed: false },
      { id: 'ms_lines_1000', claimKey: 'milestone:ms_lines_1000', title: '千行大成', description: '累计完成 1,000 行练习', current: 218, target: 1000, unit: '行', xpReward: 860, coinReward: 360, unlocked: false, claimed: false },
      { id: 'ms_perfect_25', claimKey: 'milestone:ms_perfect_25', title: '二十五行零误', description: '累计完成 25 行 100% 零失误练习', current: 18, target: 25, unit: '行', xpReward: 460, coinReward: 190, unlocked: false, claimed: false },
      { id: 'ms_streak_14', claimKey: 'milestone:ms_streak_14', title: '十四日持之以恒', description: '最高连续打卡 14 天', current: 21, target: 14, unit: '天', xpReward: 420, coinReward: 175, unlocked: true, claimed: true },
      { id: 'ms_streak_60', claimKey: 'milestone:ms_streak_60', title: '六十日键坛常青', description: '最高连续打卡 60 天', current: 21, target: 60, unit: '天', xpReward: 1600, coinReward: 680, unlocked: false, claimed: false },
      { id: 'ms_banks_24', claimKey: 'milestone:ms_banks_24', title: '二十四库博学者', description: '完成 24 套不同内置或扩展词库', current: 11, target: 24, unit: '套', xpReward: 720, coinReward: 300, unlocked: false, claimed: false }
    ],
    // Exact 46 canonical achievement IDs matching Rust progression.rs & public/icons/achievements/*.svg
    achievements: [
      { id: 'ach_speed_100', claimKey: 'achievement:ach_speed_100', category: 'speed', rarity: 'common', title: '速度起步', description: '单行速度达到 100 CPM', icon: 'gauge', current: 312, target: 100, unlocked: true, claimed: true, xpReward: 60, coinReward: 25 },
      { id: 'ach_speed_180', claimKey: 'achievement:ach_speed_180', category: 'speed', rarity: 'common', title: '行云初现', description: '单行速度达到 180 CPM', icon: 'zap', current: 312, target: 180, unlocked: true, claimed: true, xpReward: 110, coinReward: 45 },
      { id: 'ach_speed_260', claimKey: 'achievement:ach_speed_260', category: 'speed', rarity: 'rare', title: '疾风指影', description: '单行速度达到 260 CPM', icon: 'wind', current: 312, target: 260, unlocked: true, claimed: false, xpReward: 200, coinReward: 80 },
      { id: 'ach_speed_350', claimKey: 'achievement:ach_speed_350', category: 'speed', rarity: 'epic', title: '音速键盘', description: '单行速度达到 350 CPM', icon: 'flame', current: 312, target: 350, unlocked: false, claimed: false, xpReward: 360, coinReward: 150 },
      { id: 'ach_speed_450', claimKey: 'achievement:ach_speed_450', category: 'speed', rarity: 'legendary', title: '无影神手', description: '单行速度达到 450 CPM', icon: 'crown', current: 312, target: 450, unlocked: false, claimed: false, xpReward: 640, coinReward: 280 },
      { id: 'ach_speed_550', claimKey: 'achievement:ach_speed_550', category: 'speed', rarity: 'legendary', title: '破界闪电', description: '单行速度达到 550 CPM', icon: 'zap', current: 312, target: 550, unlocked: false, claimed: false, xpReward: 880, coinReward: 380 },
      { id: 'ach_speed_avg_240', claimKey: 'achievement:ach_speed_avg_240', category: 'speed', rarity: 'epic', title: '巡航高速', description: '累计 ≥ 20 行且生涯均速 ≥ 240 CPM', icon: 'plane', current: 224, target: 240, unlocked: false, claimed: false, xpReward: 420, coinReward: 180 },
      { id: 'ach_acc_perfect_1', claimKey: 'achievement:ach_acc_perfect_1', category: 'accuracy', rarity: 'common', title: '零失误起手', description: '完成 1 行 100% 一次准确率练习', icon: 'target', current: 18, target: 1, unlocked: true, claimed: true, xpReward: 70, coinReward: 30 },
      { id: 'ach_acc_98_5', claimKey: 'achievement:ach_acc_98_5', category: 'accuracy', rarity: 'common', title: '精准控键', description: '累计完成 5 行准确率 ≥ 98% 的练习', icon: 'check-circle', current: 14, target: 5, unlocked: true, claimed: true, xpReward: 120, coinReward: 50 },
      { id: 'ach_acc_98_20', claimKey: 'achievement:ach_acc_98_20', category: 'accuracy', rarity: 'rare', title: '稳定输出', description: '累计完成 20 行准确率 ≥ 98% 的练习', icon: 'crosshair', current: 14, target: 20, unlocked: false, claimed: false, xpReward: 240, coinReward: 95 },
      { id: 'ach_acc_career_95', claimKey: 'achievement:ach_acc_career_95', category: 'accuracy', rarity: 'epic', title: '精密仪轨', description: '累计完成 ≥ 20 行且生涯一次准确率 ≥ 95%', icon: 'shield-check', current: 96, target: 95, unlocked: true, claimed: true, xpReward: 340, coinReward: 140 },
      { id: 'ach_acc_streak_5', claimKey: 'achievement:ach_acc_streak_5', category: 'accuracy', rarity: 'legendary', title: '连贯零误', description: '连续 5 行达成 100% 零失误冲刺', icon: 'sparkles', current: 3, target: 5, unlocked: false, claimed: false, xpReward: 520, coinReward: 220 },
      { id: 'ach_acc_perfect_10', claimKey: 'achievement:ach_acc_perfect_10', category: 'accuracy', rarity: 'rare', title: '十次完美', description: '累计完成 10 行 100% 零失误练习', icon: 'star', current: 10, target: 10, unlocked: true, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_acc_perfect_50', claimKey: 'achievement:ach_acc_perfect_50', category: 'accuracy', rarity: 'epic', title: '五十行无瑕', description: '累计完成 50 行 100% 零失误练习', icon: 'medal', current: 18, target: 50, unlocked: false, claimed: false, xpReward: 480, coinReward: 210 },
      { id: 'ach_acc_streak_10', claimKey: 'achievement:ach_acc_streak_10', category: 'accuracy', rarity: 'legendary', title: '十连零误神迹', description: '连续 10 行达成 100% 零失误冲刺', icon: 'sparkles', current: 3, target: 10, unlocked: false, claimed: false, xpReward: 850, coinReward: 360 },
      { id: 'ach_streak_first', claimKey: 'achievement:ach_streak_first', category: 'streak', rarity: 'common', title: '初次打卡', description: '完成你的第一次每日签到打卡', icon: 'calendar-check', current: 14, target: 1, unlocked: true, claimed: true, xpReward: 50, coinReward: 20 },
      { id: 'ach_streak_3', claimKey: 'achievement:ach_streak_3', category: 'streak', rarity: 'common', title: '三日成习', description: '历史最长连续练习达到 3 天', icon: 'flame', current: 21, target: 3, unlocked: true, claimed: true, xpReward: 90, coinReward: 35 },
      { id: 'ach_streak_7', claimKey: 'achievement:ach_streak_7', category: 'streak', rarity: 'rare', title: '七日自律', description: '历史最长连续练习达到 7 天', icon: 'award', current: 21, target: 7, unlocked: true, claimed: true, xpReward: 180, coinReward: 75 },
      { id: 'ach_streak_14', claimKey: 'achievement:ach_streak_14', category: 'streak', rarity: 'epic', title: '双周恒心', description: '历史最长连续练习达到 14 天', icon: 'medal', current: 21, target: 14, unlocked: true, claimed: true, xpReward: 340, coinReward: 140 },
      { id: 'ach_streak_30', claimKey: 'achievement:ach_streak_30', category: 'streak', rarity: 'legendary', title: '月度常青', description: '历史最长连续练习达到 30 天', icon: 'trophy', current: 21, target: 30, unlocked: false, claimed: false, xpReward: 680, coinReward: 300 },
      { id: 'ach_streak_60', claimKey: 'achievement:ach_streak_60', category: 'streak', rarity: 'legendary', title: '两月如一日', description: '历史最长连续练习达到 60 天', icon: 'trophy', current: 21, target: 60, unlocked: false, claimed: false, xpReward: 1100, coinReward: 480 },
      { id: 'ach_daily_3000', claimKey: 'achievement:ach_daily_3000', category: 'streak', rarity: 'rare', title: '单日三千键', description: '单日累计击键达到 3,000 次', icon: 'keyboard', current: 3420, target: 3000, unlocked: true, claimed: true, xpReward: 220, coinReward: 90 },
      { id: 'ach_daily_5000', claimKey: 'achievement:ach_daily_5000', category: 'streak', rarity: 'epic', title: '单日五千键', description: '单日累计击键达到 5,000 次', icon: 'battery', current: 3420, target: 5000, unlocked: false, claimed: false, xpReward: 360, coinReward: 150 },
      { id: 'ach_daily_10000', claimKey: 'achievement:ach_daily_10000', category: 'streak', rarity: 'legendary', title: '单日万键狂潮', description: '单日累计击键达到 10,000 次', icon: 'flame', current: 3420, target: 10000, unlocked: false, claimed: false, xpReward: 720, coinReward: 320 },
      { id: 'ach_finger_pinky', claimKey: 'achievement:ach_finger_pinky', category: 'finger', rarity: 'rare', title: '右小指征服者', description: '在「右小指符号」完成 5 行且准确率 ≥ 92%', icon: 'hand', current: 4, target: 5, unlocked: false, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_lshift', claimKey: 'achievement:ach_finger_lshift', category: 'finger', rarity: 'rare', title: '左 Shift 掌控', description: '在「左 Shift」完成 5 行且准确率 ≥ 92%', icon: 'arrow-up-circle', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_rshift', claimKey: 'achievement:ach_finger_rshift', category: 'finger', rarity: 'rare', title: '右 Shift 掌控', description: '在「右 Shift」完成 5 行且准确率 ≥ 92%', icon: 'arrow-up-circle', current: 3, target: 5, unlocked: false, claimed: false, xpReward: 180, coinReward: 75 },
      { id: 'ach_finger_num', claimKey: 'achievement:ach_finger_num', category: 'finger', rarity: 'rare', title: '顶排盲打大师', description: '在「纯数字」完成 5 行且准确率 ≥ 94%', icon: 'hash', current: 5, target: 5, unlocked: true, claimed: true, xpReward: 190, coinReward: 80 },
      { id: 'ach_finger_all9', claimKey: 'achievement:ach_finger_all9', category: 'finger', rarity: 'epic', title: '全指觉醒', description: '全部 9 根主击键手指均累计 ≥ 50 次敲击', icon: 'fingerprint', current: 9, target: 9, unlocked: true, claimed: true, xpReward: 280, coinReward: 120 },
      { id: 'ach_finger_sym_pure', claimKey: 'achievement:ach_finger_sym_pure', category: 'finger', rarity: 'rare', title: '符号盲打达人', description: '在「纯符号」完成 5 行且准确率 ≥ 92%', icon: 'puzzle', current: 3, target: 5, unlocked: false, claimed: false, xpReward: 190, coinReward: 80 },
      { id: 'ach_finger_all9_500', claimKey: 'achievement:ach_finger_all9_500', category: 'finger', rarity: 'legendary', title: '十指均臻化境', description: '全部 9 根主击键手指均累计 ≥ 500 次敲击', icon: 'keyboard', current: 6, target: 9, unlocked: false, claimed: false, xpReward: 580, coinReward: 240 },
      { id: 'ach_bank_4', claimKey: 'achievement:ach_bank_4', category: 'wordbank', rarity: 'common', title: '词库初探', description: '完成 4 套不同内置词库', icon: 'book-open', current: 11, target: 4, unlocked: true, claimed: true, xpReward: 80, coinReward: 30 },
      { id: 'ach_bank_8', claimKey: 'achievement:ach_bank_8', category: 'wordbank', rarity: 'rare', title: '博闻强识', description: '完成 8 套不同内置词库', icon: 'layers', current: 11, target: 8, unlocked: true, claimed: true, xpReward: 180, coinReward: 75 },
      { id: 'ach_bank_12', claimKey: 'achievement:ach_bank_12', category: 'wordbank', rarity: 'epic', title: '全能键客', description: '完成 12 套不同内置词库', icon: 'compass', current: 11, target: 12, unlocked: false, claimed: false, xpReward: 320, coinReward: 130 },
      { id: 'ach_bank_16', claimKey: 'achievement:ach_bank_16', category: 'wordbank', rarity: 'legendary', title: '词库大满贯', description: '16 套内置词库全部通关', icon: 'gem', current: 11, target: 16, unlocked: false, claimed: false, xpReward: 600, coinReward: 260 },
      { id: 'ach_bank_bilingual', claimKey: 'achievement:ach_bank_bilingual', category: 'wordbank', rarity: 'rare', title: '中英双修', description: '中文类与英文类词库各完成至少 10 行', icon: 'languages', current: 20, target: 20, unlocked: true, claimed: true, xpReward: 200, coinReward: 85 },
      { id: 'ach_bank_poetry', claimKey: 'achievement:ach_bank_poetry', category: 'wordbank', rarity: 'rare', title: '诗韵指尖', description: '在诗词成语类词库累计完成 10 行', icon: 'scroll', current: 6, target: 10, unlocked: false, claimed: false, xpReward: 200, coinReward: 85 },
      { id: 'ach_bank_dev', claimKey: 'achievement:ach_bank_dev', category: 'wordbank', rarity: 'rare', title: '码上生花', description: '在代码/技术类词库累计完成 15 行', icon: 'wrench', current: 11, target: 15, unlocked: false, claimed: false, xpReward: 220, coinReward: 90 },
      { id: 'ach_bank_benchmark', claimKey: 'achievement:ach_bank_benchmark', category: 'wordbank', rarity: 'epic', title: '全能体检官', description: '在「全面测试」中完成至少 20 题', icon: 'bar-chart', current: 0, target: 20, unlocked: false, claimed: false, xpReward: 260, coinReward: 110 },
      { id: 'ach_bank_24', claimKey: 'achievement:ach_bank_24', category: 'wordbank', rarity: 'legendary', title: '词海漫游者', description: '体验 24 套不同词库（含 12 万词扩展词池）', icon: 'map', current: 11, target: 24, unlocked: false, claimed: false, xpReward: 660, coinReward: 280 },
      { id: 'ach_spec_night_owl', claimKey: 'achievement:ach_spec_night_owl', category: 'hidden', rarity: 'rare', title: '深夜敲击者', description: '在 23:00–04:59 深夜时段完成至少 1 行练习', icon: 'moon', current: 1, target: 1, unlocked: true, claimed: false, xpReward: 150, coinReward: 65 },
      { id: 'ach_spec_early_bird', claimKey: 'achievement:ach_spec_early_bird', category: 'hidden', rarity: 'rare', title: '晨间唤醒者', description: '在 05:00–07:59 清晨时段完成至少 1 行练习', icon: 'sunrise', current: 0, target: 1, unlocked: false, claimed: false, xpReward: 150, coinReward: 65 },
      { id: 'ach_spec_double_goal', claimKey: 'achievement:ach_spec_double_goal', category: 'hidden', rarity: 'epic', title: '双倍超额', description: '单日击键达到每日目标的 200%', icon: 'rocket', current: 3420, target: 3000, unlocked: true, claimed: true, xpReward: 280, coinReward: 120 },
      { id: 'ach_spec_dual_end', claimKey: 'achievement:ach_spec_dual_end', category: 'hidden', rarity: 'epic', title: '双端联动', description: '同时在 VS Code 插件与桌面端 Studio 完成练习', icon: 'link', current: 2, target: 2, unlocked: true, claimed: true, xpReward: 300, coinReward: 130 },
      { id: 'ach_spec_weekend_warrior', claimKey: 'achievement:ach_spec_weekend_warrior', category: 'hidden', rarity: 'rare', title: '周末不停键', description: '在周六或周日累计完成至少 20 行练习', icon: 'gamepad', current: 12, target: 20, unlocked: false, claimed: false, xpReward: 240, coinReward: 100 },
      { id: 'ach_spec_collector', claimKey: 'achievement:ach_spec_collector', category: 'hidden', rarity: 'epic', title: '典藏鉴赏家', description: '在键力商店累计解锁 6 件外观或特效', icon: 'gift', current: 0, target: 6, unlocked: false, claimed: false, xpReward: 380, coinReward: 160 }
    ],
    rewards: [
      // 9 persistent keystroke effects
      { id: 'none', category: 'key_effect', name: '极简纯净', description: '零粒子干扰，专注纯机械触底手感', costCoins: 0, unlocked: true, equipped: true, previewToken: 'none' },
      { id: 'aqua_ripple', category: 'key_effect', name: '清泉水波纹', description: '三重青碧水纹柔润扩散，轻盈清澈', costCoins: 220, unlocked: false, equipped: false, previewToken: 'aqua_ripple' },
      { id: 'spark_firework', category: 'key_effect', name: '余烬烟花', description: '暖金炽橙火花四溅拖尾，微光绽放', costCoins: 260, unlocked: false, equipped: false, previewToken: 'spark_firework' },
      { id: 'plasma_ring', category: 'key_effect', name: '霓虹冲击波', description: '双色高能震波环叠加六芒星芒闪烁', costCoins: 340, unlocked: false, equipped: false, previewToken: 'plasma_ring' },
      { id: 'sakura_petals', category: 'key_effect', name: '落樱微风', description: '柔粉樱瓣摇曳翻转飘散，温润诗意', costCoins: 380, unlocked: false, equipped: false, previewToken: 'sakura_petals' },
      { id: 'cyber_matrix', category: 'key_effect', name: '代码光粒', description: '青翠光束与微矩阵方块垂直升腾', costCoins: 420, unlocked: false, equipped: false, previewToken: 'cyber_matrix' },
      { id: 'starlight_burst', category: 'key_effect', name: '星河碎屑', description: '金蓝微星与流光闪烁散落，静谧绚烂', costCoins: 460, unlocked: false, equipped: false, previewToken: 'starlight_burst' },
      { id: 'ink_splash', category: 'key_effect', name: '水墨晕染', description: '东方淡墨宣纸涟漪与飞墨水滴扩散', costCoins: 480, unlocked: false, equipped: false, previewToken: 'ink_splash' },
      { id: 'lightning_arc', category: 'key_effect', name: '紫电雷弧', description: '锐利紫青折线电弧瞬时划过键帽', costCoins: 560, unlocked: false, equipped: false, previewToken: 'lightning_arc' },
      // 7 3D hand materials
      { id: 'frost', category: 'hand_material', name: '默认霜白', description: '默认 3D 磨砂半透玻璃手部材质', costCoins: 0, unlocked: true, equipped: true, previewToken: 'frost' },
      { id: 'aurora', category: 'hand_material', name: '极光青璃', description: '清澈青绿冷光半透晶璃着色器', costCoins: 240, unlocked: false, equipped: false, previewToken: 'aurora' },
      { id: 'ember', category: 'hand_material', name: '熔岩炽橙', description: '暖橘烟熏玻璃与余烬边缘高光', costCoins: 360, unlocked: false, equipped: false, previewToken: 'ember' },
      { id: 'obsidian_gold', category: 'hand_material', name: '曜石流金', description: '黑曜石质感配合香槟金菲涅尔边光', costCoins: 520, unlocked: false, equipped: false, previewToken: 'obsidian_gold' },
      { id: 'jade_glass', category: 'hand_material', name: '温润翡翠', description: '清透玉质翠绿半透玻璃与柔润白边高光', costCoins: 320, unlocked: false, equipped: false, previewToken: 'jade_glass' },
      { id: 'rose_quartz', category: 'hand_material', name: '绯樱粉晶', description: '浪漫玫瑰晶石质感与珠光樱粉菲涅尔边', costCoins: 400, unlocked: false, equipped: false, previewToken: 'rose_quartz' },
      { id: 'cobalt_neon', category: 'hand_material', name: '钴蓝全息', description: '深海电光蓝全息镀膜与冰青锐利轮廓', costCoins: 580, unlocked: false, equipped: false, previewToken: 'cobalt_neon' },
      // 7 desk themes
      { id: 'porcelain', category: 'desk_theme', name: '默认日光瓷白', description: '默认纯净机械工作室桌垫质感', costCoins: 0, unlocked: true, equipped: true, previewToken: 'porcelain' },
      { id: 'matcha', category: 'desk_theme', name: '静谧抹茶', description: '低饱和青岚点阵与温润键帽氛围', costCoins: 200, unlocked: false, equipped: false, previewToken: 'matcha' },
      { id: 'graphite', category: 'desk_theme', name: '极简石墨', description: '冷静建筑感工业灰点阵台面', costCoins: 280, unlocked: false, equipped: false, previewToken: 'graphite' },
      { id: 'sunset', category: 'desk_theme', name: '暖阳余烬', description: '浅暖霞光与琥珀微光渐变台面', costCoins: 420, unlocked: false, equipped: false, previewToken: 'sunset' },
      { id: 'lavender', category: 'desk_theme', name: '暮霭薰衣草', description: '淡雅雾紫柔光工作台，柔和放松', costCoins: 260, unlocked: false, equipped: false, previewToken: 'lavender' },
      { id: 'ocean', category: 'desk_theme', name: '深海蔚蓝', description: '冷静湖蓝点阵与清冽海洋气息台面', costCoins: 340, unlocked: false, equipped: false, previewToken: 'ocean' },
      { id: 'sakura', category: 'desk_theme', name: '绯樱雾粉', description: '柔和樱霞暖粉点阵台面，搭配落樱特效绝配', costCoins: 380, unlocked: false, equipped: false, previewToken: 'sakura' },
      // 8 sound packs
      { id: 'thock', category: 'sound_pack', name: '沉闷闷响', description: '低频厚重客制化闷音轴体', costCoins: 0, unlocked: true, equipped: true, previewToken: 'thock' },
      { id: 'click', category: 'sound_pack', name: '清脆青轴', description: '明亮干脆金属发声片咔哒声', costCoins: 0, unlocked: true, equipped: false, previewToken: 'click' },
      { id: 'soft', category: 'sound_pack', name: '轻柔静音', description: '低噪办公环境阻尼静音轴体', costCoins: 0, unlocked: true, equipped: false, previewToken: 'soft' },
      { id: 'marble', category: 'sound_pack', name: '麻将音 HiFi', description: '清澈润耳石子感麻将音调校', costCoins: 300, unlocked: false, equipped: false, previewToken: 'marble' },
      { id: 'tactile', category: 'sound_pack', name: '提前段落茶轴', description: '双段微震触感与温润触底声', costCoins: 320, unlocked: false, equipped: false, previewToken: 'tactile' },
      { id: 'typewriter', category: 'sound_pack', name: '复古打字机', description: '清亮金属敲击与清脆纸辊回响感', costCoins: 280, unlocked: false, equipped: false, previewToken: 'typewriter' },
      { id: 'creamy', category: 'sound_pack', name: '糯米麻薯轴', description: '温润绵密线性闷音，顺滑饱满无杂音', costCoins: 360, unlocked: false, equipped: false, previewToken: 'creamy' },
      { id: 'crystal', category: 'sound_pack', name: '冰晶微光轴', description: '晶莹剔透高频泛音与清冽短促触底声', costCoins: 400, unlocked: false, equipped: false, previewToken: 'crystal' },
      // 6 rank frames
      { id: 'default', category: 'rank_frame', name: '标准段位徽章', description: '经典多切面金属盾形徽章', costCoins: 0, unlocked: true, equipped: true, previewToken: 'default' },
      { id: 'ember_ring', category: 'rank_frame', name: '余烬光环', description: '暖橙鎏光描边与呼吸微光', costCoins: 260, unlocked: false, equipped: false, previewToken: 'ember_ring' },
      { id: 'teal_prism', category: 'rank_frame', name: '青棱晶体', description: '冷青精密棱镜折射边框', costCoins: 380, unlocked: false, equipped: false, previewToken: 'teal_prism' },
      { id: 'obsidian_crown', category: 'rank_frame', name: '宗师鎏金冠', description: '顶阶黑曜金纹高光徽章框', costCoins: 680, unlocked: false, equipped: false, previewToken: 'obsidian_crown' },
      { id: 'frost_halo', category: 'rank_frame', name: '冰霜圣环', description: '双层晶蓝雪光圆环，冷静优雅', costCoins: 320, unlocked: false, equipped: false, previewToken: 'frost_halo' },
      { id: 'phoenix_wings', category: 'rank_frame', name: '赤凰羽翼', description: '绯金双翼环绕段位纹章，王者风范', costCoins: 780, unlocked: false, equipped: false, previewToken: 'phoenix_wings' },
      // 2 consumables
      { id: 'streak_shield', category: 'consumable', name: '连胜保护卡 +1', description: '断签日自动触发，守护连续打卡天数', costCoins: 180, unlocked: true, equipped: false, repeatable: true, previewToken: 'streak_shield' },
      { id: 'streak_shield_bundle', category: 'consumable', name: '连胜保护卡 ×3 礼盒', description: '一次补充 3 张连胜保护卡，立省 60 积分', costCoins: 480, unlocked: true, equipped: false, repeatable: true, previewToken: 'streak_shield_bundle' }
    ],
    equipped: {
      handMaterial: 'frost',
      deskTheme: 'porcelain',
      soundPack: 'thock',
      rankFrame: 'default',
      keyEffect: 'none'
    },
    unclaimedQuestCount: 0,
    unclaimedMilestoneCount: 0,
    unclaimedAchievementCount: 0
  };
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
      prog.totalXp += found.xpReward;
      prog.rank.rp += found.xpReward;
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

export function purchasePreviewRewardItem(itemId: string): ProgressionOverview {
  const prog = getOrCreatePreviewProgression();
  const item = prog.rewards.find((r) => r.id === itemId);
  if (!item) {
    throw new Error('未找到该奖励物品');
  }
  if (!item.repeatable && item.unlocked) {
    return cloneProgression(prog);
  }
  if (prog.coins < item.costCoins) {
    throw new Error(`键力积分不足（需要 ${item.costCoins}，当前 ${prog.coins}）`);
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
    status: getPreviewSyncStatus(),
    message: '预览模式增量同步完成（已与云端保持一致）'
  };
}
