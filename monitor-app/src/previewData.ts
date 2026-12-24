import type {
  DailyPoint,
  FingerKeyStats,
  OverviewStats,
  PromptToken,
  SessionSummaryRow,
  WordbankData,
  WordbankItem,
  WordbankMeta,
  WordbankOverview
} from './types';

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

function buildEmptySeries(days: number): DailyPoint[] {
  const out: DailyPoint[] = [];
  const today = new Date();
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    out.push({
      date: `${yyyy}-${mm}-${dd}`,
      keystrokes: 0,
      durationMs: 0,
      avgCpm: 0,
      avgWpm: 0,
      accuracy: 1
    });
  }
  return out;
}

export function getPreviewOverview(rangeDays: number): OverviewStats {
  return {
    todayKeystrokes: 0,
    todayDurationMs: 0,
    totalKeystrokes: 0,
    avgCpm: 0,
    avgWpm: 0,
    accuracy: 1,
    avgErrorLag: 0,
    streakDays: 0,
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
        title: '实战巩固 · 综合混打与标点',
        detail: '训练中英数符号自然切换，巩固真实编码手感',
        minutes: 5,
        shortcut: '桌面练习 / Alt+T',
        targetBankId: 'mixed-all'
      }
    ],
    trendSeries: buildEmptySeries(Math.max(1, Math.min(365, rangeDays))),
    heatmap365: buildEmptySeries(365)
  };
}

const PREVIEW_FINGERS: ReadonlyArray<{ code: string; name: string }> = [
  { code: '左1', name: '左手小指' },
  { code: '左2', name: '左手无名指' },
  { code: '左3', name: '左手中指' },
  { code: '左4', name: '左手食指' },
  { code: '左5', name: '左手拇指' },
  { code: '右1', name: '右手拇指' },
  { code: '右2', name: '右手食指' },
  { code: '右3', name: '右手中指' },
  { code: '右4', name: '右手无名指' },
  { code: '右5', name: '右手小指' }
];

export function getPreviewFingerKeyStats(): FingerKeyStats {
  return {
    keys: [],
    fingers: PREVIEW_FINGERS.map((f) => ({
      code: f.code,
      name: f.name,
      count: 0,
      errorCount: 0,
      errorRate: 0,
      avgLatencyMs: 0
    })),
    shiftCombos: [],
    bigrams: []
  };
}

export function getPreviewWordbankOverview(): WordbankOverview {
  return {
    banks: CANONICAL_BANK_CATALOG.map((b) => ({
      bankId: b.id,
      bankName: b.name,
      linesCount: 0,
      totalChars: 0,
      totalHanzi: 0,
      avgCpm: 0,
      avgWpm: 0,
      accuracy: 1,
      lastPracticedAt: null
    })),
    topMissed: []
  };
}

export function getPreviewSessions(): SessionSummaryRow[] {
  return [];
}
