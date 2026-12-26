export type FingerCode =
  | '左1'
  | '左2'
  | '左3'
  | '左4'
  | '左5'
  | '右1'
  | '右2'
  | '右3'
  | '右4'
  | '右5';

export interface DailyPoint {
  date: string;
  keystrokes: number;
  durationMs: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
}

export interface ActiveSessionInfo {
  sessionId: string;
  bankId: string;
  bankName: string;
  lastTs: number;
  recentCpm: number;
  recentKeystrokes: number;
}

export interface PrescriptionStep {
  title: string;
  detail: string;
  minutes: number;
  shortcut: string;
  targetBankId?: string;
}

export interface OverviewStats {
  todayKeystrokes: number;
  todayDurationMs: number;
  totalKeystrokes: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  avgErrorLag: number;
  streakDays: number;
  dailyGoalChars: number;
  dailyGoalMinutes: number;
  activeSession: ActiveSessionInfo | null;
  prescription: PrescriptionStep[];
  trendSeries: DailyPoint[];
  heatmap365: DailyPoint[];
}

export interface KeyStat {
  key: string;
  count: number;
  errorCount: number;
  errorRate: number;
  firstTryRate: number;
  avgLatencyMs: number;
  finger: string;
}

export interface FingerStat {
  code: string;
  name: string;
  count: number;
  errorCount: number;
  errorRate: number;
  avgLatencyMs: number;
}

export interface ShiftComboStat {
  shiftFinger: string;
  count: number;
  errorCount: number;
  possibleShiftMissCount: number;
}

export interface BigramStat {
  pair: string;
  count: number;
  errorCount: number;
  errorRate: number;
  avgLatencyMs: number;
  sameFinger: boolean;
}

export interface FingerKeyStats {
  keys: KeyStat[];
  fingers: FingerStat[];
  shiftCombos: ShiftComboStat[];
  bigrams: BigramStat[];
}

export interface WordbankStat {
  bankId: string;
  bankName: string;
  linesCount: number;
  totalChars: number;
  totalHanzi: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  lastPracticedAt: number | null;
}

export interface MissedCharStat {
  key: string;
  finger: string;
  errorCount: number;
  totalCount: number;
  errorRate: number;
  possibleShiftMissCount: number;
}

export interface WordbankOverview {
  banks: WordbankStat[];
  topMissed: MissedCharStat[];
}

export interface SessionSummaryRow {
  id: string;
  startedAt: number;
  endedAt: number | null;
  durationMs: number;
  bankId: string;
  bankName: string;
  languageId: string;
  totalChars: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  linesCount: number;
}

export interface LineDetailRow {
  id: string;
  ts: number;
  promptText: string;
  targetText: string;
  charCount: number;
  hanziCount: number;
  totalKeystrokes: number;
  firstTryCorrect: number;
  correctedCount: number;
  errorCount: number;
  durationMs: number;
  cpm: number;
  wpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
}

export interface AppSettings {
  theme: 'system' | 'light' | 'dark';
  dailyGoalChars: number;
  dailyGoalMinutes: number;
  autostart: boolean;
}

export type NavTab = 'practice' | 'overview' | 'fingers' | 'wordbanks' | 'history' | 'settings';

export type HintMode = 'always' | 'smart' | 'off';

export type SpeedUnit = 'cpm' | 'wpm';

export type SoundProfile = 'thock' | 'click' | 'soft';

export interface PromptToken {
  display: string;
  keys: string;
  kind: 'zh' | 'en' | 'num' | 'punct' | 'space';
  pinyin?: string;
}

export interface WordbankItem {
  tokens: PromptToken[];
  promptText: string;
  targetText: string;
  hanziCount: number;
}

export interface WordbankMeta {
  id: string;
  name: string;
  mode: 'zh' | 'en' | 'mixed';
  itemCount: number;
  description: string;
}

export interface WordbankData {
  id: string;
  name: string;
  mode: 'zh' | 'en' | 'mixed';
  items: WordbankItem[];
  description?: string;
}

export interface PracticePrefs {
  showHands: boolean;
  activeHandOnly: boolean;
  showPinyin: boolean;
  soundEnabled: boolean;
  soundVolume?: number;
  soundProfile?: SoundProfile;
  hintMode: HintMode;
  autoMode: boolean;
  selectedBankId: string;
  speedUnit: SpeedUnit;
}

export interface PracticeViewProps {
  onNavigate: (tab: NavTab) => void;
  /** @deprecated Prefer onNavigate('overview') */
  onNavigateOverview?: () => void;
  theme?: 'light' | 'dark';
  initialBankId?: string | null;
  initialBankRequestKey?: number;
  onConsumeInitialBank?: () => void;
  active?: boolean;
}

export interface SessionStartEventPayload {
  id: string;
  ts: number;
  sessionId: string;
  epoch: number;
  type: 'session_start';
  bankId: string;
  bankName: string;
  languageId: string;
}

export interface KeystrokeEventPayload {
  id: string;
  ts: number;
  sessionId: string;
  epoch: number;
  type: 'keystroke';
  bankId: string;
  lineId: string;
  idx: number;
  expected: string;
  actual: string;
  correct: boolean;
  wasCorrected: boolean;
  finger: FingerCode;
  shiftFinger: FingerCode | null;
  possibleShiftMiss: boolean;
  latencyMs: number;
  tokenText?: string;
  bigram?: string;
  sameFinger: boolean;
}

export interface LineCompleteEventPayload {
  id: string;
  ts: number;
  sessionId: string;
  epoch: number;
  type: 'line_complete';
  bankId: string;
  lineId?: string;
  promptText: string;
  targetText: string;
  charCount: number;
  hanziCount: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  durationMs: number;
  cpm: number;
  wpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  avgErrorLagChars: number;
}

export interface SessionEndEventPayload {
  id: string;
  ts: number;
  sessionId: string;
  epoch: number;
  type: 'session_end';
  durationMs: number;
  totalChars: number;
  totalKeystrokes: number;
  errorCount: number;
  correctedCount: number;
  avgCpm: number;
  avgWpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
}

export type TypingEventPayload =
  | SessionStartEventPayload
  | KeystrokeEventPayload
  | LineCompleteEventPayload
  | SessionEndEventPayload;
