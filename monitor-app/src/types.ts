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
  closeToTray: boolean;
  autostart: boolean;
}

export type NavTab = 'overview' | 'fingers' | 'wordbanks' | 'history' | 'settings';
