use crate::db::AppDb;
use crate::stats::{compute_streak, date_string_from_ts, get_settings, local_date_start_ms};
use chrono::{DateTime, Datelike, Duration, Local, NaiveDate, Timelike};
use rusqlite::{params, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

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

struct TierDef {
    id: &'static str,
    name: &'static str,
    min_rp: i64,
    has_divisions: bool,
    color_token: &'static str,
}

const RANK_TIERS: [TierDef; 7] = [
    TierDef {
        id: "bronze",
        name: "青铜键手",
        min_rp: 0,
        has_divisions: true,
        color_token: "tier-bronze",
    },
    TierDef {
        id: "silver",
        name: "白银律动",
        min_rp: 800,
        has_divisions: true,
        color_token: "tier-silver",
    },
    TierDef {
        id: "gold",
        name: "黄金指法",
        min_rp: 2_400,
        has_divisions: true,
        color_token: "tier-gold",
    },
    TierDef {
        id: "platinum",
        name: "铂金盲打",
        min_rp: 5_500,
        has_divisions: true,
        color_token: "tier-platinum",
    },
    TierDef {
        id: "diamond",
        name: "钻石行云",
        min_rp: 11_000,
        has_divisions: true,
        color_token: "tier-diamond",
    },
    TierDef {
        id: "master",
        name: "大师飞指",
        min_rp: 20_000,
        has_divisions: true,
        color_token: "tier-master",
    },
    TierDef {
        id: "grandmaster",
        name: "宗师无影",
        min_rp: 35_000,
        has_divisions: false,
        color_token: "tier-grandmaster",
    },
];

struct RewardCatalogEntry {
    id: &'static str,
    category: &'static str,
    name: &'static str,
    description: &'static str,
    cost_coins: i64,
    preview_token: &'static str,
    repeatable: bool,
}

const REWARD_CATALOG: [RewardCatalogEntry; 18] = [
    // hand_material (4)
    RewardCatalogEntry {
        id: "frost",
        category: "hand_material",
        name: "默认霜白",
        description: "柔和半透明磨砂玻璃手部材质，适配浅色与深色工作室",
        cost_coins: 0,
        preview_token: "frost",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "aurora",
        category: "hand_material",
        name: "极光青璃",
        description: "冷调青碧琉璃折射材质，自带精准青色边缘菲涅尔高光",
        cost_coins: 240,
        preview_token: "aurora",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "ember",
        category: "hand_material",
        name: "熔岩炽橙",
        description: "暖阳琥珀熏玻璃质感，击键时透出炽热余烬光泽",
        cost_coins: 360,
        preview_token: "ember",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "obsidian_gold",
        category: "hand_material",
        name: "曜石流金",
        description: "深邃黑曜烟熏玻璃搭配香槟金轮廓反光",
        cost_coins: 520,
        preview_token: "obsidian_gold",
        repeatable: false,
    },
    // desk_theme (4)
    RewardCatalogEntry {
        id: "porcelain",
        category: "desk_theme",
        name: "默认日光瓷白",
        description: "温润白瓷桌面与精雕点阵纹理，清透耐看",
        cost_coins: 0,
        preview_token: "porcelain",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "matcha",
        category: "desk_theme",
        name: "静谧抹茶",
        description: "低饱和静谧茶绿桌面氛围，长时间盲打更护眼",
        cost_coins: 200,
        preview_token: "matcha",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "graphite",
        category: "desk_theme",
        name: "极简石墨",
        description: "冷灰阳极氧化铝桌垫与极简网格线条",
        cost_coins: 280,
        preview_token: "graphite",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "sunset",
        category: "desk_theme",
        name: "暖阳余烬",
        description: "落日暖调橙金工作台光影，充满律动活力",
        cost_coins: 420,
        preview_token: "sunset",
        repeatable: false,
    },
    // sound_pack (5)
    RewardCatalogEntry {
        id: "thock",
        category: "sound_pack",
        name: "沉闷闷响",
        description: "厚润低频腔体闷响，柔和不刺耳",
        cost_coins: 0,
        preview_token: "thock",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "click",
        category: "sound_pack",
        name: "清脆青轴",
        description: "明快利落的高频段落敲击声",
        cost_coins: 0,
        preview_token: "click",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "soft",
        category: "sound_pack",
        name: "轻柔静音",
        description: "极低音量微阻尼触感音，适合夜间专注",
        cost_coins: 0,
        preview_token: "soft",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "marble",
        category: "sound_pack",
        name: "麻将音 HiFi",
        description: "清脆共鸣石子音叠加紧致下沉底噪，客制化热插拔听感",
        cost_coins: 300,
        preview_token: "marble",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "tactile",
        category: "sound_pack",
        name: "提前段落茶轴",
        description: "双阶段提前大段落回弹与温润触底声学合成",
        cost_coins: 320,
        preview_token: "tactile",
        repeatable: false,
    },
    // rank_frame (4)
    RewardCatalogEntry {
        id: "default",
        category: "rank_frame",
        name: "标准段位徽章",
        description: "经典多面体金属段位纹章边框",
        cost_coins: 0,
        preview_token: "default",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "ember_ring",
        category: "rank_frame",
        name: "余烬光环",
        description: "炽橙光晕环绕段位徽章，彰显高能连击状态",
        cost_coins: 260,
        preview_token: "ember_ring",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "teal_prism",
        category: "rank_frame",
        name: "青棱晶体",
        description: "精密切割青绿棱镜边框，随光影流转折射",
        cost_coins: 380,
        preview_token: "teal_prism",
        repeatable: false,
    },
    RewardCatalogEntry {
        id: "obsidian_crown",
        category: "rank_frame",
        name: "宗师鎏金冠",
        description: "曜石黑底与鎏金冠冕边框，宗师级荣耀象征",
        cost_coins: 680,
        preview_token: "obsidian_crown",
        repeatable: false,
    },
    // consumable (1)
    RewardCatalogEntry {
        id: "streak_shield",
        category: "consumable",
        name: "连胜保护卡 +1",
        description: "漏打 1 天时在次日打卡自动抵扣，守住连续打卡记录（可重复兑换）",
        cost_coins: 180,
        preview_token: "streak_shield",
        repeatable: true,
    },
];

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
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RewardItem {
    pub id: String,
    pub category: String,
    pub name: String,
    pub description: String,
    pub cost_coins: i64,
    pub unlocked: bool,
    pub equipped: bool,
    pub repeatable: bool,
    pub preview_token: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedCosmetics {
    pub hand_material: String,
    pub desk_theme: String,
    pub sound_pack: String,
    pub rank_frame: String,
}

impl Default for EquippedCosmetics {
    fn default() -> Self {
        Self {
            hand_material: "frost".to_string(),
            desk_theme: "porcelain".to_string(),
            sound_pack: "thock".to_string(),
            rank_frame: "default".to_string(),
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
    pub checked_in_today: bool,
    pub checkin_cycle_day: i64,
    pub checkin_week: Vec<CheckinDayStatus>,
    pub rank: RankInfo,
    pub rank_ladder: Vec<RankTierInfo>,
    pub daily_quests: Vec<QuestItem>,
    pub weekly_quests: Vec<QuestItem>,
    pub milestones: Vec<MilestoneItem>,
    pub achievements: Vec<AchievementItem>,
    pub rewards: Vec<RewardItem>,
    pub equipped: EquippedCosmetics,
    pub unclaimed_count: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimResult {
    pub progression: ProgressionOverview,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub message: String,
}

// --- Cloud Sync Progression Contract (exact match with sync-server #64) ---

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

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionSyncState {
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

fn compute_rank(rp: i64) -> (RankInfo, Vec<RankTierInfo>) {
    let rp = rp.max(0);
    let mut tier_idx = 0usize;
    for (idx, tier) in RANK_TIERS.iter().enumerate() {
        if rp >= tier.min_rp {
            tier_idx = idx;
        }
    }

    let current_tier = &RANK_TIERS[tier_idx];
    let (division, next_tier_rp, progress) = if current_tier.has_divisions && tier_idx + 1 < RANK_TIERS.len() {
        let next_min = RANK_TIERS[tier_idx + 1].min_rp;
        let span = (next_min - current_tier.min_rp).max(1);
        let offset = (rp - current_tier.min_rp).clamp(0, span);
        let div = if offset * 3 < span {
            "III"
        } else if offset * 3 < span * 2 {
            "II"
        } else {
            "I"
        };
        let prog = ((offset as f64) / (span as f64)).clamp(0.0, 1.0);
        (div.to_string(), next_min, (prog * 1000.0).round() / 1000.0)
    } else {
        (String::new(), rp.max(current_tier.min_rp), 1.0)
    };

    let title = if division.is_empty() {
        current_tier.name.to_string()
    } else {
        format!("{} {}", current_tier.name, division)
    };

    let rank = RankInfo {
        tier_id: current_tier.id.to_string(),
        tier_name: current_tier.name.to_string(),
        division,
        title,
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
            title: if t.has_divisions {
                format!("{} III–I", t.name)
            } else {
                t.name.to_string()
            },
            min_rp: t.min_rp,
            unlocked: rp >= t.min_rp,
            current: idx == tier_idx,
        })
        .collect();

    (rank, ladder)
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

struct EvaluatedContext {
    overview: ProgressionOverview,
    effective_dates: HashSet<String>,
    checkins_by_date: HashMap<String, CheckinSyncRecord>,
    streak_shields: i64,
    today: NaiveDate,
}

fn evaluate_progression_in_conn(
    conn: &Connection,
    daily_goal_chars: i64,
    now: DateTime<Local>,
) -> Result<EvaluatedContext, String> {
    let today = now.date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();
    let today_start = local_date_start_ms(today);
    let week_monday = today - Duration::days(today.weekday().num_days_from_monday() as i64);
    let week_start = local_date_start_ms(week_monday);
    let iso = today.iso_week();
    let week_str = format!("{:04}-W{:02}", iso.year(), iso.week());

    // 1. Single-pass scan over completed lines
    let mut total_lines = 0i64;
    let mut lines_total_ks = 0i64;
    let mut high_acc_lines_96 = 0i64;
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
    let mut week_line_ks = 0i64;
    let mut week_banks: HashSet<String> = HashSet::new();
    let mut week_dates: HashSet<String> = HashSet::new();

    let mut builtin_banks_completed: HashSet<String> = HashSet::new();
    let mut zh_lines = 0i64;
    let mut en_lines = 0i64;
    let mut pinky_good_lines = 0i64;
    let mut lshift_good_lines = 0i64;
    let mut rshift_good_lines = 0i64;
    let mut num_good_lines = 0i64;
    let mut night_owl_lines = 0i64;
    let mut early_bird_lines = 0i64;

    let mut day_line_ks: HashMap<String, i64> = HashMap::new();
    let mut effective_dates: HashSet<String> = HashSet::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT ts, bank_id, char_count, total_keystrokes, corrected_count, error_count, cpm, accuracy
                 FROM lines
                 ORDER BY ts ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, f64>(6)?,
                    r.get::<_, f64>(7)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for (ts, bank_id, char_count, total_ks, corrected, errors, cpm, accuracy) in rows.flatten() {
            let chars = char_count.max(0);
            let ks = total_ks.max(chars);
            let corr = corrected.clamp(0, chars);
            let acc = accuracy.clamp(0.0, 1.0);

            total_lines += 1;
            lines_total_ks += ks;
            lifetime_chars += chars;
            lifetime_corrected += corr;
            if cpm.is_finite() && cpm > max_line_cpm {
                max_line_cpm = cpm;
            }
            if acc >= 0.96 {
                high_acc_lines_96 += 1;
            }
            if acc >= 0.98 {
                lines_ge_98 += 1;
            }
            let is_perfect = acc >= 0.9999 && errors == 0 && corr == 0 && chars > 0;
            if is_perfect {
                perfect_lines += 1;
                cur_perfect_run += 1;
                if cur_perfect_run > max_perfect_run {
                    max_perfect_run = cur_perfect_run;
                }
            } else {
                cur_perfect_run = 0;
            }

            if is_builtin_bank(&bank_id) {
                builtin_banks_completed.insert(bank_id.clone());
            }
            if ZH_BANKS.contains(&bank_id.as_str()) {
                zh_lines += 1;
            }
            if EN_BANKS.contains(&bank_id.as_str()) {
                en_lines += 1;
            }
            if bank_id == "pinky-symbols" && acc >= 0.92 {
                pinky_good_lines += 1;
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

            if let Some(hour) = local_hour_from_ts(ts) {
                if hour == 23 || hour <= 4 {
                    night_owl_lines += 1;
                } else if (5..=7).contains(&hour) {
                    early_bird_lines += 1;
                }
            }

            if let Some(ds) = date_string_from_ts(ts) {
                effective_dates.insert(ds.clone());
                *day_line_ks.entry(ds.clone()).or_insert(0) += ks;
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
                if SPECIAL_DRILL_BANKS.contains(&bank_id.as_str()) {
                    today_weak_lines += 1;
                }
            }
            if ts >= week_start {
                week_line_ks += ks;
                if !bank_id.is_empty() {
                    week_banks.insert(bank_id);
                }
            }
        }
    }

    // 2. Keystrokes aggregate queries (all index-backed)
    let ks_total: i64 = conn
        .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
        .unwrap_or(0);
    let today_ks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1",
            params![today_start],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let week_ks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1",
            params![week_start],
            |r| r.get(0),
        )
        .unwrap_or(0);

    let mut day_ks: HashMap<String, i64> = HashMap::new();
    {
        let mut stmt = conn
            .prepare("SELECT (ts / 900000) * 900000, COUNT(*) FROM keystrokes GROUP BY ts / 900000")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (bucket_ts, cnt) in rows.flatten() {
            if let Some(ds) = date_string_from_ts(bucket_ts) {
                effective_dates.insert(ds.clone());
                *day_ks.entry(ds.clone()).or_insert(0) += cnt;
                if bucket_ts >= week_start {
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
            .query_map(params![week_start], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?;
        for bid in rows.flatten() {
            week_banks.insert(bid);
        }
    }

    let mut active_main_fingers = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT finger, COUNT(*) FROM keystrokes GROUP BY finger")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)))
            .map_err(|e| e.to_string())?;
        for (finger, cnt) in rows.flatten() {
            if cnt >= 50 && MAIN_9_FINGERS.contains(&finger.as_str()) {
                active_main_fingers += 1;
            }
        }
    }

    // 3. Sessions (active dates + dual-end detection)
    let mut has_desktop = false;
    let mut has_vscode = false;
    {
        let mut stmt = conn
            .prepare(
                "SELECT s.started_at, s.language_id
                 FROM sessions s
                 WHERE s.total_keystrokes > 0
                    OR EXISTS(SELECT 1 FROM lines l WHERE l.session_id = s.id)
                    OR EXISTS(SELECT 1 FROM keystrokes k WHERE k.session_id = s.id)",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)))
            .map_err(|e| e.to_string())?;
        for (started_at, lang) in rows.flatten() {
            if let Some(ds) = date_string_from_ts(started_at) {
                effective_dates.insert(ds);
            }
            let trimmed = lang.trim();
            if trimmed == "stealthtype-studio" || trimmed == "studio" {
                has_desktop = true;
            } else if !trimmed.is_empty() {
                has_vscode = true;
            }
        }
    }

    // 4. Check-ins, claimed rewards, unlocked items, equipped items, shields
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
            checkin_xp += rec.xp_awarded.max(0);
            checkin_coins += rec.coins_awarded.max(0);
            effective_dates.insert(rec.date.clone());
            if let Ok(parsed) = NaiveDate::parse_from_str(&rec.date, "%Y-%m-%d") {
                if parsed >= week_monday && parsed <= today {
                    week_dates.insert(rec.date.clone());
                }
                // If this check-in consumed a streak shield, bridge the missed prior day.
                if rec.used_shield {
                    let bridged = (parsed - Duration::days(1)).format("%Y-%m-%d").to_string();
                    effective_dates.insert(bridged);
                }
            }
            checkins_by_date.insert(rec.date.clone(), rec);
        }
    }

    let mut claimed_keys: HashSet<String> = HashSet::new();
    let mut claimed_xp = 0i64;
    let mut claimed_coins = 0i64;
    {
        let mut stmt = conn
            .prepare("SELECT claim_key, xp_awarded, coins_awarded FROM claimed_rewards")
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for (k, xp, c) in rows.flatten() {
            claimed_keys.insert(k);
            claimed_xp += xp.max(0);
            claimed_coins += c.max(0);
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
            unlocked_spent += cost.max(0);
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
                _ => {}
            }
        }
    }

    let streak_shields = read_meta_i64(conn, "streak_shields_count", 1).max(0);
    let consumable_spent = read_meta_i64(conn, "coins_spent", 0).max(0);

    // 5. Combined metrics
    let total_keystrokes = ks_total.max(lines_total_ks);
    let today_keystrokes = today_ks.max(today_line_ks);
    let week_keystrokes = week_ks.max(week_line_ks);

    let mut best_single_day_keys = today_keystrokes;
    for (ds, cnt) in &day_ks {
        let combined = (*cnt).max(*day_line_ks.get(ds).unwrap_or(&0));
        if combined > best_single_day_keys {
            best_single_day_keys = combined;
        }
    }
    for cnt in day_line_ks.values() {
        if *cnt > best_single_day_keys {
            best_single_day_keys = *cnt;
        }
    }

    let streak_days = compute_streak(&effective_dates, today);
    let best_streak_days = compute_best_streak(&effective_dates).max(streak_days);

    // XP, level, rank, coins
    let activity_xp = (total_keystrokes / 15) + (total_lines * 8) + (high_acc_lines_96 * 15);
    let total_xp = activity_xp + checkin_xp + claimed_xp;
    let (level, level_xp, level_next_xp) = compute_level(total_xp);
    let (rank, rank_ladder) = compute_rank(total_xp);

    let total_coins_earned = checkin_coins + claimed_coins + (total_keystrokes / 100);
    let coins = (total_coins_earned - unlocked_spent - consumable_spent).max(0);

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
            .unwrap_or(0);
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

    // 7. Daily Quests (4)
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

    let daily_quests = vec![
        make_quest(
            "daily_keys",
            "daily",
            &today_str,
            "今日击键达标",
            &format!("今日累计击键达到 {} 键目标", daily_goal_chars),
            today_keystrokes,
            daily_goal_chars,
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
            today_lines,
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
            today_precision_lines,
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
            today_weak_lines,
            3,
            "行",
            85,
            30,
            Some("weak-drill"),
        ),
    ];

    // 8. Weekly Quests (3)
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
            week_banks.len() as i64,
            4,
            "套",
            200,
            80,
            None,
        ),
    ];

    // 9. Career Milestones (10)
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

    let builtin_count = builtin_banks_completed.len() as i64;
    let milestones = vec![
        make_milestone("ms_keys_1k", "初露锋芒 · 1,000 键", "生涯累计敲击 1,000 次有效按键", "keystrokes", total_keystrokes, 1_000, "键", 100, 40),
        make_milestone("ms_keys_10k", "指尖渐熟 · 1 万键", "生涯累计敲击 10,000 次有效按键", "keystrokes", total_keystrokes, 10_000, "键", 260, 100),
        make_milestone("ms_keys_50k", "键盘常客 · 5 万键", "生涯累计敲击 50,000 次有效按键", "keystrokes", total_keystrokes, 50_000, "键", 520, 200),
        make_milestone("ms_keys_100k", "十万键里程碑", "生涯累计敲击 100,000 次有效按键", "keystrokes", total_keystrokes, 100_000, "键", 900, 360),
        make_milestone("ms_keys_250k", "二十五万键精进", "生涯累计敲击 250,000 次有效按键", "keystrokes", total_keystrokes, 250_000, "键", 1_500, 600),
        make_milestone("ms_keys_500k", "半百万键宗师路", "生涯累计敲击 500,000 次有效按键", "keystrokes", total_keystrokes, 500_000, "键", 2_400, 960),
        make_milestone("ms_keys_1m", "百万键传奇", "生涯累计敲击 1,000,000 次有效按键", "keystrokes", total_keystrokes, 1_000_000, "键", 5_000, 2_000),
        make_milestone("ms_streak_7", "七日连击习惯", "达成连续 7 天每日练习或打卡", "streak", best_streak_days, 7, "天", 220, 90),
        make_milestone("ms_streak_30", "三十日钢铁自律", "达成连续 30 天每日练习或打卡", "streak", best_streak_days, 30, "天", 880, 360),
        make_milestone("ms_banks_16", "全词库首通成就", "完成全部 16 套内置词库各至少 1 行", "wordbanks", builtin_count, 16, "套", 680, 280),
    ];

    // 10. Multi-Category Achievements (30 across 6 categories × 4 rarities)
    let make_ach = |id: &str,
                    category: &str,
                    rarity: &str,
                    title: &str,
                    description: &str,
                    icon: &str,
                    current: i64,
                    target: i64,
                    xp_reward: i64,
                    coin_reward: i64|
     -> AchievementItem {
        let claim_key = format!("achievement:{}", id);
        let unlocked = current >= target;
        let claimed = claimed_keys.contains(&claim_key);
        AchievementItem {
            id: id.to_string(),
            claim_key,
            category: category.to_string(),
            rarity: rarity.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            icon: icon.to_string(),
            current: current.min(target),
            target,
            unlocked,
            claimed,
            xp_reward,
            coin_reward,
        }
    };

    let peak_cpm_i = max_line_cpm.floor() as i64;
    let career_acc_pct = if total_lines >= 20 && lifetime_chars > 0 {
        ((((lifetime_chars - lifetime_corrected).max(0) as f64) / (lifetime_chars as f64)) * 100.0)
            .floor() as i64
    } else {
        0
    };
    let total_checkins = checkins_by_date.len() as i64;
    let bilingual_progress = zh_lines.min(10) + en_lines.min(10);
    let dual_end_progress = (has_vscode as i64) + (has_desktop as i64);
    let double_goal_target = (daily_goal_chars * 2).max(200);

    let achievements = vec![
        // speed (5)
        make_ach("ach_speed_100", "speed", "common", "速度起步", "单行速度达到 100 CPM", "gauge", peak_cpm_i, 100, 60, 25),
        make_ach("ach_speed_180", "speed", "common", "行云初现", "单行速度达到 180 CPM", "zap", peak_cpm_i, 180, 110, 45),
        make_ach("ach_speed_260", "speed", "rare", "疾风指影", "单行速度达到 260 CPM", "wind", peak_cpm_i, 260, 200, 80),
        make_ach("ach_speed_350", "speed", "epic", "音速键盘", "单行速度达到 350 CPM", "flame", peak_cpm_i, 350, 360, 150),
        make_ach("ach_speed_450", "speed", "legendary", "无影神手", "单行速度达到 450 CPM", "crown", peak_cpm_i, 450, 640, 280),
        // accuracy (5)
        make_ach("ach_acc_perfect_1", "accuracy", "common", "零失误起手", "完成 1 行 100% 一次准确率练习", "target", perfect_lines, 1, 70, 30),
        make_ach("ach_acc_98_5", "accuracy", "common", "精准控键", "累计完成 5 行准确率 ≥ 98% 的练习", "check-circle", lines_ge_98, 5, 120, 50),
        make_ach("ach_acc_98_20", "accuracy", "rare", "稳定输出", "累计完成 20 行准确率 ≥ 98% 的练习", "crosshair", lines_ge_98, 20, 240, 95),
        make_ach("ach_acc_career_95", "accuracy", "epic", "精密仪轨", "累计完成 ≥ 20 行且生涯一次准确率 ≥ 95%", "shield-check", career_acc_pct, 95, 340, 140),
        make_ach("ach_acc_streak_5", "accuracy", "legendary", "连贯零误", "连续 5 行达成 100% 零失误冲刺", "sparkles", max_perfect_run, 5, 520, 220),
        // streak (6)
        make_ach("ach_streak_first", "streak", "common", "初次打卡", "完成你的第一次每日签到打卡", "calendar-check", total_checkins, 1, 50, 20),
        make_ach("ach_streak_3", "streak", "common", "三日成习", "历史最长连续练习达到 3 天", "flame", best_streak_days, 3, 90, 35),
        make_ach("ach_streak_7", "streak", "rare", "七日自律", "历史最长连续练习达到 7 天", "award", best_streak_days, 7, 180, 75),
        make_ach("ach_streak_14", "streak", "epic", "双周恒心", "历史最长连续练习达到 14 天", "medal", best_streak_days, 14, 340, 140),
        make_ach("ach_streak_30", "streak", "legendary", "月度常青", "历史最长连续练习达到 30 天", "trophy", best_streak_days, 30, 680, 300),
        make_ach("ach_daily_3000", "streak", "rare", "单日三千键", "单日累计击键达到 3,000 次", "keyboard", best_single_day_keys, 3_000, 220, 90),
        // finger (5)
        make_ach("ach_finger_pinky", "finger", "rare", "右小指征服者", "在「右小指符号」完成 5 行且准确率 ≥ 92%", "hand", pinky_good_lines, 5, 180, 75),
        make_ach("ach_finger_lshift", "finger", "rare", "左 Shift 掌控", "在「左 Shift」完成 5 行且准确率 ≥ 92%", "arrow-up-circle", lshift_good_lines, 5, 180, 75),
        make_ach("ach_finger_rshift", "finger", "rare", "右 Shift 掌控", "在「右 Shift」完成 5 行且准确率 ≥ 92%", "arrow-up-circle", rshift_good_lines, 5, 180, 75),
        make_ach("ach_finger_num", "finger", "rare", "顶排盲打大师", "在「纯数字」完成 5 行且准确率 ≥ 94%", "hash", num_good_lines, 5, 190, 80),
        make_ach("ach_finger_all9", "finger", "epic", "全指觉醒", "全部 9 根主击键手指均累计 ≥ 50 次敲击", "fingerprint", active_main_fingers, 9, 280, 120),
        // wordbank (5)
        make_ach("ach_bank_4", "wordbank", "common", "词库初探", "完成 4 套不同内置词库", "book-open", builtin_count, 4, 80, 30),
        make_ach("ach_bank_8", "wordbank", "rare", "博闻强识", "完成 8 套不同内置词库", "layers", builtin_count, 8, 180, 75),
        make_ach("ach_bank_12", "wordbank", "epic", "全能键客", "完成 12 套不同内置词库", "compass", builtin_count, 12, 320, 130),
        make_ach("ach_bank_16", "wordbank", "legendary", "词库大满贯", "16 套内置词库全部通关", "gem", builtin_count, 16, 600, 260),
        make_ach("ach_bank_bilingual", "wordbank", "rare", "中英双修", "中文类与英文类词库各完成至少 10 行", "languages", bilingual_progress, 20, 200, 85),
        // hidden (4)
        make_ach("ach_spec_night_owl", "hidden", "rare", "深夜敲击者", "在 23:00–04:59 深夜时段完成至少 1 行练习", "moon", night_owl_lines, 1, 150, 65),
        make_ach("ach_spec_early_bird", "hidden", "rare", "晨间唤醒者", "在 05:00–07:59 清晨时段完成至少 1 行练习", "sunrise", early_bird_lines, 1, 150, 65),
        make_ach("ach_spec_double_goal", "hidden", "epic", "双倍超额", "单日击键达到每日目标的 200%", "rocket", best_single_day_keys, double_goal_target, 280, 120),
        make_ach("ach_spec_dual_end", "hidden", "epic", "双端联动", "同时在 VS Code 插件与桌面端 Studio 完成练习", "link", dual_end_progress, 2, 300, 130),
    ];

    // 11. Rewards vault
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
                _ => false,
            };
            RewardItem {
                id: entry.id.to_string(),
                category: entry.category.to_string(),
                name: entry.name.to_string(),
                description: entry.description.to_string(),
                cost_coins: entry.cost_coins,
                unlocked,
                equipped: is_equipped,
                repeatable: entry.repeatable,
                preview_token: entry.preview_token.to_string(),
            }
        })
        .collect();

    let unclaimed_count = (if !checked_in_today { 1i64 } else { 0 })
        + daily_quests
            .iter()
            .filter(|q| q.completed && !q.claimed)
            .count() as i64
        + weekly_quests
            .iter()
            .filter(|q| q.completed && !q.claimed)
            .count() as i64
        + milestones
            .iter()
            .filter(|m| m.unlocked && !m.claimed)
            .count() as i64
        + achievements
            .iter()
            .filter(|a| a.unlocked && !a.claimed)
            .count() as i64;

    Ok(EvaluatedContext {
        overview: ProgressionOverview {
            total_xp,
            level,
            level_xp,
            level_next_xp,
            coins,
            streak_days,
            best_streak_days,
            streak_shields,
            checked_in_today,
            checkin_cycle_day,
            checkin_week,
            rank,
            rank_ladder,
            daily_quests,
            weekly_quests,
            milestones,
            achievements,
            rewards,
            equipped,
            unclaimed_count,
        },
        effective_dates,
        checkins_by_date,
        streak_shields,
        today,
    })
}

pub fn get_progression(db: &AppDb) -> Result<ProgressionOverview, String> {
    let settings = get_settings(db);
    let conn = db.lock_conn()?;
    let ctx = evaluate_progression_in_conn(&conn, settings.daily_goal_chars, Local::now())?;
    Ok(ctx.overview)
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

        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        tx.execute(
            "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
            params![
                today_str,
                now_ms,
                xp_awarded,
                coins_awarded,
                streak_day,
                if used_shield { 1 } else { 0 }
            ],
        )
        .map_err(|e| e.to_string())?;

        if used_shield || bonus_shield {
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
        }
        tx.commit().map_err(|e| e.to_string())?;

        let msg = if used_shield && bonus_shield {
            format!(
                "打卡成功！已消耗 1 张保护卡续命连胜，第 7 天宝箱额外赠送 +1 保护卡（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else if used_shield {
            format!(
                "打卡成功！已消耗 1 张连胜保护卡续住记录（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else if bonus_shield {
            format!(
                "第 7 天满签宝箱达成！额外获赠 +1 连胜保护卡（+{} XP / +{} 积分）",
                xp_awarded, coins_awarded
            )
        } else {
            format!(
                "第 {} 天打卡成功（+{} XP / +{} 积分）",
                cycle_day, xp_awarded, coins_awarded
            )
        };
        (xp_awarded, coins_awarded, msg)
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
            })
            .or_else(|| {
                ov.achievements
                    .iter()
                    .find(|a| a.claim_key == claim_key)
                    .map(|a| {
                        (
                            "achievement",
                            a.title.clone(),
                            a.unlocked,
                            a.claimed,
                            a.xp_reward,
                            a.coin_reward,
                        )
                    })
            });

        let (kind, title, ready, claimed, xp_reward, coin_reward) =
            found.ok_or_else(|| format!("未找到对应奖励: {}", claim_key))?;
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
        message: format!("已领取「{}」（+{} XP / +{} 积分）", title, xp_awarded, coins_awarded),
    })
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

        if entry.repeatable {
            if current_coins < entry.cost_coins {
                return Err(format!(
                    "键力积分不足（需要 {}，当前 {}）",
                    entry.cost_coins, current_coins
                ));
            }
            let next_spent = read_meta_i64(&conn, "coins_spent", 0).max(0) + entry.cost_coins;
            let next_shields = ctx.streak_shields + 1;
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

    let streak_shields = StreakShieldsSync {
        count: read_meta_i64(&conn, "streak_shields_count", 1).max(0),
        updated_at: read_meta_i64(&conn, "streak_shields_updated_at", 0).max(0),
    };

    Ok(ProgressionSyncState {
        checkins,
        claimed_rewards,
        unlocked_items,
        equipped_items,
        streak_shields,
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

        for c in &remote.checkins {
            if c.date.trim().is_empty() {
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
                        c.date,
                        c.claimed_at,
                        c.xp_awarded.max(0),
                        c.coins_awarded.max(0),
                        c.streak_day.max(1),
                        if c.used_shield { 1 } else { 0 }
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for r in &remote.claimed_rewards {
            if r.claim_key.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT OR IGNORE INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, ?2, ?3, ?4, ?5)",
                    params![
                        r.claim_key,
                        r.kind,
                        r.xp_awarded.max(0),
                        r.coins_awarded.max(0),
                        r.claimed_at
                    ],
                )
                .map_err(|e| e.to_string())?;
        }

        for u in &remote.unlocked_items {
            if u.item_id.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT OR IGNORE INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                     VALUES (?1, ?2, ?3, ?4)",
                    params![u.item_id, u.category, u.cost_coins.max(0), u.unlocked_at],
                )
                .map_err(|e| e.to_string())?;
        }

        for (slot, eq) in &remote.equipped_items {
            if slot.trim().is_empty() || eq.item_id.trim().is_empty() {
                continue;
            }
            total_changes += tx
                .execute(
                    "INSERT INTO equipped_items (slot, item_id, updated_at)
                     VALUES (?1, ?2, ?3)
                     ON CONFLICT(slot) DO UPDATE SET
                        item_id = excluded.item_id,
                        updated_at = excluded.updated_at
                     WHERE excluded.updated_at > equipped_items.updated_at",
                    params![slot, eq.item_id, eq.updated_at],
                )
                .map_err(|e| e.to_string())?;
        }

        let local_shield_updated: i64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'streak_shields_updated_at'",
                [],
                |r| r.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        if remote.streak_shields.updated_at > local_shield_updated {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_count', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote.streak_shields.count.max(0).to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('streak_shields_updated_at', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![remote.streak_shields.updated_at.to_string()],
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

    #[test]
    fn rank_ladder_and_level_curve_progress_cleanly() {
        let (r0, l0) = compute_rank(0);
        assert_eq!(r0.tier_id, "bronze");
        assert_eq!(r0.division, "III");
        assert_eq!(r0.next_tier_rp, 800);
        assert_eq!(l0.len(), 7);
        assert!(l0[0].current && l0[0].unlocked);
        assert!(!l0[1].unlocked);

        let (r_mid, _) = compute_rank(1_600);
        assert_eq!(r_mid.tier_id, "silver");
        assert_eq!(r_mid.division, "II");
        assert_eq!(r_mid.next_tier_rp, 2_400);

        let (r_gm, l_gm) = compute_rank(42_000);
        assert_eq!(r_gm.tier_id, "grandmaster");
        assert_eq!(r_gm.division, "");
        assert_eq!(r_gm.title, "宗师无影");
        assert!((r_gm.progress - 1.0).abs() < 1e-6);
        assert!(l_gm.iter().all(|t| t.unlocked));

        let (lvl1, xp1, next1) = compute_level(0);
        assert_eq!((lvl1, xp1, next1), (1, 0, 250));
        let (lvl2, xp2, next2) = compute_level(260);
        assert_eq!((lvl2, xp2, next2), (2, 10, 325));
    }

    #[test]
    fn daily_checkin_consumes_shield_to_preserve_streak_and_is_idempotent() {
        let db = AppDb::open_memory().unwrap();
        let today = Local::now().date_naive();
        let dby = today - Duration::days(2);
        let dby_str = dby.format("%Y-%m-%d").to_string();
        let dby_ts = local_date_start_ms(dby) + 3_600_000;

        // Seed a check-in 2 days ago (yesterday missed -> starter shield should activate!)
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
        assert_eq!(res.xp_awarded, 80); // Day 2 reward
        assert_eq!(res.coins_awarded, 25);
        assert!(res.progression.checked_in_today);
        assert_eq!(res.progression.streak_shields, 0); // Starter shield consumed!
        assert_eq!(res.progression.streak_days, 3); // dby + bridged yesterday + today!
        assert_eq!(res.progression.coins, 45); // 20 + 25

        // Double check-in same day must fail cleanly
        assert!(claim_daily_checkin(&db).is_err());
    }

    #[test]
    fn quest_milestone_achievement_claims_and_vault_purchase_equip_accounting() {
        let db = AppDb::open_memory().unwrap();
        let now_ms = Local::now().timestamp_millis();

        // Ingest 8 high-accuracy lines (total 1,600 keystrokes) so daily quests + speed/accuracy/1k milestone unlock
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
        assert_eq!(p0.daily_quests.len(), 4);
        assert_eq!(p0.weekly_quests.len(), 3);
        assert_eq!(p0.milestones.len(), 10);
        assert_eq!(p0.achievements.len(), 30);
        assert!(p0.daily_quests.iter().all(|q| q.completed && !q.claimed));
        assert!(p0.unclaimed_count >= 10);

        // Claim daily_keys + ms_keys_1k + ach_speed_260 + ach_acc_streak_5 + checkin to earn enough coins
        let r_checkin = claim_daily_checkin(&db).unwrap();
        assert_eq!(r_checkin.coins_awarded, 20);
        let q_key = p0.daily_quests[0].claim_key.clone();
        let r_q = claim_reward(&db, &q_key).unwrap();
        assert_eq!(r_q.xp_awarded, 80);
        assert_eq!(r_q.coins_awarded, 30);
        // Re-claiming same key must fail (idempotent guard)
        assert!(claim_reward(&db, &q_key).is_err());

        claim_reward(&db, "milestone:ms_keys_1k").unwrap();
        claim_reward(&db, "achievement:ach_speed_260").unwrap();
        let after_claims = claim_reward(&db, "achievement:ach_acc_streak_5").unwrap();
        // Coins: 16 (from 1600 ks / 100) + 20 + 30 + 40 + 80 + 220 = 406
        assert_eq!(after_claims.progression.coins, 406);

        // Cannot equip locked aurora before buying
        assert!(equip_reward_item(&db, "aurora", None).is_err());

        // Purchase aurora (240 coins) -> 166 coins left
        let bought = purchase_reward_item(&db, "aurora").unwrap();
        assert_eq!(bought.coins, 166);
        assert!(bought
            .rewards
            .iter()
            .find(|r| r.id == "aurora")
            .unwrap()
            .unlocked);
        // Cannot re-purchase one-time item
        assert!(purchase_reward_item(&db, "aurora").is_err());
        // Cannot buy streak_shield (180 coins) with only 166 left
        assert!(purchase_reward_item(&db, "streak_shield").is_err());

        // Claim another achievement (+30 coins -> 196 coins), then buy repeatable streak_shield (180)
        claim_reward(&db, "achievement:ach_acc_perfect_1").unwrap();
        let after_shield = purchase_reward_item(&db, "streak_shield").unwrap();
        assert_eq!(after_shield.streak_shields, 2);
        assert_eq!(after_shield.coins, 16);

        // Equip aurora -> reflected in equipped.hand_material
        let eq = equip_reward_item(&db, "aurora", None).unwrap();
        assert_eq!(eq.equipped.hand_material, "aurora");
        assert!(eq
            .rewards
            .iter()
            .find(|r| r.id == "aurora")
            .unwrap()
            .equipped);
    }

    #[test]
    fn progression_sync_export_and_crdt_lww_merge_works() {
        let db_a = AppDb::open_memory().unwrap();
        let db_b = AppDb::open_memory().unwrap();

        claim_daily_checkin(&db_a).unwrap();
        let state_a = export_progression_sync_state(&db_a).unwrap();
        assert_eq!(state_a.checkins.len(), 1);

        let mut remote = state_a.clone();
        remote.equipped_items.insert(
            "desk_theme".to_string(),
            EquippedSlotSyncRecord {
                item_id: "matcha".to_string(),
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

        let pb = get_progression(&db_b).unwrap();
        assert!(pb.checked_in_today);
        assert_eq!(pb.equipped.desk_theme, "matcha");
        assert_eq!(pb.streak_shields, 3);
    }
}
