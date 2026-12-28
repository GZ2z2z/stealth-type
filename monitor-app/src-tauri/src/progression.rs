use crate::achievements::{
    evaluate_staged_achievements, resolve_family_claimable_stages, resolve_single_stage_claim,
    AchievementMetrics, AchievementStageInfo,
};
use crate::catalog::REWARD_CATALOG;
use crate::db::AppDb;
use crate::stats::{compute_streak, date_string_from_ts, get_settings, local_date_start_ms};
use crate::wordbanks::{self, WordbankItem};
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Timelike};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::path::Path;
use uuid::Uuid;

const BUILTIN_16_BANKS: [&str; 16] = [
    "num-pure",
    "sym-pure",
    "num-ladder",
    "pinky-symbols",
    "right-shift",
    "left-shift",
    "zh-common",
    "zh-words",
    "zh-literature",
    "zh-tech",
    "en-common",
    "en-words",
    "en-tech",
    "punct-zh-en",
    "numbers-symbols",
    "mixed-all",
];

const SPECIAL_DRILL_BANKS: [&str; 7] = [
    "weak-drill",
    "num-pure",
    "sym-pure",
    "num-ladder",
    "pinky-symbols",
    "right-shift",
    "left-shift",
];

const ZH_BANKS: [&str; 4] = ["zh-common", "zh-words", "zh-literature", "zh-tech"];
const EN_BANKS: [&str; 3] = ["en-common", "en-words", "en-tech"];
const MAIN_9_FINGERS: [&str; 9] = ["左1", "左2", "左3", "左4", "右1", "右2", "右3", "右4", "右5"];

const CHECKIN_REWARDS: [(i64, i64); 7] = [
    (60, 20),
    (80, 25),
    (100, 30),
    (120, 40),
    (140, 50),
    (160, 60),
    (300, 150),
];

struct ExamSpec {
    bank_ids: &'static [&'static str],
    min_cpm: f64,
    min_accuracy: f64,
    xp_reward: i64,
    coin_reward: i64,
    description: &'static str,
}

struct TierDef {
    id: &'static str,
    name: &'static str,
    title: &'static str,
    min_rp: i64,
    has_divisions: bool,
    color_token: &'static str,
    exam: Option<ExamSpec>,
}

const SILVER_BANKS: &[&str] = &["zh-common", "en-words", "num-pure", "punct-zh-en"];
const GOLD_BANKS: &[&str] = &[
    "zh-words",
    "en-common",
    "num-ladder",
    "pinky-symbols",
    "punct-zh-en",
];
const PLATINUM_BANKS: &[&str] = &[
    "zh-common",
    "en-tech",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];
const DIAMOND_BANKS: &[&str] = &[
    "zh-tech",
    "en-common",
    "zh-literature",
    "sym-pure",
    "punct-zh-en",
    "mixed-all",
];
const MASTER_BANKS: &[&str] = &[
    "zh-tech",
    "en-tech",
    "num-pure",
    "sym-pure",
    "right-shift",
    "left-shift",
    "zh-literature",
    "mixed-all",
];
const GRANDMASTER_BANKS: &[&str] = &[
    "zh-literature",
    "en-tech",
    "pinky-symbols",
    "num-ladder",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];
const CHALLENGER_BANKS: &[&str] = &[
    "zh-tech",
    "en-tech",
    "zh-literature",
    "en-common",
    "num-pure",
    "sym-pure",
    "right-shift",
    "left-shift",
    "numbers-symbols",
    "mixed-all",
];

const RANK_TIERS: [TierDef; 8] = [
    TierDef {
        id: "bronze",
        name: "青铜",
        title: "键海启程",
        min_rp: 0,
        has_divisions: true,
        color_token: "tier-bronze",
        exam: None,
    },
    TierDef {
        id: "silver",
        name: "白银",
        title: "盲打初成",
        min_rp: 5_000,
        has_divisions: true,
        color_token: "tier-silver",
        exam: Some(ExamSpec {
            bank_ids: SILVER_BANKS,
            min_cpm: 100.0,
            min_accuracy: 0.88,
            xp_reward: 180,
            coin_reward: 80,
            description: "4 行综合考核（中英、纯数字、标点）· 均速 ≥ 100 CPM 且一次准确率 ≥ 88%",
        }),
    },
    TierDef {
        id: "gold",
        name: "黄金",
        title: "十指律动",
        min_rp: 15_000,
        has_divisions: true,
        color_token: "tier-gold",
        exam: Some(ExamSpec {
            bank_ids: GOLD_BANKS,
            min_cpm: 140.0,
            min_accuracy: 0.91,
            xp_reward: 260,
            coin_reward: 120,
            description: "5 行综合考核（中英、数字回弹、小指符号、标点）· 均速 ≥ 140 CPM 且一次准确率 ≥ 91%",
        }),
    },
    TierDef {
        id: "platinum",
        name: "铂金",
        title: "全域行者",
        min_rp: 35_000,
        has_divisions: true,
        color_token: "tier-platinum",
        exam: Some(ExamSpec {
            bank_ids: PLATINUM_BANKS,
            min_cpm: 185.0,
            min_accuracy: 0.93,
            xp_reward: 360,
            coin_reward: 160,
            description: "6 行全区考核（中英编程、左右 Shift、数符、混打）· 均速 ≥ 185 CPM 且一次准确率 ≥ 93%",
        }),
    },
    TierDef {
        id: "diamond",
        name: "钻石",
        title: "稳健熟手",
        min_rp: 80_000,
        has_divisions: true,
        color_token: "tier-diamond",
        exam: Some(ExamSpec {
            bank_ids: DIAMOND_BANKS,
            min_cpm: 230.0,
            min_accuracy: 0.945,
            xp_reward: 500,
            coin_reward: 220,
            description: "6 行日常综合考核（约 46 WPM）· 均速 ≥ 230 CPM 且一次准确率 ≥ 94.5%",
        }),
    },
    TierDef {
        id: "master",
        name: "大师",
        title: "疾风高手",
        min_rp: 160_000,
        has_divisions: true,
        color_token: "tier-master",
        exam: Some(ExamSpec {
            bank_ids: MASTER_BANKS,
            min_cpm: 290.0,
            min_accuracy: 0.955,
            xp_reward: 750,
            coin_reward: 320,
            description: "8 行高速全维考核（约 58 WPM 疾风标准）· 均速 ≥ 290 CPM 且一次准确率 ≥ 95.5%",
        }),
    },
    TierDef {
        id: "grandmaster",
        name: "宗师",
        title: "无影宗师",
        min_rp: 300_000,
        has_divisions: true,
        color_token: "tier-grandmaster",
        exam: Some(ExamSpec {
            bank_ids: GRANDMASTER_BANKS,
            min_cpm: 360.0,
            min_accuracy: 0.965,
            xp_reward: 1_200,
            coin_reward: 500,
            description: "8 行专家级全能考核（约 72 WPM）· 均速 ≥ 360 CPM 且一次准确率 ≥ 96.5%",
        }),
    },
    TierDef {
        id: "challenger",
        name: "王者",
        title: "键道王者",
        min_rp: 500_000,
        has_divisions: false,
        color_token: "tier-challenger",
        exam: Some(ExamSpec {
            bank_ids: CHALLENGER_BANKS,
            min_cpm: 450.0,
            min_accuracy: 0.975,
            xp_reward: 2_500,
            coin_reward: 1_000,
            description: "10 行巅峰大满贯考核（约 90 WPM 顶尖水准）· 均速 ≥ 450 CPM 且一次准确率 ≥ 97.5%",
        }),
    },
];

fn exam_bank_label(bank_id: &str) -> &'static str {
    match bank_id {
        "num-pure" => "纯数字",
        "sym-pure" => "纯符号",
        "num-ladder" => "数字回弹",
        "pinky-symbols" => "右小指符号",
        "right-shift" => "右 Shift",
        "left-shift" => "左 Shift",
        "zh-common" => "中文常用",
        "zh-words" => "中文高频词",
        "zh-literature" => "诗词成语",
        "zh-tech" => "中文技术",
        "en-common" => "英文常用",
        "en-words" => "英文高频词",
        "en-tech" => "英文编程",
        "punct-zh-en" => "标点符号",
        "numbers-symbols" => "数字与符号",
        "mixed-all" => "综合混打",
        "weak-drill" => "强化弱项",
        _ => "自定义词库",
    }
}

// Reward catalog lives in `crate::catalog::REWARD_CATALOG` (188 items across 7 categories).

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankInfo {
    pub tier_id: String,
    pub tier_name: String,
    pub division: String,
    pub title: String,
    pub rp: i64,
    pub next_tier_rp: i64,
    pub progress: f64,
    pub color_token: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankTierInfo {
    pub tier_id: String,
    pub name: String,
    pub title: String,
    pub min_rp: i64,
    pub unlocked: bool,
    pub current: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PassedRankExam {
    pub target_tier_id: String,
    pub passed_at: i64,
    pub best_cpm: f64,
    pub best_accuracy: f64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSummary {
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub required_rp: i64,
    pub current_rp: i64,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub line_count: usize,
    pub bank_ids: Vec<String>,
    pub bank_labels: Vec<String>,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub description: String,
    pub eligible: bool,
    pub blocked_by_exam: bool,
    pub passed: bool,
    pub best_cpm: Option<f64>,
    pub best_accuracy: Option<f64>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSession {
    pub exam_id: String,
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub description: String,
    pub bank_ids: Vec<String>,
    pub bank_labels: Vec<String>,
    pub items: Vec<WordbankItem>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamSubmission {
    pub target_tier_id: String,
    pub avg_cpm: f64,
    pub accuracy: f64,
    #[serde(default)]
    pub keystroke_accuracy: f64,
    #[serde(default)]
    pub total_keystrokes: i64,
    #[serde(default)]
    pub duration_ms: i64,
    pub lines_completed: usize,
    #[serde(default)]
    pub session_id: Option<String>,
    #[serde(default)]
    pub exam_id: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct StoredExamOutcome {
    passed: bool,
    promoted: bool,
    target_tier_id: String,
    target_tier_name: String,
    target_title: String,
    min_cpm: f64,
    min_accuracy: f64,
    actual_cpm: f64,
    actual_accuracy: f64,
    xp_awarded: i64,
    coins_awarded: i64,
    message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankExamResult {
    pub passed: bool,
    pub promoted: bool,
    pub target_tier_id: String,
    pub target_tier_name: String,
    pub target_title: String,
    pub min_cpm: f64,
    pub min_accuracy: f64,
    pub actual_cpm: f64,
    pub actual_accuracy: f64,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub message: String,
    pub progression: ProgressionOverview,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckinDayStatus {
    pub day: i64,
    pub label: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub is_bonus_chest: bool,
    pub status: String,
    pub date: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QuestItem {
    pub id: String,
    pub claim_key: String,
    pub scope: String,
    pub title: String,
    pub description: String,
    pub current: i64,
    pub target: i64,
    pub unit: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub completed: bool,
    pub claimed: bool,
    pub target_bank_id: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MilestoneItem {
    pub id: String,
    pub claim_key: String,
    pub title: String,
    pub description: String,
    pub subtitle: String,
    pub category: String,
    pub current: i64,
    pub target: i64,
    pub unit: String,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub unlocked: bool,
    pub completed: bool,
    pub claimed: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AchievementItem {
    pub id: String,
    pub claim_key: String,
    pub category: String,
    pub rarity: String,
    pub title: String,
    pub description: String,
    pub icon: String,
    pub current: i64,
    pub target: i64,
    pub unlocked: bool,
    pub claimed: bool,
    pub xp_reward: i64,
    pub coin_reward: i64,
    pub stage: u32,
    pub max_stage: Option<u32>,
    pub is_repeatable: bool,
    pub stage_label: String,
    pub unit: String,
    pub lower_is_better: bool,
    pub legacy_icon_id: Option<String>,
    pub pending_stage_count: u32,
    pub claimed_stage_count: u32,
    pub total_xp_earned: i64,
    pub total_coins_earned: i64,
    pub stage_progress: Vec<AchievementStageInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardItem {
    pub id: String,
    pub category: String,
    pub rarity: String,
    pub name: String,
    pub description: String,
    pub cost_coins: i64,
    pub unlocked: bool,
    pub equipped: bool,
    pub repeatable: bool,
    pub preview_token: String,
    pub unlock_requirement: Option<String>,
    pub series_tag: Option<String>,
    pub badge_text: Option<String>,
    pub sort_order: i32,
    pub is_limited: bool,
    pub is_active: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedCosmetics {
    pub hand_material: String,
    pub desk_theme: String,
    pub sound_pack: String,
    pub rank_frame: String,
    pub key_effect: String,
    pub keyboard_style: String,
}

impl Default for EquippedCosmetics {
    fn default() -> Self {
        Self {
            hand_material: "frost".to_string(),
            desk_theme: "porcelain".to_string(),
            sound_pack: "thock".to_string(),
            rank_frame: "default".to_string(),
            key_effect: "none".to_string(),
            keyboard_style: "kbd_3d_studio".to_string(),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionOverview {
    pub total_xp: i64,
    pub level: i64,
    pub level_xp: i64,
    pub level_next_xp: i64,
    pub coins: i64,
    pub streak_days: i64,
    pub best_streak_days: i64,
    pub streak_shields: i64,
    pub growth_started_at: i64,
    pub checked_in_today: bool,
    pub checkin_cycle_day: i64,
    pub checkin_week: Vec<CheckinDayStatus>,
    pub rank: RankInfo,
    pub rank_ladder: Vec<RankTierInfo>,
    pub next_exam: Option<RankExamSummary>,
    pub passed_exams: Vec<PassedRankExam>,
    pub daily_quests: Vec<QuestItem>,
    pub weekly_quests: Vec<QuestItem>,
    pub milestones: Vec<MilestoneItem>,
    pub achievements: Vec<AchievementItem>,
    pub rewards: Vec<RewardItem>,
    pub equipped: EquippedCosmetics,
    pub unclaimed_count: i64,
    pub unclaimed_quest_count: usize,
    pub unclaimed_milestone_count: usize,
    pub unclaimed_achievement_count: usize,
    pub unclaimed_achievement_stage_count: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimResult {
    pub progression: ProgressionOverview,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub message: String,
}

// --- Cloud Sync Progression Contract (exact match with sync-server #64/#86) ---

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckinSyncRecord {
    pub date: String,
    pub claimed_at: i64,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub streak_day: i64,
    pub used_shield: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaimedRewardSyncRecord {
    pub claim_key: String,
    pub kind: String,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub claimed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnlockedItemSyncRecord {
    pub item_id: String,
    pub category: String,
    pub cost_coins: i64,
    pub unlocked_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedSlotSyncRecord {
    pub item_id: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct StreakShieldsSync {
    pub count: i64,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionSyncState {
    #[serde(default)]
    pub growth_started_at: i64,
    #[serde(default)]
    pub growth_coin_credit: i64,
    #[serde(default)]
    pub consumable_spent: i64,
    #[serde(default)]
    pub checkins: Vec<CheckinSyncRecord>,
    #[serde(default)]
    pub claimed_rewards: Vec<ClaimedRewardSyncRecord>,
    #[serde(default)]
    pub unlocked_items: Vec<UnlockedItemSyncRecord>,
    #[serde(default)]
    pub equipped_items: HashMap<String, EquippedSlotSyncRecord>,
    #[serde(default)]
    pub streak_shields: StreakShieldsSync,
    #[serde(default)]
    pub passed_exams: Vec<PassedRankExam>,
}

fn find_tier_index(tier_id: &str) -> Option<usize> {
    RANK_TIERS.iter().position(|t| t.id == tier_id)
}

fn compute_level(total_xp: i64) -> (i64, i64, i64) {
    let mut level = 1i64;
    let mut remaining = total_xp.max(0);
    loop {
        let needed = 250 + (level - 1) * 75;
        if remaining < needed || level >= 999 {
            return (level, remaining, needed);
        }
        remaining -= needed;
        level += 1;
    }
}

/// Dual-gate 8-tier rank computation:
/// You advance sequentially from `bronze` into tier `k` ONLY when BOTH:
/// 1) `rp >= RANK_TIERS[k].min_rp` AND
/// 2) `passed_exams` contains `RANK_TIERS[k].id`.
fn compute_rank(
    rp: i64,
    passed_exams_map: &HashMap<String, PassedRankExam>,
) -> (RankInfo, Vec<RankTierInfo>, Option<RankExamSummary>) {
    let rp = rp.max(0);
    let mut tier_idx = 0usize;
    for (idx, tier) in RANK_TIERS.iter().enumerate().skip(1) {
        if rp >= tier.min_rp && passed_exams_map.contains_key(tier.id) {
            tier_idx = idx;
        } else {
            break;
        }
    }

    let current_tier = &RANK_TIERS[tier_idx];
    let next_tier_opt = RANK_TIERS.get(tier_idx + 1);

    let (division, next_tier_rp, progress, next_exam) = if let Some(next_tier) = next_tier_opt {
        let next_passed = passed_exams_map.get(next_tier.id);
        let eligible = rp >= next_tier.min_rp;
        let blocked_by_exam = eligible && next_passed.is_none();

        let (div, prog) = if blocked_by_exam {
            let cap_div = if current_tier.has_divisions { "I" } else { "" };
            (cap_div.to_string(), 1.0)
        } else if current_tier.has_divisions {
            let span = (next_tier.min_rp - current_tier.min_rp).max(1);
            let offset = (rp - current_tier.min_rp).clamp(0, span);
            let d = if offset * 3 < span {
                "III"
            } else if offset * 3 < span * 2 {
                "II"
            } else {
                "I"
            };
            let p = ((offset as f64) / (span as f64)).clamp(0.0, 1.0);
            (d.to_string(), (p * 1000.0).round() / 1000.0)
        } else {
            (String::new(), 1.0)
        };

        let exam_summary = next_tier.exam.as_ref().map(|ex| RankExamSummary {
            target_tier_id: next_tier.id.to_string(),
            target_tier_name: next_tier.name.to_string(),
            target_title: next_tier.title.to_string(),
            required_rp: next_tier.min_rp,
            current_rp: rp,
            min_cpm: ex.min_cpm,
            min_accuracy: ex.min_accuracy,
            line_count: ex.bank_ids.len(),
            bank_ids: ex.bank_ids.iter().map(|s| (*s).to_string()).collect(),
            bank_labels: ex
                .bank_ids
                .iter()
                .map(|b| exam_bank_label(b).to_string())
                .collect(),
            xp_reward: ex.xp_reward,
            coin_reward: ex.coin_reward,
            description: ex.description.to_string(),
            eligible,
            blocked_by_exam,
            passed: next_passed.is_some(),
            best_cpm: next_passed.map(|p| p.best_cpm),
            best_accuracy: next_passed.map(|p| p.best_accuracy),
        });

        (div, next_tier.min_rp, prog, exam_summary)
    } else {
        // Pinnacle Challenger tier — no sub-division, no further exam
        (String::new(), rp.max(current_tier.min_rp), 1.0, None)
    };

    let rank = RankInfo {
        tier_id: current_tier.id.to_string(),
        tier_name: current_tier.name.to_string(),
        division,
        title: current_tier.title.to_string(),
        rp,
        next_tier_rp,
        progress,
        color_token: current_tier.color_token.to_string(),
    };

    let ladder = RANK_TIERS
        .iter()
        .enumerate()
        .map(|(idx, t)| RankTierInfo {
            tier_id: t.id.to_string(),
            name: t.name.to_string(),
            title: t.title.to_string(),
            min_rp: t.min_rp,
            unlocked: idx <= tier_idx,
            current: idx == tier_idx,
        })
        .collect();

    (rank, ladder, next_exam)
}

fn compute_best_streak(date_strings: &HashSet<String>) -> i64 {
    let mut dates: Vec<NaiveDate> = date_strings
        .iter()
        .filter_map(|s| NaiveDate::parse_from_str(s, "%Y-%m-%d").ok())
        .collect();
    if dates.is_empty() {
        return 0;
    }
    dates.sort_unstable();
    dates.dedup();
    let mut best = 1i64;
    let mut cur = 1i64;
    for pair in dates.windows(2) {
        if pair[0] + Duration::days(1) == pair[1] {
            cur += 1;
            if cur > best {
                best = cur;
            }
        } else {
            cur = 1;
        }
    }
    best
}

fn read_meta_i64(conn: &Connection, key: &str, default_val: i64) -> i64 {
    conn.query_row(
        "SELECT value FROM meta WHERE key = ?1",
        params![key],
        |r| r.get::<_, String>(0),
    )
    .optional()
    .ok()
    .flatten()
    .and_then(|v| v.parse::<i64>().ok())
    .unwrap_or(default_val)
}

fn local_hour_from_ts(ts_ms: i64) -> Option<u32> {
    if ts_ms < 0 {
        return None;
    }
    DateTime::from_timestamp_millis(ts_ms).map(|utc| utc.with_timezone(&Local).hour())
}

fn is_builtin_bank(bank_id: &str) -> bool {
    BUILTIN_16_BANKS.contains(&bank_id)
}

const EXAM_TICKET_TTL_MS: i64 = 24 * 60 * 60 * 1000;

fn is_zh_bank(bank_id: &str) -> bool {
    ZH_BANKS.contains(&bank_id)
        || crate::pools::pool_spec(bank_id).is_some_and(|s| s.mode == "zh")
}

fn is_en_bank(bank_id: &str) -> bool {
    EN_BANKS.contains(&bank_id)
        || crate::pools::pool_spec(bank_id).is_some_and(|s| s.mode == "en")
}

struct ActivitySnapshot {
    start: i64,
    total_lines: i64,
    line_char_scaled_xp: i64,
    perfect_lines: i64,
    lines_ge_95: i64,
    lines_ge_98: i64,
    max_perfect_run: i64,
    max_line_cpm: f64,
    lifetime_chars: i64,
    lifetime_corrected: i64,
    today_lines: i64,
    today_precision_lines: i64,
    today_weak_lines: i64,
    today_fast_180_lines: i64,
    today_banks: HashSet<String>,
    week_lines: i64,
    week_acc_98_lines: i64,
    week_banks: HashSet<String>,
    week_dates: HashSet<String>,
    builtin_banks_completed: HashSet<String>,
    all_banks_completed: HashSet<String>,
    zh_lines: i64,
    en_lines: i64,
    pinky_good_lines: i64,
    sym_pure_good_lines: i64,
    lshift_good_lines: i64,
    rshift_good_lines: i64,
    num_good_lines: i64,
    num_ladder_good_lines: i64,
    mixed_all_good_lines: i64,
    weak_drill_lines: i64,
    poetry_lines: i64,
    idiom_lines: i64,
    quote_lines: i64,
    dev_lines: i64,
    benchmark_lines: i64,
    weekend_lines: i64,
    night_owl_lines: i64,
    early_bird_lines: i64,
    lunch_lines: i64,
    evening_lines: i64,
    lifetime_eff_chars: i64,
    lifetime_timed_duration_ms: i64,
    total_chars: i64,
    total_line_duration_ms: i64,
    zh_peak_cpm: f64,
    en_peak_cpm: f64,
    code_peak_cpm: f64,
    num_peak_cpm: f64,
    sym_peak_cpm: f64,
    mixed_peak_cpm: f64,
    perfect_peak_cpm: f64,
    lines_cpm_200: i64,
    lines_cpm_300: i64,
    lines_cpm_400: i64,
    max_cpm_220_run: i64,
    no_backspace_lines: i64,
    low_lag_lines: i64,
    zh_lines_ge_98: i64,
    en_lines_ge_98: i64,
    code_lines_ge_97: i64,
    num_lines_ge_98: i64,
    sym_lines_ge_95: i64,
    long_perfect_lines: i64,
    punct_lines: i64,
    num_sym_lines: i64,
    zh_tech_lines: i64,
    en_tech_lines: i64,
    zh_words_lines: i64,
    en_words_lines: i64,
    custom_bank_lines: i64,
    day_lines: HashMap<String, i64>,
    day_banks_map: HashMap<String, HashSet<String>>,
    day_chars_map: HashMap<String, i64>,
    day_corr_map: HashMap<String, i64>,
    day_line_ks: HashMap<String, i64>,
    session_line_counts: HashMap<String, i64>,
    session_cpm_agg: HashMap<String, (i64, i64, i64)>,
    session_acc_agg: HashMap<String, (i64, i64, i64)>,
    session_dur_map: HashMap<String, i64>,
    desktop_lines: i64,
    vscode_lines: i64,
    total_keystrokes: i64,
    today_keystrokes: i64,
    week_keystrokes: i64,
    day_ks: HashMap<String, i64>,
    finger_counts: HashMap<String, i64>,
    all_9_fingers_min: i64,
    same_finger_correct_keys: i64,
    shift_clean_lines: i64,
    median_latency_ms: i64,
    bigram_latency_ms: i64,
    effective_dates: HashSet<String>,
    has_desktop: bool,
    has_vscode: bool,
}

struct MutableProgressionSnapshot {
    checkins_by_date: HashMap<String, CheckinSyncRecord>,
    checkin_xp: i64,
    checkin_coins: i64,
    claimed_keys: HashSet<String>,
    claimed_xp: i64,
    exam_rp: i64,
    claimed_coins: i64,
    unlocked_ids: HashSet<String>,
    unlocked_spent: i64,
    equipped: EquippedCosmetics,
    passed_exams: Vec<PassedRankExam>,
    passed_exams_map: HashMap<String, PassedRankExam>,
    streak_shields: i64,
    consumable_spent: i64,
    growth_coin_credit: i64,
}

struct EvaluatedContext {
    overview: ProgressionOverview,
    metrics: AchievementMetrics,
    claimed_keys: HashSet<String>,
    effective_dates: HashSet<String>,
    checkins_by_date: HashMap<String, CheckinSyncRecord>,
    streak_shields: i64,
    today: NaiveDate,
}

fn snapshot_activity_in_conn(
    conn: &Connection,
    now: DateTime<Local>,
) -> Result<ActivitySnapshot, String> {
    // Only growth has a start boundary. Analytics and the event journal remain complete.
    let start = read_meta_i64(conn, "growth_started_at", 0);
    let today = now.date_naive();
    let today_start = local_date_start_ms(today);
    let week_monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let week_start = local_date_start_ms(week_monday);

    // 1. Single-pass scan over completed lines
    let mut total_lines = 0i64;
    let mut lines_total_ks = 0i64;
    let mut line_char_scaled_xp = 0i64;
    let mut perfect_lines = 0i64;
    let mut lines_ge_98 = 0i64;
    let mut cur_perfect_run = 0i64;
    let mut max_perfect_run = 0i64;
    let mut max_line_cpm = 0.0f64;
    let mut lifetime_chars = 0i64;
    let mut lifetime_corrected = 0i64;

    let mut today_lines = 0i64;
    let mut today_line_ks = 0i64;
    let mut today_precision_lines = 0i64;
    let mut today_weak_lines = 0i64;
    let mut today_fast_180_lines = 0i64;
    let mut today_banks: HashSet<String> = HashSet::new();
    let mut week_line_ks = 0i64;
    let mut week_lines = 0i64;
    let mut week_acc_98_lines = 0i64;
    let mut week_banks: HashSet<String> = HashSet::new();
    let mut week_dates: HashSet<String> = HashSet::new();

    let mut builtin_banks_completed: HashSet<String> = HashSet::new();
    let mut all_banks_completed: HashSet<String> = HashSet::new();
    let mut zh_lines = 0i64;
    let mut en_lines = 0i64;
    let mut pinky_good_lines = 0i64;
    let mut sym_pure_good_lines = 0i64;
    let mut lshift_good_lines = 0i64;
    let mut rshift_good_lines = 0i64;
    let mut num_good_lines = 0i64;
    let mut num_ladder_good_lines = 0i64;
    let mut mixed_all_good_lines = 0i64;
    let mut weak_drill_lines = 0i64;
    let mut lines_ge_95 = 0i64;
    let mut poetry_lines = 0i64;
    let mut idiom_lines = 0i64;
    let mut quote_lines = 0i64;
    let mut dev_lines = 0i64;
    let mut benchmark_lines = 0i64;
    let mut weekend_lines = 0i64;
    let mut night_owl_lines = 0i64;
    let mut early_bird_lines = 0i64;
    let mut lunch_lines = 0i64;
    let mut evening_lines = 0i64;
    let mut lifetime_eff_chars = 0i64;
    let mut lifetime_timed_duration_ms = 0i64;
    let mut total_chars = 0i64;
    let mut total_line_duration_ms = 0i64;
    let mut zh_peak_cpm = 0.0f64;
    let mut en_peak_cpm = 0.0f64;
    let mut code_peak_cpm = 0.0f64;
    let mut num_peak_cpm = 0.0f64;
    let mut sym_peak_cpm = 0.0f64;
    let mut mixed_peak_cpm = 0.0f64;
    let mut perfect_peak_cpm = 0.0f64;
    let mut lines_cpm_200 = 0i64;
    let mut lines_cpm_300 = 0i64;
    let mut lines_cpm_400 = 0i64;
    let mut cur_cpm_220_run = 0i64;
    let mut max_cpm_220_run = 0i64;
    let mut no_backspace_lines = 0i64;
    let mut low_lag_lines = 0i64;
    let mut zh_lines_ge_98 = 0i64;
    let mut en_lines_ge_98 = 0i64;
    let mut code_lines_ge_97 = 0i64;
    let mut num_lines_ge_98 = 0i64;
    let mut sym_lines_ge_95 = 0i64;
    let mut long_perfect_lines = 0i64;
    let mut punct_lines = 0i64;
    let mut num_sym_lines = 0i64;
    let mut zh_tech_lines = 0i64;
    let mut en_tech_lines = 0i64;
    let mut zh_words_lines = 0i64;
    let mut en_words_lines = 0i64;
    let mut custom_bank_lines = 0i64;
    let mut day_lines: HashMap<String, i64> = HashMap::new();
    let mut day_banks_map: HashMap<String, HashSet<String>> = HashMap::new();
    let mut day_chars_map: HashMap<String, i64> = HashMap::new();
    let mut day_corr_map: HashMap<String, i64> = HashMap::new();
    let mut session_line_counts: HashMap<String, i64> = HashMap::new();
    let mut session_cpm_agg: HashMap<String, (i64, i64, i64)> = HashMap::new();
    let mut session_acc_agg: HashMap<String, (i64, i64, i64)> = HashMap::new();
    let mut session_dur_map: HashMap<String, i64> = HashMap::new();
    let mut desktop_lines = 0i64;
    let mut vscode_lines = 0i64;
    let mut session_lang: HashMap<String, String> = HashMap::new();
    {
        let mut s_stmt = conn
            .prepare(
                "SELECT id, language_id FROM sessions
                 WHERE started_at >= ?1 OR ended_at >= ?1
                    OR id IN (SELECT DISTINCT session_id FROM lines WHERE ts >= ?1)",
            )
            .map_err(|e| e.to_string())?;
        let s_rows = s_stmt
            .query_map([start], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (sid, lang) in s_rows.flatten() {
            session_lang.insert(sid, lang);
        }
    }

    let mut day_line_ks: HashMap<String, i64> = HashMap::new();
    let mut effective_dates: HashSet<String> = HashSet::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT ts, bank_id, char_count, total_keystrokes, corrected_count, error_count, cpm, accuracy, duration_ms, avg_error_lag, session_id
                 FROM lines WHERE ts >= ?1
                 ORDER BY ts ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, f64>(6)?,
                    r.get::<_, f64>(7)?,
                    r.get::<_, i64>(8)?,
                    r.get::<_, f64>(9)?,
                    r.get::<_, String>(10)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for (ts, bank_id, char_count, _total_ks, corrected, errors, cpm, accuracy, duration_ms, avg_error_lag, session_id) in rows.flatten() {
            let chars = char_count.max(0);
            let corr = corrected.clamp(0, chars);
            let ks = (chars - corr).max(0);
            let acc = accuracy.clamp(0.0, 1.0);
            let dur = duration_ms.max(0);

            total_lines += 1;
            lines_total_ks += ks;
            let acc_ratio = ((acc - 0.88) / 0.12).clamp(0.0, 1.0);
            let factor = 0.18 + 0.24 * acc_ratio;
            line_char_scaled_xp += ((chars.min(80) as f64) * factor).round() as i64;
            total_chars += chars;
            total_line_duration_ms += dur;
            lifetime_chars += chars;
            lifetime_corrected += corr;
            if let Some(lang) = session_lang.get(&session_id) {
                let trimmed = lang.trim();
                if trimmed == "stealthtype-studio" || trimmed == "studio" {
                    desktop_lines += 1;
                } else if !trimmed.is_empty() {
                    vscode_lines += 1;
                }
            }
            *session_line_counts.entry(session_id.clone()).or_insert(0) += 1;
            *session_dur_map.entry(session_id.clone()).or_insert(0) += dur;
            if dur >= 200 && chars > 0 {
                let eff = if chars > 1 { chars - 1 } else { chars };
                lifetime_eff_chars = lifetime_eff_chars.saturating_add(eff);
                lifetime_timed_duration_ms = lifetime_timed_duration_ms.saturating_add(dur);
                let sc = session_cpm_agg.entry(session_id.clone()).or_insert((0, 0, 0));
                sc.0 = sc.0.saturating_add(eff);
                sc.1 = sc.1.saturating_add(dur);
                sc.2 += 1;
            }
            if cpm.is_finite() && cpm > 0.0 {
                if cpm > max_line_cpm {
                    max_line_cpm = cpm;
                }
                if cpm >= 200.0 { lines_cpm_200 += 1; }
                if cpm >= 300.0 { lines_cpm_300 += 1; }
                if cpm >= 400.0 { lines_cpm_400 += 1; }
                if cpm >= 220.0 {
                    cur_cpm_220_run += 1;
                    if cur_cpm_220_run > max_cpm_220_run { max_cpm_220_run = cur_cpm_220_run; }
                } else {
                    cur_cpm_220_run = 0;
                }
            } else {
                cur_cpm_220_run = 0;
            }
            let sa = session_acc_agg.entry(session_id).or_insert((0, 0, 0));
            sa.0 = sa.0.saturating_add((chars - corr).max(0));
            sa.1 = sa.1.saturating_add(chars);
            sa.2 += 1;

            if acc >= 0.95 {
                lines_ge_95 += 1;
            }
            if acc >= 0.98 {
                lines_ge_98 += 1;
            }
            if corr == 0 && errors == 0 && chars >= 25 {
                no_backspace_lines += 1;
            }
            if avg_error_lag.is_finite() && avg_error_lag <= 1.5 && errors > 0 {
                low_lag_lines += 1;
            }
            let is_perfect = acc >= 0.9999 && errors == 0 && corr == 0 && chars > 0;
            if is_perfect {
                perfect_lines += 1;
                if cpm.is_finite() && cpm > perfect_peak_cpm {
                    perfect_peak_cpm = cpm;
                }
                if chars >= 40 {
                    long_perfect_lines += 1;
                }
                cur_perfect_run += 1;
                if cur_perfect_run > max_perfect_run {
                    max_perfect_run = cur_perfect_run;
                }
            } else {
                cur_perfect_run = 0;
            }

            if !bank_id.is_empty() {
                all_banks_completed.insert(bank_id.clone());
                if !is_builtin_bank(&bank_id) && bank_id != "weak-drill" && bank_id != "full-benchmark" {
                    custom_bank_lines += 1;
                }
            }
            if is_builtin_bank(&bank_id) {
                builtin_banks_completed.insert(bank_id.clone());
            }
            if is_zh_bank(&bank_id) {
                zh_lines += 1;
                if cpm.is_finite() && cpm > zh_peak_cpm { zh_peak_cpm = cpm; }
                if acc >= 0.98 { zh_lines_ge_98 += 1; }
            }
            if is_en_bank(&bank_id) {
                en_lines += 1;
                if cpm.is_finite() && cpm > en_peak_cpm { en_peak_cpm = cpm; }
                if acc >= 0.98 { en_lines_ge_98 += 1; }
            }
            if matches!(bank_id.as_str(), "num-pure" | "num-ladder") {
                if cpm.is_finite() && cpm > num_peak_cpm { num_peak_cpm = cpm; }
                if acc >= 0.98 { num_lines_ge_98 += 1; }
            }
            if matches!(bank_id.as_str(), "sym-pure" | "pinky-symbols") {
                if cpm.is_finite() && cpm > sym_peak_cpm { sym_peak_cpm = cpm; }
                if acc >= 0.95 { sym_lines_ge_95 += 1; }
            }
            if bank_id == "mixed-all" && cpm.is_finite() && cpm > mixed_peak_cpm {
                mixed_peak_cpm = cpm;
            }
            if bank_id == "punct-zh-en" { punct_lines += 1; }
            if bank_id == "numbers-symbols" { num_sym_lines += 1; }
            if bank_id == "zh-tech" { zh_tech_lines += 1; }
            if bank_id == "en-tech" { en_tech_lines += 1; }
            if bank_id == "zh-words" { zh_words_lines += 1; }
            if bank_id == "en-words" { en_words_lines += 1; }
            if bank_id == "pinky-symbols" && acc >= 0.92 {
                pinky_good_lines += 1;
            }
            if bank_id == "sym-pure" && acc >= 0.92 {
                sym_pure_good_lines += 1;
            }
            if bank_id == "left-shift" && acc >= 0.92 {
                lshift_good_lines += 1;
            }
            if bank_id == "right-shift" && acc >= 0.92 {
                rshift_good_lines += 1;
            }
            if bank_id == "num-pure" && acc >= 0.94 {
                num_good_lines += 1;
            }
            if bank_id == "num-ladder" && acc >= 0.92 {
                num_ladder_good_lines += 1;
            }
            if bank_id == "mixed-all" && acc >= 0.94 {
                mixed_all_good_lines += 1;
            }
            if bank_id == "weak-drill" {
                weak_drill_lines += 1;
            }
            if matches!(
                bank_id.as_str(),
                "zh-literature" | "zh-idioms" | "zh-tang-poetry" | "zh-song-ci" | "zh-poetry"
            ) || bank_id.starts_with("zh-idiom") || bank_id.starts_with("zh-poet") {
                poetry_lines += 1;
            }
            if bank_id.starts_with("zh-idiom") {
                idiom_lines += 1;
            }
            if bank_id.starts_with("en-quote") {
                quote_lines += 1;
            }
            if matches!(bank_id.as_str(), "en-tech" | "zh-tech") || bank_id.starts_with("en-dev") {
                dev_lines += 1;
                if cpm.is_finite() && cpm > code_peak_cpm { code_peak_cpm = cpm; }
                if acc >= 0.97 { code_lines_ge_97 += 1; }
            }
            if bank_id == "full-benchmark" {
                benchmark_lines += 1;
            }

            if let Some(dt) = chrono::DateTime::from_timestamp_millis(ts) {
                let local_dt = dt.with_timezone(&Local);
                if matches!(local_dt.weekday(), chrono::Weekday::Sat | chrono::Weekday::Sun) {
                    weekend_lines += 1;
                }
            }

            if let Some(hour) = local_hour_from_ts(ts) {
                if hour == 23 || hour <= 4 {
                    night_owl_lines += 1;
                } else if (5..=7).contains(&hour) {
                    early_bird_lines += 1;
                } else if (12..=13).contains(&hour) {
                    lunch_lines += 1;
                } else if (19..=21).contains(&hour) {
                    evening_lines += 1;
                }
            }

            if let Some(ds) = date_string_from_ts(ts) {
                effective_dates.insert(ds.clone());
                *day_line_ks.entry(ds.clone()).or_insert(0) += ks;
                *day_lines.entry(ds.clone()).or_insert(0) += 1;
                *day_chars_map.entry(ds.clone()).or_insert(0) += chars;
                *day_corr_map.entry(ds.clone()).or_insert(0) += corr;
                if !bank_id.is_empty() {
                    day_banks_map.entry(ds.clone()).or_default().insert(bank_id.clone());
                }
                if ts >= week_start {
                    week_dates.insert(ds);
                }
            }

            if ts >= today_start {
                today_lines += 1;
                today_line_ks += ks;
                if acc >= 0.96 {
                    today_precision_lines += 1;
                }
                if cpm.is_finite() && cpm >= 180.0 {
                    today_fast_180_lines += 1;
                }
                if !bank_id.is_empty() {
                    today_banks.insert(bank_id.clone());
                }
                if SPECIAL_DRILL_BANKS.contains(&bank_id.as_str()) {
                    today_weak_lines += 1;
                }
            }
            if ts >= week_start {
                week_line_ks += ks;
                week_lines += 1;
                if acc >= 0.98 {
                    week_acc_98_lines += 1;
                }
                if !bank_id.is_empty() {
                    week_banks.insert(bank_id);
                }
            }
        }
    }

    // 2. Consolidated keystrokes scan (replaces 6 separate queries over correct=1 rows)
    let mut ks_total = 0i64;
    let mut today_ks = 0i64;
    let mut week_ks = 0i64;
    let mut same_finger_correct_keys = 0i64;
    let mut day_ks: HashMap<String, i64> = HashMap::new();
    let mut finger_counts: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT (ts / 900000) * 900000, finger, COUNT(*),
                        SUM(CASE WHEN ts >= ?2 THEN 1 ELSE 0 END),
                        SUM(CASE WHEN ts >= ?3 THEN 1 ELSE 0 END),
                        SUM(CASE WHEN same_finger = 1 THEN 1 ELSE 0 END)
                 FROM keystrokes
                 WHERE ts >= ?1 AND correct = 1
                 GROUP BY ts / 900000, finger",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(
                params![start, today_start.max(start), week_start.max(start)],
                |r| {
                    Ok((
                        r.get::<_, i64>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, i64>(4)?,
                        r.get::<_, i64>(5)?,
                    ))
                },
            )
            .map_err(|e| e.to_string())?;
        for (bucket_ts, finger, cnt, t_cnt, w_cnt, sf_cnt) in rows.flatten() {
            ks_total += cnt;
            today_ks += t_cnt;
            week_ks += w_cnt;
            same_finger_correct_keys += sf_cnt;
            *finger_counts.entry(finger).or_insert(0) += cnt;
            if let Some(ds) = date_string_from_ts(bucket_ts) {
                effective_dates.insert(ds.clone());
                *day_ks.entry(ds.clone()).or_insert(0) += cnt;
                if w_cnt > 0 || bucket_ts >= week_start {
                    week_dates.insert(ds);
                }
            }
        }
    }

    {
        let mut stmt = conn
            .prepare("SELECT DISTINCT bank_id FROM keystrokes WHERE ts >= ?1 AND bank_id != ''")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![week_start.max(start)], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for bid in rows.flatten() {
            week_banks.insert(bid);
        }
    }

    let all_9_fingers_min = MAIN_9_FINGERS
        .iter()
        .map(|f| *finger_counts.get(*f).unwrap_or(&0))
        .min()
        .unwrap_or(0);

    let shift_clean_lines: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM lines l
             INNER JOIN (
                 SELECT session_id, line_id, MAX(possible_shift_miss) AS had_miss
                 FROM keystrokes
                 WHERE shift_finger IS NOT NULL
                 GROUP BY session_id, line_id
             ) sk ON sk.session_id = l.session_id
                 AND sk.line_id = COALESCE(NULLIF(l.line_id, ''), l.id)
             WHERE l.ts >= ?1 AND sk.had_miss = 0",
            [start],
            |r| r.get(0),
        )
        .unwrap_or(0);

    // O(1) capped recent latency metrics (indexed by ts DESC)
    let mut recent_lat: Vec<i64> = Vec::with_capacity(1000);
    {
        let mut stmt = conn
            .prepare("SELECT latency_ms FROM keystrokes WHERE ts >= ?1 AND latency_ms BETWEEN 20 AND 1500 ORDER BY ts DESC, idx DESC LIMIT 1000")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| r.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        for v in rows.flatten() {
            recent_lat.push(v);
        }
    }
    let median_latency_ms = if recent_lat.len() >= 500 {
        recent_lat.sort_unstable();
        recent_lat[recent_lat.len() / 2]
    } else {
        0
    };
    let mut bigram_sum = 0i64;
    let mut bigram_cnt = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT latency_ms FROM keystrokes WHERE ts >= ?1 AND bigram IS NOT NULL AND latency_ms BETWEEN 20 AND 1500 ORDER BY ts DESC, idx DESC LIMIT 1000")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| r.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        for v in rows.flatten() {
            bigram_sum += v;
            bigram_cnt += 1;
        }
    }
    let bigram_latency_ms = if bigram_cnt >= 500 {
        bigram_sum / bigram_cnt
    } else {
        0
    };

    // 3. Sessions (active dates + dual-end detection)
    let mut has_desktop = false;
    let mut has_vscode = false;
    {
        let mut stmt = conn
            .prepare(
                "SELECT s.started_at, s.language_id
                 FROM sessions s
                 WHERE (s.started_at >= ?1 OR s.ended_at >= ?1
                    OR EXISTS(SELECT 1 FROM lines l WHERE l.session_id = s.id AND l.ts >= ?1))
                   AND (s.total_keystrokes > 0
                    OR EXISTS(SELECT 1 FROM lines l WHERE l.session_id = s.id)
                    OR EXISTS(SELECT 1 FROM keystrokes k WHERE k.session_id = s.id))",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([start], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (started_at, lang) in rows.flatten() {
            if started_at >= start {
                if let Some(ds) = date_string_from_ts(started_at) {
                    effective_dates.insert(ds);
                }
            }
            let trimmed = lang.trim();
            if trimmed == "stealthtype-studio" || trimmed == "studio" {
                has_desktop = true;
            } else if !trimmed.is_empty() {
                has_vscode = true;
            }
        }
    }

    Ok(ActivitySnapshot {
        start,
        total_lines,
        line_char_scaled_xp,
        perfect_lines,
        lines_ge_95,
        lines_ge_98,
        max_perfect_run,
        max_line_cpm,
        lifetime_chars,
        lifetime_corrected,
        today_lines,
        today_precision_lines,
        today_weak_lines,
        today_fast_180_lines,
        today_banks,
        week_lines,
        week_acc_98_lines,
        week_banks,
        week_dates,
        builtin_banks_completed,
        all_banks_completed,
        zh_lines,
        en_lines,
        pinky_good_lines,
        sym_pure_good_lines,
        lshift_good_lines,
        rshift_good_lines,
        num_good_lines,
        num_ladder_good_lines,
        mixed_all_good_lines,
        weak_drill_lines,
        poetry_lines,
        idiom_lines,
        quote_lines,
        dev_lines,
        benchmark_lines,
        weekend_lines,
        night_owl_lines,
        early_bird_lines,
        lunch_lines,
        evening_lines,
        lifetime_eff_chars,
        lifetime_timed_duration_ms,
        total_chars,
        total_line_duration_ms,
        zh_peak_cpm,
        en_peak_cpm,
        code_peak_cpm,
        num_peak_cpm,
        sym_peak_cpm,
        mixed_peak_cpm,
        perfect_peak_cpm,
        lines_cpm_200,
        lines_cpm_300,
        lines_cpm_400,
        max_cpm_220_run,
        no_backspace_lines,
        low_lag_lines,
        zh_lines_ge_98,
        en_lines_ge_98,
        code_lines_ge_97,
        num_lines_ge_98,
        sym_lines_ge_95,
        long_perfect_lines,
        punct_lines,
        num_sym_lines,
        zh_tech_lines,
        en_tech_lines,
        zh_words_lines,
        en_words_lines,
        custom_bank_lines,
        day_lines,
        day_banks_map,
        day_chars_map,
        day_corr_map,
        day_line_ks,
        session_line_counts,
        session_cpm_agg,
        session_acc_agg,
        session_dur_map,
        desktop_lines,
        vscode_lines,
        total_keystrokes: ks_total.max(lines_total_ks),
        today_keystrokes: today_ks.max(today_line_ks),
        week_keystrokes: week_ks.max(week_line_ks),
        day_ks,
        finger_counts,
        all_9_fingers_min,
        same_finger_correct_keys,
        shift_clean_lines,
        median_latency_ms,
        bigram_latency_ms,
        effective_dates,
        has_desktop,
        has_vscode,
    })
}

fn snapshot_mutable_in_conn(conn: &Connection) -> Result<MutableProgressionSnapshot, String> {
    let mut checkins_by_date: HashMap<String, CheckinSyncRecord> = HashMap::new();
    let mut checkin_xp = 0i64;
    let mut checkin_coins = 0i64;
    {
        let mut stmt = conn
            .prepare(
                "SELECT date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
                 FROM checkins
                 ORDER BY date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CheckinSyncRecord {
                    date: r.get(0)?,
                    claimed_at: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    streak_day: r.get(4)?,
                    used_shield: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            checkin_xp = checkin_xp.saturating_add(rec.xp_awarded.max(0));
            checkin_coins = checkin_coins.saturating_add(rec.coins_awarded.max(0));
            checkins_by_date.insert(rec.date.clone(), rec);
        }
    }

    let mut claimed_keys: HashSet<String> = HashSet::new();
    let mut claimed_xp = 0i64;
    let mut exam_rp = 0i64;
    let mut claimed_coins = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT claim_key, kind, xp_awarded, coins_awarded FROM claimed_rewards")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for (k, kind, xp, c) in rows.flatten() {
            claimed_keys.insert(k);
            let xp_pos = xp.max(0);
            claimed_xp = claimed_xp.saturating_add(xp_pos);
            if kind == "exam" {
                exam_rp = exam_rp.saturating_add(xp_pos);
            }
            claimed_coins = claimed_coins.saturating_add(c.max(0));
        }
    }

    let mut unlocked_ids: HashSet<String> = HashSet::new();
    let mut unlocked_spent = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT item_id, cost_coins FROM unlocked_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (id, cost) in rows.flatten() {
            unlocked_ids.insert(id);
            unlocked_spent = unlocked_spent.saturating_add(cost.max(0));
        }
    }

    let mut equipped = EquippedCosmetics::default();
    {
        let mut stmt = conn
            .prepare("SELECT slot, item_id FROM equipped_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (slot, item_id) in rows.flatten() {
            match slot.as_str() {
                "hand_material" => equipped.hand_material = item_id,
                "desk_theme" => equipped.desk_theme = item_id,
                "sound_pack" => equipped.sound_pack = item_id,
                "rank_frame" => equipped.rank_frame = item_id,
                "key_effect" => equipped.key_effect = item_id,
                "keyboard_style" => equipped.keyboard_style = item_id,
                _ => {}
            }
        }
    }

    let mut passed_exams = Vec::new();
    let mut passed_exams_map: HashMap<String, PassedRankExam> = HashMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT target_tier_id, passed_at, best_cpm, best_accuracy
                 FROM rank_exams
                 ORDER BY passed_at ASC, target_tier_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PassedRankExam {
                    target_tier_id: r.get(0)?,
                    passed_at: r.get(1)?,
                    best_cpm: r.get(2)?,
                    best_accuracy: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            passed_exams_map.insert(rec.target_tier_id.clone(), rec.clone());
            passed_exams.push(rec);
        }
    }

    let streak_shields = read_meta_i64(conn, "streak_shields_count", 1).max(0);
    let consumable_spent = read_meta_i64(conn, "coins_spent", 0).max(0);
    let growth_coin_credit = read_meta_i64(conn, "growth_coin_credit", 0).max(0);

    Ok(MutableProgressionSnapshot {
        checkins_by_date,
        checkin_xp,
        checkin_coins,
        claimed_keys,
        claimed_xp,
        exam_rp,
        claimed_coins,
        unlocked_ids,
        unlocked_spent,
        equipped,
        passed_exams,
        passed_exams_map,
        streak_shields,
        consumable_spent,
        growth_coin_credit,
    })
}

fn build_context_from_snapshots(
    act: &ActivitySnapshot,
    mut_state: MutableProgressionSnapshot,
    daily_goal_chars: i64,
    today: NaiveDate,
) -> EvaluatedContext {
    let today_str = today.format("%Y-%m-%d").to_string();
    let week_monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let iso = today.iso_week();
    let week_str = format!("{:04}-W{:02}", iso.year(), iso.week());

    let mut effective_dates = act.effective_dates.clone();
    let mut week_dates = act.week_dates.clone();
    for rec in mut_state.checkins_by_date.values() {
        effective_dates.insert(rec.date.clone());
        if let Ok(parsed) = NaiveDate::parse_from_str(&rec.date, "%Y-%m-%d") {
            if parsed >= week_monday && parsed <= today {
                week_dates.insert(rec.date.clone());
            }
            if rec.used_shield {
                let bridged = (parsed - Duration::days(1)).format("%Y-%m-%d").to_string();
                effective_dates.insert(bridged);
            }
        }
    }

    let checkins_by_date = mut_state.checkins_by_date;
    let claimed_keys = mut_state.claimed_keys;
    let unlocked_ids = mut_state.unlocked_ids;
    let equipped = mut_state.equipped;
    let passed_exams = mut_state.passed_exams;
    let streak_shields = mut_state.streak_shields;

    let total_keystrokes = act.total_keystrokes;
    let today_keystrokes = act.today_keystrokes;
    let week_keystrokes = act.week_keystrokes;

    let mut best_single_day_keys = today_keystrokes;
    for (ds, cnt) in &act.day_ks {
        let combined = (*cnt).max(*act.day_line_ks.get(ds).unwrap_or(&0));
        if combined > best_single_day_keys {
            best_single_day_keys = combined;
        }
    }
    for cnt in act.day_line_ks.values() {
        if *cnt > best_single_day_keys {
            best_single_day_keys = *cnt;
        }
    }

    let streak_days = compute_streak(&effective_dates, today);
    let best_streak_days = compute_best_streak(&effective_dates).max(streak_days);

    // Character-scaled activity XP powers Account Level (with check-ins & claimed rewards).
    // Plan C decouples Rank RP strictly to real typing + daily practice consistency + passed exams.
    let activity_xp = (total_keystrokes / 20).saturating_add(act.line_char_scaled_xp);
    let total_xp = activity_xp
        .saturating_add(mut_state.checkin_xp)
        .saturating_add(mut_state.claimed_xp);

    let mut active_practice_days: HashSet<&String> = HashSet::new();
    for ds in act.day_ks.keys() {
        active_practice_days.insert(ds);
    }
    for ds in act.day_line_ks.keys() {
        active_practice_days.insert(ds);
    }
    let mut daily_practice_rp = 0i64;
    for ds in active_practice_days {
        let day_valid_keys =
            (*act.day_ks.get(ds).unwrap_or(&0)).max(*act.day_line_ks.get(ds).unwrap_or(&0));
        daily_practice_rp = daily_practice_rp
            .saturating_add(((day_valid_keys.min(500) as f64) * 0.8).floor() as i64);
    }
    let rank_rp = activity_xp
        .saturating_mul(2)
        .saturating_add(daily_practice_rp)
        .saturating_add(mut_state.exam_rp);

    let (level, level_xp, level_next_xp) = compute_level(total_xp);
    let (rank, rank_ladder, next_exam) = compute_rank(rank_rp, &mut_state.passed_exams_map);

    let total_coins_earned = mut_state
        .growth_coin_credit
        .saturating_add(mut_state.checkin_coins)
        .saturating_add(mut_state.claimed_coins)
        .saturating_add(total_keystrokes / 100);
    let coins = total_coins_earned
        .saturating_sub(mut_state.unlocked_spent)
        .saturating_sub(mut_state.consumable_spent)
        .max(0);

    // 6. 7-day check-in strip
    let checked_in_today = checkins_by_date.contains_key(&today_str);
    let yest_str = (today - Duration::days(1)).format("%Y-%m-%d").to_string();
    let dby_str = (today - Duration::days(2)).format("%Y-%m-%d").to_string();

    let checkin_cycle_day = if let Some(today_rec) = checkins_by_date.get(&today_str) {
        ((today_rec.streak_day.max(1) - 1) % 7) + 1
    } else if let Some(yest_rec) = checkins_by_date.get(&yest_str) {
        ((yest_rec.streak_day.max(1)) % 7) + 1
    } else if !effective_dates.contains(&yest_str)
        && effective_dates.contains(&dby_str)
        && streak_shields > 0
    {
        let prev = checkins_by_date
            .get(&dby_str)
            .map(|r| r.streak_day.max(1))
            .unwrap_or(1);
        (prev % 7) + 1
    } else {
        1
    };

    let mut checkin_week = Vec::with_capacity(7);
    for idx in 0..7i64 {
        let day_num = idx + 1;
        let (xp_r, coin_r) = CHECKIN_REWARDS[idx as usize];
        let (status, date_val) = if checked_in_today {
            if day_num <= checkin_cycle_day {
                let d = today - Duration::days(checkin_cycle_day - day_num);
                ("claimed", Some(d.format("%Y-%m-%d").to_string()))
            } else {
                let d = today + Duration::days(day_num - checkin_cycle_day);
                ("upcoming", Some(d.format("%Y-%m-%d").to_string()))
            }
        } else if day_num < checkin_cycle_day {
            let d = today - Duration::days(checkin_cycle_day - day_num);
            ("claimed", Some(d.format("%Y-%m-%d").to_string()))
        } else if day_num == checkin_cycle_day {
            ("today", Some(today_str.clone()))
        } else {
            let d = today + Duration::days(day_num - checkin_cycle_day);
            ("upcoming", Some(d.format("%Y-%m-%d").to_string()))
        };
        checkin_week.push(CheckinDayStatus {
            day: day_num,
            label: format!("第 {} 天", day_num),
            xp_reward: xp_r,
            coin_reward: coin_r,
            is_bonus_chest: day_num == 7,
            status: status.to_string(),
            date: date_val,
        });
    }

    // 7. Daily Quests
    let make_quest = |id: &str,
                      scope: &str,
                      period: &str,
                      title: &str,
                      description: &str,
                      current: i64,
                      target: i64,
                      unit: &str,
                      xp_reward: i64,
                      coin_reward: i64,
                      target_bank_id: Option<&str>|
     -> QuestItem {
        let claim_key = format!("{}:{}:{}", scope, period, id);
        let claimed = claimed_keys.contains(&claim_key);
        let completed = current >= target;
        QuestItem {
            id: id.to_string(),
            claim_key,
            scope: scope.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            current: current.min(target),
            target,
            unit: unit.to_string(),
            xp_reward,
            coin_reward,
            completed,
            claimed,
            target_bank_id: target_bank_id.map(str::to_string),
        }
    };

    let quest_daily_goal = daily_goal_chars.max(300);
    let achievement_daily_goal = daily_goal_chars.max(1_000);
    let daily_quests = vec![
        make_quest(
            "daily_keys",
            "daily",
            &today_str,
            "今日击键达标",
            &format!("今日累计击键达到 {} 键目标", quest_daily_goal),
            today_keystrokes,
            quest_daily_goal,
            "键",
            80,
            30,
            None,
        ),
        make_quest(
            "daily_lines",
            "daily",
            &today_str,
            "每日热身八行",
            "今日完成 8 行练习，保持手指肌肉记忆",
            act.today_lines,
            8,
            "行",
            60,
            25,
            None,
        ),
        make_quest(
            "daily_precision",
            "daily",
            &today_str,
            "精准一击",
            "今日至少完成 1 行一次准确率 ≥ 96% 的练习",
            act.today_precision_lines,
            1,
            "行",
            90,
            35,
            None,
        ),
        make_quest(
            "daily_weak",
            "daily",
            &today_str,
            "弱项定向攻坚",
            "今日在「强化弱项」或专项指法词库完成 3 行",
            act.today_weak_lines,
            3,
            "行",
            85,
            30,
            Some("weak-drill"),
        ),
        make_quest(
            "daily_speed",
            "daily",
            &today_str,
            "疾风冲刺",
            "今日至少完成 1 行速度 ≥ 180 CPM 的练习",
            act.today_fast_180_lines,
            1,
            "行",
            75,
            30,
            None,
        ),
        make_quest(
            "daily_variety",
            "daily",
            &today_str,
            "多元词库热身",
            "今日体验至少 2 套不同词库（词池/诗词/名言/代码等）",
            act.today_banks.len() as i64,
            2,
            "套",
            80,
            35,
            Some("full-benchmark"),
        ),
    ];

    // 8. Weekly Quests
    let weekly_quests = vec![
        make_quest(
            "weekly_days",
            "weekly",
            &week_str,
            "本周坚持五日",
            "本自然周累计练习或打卡满 5 天",
            week_dates.len() as i64,
            5,
            "天",
            260,
            100,
            None,
        ),
        make_quest(
            "weekly_keys",
            "weekly",
            &week_str,
            "本周万键冲刺",
            "本自然周累计完成 10,000 次击键",
            week_keystrokes,
            10_000,
            "键",
            320,
            120,
            None,
        ),
        make_quest(
            "weekly_banks",
            "weekly",
            &week_str,
            "多维词库巡礼",
            "本自然周体验至少 4 套不同词库",
            act.week_banks.len() as i64,
            4,
            "套",
            200,
            80,
            None,
        ),
        make_quest(
            "weekly_perfect",
            "weekly",
            &week_str,
            "本周精准连击",
            "本自然周累计完成 5 行一次准确率 ≥ 98% 的练习",
            act.week_acc_98_lines,
            5,
            "行",
            240,
            95,
            None,
        ),
        make_quest(
            "weekly_lines",
            "weekly",
            &week_str,
            "本周五十行",
            "本自然周累计完成 50 行练习",
            act.week_lines,
            50,
            "行",
            280,
            115,
            None,
        ),
    ];

    // 9. Career Milestones
    let make_milestone = |id: &str,
                          title: &str,
                          desc: &str,
                          category: &str,
                          current: i64,
                          target: i64,
                          unit: &str,
                          xp_reward: i64,
                          coin_reward: i64|
     -> MilestoneItem {
        let claim_key = format!("milestone:{}", id);
        let unlocked = current >= target;
        let claimed = claimed_keys.contains(&claim_key);
        MilestoneItem {
            id: id.to_string(),
            claim_key,
            title: title.to_string(),
            description: desc.to_string(),
            subtitle: desc.to_string(),
            category: category.to_string(),
            current: current.min(target),
            target,
            unit: unit.to_string(),
            xp_reward,
            coin_reward,
            unlocked,
            completed: unlocked,
            claimed,
        }
    };

    let builtin_count = act.builtin_banks_completed.len() as i64;
    let all_banks_count = act.all_banks_completed.len() as i64;
    let milestones = vec![
        make_milestone("ms_keys_1k", "初露锋芒 · 1,000 键", "生涯累计敲击 1,000 次有效按键", "keystrokes", total_keystrokes, 1_000, "键", 100, 40),
        make_milestone("ms_keys_10k", "指尖渐熟 · 1 万键", "生涯累计敲击 10,000 次有效按键", "keystrokes", total_keystrokes, 10_000, "键", 260, 100),
        make_milestone("ms_keys_25k", "两万五千键进阶", "生涯累计敲击 25,000 次有效按键", "keystrokes", total_keystrokes, 25_000, "键", 360, 150),
        make_milestone("ms_keys_50k", "键盘常客 · 5 万键", "生涯累计敲击 50,000 次有效按键", "keystrokes", total_keystrokes, 50_000, "键", 520, 200),
        make_milestone("ms_keys_100k", "十万键里程碑", "生涯累计敲击 100,000 次有效按键", "keystrokes", total_keystrokes, 100_000, "键", 900, 360),
        make_milestone("ms_keys_250k", "二十五万键精进", "生涯累计敲击 250,000 次有效按键", "keystrokes", total_keystrokes, 250_000, "键", 1_500, 600),
        make_milestone("ms_keys_500k", "半百万键宗师路", "生涯累计敲击 500,000 次有效按键", "keystrokes", total_keystrokes, 500_000, "键", 2_400, 960),
        make_milestone("ms_keys_1m", "百万键传奇", "生涯累计敲击 1,000,000 次有效按键", "keystrokes", total_keystrokes, 1_000_000, "键", 5_000, 2_000),
        make_milestone("ms_lines_100", "百行积淀", "生涯累计完成 100 行练习", "lines", act.total_lines, 100, "行", 180, 75),
        make_milestone("ms_lines_500", "五百整行", "生涯累计完成 500 行练习", "lines", act.total_lines, 500, "行", 420, 180),
        make_milestone("ms_lines_1000", "千行大成", "生涯累计完成 1,000 行练习", "lines", act.total_lines, 1_000, "行", 860, 360),
        make_milestone("ms_perfect_25", "二十五行零误", "生涯累计完成 25 行 100% 零失误练习", "accuracy", act.perfect_lines, 25, "行", 460, 190),
        make_milestone("ms_streak_7", "七日连击习惯", "达成连续 7 天每日练习或打卡", "streak", best_streak_days, 7, "天", 220, 90),
        make_milestone("ms_streak_14", "十四日持之以恒", "达成连续 14 天每日练习或打卡", "streak", best_streak_days, 14, "天", 420, 175),
        make_milestone("ms_streak_30", "三十日钢铁自律", "达成连续 30 天每日练习或打卡", "streak", best_streak_days, 30, "天", 880, 360),
        make_milestone("ms_streak_60", "六十日键坛常青", "达成连续 60 天每日练习或打卡", "streak", best_streak_days, 60, "天", 1_600, 680),
        make_milestone("ms_banks_16", "全词库首通成就", "完成全部 16 套内置词库各至少 1 行", "wordbanks", builtin_count, 16, "套", 680, 280),
        make_milestone("ms_banks_24", "二十四库博学者", "完成 24 套不同内置或扩展词库", "wordbanks", all_banks_count, 24, "套", 720, 300),
    ];

    // 10. Multi-stage repeatable achievements (108 unique families across 7 categories)
    let peak_cpm_i = act.max_line_cpm.floor() as i64;
    let career_avg_cpm_i = if act.total_lines >= 20 && act.lifetime_timed_duration_ms >= 200 {
        ((act.lifetime_eff_chars as f64) * 60_000.0 / (act.lifetime_timed_duration_ms as f64))
            .floor() as i64
    } else {
        0
    };
    let unlocked_non_free_count = unlocked_ids.len() as i64;
    let career_acc_pct = if act.total_lines >= 20 && act.lifetime_chars > 0 {
        ((((act.lifetime_chars - act.lifetime_corrected).max(0) as f64) / (act.lifetime_chars as f64)) * 100.0)
            .floor() as i64
    } else {
        0
    };
    let total_checkins = checkins_by_date.len() as i64;
    let checkin_chests = checkins_by_date
        .values()
        .filter(|r| r.streak_day > 0 && r.streak_day % 7 == 0)
        .count() as i64;
    let shields_used = checkins_by_date
        .values()
        .filter(|r| r.used_shield)
        .count() as i64;
    let rank_idx = find_tier_index(&rank.tier_id).unwrap_or(0) as i64;
    let level_ach_progress = if total_xp == 0 { 0 } else { level };

    let mut daily_quests_claimed = 0i64;
    let mut weekly_quests_claimed = 0i64;
    let mut milestones_claimed = 0i64;
    let mut ach_stages_claimed = 0i64;
    for k in &claimed_keys {
        if k.starts_with("daily:") {
            daily_quests_claimed += 1;
        } else if k.starts_with("weekly:") {
            weekly_quests_claimed += 1;
        } else if k.starts_with("milestone:") {
            milestones_claimed += 1;
        } else if k.starts_with("achievement:") {
            ach_stages_claimed += 1;
        }
    }

    let exam_pass_count = passed_exams.len() as i64;
    let exam_high_acc_count = passed_exams
        .iter()
        .filter(|e| e.best_accuracy >= 0.95)
        .count() as i64;
    let exam_best_avg_cpm = passed_exams
        .iter()
        .map(|e| e.best_cpm.floor() as i64)
        .max()
        .unwrap_or(0);

    let best_session_avg_cpm = act
        .session_cpm_agg
        .values()
        .filter(|(_, dur_ms, count)| *count >= 5 && *dur_ms >= 200)
        .map(|(eff_chars, dur_ms, _)| {
            ((*eff_chars as f64) * 60_000.0 / (*dur_ms as f64)).floor() as i64
        })
        .max()
        .unwrap_or(0);
    let sessions_ge_98 = act
        .session_acc_agg
        .values()
        .filter(|(clean_chars, total_chars, count)| {
            *count >= 5
                && *total_chars > 0
                && (*clean_chars as f64) / (*total_chars as f64) >= 0.98
        })
        .count() as i64;
    let max_session_lines = act.session_line_counts.values().copied().max().unwrap_or(0);
    let longest_session_min = act.session_dur_map.values().copied().max().unwrap_or(0) / 60_000;
    let total_sessions = act.session_line_counts.len() as i64;
    let total_minutes = act.total_line_duration_ms / 60_000;
    let best_single_day_lines = act.day_lines.values().copied().max().unwrap_or(0);
    let max_daily_banks = act
        .day_banks_map
        .values()
        .map(|s| s.len() as i64)
        .max()
        .unwrap_or(0);

    let goal_target = achievement_daily_goal;
    let mut daily_goal_days = 0i64;
    let mut double_goal_days = 0i64;
    let mut triple_goal_days = 0i64;
    let all_day_keys: HashSet<&String> = act.day_ks.keys().chain(act.day_line_ks.keys()).collect();
    for ds in all_day_keys {
        let keys = (*act.day_ks.get(ds).unwrap_or(&0)).max(*act.day_line_ks.get(ds).unwrap_or(&0));
        if keys >= goal_target { daily_goal_days += 1; }
        if keys >= goal_target * 2 { double_goal_days += 1; }
        if keys >= goal_target * 3 { triple_goal_days += 1; }
    }
    let mut clean_days_98 = 0i64;
    for (ds, chars) in &act.day_chars_map {
        let ks = (*act.day_ks.get(ds).unwrap_or(&0)).max(*act.day_line_ks.get(ds).unwrap_or(&0));
        let corr = *act.day_corr_map.get(ds).unwrap_or(&0);
        if ks >= 500 && *chars > 0 && (((*chars - corr).max(0) as f64) / (*chars as f64)) >= 0.98 {
            clean_days_98 += 1;
        }
    }

    let mut week_day_sets: HashMap<(i32, u32), HashSet<NaiveDate>> = HashMap::new();
    let mut month_day_sets: HashMap<(i32, u32), HashSet<NaiveDate>> = HashMap::new();
    for ds in &effective_dates {
        if let Ok(d) = NaiveDate::parse_from_str(ds, "%Y-%m-%d") {
            let iw = d.iso_week();
            week_day_sets.entry((iw.year(), iw.week())).or_default().insert(d);
            month_day_sets.entry((d.year(), d.month())).or_default().insert(d);
        }
    }
    let full_weeks = week_day_sets.values().filter(|s| s.len() >= 7).count() as i64;
    let active_months_20 = month_day_sets.values().filter(|s| s.len() >= 20).count() as i64;
    let mut sorted_weeks: Vec<(i32, u32)> = week_day_sets.keys().copied().collect();
    sorted_weeks.sort_unstable();
    let mut consecutive_weeks = 0i64;
    let mut cur_week_run = 0i64;
    let mut prev_week_monday: Option<NaiveDate> = None;
    for (y, w) in sorted_weeks {
        if let Some(mon) = NaiveDate::from_isoywd_opt(y, w, chrono::Weekday::Mon) {
            if prev_week_monday == Some(mon - Duration::days(7)) {
                cur_week_run += 1;
            } else {
                cur_week_run = 1;
            }
            prev_week_monday = Some(mon);
            if cur_week_run > consecutive_weeks {
                consecutive_weeks = cur_week_run;
            }
        }
    }

    let mut shop_key_effects = 0i64;
    let mut shop_keyboards = 0i64;
    let mut shop_sounds = 0i64;
    let mut shop_other_cosmetics = 0i64;
    for id in &unlocked_ids {
        if let Some(entry) = REWARD_CATALOG.iter().find(|e| e.id == id.as_str()) {
            match entry.category {
                "key_effect" => shop_key_effects += 1,
                "keyboard_style" => shop_keyboards += 1,
                "sound_pack" => shop_sounds += 1,
                "hand_material" | "desk_theme" | "rank_frame" => shop_other_cosmetics += 1,
                _ => {}
            }
        }
    }
    let is_paid_equipped = |category: &str, item_id: &str| {
        REWARD_CATALOG
            .iter()
            .any(|e| e.category == category && e.id == item_id && e.cost_coins > 0)
    };
    let equipped_non_default_slots = [
        is_paid_equipped("hand_material", &equipped.hand_material),
        is_paid_equipped("desk_theme", &equipped.desk_theme),
        is_paid_equipped("sound_pack", &equipped.sound_pack),
        is_paid_equipped("rank_frame", &equipped.rank_frame),
        is_paid_equipped("key_effect", &equipped.key_effect),
        is_paid_equipped("keyboard_style", &equipped.keyboard_style),
    ]
    .into_iter()
    .filter(|b| *b)
    .count() as i64;

    let metrics = AchievementMetrics {
        rank_idx,
        level: level_ach_progress,
        exam_pass_count,
        exam_high_acc_count,
        exam_best_avg_cpm,
        total_rp: rank_rp,
        daily_quests_claimed,
        weekly_quests_claimed,
        milestones_claimed,
        ach_stages_claimed,

        peak_cpm: peak_cpm_i,
        career_avg_cpm: career_avg_cpm_i,
        zh_peak_cpm: act.zh_peak_cpm.floor() as i64,
        en_peak_cpm: act.en_peak_cpm.floor() as i64,
        code_peak_cpm: act.code_peak_cpm.floor() as i64,
        num_peak_cpm: act.num_peak_cpm.floor() as i64,
        sym_peak_cpm: act.sym_peak_cpm.floor() as i64,
        mixed_peak_cpm: act.mixed_peak_cpm.floor() as i64,
        perfect_peak_cpm: act.perfect_peak_cpm.floor() as i64,
        lines_cpm_200: act.lines_cpm_200,
        lines_cpm_300: act.lines_cpm_300,
        lines_cpm_400: act.lines_cpm_400,
        max_cpm_220_run: act.max_cpm_220_run,
        best_session_avg_cpm,
        median_latency_ms: act.median_latency_ms,
        bigram_latency_ms: act.bigram_latency_ms,

        perfect_lines: act.perfect_lines,
        lines_ge_95: act.lines_ge_95,
        lines_ge_98: act.lines_ge_98,
        career_acc_pct,
        max_perfect_run: act.max_perfect_run,
        no_backspace_lines: act.no_backspace_lines,
        low_lag_lines: act.low_lag_lines,
        zh_lines_ge_98: act.zh_lines_ge_98,
        en_lines_ge_98: act.en_lines_ge_98,
        code_lines_ge_97: act.code_lines_ge_97,
        num_lines_ge_98: act.num_lines_ge_98,
        sym_lines_ge_95: act.sym_lines_ge_95,
        shift_clean_lines: act.shift_clean_lines,
        long_perfect_lines: act.long_perfect_lines,
        sessions_ge_98,
        clean_days_98,

        total_checkins,
        best_streak_days,
        best_single_day_keys,
        total_lines: act.total_lines,
        total_sessions,
        total_minutes,
        best_single_day_lines,
        daily_goal_days,
        full_weeks,
        active_months_20,
        longest_session_min,
        max_session_lines,
        checkin_chests,
        shields_used,
        double_goal_days,
        triple_goal_days,
        total_chars: act.total_chars,
        consecutive_weeks,

        total_keystrokes,
        all_9_fingers_min: act.all_9_fingers_min,
        weak_drill_lines: act.weak_drill_lines,
        pinky_good_lines: act.pinky_good_lines,
        lshift_good_lines: act.lshift_good_lines,
        rshift_good_lines: act.rshift_good_lines,
        num_good_lines: act.num_good_lines,
        sym_pure_good_lines: act.sym_pure_good_lines,
        num_ladder_good_lines: act.num_ladder_good_lines,
        mixed_all_good_lines: act.mixed_all_good_lines,
        finger_l1_keys: *act.finger_counts.get("左1").unwrap_or(&0),
        finger_l2_keys: *act.finger_counts.get("左2").unwrap_or(&0),
        finger_l3_keys: *act.finger_counts.get("左3").unwrap_or(&0),
        finger_l4_keys: *act.finger_counts.get("左4").unwrap_or(&0),
        finger_r2_keys: *act.finger_counts.get("右2").unwrap_or(&0),
        finger_r3_keys: *act.finger_counts.get("右3").unwrap_or(&0),
        finger_r4_keys: *act.finger_counts.get("右4").unwrap_or(&0),
        same_finger_correct_keys: act.same_finger_correct_keys,

        builtin_banks: builtin_count,
        all_banks: all_banks_count,
        zh_lines: act.zh_lines,
        en_lines: act.en_lines,
        bilingual_min_lines: act.zh_lines.min(act.en_lines),
        poetry_lines: act.poetry_lines,
        idiom_lines: act.idiom_lines,
        quote_lines: act.quote_lines,
        dev_lines: act.dev_lines,
        benchmark_lines: act.benchmark_lines,
        punct_lines: act.punct_lines,
        num_sym_lines: act.num_sym_lines,
        zh_tech_lines: act.zh_tech_lines,
        en_tech_lines: act.en_tech_lines,
        zh_words_lines: act.zh_words_lines,
        en_words_lines: act.en_words_lines,
        max_daily_banks,
        custom_bank_lines: act.custom_bank_lines,

        lunch_lines: act.lunch_lines,
        evening_lines: act.evening_lines,
        night_owl_lines: act.night_owl_lines,
        early_bird_lines: act.early_bird_lines,
        weekend_lines: act.weekend_lines,
        dual_end_min_lines: if act.has_desktop && act.has_vscode {
            act.desktop_lines.min(act.vscode_lines).max(1)
        } else {
            0
        },
        shop_unlocked_total: unlocked_non_free_count,
        shop_key_effects,
        shop_keyboards,
        shop_sounds,
        shop_other_cosmetics,
        equipped_non_default_slots,
    };

    let achievements = evaluate_staged_achievements(&metrics, &claimed_keys);

    let rewards: Vec<RewardItem> = REWARD_CATALOG
        .iter()
        .map(|entry| {
            let unlocked =
                !entry.repeatable && (entry.cost_coins == 0 || unlocked_ids.contains(entry.id));
            let is_equipped = match entry.category {
                "hand_material" => equipped.hand_material == entry.id,
                "desk_theme" => equipped.desk_theme == entry.id,
                "sound_pack" => equipped.sound_pack == entry.id,
                "rank_frame" => equipped.rank_frame == entry.id,
                "key_effect" => equipped.key_effect == entry.id,
                "keyboard_style" => equipped.keyboard_style == entry.id,
                _ => false,
            };
            RewardItem {
                id: entry.id.to_string(),
                category: entry.category.to_string(),
                rarity: entry.rarity.to_string(),
                name: entry.name.to_string(),
                description: entry.description.to_string(),
                cost_coins: entry.cost_coins,
                unlocked,
                equipped: is_equipped,
                repeatable: entry.repeatable,
                preview_token: entry.preview_token.to_string(),
                unlock_requirement: entry.unlock_requirement.map(str::to_string),
                series_tag: entry.series_tag.map(str::to_string),
                badge_text: entry.badge_text.map(str::to_string),
                sort_order: entry.sort_order,
                is_limited: entry.is_limited,
                is_active: entry.is_active,
            }
        })
        .collect();

    let unclaimed_quest_count = daily_quests
        .iter()
        .chain(weekly_quests.iter())
        .filter(|q| q.completed && !q.claimed)
        .count();
    let unclaimed_milestone_count = milestones
        .iter()
        .filter(|m| m.unlocked && !m.claimed)
        .count();
    let unclaimed_achievement_count = achievements
        .iter()
        .filter(|a| a.pending_stage_count > 0)
        .count();
    let unclaimed_achievement_stage_count: usize = achievements
        .iter()
        .map(|a| a.pending_stage_count as usize)
        .sum();
    let unclaimed_count = (if !checked_in_today { 1i64 } else { 0 })
        + (unclaimed_quest_count as i64)
        + (unclaimed_milestone_count as i64)
        + (unclaimed_achievement_count as i64);

    EvaluatedContext {
        overview: ProgressionOverview {
            total_xp,
            level,
            level_xp,
            level_next_xp,
            coins,
            streak_days,
            best_streak_days,
            streak_shields,
            growth_started_at: act.start,
            checked_in_today,
            checkin_cycle_day,
            checkin_week,
            rank,
            rank_ladder,
            next_exam,
            passed_exams,
            daily_quests,
            weekly_quests,
            milestones,
            achievements,
            rewards,
            equipped,
            unclaimed_count,
            unclaimed_quest_count,
            unclaimed_milestone_count,
            unclaimed_achievement_count,
            unclaimed_achievement_stage_count,
        },
        metrics,
        claimed_keys,
        effective_dates,
        checkins_by_date,
        streak_shields,
        today,
    }
}

fn evaluate_progression_in_conn(
    conn: &Connection,
    daily_goal_chars: i64,
    now: DateTime<Local>,
) -> Result<EvaluatedContext, String> {
    let act = snapshot_activity_in_conn(conn, now)?;
    let mut_state = snapshot_mutable_in_conn(conn)?;
    Ok(build_context_from_snapshots(
        &act,
        mut_state,
        daily_goal_chars,
        now.date_naive(),
    ))
}

fn replace_growth_period(conn: &Connection, start: i64, credit: i64) -> Result<(), String> {
    ensure_exam_tickets_table(conn)?;
    conn.execute_batch(
        "DELETE FROM rank_exams; DELETE FROM exam_tickets; DELETE FROM checkins; DELETE FROM claimed_rewards;",
    )
    .map_err(|e| e.to_string())?;
    for (key, value) in [("growth_started_at", start), ("growth_coin_credit", credit.max(0))] {
        conn.execute("INSERT OR REPLACE INTO meta(key, value) VALUES (?1, ?2)",
                     params![key, value.to_string()]).map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// Start a new progression period without changing analytics, inventory or event sync cursors.
pub fn reset_growth(db: &AppDb) -> Result<ProgressionOverview, String> {
    let goal = get_settings(db).daily_goal_chars;
    let mut conn = db.lock_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let now = Local::now();
    let before = evaluate_progression_in_conn(&tx, goal, now)?.overview;
    let paid: i64 = tx.query_row("SELECT COALESCE(SUM(cost_coins),0) FROM unlocked_items", [], |r| r.get(0))
        .map_err(|e| e.to_string())?;
    let credit = before
        .coins
        .max(0)
        .saturating_add(paid.max(0))
        .saturating_add(read_meta_i64(&tx, "coins_spent", 0).max(0));
    let max_line_ts: i64 = tx
        .query_row("SELECT COALESCE(MAX(ts), 0) FROM lines", [], |r| r.get(0))
        .unwrap_or(0);
    let max_ks_ts: i64 = tx
        .query_row("SELECT COALESCE(MAX(ts), 0) FROM keystrokes", [], |r| r.get(0))
        .unwrap_or(0);
    let (max_sess_started, max_sess_ended): (i64, i64) = tx
        .query_row(
            "SELECT COALESCE(MAX(started_at), 0), COALESCE(MAX(COALESCE(ended_at, 0)), 0) FROM sessions",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .unwrap_or((0, 0));
    let max_sess_ts = max_sess_started.max(max_sess_ended);
    let start = now
        .timestamp_millis()
        .max(read_meta_i64(&tx, "growth_started_at", 0))
        .max(max_line_ts)
        .max(max_ks_ts)
        .max(max_sess_ts)
        .saturating_add(1);
    replace_growth_period(&tx, start, credit)?;
    let after = evaluate_progression_in_conn(&tx, goal, now)?.overview;
    if after.total_xp != 0 || after.coins != before.coins
        || after.checked_in_today || !after.passed_exams.is_empty()
        || after.achievements.iter().any(|a| {
            let is_inventory_ach = a.id.starts_with("ach_shop_") || a.id == "ach_spec_full_loadout";
            a.claimed || (!is_inventory_ach && a.current != 0)
        })
        || after.milestones.iter().any(|m| m.current != 0 || m.claimed)
        || after.daily_quests.iter().chain(&after.weekly_quests).any(|q| q.current != 0 || q.claimed)
    {
        return Err("成长重置校验失败，已回滚".to_string());
    }
    tx.commit().map_err(|e| e.to_string())?;
    db.bump_data_version();
    Ok(after)
}

#[derive(Debug, Clone)]
pub(crate) struct CachedProgression {
    pub progression_version: u64,
    pub total_changes: i64,
    pub local_date: String,
    pub daily_goal_chars: i64,
    pub overview: ProgressionOverview,
}

pub fn get_progression(db: &AppDb) -> Result<ProgressionOverview, String> {
    let settings = get_settings(db);
    let progression_version = db.progression_version();
    let now = Local::now();
    let local_date = now.format("%Y-%m-%d").to_string();

    let (activity, mutable, post_changes) = {
        let conn = db.lock_conn()?;
        let total_changes: i64 = conn
            .query_row("SELECT total_changes()", [], |r| r.get(0))
            .unwrap_or(-1);

        if let Ok(guard) = db.progression_cache.lock() {
            if let Some(cached) = guard.as_ref() {
                if cached.progression_version == progression_version
                    && cached.total_changes == total_changes
                    && cached.local_date == local_date
                    && cached.daily_goal_chars == settings.daily_goal_chars
                {
                    return Ok(cached.overview.clone());
                }
            }
        }

        let activity = snapshot_activity_in_conn(&conn, now)?;
        let mutable = snapshot_mutable_in_conn(&conn)?;
        let post_changes: i64 = conn
            .query_row("SELECT total_changes()", [], |r| r.get(0))
            .unwrap_or(-1);
        (activity, mutable, post_changes)
    };

    // Pure-CPU assembly outside db.lock_conn() so concurrent reads/writes are not blocked.
    let ctx = build_context_from_snapshots(
        &activity,
        mutable,
        settings.daily_goal_chars,
        now.date_naive(),
    );

    if let Ok(mut guard) = db.progression_cache.lock() {
        // Only cache if no concurrent mutation bumped progression_version during evaluation.
        if db.progression_version() == progression_version {
            *guard = Some(CachedProgression {
                progression_version,
                total_changes: post_changes,
                local_date,
                daily_goal_chars: settings.daily_goal_chars,
                overview: ctx.overview.clone(),
            });
        }
    }
    Ok(ctx.overview)
}

fn ensure_exam_access(prog: &ProgressionOverview, tier_id: &str) -> Result<(), String> {
    if prog.next_exam.as_ref().is_some_and(|ex| ex.target_tier_id == tier_id && ex.eligible)
        || prog.passed_exams.iter().any(|ex| ex.target_tier_id == tier_id) {
        return Ok(());
    }
    Err("请先达到所需 RP 并依次通过前置段位考试".to_string())
}

fn is_exam_safe_item(it: &WordbankItem) -> bool {
    let text = &it.target_text;
    if text.contains("eyJhbGci") {
        return false;
    }
    let mut run_len = 0usize;
    let mut has_upper = false;
    let mut has_lower = false;
    let mut has_digit = false;
    for ch in text.chars() {
        if ch.is_ascii_alphanumeric() {
            run_len += 1;
            if ch.is_ascii_uppercase() {
                has_upper = true;
            } else if ch.is_ascii_lowercase() {
                has_lower = true;
            } else if ch.is_ascii_digit() {
                has_digit = true;
            }
            if run_len > 18 && has_upper && has_lower && has_digit {
                return false;
            }
        } else {
            run_len = 0;
            has_upper = false;
            has_lower = false;
            has_digit = false;
        }
    }
    true
}

fn ensure_exam_tickets_table(conn: &Connection) -> Result<(), String> {
    conn.execute_batch(
        "
        CREATE TABLE IF NOT EXISTS exam_tickets (
            exam_id TEXT PRIMARY KEY,
            target_tier_id TEXT NOT NULL,
            issued_at INTEGER NOT NULL,
            banks_json TEXT NOT NULL,
            targets_json TEXT NOT NULL,
            submitted_at INTEGER,
            passed INTEGER,
            result_json TEXT,
            session_id TEXT
        );
        ",
    )
    .map_err(|e| e.to_string())?;
    let mut has_session_id = false;
    {
        let mut stmt = conn
            .prepare("PRAGMA table_info(exam_tickets)")
            .map_err(|e| e.to_string())?;
        let cols = stmt
            .query_map([], |row| row.get::<_, String>(1))
            .map_err(|e| e.to_string())?;
        for name in cols.flatten() {
            if name == "session_id" {
                has_session_id = true;
                break;
            }
        }
    }
    if !has_session_id {
        conn.execute("ALTER TABLE exam_tickets ADD COLUMN session_id TEXT", [])
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

fn count_shift_chars(text: &str) -> usize {
    text.chars()
        .filter(|ch| {
            matches!(
                ch,
                'A'..='Z'
                    | '~'
                    | '!'
                    | '@'
                    | '#'
                    | '$'
                    | '%'
                    | '^'
                    | '&'
                    | '*'
                    | '('
                    | ')'
                    | '_'
                    | '+'
                    | '{'
                    | '}'
                    | '|'
                    | ':'
                    | '"'
                    | '<'
                    | '>'
                    | '?'
            )
        })
        .count()
}

fn round_cpm_display(raw_cpm: f64) -> f64 {
    if raw_cpm.is_finite() {
        (raw_cpm.max(0.0) * 10.0).round() / 10.0
    } else {
        0.0
    }
}

struct ExamTicketRow {
    target_tier_id: String,
    issued_at: i64,
    banks_json: String,
    targets_json: String,
    submitted_at: Option<i64>,
    result_json: Option<String>,
}

struct ExamLineRow {
    ts: i64,
    bank_id: String,
    target_text: String,
    char_count: i64,
    total_keystrokes: i64,
    corrected_count: i64,
    duration_ms: i64,
}

fn query_exam_lines(conn: &Connection, session_id: &str) -> Result<Vec<ExamLineRow>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT ts, bank_id, target_text, char_count, total_keystrokes, corrected_count, duration_ms
             FROM lines
             WHERE session_id = ?1
             ORDER BY ts ASC, rowid ASC",
        )
        .map_err(|e| e.to_string())?;
    let mapped = stmt
        .query_map(params![session_id], |r| {
            Ok(ExamLineRow {
                ts: r.get(0)?,
                bank_id: r.get(1)?,
                target_text: r.get(2)?,
                char_count: r.get(3)?,
                total_keystrokes: r.get(4)?,
                corrected_count: r.get(5)?,
                duration_ms: r.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;
    mapped.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}

fn query_timed_first_key_lines(conn: &Connection, session_id: &str) -> Result<i64, String> {
    conn.query_row(
        "SELECT COUNT(*) FROM (
             SELECT k.line_id
             FROM keystrokes k
             INNER JOIN lines l ON l.session_id = k.session_id AND l.line_id = k.line_id
             WHERE k.session_id = ?1 AND k.idx = 0 AND l.char_count > 1
             GROUP BY k.line_id
             HAVING MIN(k.latency_ms) > 0
         )",
        params![session_id],
        |r| r.get::<_, i64>(0),
    )
    .map_err(|e| e.to_string())
}

fn compute_unified_exam_metrics(
    rows: &[ExamLineRow],
    timed_first_key_lines: i64,
) -> (f64, f64, i64, i64) {
    let mut sum_chars = 0i64;
    let mut sum_effective_chars = 0i64;
    let mut multi_char_lines = 0i64;
    let mut sum_ks = 0i64;
    let mut sum_clean_chars = 0i64;
    let mut sum_dur = 0i64;
    for row in rows {
        let c = row.char_count.max(0);
        let cr = row.corrected_count.clamp(0, c);
        sum_chars += c;
        if c > 1 {
            multi_char_lines += 1;
            sum_effective_chars += c - 1;
        } else {
            sum_effective_chars += c;
        }
        sum_ks += row.total_keystrokes.max(0);
        sum_clean_chars += c - cr;
        sum_dur += row.duration_ms.max(0);
    }
    sum_effective_chars += timed_first_key_lines.clamp(0, multi_char_lines);
    let raw_avg_cpm = if sum_dur >= 200 {
        (sum_effective_chars as f64) * 60_000.0 / (sum_dur as f64)
    } else {
        0.0
    };
    let raw_accuracy = if sum_chars > 0 {
        ((sum_clean_chars as f64) / (sum_chars as f64)).clamp(0.0, 1.0)
    } else {
        0.0
    };
    (raw_avg_cpm, raw_accuracy, sum_ks, sum_dur)
}

struct ExamMessageCtx<'a> {
    tier: &'a TierDef,
    exam: &'a ExamSpec,
    passed: bool,
    promoted: bool,
    progression: &'a ProgressionOverview,
    raw_avg_cpm: f64,
    actual_cpm: f64,
    raw_accuracy: f64,
    lines_completed: usize,
    xp_awarded: i64,
    coins_awarded: i64,
}

fn format_exam_message(ctx: &ExamMessageCtx<'_>) -> String {
    let required_lines = ctx.exam.bank_ids.len();
    if ctx.passed {
        if ctx.promoted && ctx.xp_awarded > 0 {
            format!(
                "恭喜通过「{}」综合晋级考！正式晋升{} · {}（+{} XP / +{} 积分）",
                ctx.tier.name,
                ctx.progression.rank.tier_name,
                ctx.progression.rank.title,
                ctx.xp_awarded,
                ctx.coins_awarded
            )
        } else if ctx.promoted {
            format!(
                "恭喜晋升「{} · {}」（均速 {:.1} CPM · 准度 {:.1}%）",
                ctx.progression.rank.tier_name,
                ctx.progression.rank.title,
                ctx.actual_cpm,
                ctx.raw_accuracy * 100.0
            )
        } else if ctx.xp_awarded > 0 {
            format!(
                "已通过「{}」晋级考（均速 {:.1} CPM · 准度 {:.1}%），获赠 +{} XP / +{} 积分！积累满 {} RP 后自动晋升",
                ctx.tier.name,
                ctx.actual_cpm,
                ctx.raw_accuracy * 100.0,
                ctx.xp_awarded,
                ctx.coins_awarded,
                ctx.tier.min_rp
            )
        } else {
            format!(
                "已刷新「{}」晋级考记录（均速 {:.1} CPM · 准度 {:.1}%）",
                ctx.tier.name,
                ctx.actual_cpm,
                ctx.raw_accuracy * 100.0
            )
        }
    } else {
        let mut gaps = Vec::new();
        if ctx.lines_completed < required_lines {
            gaps.push(format!(
                "题数不足（{}/{} 行）",
                ctx.lines_completed, required_lines
            ));
        }
        if ctx.raw_avg_cpm < ctx.exam.min_cpm {
            let gap = ctx.exam.min_cpm - ctx.raw_avg_cpm;
            if gap < 0.05 {
                gaps.push(format!(
                    "均速差 {:.2} CPM（当前 {:.2} / 目标 ≥ {:.0}）",
                    gap, ctx.raw_avg_cpm, ctx.exam.min_cpm
                ));
            } else {
                gaps.push(format!(
                    "均速差 {:.1} CPM（当前 {:.1} / 目标 ≥ {:.0}）",
                    gap, ctx.actual_cpm, ctx.exam.min_cpm
                ));
            }
        }
        if ctx.raw_accuracy < ctx.exam.min_accuracy {
            let gap_pct = (ctx.exam.min_accuracy - ctx.raw_accuracy) * 100.0;
            if gap_pct < 0.05 {
                gaps.push(format!(
                    "一次准度差 {:.2}%（当前 {:.2}% / 目标 ≥ {:.1}%）",
                    gap_pct,
                    ctx.raw_accuracy * 100.0,
                    ctx.exam.min_accuracy * 100.0
                ));
            } else {
                gaps.push(format!(
                    "一次准度差 {:.1}%（当前 {:.1}% / 目标 ≥ {:.1}%）",
                    gap_pct,
                    ctx.raw_accuracy * 100.0,
                    ctx.exam.min_accuracy * 100.0
                ));
            }
        }
        format!("暂未通过「{}」晋级考：{}", ctx.tier.name, gaps.join("；"))
    }
}

pub fn get_rank_exam(
    db: &AppDb,
    _data_dir: &Path,
    target_tier_id: &str,
) -> Result<RankExamSession, String> {
    let tier = RANK_TIERS
        .iter()
        .find(|t| t.id == target_tier_id)
        .ok_or_else(|| format!("未知段位: {}", target_tier_id))?;
    let exam = tier
        .exam
        .as_ref()
        .ok_or_else(|| format!("段位「{}」为起始段位，无需晋级考试", tier.name))?;

    ensure_exam_access(&get_progression(db)?, tier.id)?;
    let mut items = Vec::with_capacity(exam.bank_ids.len());
    let mut used_prompts: HashSet<String> = HashSet::new();

    for (slot_idx, bank_id) in exam.bank_ids.iter().enumerate() {
        // Always load built-in bank data so custom JSON files on disk can never override exam prompts
        let bank = wordbanks::get_builtin_wordbank_items(bank_id)?;
        if bank.items.is_empty() {
            return Err(format!("考试词库 {} 暂无可用题目", bank_id));
        }

        // Prefer safe, balanced 30..=54 char items; gracefully widen if a bank has fewer candidates
        let tight: Vec<&WordbankItem> = bank
            .items
            .iter()
            .filter(|it| {
                let len = it.target_text.chars().count();
                is_exam_safe_item(it)
                    && (30..=54).contains(&len)
                    && !used_prompts.contains(&it.prompt_text)
            })
            .collect();
        let balanced: Vec<&WordbankItem> = if tight.is_empty() {
            bank.items
                .iter()
                .filter(|it| {
                    let len = it.target_text.chars().count();
                    is_exam_safe_item(it)
                        && (20..=68).contains(&len)
                        && !used_prompts.contains(&it.prompt_text)
                })
                .collect()
        } else {
            Vec::new()
        };
        let safe_unused: Vec<&WordbankItem> = if tight.is_empty() && balanced.is_empty() {
            bank.items
                .iter()
                .filter(|it| is_exam_safe_item(it) && !used_prompts.contains(&it.prompt_text))
                .collect()
        } else {
            Vec::new()
        };
        let fallback_unused: Vec<&WordbankItem> =
            if tight.is_empty() && balanced.is_empty() && safe_unused.is_empty() {
                bank.items
                    .iter()
                    .filter(|it| !used_prompts.contains(&it.prompt_text))
                    .collect()
            } else {
                Vec::new()
            };

        let base_pool: Vec<&WordbankItem> = if !tight.is_empty() {
            tight
        } else if !balanced.is_empty() {
            balanced
        } else if !safe_unused.is_empty() {
            safe_unused
        } else if !fallback_unused.is_empty() {
            fallback_unused
        } else {
            bank.items.iter().collect()
        };

        // Narrow to [P25, P75] Shift-character load to keep difficulty consistent across random draws
        let pool: Vec<&WordbankItem> = if base_pool.len() >= 3 {
            let mut shifts: Vec<usize> = base_pool
                .iter()
                .map(|it| count_shift_chars(&it.target_text))
                .collect();
            shifts.sort_unstable();
            let p25 = shifts[shifts.len() / 4];
            let p75 = shifts[((shifts.len() - 1) * 3) / 4];
            let trimmed: Vec<&WordbankItem> = base_pool
                .iter()
                .copied()
                .filter(|it| (p25..=p75).contains(&count_shift_chars(&it.target_text)))
                .collect();
            if trimmed.len() >= 3 {
                trimmed
            } else {
                base_pool
            }
        } else {
            base_pool
        };

        let seed_bytes = Uuid::new_v4().into_bytes();
        let rand_val = u64::from_le_bytes([
            seed_bytes[0],
            seed_bytes[1],
            seed_bytes[2],
            seed_bytes[3],
            seed_bytes[4],
            seed_bytes[5],
            seed_bytes[6],
            seed_bytes[7],
        ]) ^ (slot_idx as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let chosen = pool[(rand_val as usize) % pool.len()].clone();
        used_prompts.insert(chosen.prompt_text.clone());
        items.push(chosen);
    }

    let exam_id = Uuid::new_v4().to_string();
    let now_ms = Local::now().timestamp_millis();
    let bank_ids: Vec<String> = exam.bank_ids.iter().map(|s| (*s).to_string()).collect();
    let targets: Vec<String> = items.iter().map(|it| it.target_text.clone()).collect();
    let banks_json = serde_json::to_string(&bank_ids).map_err(|e| e.to_string())?;
    let targets_json = serde_json::to_string(&targets).map_err(|e| e.to_string())?;
    {
        let conn = db.lock_conn()?;
        ensure_exam_tickets_table(&conn)?;
        conn.execute(
            "DELETE FROM exam_tickets WHERE submitted_at IS NULL AND issued_at < ?1",
            params![now_ms.saturating_sub(EXAM_TICKET_TTL_MS)],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO exam_tickets (exam_id, target_tier_id, issued_at, banks_json, targets_json)
             VALUES (?1, ?2, ?3, ?4, ?5)",
            params![exam_id, tier.id, now_ms, banks_json, targets_json],
        )
        .map_err(|e| e.to_string())?;
    }

    Ok(RankExamSession {
        exam_id,
        target_tier_id: tier.id.to_string(),
        target_tier_name: tier.name.to_string(),
        target_title: tier.title.to_string(),
        min_cpm: exam.min_cpm,
        min_accuracy: exam.min_accuracy,
        xp_reward: exam.xp_reward,
        coin_reward: exam.coin_reward,
        description: exam.description.to_string(),
        bank_ids,
        bank_labels: exam
            .bank_ids
            .iter()
            .map(|b| exam_bank_label(b).to_string())
            .collect(),
        items,
    })
}

pub fn submit_rank_exam(
    db: &AppDb,
    submission: &RankExamSubmission,
) -> Result<RankExamResult, String> {
    submit_rank_exam_inner(db, submission, cfg!(test))
}

pub(crate) fn submit_rank_exam_inner(
    db: &AppDb,
    submission: &RankExamSubmission,
    allow_legacy_unverified: bool,
) -> Result<RankExamResult, String> {
    let tier = RANK_TIERS
        .iter()
        .find(|t| t.id == submission.target_tier_id)
        .ok_or_else(|| format!("未知段位: {}", submission.target_tier_id))?;
    let exam = tier
        .exam
        .as_ref()
        .ok_or_else(|| format!("段位「{}」无需晋级考试", tier.name))?;

    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();
    let eid_opt = submission
        .exam_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    let sid_opt = submission
        .session_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let (outcome, should_bump) = {
        let conn = db.lock_conn()?;
        ensure_exam_tickets_table(&conn)?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let growth_started_at = read_meta_i64(&tx, "growth_started_at", 0);

        // 1. Ticket-bound flow: verify ticket, handle idempotent repeat, validate exact lines
        let (raw_avg_cpm, raw_accuracy, total_keystrokes, duration_ms, lines_completed) =
            if let Some(eid) = eid_opt {
                let ticket_row: Option<ExamTicketRow> = tx
                    .query_row(
                        "SELECT target_tier_id, issued_at, banks_json, targets_json, submitted_at, result_json
                         FROM exam_tickets
                         WHERE exam_id = ?1",
                        params![eid],
                        |r| {
                            Ok(ExamTicketRow {
                                target_tier_id: r.get(0)?,
                                issued_at: r.get(1)?,
                                banks_json: r.get(2)?,
                                targets_json: r.get(3)?,
                                submitted_at: r.get(4)?,
                                result_json: r.get(5)?,
                            })
                        },
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                let Some(ticket) = ticket_row else {
                    return Err("未找到对应的晋级考试试卷，请重新开考".to_string());
                };
                if ticket.target_tier_id != tier.id {
                    return Err("晋级考试试卷与目标段位不匹配".to_string());
                }
                if let (Some(_), Some(rj)) = (ticket.submitted_at, ticket.result_json.as_deref()) {
                    let stored: StoredExamOutcome = serde_json::from_str(rj)
                        .map_err(|e| format!("读取已提交考试结果失败: {}", e))?;
                    let progression =
                        evaluate_progression_in_conn(&tx, settings.daily_goal_chars, now)?.overview;
                    return Ok(RankExamResult {
                        passed: stored.passed,
                        promoted: stored.promoted,
                        target_tier_id: stored.target_tier_id,
                        target_tier_name: stored.target_tier_name,
                        target_title: stored.target_title,
                        min_cpm: stored.min_cpm,
                        min_accuracy: stored.min_accuracy,
                        actual_cpm: stored.actual_cpm,
                        actual_accuracy: stored.actual_accuracy,
                        xp_awarded: stored.xp_awarded,
                        coins_awarded: stored.coins_awarded,
                        message: stored.message,
                        progression,
                    });
                }

                if now_ms.saturating_sub(ticket.issued_at) > EXAM_TICKET_TTL_MS {
                    return Err("晋级考试试卷已过期，请重新开考".to_string());
                }

                let Some(sid) = sid_opt else {
                    return Err("缺少考试会话 ID，无法核验本次晋级考试成绩".to_string());
                };
                let used_by_other: Option<String> = tx
                    .query_row(
                        "SELECT exam_id FROM exam_tickets
                         WHERE session_id = ?1 AND exam_id != ?2 AND submitted_at IS NOT NULL
                         LIMIT 1",
                        params![sid, eid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                if used_by_other.is_some() {
                    return Err("该练习会话已绑定至其他已提交的晋级考试，请重新开考".to_string());
                }

                let expected_banks: Vec<String> = serde_json::from_str(&ticket.banks_json)
                    .map_err(|e| format!("考试试卷词库数据损坏: {}", e))?;
                let expected_targets: Vec<String> = serde_json::from_str(&ticket.targets_json)
                    .map_err(|e| format!("考试试卷题目数据损坏: {}", e))?;
                if expected_banks.len() != exam.bank_ids.len()
                    || expected_targets.len() != expected_banks.len()
                {
                    return Err("考试试卷题目数量异常，请重新开考".to_string());
                }

                let min_ts = ticket.issued_at.max(growth_started_at);
                let rows = query_exam_lines(&tx, sid)?;
                if rows.len() != expected_targets.len() {
                    return Err(format!(
                        "考试题数不匹配：应完成 {} 行，实际记录 {} 行",
                        expected_targets.len(),
                        rows.len()
                    ));
                }
                for (idx, row) in rows.iter().enumerate() {
                    if row.ts < min_ts {
                        return Err("考试记录早于试卷签发时间或成长周期起点，请重新开考".to_string());
                    }
                    if row.bank_id != expected_banks[idx] || row.target_text != expected_targets[idx]
                    {
                        return Err(format!(
                            "考试题目与已签发试卷不一致（第 {} 题），仅接受本次考试会话的完整记录",
                            idx + 1
                        ));
                    }
                }
                let timed_first_key_lines = query_timed_first_key_lines(&tx, sid)?;
                let (cpm, acc, ks, dur) =
                    compute_unified_exam_metrics(&rows, timed_first_key_lines);
                (cpm, acc, ks, dur, rows.len())
            } else if let Some(sid) = sid_opt {
                // Legacy session_id flow (no exam_id): still enforce unified CPM, period bound, and exact bank sequence
                let used_by_ticket: Option<String> = tx
                    .query_row(
                        "SELECT exam_id FROM exam_tickets
                         WHERE session_id = ?1 AND submitted_at IS NOT NULL
                         LIMIT 1",
                        params![sid],
                        |r| r.get(0),
                    )
                    .optional()
                    .map_err(|e| e.to_string())?;
                if used_by_ticket.is_some() {
                    return Err("该练习会话已绑定至其他已提交的晋级考试，请重新开考".to_string());
                }

                let rows = query_exam_lines(&tx, sid)?;
                if rows.len() != exam.bank_ids.len() {
                    return Err(format!(
                        "考试题数不匹配：应完成 {} 行，实际记录 {} 行",
                        exam.bank_ids.len(),
                        rows.len()
                    ));
                }
                for (idx, row) in rows.iter().enumerate() {
                    if row.ts < growth_started_at {
                        return Err("考试记录早于当前成长周期起点，请重新开考".to_string());
                    }
                    if row.bank_id != exam.bank_ids[idx] {
                        return Err(format!(
                            "练习会话词库序列与「{}」晋级考试不匹配，仅接受完整考试会话",
                            tier.name
                        ));
                    }
                }
                let timed_first_key_lines = query_timed_first_key_lines(&tx, sid)?;
                let (cpm, acc, ks, dur) =
                    compute_unified_exam_metrics(&rows, timed_first_key_lines);
                (cpm, acc, ks, dur, rows.len())
            } else if allow_legacy_unverified {
                let raw_cpm = if submission.avg_cpm.is_finite() {
                    submission.avg_cpm.max(0.0)
                } else {
                    0.0
                };
                let raw_acc = if submission.accuracy.is_finite() {
                    submission.accuracy.clamp(0.0, 1.0)
                } else {
                    0.0
                };
                (
                    raw_cpm,
                    raw_acc,
                    submission.total_keystrokes,
                    submission.duration_ms,
                    submission.lines_completed,
                )
            } else {
                return Err("缺少晋级考试试卷与会话 ID，无法核验成绩，请重新开考".to_string());
            };

        if raw_avg_cpm > 1200.0 {
            return Err("异常成绩数据：平均速度超出合理上限（1200 CPM）".to_string());
        }
        if lines_completed > 0 && duration_ms < (lines_completed as i64) * 1_500 {
            return Err("异常成绩数据：考核用时过短".to_string());
        }

        let actual_cpm = round_cpm_display(raw_avg_cpm);
        let required_lines = exam.bank_ids.len();
        let passed = lines_completed == required_lines
            && total_keystrokes > 0
            && duration_ms > 0
            && raw_avg_cpm >= exam.min_cpm
            && raw_accuracy >= exam.min_accuracy;

        let prev_prog = evaluate_progression_in_conn(&tx, settings.daily_goal_chars, now)?.overview;
        ensure_exam_access(&prev_prog, tier.id)?;
        let prev_tier_idx = find_tier_index(&prev_prog.rank.tier_id).unwrap_or(0);

        let (xp_awarded, coins_awarded) = if passed {
            let claim_key = format!("exam:{}", tier.id);
            tx.execute(
                "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                 VALUES (?1, ?2, ?3, ?4)
                 ON CONFLICT(target_tier_id) DO UPDATE SET
                    passed_at = MIN(rank_exams.passed_at, excluded.passed_at),
                    best_cpm = MAX(rank_exams.best_cpm, excluded.best_cpm),
                    best_accuracy = MAX(rank_exams.best_accuracy, excluded.best_accuracy)",
                params![tier.id, now_ms, actual_cpm, raw_accuracy],
            )
            .map_err(|e| e.to_string())?;

            let changed = tx
                .execute(
                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, 'exam', ?2, ?3, ?4)",
                    params![claim_key, exam.xp_reward, exam.coin_reward, now_ms],
                )
                .map_err(|e| e.to_string())?;
            if changed > 0 {
                (exam.xp_reward, exam.coin_reward)
            } else {
                (0, 0)
            }
        } else {
            (0, 0)
        };

        let after_prog = if passed {
            evaluate_progression_in_conn(&tx, settings.daily_goal_chars, now)?.overview
        } else {
            prev_prog
        };
        let next_tier_idx = find_tier_index(&after_prog.rank.tier_id).unwrap_or(0);
        let promoted = passed && next_tier_idx > prev_tier_idx;
        let message = format_exam_message(&ExamMessageCtx {
            tier,
            exam,
            passed,
            promoted,
            progression: &after_prog,
            raw_avg_cpm,
            actual_cpm,
            raw_accuracy,
            lines_completed,
            xp_awarded,
            coins_awarded,
        });
        let outcome = StoredExamOutcome {
            passed,
            promoted,
            target_tier_id: tier.id.to_string(),
            target_tier_name: tier.name.to_string(),
            target_title: tier.title.to_string(),
            min_cpm: exam.min_cpm,
            min_accuracy: exam.min_accuracy,
            actual_cpm,
            actual_accuracy: raw_accuracy,
            xp_awarded,
            coins_awarded,
            message,
        };

        if let Some(eid) = eid_opt {
            let result_json = serde_json::to_string(&outcome).map_err(|e| e.to_string())?;
            tx.execute(
                "UPDATE exam_tickets
                 SET submitted_at = ?2, passed = ?3, result_json = ?4, session_id = ?5
                 WHERE exam_id = ?1",
                params![eid, now_ms, if passed { 1 } else { 0 }, result_json, sid_opt],
            )
            .map_err(|e| e.to_string())?;
        }

        let needs_commit = passed || eid_opt.is_some();
        if needs_commit {
            tx.commit().map_err(|e| e.to_string())?;
        }
        (outcome, passed)
    };

    if should_bump {
        db.bump_data_version();
    }
    let progression = get_progression(db)?;

    Ok(RankExamResult {
        passed: outcome.passed,
        promoted: outcome.promoted,
        target_tier_id: outcome.target_tier_id,
        target_tier_name: outcome.target_tier_name,
        target_title: outcome.target_title,
        min_cpm: outcome.min_cpm,
        min_accuracy: outcome.min_accuracy,
        actual_cpm: outcome.actual_cpm,
        actual_accuracy: outcome.actual_accuracy,
        xp_awarded: outcome.xp_awarded,
        coins_awarded: outcome.coins_awarded,
        message: outcome.message,
        progression,
    })
}

struct CheckinPlan {
    streak_day: i64,
    cycle_day: i64,
    xp_awarded: i64,
    coins_awarded: i64,
    used_shield: bool,
    bonus_shield: bool,
    next_shields: i64,
}

fn plan_today_checkin(ctx: &EvaluatedContext) -> CheckinPlan {
    let yest_str = (ctx.today - Duration::days(1))
        .format("%Y-%m-%d")
        .to_string();
    let dby_str = (ctx.today - Duration::days(2))
        .format("%Y-%m-%d")
        .to_string();

    let used_shield = !ctx.effective_dates.contains(&yest_str)
        && ctx.effective_dates.contains(&dby_str)
        && ctx.streak_shields > 0;

    let prev_streak_day = if let Some(yest_rec) = ctx.checkins_by_date.get(&yest_str) {
        yest_rec.streak_day.max(1)
    } else if used_shield {
        ctx.checkins_by_date
            .get(&dby_str)
            .map(|r| r.streak_day.max(1))
            .unwrap_or(1)
    } else {
        0
    };
    let streak_day = prev_streak_day + 1;
    let cycle_day = ((streak_day - 1) % 7) + 1;
    let (xp_awarded, coins_awarded) = CHECKIN_REWARDS[(cycle_day - 1) as usize];

    let mut next_shields = ctx.streak_shields;
    if used_shield {
        next_shields = (next_shields - 1).max(0);
    }
    let bonus_shield = cycle_day == 7;
    if bonus_shield {
        next_shields += 1;
    }

    CheckinPlan {
        streak_day,
        cycle_day,
        xp_awarded,
        coins_awarded,
        used_shield,
        bonus_shield,
        next_shields,
    }
}

fn apply_today_checkin_tx(
    tx: &rusqlite::Transaction<'_>,
    today_str: &str,
    now_ms: i64,
    plan: &CheckinPlan,
) -> Result<bool, String> {
    let changed = tx
        .execute(
            "INSERT OR IGNORE INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                today_str,
                now_ms,
                plan.xp_awarded,
                plan.coins_awarded,
                plan.streak_day,
                if plan.used_shield { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;

    if changed > 0 && (plan.used_shield || plan.bonus_shield) {
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![plan.next_shields.to_string()],
        )
        .map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![now_ms.to_string()],
        )
        .map_err(|e| e.to_string())?;
    }
    Ok(changed > 0)
}

pub fn claim_daily_checkin(db: &AppDb) -> Result<ClaimResult, String> {
    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    let (xp_awarded, coins_awarded, message) = {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let today_str = ctx.today.format("%Y-%m-%d").to_string();
        if ctx.checkins_by_date.contains_key(&today_str) {
            return Err("今日已完成签到打卡".to_string());
        }

        let plan = plan_today_checkin(&ctx);
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        if !apply_today_checkin_tx(&tx, &today_str, now_ms, &plan)? {
            return Err("今日已完成签到打卡".to_string());
        }
        tx.commit().map_err(|e| e.to_string())?;

        let msg = if plan.used_shield && plan.bonus_shield {
            format!(
                "打卡成功！已消耗 1 张保护卡续命连胜，第 7 天宝箱额外赠送 +1 保护卡（+{} XP / +{} 积分）",
                plan.xp_awarded, plan.coins_awarded
            )
        } else if plan.used_shield {
            format!(
                "打卡成功！已消耗 1 张连胜保护卡续住记录（+{} XP / +{} 积分）",
                plan.xp_awarded, plan.coins_awarded
            )
        } else if plan.bonus_shield {
            format!(
                "第 7 天满签宝箱达成！额外获赠 +1 连胜保护卡（+{} XP / +{} 积分）",
                plan.xp_awarded, plan.coins_awarded
            )
        } else {
            format!(
                "第 {} 天打卡成功（+{} XP / +{} 积分）",
                plan.cycle_day, plan.xp_awarded, plan.coins_awarded
            )
        };
        (plan.xp_awarded, plan.coins_awarded, msg)
    };

    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message,
    })
}

pub fn claim_reward(db: &AppDb, claim_key: &str) -> Result<ClaimResult, String> {
    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    let (xp_awarded, coins_awarded, title) = {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let ov = &ctx.overview;

        let (kind, title, ready, claimed, xp_reward, coin_reward) =
            if let Some(stage_res) =
                resolve_single_stage_claim(claim_key, &ctx.metrics, &ctx.claimed_keys)
            {
                let (st_title, st_xp, st_coin) = stage_res?;
                ("achievement", st_title, true, false, st_xp, st_coin)
            } else {
                let found: Option<(&str, String, bool, bool, i64, i64)> = ov
                    .daily_quests
                    .iter()
                    .chain(ov.weekly_quests.iter())
                    .find(|q| q.claim_key == claim_key)
                    .map(|q| {
                        (
                            "quest",
                            q.title.clone(),
                            q.completed,
                            q.claimed,
                            q.xp_reward,
                            q.coin_reward,
                        )
                    })
                    .or_else(|| {
                        ov.milestones
                            .iter()
                            .find(|m| m.claim_key == claim_key)
                            .map(|m| {
                                (
                                    "milestone",
                                    m.title.clone(),
                                    m.unlocked,
                                    m.claimed,
                                    m.xp_reward,
                                    m.coin_reward,
                                )
                            })
                    });
                found.ok_or_else(|| format!("未找到对应奖励: {}", claim_key))?
            };
        if claimed {
            return Err("该奖励已领取".to_string());
        }
        if !ready {
            return Err("尚未达成领取条件".to_string());
        }

        let changed = conn
            .execute(
                "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                 VALUES (?1, ?2, ?3, ?4, ?5)",
                params![claim_key, kind, xp_reward, coin_reward, now_ms],
            )
            .map_err(|e| e.to_string())?;
        if changed == 0 {
            return Err("该奖励已领取".to_string());
        }
        (xp_reward, coin_reward, title)
    };

    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message: format!(
            "已领取「{}」（+{} XP / +{} 积分）",
            title, xp_awarded, coins_awarded
        ),
    })
}

pub fn claim_achievement_stages(db: &AppDb, family_id: &str) -> Result<ClaimResult, String> {
    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    let (count, xp_awarded, coins_awarded) = {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let stages = resolve_family_claimable_stages(family_id, &ctx.metrics, &ctx.claimed_keys)?;
        if stages.is_empty() {
            return Err("该成就当前没有可领取阶段".to_string());
        }
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let mut n = 0usize;
        let mut xp_sum = 0i64;
        let mut coin_sum = 0i64;
        for (ck, _title, xp, coin) in stages {
            let changed = tx
                .execute(
                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, 'achievement', ?2, ?3, ?4)",
                    params![ck, xp, coin, now_ms],
                )
                .map_err(|e| e.to_string())?;
            if changed > 0 {
                n += 1;
                xp_sum += xp;
                coin_sum += coin;
            }
        }
        tx.commit().map_err(|e| e.to_string())?;
        (n, xp_sum, coin_sum)
    };

    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message: format!(
            "已连续领取 {} 个阶段（+{} XP / +{} 积分）",
            count, xp_awarded, coins_awarded
        ),
    })
}

pub fn claim_all_rewards(db: &AppDb, scope: &str) -> Result<ClaimResult, String> {
    let claim_growth = matches!(scope, "growth" | "all");
    let claim_achs = matches!(scope, "achievements" | "all");
    if !claim_growth && !claim_achs {
        return Err(format!("无效的领取范围: {}", scope));
    }

    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();
    let today_str = now.date_naive().format("%Y-%m-%d").to_string();

    let (count, xp_awarded, coins_awarded) = {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        // Snapshot immutable activity metrics once across all multi-pass claim cascades.
        let activity = snapshot_activity_in_conn(&tx, now)?;
        let today_date = now.date_naive();
        let mut n = 0usize;
        let mut xp_sum = 0i64;
        let mut coin_sum = 0i64;

        for _pass in 0..8 {
            let mut_state = snapshot_mutable_in_conn(&tx)?;
            let ctx = build_context_from_snapshots(
                &activity,
                mut_state,
                settings.daily_goal_chars,
                today_date,
            );
            let ov = &ctx.overview;
            let mut pass_claimed = 0usize;

            if claim_growth {
                if !ov.checked_in_today {
                    let plan = plan_today_checkin(&ctx);
                    if apply_today_checkin_tx(&tx, &today_str, now_ms, &plan)? {
                        pass_claimed += 1;
                        xp_sum += plan.xp_awarded;
                        coin_sum += plan.coins_awarded;
                    }
                }
                for q in ov.daily_quests.iter().chain(ov.weekly_quests.iter()) {
                    if q.completed && !q.claimed {
                        let ch = tx
                            .execute(
                                "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                                 VALUES (?1, 'quest', ?2, ?3, ?4)",
                                params![q.claim_key, q.xp_reward, q.coin_reward, now_ms],
                            )
                            .map_err(|e| e.to_string())?;
                        if ch > 0 {
                            pass_claimed += 1;
                            xp_sum += q.xp_reward;
                            coin_sum += q.coin_reward;
                        }
                    }
                }
                for m in &ov.milestones {
                    if m.unlocked && !m.claimed {
                        let ch = tx
                            .execute(
                                "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                                 VALUES (?1, 'milestone', ?2, ?3, ?4)",
                                params![m.claim_key, m.xp_reward, m.coin_reward, now_ms],
                            )
                            .map_err(|e| e.to_string())?;
                        if ch > 0 {
                            pass_claimed += 1;
                            xp_sum += m.xp_reward;
                            coin_sum += m.coin_reward;
                        }
                    }
                }
            }

            if claim_achs {
                for fam in &crate::achievements::ACHIEVEMENT_FAMILIES {
                    if let Ok(stages) =
                        resolve_family_claimable_stages(fam.id, &ctx.metrics, &ctx.claimed_keys)
                    {
                        for (ck, _title, xp, coin) in stages {
                            let ch = tx
                                .execute(
                                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                                     VALUES (?1, 'achievement', ?2, ?3, ?4)",
                                    params![ck, xp, coin, now_ms],
                                )
                                .map_err(|e| e.to_string())?;
                            if ch > 0 {
                                pass_claimed += 1;
                                xp_sum += xp;
                                coin_sum += coin;
                            }
                        }
                    }
                }
            }

            n += pass_claimed;
            if pass_claimed == 0 {
                break;
            }
        }

        tx.commit().map_err(|e| e.to_string())?;
        (n, xp_sum, coin_sum)
    };

    if count == 0 {
        return Err("当前没有可领取的奖励".to_string());
    }
    db.bump_data_version();
    let progression = get_progression(db)?;
    Ok(ClaimResult {
        progression,
        xp_awarded,
        coins_awarded,
        message: format!(
            "已一键领取 {} 项奖励（+{} XP / +{} 积分）",
            count, xp_awarded, coins_awarded
        ),
    })
}

fn check_unlock_requirement(req: Option<&str>, rank_tier_id: &str) -> Result<(), String> {
    let Some(req) = req else {
        return Ok(());
    };
    if let Some(required_tier) = req.strip_prefix("rank:") {
        let cur_idx = find_tier_index(rank_tier_id).unwrap_or(0);
        let req_idx = find_tier_index(required_tier).unwrap_or(usize::MAX);
        if cur_idx < req_idx {
            let tier_name = RANK_TIERS
                .iter()
                .find(|t| t.id == required_tier)
                .map(|t| t.name)
                .unwrap_or(required_tier);
            return Err(format!("需先达到「{}」段位方可购买该商品", tier_name));
        }
    }
    Ok(())
}

pub fn purchase_reward_item(db: &AppDb, item_id: &str) -> Result<ProgressionOverview, String> {
    let entry = REWARD_CATALOG
        .iter()
        .find(|e| e.id == item_id)
        .ok_or_else(|| format!("未找到奖励物品: {}", item_id))?;

    let settings = get_settings(db);
    let now = Local::now();
    let now_ms = now.timestamp_millis();

    {
        let conn = db.lock_conn()?;
        let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, now)?;
        let current_coins = ctx.overview.coins;

        // Each voucher is consumed immediately. Store the two discounted purchases
        // in the normal ledger so ownership and spending sync like individual items.
        let kit = match entry.id {
            "field_kit" => Some(["sand", "paper"]),
            "voyage_kit" => Some(["starmap", "saturn"]),
            _ => None,
        };
        if let Some(parts) = kit {
            let mut part_entries = Vec::with_capacity(parts.len());
            for id in parts {
                let part = ctx
                    .overview
                    .rewards
                    .iter()
                    .find(|r| r.id == id)
                    .ok_or_else(|| "套装商品不存在".to_string())?;
                if part.unlocked {
                    return Err("已拥有套装中的商品，无法重复兑换".into());
                }
                check_unlock_requirement(
                    part.unlock_requirement.as_deref(),
                    &ctx.overview.rank.tier_id,
                )?;
                part_entries.push(part);
            }
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            let mut remaining = entry.cost_coins;
            for (idx, part) in part_entries.iter().enumerate() {
                let price = if idx == 0 {
                    part.cost_coins * 4 / 5
                } else {
                    remaining
                };
                tx.execute(
                    "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at) VALUES (?1, ?2, ?3, ?4)",
                    params![part.id, part.category, price, now_ms],
                )
                .map_err(|e| e.to_string())?;
                remaining = remaining.saturating_sub(price);
            }
            tx.commit().map_err(|e| e.to_string())?;
        } else if entry.repeatable {
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            let next_spent = read_meta_i64(&conn, "coins_spent", 0)
                .max(0)
                .saturating_add(entry.cost_coins);
            let shield_delta = if entry.id == "streak_shield_bundle" {
                3
            } else {
                1
            };
            let next_shields = ctx.streak_shields.saturating_add(shield_delta);
            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('coins_spent', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![next_spent.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![next_shields.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![now_ms.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.commit().map_err(|e| e.to_string())?;
        } else {
            if entry.cost_coins == 0 {
                return Err("该物品默认免费拥有，无需购买".to_string());
            }
            let already: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM unlocked_items WHERE item_id = ?1)",
                    params![entry.id],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                != 0;
            if already {
                return Err("该物品已解锁".to_string());
            }
            check_unlock_requirement(entry.unlock_requirement, &ctx.overview.rank.tier_id)?;
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            conn.execute(
                "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                 VALUES (?1, ?2, ?3, ?4)",
                params![entry.id, entry.category, entry.cost_coins, now_ms],
            )
            .map_err(|e| e.to_string())?;
        }
    };

    db.bump_data_version();
    get_progression(db)
}

pub fn equip_reward_item(
    db: &AppDb,
    item_id: &str,
    slot_override: Option<&str>,
) -> Result<ProgressionOverview, String> {
    let entry = REWARD_CATALOG
        .iter()
        .find(|e| e.id == item_id)
        .ok_or_else(|| format!("未找到装备物品: {}", item_id))?;

    if entry.repeatable || entry.category == "consumable" {
        return Err("消耗品无法装备".to_string());
    }
    if let Some(slot) = slot_override {
        if !slot.is_empty() && slot != entry.category {
            return Err(format!("物品 {} 不属于槽位 {}", item_id, slot));
        }
    }

    let now_ms = Local::now().timestamp_millis();
    {
        let conn = db.lock_conn()?;
        if entry.cost_coins > 0 {
            let owned: bool = conn
                .query_row(
                    "SELECT EXISTS(SELECT 1 FROM unlocked_items WHERE item_id = ?1)",
                    params![entry.id],
                    |r| r.get::<_, i64>(0),
                )
                .unwrap_or(0)
                != 0;
            if !owned {
                return Err("请先使用键力积分解锁该物品".to_string());
            }
        }
        conn.execute(
            "INSERT INTO equipped_items (slot, item_id, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(slot) DO UPDATE SET
                item_id = excluded.item_id,
                updated_at = excluded.updated_at",
            params![entry.category, entry.id, now_ms],
        )
        .map_err(|e| e.to_string())?;
    }

    db.bump_data_version();
    get_progression(db)
}

pub fn export_progression_sync_state(db: &AppDb) -> Result<ProgressionSyncState, String> {
    let conn = db.lock_conn()?;

    let mut checkins = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
                 FROM checkins ORDER BY date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(CheckinSyncRecord {
                    date: r.get(0)?,
                    claimed_at: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    streak_day: r.get(4)?,
                    used_shield: r.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            checkins.push(rec);
        }
    }

    let mut claimed_rewards = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT claim_key, kind, xp_awarded, coins_awarded, claimed_at
                 FROM claimed_rewards ORDER BY claimed_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(ClaimedRewardSyncRecord {
                    claim_key: r.get(0)?,
                    kind: r.get(1)?,
                    xp_awarded: r.get(2)?,
                    coins_awarded: r.get(3)?,
                    claimed_at: r.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            claimed_rewards.push(rec);
        }
    }

    let mut unlocked_items = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT item_id, category, cost_coins, unlocked_at
                 FROM unlocked_items ORDER BY unlocked_at ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(UnlockedItemSyncRecord {
                    item_id: r.get(0)?,
                    category: r.get(1)?,
                    cost_coins: r.get(2)?,
                    unlocked_at: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            unlocked_items.push(rec);
        }
    }

    let mut equipped_items = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT slot, item_id, updated_at FROM equipped_items")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    EquippedSlotSyncRecord {
                        item_id: r.get(1)?,
                        updated_at: r.get(2)?,
                    },
                ))
            })
            .map_err(|e| e.to_string())?;
        for (slot, rec) in rows.flatten() {
            equipped_items.insert(slot, rec);
        }
    }

    let mut passed_exams = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT target_tier_id, passed_at, best_cpm, best_accuracy
                 FROM rank_exams ORDER BY passed_at ASC, target_tier_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok(PassedRankExam {
                    target_tier_id: r.get(0)?,
                    passed_at: r.get(1)?,
                    best_cpm: r.get(2)?,
                    best_accuracy: r.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for rec in rows.flatten() {
            passed_exams.push(rec);
        }
    }

    let streak_shields = StreakShieldsSync {
        count: read_meta_i64(&conn, "streak_shields_count", 1).max(0),
        updated_at: read_meta_i64(&conn, "streak_shields_updated_at", 0).max(0),
    };

    Ok(ProgressionSyncState {
        growth_started_at: read_meta_i64(&conn, "growth_started_at", 0),
        growth_coin_credit: read_meta_i64(&conn, "growth_coin_credit", 0),
        consumable_spent: read_meta_i64(&conn, "coins_spent", 0).max(0),
        checkins,
        claimed_rewards,
        unlocked_items,
        equipped_items,
        streak_shields,
        passed_exams,
    })
}

pub fn merge_progression_sync_state(
    db: &AppDb,
    remote: &ProgressionSyncState,
) -> Result<bool, String> {
    let changed = {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let mut total_changes = 0usize;

        let local_start = read_meta_i64(&tx, "growth_started_at", 0);
        let remote_start = remote.growth_started_at.max(0);
        if remote_start > local_start {
            replace_growth_period(&tx, remote_start, remote.growth_coin_credit.max(0))?;
            total_changes += 1;
        }
        let current_period = remote_start >= local_start;
        for c in remote.checkins.iter().filter(|_| current_period) {
            let date = c.date.trim();
            if date.is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                     ON CONFLICT(date) DO UPDATE SET
                        claimed_at = excluded.claimed_at,
                        xp_awarded = excluded.xp_awarded,
                        coins_awarded = excluded.coins_awarded,
                        streak_day = excluded.streak_day,
                        used_shield = excluded.used_shield
                     WHERE excluded.claimed_at < checkins.claimed_at",
                    params![
                        date,
                        c.claimed_at.max(0),
                        c.xp_awarded.max(0),
                        c.coins_awarded.max(0),
                        c.streak_day.max(1),
                        if c.used_shield { 1 } else { 0 }
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for r in remote.claimed_rewards.iter().filter(|_| current_period) {
            let claim_key = r.claim_key.trim();
            if claim_key.is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)
                     ON CONFLICT(claim_key) DO UPDATE SET
                        kind = excluded.kind,
                        xp_awarded = excluded.xp_awarded,
                        coins_awarded = excluded.coins_awarded,
                        claimed_at = excluded.claimed_at
                     WHERE excluded.claimed_at < claimed_rewards.claimed_at",
                    params![
                        claim_key,
                        r.kind.trim(),
                        r.xp_awarded.max(0),
                        r.coins_awarded.max(0),
                        r.claimed_at.max(0)
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for u in &remote.unlocked_items {
            let item_id = u.item_id.trim();
            if item_id.is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(item_id) DO UPDATE SET
                        category = excluded.category,
                        cost_coins = excluded.cost_coins,
                        unlocked_at = excluded.unlocked_at
                     WHERE excluded.unlocked_at < unlocked_items.unlocked_at",
                    params![
                        item_id,
                        u.category.trim(),
                        u.cost_coins.max(0),
                        u.unlocked_at.max(0)
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for (slot, eq) in &remote.equipped_items {
            let slot = slot.trim();
            let item_id = eq.item_id.trim();
            if slot.is_empty() || item_id.is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO equipped_items (slot, item_id, updated_at)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(slot) DO UPDATE SET
                        item_id = excluded.item_id,
                        updated_at = excluded.updated_at
                     WHERE excluded.updated_at > equipped_items.updated_at
                        OR (excluded.updated_at = equipped_items.updated_at AND excluded.item_id > equipped_items.item_id)",
                    params![slot, item_id, eq.updated_at.max(0)],
                )
                .map_err(|e| e.to_string())?;
        }

        for ex in remote.passed_exams.iter().filter(|_| current_period) {
            let tid = ex.target_tier_id.trim();
            if tid.is_empty() {
                continue;
            }
            let best_cpm = if ex.best_cpm.is_finite() {
                ex.best_cpm.max(0.0)
            } else {
                0.0
            };
            let best_acc = if ex.best_accuracy.is_finite() {
                ex.best_accuracy.clamp(0.0, 1.0)
            } else {
                0.0
            };
            total_changes += tx
                .execute(
                    "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                     VALUES (?1, ?2, ?3, ?4)
                     ON CONFLICT(target_tier_id) DO UPDATE SET
                        passed_at = MIN(rank_exams.passed_at, excluded.passed_at),
                        best_cpm = MAX(rank_exams.best_cpm, excluded.best_cpm),
                        best_accuracy = MAX(rank_exams.best_accuracy, excluded.best_accuracy)
                     WHERE excluded.passed_at < rank_exams.passed_at
                        OR excluded.best_cpm > rank_exams.best_cpm
                        OR excluded.best_accuracy > rank_exams.best_accuracy",
                    params![tid, ex.passed_at.max(0), best_cpm, best_acc],
                )
                .map_err(|e| e.to_string())?;
        }

        let local_consumable_spent = read_meta_i64(&tx, "coins_spent", 0).max(0);
        let remote_consumable_spent = remote.consumable_spent.max(0);
        if remote_consumable_spent > local_consumable_spent {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('coins_spent', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote_consumable_spent.to_string()],
            )
            .map_err(|e| e.to_string())?;
            total_changes += 1;
        }

        let local_shield_updated = read_meta_i64(&tx, "streak_shields_updated_at", 0).max(0);
        let local_shield_count = read_meta_i64(&tx, "streak_shields_count", 1).max(0);
        let remote_shield_updated = remote.streak_shields.updated_at.max(0);
        let remote_shield_count = remote.streak_shields.count.max(0);
        if remote_shield_updated > local_shield_updated
            || (remote_shield_updated == local_shield_updated
                && remote_shield_count > local_shield_count)
        {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote_shield_count.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote_shield_updated.to_string()],
            )
            .map_err(|e| e.to_string())?;
            total_changes += 1;
        }

        tx.commit().map_err(|e| e.to_string())?;
        total_changes > 0
    };

    if changed {
        db.bump_data_version();
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_events_batch;
    use serde_json::json;
    use std::fs;

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("st-prog-{}-{}", label, Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn growth_reset_excludes_old_activity_keeps_wallet_and_rejects_stale_sync() {
        let db = AppDb::open_memory().unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO meta (key, value) VALUES ('sync_enabled', '1')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();
        let dir = temp_dir("reset-growth");
        let event = |id: &str, ts: i64| serde_json::json!({
            "type":"line_complete", "id":id, "sessionId":"session", "ts":ts, "bankId":"en-words",
            "charCount":65, "totalKeystrokes":65, "accuracy":1.0, "cpm":500.0
        });
        let insert = |ev| crate::ingest::ingest_local_events_batch(&db, &dir, &[ev]).unwrap();
        let now = Local::now().timestamp_millis();
        assert_eq!(insert(event("old", now-1000)), 1);
        claim_daily_checkin(&db).unwrap();
        let before = get_progression(&db).unwrap();
        let stale = export_progression_sync_state(&db).unwrap();
        assert!(before.total_xp > 0 && before.achievements.iter().any(|a| a.unlocked));
        let fresh = reset_growth(&db).unwrap();
        assert_eq!(fresh.coins, before.coins);
        assert_eq!((fresh.rank.tier_id.as_str(), fresh.rank.division.as_str(), fresh.total_xp), ("bronze", "III", 0));
        let state = export_progression_sync_state(&db).unwrap();
        let other = AppDb::open_memory().unwrap();
        assert!(merge_progression_sync_state(&other, &stale).unwrap());
        assert!(merge_progression_sync_state(&other, &state).unwrap());
        assert!(!merge_progression_sync_state(&other, &stale).unwrap());
        assert_eq!(get_progression(&other).unwrap().total_xp, 0);
        insert(event("delayed", now-500));
        assert_eq!(get_progression(&db).unwrap().total_xp, 0);
        insert(event("new", state.growth_started_at));
        assert!(get_progression(&db).unwrap().total_xp > 0);
        for table in ["lines", "sync_outbox"] {
            let n: i64 = db.lock_conn().unwrap().query_row(&format!("SELECT COUNT(*) FROM {table}"), [], |r| r.get(0)).unwrap();
            assert_eq!(n, 3);
        }
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn every_promotion_requires_the_next_distinct_exam() {
        let db = AppDb::open_memory().unwrap();
        let dir = temp_dir("ladder");
        db.lock_conn().unwrap().execute("INSERT INTO claimed_rewards VALUES ('seed','exam',1300000,0,1)", []).unwrap();
        let mut mixes = HashSet::new();
        for t in RANK_TIERS.iter().skip(1) {
            let exam = get_rank_exam(&db, &dir, t.id).unwrap();
            assert!(!exam.exam_id.is_empty());
            assert!(mixes.insert(exam.bank_ids.clone()));
            let mut submission = RankExamSubmission {
                target_tier_id: t.id.into(), avg_cpm: exam.min_cpm, accuracy: exam.min_accuracy,
                keystroke_accuracy: exam.min_accuracy, total_keystrokes: 340, duration_ms: 35000,
                lines_completed: exam.items.len() - 1,
                session_id: None,
                exam_id: None,
            };
            assert!(!submit_rank_exam(&db, &submission).unwrap().passed);
            submission.lines_completed += 1;
            let res = submit_rank_exam(&db, &submission).unwrap();
            assert!(res.promoted && res.passed);
            assert_eq!(res.progression.rank.tier_id, t.id);
        }
        assert!(get_progression(&db).unwrap().next_exam.is_none());
        let _ = fs::remove_dir_all(dir);
    }

    #[test]
    fn rank_ladder_8_tiers_dual_gate_and_challenger_pinnacle() {
        let empty = HashMap::new();
        let (r0, l0, ex0) = compute_rank(0, &empty);
        assert_eq!(r0.tier_id, "bronze");
        assert_eq!(r0.tier_name, "青铜");
        assert_eq!(r0.division, "III");
        assert_eq!(r0.title, "键海启程");
        assert_eq!(r0.next_tier_rp, 5_000);
        assert_eq!(l0.len(), 8);
        assert_eq!(l0[7].tier_id, "challenger");
        assert_eq!(l0[7].name, "王者");
        assert!(l0[0].current && l0[0].unlocked);
        assert!(!l0[1].unlocked);
        let ex0 = ex0.expect("expected silver next exam");
        assert_eq!(ex0.target_tier_id, "silver");
        assert!(!ex0.eligible && !ex0.blocked_by_exam);

        // Verify smooth progressive RP gaps summing to 500,000 for Challenger
        let gaps: Vec<i64> = RANK_TIERS.windows(2).map(|w| w[1].min_rp - w[0].min_rp).collect();
        assert_eq!(gaps, vec![5_000, 10_000, 20_000, 45_000, 80_000, 140_000, 200_000]);
        assert_eq!(gaps.iter().sum::<i64>(), 500_000);

        // RP >= 5000 without Silver exam -> blocked at Bronze I (progress = 1.0)
        let (r_blk, l_blk, ex_blk) = compute_rank(5_000, &empty);
        assert_eq!(r_blk.tier_id, "bronze");
        assert_eq!(r_blk.division, "I");
        assert!((r_blk.progress - 1.0).abs() < 1e-6);
        assert!(!l_blk[1].unlocked);
        let ex_blk = ex_blk.unwrap();
        assert!(ex_blk.eligible && ex_blk.blocked_by_exam);

        // After passing Silver exam, 5000 RP promotes to Silver III targeting Gold (15000)
        let mut passed = HashMap::new();
        passed.insert(
            "silver".to_string(),
            PassedRankExam {
                target_tier_id: "silver".to_string(),
                passed_at: 1_000,
                best_cpm: 120.0,
                best_accuracy: 0.92,
            },
        );
        let (r_sil, l_sil, ex_gold) = compute_rank(5_000, &passed);
        assert_eq!(r_sil.tier_id, "silver");
        assert_eq!(r_sil.tier_name, "白银");
        assert_eq!(r_sil.division, "III");
        assert_eq!(r_sil.title, "盲打初成");
        assert_eq!(r_sil.next_tier_rp, 15_000);
        assert!(l_sil[1].current && l_sil[1].unlocked);
        assert_eq!(ex_gold.unwrap().target_tier_id, "gold");

        // Passing all 7 exams + 500,000 RP reaches Challenger (no division, no next exam)
        for tid in [
            "gold",
            "platinum",
            "diamond",
            "master",
            "grandmaster",
            "challenger",
        ] {
            passed.insert(
                tid.to_string(),
                PassedRankExam {
                    target_tier_id: tid.to_string(),
                    passed_at: 2_000,
                    best_cpm: 600.0,
                    best_accuracy: 0.99,
                },
            );
        }
        // A saved exam remains valid across a balance change, but RP is still required.
        for (idx, tier) in RANK_TIERS.iter().enumerate().skip(1) {
            let below = compute_rank(tier.min_rp - 1, &passed).0;
            assert_eq!(below.tier_id, RANK_TIERS[idx - 1].id);
            assert_eq!(compute_rank(tier.min_rp, &passed).0.tier_id, tier.id);
        }
        let (r_ch, l_ch, ex_none) = compute_rank(500_000, &passed);
        assert_eq!(r_ch.tier_id, "challenger");
        assert_eq!(r_ch.tier_name, "王者");
        assert_eq!(r_ch.division, "");
        assert_eq!(r_ch.title, "键道王者");
        assert!((r_ch.progress - 1.0).abs() < 1e-6);
        assert!(ex_none.is_none());
        assert!(l_ch.iter().all(|t| t.unlocked));

        let (lvl1, xp1, next1) = compute_level(0);
        assert_eq!((lvl1, xp1, next1), (1, 0, 250));
        let (lvl2, xp2, next2) = compute_level(260);
        assert_eq!((lvl2, xp2, next2), (2, 10, 325));
    }

    #[test]
    fn get_and_submit_rank_exam_enforces_standards_and_promotes() {
        let dir = temp_dir("exam");
        let db = AppDb::open_memory().unwrap();

        // Bronze has no exam
        assert!(get_rank_exam(&db, &dir, "bronze").is_err());

        assert!(get_rank_exam(&db, &dir, "silver").is_err());
        db.lock_conn().unwrap().execute(
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'exam', 5100, 0, 1000)", [],
        ).unwrap();
        // Silver exam returns 4 distinct balanced items from 4 banks
        let silver_exam = get_rank_exam(&db, &dir, "silver").unwrap();
        assert!(!silver_exam.exam_id.is_empty());
        assert_eq!(silver_exam.target_tier_id, "silver");
        assert_eq!(silver_exam.items.len(), 4);
        assert_eq!(silver_exam.bank_ids.len(), 4);
        assert_eq!(silver_exam.bank_labels, vec!["中文常用", "英文高频词", "纯数字", "标点符号"]);

        assert!(get_rank_exam(&db, &dir, "challenger").is_err());
        let before = get_progression(&db).unwrap();
        assert_eq!(before.rank.tier_id, "bronze");
        assert_eq!(before.rank.division, "I");
        assert!(before.next_exam.as_ref().unwrap().blocked_by_exam);

        // Fail attempt (below 100 CPM)
        let fail_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 85.0,
                accuracy: 0.95,
                keystroke_accuracy: 0.95,
                total_keystrokes: 200,
                duration_ms: 140_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            },
        )
        .unwrap();
        assert!(!fail_res.passed);
        assert!(!fail_res.promoted);
        assert_eq!(fail_res.xp_awarded, 0);
        assert_eq!(fail_res.progression.rank.tier_id, "bronze");

        // Pass attempt -> promotes Bronze -> Silver, awards +180 XP / +80 coins once
        let pass_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 132.5,
                accuracy: 0.93,
                keystroke_accuracy: 0.91,
                total_keystrokes: 220,
                duration_ms: 95_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            },
        )
        .unwrap();
        assert!(pass_res.passed);
        assert!(pass_res.promoted);
        assert_eq!(pass_res.xp_awarded, 180);
        assert_eq!(pass_res.coins_awarded, 80);
        assert_eq!(pass_res.progression.rank.tier_id, "silver");
        assert_eq!(pass_res.progression.passed_exams.len(), 1);
        assert_eq!(
            pass_res.progression.next_exam.as_ref().unwrap().target_tier_id,
            "gold"
        );

        // Re-passing updates best_cpm/best_accuracy without double-awarding XP/coins
        let re_pass = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 165.0,
                accuracy: 0.97,
                keystroke_accuracy: 0.96,
                total_keystrokes: 220,
                duration_ms: 80_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            },
        )
        .unwrap();
        assert!(re_pass.passed);
        assert!(!re_pass.promoted);
        assert_eq!(re_pass.xp_awarded, 0);
        assert_eq!(re_pass.coins_awarded, 0);
        assert!((re_pass.progression.passed_exams[0].best_cpm - 165.0).abs() < 0.01);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_checkin_consumes_shield_to_preserve_streak_and_is_idempotent() {
        let db = AppDb::open_memory().unwrap();
        let today = Local::now().date_naive();
        let dby = today - Duration::days(2);
        let dby_str = dby.format("%Y-%m-%d").to_string();
        let dby_ts = local_date_start_ms(dby) + 3_600_000;

        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                 VALUES (?1, ?2, 60, 20, 1, 0)",
                params![dby_str, dby_ts],
            )
            .unwrap();
        }

        let before = get_progression(&db).unwrap();
        assert_eq!(before.streak_shields, 1);
        assert!(!before.checked_in_today);
        assert_eq!(before.checkin_cycle_day, 2);

        let res = claim_daily_checkin(&db).unwrap();
        assert_eq!(res.xp_awarded, 80);
        assert_eq!(res.coins_awarded, 25);
        assert!(res.progression.checked_in_today);
        assert_eq!(res.progression.streak_shields, 0);
        assert_eq!(res.progression.streak_days, 3);
        assert_eq!(res.progression.coins, 45);

        assert!(claim_daily_checkin(&db).is_err());
    }

    #[test]
    fn quest_milestone_achievement_claims_and_vault_key_effect_purchase_equip_accounting() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();

        let mut events = vec![json!({
            "id": "ss-p1", "ts": now_ms - 60_000, "sessionId": "sp1", "epoch": 0, "type": "session_start",
            "bankId": "weak-drill", "bankName": "强化弱项", "languageId": "stealthtype-studio"
        })];
        for n in 0..8 {
            events.push(json!({
                "id": format!("lp-{}", n), "ts": now_ms - 50_000 + n * 4_000, "sessionId": "sp1",
                "epoch": 0, "type": "line_complete", "bankId": "weak-drill", "lineId": format!("lp-{}", n),
                "promptText": "test", "targetText": "test",
                "charCount": 200, "hanziCount": 0, "totalKeystrokes": 200,
                "errorCount": 0, "correctedCount": 0, "durationMs": 40_000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &events).unwrap();

        let p0 = get_progression(&db).unwrap();
        assert_eq!(p0.daily_quests.len(), 6);
        assert_eq!(p0.weekly_quests.len(), 5);
        assert_eq!(p0.milestones.len(), 18);
        assert_eq!(p0.achievements.len(), 108);
        assert_eq!(
            p0.achievements.iter().map(|a| a.id.as_str()).collect::<HashSet<_>>().len(),
            108
        );
        assert_eq!(p0.rewards.len(), 188);
        assert_eq!(p0.rewards.iter().map(|r| &r.id).collect::<HashSet<_>>().len(), 188);
        assert_eq!(p0.rewards.iter().filter(|r| r.category == "key_effect").count(), 60);
        assert_eq!(p0.rewards.iter().filter(|r| r.category == "keyboard_style").count(), 60);
        assert_eq!(p0.rewards.iter().filter(|r| r.category == "sound_pack").count(), 24);
        for (category, count) in [("hand_material",14),("desk_theme",14),("rank_frame",12),("consumable",4)] {
            assert_eq!(p0.rewards.iter().filter(|r| r.category == category).count(), count);
        }
        assert_eq!(p0.equipped.key_effect, "none");
        assert_eq!(p0.equipped.keyboard_style, "kbd_3d_studio");
        assert_eq!(p0.unclaimed_quest_count, 6);
        assert_eq!(p0.unclaimed_milestone_count, 1);
        assert!(p0.unclaimed_achievement_count >= 5);
        assert!(p0.unclaimed_achievement_stage_count >= p0.unclaimed_achievement_count);
        assert_eq!(
            p0.unclaimed_count,
            1 + (p0.unclaimed_quest_count
                + p0.unclaimed_milestone_count
                + p0.unclaimed_achievement_count) as i64
        );

        let r_checkin = claim_daily_checkin(&db).unwrap();
        assert_eq!(r_checkin.coins_awarded, 20);
        let q_key = p0.daily_quests[0].claim_key.clone();
        let r_q = claim_reward(&db, &q_key).unwrap();
        assert_eq!(r_q.xp_awarded, 80);
        assert_eq!(r_q.coins_awarded, 30);
        assert!(claim_reward(&db, &q_key).is_err());

        claim_reward(&db, "milestone:ms_keys_1k").unwrap();
        // Verify batch claiming multiple stages of ach_speed_peak (100/140/180/220/260/300 -> 6 stages!)
        let speed_batch = claim_achievement_stages(&db, "ach_speed_peak").unwrap();
        assert_eq!(speed_batch.xp_awarded, 60 + 80 + 110 + 130 + 190 + 240);
        assert_eq!(speed_batch.coins_awarded, 25 + 35 + 45 + 55 + 80 + 105);
        assert!(claim_achievement_stages(&db, "ach_speed_peak").is_err());
        // Legacy alias for an already-claimed stage must be rejected (no double claim!)
        assert!(claim_reward(&db, "achievement:ach_speed_180").is_err());
        let after_claims = claim_achievement_stages(&db, "ach_acc_perfect_lines").unwrap();
        // Verify coins reflect base + checkin + quest + ms + speed_batch + perfect_lines (1 & 5)
        // Base(16) + checkin(20) + quest(30) + ms(40) + speed(345) + perf(30+56) = 537
        assert_eq!(after_claims.progression.coins, 537);

        // Cannot equip locked key_effect or keyboard_style before buying
        assert!(equip_reward_item(&db, "spark_firework", None).is_err());
        assert!(equip_reward_item(&db, "kbd_alu_obsidian_gold", None).is_err());

        // Seed enough coins to verify tiered epic (800) and rare (480) + keyboard_style (300) accounting
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO meta (key, value) VALUES ('growth_coin_credit', '1500')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();

        // Purchase & equip spark_firework (epic, 800 coins) -> 2037 - 800 = 1237 left
        let bought_fx = purchase_reward_item(&db, "spark_firework").unwrap();
        assert_eq!(bought_fx.coins, 1237);
        let eq_fx = equip_reward_item(&db, "spark_firework", None).unwrap();
        assert_eq!(eq_fx.equipped.key_effect, "spark_firework");
        assert!(eq_fx
            .rewards
            .iter()
            .find(|r| r.id == "spark_firework")
            .unwrap()
            .equipped);

        // Purchase aurora (rare, 480 coins) -> 757 left; buy streak_shield (240) -> 517; buy kbd_alu_titanium (300) -> 217
        let bought = purchase_reward_item(&db, "aurora").unwrap();
        assert_eq!(bought.coins, 757);
        assert!(purchase_reward_item(&db, "aurora").is_err());
        let bought_shield = purchase_reward_item(&db, "streak_shield").unwrap();
        assert_eq!(bought_shield.coins, 517);
        let bought_kbd = purchase_reward_item(&db, "kbd_alu_titanium").unwrap();
        assert_eq!(bought_kbd.coins, 217);
        let eq_kbd = equip_reward_item(&db, "kbd_alu_titanium", None).unwrap();
        assert_eq!(eq_kbd.equipped.keyboard_style, "kbd_alu_titanium");

        let eq = equip_reward_item(&db, "aurora", None).unwrap();
        assert_eq!(eq.equipped.hand_material, "aurora");
        assert_eq!(eq.equipped.key_effect, "spark_firework");
        assert_eq!(eq.equipped.keyboard_style, "kbd_alu_titanium");

        // Verify claim_all_rewards works atomically
        let all_res = claim_all_rewards(&db, "all").unwrap();
        assert!(all_res.xp_awarded > 0);
        assert_eq!(all_res.progression.unclaimed_quest_count, 0);
        assert_eq!(all_res.progression.unclaimed_milestone_count, 0);
    }

    #[test]
    fn legacy_achievement_keys_map_cleanly_and_infinite_stages_advance() {
        use crate::achievements::{ACHIEVEMENT_FAMILIES, LEGACY_ACH_STAGE_MAP, stage_spec_for};
        assert_eq!(ACHIEVEMENT_FAMILIES.len(), 108);
        assert_eq!(LEGACY_ACH_STAGE_MAP.len(), 108);
        let fam_ids: HashSet<&str> = ACHIEVEMENT_FAMILIES.iter().map(|f| f.id).collect();
        assert_eq!(fam_ids.len(), 108);
        for (legacy_id, (fid, stage)) in LEGACY_ACH_STAGE_MAP {
            let fam = ACHIEVEMENT_FAMILIES
                .iter()
                .find(|f| f.id == fid)
                .unwrap_or_else(|| panic!("legacy {} -> missing family {}", legacy_id, fid));
            assert!(
                stage >= 1 && stage <= fam.stages.len() as u32,
                "legacy {} -> invalid stage {} for {}",
                legacy_id,
                stage,
                fid
            );
        }

        // Verify infinite repeatable stage pays flat non-inflationary prestige stipend (0 RP, 60 Coins)
        let total_lines_fam = ACHIEVEMENT_FAMILIES
            .iter()
            .find(|f| f.id == "ach_total_lines")
            .unwrap();
        let last = stage_spec_for(total_lines_fam, total_lines_fam.stages.len() as u32).unwrap();
        let rep1 = stage_spec_for(total_lines_fam, total_lines_fam.stages.len() as u32 + 1).unwrap();
        let rep25 = stage_spec_for(total_lines_fam, total_lines_fam.stages.len() as u32 + 25).unwrap();
        assert!(rep1.0 > last.0 && rep25.0 > rep1.0);
        assert_eq!((rep1.1, rep1.2, rep1.3, rep1.5), (0, 60, "legendary", true));
        assert_eq!((rep25.1, rep25.2, rep25.3, rep25.5), (0, 60, "legendary", true));

        // Verify legacy claimed key blocks double-claiming in DB
        let db = AppDb::open_memory().unwrap();
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO claimed_rewards VALUES ('achievement:ach_lines_10', 'achievement', 55, 25, 1000)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO claimed_rewards VALUES ('achievement:ach_lines_50', 'achievement', 100, 40, 1000)",
                [],
            )
            .unwrap();
        }
        let p = get_progression(&db).unwrap();
        let lines_ach = p.achievements.iter().find(|a| a.id == "ach_total_lines").unwrap();
        assert_eq!(lines_ach.claimed_stage_count, 2);
        assert_eq!(lines_ach.stage_progress[0].status, "claimed");
        assert_eq!(lines_ach.stage_progress[1].status, "claimed");
        assert!(claim_reward(&db, "achievement:ach_total_lines:s1").is_err());
        assert!(claim_reward(&db, "achievement:ach_total_lines:s2").is_err());
    }

    #[test]
    fn keyboard_style_sync_merges_via_lww() {
        let db_a = AppDb::open_memory().unwrap();
        let db_b = AppDb::open_memory().unwrap();
        equip_reward_item(&db_a, "kbd_mech_classic", None).unwrap();
        let mut st = export_progression_sync_state(&db_a).unwrap();
        assert_eq!(st.equipped_items.get("keyboard_style").unwrap().item_id, "kbd_mech_classic");
        st.equipped_items.get_mut("keyboard_style").unwrap().updated_at += 5_000;
        assert!(merge_progression_sync_state(&db_b, &st).unwrap());
        assert_eq!(get_progression(&db_b).unwrap().equipped.keyboard_style, "kbd_mech_classic");
    }

    #[test]
    fn progression_sync_export_and_crdt_lww_merge_includes_exams_and_key_effect() {
        let db_a = AppDb::open_memory().unwrap();
        let db_b = AppDb::open_memory().unwrap();

        db_a.lock_conn().unwrap().execute(
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'exam', 5100, 0, 1000)", [],
        ).unwrap();
        claim_daily_checkin(&db_a).unwrap();
        submit_rank_exam(
            &db_a,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 140.0,
                accuracy: 0.94,
                keystroke_accuracy: 0.92,
                total_keystrokes: 200,
                duration_ms: 85_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            },
        )
        .unwrap();

        let state_a = export_progression_sync_state(&db_a).unwrap();
        assert_eq!(state_a.checkins.len(), 1);
        assert_eq!(state_a.passed_exams.len(), 1);
        assert_eq!(state_a.passed_exams[0].target_tier_id, "silver");

        let mut remote = state_a.clone();
        remote.equipped_items.insert(
            "key_effect".to_string(),
            EquippedSlotSyncRecord {
                item_id: "aqua_ripple".to_string(),
                updated_at: 9_999_999_999_999,
            },
        );
        remote.streak_shields = StreakShieldsSync {
            count: 3,
            updated_at: 9_999_999_999_999,
        };

        assert!(merge_progression_sync_state(&db_b, &remote).unwrap());
        // Second identical merge is a no-op
        assert!(!merge_progression_sync_state(&db_b, &remote).unwrap());

        // Merging a higher best_cpm for the same silver exam updates cleanly
        let mut better = remote.clone();
        better.passed_exams[0].best_cpm = 175.0;
        assert!(merge_progression_sync_state(&db_b, &better).unwrap());

        let pb = get_progression(&db_b).unwrap();
        assert!(pb.checked_in_today);
        assert_eq!(pb.equipped.key_effect, "aqua_ripple");
        assert_eq!(pb.streak_shields, 3);
        assert_eq!(pb.passed_exams.len(), 1);
        assert!((pb.passed_exams[0].best_cpm - 175.0).abs() < 0.01);
    }

    #[test]
    fn infinite_achievement_guards_and_curated_fixes() {
        use crate::achievements::{ACHIEVEMENT_FAMILIES, stage_spec_for};
        for id in [
            "ach_total_rp_milestone",
            "ach_ach_stages_claimed",
            "ach_level_milestone",
            "ach_daily_keys",
            "ach_spec_night_owl",
        ] {
            let fam = ACHIEVEMENT_FAMILIES.iter().find(|f| f.id == id).unwrap();
            assert!(
                fam.repeat_step.is_none(),
                "expected repeat_step removed from {}",
                id
            );
        }
        let bank_all = ACHIEVEMENT_FAMILIES
            .iter()
            .find(|f| f.id == "ach_bank_all")
            .unwrap();
        assert_eq!(bank_all.stages.last().unwrap().target, 40);

        let rp_fam = ACHIEVEMENT_FAMILIES
            .iter()
            .find(|f| f.id == "ach_total_rp_milestone")
            .unwrap();
        assert_eq!(rp_fam.stages.last().unwrap().target, 500_000);

        for fam in &ACHIEVEMENT_FAMILIES {
            if fam.repeat_step.is_some() {
                let rep = stage_spec_for(fam, fam.stages.len() as u32 + 10).unwrap();
                assert_eq!(rep.1, 0, "repeat XP must be 0 for {}", fam.id);
                assert_eq!(rep.2, 60, "repeat Coin must be 60 for {}", fam.id);
                assert_eq!(rep.3, "legendary");
                assert!(rep.5);
            }
        }
    }

    #[test]
    fn claim_all_rewards_matches_shield_continuity_and_day7_bonus() {
        // Case 1: shield-bridged gap increments streak_day by +1 (not +2)
        let db1 = AppDb::open_memory().unwrap();
        let today = Local::now().date_naive();
        let dby = today - Duration::days(2);
        let dby_str = dby.format("%Y-%m-%d").to_string();
        let dby_ts = local_date_start_ms(dby) + 3_600_000;
        db1.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                 VALUES (?1, ?2, 60, 20, 1, 0)",
                params![dby_str, dby_ts],
            )
            .unwrap();
        let r1 = claim_all_rewards(&db1, "growth").unwrap();
        assert_eq!(r1.xp_awarded, 80);
        assert_eq!(r1.coins_awarded, 25);
        assert_eq!(r1.progression.streak_shields, 0);
        let streak_day: i64 = db1
            .lock_conn()
            .unwrap()
            .query_row(
                "SELECT streak_day FROM checkins WHERE date = ?1",
                params![today.format("%Y-%m-%d").to_string()],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(streak_day, 2);

        // Case 2: Day 7 via claim_all_rewards grants +1 bonus streak shield
        let db2 = AppDb::open_memory().unwrap();
        let yest = today - Duration::days(1);
        let yest_str = yest.format("%Y-%m-%d").to_string();
        let yest_ts = local_date_start_ms(yest) + 3_600_000;
        db2.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                 VALUES (?1, ?2, 160, 60, 6, 0)",
                params![yest_str, yest_ts],
            )
            .unwrap();
        let r2 = claim_all_rewards(&db2, "growth").unwrap();
        assert_eq!(r2.xp_awarded, 300);
        assert_eq!(r2.coins_awarded, 150);
        assert_eq!(r2.progression.streak_shields, 2);
    }

    #[test]
    fn right_hand_fingers_map_to_r2_r3_r4_and_count_correct_only() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();
        let events = vec![
            json!({"id":"ks-1","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":0,"expected":" ","actual":" ","correct":true,"wasCorrected":false,"finger":"右1","latencyMs":100}),
            json!({"id":"ks-2","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":1,"expected":"j","actual":"j","correct":true,"wasCorrected":false,"finger":"右2","latencyMs":100}),
            json!({"id":"ks-3","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":2,"expected":"j","actual":"x","correct":false,"wasCorrected":false,"finger":"右2","latencyMs":100}),
            json!({"id":"ks-4","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":3,"expected":"k","actual":"k","correct":true,"wasCorrected":false,"finger":"右3","latencyMs":100}),
            json!({"id":"ks-5","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":4,"expected":"k","actual":"k","correct":true,"wasCorrected":false,"finger":"右3","latencyMs":100}),
            json!({"id":"ks-6","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":5,"expected":"l","actual":"l","correct":true,"wasCorrected":false,"finger":"右4","latencyMs":100}),
            json!({"id":"ks-7","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":6,"expected":"l","actual":"l","correct":true,"wasCorrected":false,"finger":"右4","latencyMs":100}),
            json!({"id":"ks-8","ts":now_ms,"sessionId":"s-f","epoch":0,"type":"keystroke","bankId":"en-common","lineId":"l1","idx":7,"expected":"l","actual":"l","correct":true,"wasCorrected":false,"finger":"右4","latencyMs":100}),
        ];
        ingest_events_batch(&db, &events).unwrap();
        let p = get_progression(&db).unwrap();
        let r1 = p.achievements.iter().find(|a| a.id == "ach_finger_r1_master").unwrap();
        let r2 = p.achievements.iter().find(|a| a.id == "ach_finger_r2_master").unwrap();
        let r3 = p.achievements.iter().find(|a| a.id == "ach_finger_r3_master").unwrap();
        assert!(r1.description.contains("右2"));
        assert!(r2.description.contains("右3"));
        assert!(r3.description.contains("右4"));
        assert_eq!(r1.current, 1); // wrong keystroke excluded, right thumb excluded
        assert_eq!(r2.current, 2);
        assert_eq!(r3.current, 3);
    }

    #[test]
    fn activity_xp_scales_by_chars_and_logic_guards_hold() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();

        // Short 1-char line yields 0 XP and does NOT count toward ach_acc_no_backspace
        ingest_events_batch(
            &db,
            &[json!({
                "id":"short-1","ts":now_ms-20_000,"sessionId":"s-xp","epoch":0,"type":"line_complete",
                "bankId":"en-common","lineId":"short-1","promptText":"a","targetText":"a",
                "charCount":1,"hanziCount":0,"totalKeystrokes":1,"errorCount":0,"correctedCount":0,
                "durationMs":1500,"cpm":40.0,"wpm":8.0,"accuracy":1.0,"keystrokeAccuracy":1.0,"avgErrorLagChars":0.0
            })],
        )
        .unwrap();
        let p_short = get_progression(&db).unwrap();
        assert_eq!(p_short.total_xp, 0);
        assert_eq!(
            p_short
                .achievements
                .iter()
                .find(|a| a.id == "ach_acc_no_backspace")
                .unwrap()
                .current,
            0
        );

        // Normal 41-char line @ 98% acc yields 41/20 (2) + round(41*0.42) (17) = 19 XP
        // Shift line with no shift_finger must NOT count toward shift_clean_lines
        ingest_events_batch(
            &db,
            &[
                json!({
                    "id":"norm-1","ts":now_ms-10_000,"sessionId":"s-xp","epoch":0,"type":"line_complete",
                    "bankId":"en-common","lineId":"norm-1","promptText":"x","targetText":"x",
                    "charCount":41,"hanziCount":0,"totalKeystrokes":120,"errorCount":0,"correctedCount":0,
                    "durationMs":12_000,"cpm":205.0,"wpm":41.0,"accuracy":0.98,"keystrokeAccuracy":0.98,"avgErrorLagChars":0.0
                }),
                json!({
                    "id":"ks-n1","ts":now_ms-9_000,"sessionId":"s-xp","epoch":0,"type":"keystroke",
                    "bankId":"en-common","lineId":"norm-1","idx":0,"expected":"a","actual":"a",
                    "correct":true,"wasCorrected":false,"finger":"左1","shiftFinger":null,"possibleShiftMiss":false,"latencyMs":100
                }),
                json!({
                    "id":"shift-line","ts":now_ms-5_000,"sessionId":"s-xp","epoch":0,"type":"line_complete",
                    "bankId":"left-shift","lineId":"shift-line","promptText":"A","targetText":"A",
                    "charCount":30,"hanziCount":0,"totalKeystrokes":30,"errorCount":0,"correctedCount":0,
                    "durationMs":10_000,"cpm":180.0,"wpm":36.0,"accuracy":1.0,"keystrokeAccuracy":1.0,"avgErrorLagChars":0.0
                }),
                json!({
                    "id":"ks-s1","ts":now_ms-4_000,"sessionId":"s-xp","epoch":0,"type":"keystroke",
                    "bankId":"left-shift","lineId":"shift-line","idx":0,"expected":"A","actual":"A",
                    "correct":true,"wasCorrected":false,"finger":"左1","shiftFinger":"右5","possibleShiftMiss":false,"latencyMs":100
                }),
            ],
        )
        .unwrap();
        let p_norm = get_progression(&db).unwrap();
        // valid_line_ks = 1 + 41 + 30 = 72 (ignores spammy totalKeystrokes=120) -> 72/20 = 3
        // Smooth linear accuracy ramp [0.88, 1.00] -> [0.18, 0.42]:
        //   short-1 (1 @ 1.00): round(1 * 0.42) = 0
        //   norm-1 (41 @ 0.98): round(41 * 0.38) = 16
        //   shift-line (30 @ 1.00): round(30 * 0.42) = 13
        // => line_char_scaled_xp = 29 => total 32
        assert_eq!(p_norm.total_xp, 32);
        assert_eq!(
            p_norm
                .achievements
                .iter()
                .find(|a| a.id == "ach_acc_no_backspace")
                .unwrap()
                .current,
            2
        );
        assert_eq!(
            p_norm
                .achievements
                .iter()
                .find(|a| a.id == "ach_acc_shift_clean")
                .unwrap()
                .current,
            1
        );

        // Lowering daily_goal_chars to 100 clamps daily quest at 300 while keeping career achievements floored at 1,000
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO meta (key, value) VALUES ('daily_goal_chars', '100')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();
        }
        let p_low_goal = get_progression(&db).unwrap();
        assert_eq!(
            p_low_goal
                .daily_quests
                .iter()
                .find(|q| q.id == "daily_keys")
                .unwrap()
                .target,
            300
        );
        assert_eq!(
            p_low_goal
                .achievements
                .iter()
                .find(|a| a.id == "ach_daily_goal_days")
                .unwrap()
                .current,
            0
        );
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO meta (key, value) VALUES ('daily_goal_chars', '500')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();
        }
        let p_mid_goal = get_progression(&db).unwrap();
        assert_eq!(
            p_mid_goal
                .daily_quests
                .iter()
                .find(|q| q.id == "daily_keys")
                .unwrap()
                .target,
            500
        );
        assert_eq!(
            p_mid_goal
                .achievements
                .iter()
                .find(|a| a.id == "ach_daily_goal_days")
                .unwrap()
                .current,
            0
        );

        // Free alternate defaults do NOT count toward ach_spec_full_loadout
        equip_reward_item(&db, "click", None).unwrap();
        equip_reward_item(&db, "kbd_mech_classic", None).unwrap();
        let p_free = get_progression(&db).unwrap();
        assert_eq!(
            p_free
                .achievements
                .iter()
                .find(|a| a.id == "ach_spec_full_loadout")
                .unwrap()
                .current,
            0
        );
    }

    #[test]
    fn rank_exam_ignores_custom_disk_overrides_and_validates_session_id() {
        let dir = temp_dir("exam-security");
        let db = AppDb::open_memory().unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO claimed_rewards VALUES ('seed:rp', 'exam', 5100, 0, 1000)",
                [],
            )
            .unwrap();

        // Write malicious custom override JSON trying to spoof zh-common exam prompts
        let sentinel = "CUSTOM_OVERRIDE_SENTINEL_1234567890_ABCDEF";
        let spoof = json!({
            "id": "zh-common",
            "name": "spoof",
            "description": "spoof",
            "items": [
                { "promptText": sentinel, "targetText": sentinel, "tags": [] }
            ]
        });
        fs::write(dir.join("zh-common.json"), spoof.to_string()).unwrap();

        for _ in 0..5 {
            let ex = get_rank_exam(&db, &dir, "silver").unwrap();
            assert!(!ex.items.iter().any(|it| it.prompt_text.contains(sentinel)));
        }

        // Impossible avg_cpm > 1200 and duration_ms < lines * 1500 are rejected
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 1200.1,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 10_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            }
        )
        .is_err());
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 200.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 5_999,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            }
        )
        .is_err());

        // Ordinary practice lines (4x en-words) are rejected even without exam_id or with a ticket
        let now_ms = Local::now().timestamp_millis();
        let mut ordinary_events = Vec::new();
        for i in 0..4 {
            ordinary_events.push(json!({
                "id": format!("ord-{}", i), "ts": now_ms - 60_000 + i * 5_000,
                "sessionId": "practice-ordinary", "epoch": 0, "type": "line_complete",
                "bankId": "en-words", "lineId": format!("ord-{}", i),
                "promptText": "p", "targetText": "t",
                "charCount": 20, "hanziCount": 0, "totalKeystrokes": 20,
                "errorCount": 0, "correctedCount": 0, "durationMs": 11_780,
                "cpm": 96.8, "wpm": 19.4, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &ordinary_events).unwrap();
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 150.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 80,
                duration_ms: 47_120,
                lines_completed: 4,
                session_id: Some("practice-ordinary".to_string()),
                exam_id: None,
            }
        )
        .is_err());

        // Unified CPM check: 4 x 20-char lines @ 620ms interval (11,780ms/line, 47,120ms total)
        // yields 76 * 60000 / 47120 = 96.774... -> 96.8 CPM (fails Silver 100.0, NOT old 101.9 CPM!)
        let mut boundary_events = Vec::new();
        for (i, bank_id) in SILVER_BANKS.iter().enumerate() {
            boundary_events.push(json!({
                "id": format!("bnd-{}", i), "ts": now_ms - 55_000 + (i as i64) * 5_000,
                "sessionId": "exam-boundary", "epoch": 0, "type": "line_complete",
                "bankId": bank_id, "lineId": format!("bnd-{}", i),
                "promptText": "p", "targetText": "t",
                "charCount": 20, "hanziCount": 0, "totalKeystrokes": 20,
                "errorCount": 0, "correctedCount": 0, "durationMs": 11_780,
                "cpm": 96.8, "wpm": 19.4, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &boundary_events).unwrap();
        let boundary_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 101.9,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 80,
                duration_ms: 47_120,
                lines_completed: 4,
                session_id: Some("exam-boundary".to_string()),
                exam_id: None,
            },
        )
        .unwrap();
        assert!(!boundary_res.passed);
        assert!((boundary_res.actual_cpm - 96.8).abs() < 0.01);

        // Unrounded threshold guard: 99.96 CPM rounds to display 100.0 but still fails >= 100.0
        assert!(!submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 99.96,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 100_000,
                lines_completed: 4,
                session_id: None,
                exam_id: None,
            }
        )
        .unwrap()
        .passed);

        // Ticket-bound exam validation: reject ordinary session, missing/wrong tier, missing session_id
        let ticket = get_rank_exam(&db, &dir, "silver").unwrap();
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 200.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 47_120,
                lines_completed: 4,
                session_id: Some("practice-ordinary".to_string()),
                exam_id: Some(ticket.exam_id.clone()),
            }
        )
        .is_err());
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "gold".to_string(),
                avg_cpm: 200.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 47_120,
                lines_completed: 4,
                session_id: Some("practice-ordinary".to_string()),
                exam_id: Some(ticket.exam_id.clone()),
            }
        )
        .is_err());
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 200.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 200,
                duration_ms: 47_120,
                lines_completed: 4,
                session_id: None,
                exam_id: Some(ticket.exam_id.clone()),
            }
        )
        .is_err());

        // When ticket lines match exact (bank_id, target_text), SQLite overrides lying payload values
        let slow_base_ts = Local::now().timestamp_millis();
        let mut slow_events = Vec::new();
        for (i, (bank_id, item)) in ticket.bank_ids.iter().zip(ticket.items.iter()).enumerate() {
            slow_events.push(json!({
                "id": format!("ex-s-{}", i), "ts": slow_base_ts + (i as i64) * 5_000,
                "sessionId": "exam-slow", "epoch": 0, "type": "line_complete",
                "bankId": bank_id, "lineId": format!("ex-s-{}", i),
                "promptText": item.prompt_text, "targetText": item.target_text,
                "charCount": 31, "hanziCount": 0, "totalKeystrokes": 31,
                "errorCount": 0, "correctedCount": 0, "durationMs": 30_000,
                "cpm": 60.0, "wpm": 12.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &slow_events).unwrap();
        let spoof_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 500.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 300,
                duration_ms: 20_000,
                lines_completed: 4,
                session_id: Some("exam-slow".to_string()),
                exam_id: Some(ticket.exam_id.clone()),
            },
        )
        .unwrap();
        assert!(!spoof_res.passed);
        assert!((spoof_res.actual_cpm - 60.0).abs() < 0.2);

        // Idempotent repeat submission of failed ticket returns identical stored result
        let repeat_fail = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 999.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 999,
                duration_ms: 20_000,
                lines_completed: 4,
                session_id: Some("exam-slow".to_string()),
                exam_id: Some(ticket.exam_id.clone()),
            },
        )
        .unwrap();
        assert!(!repeat_fail.passed);
        assert_eq!(repeat_fail.actual_cpm, spoof_res.actual_cpm);

        // Issue fresh ticket; reusing exam-slow session_id must be rejected
        let pass_ticket = get_rank_exam(&db, &dir, "silver").unwrap();
        assert_ne!(pass_ticket.exam_id, ticket.exam_id);
        assert!(submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 500.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 300,
                duration_ms: 20_000,
                lines_completed: 4,
                session_id: Some("exam-slow".to_string()),
                exam_id: Some(pass_ticket.exam_id.clone()),
            }
        )
        .is_err());

        // Passing DB lines matching issued ticket succeed even if payload reported lower numbers
        let fast_base_ts = Local::now().timestamp_millis();
        let mut fast_events = Vec::new();
        for (i, (bank_id, item)) in pass_ticket
            .bank_ids
            .iter()
            .zip(pass_ticket.items.iter())
            .enumerate()
        {
            fast_events.push(json!({
                "id": format!("ex-f-{}", i), "ts": fast_base_ts + (i as i64) * 3_000,
                "sessionId": "exam-fast", "epoch": 0, "type": "line_complete",
                "bankId": bank_id, "lineId": format!("ex-f-{}", i),
                "promptText": item.prompt_text, "targetText": item.target_text,
                "charCount": 41, "hanziCount": 0, "totalKeystrokes": 41,
                "errorCount": 0, "correctedCount": 2, "durationMs": 16_000,
                "cpm": 150.0, "wpm": 30.0, "accuracy": 0.951, "keystrokeAccuracy": 0.951, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &fast_events).unwrap();
        let auth_res = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 10.0,
                accuracy: 0.1,
                keystroke_accuracy: 0.1,
                total_keystrokes: 10,
                duration_ms: 999_999,
                lines_completed: 1,
                session_id: Some("exam-fast".to_string()),
                exam_id: Some(pass_ticket.exam_id.clone()),
            },
        )
        .unwrap();
        assert!(auth_res.passed && auth_res.promoted);
        assert_eq!(auth_res.xp_awarded, 180);
        assert!((auth_res.actual_cpm - 150.0).abs() < 0.2);
        assert!((auth_res.actual_accuracy - (39.0 / 41.0)).abs() < 0.001);

        // Repeat submission of passed ticket returns exact stored result (xp_awarded=180, promoted=true) without re-awarding
        let repeat_pass = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 10.0,
                accuracy: 0.1,
                keystroke_accuracy: 0.1,
                total_keystrokes: 10,
                duration_ms: 999_999,
                lines_completed: 1,
                session_id: Some("exam-fast".to_string()),
                exam_id: Some(pass_ticket.exam_id.clone()),
            },
        )
        .unwrap();
        assert!(repeat_pass.passed && repeat_pass.promoted);
        assert_eq!(repeat_pass.xp_awarded, 180);
        assert_eq!(repeat_pass.progression.total_xp, auth_res.progression.total_xp);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn workshop_kits_charge_once_and_never_duplicate_owned_parts() {
        let db = AppDb::open_memory().unwrap();
        assert!(purchase_reward_item(&db, "field_kit").is_err());
        db.set_meta("growth_coin_credit", "10000").unwrap();
        let before = get_progression(&db).unwrap();
        let after = purchase_reward_item(&db, "field_kit").unwrap();
        assert_eq!(after.coins, before.coins - 460);
        assert_eq!(after.streak_shields, before.streak_shields);
        for id in ["sand", "paper"] {
            assert!(after.rewards.iter().any(|r| r.id == id && r.unlocked));
            assert_eq!(equip_reward_item(&db, id, None).unwrap().equipped.sound_pack, id);
        }
        assert!(purchase_reward_item(&db, "field_kit").is_err());
        let partial = purchase_reward_item(&db, "saturn").unwrap();
        assert!(purchase_reward_item(&db, "voyage_kit").is_err());
        let rollback = get_progression(&db).unwrap();
        assert_eq!(partial.coins, rollback.coins);
        assert!(!rollback.rewards.iter().any(|r| r.id == "starmap" && r.unlocked));
    }

    #[test]
    fn shop_price_anomaly_fixed_and_rank_frames_gated() {
        let e_white = REWARD_CATALOG
            .iter()
            .find(|e| e.id == "kbd_alu_e_white")
            .unwrap();
        assert_eq!(e_white.cost_coins, 1250);

        let crown = REWARD_CATALOG
            .iter()
            .find(|e| e.id == "obsidian_crown")
            .unwrap();
        let wings = REWARD_CATALOG
            .iter()
            .find(|e| e.id == "phoenix_wings")
            .unwrap();
        assert_eq!(crown.name, "大师鎏金冠");
        assert_eq!(crown.unlock_requirement, Some("rank:master"));
        assert_eq!(wings.unlock_requirement, Some("rank:challenger"));

        let db = AppDb::open_memory().unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO meta (key, value) VALUES ('growth_coin_credit', '10000')
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                [],
            )
            .unwrap();

        // Bronze cannot buy Master/Challenger frames
        assert!(purchase_reward_item(&db, "obsidian_crown").is_err());
        assert!(purchase_reward_item(&db, "phoenix_wings").is_err());

        // Reaching Master unlocks obsidian_crown but not phoenix_wings
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO claimed_rewards VALUES ('seed:master', 'exam', 160000, 0, 1000)",
                [],
            )
            .unwrap();
            for tid in ["silver", "gold", "platinum", "diamond", "master"] {
                conn.execute(
                    "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                     VALUES (?1, 1000, 350.0, 0.97)",
                    params![tid],
                )
                .unwrap();
            }
        }
        let bought = purchase_reward_item(&db, "obsidian_crown").unwrap();
        assert!(bought
            .rewards
            .iter()
            .find(|r| r.id == "obsidian_crown")
            .unwrap()
            .unlocked);
        assert!(purchase_reward_item(&db, "phoenix_wings").is_err());

        // Already-owned frame can still be equipped even after growth reset drops rank back to Bronze
        reset_growth(&db).unwrap();
        let eq = equip_reward_item(&db, "obsidian_crown", None).unwrap();
        assert_eq!(eq.equipped.rank_frame, "obsidian_crown");
    }

    #[test]
    fn plan_c_decouples_rank_rp_from_checkins_and_claims() {
        let dir = temp_dir("plan-c");
        let db_zero = AppDb::open_memory().unwrap();
        let today = Local::now().date_naive();
        {
            let conn = db_zero.lock_conn().unwrap();
            for day_offset in 0..28i64 {
                let d = today - Duration::days(27 - day_offset);
                let ds = d.format("%Y-%m-%d").to_string();
                let ts = local_date_start_ms(d) + 3_600_000;
                conn.execute(
                    "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                     VALUES (?1, ?2, 160, 60, ?3, 0)",
                    params![ds, ts, day_offset + 1],
                )
                .unwrap();
            }
            conn.execute(
                "INSERT INTO claimed_rewards VALUES ('milestone:seed', 'milestone', 5000, 500, 1000)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO claimed_rewards VALUES ('daily:seed:q', 'quest', 2000, 200, 1000)",
                [],
            )
            .unwrap();
        }
        let p_zero = get_progression(&db_zero).unwrap();
        assert!(p_zero.total_xp >= 11_000);
        assert!(p_zero.level > 1);
        assert_eq!(p_zero.rank.rp, 0);
        assert_eq!(p_zero.rank.tier_id, "bronze");
        assert_eq!(
            p_zero
                .achievements
                .iter()
                .find(|a| a.id == "ach_total_rp_milestone")
                .unwrap()
                .current,
            0
        );
        assert!(get_rank_exam(&db_zero, &dir, "silver").is_err());

        // Same typing input with vs without claiming rewards yields identical rank.rp
        let db_unclaimed = AppDb::open_memory().unwrap();
        let db_claimed = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();
        let mut events = Vec::new();
        for i in 0..10 {
            events.push(json!({
                "id": format!("pc-{}", i), "ts": now_ms - 50_000 + (i as i64) * 3_000,
                "sessionId": "s-pc", "epoch": 0, "type": "line_complete",
                "bankId": "weak-drill", "lineId": format!("pc-{}", i),
                "promptText": "p", "targetText": "t",
                "charCount": 60, "hanziCount": 0, "totalKeystrokes": 60,
                "errorCount": 0, "correctedCount": 0, "durationMs": 15_000,
                "cpm": 240.0, "wpm": 48.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db_unclaimed, &events).unwrap();
        ingest_events_batch(&db_claimed, &events).unwrap();
        claim_all_rewards(&db_claimed, "all").unwrap();

        let p_u = get_progression(&db_unclaimed).unwrap();
        let p_c = get_progression(&db_claimed).unwrap();
        // 10 lines * 60 chars = 600 valid keys -> activity_xp = 600/20 + 10*round(60*0.42) = 30 + 250 = 280
        // daily_practice_rp = floor(min(600, 500) * 0.8) = 400
        // rank_rp = 280*2 + 400 = 960
        assert_eq!(p_u.rank.rp, 960);
        assert_eq!(p_c.rank.rp, p_u.rank.rp);
        assert!(p_c.total_xp > p_u.total_xp);
        assert!(p_c.coins > p_u.coins);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn claim_all_rewards_converges_in_single_call() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();
        let mut events = vec![json!({
            "id": "ss-conv", "ts": now_ms - 90_000, "sessionId": "s-conv", "epoch": 0,
            "type": "session_start", "bankId": "weak-drill", "bankName": "强化弱项",
            "languageId": "stealthtype-studio"
        })];
        for i in 0..12 {
            events.push(json!({
                "id": format!("cv-{}", i), "ts": now_ms - 80_000 + (i as i64) * 4_000,
                "sessionId": "s-conv", "epoch": 0, "type": "line_complete",
                "bankId": "weak-drill", "lineId": format!("cv-{}", i),
                "promptText": "p", "targetText": "t",
                "charCount": 200, "hanziCount": 0, "totalKeystrokes": 200,
                "errorCount": 0, "correctedCount": 0, "durationMs": 40_000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0, "avgErrorLagChars": 0.0
            }));
        }
        ingest_events_batch(&db, &events).unwrap();

        let res = claim_all_rewards(&db, "all").unwrap();
        assert!(res.xp_awarded > 0);
        assert_eq!(res.progression.unclaimed_count, 0);
        assert_eq!(res.progression.unclaimed_quest_count, 0);
        assert_eq!(res.progression.unclaimed_milestone_count, 0);
        assert_eq!(res.progression.unclaimed_achievement_count, 0);
        assert_eq!(res.progression.unclaimed_achievement_stage_count, 0);
        assert!(claim_all_rewards(&db, "all").is_err());
    }

    #[test]
    fn smooth_accuracy_xp_eliminates_96_percent_cliff() {
        let now_ms = Local::now().timestamp_millis();
        let eval_single = |char_count: i64, acc: f64| -> i64 {
            let db = AppDb::open_memory().unwrap();
            ingest_events_batch(
                &db,
                &[json!({
                    "id": "sm-1", "ts": now_ms, "sessionId": "s-sm", "epoch": 0,
                    "type": "line_complete", "bankId": "en-common", "lineId": "sm-1",
                    "promptText": "p", "targetText": "t",
                    "charCount": char_count, "hanziCount": 0, "totalKeystrokes": char_count,
                    "errorCount": 1, "correctedCount": 1, "durationMs": 10_000,
                    "cpm": 150.0, "wpm": 30.0, "accuracy": acc, "keystrokeAccuracy": acc,
                    "avgErrorLagChars": 1.0
                })],
            )
            .unwrap();
            get_progression(&db).unwrap().total_xp
        };

        // 24 chars (95.83%) vs 25 chars (96.00%): eliminates the old 7 XP cliff (0 XP diff here)
        let xp_24 = eval_single(24, 23.0 / 24.0);
        let xp_25 = eval_single(25, 24.0 / 25.0);
        assert_eq!(xp_24, 9); // 23/20 (1) + round(24 * 0.3367) (8)
        assert_eq!(xp_25, 9); // 24/20 (1) + round(25 * 0.34 = 8.499999999999998) (8)
        assert!((xp_25 - xp_24).abs() <= 1);

        // Verify ramp anchors: 88% -> 0.18, 94% -> 0.30, 100% -> 0.42
        assert_eq!(eval_single(50, 0.88), 2 + 9); // 49/20=2, round(50*0.18)=9
        assert_eq!(eval_single(50, 0.94), 2 + 15); // 49/20=2, round(50*0.30)=15
        assert_eq!(eval_single(50, 1.00), 2 + 21); // 49/20=2, round(50*0.42)=21
    }

    #[test]
    fn exam_draw_trims_shift_load_to_iqr_and_persists_tickets() {
        let dir = temp_dir("exam-shift");
        let db = AppDb::open_memory().unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO claimed_rewards VALUES ('seed:plat', 'exam', 35000, 0, 1000)",
                [],
            )
            .unwrap();
        for tid in ["silver", "gold"] {
            db.lock_conn()
                .unwrap()
                .execute(
                    "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                     VALUES (?1, 1000, 220.0, 0.96)",
                    params![tid],
                )
                .unwrap();
        }
        let ex1 = get_rank_exam(&db, &dir, "platinum").unwrap();
        let ex2 = get_rank_exam(&db, &dir, "platinum").unwrap();
        assert_ne!(ex1.exam_id, ex2.exam_id);

        let ticket_count: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM exam_tickets", [], |r| r.get(0))
            .unwrap();
        assert_eq!(ticket_count, 2);

        for (bank_id, item) in ex1.bank_ids.iter().zip(ex1.items.iter()) {
            let bank = wordbanks::get_builtin_wordbank_items(bank_id).unwrap();
            let base_pool: Vec<&WordbankItem> = bank
                .items
                .iter()
                .filter(|it| {
                    let len = it.target_text.chars().count();
                    is_exam_safe_item(it) && (30..=54).contains(&len)
                })
                .collect();
            if base_pool.len() >= 3 {
                let mut shifts: Vec<usize> = base_pool
                    .iter()
                    .map(|it| count_shift_chars(&it.target_text))
                    .collect();
                shifts.sort_unstable();
                let p25 = shifts[shifts.len() / 4];
                let p75 = shifts[((shifts.len() - 1) * 3) / 4];
                let trimmed_len = base_pool
                    .iter()
                    .filter(|it| (p25..=p75).contains(&count_shift_chars(&it.target_text)))
                    .count();
                if trimmed_len >= 3 {
                    let chosen_shift = count_shift_chars(&item.target_text);
                    assert!(
                        (p25..=p75).contains(&chosen_shift),
                        "bank {} shift {} outside [P25={}, P75={}]",
                        bank_id,
                        chosen_shift,
                        p25,
                        p75
                    );
                }
            }
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn strict_exam_timing_matches_session_engine_across_lines() {
        let dir = temp_dir("strict-exam-parity");
        let db = AppDb::open_memory().unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO claimed_rewards VALUES ('seed:silver', 'exam', 5100, 0, 1000)",
                [],
            )
            .unwrap();

        let ingest_strict_exam = |session_id: &str, ticket: &RankExamSession, interval_ms: i64| {
            let base_ts = Local::now().timestamp_millis();
            let mut events = Vec::new();
            for (i, (bank_id, item)) in ticket.bank_ids.iter().zip(ticket.items.iter()).enumerate()
            {
                let line_id = format!("{}-l{}", session_id, i);
                let first_lat = if i == 0 { 0 } else { interval_ms };
                let dur_ms = if i == 0 {
                    19 * interval_ms
                } else {
                    20 * interval_ms
                };
                let ts = base_ts + (i as i64) * 15_000;
                events.push(json!({
                    "id": format!("{}-ks-{}-0", session_id, i),
                    "ts": ts,
                    "sessionId": session_id,
                    "epoch": 0,
                    "type": "keystroke",
                    "bankId": bank_id,
                    "lineId": line_id,
                    "idx": 0,
                    "expected": "a",
                    "actual": "a",
                    "correct": true,
                    "wasCorrected": false,
                    "finger": "左1",
                    "latencyMs": first_lat
                }));
                events.push(json!({
                    "id": format!("{}-ln-{}", session_id, i),
                    "ts": ts + dur_ms,
                    "sessionId": session_id,
                    "epoch": 0,
                    "type": "line_complete",
                    "bankId": bank_id,
                    "lineId": line_id,
                    "promptText": item.prompt_text,
                    "targetText": item.target_text,
                    "charCount": 20,
                    "hanziCount": 0,
                    "totalKeystrokes": 20,
                    "errorCount": 0,
                    "correctedCount": 0,
                    "durationMs": dur_ms,
                    "cpm": 0.0,
                    "wpm": 0.0,
                    "accuracy": 1.0,
                    "keystrokeAccuracy": 1.0,
                    "avgErrorLagChars": 0.0
                }));
            }
            ingest_events_batch(&db, &events).unwrap();
        };

        // 4 x 20-char lines @ 620ms (strictExamTiming = true):
        // Line 1: 11,780ms (19 intervals, idx=0 lat=0); Lines 2..4: 12,400ms (20 intervals, idx=0 lat=620)
        // Total: 79 timed intervals / 48,980ms = 96.774... -> 96.8 CPM (fails Silver 100.0)
        let t_fail = get_rank_exam(&db, &dir, "silver").unwrap();
        ingest_strict_exam("strict-620", &t_fail, 620);
        let res_fail = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 0.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 80,
                duration_ms: 48_980,
                lines_completed: 4,
                session_id: Some("strict-620".to_string()),
                exam_id: Some(t_fail.exam_id),
            },
        )
        .unwrap();
        assert!(!res_fail.passed);
        assert!((res_fail.actual_cpm - 96.8).abs() < 0.01);

        // 4 x 20-char lines @ 580ms (strictExamTiming = true):
        // Total: 79 timed intervals / 45,820ms = 103.448... -> 103.4 CPM (passes Silver >= 100.0)
        let t_pass = get_rank_exam(&db, &dir, "silver").unwrap();
        ingest_strict_exam("strict-580", &t_pass, 580);
        let res_pass = submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 0.0,
                accuracy: 1.0,
                keystroke_accuracy: 1.0,
                total_keystrokes: 80,
                duration_ms: 45_820,
                lines_completed: 4,
                session_id: Some("strict-580".to_string()),
                exam_id: Some(t_pass.exam_id),
            },
        )
        .unwrap();
        assert!(res_pass.passed && res_pass.promoted);
        assert!((res_pass.actual_cpm - 103.4).abs() < 0.01);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn consumable_spent_roundtrips_via_sync_and_progression_cache_invalidates_cleanly() {
        let db_a = AppDb::open_memory().unwrap();
        let db_b = AppDb::open_memory().unwrap();
        // Give both PCs identical opening coin credit.
        db_a.set_meta("growth_coin_credit", "500").unwrap();
        db_b.set_meta("growth_coin_credit", "500").unwrap();

        // Populate progression cache on PC-B before sync.
        let before_b = get_progression(&db_b).unwrap();
        assert_eq!(before_b.coins, 500);
        assert!(db_b.progression_cache.lock().unwrap().is_some());

        // PC-A buys a consumable streak_shield (cost 240 coins).
        let after_a = purchase_reward_item(&db_a, "streak_shield").unwrap();
        assert_eq!(after_a.coins, 260);

        let exported = export_progression_sync_state(&db_a).unwrap();
        assert_eq!(exported.consumable_spent, 240);

        // Merge onto PC-B -> cache must invalidate and coin balance must match PC-A (260).
        merge_progression_sync_state(&db_b, &exported).unwrap();
        assert!(db_b.progression_cache.lock().unwrap().is_none());
        let after_b = get_progression(&db_b).unwrap();
        assert_eq!(after_b.coins, 260);

        // Re-merging a smaller consumable_spent (stale PC) must not roll back coins_spent.
        let mut stale = exported.clone();
        stale.consumable_spent = 0;
        merge_progression_sync_state(&db_b, &stale).unwrap();
        assert_eq!(get_progression(&db_b).unwrap().coins, 260);
    }

    #[test]
    fn crdt_merge_tie_breaks_earliest_timestamps_and_trims_fields() {
        let db = AppDb::open_memory().unwrap();
        let mut s1 = ProgressionSyncState::default();
        s1.claimed_rewards.push(ClaimedRewardSyncRecord {
            claim_key: "  k1  ".to_string(),
            kind: " quest ".to_string(),
            xp_awarded: 80,
            coins_awarded: 30,
            claimed_at: 2_000,
        });
        s1.unlocked_items.push(UnlockedItemSyncRecord {
            item_id: " aurora ".to_string(),
            category: " hand_material ".to_string(),
            cost_coins: 480,
            unlocked_at: 5_000,
        });
        s1.equipped_items.insert(
            " hand_material ".to_string(),
            EquippedSlotSyncRecord {
                item_id: " aurora ".to_string(),
                updated_at: 3_000,
            },
        );
        s1.streak_shields = StreakShieldsSync {
            count: 2,
            updated_at: 4_000,
        };
        assert!(merge_progression_sync_state(&db, &s1).unwrap());

        // Earlier claimed_at & unlocked_at win; equal updated_at picks higher item_id & higher shield count
        let mut s2 = ProgressionSyncState::default();
        s2.claimed_rewards.push(ClaimedRewardSyncRecord {
            claim_key: "k1".to_string(),
            kind: "milestone".to_string(),
            xp_awarded: 100,
            coins_awarded: 40,
            claimed_at: 1_000,
        });
        s2.unlocked_items.push(UnlockedItemSyncRecord {
            item_id: "aurora".to_string(),
            category: "hand_material".to_string(),
            cost_coins: 300,
            unlocked_at: -5, // clamps to 0 < 5000
        });
        s2.equipped_items.insert(
            "hand_material".to_string(),
            EquippedSlotSyncRecord {
                item_id: "ember".to_string(), // "ember" > "aurora"
                updated_at: 3_000,
            },
        );
        s2.streak_shields = StreakShieldsSync {
            count: 5,
            updated_at: 4_000,
        };
        assert!(merge_progression_sync_state(&db, &s2).unwrap());

        let exported = export_progression_sync_state(&db).unwrap();
        assert_eq!(exported.claimed_rewards[0].claim_key, "k1");
        assert_eq!(exported.claimed_rewards[0].claimed_at, 1_000);
        assert_eq!(exported.claimed_rewards[0].kind, "milestone");
        assert_eq!(exported.unlocked_items[0].item_id, "aurora");
        assert_eq!(exported.unlocked_items[0].unlocked_at, 0);
        assert_eq!(exported.unlocked_items[0].cost_coins, 300);
        assert_eq!(exported.equipped_items["hand_material"].item_id, "ember");
        assert_eq!(exported.streak_shields.count, 5);
    }

    #[test]
    fn exam_production_mode_rejects_unverified_expiry_stale_ts_and_idx0_retry() {
        let dir = temp_dir("exam-hardened");
        let db = AppDb::open_memory().unwrap();
        db.set_meta("growth_coin_credit", "0").unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO claimed_rewards VALUES ('seed:silver', 'exam', 5100, 0, 1000)",
                [],
            )
            .unwrap();

        // Production mode rejects missing exam_id and session_id
        let unverified = RankExamSubmission {
            target_tier_id: "silver".to_string(),
            avg_cpm: 200.0,
            accuracy: 1.0,
            keystroke_accuracy: 1.0,
            total_keystrokes: 200,
            duration_ms: 40_000,
            lines_completed: 4,
            session_id: None,
            exam_id: None,
        };
        assert!(submit_rank_exam_inner(&db, &unverified, false).is_err());

        // Insert an expired unconsumed ticket (> 24h old)
        let now_ms = Local::now().timestamp_millis();
        {
            let conn = db.lock_conn().unwrap();
            ensure_exam_tickets_table(&conn).unwrap();
            conn.execute(
                "INSERT INTO exam_tickets (exam_id, target_tier_id, issued_at, banks_json, targets_json)
                 VALUES ('expired-1', 'silver', ?1, '[]', '[]')",
                params![now_ms - EXAM_TICKET_TTL_MS - 10_000],
            )
            .unwrap();
        }
        assert!(submit_rank_exam_inner(
            &db,
            &RankExamSubmission {
                exam_id: Some("expired-1".to_string()),
                session_id: Some("s-exp".to_string()),
                ..unverified.clone()
            },
            false
        )
        .is_err());

        // get_rank_exam prunes expired unconsumed tickets
        let ticket = get_rank_exam(&db, &dir, "silver").unwrap();
        let expired_left: i64 = db
            .lock_conn()
            .unwrap()
            .query_row(
                "SELECT COUNT(*) FROM exam_tickets WHERE exam_id = 'expired-1'",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(expired_left, 0);

        // Stale lines.ts < ticket.issued_at rejected
        let mut stale_events = Vec::new();
        for (i, (bank_id, item)) in ticket.bank_ids.iter().zip(ticket.items.iter()).enumerate() {
            stale_events.push(json!({
                "id": format!("st-{}", i), "ts": now_ms - 60_000 + (i as i64) * 1_000,
                "sessionId": "s-stale", "epoch": 0, "type": "line_complete",
                "bankId": bank_id, "lineId": format!("st-{}", i),
                "promptText": item.prompt_text, "targetText": item.target_text,
                "charCount": 20, "hanziCount": 0, "totalKeystrokes": 20,
                "errorCount": 0, "correctedCount": 0, "durationMs": 5_000,
                "cpm": 220.0, "wpm": 44.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
            }));
        }
        ingest_events_batch(&db, &stale_events).unwrap();
        assert!(submit_rank_exam_inner(
            &db,
            &RankExamSubmission {
                exam_id: Some(ticket.exam_id.clone()),
                session_id: Some("s-stale".to_string()),
                ..unverified.clone()
            },
            false
        )
        .is_err());

        // idx=0 retry on Line 0 (latency_ms = 0 then latency_ms = 200) must NOT count as timed first-key line
        let line_ts = Local::now().timestamp_millis();
        ingest_events_batch(
            &db,
            &[
                json!({
                    "id": "r0-a", "ts": line_ts, "sessionId": "s-retry", "epoch": 0,
                    "type": "keystroke", "bankId": "zh-common", "lineId": "l-retry-0", "idx": 0,
                    "expected": "a", "actual": "x", "correct": false, "wasCorrected": false,
                    "finger": "左1", "latencyMs": 0
                }),
                json!({
                    "id": "r0-b", "ts": line_ts + 200, "sessionId": "s-retry", "epoch": 0,
                    "type": "keystroke", "bankId": "zh-common", "lineId": "l-retry-0", "idx": 0,
                    "expected": "a", "actual": "a", "correct": true, "wasCorrected": true,
                    "finger": "左1", "latencyMs": 200
                }),
                json!({
                    "id": "r0-ln", "ts": line_ts + 2_000, "sessionId": "s-retry", "epoch": 0,
                    "type": "line_complete", "bankId": "zh-common", "lineId": "l-retry-0",
                    "promptText": "ab", "targetText": "ab", "charCount": 20, "hanziCount": 0,
                    "totalKeystrokes": 21, "errorCount": 1, "correctedCount": 1, "durationMs": 5_000,
                    "cpm": 200.0, "wpm": 40.0, "accuracy": 0.95, "keystrokeAccuracy": 0.95
                }),
                json!({
                    "id": "r1-a", "ts": line_ts + 2_500, "sessionId": "s-retry", "epoch": 0,
                    "type": "keystroke", "bankId": "en-words", "lineId": "l-retry-1", "idx": 0,
                    "expected": "b", "actual": "b", "correct": true, "wasCorrected": false,
                    "finger": "左4", "latencyMs": 500
                }),
                json!({
                    "id": "r1-ln", "ts": line_ts + 5_000, "sessionId": "s-retry", "epoch": 0,
                    "type": "line_complete", "bankId": "en-words", "lineId": "l-retry-1",
                    "promptText": "cd", "targetText": "cd", "charCount": 20, "hanziCount": 0,
                    "totalKeystrokes": 20, "errorCount": 0, "correctedCount": 0, "durationMs": 5_000,
                    "cpm": 200.0, "wpm": 40.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
                }),
            ],
        )
        .unwrap();
        let timed = query_timed_first_key_lines(&db.lock_conn().unwrap(), "s-retry").unwrap();
        assert_eq!(timed, 1, "only Line 1 (MIN latency > 0) may count");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn expansion_pools_legacy_shift_boundary_checkin_preview_future_skew_and_kit_order() {
        let db = AppDb::open_memory().unwrap();
        let now = Local::now();
        let now_ms = now.timestamp_millis();
        let today = now.date_naive();

        // Day-before-yesterday practice-only (no checkin) -> preview & actual checkin day must match
        let dby = today - Duration::days(2);
        let dby_ts = local_date_start_ms(dby) + 3_600_000;
        ingest_events_batch(
            &db,
            &[
                json!({
                    "id": "dby-ln", "ts": dby_ts, "sessionId": "s-dby", "epoch": 0,
                    "type": "line_complete", "bankId": "zh-words-5k", "lineId": "l-dby",
                    "promptText": "测试", "targetText": "ceshi", "charCount": 5, "hanziCount": 2,
                    "totalKeystrokes": 5, "errorCount": 0, "correctedCount": 0, "durationMs": 2_000,
                    "cpm": 120.0, "wpm": 24.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
                }),
                json!({
                    "id": "en-pool-ln", "ts": now_ms - 5_000, "sessionId": "s-pool", "epoch": 0,
                    "type": "line_complete", "bankId": "en-top-1k", "lineId": "l-enp",
                    "promptText": "hello", "targetText": "hello", "charCount": 5, "hanziCount": 0,
                    "totalKeystrokes": 5, "errorCount": 0, "correctedCount": 0, "durationMs": 2_000,
                    "cpm": 120.0, "wpm": 24.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
                }),
                // Session started before growth_started_at with line completed after it
                json!({
                    "id": "ss-pre", "ts": now_ms - 10_000, "sessionId": "s-pre-vscode", "epoch": 0,
                    "type": "session_start", "bankId": "zh-poetry", "bankName": "诗词",
                    "languageId": "rust"
                }),
                json!({
                    "id": "ss-desk", "ts": now_ms - 10_000, "sessionId": "s-desk", "epoch": 0,
                    "type": "session_start", "bankId": "en-quotes", "bankName": "名言",
                    "languageId": "stealthtype-studio"
                }),
                json!({
                    "id": "ln-desk", "ts": now_ms - 1_000, "sessionId": "s-desk", "epoch": 0,
                    "type": "line_complete", "bankId": "en-quotes", "lineId": "l-desk",
                    "promptText": "hi", "targetText": "hi", "charCount": 2, "hanziCount": 0,
                    "totalKeystrokes": 2, "errorCount": 0, "correctedCount": 0, "durationMs": 1_000,
                    "cpm": 120.0, "wpm": 24.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
                }),
            ],
        )
        .unwrap();

        // Legacy line with line_id IS NULL + matching keystroke referencing lines.id
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO lines (id, session_id, ts, bank_id, prompt_text, target_text, char_count, hanzi_count, total_keystrokes, error_count, corrected_count, duration_ms, cpm, wpm, accuracy, keystroke_accuracy, avg_error_lag, line_id)
                 VALUES ('legacy-ln-id', 's-pre-vscode', ?1, 'zh-poetry', 'A', 'A', 1, 0, 1, 0, 0, 500, 120.0, 24.0, 1.0, 1.0, 0.0, NULL)",
                params![now_ms - 1_000],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO keystrokes (id, session_id, ts, bank_id, line_id, idx, expected, actual, correct, was_corrected, finger, shift_finger, possible_shift_miss, latency_ms, same_finger)
                 VALUES ('legacy-ks-id', 's-pre-vscode', ?1, 'zh-poetry', 'legacy-ln-id', 0, 'A', 'A', 1, 0, '左1', '右5', 0, 120, 0)",
                params![now_ms - 1_000],
            )
            .unwrap();
        }

        // Verify check-in cycle day preview matches actual award for practice-only day-before-yesterday
        let p_before = get_progression(&db).unwrap();
        assert_eq!(p_before.checkin_cycle_day, 2);
        let checked = claim_daily_checkin(&db).unwrap();
        assert_eq!(checked.xp_awarded, CHECKIN_REWARDS[1].0);
        assert_eq!(checked.coins_awarded, CHECKIN_REWARDS[1].1);

        // Set growth_started_at after s-pre-vscode started and after dby_ln, but before post-growth lines
        db.set_meta("growth_started_at", &(now_ms - 6_000).to_string())
            .unwrap();
        let p = get_progression(&db).unwrap();

        let zh_ach = p.achievements.iter().find(|a| a.id == "ach_bank_zh_lines").unwrap();
        assert_eq!(zh_ach.current, 1); // zh-poetry (legacy line) counted; zh-words-5k was before growth_started_at
        let en_ach = p.achievements.iter().find(|a| a.id == "ach_bank_en_lines").unwrap();
        assert_eq!(en_ach.current, 2); // en-top-1k + en-quotes
        let shift_ach = p.achievements.iter().find(|a| a.id == "ach_acc_shift_clean").unwrap();
        assert_eq!(shift_ach.current, 1); // legacy line_id IS NULL matched via lines.id
        let dual_ach = p.achievements.iter().find(|a| a.id == "ach_spec_dual_end").unwrap();
        assert_eq!(dual_ach.current, 1); // pre-growth session with post-growth line included

        // Partially owned kit must fail with ownership error even when coins == 0
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO meta (key, value) VALUES ('coins_spent', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![p.coins.to_string()],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                 VALUES ('sand', 'sound_pack', 260, 1000)",
                [],
            )
            .unwrap();
        }
        assert_eq!(get_progression(&db).unwrap().coins, 0);
        let err = purchase_reward_item(&db, "field_kit").unwrap_err();
        assert!(err.contains("已拥有"), "expected ownership error before coins error, got: {}", err);

        // Future-skewed row must not trigger reset_growth rollback failure
        ingest_events_batch(
            &db,
            &[json!({
                "id": "future-ln", "ts": now_ms + 3_600_000, "sessionId": "s-future", "epoch": 0,
                "type": "line_complete", "bankId": "zh-words-5k", "lineId": "l-fut",
                "promptText": "未来", "targetText": "weilai", "charCount": 6, "hanziCount": 2,
                "totalKeystrokes": 6, "errorCount": 0, "correctedCount": 0, "durationMs": 2_000,
                "cpm": 150.0, "wpm": 30.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
            })],
        )
        .unwrap();
        let after_reset = reset_growth(&db).unwrap();
        assert_eq!(after_reset.total_xp, 0);
        assert!(after_reset.growth_started_at > now_ms + 3_600_000);
    }

    #[test]
    fn weighted_career_session_speed_accuracy_and_ended_at_skew() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();

        // Build 15 short slow lines (char_count=10 -> eff=9, duration=9000ms -> 60 CPM)
        // + 5 long fast lines (char_count=51 -> eff=50, duration=10000ms -> 300 CPM)
        // Unweighted avg CPM = (15*60 + 5*300)/20 = 120 CPM.
        // Duration-weighted CPM = (15*9 + 5*50) * 60_000 / (15*9000 + 5*10000)
        //   = 385 * 60_000 / 185_000 = 124.864... -> floor = 124 CPM.
        let mut events = Vec::new();
        for i in 0..15i64 {
            events.push(json!({
                "id": format!("short-{}", i), "ts": now_ms - 60_000 + i * 100,
                "sessionId": "s-weighted", "epoch": 0, "type": "line_complete",
                "bankId": "en-common", "lineId": format!("ls-{}", i),
                "promptText": "a", "targetText": "a", "charCount": 10, "hanziCount": 0,
                "totalKeystrokes": 10, "errorCount": 0, "correctedCount": 0,
                "durationMs": 9_000, "cpm": 60.0, "wpm": 12.0, "accuracy": 1.0,
                "keystrokeAccuracy": 1.0
            }));
        }
        for i in 0..5i64 {
            events.push(json!({
                "id": format!("long-{}", i), "ts": now_ms - 30_000 + i * 100,
                "sessionId": "s-weighted", "epoch": 0, "type": "line_complete",
                "bankId": "en-common", "lineId": format!("ll-{}", i),
                "promptText": "b", "targetText": "b", "charCount": 51, "hanziCount": 0,
                "totalKeystrokes": 51, "errorCount": 0, "correctedCount": 0,
                "durationMs": 10_000, "cpm": 300.0, "wpm": 60.0, "accuracy": 1.0,
                "keystrokeAccuracy": 1.0
            }));
        }

        // Session s-acc has 5 lines: 4 short perfect (2 chars each, acc=1.0) + 1 long line
        // with 100 chars and 10 corrected (acc=0.90).
        // Unweighted mean = (4*1.0 + 0.90)/5 = 0.98 (would wrongly pass!).
        // Char-weighted acc = (8 + 90) / (8 + 100) = 98 / 108 = 0.9074 (< 0.98, must NOT count!).
        for i in 0..4i64 {
            events.push(json!({
                "id": format!("acc-s-{}", i), "ts": now_ms - 20_000 + i * 100,
                "sessionId": "s-acc-fail", "epoch": 0, "type": "line_complete",
                "bankId": "en-common", "lineId": format!("la-{}", i),
                "promptText": "aa", "targetText": "aa", "charCount": 2, "hanziCount": 0,
                "totalKeystrokes": 2, "errorCount": 0, "correctedCount": 0,
                "durationMs": 1_000, "cpm": 60.0, "wpm": 12.0, "accuracy": 1.0,
                "keystrokeAccuracy": 1.0
            }));
        }
        events.push(json!({
            "id": "acc-long", "ts": now_ms - 19_000, "sessionId": "s-acc-fail", "epoch": 0,
            "type": "line_complete", "bankId": "en-common", "lineId": "la-long",
            "promptText": "x", "targetText": "x", "charCount": 100, "hanziCount": 0,
            "totalKeystrokes": 110, "errorCount": 10, "correctedCount": 10,
            "durationMs": 20_000, "cpm": 297.0, "wpm": 59.4, "accuracy": 0.90,
            "keystrokeAccuracy": 0.909
        }));

        // Session with future-skewed ended_at (started_at is normal, ended_at is +2h in future)
        events.push(json!({
            "id": "ss-skew", "ts": now_ms - 5_000, "sessionId": "s-skew", "epoch": 0,
            "type": "session_start", "bankId": "en-common", "bankName": "英文常用",
            "languageId": "stealthtype-studio"
        }));
        let future_end = now_ms + 7_200_000;
        events.push(json!({
            "id": "se-skew", "ts": future_end, "sessionId": "s-skew", "epoch": 0,
            "type": "session_end", "durationMs": 7_205_000, "totalChars": 10,
            "totalKeystrokes": 10, "errorCount": 0, "correctedCount": 0,
            "avgCpm": 60.0, "avgWpm": 12.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
        }));

        ingest_events_batch(&db, &events).unwrap();

        let ctx = evaluate_progression_in_conn(&db.lock_conn().unwrap(), 1000, Local::now()).unwrap();
        // Total lines = 25 >= 20:
        // s-weighted: eff = 15*9 + 5*50 = 385, dur = 185_000 (duration-weighted = 124, unweighted = 120)
        // s-acc-fail: eff = 4*1 + 99 = 103, dur = 24_000 (duration-weighted = 257, unweighted = 107)
        // Combined: (385 + 103) * 60_000 / (185_000 + 24_000) = 488 * 60_000 / 209_000 = 140.095 -> 140
        assert_eq!(ctx.metrics.career_avg_cpm, 140);
        assert_eq!(ctx.metrics.best_session_avg_cpm, 257);
        // Only s-weighted passes (100% clean); s-acc-fail is 98/108 = 90.7% so excluded.
        assert_eq!(ctx.metrics.sessions_ge_98, 1);

        let p = ctx.overview;
        let career_cpm = p.achievements.iter().find(|a| a.id == "ach_speed_avg").unwrap();
        assert_eq!(career_cpm.current, 140);
        let best_sess_cpm = p
            .achievements
            .iter()
            .find(|a| a.id == "ach_speed_session_avg")
            .unwrap();
        assert!(best_sess_cpm.unlocked);
        let sess_98 = p
            .achievements
            .iter()
            .find(|a| a.id == "ach_acc_session_98")
            .unwrap();
        assert_eq!(sess_98.current, 1);

        // reset_growth must jump past sessions.ended_at future skew.
        let after_reset = reset_growth(&db).unwrap();
        assert!(after_reset.growth_started_at > future_end);
    }
}
