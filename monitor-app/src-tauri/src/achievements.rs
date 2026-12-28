use crate::progression::AchievementItem;
use serde::Serialize;
use std::collections::{HashMap, HashSet};

#[derive(Debug, Clone, Copy)]
pub struct StageSpec {
    pub target: i64,
    pub xp: i64,
    pub coin: i64,
    pub rarity: &'static str,
    pub title_override: Option<&'static str>,
}

const fn s(target: i64, xp: i64, coin: i64, rarity: &'static str) -> StageSpec {
    StageSpec {
        target,
        xp,
        coin,
        rarity,
        title_override: None,
    }
}

const fn s_named(
    target: i64,
    xp: i64,
    coin: i64,
    rarity: &'static str,
    title: &'static str,
) -> StageSpec {
    StageSpec {
        target,
        xp,
        coin,
        rarity,
        title_override: Some(title),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MetricKey {
    // rank (10)
    RankIdx,
    Level,
    ExamPassCount,
    ExamHighAccCount,
    ExamBestAvgCpm,
    TotalRp,
    DailyQuestsClaimed,
    WeeklyQuestsClaimed,
    MilestonesClaimed,
    AchStagesClaimed,
    // speed (16)
    PeakCpm,
    CareerAvgCpm,
    ZhPeakCpm,
    EnPeakCpm,
    CodePeakCpm,
    NumPeakCpm,
    SymPeakCpm,
    MixedPeakCpm,
    PerfectPeakCpm,
    LinesCpm200,
    LinesCpm300,
    LinesCpm400,
    MaxCpm220Run,
    BestSessionAvgCpm,
    MedianLatencyMs,
    BigramLatencyMs,
    // accuracy (16)
    PerfectLines,
    LinesGe95,
    LinesGe98,
    CareerAccPct,
    MaxPerfectRun,
    NoBackspaceLines,
    LowLagLines,
    ZhLinesGe98,
    EnLinesGe98,
    CodeLinesGe97,
    NumLinesGe98,
    SymLinesGe95,
    ShiftCleanLines,
    LongPerfectLines,
    SessionsGe98,
    CleanDays98,
    // streak (18)
    TotalCheckins,
    BestStreakDays,
    BestSingleDayKeys,
    TotalLines,
    TotalSessions,
    TotalMinutes,
    BestSingleDayLines,
    DailyGoalDays,
    FullWeeks,
    ActiveMonths20,
    LongestSessionMin,
    MaxSessionLines,
    CheckinChests,
    ShieldsUsed,
    DoubleGoalDays,
    TripleGoalDays,
    TotalChars,
    ConsecutiveWeeks,
    // finger (18)
    TotalKeystrokes,
    All9FingersMin,
    WeakDrillLines,
    PinkyGoodLines,
    LShiftGoodLines,
    RShiftGoodLines,
    NumGoodLines,
    SymPureGoodLines,
    NumLadderGoodLines,
    MixedAllGoodLines,
    FingerL1Keys,
    FingerL2Keys,
    FingerL3Keys,
    FingerL4Keys,
    FingerR2Keys,
    FingerR3Keys,
    FingerR4Keys,
    SameFingerCorrectKeys,
    // wordbank (18)
    BuiltinBanks,
    AllBanks,
    ZhLines,
    EnLines,
    BilingualMinLines,
    PoetryLines,
    IdiomLines,
    QuoteLines,
    DevLines,
    BenchmarkLines,
    PunctLines,
    NumSymLines,
    ZhTechLines,
    EnTechLines,
    ZhWordsLines,
    EnWordsLines,
    MaxDailyBanks,
    CustomBankLines,
    // hidden (12)
    LunchLines,
    EveningLines,
    NightOwlLines,
    EarlyBirdLines,
    WeekendLines,
    DualEndMinLines,
    ShopUnlockedTotal,
    ShopKeyEffects,
    ShopKeyboards,
    ShopSounds,
    ShopOtherCosmetics,
    EquippedNonDefaultSlots,
}

#[derive(Debug, Clone, Default)]
pub struct AchievementMetrics {
    pub rank_idx: i64,
    pub level: i64,
    pub exam_pass_count: i64,
    pub exam_high_acc_count: i64,
    pub exam_best_avg_cpm: i64,
    pub total_rp: i64,
    pub daily_quests_claimed: i64,
    pub weekly_quests_claimed: i64,
    pub milestones_claimed: i64,
    pub ach_stages_claimed: i64,

    pub peak_cpm: i64,
    pub career_avg_cpm: i64,
    pub zh_peak_cpm: i64,
    pub en_peak_cpm: i64,
    pub code_peak_cpm: i64,
    pub num_peak_cpm: i64,
    pub sym_peak_cpm: i64,
    pub mixed_peak_cpm: i64,
    pub perfect_peak_cpm: i64,
    pub lines_cpm_200: i64,
    pub lines_cpm_300: i64,
    pub lines_cpm_400: i64,
    pub max_cpm_220_run: i64,
    pub best_session_avg_cpm: i64,
    pub median_latency_ms: i64,
    pub bigram_latency_ms: i64,

    pub perfect_lines: i64,
    pub lines_ge_95: i64,
    pub lines_ge_98: i64,
    pub career_acc_pct: i64,
    pub max_perfect_run: i64,
    pub no_backspace_lines: i64,
    pub low_lag_lines: i64,
    pub zh_lines_ge_98: i64,
    pub en_lines_ge_98: i64,
    pub code_lines_ge_97: i64,
    pub num_lines_ge_98: i64,
    pub sym_lines_ge_95: i64,
    pub shift_clean_lines: i64,
    pub long_perfect_lines: i64,
    pub sessions_ge_98: i64,
    pub clean_days_98: i64,

    pub total_checkins: i64,
    pub best_streak_days: i64,
    pub best_single_day_keys: i64,
    pub total_lines: i64,
    pub total_sessions: i64,
    pub total_minutes: i64,
    pub best_single_day_lines: i64,
    pub daily_goal_days: i64,
    pub full_weeks: i64,
    pub active_months_20: i64,
    pub longest_session_min: i64,
    pub max_session_lines: i64,
    pub checkin_chests: i64,
    pub shields_used: i64,
    pub double_goal_days: i64,
    pub triple_goal_days: i64,
    pub total_chars: i64,
    pub consecutive_weeks: i64,

    pub total_keystrokes: i64,
    pub all_9_fingers_min: i64,
    pub weak_drill_lines: i64,
    pub pinky_good_lines: i64,
    pub lshift_good_lines: i64,
    pub rshift_good_lines: i64,
    pub num_good_lines: i64,
    pub sym_pure_good_lines: i64,
    pub num_ladder_good_lines: i64,
    pub mixed_all_good_lines: i64,
    pub finger_l1_keys: i64,
    pub finger_l2_keys: i64,
    pub finger_l3_keys: i64,
    pub finger_l4_keys: i64,
    pub finger_r2_keys: i64,
    pub finger_r3_keys: i64,
    pub finger_r4_keys: i64,
    pub same_finger_correct_keys: i64,

    pub builtin_banks: i64,
    pub all_banks: i64,
    pub zh_lines: i64,
    pub en_lines: i64,
    pub bilingual_min_lines: i64,
    pub poetry_lines: i64,
    pub idiom_lines: i64,
    pub quote_lines: i64,
    pub dev_lines: i64,
    pub benchmark_lines: i64,
    pub punct_lines: i64,
    pub num_sym_lines: i64,
    pub zh_tech_lines: i64,
    pub en_tech_lines: i64,
    pub zh_words_lines: i64,
    pub en_words_lines: i64,
    pub max_daily_banks: i64,
    pub custom_bank_lines: i64,

    pub lunch_lines: i64,
    pub evening_lines: i64,
    pub night_owl_lines: i64,
    pub early_bird_lines: i64,
    pub weekend_lines: i64,
    pub dual_end_min_lines: i64,
    pub shop_unlocked_total: i64,
    pub shop_key_effects: i64,
    pub shop_keyboards: i64,
    pub shop_sounds: i64,
    pub shop_other_cosmetics: i64,
    pub equipped_non_default_slots: i64,
}

impl AchievementMetrics {
    pub fn get(&self, key: MetricKey) -> i64 {
        match key {
            MetricKey::RankIdx => self.rank_idx,
            MetricKey::Level => self.level,
            MetricKey::ExamPassCount => self.exam_pass_count,
            MetricKey::ExamHighAccCount => self.exam_high_acc_count,
            MetricKey::ExamBestAvgCpm => self.exam_best_avg_cpm,
            MetricKey::TotalRp => self.total_rp,
            MetricKey::DailyQuestsClaimed => self.daily_quests_claimed,
            MetricKey::WeeklyQuestsClaimed => self.weekly_quests_claimed,
            MetricKey::MilestonesClaimed => self.milestones_claimed,
            MetricKey::AchStagesClaimed => self.ach_stages_claimed,

            MetricKey::PeakCpm => self.peak_cpm,
            MetricKey::CareerAvgCpm => self.career_avg_cpm,
            MetricKey::ZhPeakCpm => self.zh_peak_cpm,
            MetricKey::EnPeakCpm => self.en_peak_cpm,
            MetricKey::CodePeakCpm => self.code_peak_cpm,
            MetricKey::NumPeakCpm => self.num_peak_cpm,
            MetricKey::SymPeakCpm => self.sym_peak_cpm,
            MetricKey::MixedPeakCpm => self.mixed_peak_cpm,
            MetricKey::PerfectPeakCpm => self.perfect_peak_cpm,
            MetricKey::LinesCpm200 => self.lines_cpm_200,
            MetricKey::LinesCpm300 => self.lines_cpm_300,
            MetricKey::LinesCpm400 => self.lines_cpm_400,
            MetricKey::MaxCpm220Run => self.max_cpm_220_run,
            MetricKey::BestSessionAvgCpm => self.best_session_avg_cpm,
            MetricKey::MedianLatencyMs => self.median_latency_ms,
            MetricKey::BigramLatencyMs => self.bigram_latency_ms,

            MetricKey::PerfectLines => self.perfect_lines,
            MetricKey::LinesGe95 => self.lines_ge_95,
            MetricKey::LinesGe98 => self.lines_ge_98,
            MetricKey::CareerAccPct => self.career_acc_pct,
            MetricKey::MaxPerfectRun => self.max_perfect_run,
            MetricKey::NoBackspaceLines => self.no_backspace_lines,
            MetricKey::LowLagLines => self.low_lag_lines,
            MetricKey::ZhLinesGe98 => self.zh_lines_ge_98,
            MetricKey::EnLinesGe98 => self.en_lines_ge_98,
            MetricKey::CodeLinesGe97 => self.code_lines_ge_97,
            MetricKey::NumLinesGe98 => self.num_lines_ge_98,
            MetricKey::SymLinesGe95 => self.sym_lines_ge_95,
            MetricKey::ShiftCleanLines => self.shift_clean_lines,
            MetricKey::LongPerfectLines => self.long_perfect_lines,
            MetricKey::SessionsGe98 => self.sessions_ge_98,
            MetricKey::CleanDays98 => self.clean_days_98,

            MetricKey::TotalCheckins => self.total_checkins,
            MetricKey::BestStreakDays => self.best_streak_days,
            MetricKey::BestSingleDayKeys => self.best_single_day_keys,
            MetricKey::TotalLines => self.total_lines,
            MetricKey::TotalSessions => self.total_sessions,
            MetricKey::TotalMinutes => self.total_minutes,
            MetricKey::BestSingleDayLines => self.best_single_day_lines,
            MetricKey::DailyGoalDays => self.daily_goal_days,
            MetricKey::FullWeeks => self.full_weeks,
            MetricKey::ActiveMonths20 => self.active_months_20,
            MetricKey::LongestSessionMin => self.longest_session_min,
            MetricKey::MaxSessionLines => self.max_session_lines,
            MetricKey::CheckinChests => self.checkin_chests,
            MetricKey::ShieldsUsed => self.shields_used,
            MetricKey::DoubleGoalDays => self.double_goal_days,
            MetricKey::TripleGoalDays => self.triple_goal_days,
            MetricKey::TotalChars => self.total_chars,
            MetricKey::ConsecutiveWeeks => self.consecutive_weeks,

            MetricKey::TotalKeystrokes => self.total_keystrokes,
            MetricKey::All9FingersMin => self.all_9_fingers_min,
            MetricKey::WeakDrillLines => self.weak_drill_lines,
            MetricKey::PinkyGoodLines => self.pinky_good_lines,
            MetricKey::LShiftGoodLines => self.lshift_good_lines,
            MetricKey::RShiftGoodLines => self.rshift_good_lines,
            MetricKey::NumGoodLines => self.num_good_lines,
            MetricKey::SymPureGoodLines => self.sym_pure_good_lines,
            MetricKey::NumLadderGoodLines => self.num_ladder_good_lines,
            MetricKey::MixedAllGoodLines => self.mixed_all_good_lines,
            MetricKey::FingerL1Keys => self.finger_l1_keys,
            MetricKey::FingerL2Keys => self.finger_l2_keys,
            MetricKey::FingerL3Keys => self.finger_l3_keys,
            MetricKey::FingerL4Keys => self.finger_l4_keys,
            MetricKey::FingerR2Keys => self.finger_r2_keys,
            MetricKey::FingerR3Keys => self.finger_r3_keys,
            MetricKey::FingerR4Keys => self.finger_r4_keys,
            MetricKey::SameFingerCorrectKeys => self.same_finger_correct_keys,

            MetricKey::BuiltinBanks => self.builtin_banks,
            MetricKey::AllBanks => self.all_banks,
            MetricKey::ZhLines => self.zh_lines,
            MetricKey::EnLines => self.en_lines,
            MetricKey::BilingualMinLines => self.bilingual_min_lines,
            MetricKey::PoetryLines => self.poetry_lines,
            MetricKey::IdiomLines => self.idiom_lines,
            MetricKey::QuoteLines => self.quote_lines,
            MetricKey::DevLines => self.dev_lines,
            MetricKey::BenchmarkLines => self.benchmark_lines,
            MetricKey::PunctLines => self.punct_lines,
            MetricKey::NumSymLines => self.num_sym_lines,
            MetricKey::ZhTechLines => self.zh_tech_lines,
            MetricKey::EnTechLines => self.en_tech_lines,
            MetricKey::ZhWordsLines => self.zh_words_lines,
            MetricKey::EnWordsLines => self.en_words_lines,
            MetricKey::MaxDailyBanks => self.max_daily_banks,
            MetricKey::CustomBankLines => self.custom_bank_lines,

            MetricKey::LunchLines => self.lunch_lines,
            MetricKey::EveningLines => self.evening_lines,
            MetricKey::NightOwlLines => self.night_owl_lines,
            MetricKey::EarlyBirdLines => self.early_bird_lines,
            MetricKey::WeekendLines => self.weekend_lines,
            MetricKey::DualEndMinLines => self.dual_end_min_lines,
            MetricKey::ShopUnlockedTotal => self.shop_unlocked_total,
            MetricKey::ShopKeyEffects => self.shop_key_effects,
            MetricKey::ShopKeyboards => self.shop_keyboards,
            MetricKey::ShopSounds => self.shop_sounds,
            MetricKey::ShopOtherCosmetics => self.shop_other_cosmetics,
            MetricKey::EquippedNonDefaultSlots => self.equipped_non_default_slots,
        }
    }
}

pub struct AchievementFamilyDef {
    pub id: &'static str,
    pub category: &'static str,
    pub title: &'static str,
    pub desc_tmpl: &'static str,
    pub unit: &'static str,
    pub icon: &'static str,
    pub legacy_icon_id: Option<&'static str>,
    pub metric: MetricKey,
    pub stages: &'static [StageSpec],
    pub repeat_step: Option<i64>,
    pub lower_is_better: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementStageInfo {
    pub stage: u32,
    pub target: i64,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub rarity: String,
    pub status: String, // "claimed" | "claimable" | "locked"
    pub is_repeat: bool,
}

/// Complete mapping from all 108 legacy v1.1.2 achievement IDs to (family_id, 1-based stage).
/// Ensures every previously claimed reward remains credited and cannot be double-claimed.
pub const LEGACY_ACH_STAGE_MAP: [(&str, (&str, u32)); 108] = [
    // speed (15)
    ("ach_speed_100", ("ach_speed_peak", 1)),
    ("ach_speed_140", ("ach_speed_peak", 2)),
    ("ach_speed_180", ("ach_speed_peak", 3)),
    ("ach_speed_220", ("ach_speed_peak", 4)),
    ("ach_speed_260", ("ach_speed_peak", 5)),
    ("ach_speed_300", ("ach_speed_peak", 6)),
    ("ach_speed_350", ("ach_speed_peak", 7)),
    ("ach_speed_400", ("ach_speed_peak", 8)),
    ("ach_speed_450", ("ach_speed_peak", 9)),
    ("ach_speed_500", ("ach_speed_peak", 10)),
    ("ach_speed_550", ("ach_speed_peak", 11)),
    ("ach_speed_600", ("ach_speed_peak", 12)),
    ("ach_speed_avg_180", ("ach_speed_avg", 2)),
    ("ach_speed_avg_240", ("ach_speed_avg", 3)),
    ("ach_speed_avg_320", ("ach_speed_avg", 5)),
    // accuracy (16)
    ("ach_acc_perfect_1", ("ach_acc_perfect_lines", 1)),
    ("ach_acc_perfect_10", ("ach_acc_perfect_lines", 3)),
    ("ach_acc_perfect_25", ("ach_acc_perfect_lines", 4)),
    ("ach_acc_perfect_50", ("ach_acc_perfect_lines", 5)),
    ("ach_acc_perfect_100", ("ach_acc_perfect_lines", 6)),
    ("ach_acc_95_10", ("ach_acc_95_lines", 1)),
    ("ach_acc_95_50", ("ach_acc_95_lines", 2)),
    ("ach_acc_98_5", ("ach_acc_98_lines", 1)),
    ("ach_acc_98_20", ("ach_acc_98_lines", 2)),
    ("ach_acc_98_50", ("ach_acc_98_lines", 3)),
    ("ach_acc_98_100", ("ach_acc_98_lines", 4)),
    ("ach_acc_career_95", ("ach_acc_career", 3)),
    ("ach_acc_career_97", ("ach_acc_career", 4)),
    ("ach_acc_streak_5", ("ach_acc_perfect_run", 3)),
    ("ach_acc_streak_10", ("ach_acc_perfect_run", 5)),
    ("ach_acc_streak_15", ("ach_acc_perfect_run", 6)),
    // streak (20)
    ("ach_streak_first", ("ach_streak_checkins", 1)),
    ("ach_streak_check_5", ("ach_streak_checkins", 2)),
    ("ach_streak_check_15", ("ach_streak_checkins", 3)),
    ("ach_streak_check_30", ("ach_streak_checkins", 4)),
    ("ach_streak_3", ("ach_streak_days", 1)),
    ("ach_streak_7", ("ach_streak_days", 2)),
    ("ach_streak_14", ("ach_streak_days", 3)),
    ("ach_streak_30", ("ach_streak_days", 5)),
    ("ach_streak_60", ("ach_streak_days", 6)),
    ("ach_streak_90", ("ach_streak_days", 7)),
    ("ach_daily_500", ("ach_daily_keys", 1)),
    ("ach_daily_1500", ("ach_daily_keys", 2)),
    ("ach_daily_3000", ("ach_daily_keys", 3)),
    ("ach_daily_5000", ("ach_daily_keys", 4)),
    ("ach_daily_10000", ("ach_daily_keys", 6)),
    ("ach_lines_10", ("ach_total_lines", 1)),
    ("ach_lines_50", ("ach_total_lines", 2)),
    ("ach_lines_200", ("ach_total_lines", 3)),
    ("ach_lines_500", ("ach_total_lines", 4)),
    ("ach_lines_1500", ("ach_total_lines", 6)),
    // finger (16)
    ("ach_keys_total_500", ("ach_total_keys", 1)),
    ("ach_keys_total_5k", ("ach_total_keys", 2)),
    ("ach_keys_total_25k", ("ach_total_keys", 3)),
    ("ach_keys_total_100k", ("ach_total_keys", 4)),
    ("ach_keys_total_500k", ("ach_total_keys", 6)),
    ("ach_finger_weak_drill", ("ach_finger_weak_drill", 1)),
    ("ach_finger_pinky", ("ach_finger_pinky", 1)),
    ("ach_finger_lshift", ("ach_finger_lshift", 1)),
    ("ach_finger_rshift", ("ach_finger_rshift", 1)),
    ("ach_finger_num", ("ach_finger_num", 1)),
    ("ach_finger_sym_pure", ("ach_finger_sym_pure", 1)),
    ("ach_finger_num_ladder", ("ach_finger_num_ladder", 1)),
    ("ach_finger_all9", ("ach_finger_all9", 1)),
    ("ach_finger_all9_200", ("ach_finger_all9", 2)),
    ("ach_finger_all9_500", ("ach_finger_all9", 3)),
    ("ach_finger_mixed_all", ("ach_finger_mixed_all", 1)),
    // wordbank (20)
    ("ach_bank_2", ("ach_bank_builtin", 1)),
    ("ach_bank_4", ("ach_bank_builtin", 2)),
    ("ach_bank_8", ("ach_bank_builtin", 3)),
    ("ach_bank_12", ("ach_bank_builtin", 4)),
    ("ach_bank_16", ("ach_bank_builtin", 5)),
    ("ach_bank_24", ("ach_bank_all", 3)),
    ("ach_bank_32", ("ach_bank_all", 4)),
    ("ach_bank_en_5", ("ach_bank_en_lines", 1)),
    ("ach_bank_en_50", ("ach_bank_en_lines", 2)),
    ("ach_bank_zh_5", ("ach_bank_zh_lines", 1)),
    ("ach_bank_zh_50", ("ach_bank_zh_lines", 2)),
    ("ach_bank_bilingual", ("ach_bank_bilingual", 1)),
    ("ach_bank_poetry", ("ach_bank_poetry_lines", 1)),
    ("ach_bank_poetry_30", ("ach_bank_poetry_lines", 2)),
    ("ach_bank_idioms", ("ach_bank_idioms", 1)),
    ("ach_bank_quotes", ("ach_bank_quotes", 1)),
    ("ach_bank_dev", ("ach_bank_dev_lines", 1)),
    ("ach_bank_dev_50", ("ach_bank_dev_lines", 2)),
    ("ach_bank_benchmark", ("ach_bank_benchmark", 1)),
    ("ach_bank_benchmark_60", ("ach_bank_benchmark", 2)),
    // hidden (10)
    ("ach_spec_lunch_break", ("ach_spec_lunch_break", 1)),
    ("ach_spec_evening", ("ach_spec_evening", 1)),
    ("ach_spec_night_owl", ("ach_spec_night_owl", 1)),
    ("ach_spec_early_bird", ("ach_spec_early_bird", 1)),
    ("ach_spec_weekend_warrior", ("ach_spec_weekend_warrior", 1)),
    ("ach_spec_double_goal", ("ach_daily_double_goal", 1)),
    ("ach_spec_dual_end", ("ach_spec_dual_end", 1)),
    ("ach_spec_collector_1", ("ach_shop_unlocked", 1)),
    ("ach_spec_collector", ("ach_shop_unlocked", 2)),
    ("ach_spec_collector_12", ("ach_shop_unlocked", 3)),
    // rank & level (11)
    ("ach_level_5", ("ach_level_milestone", 1)),
    ("ach_level_15", ("ach_level_milestone", 3)),
    ("ach_level_30", ("ach_level_milestone", 5)),
    ("ach_level_50", ("ach_level_milestone", 7)),
    ("ach_rank_silver", ("ach_rank_climb", 1)),
    ("ach_rank_gold", ("ach_rank_climb", 2)),
    ("ach_rank_platinum", ("ach_rank_climb", 3)),
    ("ach_rank_diamond", ("ach_rank_climb", 4)),
    ("ach_rank_master", ("ach_rank_climb", 5)),
    ("ach_rank_grandmaster", ("ach_rank_climb", 6)),
    ("ach_rank_challenger", ("ach_rank_climb", 7)),
];

// Reusable concise stage ladders (strictly increasing rewards & evolving rarity)
const S_RANK: &[StageSpec] = &[
    s_named(1, 140, 60, "common", "段位登攀 · 白银启封"),
    s_named(2, 240, 105, "rare", "段位登攀 · 黄金律动"),
    s_named(3, 380, 165, "rare", "段位登攀 · 铂金行者"),
    s_named(4, 600, 260, "epic", "段位登攀 · 钻石熟手"),
    s_named(5, 920, 400, "epic", "段位登攀 · 疾风大师"),
    s_named(6, 1_400, 620, "legendary", "段位登攀 · 无影宗师"),
    s_named(7, 2_800, 1_400, "legendary", "王者降临"),
];
const S_LEVEL: &[StageSpec] = &[
    s(5, 100, 45, "common"),
    s(10, 160, 70, "common"),
    s(15, 240, 105, "rare"),
    s(20, 340, 150, "rare"),
    s(30, 500, 220, "epic"),
    s(40, 720, 310, "epic"),
    s(50, 1_000, 440, "legendary"),
    s(65, 1_350, 580, "legendary"),
];
const S_EXAM_PASS: &[StageSpec] = &[
    s(1, 120, 50, "common"),
    s(2, 200, 85, "common"),
    s(3, 300, 130, "rare"),
    s(4, 450, 195, "rare"),
    s(5, 650, 280, "epic"),
    s(6, 900, 390, "epic"),
    s(7, 1_300, 580, "legendary"),
];
const S_EXAM_ACC: &[StageSpec] = &[
    s(1, 140, 60, "common"),
    s(2, 240, 105, "rare"),
    s(4, 420, 185, "epic"),
    s(7, 850, 370, "legendary"),
];
const S_EXAM_CPM: &[StageSpec] = &[
    s(180, 160, 70, "common"),
    s(260, 280, 120, "rare"),
    s(360, 460, 200, "epic"),
    s(460, 720, 320, "legendary"),
    s(580, 1_100, 480, "legendary"),
];
const S_TOTAL_RP: &[StageSpec] = &[
    s(5_000, 120, 55, "common"),
    s(15_000, 240, 105, "rare"),
    s(35_000, 400, 175, "epic"),
    s(80_000, 650, 285, "epic"),
    s(160_000, 960, 420, "legendary"),
    s(300_000, 1_350, 595, "legendary"),
    s(500_000, 1_900, 840, "legendary"),
];
const S_DAILY_Q: &[StageSpec] = &[
    s(5, 90, 40, "common"),
    s(20, 180, 80, "rare"),
    s(60, 340, 150, "epic"),
    s(120, 560, 245, "epic"),
    s(240, 860, 380, "legendary"),
    s(400, 1_200, 520, "legendary"),
];
const S_WEEKLY_Q: &[StageSpec] = &[
    s(3, 120, 50, "common"),
    s(10, 240, 105, "rare"),
    s(25, 440, 190, "epic"),
    s(50, 720, 315, "legendary"),
    s(80, 1_050, 460, "legendary"),
];
const S_MS_CLAIM: &[StageSpec] = &[
    s(3, 120, 50, "common"),
    s(6, 220, 95, "rare"),
    s(10, 380, 165, "epic"),
    s(14, 620, 270, "epic"),
    s(18, 1_000, 440, "legendary"),
];
const S_ACH_CLAIM: &[StageSpec] = &[
    s(10, 120, 50, "common"),
    s(30, 260, 115, "rare"),
    s(60, 460, 200, "epic"),
    s(120, 760, 330, "epic"),
    s(200, 1_100, 480, "legendary"),
    s(320, 1_500, 660, "legendary"),
];

const S_SPEED_PEAK: &[StageSpec] = &[
    s(100, 60, 25, "common"),
    s(140, 80, 35, "common"),
    s(180, 110, 45, "common"),
    s(220, 130, 55, "common"),
    s(260, 190, 80, "rare"),
    s(300, 240, 105, "rare"),
    s(350, 330, 145, "epic"),
    s(400, 420, 185, "epic"),
    s(450, 560, 245, "legendary"),
    s(500, 720, 315, "legendary"),
    s(550, 880, 385, "legendary"),
    s(600, 1_100, 480, "legendary"),
];
const S_SPEED_AVG: &[StageSpec] = &[
    s(140, 100, 45, "common"),
    s(180, 190, 80, "rare"),
    s(240, 340, 150, "epic"),
    s(280, 480, 210, "epic"),
    s(320, 680, 300, "legendary"),
    s(380, 960, 420, "legendary"),
];
const S_SPEED_ZH: &[StageSpec] = &[
    s(100, 70, 30, "common"),
    s(150, 130, 55, "common"),
    s(200, 220, 95, "rare"),
    s(260, 360, 160, "epic"),
    s(320, 560, 245, "legendary"),
    s(380, 820, 360, "legendary"),
];
const S_SPEED_EN: &[StageSpec] = &[
    s(160, 75, 32, "common"),
    s(220, 140, 60, "common"),
    s(280, 240, 105, "rare"),
    s(350, 380, 165, "epic"),
    s(430, 580, 255, "legendary"),
    s(520, 860, 380, "legendary"),
];
const S_SPEED_CODE: &[StageSpec] = &[
    s(120, 80, 35, "common"),
    s(180, 150, 65, "rare"),
    s(240, 260, 115, "rare"),
    s(300, 410, 180, "epic"),
    s(360, 620, 270, "legendary"),
    s(440, 900, 395, "legendary"),
];
const S_SPEED_NUM: &[StageSpec] = &[
    s(120, 75, 32, "common"),
    s(180, 145, 62, "rare"),
    s(240, 250, 110, "rare"),
    s(300, 390, 170, "epic"),
    s(360, 580, 255, "legendary"),
    s(420, 820, 360, "legendary"),
];
const S_SPEED_SYM: &[StageSpec] = &[
    s(80, 85, 36, "common"),
    s(120, 160, 70, "rare"),
    s(160, 270, 118, "rare"),
    s(210, 420, 185, "epic"),
    s(260, 640, 280, "legendary"),
    s(320, 920, 405, "legendary"),
];
const S_SPEED_MIXED: &[StageSpec] = &[
    s(140, 80, 35, "common"),
    s(200, 155, 68, "rare"),
    s(260, 270, 118, "rare"),
    s(330, 440, 192, "epic"),
    s(410, 660, 290, "legendary"),
    s(500, 960, 420, "legendary"),
];
const S_SPEED_PERF: &[StageSpec] = &[
    s(150, 95, 42, "common"),
    s(220, 180, 78, "rare"),
    s(290, 310, 135, "epic"),
    s(360, 480, 210, "epic"),
    s(440, 720, 315, "legendary"),
    s(520, 1_050, 460, "legendary"),
];
const S_LINES_FAST: &[StageSpec] = &[
    s(5, 80, 35, "common"),
    s(20, 165, 72, "rare"),
    s(50, 300, 132, "epic"),
    s(120, 500, 220, "epic"),
    s(250, 800, 350, "legendary"),
];
const S_LINES_300: &[StageSpec] = &[
    s(3, 120, 52, "common"),
    s(15, 240, 105, "rare"),
    s(40, 420, 185, "epic"),
    s(100, 700, 305, "legendary"),
    s(200, 1_050, 460, "legendary"),
];
const S_LINES_400: &[StageSpec] = &[
    s(1, 180, 78, "rare"),
    s(5, 340, 148, "epic"),
    s(15, 560, 245, "epic"),
    s(40, 880, 385, "legendary"),
    s(100, 1_300, 570, "legendary"),
];
const S_RUN_FAST: &[StageSpec] = &[
    s(3, 110, 48, "common"),
    s(5, 200, 88, "rare"),
    s(8, 340, 148, "epic"),
    s(12, 540, 235, "epic"),
    s(20, 860, 375, "legendary"),
];
const S_SESS_CPM: &[StageSpec] = &[
    s(160, 95, 42, "common"),
    s(220, 190, 84, "rare"),
    s(280, 330, 145, "epic"),
    s(340, 520, 228, "epic"),
    s(420, 820, 360, "legendary"),
];
const S_LAT_MS: &[StageSpec] = &[
    s(260, 110, 48, "common"),
    s(210, 210, 92, "rare"),
    s(170, 360, 158, "epic"),
    s(140, 580, 255, "legendary"),
    s(115, 920, 405, "legendary"),
];
const S_BIGRAM_MS: &[StageSpec] = &[
    s(240, 115, 50, "common"),
    s(190, 220, 96, "rare"),
    s(150, 380, 166, "epic"),
    s(120, 620, 272, "legendary"),
    s(95, 980, 430, "legendary"),
];

const S_PERF_LINES: &[StageSpec] = &[
    s(1, 70, 30, "common"),
    s(5, 130, 56, "common"),
    s(10, 200, 88, "rare"),
    s(25, 340, 148, "epic"),
    s(50, 500, 220, "epic"),
    s(100, 780, 340, "legendary"),
    s(200, 1_100, 480, "legendary"),
    s(400, 1_500, 660, "legendary"),
];
const S_ACC95: &[StageSpec] = &[
    s(10, 85, 36, "common"),
    s(50, 210, 92, "rare"),
    s(120, 360, 158, "epic"),
    s(250, 560, 245, "epic"),
    s(500, 840, 368, "legendary"),
    s(1_000, 1_200, 525, "legendary"),
];
const S_ACC98: &[StageSpec] = &[
    s(5, 100, 44, "common"),
    s(20, 200, 88, "rare"),
    s(50, 350, 152, "epic"),
    s(100, 560, 245, "legendary"),
    s(220, 840, 368, "legendary"),
    s(450, 1_180, 515, "legendary"),
    s(900, 1_550, 680, "legendary"),
];
const S_ACC_CAREER: &[StageSpec] = &[
    s(90, 100, 44, "common"),
    s(93, 180, 78, "rare"),
    s(95, 300, 132, "epic"),
    s(97, 480, 210, "epic"),
    s(98, 760, 335, "legendary"),
];
const S_PERF_RUN: &[StageSpec] = &[
    s(2, 95, 42, "common"),
    s(3, 160, 70, "rare"),
    s(5, 290, 126, "rare"),
    s(8, 480, 210, "epic"),
    s(10, 700, 305, "legendary"),
    s(15, 1_050, 460, "legendary"),
];
const S_STD_COUNT_5: &[StageSpec] = &[
    s(5, 75, 32, "common"),
    s(20, 155, 68, "rare"),
    s(60, 300, 132, "epic"),
    s(150, 520, 228, "epic"),
    s(300, 820, 360, "legendary"),
];
const S_STD_COUNT_10: &[StageSpec] = &[
    s(10, 85, 36, "common"),
    s(40, 185, 80, "rare"),
    s(100, 350, 152, "epic"),
    s(250, 600, 264, "legendary"),
];
const S_SPECIAL_LINES_5: &[StageSpec] = &[
    s(5, 120, 52, "common"),
    s(15, 220, 96, "rare"),
    s(35, 370, 162, "epic"),
    s(80, 580, 255, "epic"),
    s(160, 880, 385, "legendary"),
];
const S_SPECIAL_LINES_10: &[StageSpec] = &[
    s(10, 140, 60, "common"),
    s(30, 260, 114, "rare"),
    s(70, 440, 192, "epic"),
    s(150, 680, 298, "legendary"),
    s(300, 1_020, 448, "legendary"),
];
const S_LONG_PERF: &[StageSpec] = &[
    s(1, 110, 48, "common"),
    s(5, 210, 92, "rare"),
    s(15, 370, 162, "epic"),
    s(40, 620, 272, "legendary"),
    s(100, 960, 420, "legendary"),
];
const S_SESS_ACC: &[StageSpec] = &[
    s(1, 100, 44, "common"),
    s(5, 200, 88, "rare"),
    s(15, 360, 158, "epic"),
    s(40, 600, 264, "legendary"),
    s(80, 920, 405, "legendary"),
];
const S_CLEAN_DAYS: &[StageSpec] = &[
    s(1, 95, 42, "common"),
    s(5, 190, 84, "rare"),
    s(15, 350, 152, "epic"),
    s(30, 580, 255, "legendary"),
    s(60, 900, 395, "legendary"),
];

const S_CHECKINS: &[StageSpec] = &[
    s(1, 50, 20, "common"),
    s(5, 80, 35, "common"),
    s(15, 180, 80, "rare"),
    s(30, 340, 148, "epic"),
    s(60, 580, 255, "epic"),
    s(90, 880, 385, "legendary"),
    s(180, 1_400, 620, "legendary"),
];
const S_STREAK: &[StageSpec] = &[
    s(3, 85, 36, "common"),
    s(7, 165, 72, "rare"),
    s(14, 300, 132, "epic"),
    s(21, 420, 184, "epic"),
    s(30, 600, 264, "legendary"),
    s(60, 960, 420, "legendary"),
    s(90, 1_350, 595, "legendary"),
    s(180, 2_000, 880, "legendary"),
];
const S_DAILY_KEYS: &[StageSpec] = &[
    s(500, 60, 25, "common"),
    s(1_500, 110, 48, "common"),
    s(3_000, 210, 92, "rare"),
    s(5_000, 340, 148, "epic"),
    s(8_000, 520, 228, "epic"),
    s(10_000, 680, 298, "legendary"),
    s(20_000, 1_100, 480, "legendary"),
];
const S_TOTAL_LINES: &[StageSpec] = &[
    s(10, 55, 24, "common"),
    s(50, 100, 44, "common"),
    s(200, 210, 92, "rare"),
    s(500, 380, 166, "epic"),
    s(1_000, 580, 255, "epic"),
    s(1_500, 820, 360, "legendary"),
    s(3_000, 1_200, 525, "legendary"),
    s(6_000, 1_750, 770, "legendary"),
];
const S_SESSIONS: &[StageSpec] = &[
    s(3, 60, 26, "common"),
    s(15, 130, 56, "common"),
    s(50, 240, 105, "rare"),
    s(120, 400, 175, "epic"),
    s(250, 620, 272, "epic"),
    s(500, 920, 405, "legendary"),
    s(1_000, 1_350, 595, "legendary"),
];
const S_MINUTES: &[StageSpec] = &[
    s(10, 65, 28, "common"),
    s(30, 125, 54, "common"),
    s(90, 240, 105, "rare"),
    s(240, 420, 184, "epic"),
    s(600, 680, 298, "epic"),
    s(1_500, 1_050, 460, "legendary"),
    s(3_600, 1_600, 700, "legendary"),
];
const S_DAY_LINES: &[StageSpec] = &[
    s(5, 60, 26, "common"),
    s(15, 115, 50, "common"),
    s(30, 210, 92, "rare"),
    s(60, 360, 158, "epic"),
    s(100, 580, 255, "legendary"),
    s(160, 900, 395, "legendary"),
];
const S_GOAL_DAYS: &[StageSpec] = &[
    s(1, 70, 30, "common"),
    s(7, 170, 74, "rare"),
    s(14, 300, 132, "epic"),
    s(30, 520, 228, "epic"),
    s(60, 820, 360, "legendary"),
    s(90, 1_150, 505, "legendary"),
    s(180, 1_700, 750, "legendary"),
];
const S_WEEKS_FULL: &[StageSpec] = &[
    s(1, 140, 60, "common"),
    s(2, 240, 105, "rare"),
    s(4, 400, 175, "epic"),
    s(8, 660, 290, "epic"),
    s(12, 950, 418, "legendary"),
    s(24, 1_450, 638, "legendary"),
];
const S_MONTHS: &[StageSpec] = &[
    s(1, 240, 105, "rare"),
    s(2, 420, 184, "epic"),
    s(3, 660, 290, "epic"),
    s(6, 1_050, 460, "legendary"),
    s(12, 1_650, 725, "legendary"),
];
const S_MARATHON_MIN: &[StageSpec] = &[
    s(10, 85, 36, "common"),
    s(20, 165, 72, "rare"),
    s(30, 280, 122, "epic"),
    s(45, 450, 198, "epic"),
    s(60, 720, 315, "legendary"),
];
const S_SESS_LINES: &[StageSpec] = &[
    s(10, 80, 35, "common"),
    s(25, 165, 72, "rare"),
    s(50, 300, 132, "epic"),
    s(80, 480, 210, "epic"),
    s(120, 760, 335, "legendary"),
];
const S_CHESTS: &[StageSpec] = &[
    s(1, 110, 48, "common"),
    s(2, 200, 88, "rare"),
    s(4, 340, 148, "epic"),
    s(8, 560, 245, "epic"),
    s(12, 820, 360, "legendary"),
    s(24, 1_300, 570, "legendary"),
];
const S_SHIELDS: &[StageSpec] = &[
    s(1, 90, 40, "common"),
    s(3, 190, 84, "rare"),
    s(6, 340, 148, "epic"),
    s(12, 600, 264, "legendary"),
];
const S_DOUBLE_GOAL: &[StageSpec] = &[
    s(1, 140, 62, "rare"),
    s(3, 250, 110, "rare"),
    s(10, 440, 192, "epic"),
    s(25, 720, 315, "legendary"),
    s(60, 1_100, 480, "legendary"),
];
const S_TRIPLE_GOAL: &[StageSpec] = &[
    s(1, 200, 88, "rare"),
    s(3, 360, 158, "epic"),
    s(8, 600, 264, "epic"),
    s(20, 980, 430, "legendary"),
];
const S_CHARS: &[StageSpec] = &[
    s(1_000, 60, 26, "common"),
    s(5_000, 120, 52, "common"),
    s(20_000, 240, 105, "rare"),
    s(60_000, 420, 184, "epic"),
    s(150_000, 680, 298, "epic"),
    s(400_000, 1_050, 460, "legendary"),
    s(1_000_000, 1_650, 725, "legendary"),
];
const S_CONSEC_WEEKS: &[StageSpec] = &[
    s(2, 110, 48, "common"),
    s(4, 210, 92, "rare"),
    s(8, 380, 166, "epic"),
    s(12, 580, 255, "epic"),
    s(20, 880, 385, "legendary"),
    s(36, 1_350, 595, "legendary"),
];

const S_TOTAL_KEYS: &[StageSpec] = &[
    s(500, 50, 20, "common"),
    s(5_000, 100, 45, "common"),
    s(25_000, 240, 105, "rare"),
    s(100_000, 480, 210, "epic"),
    s(250_000, 740, 325, "epic"),
    s(500_000, 1_080, 475, "legendary"),
    s(1_000_000, 1_600, 700, "legendary"),
    s(2_000_000, 2_200, 960, "legendary"),
    s(5_000_000, 3_000, 1_300, "legendary"),
];
const S_ALL9: &[StageSpec] = &[
    s(50, 190, 84, "rare"),
    s(200, 340, 148, "epic"),
    s(500, 540, 236, "legendary"),
    s(1_200, 820, 360, "legendary"),
    s(3_000, 1_200, 525, "legendary"),
    s(6_000, 1_650, 725, "legendary"),
];
const S_WEAK: &[StageSpec] = &[
    s(3, 80, 35, "common"),
    s(10, 155, 68, "rare"),
    s(25, 290, 126, "epic"),
    s(60, 480, 210, "epic"),
    s(120, 740, 325, "legendary"),
    s(250, 1_080, 475, "legendary"),
];
const S_F_SMALL: &[StageSpec] = &[
    s(200, 70, 30, "common"),
    s(1_000, 150, 66, "rare"),
    s(3_000, 290, 126, "epic"),
    s(8_000, 500, 220, "epic"),
    s(20_000, 820, 360, "legendary"),
];
const S_F_MID: &[StageSpec] = &[
    s(300, 70, 30, "common"),
    s(1_500, 150, 66, "rare"),
    s(5_000, 290, 126, "epic"),
    s(12_000, 500, 220, "epic"),
    s(30_000, 820, 360, "legendary"),
];
const S_F_STRONG: &[StageSpec] = &[
    s(500, 70, 30, "common"),
    s(2_500, 150, 66, "rare"),
    s(8_000, 290, 126, "epic"),
    s(20_000, 500, 220, "epic"),
    s(50_000, 820, 360, "legendary"),
];
const S_F_INDEX: &[StageSpec] = &[
    s(800, 70, 30, "common"),
    s(4_000, 150, 66, "rare"),
    s(12_000, 290, 126, "epic"),
    s(30_000, 500, 220, "epic"),
    s(75_000, 820, 360, "legendary"),
];
const S_SAME_F: &[StageSpec] = &[
    s(50, 80, 35, "common"),
    s(200, 165, 72, "rare"),
    s(600, 310, 136, "epic"),
    s(1_500, 540, 236, "epic"),
    s(3_500, 860, 378, "legendary"),
];

const S_BANK_BUILTIN: &[StageSpec] = &[
    s(2, 50, 20, "common"),
    s(4, 80, 35, "common"),
    s(8, 175, 76, "rare"),
    s(12, 310, 136, "epic"),
    s(16, 560, 245, "legendary"),
];
const S_BANK_ALL: &[StageSpec] = &[
    s(6, 110, 48, "common"),
    s(12, 220, 96, "rare"),
    s(24, 460, 200, "epic"),
    s(32, 680, 298, "legendary"),
    s(40, 1_050, 460, "legendary"),
];
const S_BANK_ZH_EN: &[StageSpec] = &[
    s(5, 70, 30, "common"),
    s(50, 210, 92, "rare"),
    s(120, 360, 158, "epic"),
    s(260, 560, 245, "epic"),
    s(520, 840, 368, "legendary"),
    s(1_000, 1_200, 525, "legendary"),
];
const S_BANK_BI: &[StageSpec] = &[
    s(10, 190, 84, "rare"),
    s(30, 340, 148, "epic"),
    s(80, 560, 245, "epic"),
    s(200, 860, 378, "legendary"),
    s(400, 1_250, 550, "legendary"),
];
const S_BANK_POET: &[StageSpec] = &[
    s(10, 180, 78, "rare"),
    s(30, 340, 148, "epic"),
    s(70, 540, 236, "epic"),
    s(150, 820, 360, "legendary"),
    s(300, 1_180, 515, "legendary"),
];
const S_BANK_DEV: &[StageSpec] = &[
    s(15, 190, 84, "rare"),
    s(50, 370, 162, "epic"),
    s(120, 580, 255, "epic"),
    s(250, 860, 378, "legendary"),
    s(500, 1_220, 535, "legendary"),
];
const S_BANK_BENCH: &[StageSpec] = &[
    s(20, 210, 92, "rare"),
    s(60, 380, 166, "epic"),
    s(120, 600, 264, "epic"),
    s(240, 880, 385, "legendary"),
    s(480, 1_250, 550, "legendary"),
];
const S_BANK_VARIETY: &[StageSpec] = &[
    s(2, 75, 32, "common"),
    s(3, 130, 56, "common"),
    s(5, 240, 105, "rare"),
    s(8, 420, 184, "epic"),
    s(12, 720, 315, "legendary"),
];

const S_TIME_1: &[StageSpec] = &[
    s(1, 70, 30, "common"),
    s(10, 175, 76, "rare"),
    s(30, 320, 140, "epic"),
    s(80, 540, 236, "epic"),
    s(180, 860, 378, "legendary"),
];
const S_TIME_EVE: &[StageSpec] = &[
    s(1, 70, 30, "common"),
    s(15, 180, 78, "rare"),
    s(50, 340, 148, "epic"),
    s(120, 560, 245, "epic"),
    s(300, 900, 395, "legendary"),
];
const S_WEEKEND: &[StageSpec] = &[
    s(20, 180, 78, "rare"),
    s(50, 310, 136, "epic"),
    s(120, 500, 220, "epic"),
    s(260, 780, 340, "legendary"),
    s(520, 1_150, 505, "legendary"),
];
const S_DUAL: &[StageSpec] = &[
    s(1, 200, 88, "rare"),
    s(10, 340, 148, "epic"),
    s(50, 560, 245, "epic"),
    s(150, 840, 368, "legendary"),
    s(400, 1_200, 525, "legendary"),
];
const S_SHOP_ALL: &[StageSpec] = &[
    s(1, 90, 40, "common"),
    s(6, 280, 122, "rare"),
    s(12, 460, 200, "epic"),
    s(20, 680, 298, "epic"),
    s(35, 980, 430, "legendary"),
    s(50, 1_350, 595, "legendary"),
    s(75, 1_850, 815, "legendary"),
];
const S_SHOP_FX: &[StageSpec] = &[
    s(2, 110, 48, "common"),
    s(5, 220, 96, "rare"),
    s(10, 380, 166, "epic"),
    s(18, 620, 272, "legendary"),
    s(29, 1_050, 460, "legendary"),
];
const S_SHOP_KBD: &[StageSpec] = &[
    s(2, 110, 48, "common"),
    s(5, 220, 96, "rare"),
    s(10, 380, 166, "epic"),
    s(18, 620, 272, "legendary"),
    s(25, 980, 430, "legendary"),
];
const S_SHOP_SND: &[StageSpec] = &[
    s(2, 120, 52, "common"),
    s(4, 240, 105, "rare"),
    s(6, 420, 184, "epic"),
    s(8, 700, 305, "legendary"),
];
const S_SHOP_OTHER: &[StageSpec] = &[
    s(2, 110, 48, "common"),
    s(5, 220, 96, "rare"),
    s(10, 400, 175, "epic"),
    s(16, 680, 298, "legendary"),
];
const S_LOADOUT: &[StageSpec] = &[
    s(1, 90, 40, "common"),
    s(3, 210, 92, "rare"),
    s(6, 520, 228, "legendary"),
];

macro_rules! fam {
    ($id:expr, $cat:expr, $title:expr, $desc:expr, $unit:expr, $icon:expr, $legacy:expr, $metric:expr, $stages:expr, $rep:expr) => {
        AchievementFamilyDef {
            id: $id,
            category: $cat,
            title: $title,
            desc_tmpl: $desc,
            unit: $unit,
            icon: $icon,
            legacy_icon_id: $legacy,
            metric: $metric,
            stages: $stages,
            repeat_step: $rep,
            lower_is_better: false,
        }
    };
    (low $id:expr, $cat:expr, $title:expr, $desc:expr, $unit:expr, $icon:expr, $legacy:expr, $metric:expr, $stages:expr) => {
        AchievementFamilyDef {
            id: $id,
            category: $cat,
            title: $title,
            desc_tmpl: $desc,
            unit: $unit,
            icon: $icon,
            legacy_icon_id: $legacy,
            metric: $metric,
            stages: $stages,
            repeat_step: None,
            lower_is_better: true,
        }
    };
}

/// Exactly 108 distinct staged achievement families:
/// rank (10) + speed (16) + accuracy (16) + streak (18) + finger (18) + wordbank (18) + hidden (12) = 108.
pub static ACHIEVEMENT_FAMILIES: [AchievementFamilyDef; 108] = [
    // ==================== rank (10) ====================
    fam!("ach_rank_climb", "rank", "段位登攀之路", "通过晋级考核并达到对应段位（第 {n} 阶）", "段", "crown", Some("ach_rank_challenger"), MetricKey::RankIdx, S_RANK, None),
    fam!("ach_level_milestone", "rank", "成长等级跃迁", "成长等级达到 Lv.{n}", "级", "sun", Some("ach_level_50"), MetricKey::Level, S_LEVEL, None),
    fam!("ach_rank_exam_pass", "rank", "晋级考场通关", "累计通过 {n} 场段位晋级考核", "场", "graduation-cap", None, MetricKey::ExamPassCount, S_EXAM_PASS, None),
    fam!("ach_rank_exam_high_acc", "rank", "高准度过考", "以 ≥ 95% 一次准确率通过 {n} 场晋级考核", "场", "shield-check", None, MetricKey::ExamHighAccCount, S_EXAM_ACC, None),
    fam!("ach_rank_exam_fast", "rank", "考场速通王者", "任一已通过晋级考核速度达到 {n} CPM", "CPM", "zap", None, MetricKey::ExamBestAvgCpm, S_EXAM_CPM, None),
    fam!("ach_total_rp_milestone", "rank", "累计 RP 巅峰", "当前累计段位积分达到 {n} RP（仅计练习与晋级考）", "RP", "trophy", None, MetricKey::TotalRp, S_TOTAL_RP, None),
    fam!("ach_quests_daily_claimed", "rank", "每日悬赏猎人", "累计领取 {n} 次每日任务奖励", "次", "check-circle", None, MetricKey::DailyQuestsClaimed, S_DAILY_Q, Some(120)),
    fam!("ach_quests_weekly_claimed", "rank", "周常征伐官", "累计领取 {n} 次每周挑战奖励", "次", "award", None, MetricKey::WeeklyQuestsClaimed, S_WEEKLY_Q, Some(30)),
    fam!("ach_milestones_claimed", "rank", "里程碑收割者", "累计领取 {n} 项生涯里程碑奖励", "项", "medal", None, MetricKey::MilestonesClaimed, S_MS_CLAIM, None),
    fam!("ach_ach_stages_claimed", "rank", "勋章猎手", "累计领取 {n} 个成就阶段奖励", "阶", "sparkles", None, MetricKey::AchStagesClaimed, S_ACH_CLAIM, None),

    // ==================== speed (16) ====================
    fam!("ach_speed_peak", "speed", "单行极速巅峰", "单行有效速度达到 {n} CPM", "CPM", "zap", Some("ach_speed_600"), MetricKey::PeakCpm, S_SPEED_PEAK, None),
    fam!("ach_speed_avg", "speed", "生涯稳态巡航", "累计 ≥ 20 行且生涯均速达到 {n} CPM", "CPM", "plane", Some("ach_speed_avg_320"), MetricKey::CareerAvgCpm, S_SPEED_AVG, None),
    fam!("ach_speed_zh_peak", "speed", "中文疾打", "中文词库单行速度达到 {n} CPM", "CPM", "flame", None, MetricKey::ZhPeakCpm, S_SPEED_ZH, None),
    fam!("ach_speed_en_peak", "speed", "英文飞驰", "英文词库单行速度达到 {n} CPM", "CPM", "wind", None, MetricKey::EnPeakCpm, S_SPEED_EN, None),
    fam!("ach_speed_code_peak", "speed", "代码闪电", "技术/编程词库单行速度达到 {n} CPM", "CPM", "cpu", None, MetricKey::CodePeakCpm, S_SPEED_CODE, None),
    fam!("ach_speed_num_peak", "speed", "数字速击", "数字类词库单行速度达到 {n} CPM", "CPM", "hash", None, MetricKey::NumPeakCpm, S_SPEED_NUM, None),
    fam!("ach_speed_sym_peak", "speed", "符号疾走", "符号类词库单行速度达到 {n} CPM", "CPM", "sparkles", None, MetricKey::SymPeakCpm, S_SPEED_SYM, None),
    fam!("ach_speed_mixed_peak", "speed", "混打狂飙", "综合混打单行速度达到 {n} CPM", "CPM", "rocket", None, MetricKey::MixedPeakCpm, S_SPEED_MIXED, None),
    fam!("ach_speed_perfect_cpm", "speed", "零误极速", "100% 准确率下完成 {n} CPM 的单行练习", "CPM", "gauge", None, MetricKey::PerfectPeakCpm, S_SPEED_PERF, None),
    fam!("ach_speed_lines_200", "speed", "两百线巡航", "累计完成 {n} 行速度 ≥ 200 CPM 的练习", "行", "zap", None, MetricKey::LinesCpm200, S_LINES_FAST, Some(200)),
    fam!("ach_speed_lines_300", "speed", "三百俱乐部常客", "累计完成 {n} 行速度 ≥ 300 CPM 的练习", "行", "flame", None, MetricKey::LinesCpm300, S_LINES_300, Some(150)),
    fam!("ach_speed_lines_400", "speed", "四百破风阵列", "累计完成 {n} 行速度 ≥ 400 CPM 的练习", "行", "crown", None, MetricKey::LinesCpm400, S_LINES_400, Some(80)),
    fam!("ach_speed_burst_run", "speed", "连续高速", "连续 {n} 行保持速度 ≥ 220 CPM", "行", "wind", None, MetricKey::MaxCpm220Run, S_RUN_FAST, None),
    fam!("ach_speed_session_avg", "speed", "会话均速王", "单次 ≥ 5 行会话均速达到 {n} CPM", "CPM", "gauge", None, MetricKey::BestSessionAvgCpm, S_SESS_CPM, None),
    fam!(low "ach_speed_low_latency", "speed", "神经反射", "近 1,000 次有效击键中位延迟 ≤ {n} ms（满 500 键计入）", "ms", "activity", None, MetricKey::MedianLatencyMs, S_LAT_MS),
    fam!(low "ach_speed_bigram_swift", "speed", "连键残影", "近 1,000 次双键连击平均延迟 ≤ {n} ms（满 500 键计入）", "ms", "timer", None, MetricKey::BigramLatencyMs, S_BIGRAM_MS),

    // ==================== accuracy (16) ====================
    fam!("ach_acc_perfect_lines", "accuracy", "零失误殿堂", "累计完成 {n} 行 100% 零失误练习", "行", "trophy", Some("ach_acc_perfect_100"), MetricKey::PerfectLines, S_PERF_LINES, Some(200)),
    fam!("ach_acc_95_lines", "accuracy", "稳步精准", "累计完成 {n} 行准确率 ≥ 95% 的练习", "行", "check-circle", Some("ach_acc_95_50"), MetricKey::LinesGe95, S_ACC95, Some(500)),
    fam!("ach_acc_98_lines", "accuracy", "精工控键", "累计完成 {n} 行准确率 ≥ 98% 的练习", "行", "gem", Some("ach_acc_98_100"), MetricKey::LinesGe98, S_ACC98, Some(400)),
    fam!("ach_acc_career", "accuracy", "生涯准心", "累计 ≥ 20 行且生涯一次准确率达到 {n}%", "%", "shield-check", Some("ach_acc_career_97"), MetricKey::CareerAccPct, S_ACC_CAREER, None),
    fam!("ach_acc_perfect_run", "accuracy", "连贯零误", "连续 {n} 行达成 100% 零失误冲刺", "行", "sparkles", Some("ach_acc_streak_15"), MetricKey::MaxPerfectRun, S_PERF_RUN, None),
    fam!("ach_acc_no_backspace", "accuracy", "盲打无退格", "累计完成 {n} 行字符 ≥ 25 且零误零退格的练习", "行", "target", None, MetricKey::NoBackspaceLines, S_STD_COUNT_5, Some(250)),
    fam!("ach_acc_low_lag", "accuracy", "瞬时纠错", "累计完成 {n} 行平均滞后 ≤ 1.5 键的纠错练习", "行", "crosshair", None, MetricKey::LowLagLines, S_STD_COUNT_10, Some(200)),
    fam!("ach_acc_zh_98", "accuracy", "汉字工整", "中文词库完成 {n} 行准确率 ≥ 98% 的练习", "行", "feather", None, MetricKey::ZhLinesGe98, S_STD_COUNT_5, Some(200)),
    fam!("ach_acc_en_98", "accuracy", "英文零拼错", "英文词库完成 {n} 行准确率 ≥ 98% 的练习", "行", "book", None, MetricKey::EnLinesGe98, S_STD_COUNT_5, Some(200)),
    fam!("ach_acc_code_97", "accuracy", "零 Bug 编码", "技术/编程词库完成 {n} 行准确率 ≥ 97% 的练习", "行", "code", None, MetricKey::CodeLinesGe97, S_STD_COUNT_5, Some(150)),
    fam!("ach_acc_num_98", "accuracy", "财务级数字", "数字词库完成 {n} 行准确率 ≥ 98% 的练习", "行", "hash", None, MetricKey::NumLinesGe98, S_STD_COUNT_5, Some(150)),
    fam!("ach_acc_sym_95", "accuracy", "符号精确", "符号词库完成 {n} 行准确率 ≥ 95% 的练习", "行", "puzzle", None, MetricKey::SymLinesGe95, S_STD_COUNT_5, Some(150)),
    fam!("ach_acc_shift_clean", "accuracy", "Shift 零误判", "累计完成 {n} 行含 Shift 键且零误判的练习", "行", "arrow-up-circle", None, MetricKey::ShiftCleanLines, S_STD_COUNT_10, Some(200)),
    fam!("ach_acc_long_perfect", "accuracy", "长句无瑕", "完成 {n} 行字符 ≥ 40 且 100% 零失误练习", "行", "scroll", None, MetricKey::LongPerfectLines, S_LONG_PERF, Some(60)),
    fam!("ach_acc_session_98", "accuracy", "整局稳如磐石", "单次 ≥ 5 行会话准确率 ≥ 98% 累计 {n} 局", "局", "medal", None, MetricKey::SessionsGe98, S_SESS_ACC, Some(50)),
    fam!("ach_acc_keystroke_99", "accuracy", "万键少错", "单日 ≥ 500 键且击键准度 ≥ 98% 累计 {n} 天", "天", "calendar-check", None, MetricKey::CleanDays98, S_CLEAN_DAYS, Some(30)),

    // ==================== streak (18) ====================
    fam!("ach_streak_checkins", "streak", "累计签到打卡", "累计完成 {n} 次每日签到打卡", "天", "calendar-check", Some("ach_streak_check_30"), MetricKey::TotalCheckins, S_CHECKINS, Some(60)),
    fam!("ach_streak_days", "streak", "连续打卡长跑", "历史最长连续练习或打卡达到 {n} 天", "天", "flame", Some("ach_streak_90"), MetricKey::BestStreakDays, S_STREAK, Some(60)),
    fam!("ach_daily_keys", "streak", "单日击键爆发", "单日累计击键达到 {n} 次", "键", "keyboard", Some("ach_daily_10000"), MetricKey::BestSingleDayKeys, S_DAILY_KEYS, None),
    fam!("ach_total_lines", "streak", "累计练习行数", "生涯累计完成 {n} 行练习", "行", "file-text", Some("ach_lines_1500"), MetricKey::TotalLines, S_TOTAL_LINES, Some(2_000)),
    fam!("ach_total_sessions", "streak", "会话打卡次数", "生涯累计完成 {n} 次有效练习会话", "次", "layers", None, MetricKey::TotalSessions, S_SESSIONS, Some(500)),
    fam!("ach_total_minutes", "streak", "专注敲击时长", "生涯累计专注练习时长达到 {n} 分钟", "分", "clock", None, MetricKey::TotalMinutes, S_MINUTES, Some(1_200)),
    fam!("ach_daily_lines", "streak", "单日行数纪录", "单日累计完成 {n} 行练习", "行", "bar-chart", None, MetricKey::BestSingleDayLines, S_DAY_LINES, None),
    fam!("ach_daily_goal_days", "streak", "每日目标达标", "累计 {n} 天达到当前每日击键目标", "天", "check-circle", None, MetricKey::DailyGoalDays, S_GOAL_DAYS, Some(60)),
    fam!("ach_weekly_full", "streak", "满周全勤", "同一自然周内 7 天全勤累计 {n} 周", "周", "award", None, MetricKey::FullWeeks, S_WEEKS_FULL, Some(12)),
    fam!("ach_monthly_active", "streak", "月度活跃常青", "任意自然月活跃 ≥ 20 天累计 {n} 个月", "月", "calendar", None, MetricKey::ActiveMonths20, S_MONTHS, None),
    fam!("ach_session_marathon", "streak", "持久耐力战", "单次练习会话时长达到 {n} 分钟", "分", "hourglass", None, MetricKey::LongestSessionMin, S_MARATHON_MIN, None),
    fam!("ach_session_lines", "streak", "单局耐力王", "单次练习会话累计完成 {n} 行", "行", "list", None, MetricKey::MaxSessionLines, S_SESS_LINES, None),
    fam!("ach_checkin_chest", "streak", "七日宝箱开启", "累计领取 {n} 次第 7 天签到宝箱", "次", "gift", None, MetricKey::CheckinChests, S_CHESTS, Some(12)),
    fam!("ach_streak_shield_used", "streak", "护盾续命", "累计使用连胜保护卡续写连胜 {n} 次", "次", "shield", None, MetricKey::ShieldsUsed, S_SHIELDS, None),
    fam!("ach_daily_double_goal", "streak", "双倍超额冲刺", "单日击键达每日目标 200% 累计 {n} 天", "天", "rocket", Some("ach_spec_double_goal"), MetricKey::DoubleGoalDays, S_DOUBLE_GOAL, Some(30)),
    fam!("ach_daily_triple_goal", "streak", "三倍极限日", "单日击键达每日目标 300% 累计 {n} 天", "天", "zap", None, MetricKey::TripleGoalDays, S_TRIPLE_GOAL, Some(15)),
    fam!("ach_total_chars", "streak", "累计输入字符", "生涯累计输入有效字符达到 {n} 字", "字", "type", None, MetricKey::TotalChars, S_CHARS, Some(500_000)),
    fam!("ach_consecutive_weeks", "streak", "跨周坚持", "连续 {n} 个自然周保持练习或打卡活跃", "周", "repeat", None, MetricKey::ConsecutiveWeeks, S_CONSEC_WEEKS, None),

    // ==================== finger (18) ====================
    fam!("ach_total_keys", "finger", "生涯有效击键", "生涯累计有效击键达到 {n} 次", "键", "hammer", Some("ach_keys_total_500k"), MetricKey::TotalKeystrokes, S_TOTAL_KEYS, Some(1_000_000)),
    fam!("ach_finger_all9", "finger", "九指均衡协同", "全部 9 根主击键手指均累计 ≥ {n} 次敲击", "键", "fingerprint", Some("ach_finger_all9_500"), MetricKey::All9FingersMin, S_ALL9, Some(3_000)),
    fam!("ach_finger_weak_drill", "finger", "直面弱项", "在「强化弱项」累计完成 {n} 行练习", "行", "bandage", Some("ach_finger_weak_drill"), MetricKey::WeakDrillLines, S_WEAK, Some(100)),
    fam!("ach_finger_pinky", "finger", "右小指征服", "在「右小指符号」完成 {n} 行且准度 ≥ 92%", "行", "hand", Some("ach_finger_pinky"), MetricKey::PinkyGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_lshift", "finger", "左 Shift 掌控", "在「左 Shift」完成 {n} 行且准度 ≥ 92%", "行", "arrow-up-circle", Some("ach_finger_lshift"), MetricKey::LShiftGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_rshift", "finger", "右 Shift 掌控", "在「右 Shift」完成 {n} 行且准度 ≥ 92%", "行", "arrow-up-circle", Some("ach_finger_rshift"), MetricKey::RShiftGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_num", "finger", "顶排数字盲打", "在「纯数字」完成 {n} 行且准度 ≥ 94%", "行", "hash", Some("ach_finger_num"), MetricKey::NumGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_sym_pure", "finger", "符号盲打专精", "在「纯符号」完成 {n} 行且准度 ≥ 92%", "行", "puzzle", Some("ach_finger_sym_pure"), MetricKey::SymPureGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_num_ladder", "finger", "数字回弹精熟", "在「数字回弹」完成 {n} 行且准度 ≥ 92%", "行", "ladder", Some("ach_finger_num_ladder"), MetricKey::NumLadderGoodLines, S_SPECIAL_LINES_5, Some(100)),
    fam!("ach_finger_mixed_all", "finger", "全键域统御", "在「综合混打」完成 {n} 行且准度 ≥ 94%", "行", "chess", Some("ach_finger_mixed_all"), MetricKey::MixedAllGoodLines, S_SPECIAL_LINES_10, Some(150)),
    fam!("ach_finger_l1_master", "finger", "左小指精炼", "左小指（左1）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerL1Keys, S_F_SMALL, Some(15_000)),
    fam!("ach_finger_l2_master", "finger", "左无名指精炼", "左无名指（左2）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerL2Keys, S_F_MID, Some(20_000)),
    fam!("ach_finger_l3_master", "finger", "左中指精炼", "左中指（左3）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerL3Keys, S_F_STRONG, Some(30_000)),
    fam!("ach_finger_l4_master", "finger", "左食指精炼", "左食指（左4）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerL4Keys, S_F_INDEX, Some(45_000)),
    fam!("ach_finger_r1_master", "finger", "右食指精炼", "右食指（右2）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerR2Keys, S_F_INDEX, Some(45_000)),
    fam!("ach_finger_r2_master", "finger", "右中指精炼", "右中指（右3）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerR3Keys, S_F_STRONG, Some(30_000)),
    fam!("ach_finger_r3_master", "finger", "右无名指精炼", "右无名指（右4）累计有效敲击 {n} 次", "键", "hand", None, MetricKey::FingerR4Keys, S_F_MID, Some(20_000)),
    fam!("ach_finger_same_finger", "finger", "同指连击克星", "同指连续按键正确命中累计 {n} 次", "次", "target", None, MetricKey::SameFingerCorrectKeys, S_SAME_F, Some(2_500)),

    // ==================== wordbank (18) ====================
    fam!("ach_bank_builtin", "wordbank", "内置词库探索", "完成 {n} 套不同内置词库", "套", "gem", Some("ach_bank_16"), MetricKey::BuiltinBanks, S_BANK_BUILTIN, None),
    fam!("ach_bank_all", "wordbank", "万卷藏书阁", "体验 {n} 套不同词库（含扩展词池）", "套", "map", Some("ach_bank_32"), MetricKey::AllBanks, S_BANK_ALL, None),
    fam!("ach_bank_zh_lines", "wordbank", "汉字行云", "在中文类词库累计完成 {n} 行", "行", "brush", Some("ach_bank_zh_50"), MetricKey::ZhLines, S_BANK_ZH_EN, Some(500)),
    fam!("ach_bank_en_lines", "wordbank", "英文如流", "在英文类词库累计完成 {n} 行", "行", "book", Some("ach_bank_en_50"), MetricKey::EnLines, S_BANK_ZH_EN, Some(500)),
    fam!("ach_bank_bilingual", "wordbank", "中英双修", "中文与英文词库各累计完成 {n} 行", "行", "languages", Some("ach_bank_bilingual"), MetricKey::BilingualMinLines, S_BANK_BI, Some(200)),
    fam!("ach_bank_poetry_lines", "wordbank", "诗韵指尖", "在诗词成语类词库累计完成 {n} 行", "行", "scroll", Some("ach_bank_poetry_30"), MetricKey::PoetryLines, S_BANK_POET, Some(150)),
    fam!("ach_bank_idioms", "wordbank", "出口成章", "在四字成语词库累计完成 {n} 行", "行", "feather", Some("ach_bank_idioms"), MetricKey::IdiomLines, S_BANK_POET, Some(150)),
    fam!("ach_bank_quotes", "wordbank", "名言拾萃", "在英文名言/格言词库累计完成 {n} 行", "行", "quote", Some("ach_bank_quotes"), MetricKey::QuoteLines, S_BANK_POET, Some(150)),
    fam!("ach_bank_dev_lines", "wordbank", "码上生花", "在代码/技术类词库累计完成 {n} 行", "行", "monitor", Some("ach_bank_dev_50"), MetricKey::DevLines, S_BANK_DEV, Some(300)),
    fam!("ach_bank_benchmark", "wordbank", "全能体检官", "在「全面测试」累计完成 {n} 题", "题", "clipboard", Some("ach_bank_benchmark_60"), MetricKey::BenchmarkLines, S_BANK_BENCH, Some(240)),
    fam!("ach_bank_punct", "wordbank", "标点大师", "在「标点符号」词库累计完成 {n} 行", "行", "type", None, MetricKey::PunctLines, S_STD_COUNT_5, Some(150)),
    fam!("ach_bank_num_sym", "wordbank", "数符交叉", "在「数字与符号」词库累计完成 {n} 行", "行", "hash", None, MetricKey::NumSymLines, S_STD_COUNT_5, Some(150)),
    fam!("ach_bank_zh_tech", "wordbank", "中文技术专精", "在「中文技术」词库累计完成 {n} 行", "行", "cpu", None, MetricKey::ZhTechLines, S_STD_COUNT_5, Some(150)),
    fam!("ach_bank_en_tech", "wordbank", "英文编程专精", "在「英文编程」词库累计完成 {n} 行", "行", "code", None, MetricKey::EnTechLines, S_STD_COUNT_5, Some(150)),
    fam!("ach_bank_zh_words", "wordbank", "高频中文词", "在「中文高频词」词库累计完成 {n} 行", "行", "book-open", None, MetricKey::ZhWordsLines, S_STD_COUNT_10, Some(200)),
    fam!("ach_bank_en_words", "wordbank", "高频英文词", "在「英文高频词」词库累计完成 {n} 行", "行", "book-open", None, MetricKey::EnWordsLines, S_STD_COUNT_10, Some(200)),
    fam!("ach_bank_variety_day", "wordbank", "单日百花齐放", "单日体验 {n} 套不同词库", "套", "compass", None, MetricKey::MaxDailyBanks, S_BANK_VARIETY, None),
    fam!("ach_bank_custom", "wordbank", "定制词库达人", "在自定义或扩展词库累计完成 {n} 行", "行", "folder-heart", None, MetricKey::CustomBankLines, S_STD_COUNT_5, Some(200)),

    // ==================== hidden (12) ====================
    fam!("ach_spec_lunch_break", "hidden", "午休小练", "在 12:00–13:59 午间时段完成 {n} 行练习", "行", "sandwich", Some("ach_spec_lunch_break"), MetricKey::LunchLines, S_TIME_1, Some(100)),
    fam!("ach_spec_evening", "hidden", "晚间专注", "在 19:00–21:59 晚间时段完成 {n} 行练习", "行", "sunset", Some("ach_spec_evening"), MetricKey::EveningLines, S_TIME_EVE, Some(150)),
    fam!("ach_spec_night_owl", "hidden", "深夜敲击者", "在 23:00–04:59 深夜时段完成 {n} 行练习", "行", "moon", Some("ach_spec_night_owl"), MetricKey::NightOwlLines, S_TIME_1, None),
    fam!("ach_spec_early_bird", "hidden", "晨间唤醒者", "在 05:00–07:59 清晨时段完成 {n} 行练习", "行", "sunrise", Some("ach_spec_early_bird"), MetricKey::EarlyBirdLines, S_TIME_1, Some(100)),
    fam!("ach_spec_weekend_warrior", "hidden", "周末不停键", "在周六或周日累计完成 {n} 行练习", "行", "gamepad", Some("ach_spec_weekend_warrior"), MetricKey::WeekendLines, S_WEEKEND, Some(250)),
    fam!("ach_spec_dual_end", "hidden", "双端联动", "VS Code 插件与桌面端各完成 {n} 行练习", "行", "link", Some("ach_spec_dual_end"), MetricKey::DualEndMinLines, S_DUAL, None),
    fam!("ach_shop_unlocked", "hidden", "典藏鉴赏家", "在键力商店累计解锁 {n} 件商品", "件", "gift", Some("ach_spec_collector_12"), MetricKey::ShopUnlockedTotal, S_SHOP_ALL, None),
    fam!("ach_shop_key_effects", "hidden", "特效收藏家", "在商店解锁 {n} 款按键特效", "款", "sparkles", None, MetricKey::ShopKeyEffects, S_SHOP_FX, None),
    fam!("ach_shop_keyboards", "hidden", "键盘收藏家", "在键盘工坊解锁 {n} 把键盘样式", "把", "keyboard", None, MetricKey::ShopKeyboards, S_SHOP_KBD, None),
    fam!("ach_shop_sounds", "hidden", "轴音发烧友", "在商店解锁 {n} 套键盘音色", "套", "volume-2", None, MetricKey::ShopSounds, S_SHOP_SND, None),
    fam!("ach_shop_materials_themes", "hidden", "桌搭美学师", "累计解锁 {n} 件手部材质/桌面主题/段位框", "件", "palette", None, MetricKey::ShopOtherCosmetics, S_SHOP_OTHER, None),
    fam!("ach_spec_full_loadout", "hidden", "满配大师", "同时装备 {n} 个非默认付费外观槽位", "槽", "crown", None, MetricKey::EquippedNonDefaultSlots, S_LOADOUT, None),
];

fn roman(stage: u32) -> String {
    match stage {
        1 => "I",
        2 => "II",
        3 => "III",
        4 => "IV",
        5 => "V",
        6 => "VI",
        7 => "VII",
        8 => "VIII",
        9 => "IX",
        10 => "X",
        11 => "XI",
        12 => "XII",
        _ => return stage.to_string(),
    }
    .to_string()
}

pub type StageSpecResolved = (i64, i64, i64, &'static str, Option<&'static str>, bool);

pub fn stage_spec_for(fam: &AchievementFamilyDef, stage: u32) -> Option<StageSpecResolved> {
    let idx = stage.checked_sub(1)? as usize;
    if let Some(st) = fam.stages.get(idx) {
        return Some((st.target, st.xp, st.coin, st.rarity, st.title_override, false));
    }
    let step = fam.repeat_step?;
    let last = fam.stages.last()?;
    let k = (idx - (fam.stages.len() - 1)) as i64;
    let target = last.target.saturating_add(k.saturating_mul(step));
    // Flat, non-inflationary prestige stipend for ∞ loops (0 RP so ranks stay healthy)
    Some((target, 0, 60, "legendary", None, true))
}

fn is_stage_reached(fam: &AchievementFamilyDef, current: i64, target: i64) -> bool {
    if fam.lower_is_better {
        current > 0 && current <= target
    } else {
        current >= target
    }
}

pub fn build_claimed_stage_lookup(claimed_keys: &HashSet<String>) -> HashSet<(String, u32)> {
    let mut set = HashSet::new();
    for k in claimed_keys {
        if let Some(rest) = k.strip_prefix("achievement:") {
            if let Some((fid, s_part)) = rest.rsplit_once(":s") {
                if let Ok(st) = s_part.parse::<u32>() {
                    if st >= 1 {
                        set.insert((fid.to_string(), st));
                        continue;
                    }
                }
            }
            for (legacy_id, (fid, st)) in LEGACY_ACH_STAGE_MAP {
                if rest == legacy_id {
                    set.insert((fid.to_string(), st));
                    break;
                }
            }
        }
    }
    set
}

fn format_num(n: i64) -> String {
    let s = n.abs().to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().rev().enumerate() {
        if i > 0 && i % 3 == 0 {
            out.push(',');
        }
        out.push(ch);
    }
    if n < 0 {
        out.push('-');
    }
    out.chars().rev().collect()
}

fn build_claimed_stage_map<'a>(
    claimed_keys: &'a HashSet<String>,
) -> HashMap<&'a str, HashSet<u32>> {
    let mut map: HashMap<&'a str, HashSet<u32>> = HashMap::new();
    for k in claimed_keys {
        if let Some(rest) = k.strip_prefix("achievement:") {
            if let Some((fid, s_part)) = rest.rsplit_once(":s") {
                if let Ok(st) = s_part.parse::<u32>() {
                    if st >= 1 {
                        map.entry(fid).or_default().insert(st);
                        continue;
                    }
                }
            }
            for (legacy_id, (fid, st)) in LEGACY_ACH_STAGE_MAP {
                if rest == legacy_id {
                    map.entry(fid).or_default().insert(st);
                    break;
                }
            }
        }
    }
    map
}

pub fn evaluate_staged_achievements(
    metrics: &AchievementMetrics,
    claimed_keys: &HashSet<String>,
) -> Vec<AchievementItem> {
    let claimed_map = build_claimed_stage_map(claimed_keys);
    let mut out = Vec::with_capacity(ACHIEVEMENT_FAMILIES.len());

    for fam in &ACHIEVEMENT_FAMILIES {
        let raw_val = metrics.get(fam.metric);
        let finite_len = fam.stages.len() as u32;
        let is_repeatable = fam.repeat_step.is_some();
        let fam_claimed = claimed_map.get(fam.id);

        // Count claimed stages & earned totals via O(1) per-family map lookup
        let mut claimed_count: u32 = 0;
        let mut total_xp_earned = 0i64;
        let mut total_coins_earned = 0i64;
        let mut max_claimed_stage: u32 = 0;

        if let Some(stages) = fam_claimed {
            claimed_count = stages.len() as u32;
            for &st in stages {
                if st > max_claimed_stage {
                    max_claimed_stage = st;
                }
                if let Some((_, xp, coin, _, _, _)) = stage_spec_for(fam, st) {
                    total_xp_earned += xp;
                    total_coins_earned += coin;
                }
            }
        }

        // Walk stages from 1 upwards to find:
        // - first claimable stage (reached && not claimed)
        // - first unreached AND unclaimed stage (never break past claimed stages on non-monotonic metrics)
        // - total pending claimable count
        let scan_cap: u32 = if is_repeatable {
            max_claimed_stage.max(finite_len).saturating_add(40)
        } else {
            finite_len
        };

        let mut first_claimable: Option<u32> = None;
        let mut first_locked: Option<u32> = None;
        let mut pending_count: u32 = 0;

        for st in 1..=scan_cap {
            let Some((target, _, _, _, _, _)) = stage_spec_for(fam, st) else {
                break;
            };
            let reached = is_stage_reached(fam, raw_val, target);
            let is_claimed = fam_claimed.is_some_and(|s| s.contains(&st));
            if reached && !is_claimed {
                if first_claimable.is_none() {
                    first_claimable = Some(st);
                }
                pending_count += 1;
            } else if !reached && !is_claimed {
                if first_locked.is_none() {
                    first_locked = Some(st);
                }
                if is_repeatable && st >= finite_len && st > max_claimed_stage {
                    break;
                }
            }
        }

        let all_finite_claimed = !is_repeatable && claimed_count >= finite_len;
        let display_stage: u32 = if let Some(st) = first_claimable {
            st
        } else if all_finite_claimed {
            finite_len
        } else if let Some(st) = first_locked {
            st
        } else {
            max_claimed_stage.max(1)
        };

        let (target, xp_reward, coin_reward, rarity, title_override, _is_rep) =
            stage_spec_for(fam, display_stage).unwrap_or((1, 0, 0, "common", None, false));
        let claim_key = format!("achievement:{}:s{}", fam.id, display_stage);
        let stage_reached = is_stage_reached(fam, raw_val, target);
        let stage_claimed = fam_claimed.is_some_and(|s| s.contains(&display_stage));

        // Build compact stage ladder for UI inspection (up to current + 2 ahead, capped sensibly)
        let preview_end: u32 = if is_repeatable {
            display_stage.max(finite_len).min(display_stage.saturating_add(2)).max(finite_len.min(6))
        } else {
            finite_len
        };
        let mut stage_progress = Vec::with_capacity(preview_end as usize);
        for st in 1..=preview_end {
            let Some((st_target, st_xp, st_coin, st_rar, _, st_is_rep)) = stage_spec_for(fam, st)
            else {
                break;
            };
            let st_claimed = fam_claimed.is_some_and(|s| s.contains(&st));
            let st_reached = is_stage_reached(fam, raw_val, st_target);
            let status = if st_claimed {
                "claimed"
            } else if st_reached {
                "claimable"
            } else {
                "locked"
            };
            stage_progress.push(AchievementStageInfo {
                stage: st,
                target: st_target,
                xp_reward: st_xp,
                coin_reward: st_coin,
                rarity: st_rar.to_string(),
                status: status.to_string(),
                is_repeat: st_is_rep,
            });
        }

        let title = if let Some(ov) = title_override {
            ov.to_string()
        } else if display_stage > finite_len {
            format!("{} · 轮回 {}", fam.title, display_stage - finite_len)
        } else {
            format!("{} · 阶段 {}", fam.title, roman(display_stage))
        };
        let stage_label = if is_repeatable {
            format!("阶段 {} / ∞", roman(display_stage))
        } else {
            format!("阶段 {} / {}", roman(display_stage), finite_len)
        };
        let description = fam.desc_tmpl.replace("{n}", &format_num(target));

        let shown_current = if fam.lower_is_better {
            raw_val.max(0)
        } else {
            raw_val.max(0).min(target)
        };

        out.push(AchievementItem {
            id: fam.id.to_string(),
            claim_key,
            category: fam.category.to_string(),
            rarity: rarity.to_string(),
            title,
            description,
            icon: fam.icon.to_string(),
            current: shown_current,
            target,
            unlocked: stage_reached,
            claimed: stage_claimed,
            xp_reward,
            coin_reward,
            stage: display_stage,
            max_stage: if is_repeatable { None } else { Some(finite_len) },
            is_repeatable,
            stage_label,
            unit: fam.unit.to_string(),
            lower_is_better: fam.lower_is_better,
            legacy_icon_id: fam.legacy_icon_id.map(str::to_string),
            pending_stage_count: pending_count,
            claimed_stage_count: claimed_count,
            total_xp_earned,
            total_coins_earned,
            stage_progress,
        });
    }

    out
}

/// Resolves a specific staged claim_key (`achievement:<family_id>:s<stage>`) and verifies
/// it is reached and not already claimed (including legacy aliases).
pub fn resolve_single_stage_claim(
    claim_key: &str,
    metrics: &AchievementMetrics,
    claimed_keys: &HashSet<String>,
) -> Option<Result<(String, i64, i64), String>> {
    let rest = claim_key.strip_prefix("achievement:")?;
    let (fid, stage) = if let Some((f, sp)) = rest.rsplit_once(":s") {
        let st = match sp.parse::<u32>() {
            Ok(v) if v >= 1 => v,
            _ => return Some(Err(format!("无效的成就阶段键: {}", claim_key))),
        };
        (f, st)
    } else if let Some((_, (f, st))) = LEGACY_ACH_STAGE_MAP.iter().find(|(k, _)| *k == rest) {
        (*f, *st)
    } else {
        return None;
    };

    let fam = ACHIEVEMENT_FAMILIES.iter().find(|f| f.id == fid)?;
    let (target, xp, coin, _, title_ov, _) = stage_spec_for(fam, stage)?;
    let claimed_stages = build_claimed_stage_lookup(claimed_keys);
    if claimed_stages.contains(&(fid.to_string(), stage)) {
        return Some(Err("该成就阶段已领取".to_string()));
    }
    let raw_val = metrics.get(fam.metric);
    if !is_stage_reached(fam, raw_val, target) {
        return Some(Err("尚未达成该成就阶段条件".to_string()));
    }
    let label = title_ov
        .map(str::to_string)
        .unwrap_or_else(|| format!("{} · 阶段 {}", fam.title, roman(stage)));
    Some(Ok((label, xp, coin)))
}

/// Returns all currently claimable stages for one achievement family.
pub fn resolve_family_claimable_stages(
    family_id: &str,
    metrics: &AchievementMetrics,
    claimed_keys: &HashSet<String>,
) -> Result<Vec<(String, String, i64, i64)>, String> {
    let fam = ACHIEVEMENT_FAMILIES
        .iter()
        .find(|f| f.id == family_id)
        .ok_or_else(|| format!("未找到成就家族: {}", family_id))?;
    let claimed_stages = build_claimed_stage_lookup(claimed_keys);
    let raw_val = metrics.get(fam.metric);
    let finite_len = fam.stages.len() as u32;
    let is_rep = fam.repeat_step.is_some();
    let max_claimed = claimed_stages
        .iter()
        .filter(|(f, _)| f == family_id)
        .map(|(_, s)| *s)
        .max()
        .unwrap_or(0);
    let scan_cap = if is_rep {
        max_claimed.max(finite_len).saturating_add(40)
    } else {
        finite_len
    };

    let mut out = Vec::new();
    for st in 1..=scan_cap {
        let Some((target, xp, coin, _, title_ov, _)) = stage_spec_for(fam, st) else {
            break;
        };
        if !is_stage_reached(fam, raw_val, target) {
            if !is_rep || st >= finite_len {
                break;
            }
            continue;
        }
        if !claimed_stages.contains(&(family_id.to_string(), st)) {
            let ck = format!("achievement:{}:s{}", family_id, st);
            let label = title_ov
                .map(str::to_string)
                .unwrap_or_else(|| format!("{} · 阶段 {}", fam.title, roman(st)));
            out.push((ck, label, xp, coin));
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn non_monotonic_metrics_skip_claimed_stages_and_show_fully_claimed() {
        // Suppose user previously reached 140ms (claimed stages 1..=3) and regressed to 280ms
        let mut metrics = AchievementMetrics {
            median_latency_ms: 280,
            ..Default::default()
        };
        let mut claimed = HashSet::new();
        for st in 1..=3 {
            claimed.insert(format!("achievement:ach_speed_low_latency:s{}", st));
        }
        let items = evaluate_staged_achievements(&metrics, &claimed);
        let lat = items.iter().find(|a| a.id == "ach_speed_low_latency").unwrap();
        assert_eq!(lat.stage, 4, "must skip claimed stages 1..=3 even when regressed");
        assert!(!lat.claimed);
        assert_eq!(lat.stage_progress[0].status, "claimed");
        assert_eq!(lat.stage_progress[1].status, "claimed");
        assert_eq!(lat.stage_progress[2].status, "claimed");
        assert_eq!(lat.stage_progress[3].status, "locked");

        // When all finite stages are claimed on a non-monotonic metric, show final stage as claimed
        metrics.career_acc_pct = 80;
        let mut all_claimed = HashSet::new();
        let acc_fam = ACHIEVEMENT_FAMILIES.iter().find(|f| f.id == "ach_acc_career").unwrap();
        for st in 1..=(acc_fam.stages.len() as u32) {
            all_claimed.insert(format!("achievement:ach_acc_career:s{}", st));
        }
        let items2 = evaluate_staged_achievements(&metrics, &all_claimed);
        let acc = items2.iter().find(|a| a.id == "ach_acc_career").unwrap();
        assert_eq!(acc.stage, acc_fam.stages.len() as u32);
        assert!(acc.claimed);

        // EquippedNonDefaultSlots: stage 1 & 2 claimed, currently 0 equipped -> show stage 3
        let mut eq_claimed = HashSet::new();
        eq_claimed.insert("achievement:ach_spec_full_loadout:s1".to_string());
        eq_claimed.insert("achievement:ach_spec_full_loadout:s2".to_string());
        let items3 = evaluate_staged_achievements(&metrics, &eq_claimed);
        let eq = items3.iter().find(|a| a.id == "ach_spec_full_loadout").unwrap();
        assert_eq!(eq.stage, 3);
        assert!(!eq.claimed);
    }
}
