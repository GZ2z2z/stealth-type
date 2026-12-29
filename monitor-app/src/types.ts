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
  p50LatencyMs?: number;
  p90LatencyMs?: number;
  relativeLatencyRatio?: number;
  finger: string;
}

export interface FingerStat {
  code: string;
  name: string;
  count: number;
  errorCount: number;
  errorRate: number;
  avgLatencyMs: number;
  p50LatencyMs?: number;
  dragScore?: number;
}

export interface ConfusionPairStat {
  expected: string;
  actual: string;
  count: number;
  keyErrorShare: number;
  expectedFinger: string;
  actualFinger: string;
  category: string;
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
  globalP50LatencyMs?: number;
  globalP90LatencyMs?: number;
  consistency?: number | null;
  ikiP50Ms?: number;
  ikiP90Ms?: number;
  confusionPairs?: ConfusionPairStat[];
  keyConfusions?: Record<string, ConfusionPairStat[]>;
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
  consistency?: number | null;
  ikiP50Ms?: number;
  ikiP90Ms?: number;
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

export type NavTab =
  | 'overview'
  | 'practice'
  | 'progression'
  | 'achievements'
  | 'shop'
  | 'fingers'
  | 'wordbanks'
  | 'history'
  | 'settings';

export type HintMode = 'always' | 'smart' | 'off';

export type SpeedUnit = 'cpm' | 'wpm';

export type SoundProfile =
  | (typeof import('./atelier').sounds)[number]['id']
  | 'thock'
  | 'click'
  | 'soft'
  | 'marble'
  | 'tactile'
  | 'typewriter'
  | 'creamy'
  | 'crystal'
  | 'bamboo'
  | 'bubble'
  | 'copper'
  | 'prism';

export type KeyEffectId =
  | (typeof import('./atelier').effects)[number]['id']
  | 'none'
  | 'soft_glow'
  | 'paper_puff'
  | 'chalk_tap'
  | 'mint_dot'
  | 'amber_pulse'
  | 'aqua_ripple'
  | 'leaf_drift'
  | 'snow_flurry'
  | 'rain_splash'
  | 'bamboo_wind'
  | 'pixel_pop'
  | 'confetti_mini'
  | 'spark_firework'
  | 'plasma_ring'
  | 'sakura_petals'
  | 'maple_autumn'
  | 'bubble_gum'
  | 'sonic_boom'
  | 'prism_shards'
  | 'heart_bloom'
  | 'cyber_matrix'
  | 'starlight_burst'
  | 'ink_splash'
  | 'lightning_arc'
  | 'aurora_ribbon'
  | 'meteor_shower'
  | 'phoenix_ember'
  | 'frost_nova'
  | 'void_vortex';

export type KeyboardStyleFamily = '2d' | '3d' | 'mechanical' | 'membrane' | 'aluminum';

export type KeyboardStyleId =
  | (typeof import('./atelier').boards)[number]['id']
  // 2D (6)
  | 'kbd_2d_paper'
  | 'kbd_2d_blueprint'
  | 'kbd_2d_mono_ink'
  | 'kbd_2d_retro_ui'
  | 'kbd_2d_neon_wire'
  | 'kbd_2d_bauhaus'
  // 3D (6)
  | 'kbd_3d_studio'
  | 'kbd_3d_ceramic'
  | 'kbd_3d_pudding'
  | 'kbd_3d_clay'
  | 'kbd_3d_obsidian'
  | 'kbd_3d_holo_prism'
  // Mechanical (6)
  | 'kbd_mech_classic'
  | 'kbd_mech_gasket_tea'
  | 'kbd_mech_retro_9009'
  | 'kbd_mech_clear_pc'
  | 'kbd_mech_cyber_rgb'
  | 'kbd_mech_brass_relic'
  // Membrane (6)
  | 'kbd_mem_slim'
  | 'kbd_mem_office'
  | 'kbd_mem_milk_tea'
  | 'kbd_mem_slate_pro'
  | 'kbd_mem_waterproof'
  | 'kbd_mem_prism_ultra'
  // Aluminum (6)
  | 'kbd_alu_silver'
  | 'kbd_alu_titanium'
  | 'kbd_alu_forest'
  | 'kbd_alu_copper_wave'
  | 'kbd_alu_e_white'
  | 'kbd_alu_obsidian_gold';

export interface JumpIntent {
  tab: NavTab;
  section?: 'checkin' | 'daily-quests' | 'weekly-quests' | 'milestones' | 'rank-exam';
  filter?: 'claimable';
  targetId?: string;
  nonce: number;
}

export type HandMaterialId =
  | (typeof import('./atelier').hands)[number]['id']
  | 'frost'
  | 'aurora'
  | 'ember'
  | 'obsidian_gold'
  | 'jade_glass'
  | 'rose_quartz'
  | 'cobalt_neon';

export type DeskThemeId =
  | (typeof import('./atelier').desks)[number]['id']
  | 'porcelain'
  | 'matcha'
  | 'graphite'
  | 'sunset'
  | 'lavender'
  | 'ocean'
  | 'sakura';

export type RankFrameId =
  | (typeof import('./atelier').frames)[number]['id']
  | 'default'
  | 'ember_ring'
  | 'teal_prism'
  | 'obsidian_crown'
  | 'frost_halo'
  | 'phoenix_wings';

export type RankTierId =
  | 'bronze'
  | 'silver'
  | 'gold'
  | 'platinum'
  | 'diamond'
  | 'master'
  | 'grandmaster'
  | 'challenger';

export interface RankInfo {
  tierId: RankTierId | string;
  tierName: string;
  division: string;
  title: string;
  rp: number;
  nextTierRp: number;
  progress: number;
  colorToken: string;
  blockedByExam?: boolean;
}

export interface RankTierInfo {
  tierId: RankTierId | string;
  name: string;
  title: string;
  minRp: number;
  unlocked: boolean;
  current: boolean;
}

export interface CheckinDayStatus {
  day: number;
  label: string;
  xpReward: number;
  coinReward: number;
  isBonusChest: boolean;
  status: 'claimed' | 'today' | 'upcoming';
  date: string | null;
}

export interface QuestItem {
  id: string;
  claimKey: string;
  scope: 'daily' | 'weekly';
  title: string;
  description: string;
  current: number;
  target: number;
  unit: string;
  xpReward: number;
  coinReward: number;
  completed: boolean;
  claimed: boolean;
  targetBankId?: string | null;
}

export interface MilestoneItem {
  id: string;
  claimKey: string;
  title: string;
  description: string;
  subtitle?: string;
  category?: string;
  current: number;
  target: number;
  unit: string;
  xpReward: number;
  coinReward: number;
  unlocked: boolean;
  completed?: boolean;
  claimed: boolean;
}

export type AchievementCategory =
  | 'speed'
  | 'accuracy'
  | 'streak'
  | 'finger'
  | 'wordbank'
  | 'hidden'
  | 'rank';

export type ItemRarity = 'common' | 'rare' | 'epic' | 'legendary';

export type AchievementRarity = ItemRarity;

export interface AchievementStageInfo {
  stage: number;
  target: number;
  xpReward: number;
  coinReward: number;
  rarity: ItemRarity | string;
  status: 'claimed' | 'claimable' | 'locked' | string;
  isRepeat: boolean;
}

export interface AchievementItem {
  id: string;
  claimKey: string;
  category: AchievementCategory | string;
  rarity: AchievementRarity | string;
  title: string;
  description: string;
  icon: string;
  current: number;
  target: number;
  unlocked: boolean;
  claimed: boolean;
  xpReward: number;
  coinReward: number;
  stage?: number;
  maxStage?: number | null;
  isRepeatable?: boolean;
  stageLabel?: string;
  unit?: string;
  lowerIsBetter?: boolean;
  legacyIconId?: string | null;
  pendingStageCount?: number;
  claimedStageCount?: number;
  totalXpEarned?: number;
  totalCoinsEarned?: number;
  stageProgress?: AchievementStageInfo[];
}

export type RewardCategory =
  | 'key_effect'
  | 'keyboard_style'
  | 'hand_material'
  | 'desk_theme'
  | 'sound_pack'
  | 'rank_frame'
  | 'consumable';

export interface RewardItem {
  id: string;
  category: RewardCategory | string;
  rarity?: ItemRarity | string;
  name: string;
  description: string;
  costCoins: number;
  unlocked: boolean;
  equipped: boolean;
  repeatable?: boolean;
  previewToken?: string;
  // Reserved future extension fields for upcoming shop packs / seasonal / achievement-gated items
  unlockRequirement?: string | null;
  seriesTag?: string | null;
  badgeText?: string | null;
  sortOrder?: number;
  isLimited?: boolean;
  isActive?: boolean;
}

export interface EquippedCosmetics {
  handMaterial: HandMaterialId | string;
  deskTheme: DeskThemeId | string;
  soundPack: SoundProfile | string;
  rankFrame: RankFrameId | string;
  keyEffect: KeyEffectId;
  keyboardStyle: KeyboardStyleId | string;
}

export interface RankExamSummary {
  targetTierId: RankTierId | string;
  targetTierName: string;
  targetTitle: string;
  requiredRp: number;
  currentRp: number;
  minCpm: number;
  minAccuracy: number;
  lineCount: number;
  bankIds: string[];
  bankLabels: string[];
  xpReward: number;
  coinReward: number;
  description: string;
  eligible: boolean;
  blockedByExam: boolean;
  passed: boolean;
  bestCpm: number | null;
  bestAccuracy: number | null;
}

export interface PassedRankExam {
  targetTierId: RankTierId | string;
  passedAt: number;
  bestCpm: number;
  bestAccuracy: number;
}

export interface RankExamSession {
  examId: string;
  targetTierId: RankTierId | string;
  targetTierName: string;
  targetTitle: string;
  minCpm: number;
  minAccuracy: number;
  xpReward: number;
  coinReward: number;
  description: string;
  bankIds: string[];
  bankLabels: string[];
  items: WordbankItem[];
}

export interface RankExamSubmission {
  examId?: string;
  sessionId?: string;
  targetTierId: RankTierId | string;
  avgCpm: number;
  accuracy: number;
  keystrokeAccuracy: number;
  totalKeystrokes: number;
  durationMs: number;
  linesCompleted: number;
}

export interface RankExamResult {
  passed: boolean;
  promoted: boolean;
  targetTierId: RankTierId | string;
  targetTierName: string;
  targetTitle: string;
  minCpm: number;
  minAccuracy: number;
  actualCpm: number;
  actualAccuracy: number;
  xpAwarded: number;
  coinsAwarded: number;
  message: string;
  progression: ProgressionOverview;
}

export interface ProgressionOverview {
  totalXp: number;
  level: number;
  levelXp: number;
  levelNextXp: number;
  coins: number;
  streakDays: number;
  bestStreakDays: number;
  streakShields: number;
  growthStartedAt?: number;
  checkedInToday: boolean;
  checkinCycleDay: number;
  checkinWeek: CheckinDayStatus[];
  rank: RankInfo;
  rankLadder: RankTierInfo[];
  nextExam: RankExamSummary | null;
  passedExams: PassedRankExam[];
  dailyQuests: QuestItem[];
  weeklyQuests: QuestItem[];
  milestones: MilestoneItem[];
  achievements: AchievementItem[];
  rewards: RewardItem[];
  equipped: EquippedCosmetics;
  unclaimedCount?: number;
  unclaimedQuestCount: number;
  unclaimedMilestoneCount: number;
  unclaimedAchievementCount: number;
  unclaimedAchievementStageCount?: number;
}

export interface ClaimResult {
  progression: ProgressionOverview;
  xpAwarded: number;
  coinsAwarded: number;
  message: string;
}

export interface SyncConfig {
  enabled: boolean;
  serverUrl: string;
  token: string;
  deviceId: string;
  deviceName: string;
  autoSyncOnComplete: boolean;
  autoSyncOnStartup: boolean;
}

export interface RemoteDeviceInfo {
  deviceId: string;
  deviceName: string;
  platform: string;
  appVersion: string;
  lastSeenAt: number;
  lastSyncAt: number;
  totalEventsPushed: number;
}

export type SyncState = 'idle' | 'syncing' | 'synced' | 'offline' | 'error' | 'disabled';

export interface SyncStatus {
  config: SyncConfig;
  state: SyncState | string;
  pendingOutbox: number;
  lastSyncAt: number | null;
  lastError: string | null;
  serverVersion: string | null;
  devices: RemoteDeviceInfo[];
  lastPushedSeq?: number;
  lastPulledSeq?: number;
}

export interface SyncTestResult {
  ok: boolean;
  latencyMs: number;
  serverVersion: string | null;
  devicesCount: number;
  totalEvents: number;
  authenticated: boolean;
  message: string;
}

export interface SyncRunResult {
  ok: boolean;
  pushed: number;
  pulled: number;
  duplicates: number;
  progressionMerged?: boolean;
  epochRealigned?: boolean;
  resetEpoch?: number;
  status: SyncStatus;
  message: string;
}

export interface SshTunnelConfig {
  enabled: boolean;
  host: string;
  sshPort: number;
  username: string;
  identityFile: string;
  localPort: number;
  remoteHost: string;
  remotePort: number;
  strictHostKey: boolean;
}

export type SshTunnelState =
  | 'disabled'
  | 'invalid_config'
  | 'missing_ssh'
  | 'port_in_use'
  | 'reused'
  | 'starting'
  | 'connected'
  | 'reconnecting'
  | 'error';

export interface SshTunnelStatus {
  config: SshTunnelConfig;
  state: SshTunnelState | string;
  pid: number | null;
  reconnectCount: number;
  lastError: string | null;
  sshBinary: string | null;
  message: string;
}

export interface PromptToken {
  display: string;
  keys: string;
  kind: 'zh' | 'en' | 'num' | 'punct' | 'space';
  pinyin?: string;
  gloss?: string;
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
  layer?: 'muscle' | 'vocab' | 'corpus' | 'dynamic' | string;
  hasGloss?: boolean;
}

export interface AdaptiveCoachStage {
  id: string;
  label: string;
  bankId: string;
  targetLines: number;
  tip: string;
  reason: string;
}

export interface AdaptiveCoachPlan {
  isColdStart: boolean;
  sampledKeystrokes: number;
  globalP50Ms: number;
  weakFingers: string[];
  slowKeys: string[];
  topConfusion: { expected: string; actual: string; count: number } | null;
  diagnosisBullets: string[];
  stages: AdaptiveCoachStage[];
}

export interface WordbankData {
  id: string;
  name: string;
  mode: 'zh' | 'en' | 'mixed';
  items: WordbankItem[];
  description?: string;
}

export type PracticeMode = 'standard' | '15s' | '30s' | '60s' | 'survival';

export type PaceTarget = 'off' | '200' | '300' | '400' | 'pb' | 'ghost';

export interface PracticePrefs {
  showHands: boolean;
  activeHandOnly: boolean;
  showPinyin: boolean;
  showGloss?: boolean;
  hintMode: HintMode;
  autoMode: boolean;
  selectedBankId: string;
  speedUnit: SpeedUnit;
  autoCoachEngine?: 'adaptive' | 'classic';
  speakWord?: boolean;
  dictationMode?: boolean;
  paceTarget?: PaceTarget;
  practiceMode?: PracticeMode;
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
  equipped?: EquippedCosmetics;
  rewards?: RewardItem[];
  recentPbCpm?: number;
  isZen?: boolean;
  onToggleZen?: () => void;
  onSessionCompleted?: () => void;
  /** @deprecated Alias of onSessionCompleted */
  onSessionSynced?: () => void;
  examTierId?: RankTierId | null;
  examRequestKey?: number;
  onConsumeExam?: () => void;
  onExamFinished?: (result: RankExamResult) => void;
  instanceEpoch?: number;
  discardBeforeEpochRef?: { current: number };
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
