import type {
  ClaimResult,
  DailyPoint,
  FingerKeyStats,
  OverviewStats,
  ProgressionOverview,
  PromptToken,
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
import { countUnclaimedProgression, sanitizeSyncConfig } from './utils/dashboard';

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
      { key: "'", count: 320, errorCount: 28, errorRate: 0.0875, firstTryRate: 0.9125, avgLatencyMs: 312, finger: '右5' },
      { key: '[', count: 280, errorCount: 21, errorRate: 0.075, firstTryRate: 0.925, avgLatencyMs: 288, finger: '右5' },
      { key: '=', count: 260, errorCount: 16, errorRate: 0.0615, firstTryRate: 0.9385, avgLatencyMs: 274, finger: '右5' },
      { key: '0', count: 290, errorCount: 14, errorRate: 0.048, firstTryRate: 0.952, avgLatencyMs: 245, finger: '右5' },
      { key: 'a', count: 980, errorCount: 12, errorRate: 0.012, firstTryRate: 0.988, avgLatencyMs: 134, finger: '左1' },
      { key: 's', count: 1040, errorCount: 10, errorRate: 0.0096, firstTryRate: 0.9904, avgLatencyMs: 128, finger: '左2' },
      { key: 'd', count: 1120, errorCount: 8, errorRate: 0.007, firstTryRate: 0.993, avgLatencyMs: 122, finger: '左3' },
      { key: 'f', count: 1180, errorCount: 0, errorRate: 0, firstTryRate: 1, avgLatencyMs: 114, finger: '左4' },
      { key: 'j', count: 1210, errorCount: 0, errorRate: 0, firstTryRate: 1, avgLatencyMs: 118, finger: '右2' },
      { key: 'k', count: 1060, errorCount: 9, errorRate: 0.0085, firstTryRate: 0.9915, avgLatencyMs: 126, finger: '右3' },
      { key: 'l', count: 920, errorCount: 14, errorRate: 0.015, firstTryRate: 0.985, avgLatencyMs: 142, finger: '右4' },
      { key: ' ', count: 2940, errorCount: 22, errorRate: 0.0075, firstTryRate: 0.9925, avgLatencyMs: 118, finger: '右1' }
    ],
    fingers: PREVIEW_FINGERS.map((f) => ({
      code: f.code,
      name: f.name,
      count: f.count,
      errorCount: f.err,
      errorRate: f.count > 0 ? f.err / f.count : 0,
      avgLatencyMs: f.lat
    })),
    shiftCombos: [
      { shiftFinger: '左1', count: 420, errorCount: 24, possibleShiftMissCount: 15 },
      { shiftFinger: '右5', count: 380, errorCount: 28, possibleShiftMissCount: 19 }
    ],
    bigrams: [
      { pair: "p'", count: 62, errorCount: 9, errorRate: 0.145, avgLatencyMs: 326, sameFinger: true },
      { pair: '[]', count: 84, errorCount: 10, errorRate: 0.119, avgLatencyMs: 294, sameFinger: true },
      { pair: 'de', count: 240, errorCount: 11, errorRate: 0.046, avgLatencyMs: 224, sameFinger: true }
    ]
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
      linesCount: 8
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
      linesCount: 6
    }
  ];
}

// Interactive stateful browser-preview progression & sync stores so Playwright & dev testing
// exercise full check-in, quest claiming, reward vault unlock/equip, and cloud sync flows.
let previewProgression: ProgressionOverview | null = null;
let previewSyncStatus: SyncStatus | null = null;

function createInitialPreviewProgression(): ProgressionOverview {
  const prog: ProgressionOverview = {
    totalXp: 2450,
    level: 12,
    levelXp: 350,
    levelNextXp: 500,
    coins: 960,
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
      division: 'II',
      title: '铂金盲打',
      rp: 2450,
      nextTierRp: 3000,
      progress: 0.78,
      colorToken: 'teal'
    },
    rankLadder: [
      { tierId: 'bronze', name: '青铜', title: '青铜键手', minRp: 0, unlocked: true, current: false },
      { tierId: 'silver', name: '白银', title: '白银律动', minRp: 400, unlocked: true, current: false },
      { tierId: 'gold', name: '黄金', title: '黄金指法', minRp: 1100, unlocked: true, current: false },
      { tierId: 'platinum', name: '铂金', title: '铂金盲打', minRp: 2000, unlocked: true, current: true },
      { tierId: 'diamond', name: '钻石', title: '钻石行云', minRp: 3400, unlocked: false, current: false },
      { tierId: 'master', name: '大师', title: '大师飞指', minRp: 5500, unlocked: false, current: false },
      { tierId: 'grandmaster', name: '宗师', title: '宗师无影', minRp: 8500, unlocked: false, current: false }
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
      { id: 'ms_1k', claimKey: 'milestone:ms_1k', title: '千键启程', description: '累计击键 1,000 次', current: 48920, target: 1000, unit: '键', xpReward: 80, coinReward: 40, unlocked: true, claimed: true },
      { id: 'ms_10k', claimKey: 'milestone:ms_10k', title: '万键成势', description: '累计击键 10,000 次', current: 48920, target: 10000, unit: '键', xpReward: 180, coinReward: 90, unlocked: true, claimed: true },
      { id: 'ms_25k', claimKey: 'milestone:ms_25k', title: '指尖熟稔', description: '累计击键 25,000 次', current: 48920, target: 25000, unit: '键', xpReward: 260, coinReward: 120, unlocked: true, claimed: false },
      { id: 'ms_50k', claimKey: 'milestone:ms_50k', title: '五万里程', description: '累计击键 50,000 次', current: 48920, target: 50000, unit: '键', xpReward: 380, coinReward: 180, unlocked: false, claimed: false },
      { id: 'ms_100k', claimKey: 'milestone:ms_100k', title: '十万键盘侠', description: '累计击键 100,000 次', current: 48920, target: 100000, unit: '键', xpReward: 600, coinReward: 300, unlocked: false, claimed: false },
      { id: 'ms_streak7', claimKey: 'milestone:ms_streak7', title: '七日习惯', description: '最高连续打卡 7 天', current: 21, target: 7, unit: '天', xpReward: 160, coinReward: 80, unlocked: true, claimed: true },
      { id: 'ms_streak30', claimKey: 'milestone:ms_streak30', title: '月度铁人', description: '最高连续打卡 30 天', current: 21, target: 30, unit: '天', xpReward: 500, coinReward: 240, unlocked: false, claimed: false },
      { id: 'ms_banks8', claimKey: 'milestone:ms_banks8', title: '半数词库', description: '体验 8 套不同词库', current: 11, target: 8, unit: '套', xpReward: 180, coinReward: 80, unlocked: true, claimed: true },
      { id: 'ms_banks16', claimKey: 'milestone:ms_banks16', title: '全库大师', description: '体验全部 16 套内置词库', current: 11, target: 16, unit: '套', xpReward: 420, coinReward: 200, unlocked: false, claimed: false },
      { id: 'ms_lines500', claimKey: 'milestone:ms_lines500', title: '五百整行', description: '累计完成 500 行练习', current: 218, target: 500, unit: '行', xpReward: 320, coinReward: 150, unlocked: false, claimed: false }
    ],
    achievements: [
      { id: 'spd_200', claimKey: 'ach:spd_200', category: 'speed', rarity: 'common', title: '初入快轨', description: '单行速度达到 200 CPM', icon: 'zap', current: 312, target: 200, unlocked: true, claimed: true, xpReward: 80, coinReward: 30 },
      { id: 'spd_300', claimKey: 'ach:spd_300', category: 'speed', rarity: 'rare', title: '疾风律动', description: '单行速度达到 300 CPM', icon: 'zap', current: 312, target: 300, unlocked: true, claimed: false, xpReward: 180, coinReward: 70 },
      { id: 'spd_400', claimKey: 'ach:spd_400', category: 'speed', rarity: 'epic', title: '音速盲打', description: '单行速度达到 400 CPM', icon: 'flame', current: 312, target: 400, unlocked: false, claimed: false, xpReward: 320, coinReward: 140 },
      { id: 'acc_98', claimKey: 'ach:acc_98', category: 'accuracy', rarity: 'rare', title: '手术刀精度', description: '完成 10 行一次准确率 ≥ 98%', icon: 'target', current: 14, target: 10, unlocked: true, claimed: true, xpReward: 160, coinReward: 65 },
      { id: 'acc_perfect', claimKey: 'ach:acc_perfect', category: 'accuracy', rarity: 'legendary', title: '完美无瑕', description: '累计完成 30 行 100% 零错整行', icon: 'crown', current: 18, target: 30, unlocked: false, claimed: false, xpReward: 500, coinReward: 240 },
      { id: 'str_7', claimKey: 'ach:str_7', category: 'streak', rarity: 'common', title: '日常基石', description: '连续打卡 7 天以上', icon: 'calendar', current: 14, target: 7, unlocked: true, claimed: true, xpReward: 100, coinReward: 40 },
      { id: 'str_30', claimKey: 'ach:str_30', category: 'streak', rarity: 'epic', title: '月度自律', description: '连续打卡 30 天', icon: 'flame', current: 14, target: 30, unlocked: false, claimed: false, xpReward: 360, coinReward: 160 },
      { id: 'fng_pinky', claimKey: 'ach:fng_pinky', category: 'finger', rarity: 'rare', title: '右小指驯服者', description: '右小指累计 1,000 键且准确率 ≥ 94%', icon: 'hand', current: 91, target: 94, unlocked: false, claimed: false, xpReward: 200, coinReward: 85 },
      { id: 'wb_all', claimKey: 'ach:wb_all', category: 'wordbank', rarity: 'epic', title: '词库探索家', description: '解锁练习 16 套内置词库', icon: 'book', current: 11, target: 16, unlocked: false, claimed: false, xpReward: 300, coinReward: 130 },
      { id: 'hid_night', claimKey: 'ach:hid_night', category: 'hidden', rarity: 'legendary', title: '深夜敲击者', description: '在 23:00–04:59 完成至少 1 次练习', icon: 'moon', current: 1, target: 1, unlocked: true, claimed: false, xpReward: 180, coinReward: 90 },
      { id: 'hid_dual', claimKey: 'ach:hid_dual', category: 'hidden', rarity: 'rare', title: '双端联动', description: '同时拥有桌面练习与 VS Code 练习记录', icon: 'sparkles', current: 2, target: 2, unlocked: true, claimed: true, xpReward: 150, coinReward: 60 }
    ],
    rewards: [
      { id: 'frost', category: 'hand_material', name: '霜白琉璃', description: '默认 3D 磨砂半透玻璃手部材质', costCoins: 0, unlocked: true, equipped: true },
      { id: 'aurora', category: 'hand_material', name: '极光青璃', description: '清澈青绿冷光半透晶璃着色器', costCoins: 240, unlocked: false, equipped: false },
      { id: 'ember', category: 'hand_material', name: '熔岩炽橙', description: '暖橘烟熏玻璃与余烬边缘高光', costCoins: 360, unlocked: false, equipped: false },
      { id: 'obsidian_gold', category: 'hand_material', name: '曜石流金', description: '黑曜石质感配合香槟金菲涅尔边光', costCoins: 520, unlocked: false, equipped: false },
      { id: 'porcelain', category: 'desk_theme', name: '日光瓷白', description: '默认纯净机械工作室桌垫质感', costCoins: 0, unlocked: true, equipped: true },
      { id: 'matcha', category: 'desk_theme', name: '静谧抹茶', description: '低饱和青岚点阵与温润键帽氛围', costCoins: 200, unlocked: false, equipped: false },
      { id: 'graphite', category: 'desk_theme', name: '极简石墨', description: '冷静建筑感工业灰点阵台面', costCoins: 280, unlocked: false, equipped: false },
      { id: 'sunset', category: 'desk_theme', name: '暖阳余烬', description: '浅暖霞光与琥珀微光渐变台面', costCoins: 420, unlocked: false, equipped: false },
      { id: 'thock', category: 'sound_pack', name: '沉闷闷响', description: '低频厚重客制化闷音轴体', costCoins: 0, unlocked: true, equipped: true },
      { id: 'click', category: 'sound_pack', name: '清脆青轴', description: '明亮干脆金属发声片咔哒声', costCoins: 0, unlocked: true, equipped: false },
      { id: 'soft', category: 'sound_pack', name: '轻柔静音', description: '低噪办公环境阻尼静音轴体', costCoins: 0, unlocked: true, equipped: false },
      { id: 'marble', category: 'sound_pack', name: '麻将音 HiFi', description: '清澈润耳石子感麻将音调校', costCoins: 300, unlocked: false, equipped: false },
      { id: 'tactile', category: 'sound_pack', name: '提前段落茶轴', description: '双段微震触感与温润触底声', costCoins: 320, unlocked: false, equipped: false },
      { id: 'default', category: 'rank_frame', name: '标准段位徽章', description: '经典多切面金属盾形徽章', costCoins: 0, unlocked: true, equipped: true },
      { id: 'ember_ring', category: 'rank_frame', name: '余烬光环', description: '暖橙鎏光描边与呼吸微光', costCoins: 260, unlocked: false, equipped: false },
      { id: 'teal_prism', category: 'rank_frame', name: '青棱晶体', description: '冷青精密棱镜折射边框', costCoins: 380, unlocked: false, equipped: false },
      { id: 'obsidian_crown', category: 'rank_frame', name: '宗师鎏金冠', description: '顶阶黑曜金纹高光徽章框', costCoins: 680, unlocked: false, equipped: false },
      { id: 'streak_shield', category: 'consumable', name: '连胜保护卡 +1', description: '断签日自动触发，守护连续打卡天数', costCoins: 180, unlocked: true, equipped: false, repeatable: true }
    ],
    equipped: {
      handMaterial: 'frost',
      deskTheme: 'porcelain',
      soundPack: 'thock',
      rankFrame: 'default'
    }
  };
  prog.unclaimedCount = countUnclaimedProgression(prog);
  return prog;
}

function getOrCreatePreviewProgression(): ProgressionOverview {
  if (!previewProgression) {
    previewProgression = createInitialPreviewProgression();
  }
  return previewProgression;
}

function cloneProgression(prog: ProgressionOverview): ProgressionOverview {
  prog.unclaimedCount = countUnclaimedProgression(prog);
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
  if (item.id === 'streak_shield') {
    prog.streakShields += 1;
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
  return cloneProgression(prog);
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
