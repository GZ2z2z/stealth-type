use crate::db::AppDb;
use crate::wordbanks::BANK_ORDER;
use chrono::{DateTime, Duration, Local, NaiveDate, TimeZone};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const ALL_FINGERS: [&str; 10] = [
    "左1", "左2", "左3", "左4", "左5", "右1", "右2", "右3", "右4", "右5",
];

const MIN_GOAL_CHARS: i64 = 100;
const MAX_GOAL_CHARS: i64 = 500_000;
const MIN_GOAL_MINUTES: i64 = 1;
const MAX_GOAL_MINUTES: i64 = 1_440;

fn finger_name(code: &str) -> &'static str {
    match code {
        "左1" => "左手小指",
        "左2" => "左手无名指",
        "左3" => "左手中指",
        "左4" => "左手食指",
        "左5" => "左手拇指",
        "右1" => "右手拇指",
        "右2" => "右手食指",
        "右3" => "右手中指",
        "右4" => "右手无名指",
        "右5" => "右手小指",
        _ => "未知",
    }
}

fn bank_display_name(bank_id: &str) -> &'static str {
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
        "full-benchmark" => "全面测试",
        "en-ngrams" => "英文高频组合",
        "zh-pinyin-contrast" => "中文易混声韵母",
        "en-top-200" => "英文 Top 200",
        "en-top-1k" => "英文 Top 1000",
        "en-top-5k" => "英文 Top 5000",
        "en-top-10k" => "英文 Top 10k",
        "en-top-25k" => "英文 Top 25k",
        "en-top-50k" => "英文全量 50k",
        "en-cet4" => "四级 CET-4",
        "en-cet6" => "六级 CET-6",
        "en-ky" => "考研英语",
        "en-ielts" => "雅思 IELTS",
        "en-toefl" => "托福 TOEFL",
        "en-gre" => "GRE 词汇",
        "en-business" => "商务职场英语",
        "en-double" => "双字母高频词",
        "en-misspelled" => "易拼错难词",
        "en-dev-vocab" => "编程与命名风格",
        "zh-chars-3500" => "常用规范单字",
        "zh-words-5k" => "中文常用 5k",
        "zh-words-25k" => "中文进阶 25k",
        "zh-words-50k" => "中文全量词海",
        "zh-idioms" => "万条四字成语",
        "en-quotes" => "英文名言 Quotes",
        "zh-poetry" => "唐诗宋词名句",
        _ => "自定义词库",
    }
}

fn recommended_bank_for_finger(finger_code: &str) -> &'static str {
    match finger_code {
        "右5" => "pinky-symbols",
        "左1" => "left-shift",
        "左2" | "左3" | "左4" => "right-shift",
        _ => "num-ladder",
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DailyPoint {
    pub date: String,
    pub keystrokes: i64,
    pub duration_ms: i64,
    pub avg_cpm: f64,
    pub avg_wpm: f64,
    pub accuracy: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveSessionInfo {
    pub session_id: String,
    pub bank_id: String,
    pub bank_name: String,
    pub last_ts: i64,
    pub recent_cpm: f64,
    pub recent_keystrokes: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrescriptionStep {
    pub title: String,
    pub detail: String,
    pub minutes: i64,
    pub shortcut: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub target_bank_id: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OverviewStats {
    pub today_keystrokes: i64,
    pub today_duration_ms: i64,
    pub total_keystrokes: i64,
    pub avg_cpm: f64,
    pub avg_wpm: f64,
    pub accuracy: f64,
    pub avg_error_lag: f64,
    pub streak_days: i64,
    pub daily_goal_chars: i64,
    pub daily_goal_minutes: i64,
    pub active_session: Option<ActiveSessionInfo>,
    pub prescription: Vec<PrescriptionStep>,
    pub trend_series: Vec<DailyPoint>,
    pub heatmap365: Vec<DailyPoint>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KeyStat {
    pub key: String,
    pub count: i64,
    pub error_count: i64,
    pub error_rate: f64,
    pub first_try_rate: f64,
    pub avg_latency_ms: f64,
    pub p50_latency_ms: f64,
    pub p90_latency_ms: f64,
    pub relative_latency_ratio: f64,
    pub finger: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FingerStat {
    pub code: String,
    pub name: String,
    pub count: i64,
    pub error_count: i64,
    pub error_rate: f64,
    pub avg_latency_ms: f64,
    pub p50_latency_ms: f64,
    pub drag_score: f64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConfusionPairStat {
    pub expected: String,
    pub actual: String,
    pub count: i64,
    pub key_error_share: f64,
    pub expected_finger: String,
    pub actual_finger: String,
    pub category: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShiftComboStat {
    pub shift_finger: String,
    pub count: i64,
    pub error_count: i64,
    pub possible_shift_miss_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BigramStat {
    pub pair: String,
    pub count: i64,
    pub error_count: i64,
    pub error_rate: f64,
    pub avg_latency_ms: f64,
    pub same_finger: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FingerKeyStats {
    pub keys: Vec<KeyStat>,
    pub fingers: Vec<FingerStat>,
    pub shift_combos: Vec<ShiftComboStat>,
    pub bigrams: Vec<BigramStat>,
    pub global_p50_latency_ms: f64,
    pub global_p90_latency_ms: f64,
    pub consistency: Option<f64>,
    pub iki_p50_ms: f64,
    pub iki_p90_ms: f64,
    pub confusion_pairs: Vec<ConfusionPairStat>,
    pub key_confusions: HashMap<String, Vec<ConfusionPairStat>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordbankStat {
    pub bank_id: String,
    pub bank_name: String,
    pub lines_count: i64,
    pub total_chars: i64,
    pub total_hanzi: i64,
    pub avg_cpm: f64,
    pub avg_wpm: f64,
    pub accuracy: f64,
    pub last_practiced_at: Option<i64>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MissedCharStat {
    pub key: String,
    pub finger: String,
    pub error_count: i64,
    pub total_count: i64,
    pub error_rate: f64,
    pub possible_shift_miss_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WordbankOverview {
    pub banks: Vec<WordbankStat>,
    pub top_missed: Vec<MissedCharStat>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionSummaryRow {
    pub id: String,
    pub started_at: i64,
    pub ended_at: Option<i64>,
    pub duration_ms: i64,
    pub bank_id: String,
    pub bank_name: String,
    pub language_id: String,
    pub total_chars: i64,
    pub total_keystrokes: i64,
    pub error_count: i64,
    pub corrected_count: i64,
    pub avg_cpm: f64,
    pub avg_wpm: f64,
    pub accuracy: f64,
    pub keystroke_accuracy: f64,
    pub lines_count: i64,
    pub consistency: Option<f64>,
    pub iki_p50_ms: f64,
    pub iki_p90_ms: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LineDetailRow {
    pub id: String,
    pub ts: i64,
    pub prompt_text: String,
    pub target_text: String,
    pub char_count: i64,
    pub hanzi_count: i64,
    pub total_keystrokes: i64,
    pub first_try_correct: i64,
    pub corrected_count: i64,
    pub error_count: i64,
    pub duration_ms: i64,
    pub cpm: f64,
    pub wpm: f64,
    pub accuracy: f64,
    pub keystroke_accuracy: f64,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub daily_goal_chars: i64,
    pub daily_goal_minutes: i64,
    pub autostart: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            daily_goal_chars: 1500,
            daily_goal_minutes: 15,
            autostart: false,
        }
    }
}

fn normalize_theme(raw: &str) -> String {
    match raw.trim() {
        "light" => "light".to_string(),
        "dark" => "dark".to_string(),
        _ => "system".to_string(),
    }
}

pub fn normalize_settings(settings: &AppSettings) -> AppSettings {
    AppSettings {
        theme: normalize_theme(&settings.theme),
        daily_goal_chars: settings
            .daily_goal_chars
            .clamp(MIN_GOAL_CHARS, MAX_GOAL_CHARS),
        daily_goal_minutes: settings
            .daily_goal_minutes
            .clamp(MIN_GOAL_MINUTES, MAX_GOAL_MINUTES),
        autostart: settings.autostart,
    }
}

pub fn scale_prescription_minutes(goal_minutes: i64) -> (i64, i64, i64) {
    let goal = goal_minutes.clamp(MIN_GOAL_MINUTES, MAX_GOAL_MINUTES);
    if goal == 1 {
        return (0, 1, 0);
    }
    if goal == 2 {
        return (1, 1, 0);
    }
    let step1 = ((goal as f64) * (3.0 / 18.0))
        .round()
        .clamp(1.0, (goal - 2) as f64) as i64;
    let step3 = ((goal as f64) * (5.0 / 18.0))
        .round()
        .clamp(1.0, (goal - step1 - 1) as f64) as i64;
    let step2 = goal - step1 - step3;
    (step1, step2, step3)
}

pub(crate) fn date_string_from_ts(ts_ms: i64) -> Option<String> {
    if ts_ms < 0 {
        return None;
    }
    DateTime::from_timestamp_millis(ts_ms)
        .map(|utc| utc.with_timezone(&Local).format("%Y-%m-%d").to_string())
}

pub(crate) fn local_date_start_ms(date: NaiveDate) -> i64 {
    // Handle Spring-Forward DST gaps where 00:00 does not exist in local time
    // instead of falling back to 0 (1970-01-01).
    for hour in 0..=3 {
        if let Some(naive) = date.and_hms_opt(hour, 0, 0) {
            let resolved = Local
                .from_local_datetime(&naive)
                .single()
                .or_else(|| Local.from_local_datetime(&naive).earliest());
            if let Some(dt) = resolved {
                return dt.timestamp_millis();
            }
        }
    }
    date.and_hms_opt(0, 0, 0)
        .map(|n| n.and_utc().timestamp_millis())
        .unwrap_or(0)
}

pub fn compute_streak(active_dates: &HashSet<String>, today: NaiveDate) -> i64 {
    let today_s = today.format("%Y-%m-%d").to_string();
    let yest = today - Duration::days(1);
    let yest_s = yest.format("%Y-%m-%d").to_string();

    let mut cursor = if active_dates.contains(&today_s) {
        today
    } else if active_dates.contains(&yest_s) {
        yest
    } else {
        return 0;
    };

    let mut streak = 0i64;
    while active_dates.contains(&cursor.format("%Y-%m-%d").to_string()) {
        streak += 1;
        cursor -= Duration::days(1);
    }
    streak
}

pub fn get_settings(db: &AppDb) -> AppSettings {
    let defaults = AppSettings::default();
    let mut kv = HashMap::new();
    if let Ok(conn) = db.lock_conn() {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT key, value FROM meta
             WHERE key IN ('theme', 'daily_goal_chars', 'daily_goal_minutes', 'autostart')",
        ) {
            if let Ok(rows) = stmt.query_map([], |r| {
                Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
            }) {
                for (k, v) in rows.flatten() {
                    kv.insert(k, v);
                }
            }
        }
    }

    let raw = AppSettings {
        theme: kv.remove("theme").unwrap_or(defaults.theme),
        daily_goal_chars: kv
            .get("daily_goal_chars")
            .and_then(|v| v.parse().ok())
            .unwrap_or(defaults.daily_goal_chars),
        daily_goal_minutes: kv
            .get("daily_goal_minutes")
            .and_then(|v| v.parse().ok())
            .unwrap_or(defaults.daily_goal_minutes),
        autostart: kv
            .get("autostart")
            .map(|v| v == "true")
            .unwrap_or(defaults.autostart),
    };
    normalize_settings(&raw)
}

pub fn save_settings(db: &AppDb, settings: &AppSettings) -> Result<AppSettings, String> {
    let normalized = normalize_settings(settings);
    let conn = db.lock_conn()?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let pairs = [
        ("theme", normalized.theme.clone()),
        ("daily_goal_chars", normalized.daily_goal_chars.to_string()),
        (
            "daily_goal_minutes",
            normalized.daily_goal_minutes.to_string(),
        ),
        (
            "autostart",
            if normalized.autostart {
                "true".to_string()
            } else {
                "false".to_string()
            },
        ),
    ];
    for (k, v) in &pairs {
        tx.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![k, v],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(normalized)
}

fn load_custom_bank_names(conn: &rusqlite::Connection) -> HashMap<String, String> {
    let mut map = HashMap::new();
    if let Ok(mut stmt) =
        conn.prepare("SELECT bank_id, bank_name FROM sessions WHERE bank_name != '' ORDER BY started_at ASC")
    {
        if let Ok(rows) = stmt.query_map([], |r| {
            Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?))
        }) {
            for (bid, name) in rows.flatten() {
                map.insert(bid, name);
            }
        }
    }
    map
}

fn resolve_bank_name(bank_id: &str, custom_names: &HashMap<String, String>) -> String {
    let mapped = bank_display_name(bank_id);
    if mapped != "自定义词库" {
        return mapped.to_string();
    }
    custom_names
        .get(bank_id)
        .cloned()
        .unwrap_or_else(|| bank_id.to_string())
}

pub fn get_overview(db: &AppDb, range_days: u32) -> Result<OverviewStats, String> {
    let settings = get_settings(db);
    // Snapshot local wall clock ONCE so midnight straddles stay internally consistent.
    let now = Local::now();
    let now_ms = now.timestamp_millis();
    let today = now.date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();
    let since_365 = local_date_start_ms(today - Duration::days(364));
    let today_start = local_date_start_ms(today);
    let since_range = local_date_start_ms(today - Duration::days((range_days.max(1) as i64) - 1));

    let conn = db.lock_conn()?;

    // Aggregate per-day from completed lines (exact char counts, duration, accuracy)
    #[derive(Default)]
    struct DayAcc {
        chars: i64,
        duration_ms: i64,
        corrected: i64,
        keystrokes: i64,
    }
    let mut day_map: HashMap<String, DayAcc> = HashMap::new();

    {
        let mut stmt = conn
            .prepare(
                "SELECT ts, char_count, duration_ms, corrected_count, total_keystrokes
                 FROM lines WHERE ts >= ?1",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![since_365], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            if let Some(ds) = date_string_from_ts(row.0) {
                let acc = day_map.entry(ds).or_default();
                acc.chars += row.1.max(0);
                acc.duration_ms += row.2.max(0);
                acc.corrected += row.3.clamp(0, row.1.max(0));
                acc.keystrokes += row.4.max(0);
            }
        }
    }

    // Aggregate 365-day keystrokes using 15-minute UTC buckets in SQL (every IANA timezone
    // offset & DST shift is a multiple of 15 minutes, so no bucket ever straddles local midnight).
    {
        let mut k_stmt = conn
            .prepare(
                "SELECT (ts / 900000) * 900000, COUNT(*)
                 FROM keystrokes
                 WHERE ts >= ?1
                 GROUP BY ts / 900000",
            )
            .map_err(|e| e.to_string())?;
        let k_rows = k_stmt
            .query_map(params![since_365], |r| {
                Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?))
            })
            .map_err(|e| e.to_string())?;
        let mut day_ks_counts: HashMap<String, i64> = HashMap::new();
        for (bucket_ts, cnt) in k_rows.flatten() {
            if let Some(ds) = date_string_from_ts(bucket_ts) {
                *day_ks_counts.entry(ds).or_insert(0) += cnt;
            }
        }
        for (ds, cnt) in day_ks_counts {
            let acc = day_map.entry(ds).or_default();
            if cnt > acc.keystrokes {
                acc.keystrokes = cnt;
            }
        }
    }

    let today_ks: i64 = conn
        .query_row(
            "SELECT COUNT(*) FROM keystrokes WHERE ts >= ?1",
            params![today_start],
            |r| r.get(0),
        )
        .unwrap_or(0);
    let total_ks: i64 = conn
        .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
        .unwrap_or(0);

    // Distinct active dates across entire history for streak (includes unclosed sessions with lines)
    let mut all_dates: HashSet<String> = HashSet::new();
    {
        let mut s_stmt = conn
            .prepare("SELECT started_at FROM sessions WHERE total_keystrokes > 0")
            .map_err(|e| e.to_string())?;
        let s_rows = s_stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        for ts in s_rows.flatten() {
            if let Some(ds) = date_string_from_ts(ts) {
                all_dates.insert(ds);
            }
        }
    }
    {
        let mut old_l_stmt = conn
            .prepare("SELECT DISTINCT (ts / 900000) * 900000 FROM lines WHERE ts < ?1")
            .map_err(|e| e.to_string())?;
        let old_l_rows = old_l_stmt
            .query_map(params![since_365], |r| r.get::<_, i64>(0))
            .map_err(|e| e.to_string())?;
        for ts in old_l_rows.flatten() {
            if let Some(ds) = date_string_from_ts(ts) {
                all_dates.insert(ds);
            }
        }
    }
    for (k, v) in &day_map {
        if v.keystrokes > 0 || v.chars > 0 {
            all_dates.insert(k.clone());
        }
    }
    let streak_days = compute_streak(&all_dates, today);

    let avg_error_lag: f64 = conn
        .query_row(
            "SELECT AVG(avg_error_lag) FROM lines WHERE ts >= ?1 AND avg_error_lag > 0",
            params![since_range],
            |r| r.get::<_, Option<f64>>(0),
        )
        .ok()
        .flatten()
        .unwrap_or(0.0);

    // Personalized 3-step daily prescription scaled proportionally to settings.daily_goal_minutes
    let weak_finger_opt: Option<(String, i64, i64)> = conn
        .query_row(
            "SELECT finger, COUNT(*), SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) AS errs
             FROM keystrokes
             GROUP BY finger
             HAVING COUNT(*) >= 5 AND errs > 0
             ORDER BY (CAST(errs AS REAL) + 0.5) / (COUNT(*) + 3.0) DESC
             LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
        )
        .optional()
        .unwrap_or(None);

    let weak_keys_list: Vec<String> = {
        let mut wk_stmt = conn
            .prepare(
                "SELECT expected FROM keystrokes
                 GROUP BY expected
                 HAVING SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) > 0
                 ORDER BY (CAST(SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) AS REAL) + 0.5) / (COUNT(*) + 2.0) DESC
                 LIMIT 3",
            )
            .map_err(|e| e.to_string())?;
        let keys: Vec<String> = wk_stmt
            .query_map([], |r| r.get::<_, String>(0))
            .map_err(|e| e.to_string())?
            .flatten()
            .map(|k| if k == " " { "Space".to_string() } else { k })
            .collect();
        keys
    };

    let weak_bank_opt: Option<(String, f64)> = conn
        .query_row(
            "SELECT bank_id, CAST(SUM(MAX(0, char_count - corrected_count)) AS REAL) / SUM(char_count) AS acc
             FROM lines
             WHERE char_count > 0
             GROUP BY bank_id
             HAVING COUNT(*) >= 1
             ORDER BY acc ASC
             LIMIT 1",
            [],
            |r| Ok((r.get(0)?, r.get(1)?)),
        )
        .optional()
        .unwrap_or(None);

    let (step1_min, step2_min, step3_min) = scale_prescription_minutes(settings.daily_goal_minutes);
    let mut prescription = Vec::with_capacity(3);
    if let Some((wf, cnt, errs)) = weak_finger_opt {
        let pct = (errs as f64 / cnt.max(1) as f64) * 100.0;
        let keys_hint = if weak_keys_list.is_empty() {
            String::new()
        } else {
            format!("，重点关照 {}", weak_keys_list.join(" / "))
        };
        prescription.push(PrescriptionStep {
            title: format!("热身归位 · 专攻 {}（{}）", wf, finger_name(&wf)),
            detail: format!(
                "当前错率 {:.1}%{}，放慢速度盯紧 F/J 基准位",
                pct, keys_hint
            ),
            minutes: step1_min,
            shortcut: "点击开练 / Alt+R".to_string(),
            target_bank_id: Some(recommended_bank_for_finger(&wf).to_string()),
        });
    } else {
        prescription.push(PrescriptionStep {
            title: "热身归位 · 自动 7 阶段全套强化".to_string(),
            detail: "按数字 → 符号 → 右 Shift → 左 Shift → 强化弱项 → 英文 → 中文自动推进"
                .to_string(),
            minutes: step1_min,
            shortcut: "点击开练 / Alt+R".to_string(),
            target_bank_id: None,
        });
    }
    prescription.push(PrescriptionStep {
        title: "强化弱项 · 易错词与连击集训".to_string(),
        detail: "自动聚集你错率最高的词组、单键和最慢二连键，连续 3 次全对自动毕业".to_string(),
        minutes: step2_min,
        shortcut: "点击开练 / Alt+W".to_string(),
        target_bank_id: Some("weak-drill".to_string()),
    });
    if let Some((wb_id, acc)) = weak_bank_opt {
        let custom_names = if bank_display_name(&wb_id) == "自定义词库" {
            load_custom_bank_names(&conn)
        } else {
            HashMap::new()
        };
        let wb_name = resolve_bank_name(&wb_id, &custom_names);
        prescription.push(PrescriptionStep {
            title: format!("实战巩固 · {}", wb_name),
            detail: format!(
                "该词库当前一次准确率 {:.1}%，保持均匀节奏收尾训练",
                acc.clamp(0.0, 1.0) * 100.0
            ),
            minutes: step3_min,
            shortcut: "点击开练 / Alt+T".to_string(),
            target_bank_id: Some(wb_id),
        });
    } else {
        prescription.push(PrescriptionStep {
            title: "实战巩固 · 综合混打与标点".to_string(),
            detail: "练习中英数与符号自然切换，巩固真实编码与盲打手感".to_string(),
            minutes: step3_min,
            shortcut: "点击开练 / Alt+T".to_string(),
            target_bank_id: Some("mixed-all".to_string()),
        });
    }

    let today_acc = day_map.get(&today_str);
    let today_duration_ms = today_acc.map(|d| d.duration_ms).unwrap_or(0);
    let today_keystrokes = today_ks.max(
        today_acc
            .map(|d| d.keystrokes.max(d.chars))
            .unwrap_or(0),
    );

    // Overall range KPIs
    let range_n = range_days.clamp(1, 365) as i64;
    let mut range_chars = 0i64;
    let mut range_dur = 0i64;
    let mut range_corrected = 0i64;
    let mut trend_series = Vec::with_capacity(range_n as usize);
    for offset in (0..range_n).rev() {
        let d = today - Duration::days(offset);
        let ds = d.format("%Y-%m-%d").to_string();
        let acc = day_map.get(&ds);
        let chars = acc.map(|x| x.chars).unwrap_or(0);
        let dur = acc.map(|x| x.duration_ms).unwrap_or(0);
        let corr = acc.map(|x| x.corrected).unwrap_or(0);
        let ks = acc.map(|x| x.keystrokes).unwrap_or(0);
        let cpm = if chars > 0 && dur >= 200 {
            ((chars as f64) * 60000.0 / (dur as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };
        let accuracy = if chars > 0 {
            ((chars - corr).max(0) as f64) / (chars as f64)
        } else {
            1.0
        };
        range_chars += chars;
        range_dur += dur;
        range_corrected += corr;
        trend_series.push(DailyPoint {
            date: ds,
            keystrokes: ks.max(chars),
            duration_ms: dur,
            avg_cpm: cpm,
            avg_wpm: (cpm / 5.0 * 10.0).round() / 10.0,
            accuracy,
        });
    }

    let mut heatmap365 = Vec::with_capacity(365);
    for offset in (0..365i64).rev() {
        let d = today - Duration::days(offset);
        let ds = d.format("%Y-%m-%d").to_string();
        let acc = day_map.get(&ds);
        let chars = acc.map(|x| x.chars).unwrap_or(0);
        let dur = acc.map(|x| x.duration_ms).unwrap_or(0);
        let corr = acc.map(|x| x.corrected).unwrap_or(0);
        let ks = acc.map(|x| x.keystrokes).unwrap_or(0);
        let cpm = if chars > 0 && dur >= 200 {
            ((chars as f64) * 60000.0 / (dur as f64) * 10.0).round() / 10.0
        } else {
            0.0
        };
        heatmap365.push(DailyPoint {
            date: ds,
            keystrokes: ks.max(chars),
            duration_ms: dur,
            avg_cpm: cpm,
            avg_wpm: (cpm / 5.0 * 10.0).round() / 10.0,
            accuracy: if chars > 0 {
                ((chars - corr).max(0) as f64) / (chars as f64)
            } else {
                1.0
            },
        });
    }

    let avg_cpm = if range_chars > 0 && range_dur >= 200 {
        ((range_chars as f64) * 60000.0 / (range_dur as f64) * 10.0).round() / 10.0
    } else {
        0.0
    };
    let avg_wpm = (avg_cpm / 5.0 * 10.0).round() / 10.0;
    let accuracy = if range_chars > 0 {
        ((range_chars - range_corrected).max(0) as f64) / (range_chars as f64)
    } else {
        1.0
    };

    // Active session detection (keystroke within last 60s and session not ended)
    let recent_cut = now_ms - 60_000;
    let active_session: Option<ActiveSessionInfo> = conn
        .query_row(
            "SELECT k.session_id,
                    COALESCE(NULLIF(s.bank_id, ''), MAX(k.bank_id)),
                    COALESCE(NULLIF(s.bank_name, ''), COALESCE(NULLIF(s.bank_id, ''), MAX(k.bank_id))),
                    MAX(k.ts),
                    COUNT(*),
                    SUM(CASE WHEN k.correct = 1 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN k.latency_ms > 0 AND k.latency_ms <= 5000 THEN k.latency_ms ELSE 0 END)
             FROM keystrokes k
             LEFT JOIN sessions s ON s.id = k.session_id
             WHERE k.ts >= ?1 AND s.ended_at IS NULL
             GROUP BY k.session_id
             ORDER BY MAX(k.ts) DESC
             LIMIT 1",
            params![recent_cut],
            |r| {
                let bank_id: String = r.get(1)?;
                let raw_name: String = r.get(2)?;
                let total_ks: i64 = r.get(4)?;
                let correct_ks: i64 = r.get(5)?;
                let lat: i64 = r.get(6)?;
                let cpm = if correct_ks > 0 && lat >= 200 {
                    ((correct_ks as f64) * 60000.0 / (lat as f64) * 10.0).round() / 10.0
                } else {
                    0.0
                };
                Ok(ActiveSessionInfo {
                    session_id: r.get(0)?,
                    bank_name: if raw_name == bank_id {
                        bank_display_name(&bank_id).to_string()
                    } else {
                        raw_name
                    },
                    bank_id,
                    last_ts: r.get(3)?,
                    recent_cpm: cpm,
                    recent_keystrokes: total_ks,
                })
            },
        )
        .optional()
        .unwrap_or(None);

    Ok(OverviewStats {
        today_keystrokes,
        today_duration_ms,
        total_keystrokes: total_ks,
        avg_cpm,
        avg_wpm,
        accuracy,
        avg_error_lag: (avg_error_lag * 100.0).round() / 100.0,
        streak_days,
        daily_goal_chars: settings.daily_goal_chars,
        daily_goal_minutes: settings.daily_goal_minutes,
        active_session,
        prescription,
        trend_series,
        heatmap365,
    })
}

fn base_physical_key(ch: char) -> char {
    match ch {
        '~' => '`',
        '!' => '1',
        '@' => '2',
        '#' => '3',
        '$' => '4',
        '%' => '5',
        '^' => '6',
        '&' => '7',
        '*' => '8',
        '(' => '9',
        ')' => '0',
        '_' => '-',
        '+' => '=',
        '{' => '[',
        '}' => ']',
        '|' => '\\',
        ':' => ';',
        '"' => '\'',
        '<' => ',',
        '>' => '.',
        '?' => '/',
        other => other.to_ascii_lowercase(),
    }
}

fn ansi_key_info(ch: char) -> Option<(f64, f64, &'static str)> {
    let base = base_physical_key(ch);
    let info = match base {
        '`' => (0.0, 0.0, "左1"),
        '1' => (0.0, 1.0, "左1"),
        '2' => (0.0, 2.0, "左2"),
        '3' => (0.0, 3.0, "左3"),
        '4' => (0.0, 4.0, "左4"),
        '5' => (0.0, 5.0, "左4"),
        '6' => (0.0, 6.0, "右2"),
        '7' => (0.0, 7.0, "右2"),
        '8' => (0.0, 8.0, "右3"),
        '9' => (0.0, 9.0, "右4"),
        '0' => (0.0, 10.0, "右5"),
        '-' => (0.0, 11.0, "右5"),
        '=' => (0.0, 12.0, "右5"),
        'q' => (1.0, 1.5, "左1"),
        'w' => (1.0, 2.5, "左2"),
        'e' => (1.0, 3.5, "左3"),
        'r' => (1.0, 4.5, "左4"),
        't' => (1.0, 5.5, "左4"),
        'y' => (1.0, 6.5, "右2"),
        'u' => (1.0, 7.5, "右2"),
        'i' => (1.0, 8.5, "右3"),
        'o' => (1.0, 9.5, "右4"),
        'p' => (1.0, 10.5, "右5"),
        '[' => (1.0, 11.5, "右5"),
        ']' => (1.0, 12.5, "右5"),
        '\\' => (1.0, 13.5, "右5"),
        'a' => (2.0, 1.75, "左1"),
        's' => (2.0, 2.75, "左2"),
        'd' => (2.0, 3.75, "左3"),
        'f' => (2.0, 4.75, "左4"),
        'g' => (2.0, 5.75, "左4"),
        'h' => (2.0, 6.75, "右2"),
        'j' => (2.0, 7.75, "右2"),
        'k' => (2.0, 8.75, "右3"),
        'l' => (2.0, 9.75, "右4"),
        ';' => (2.0, 10.75, "右5"),
        '\'' => (2.0, 11.75, "右5"),
        'z' => (3.0, 2.25, "左1"),
        'x' => (3.0, 3.25, "左2"),
        'c' => (3.0, 4.25, "左3"),
        'v' => (3.0, 5.25, "左4"),
        'b' => (3.0, 6.25, "左4"),
        'n' => (3.0, 7.25, "右2"),
        'm' => (3.0, 8.25, "右2"),
        ',' => (3.0, 9.25, "右3"),
        '.' => (3.0, 10.25, "右4"),
        '/' => (3.0, 11.25, "右5"),
        ' ' => (4.0, 6.5, "右1"),
        _ => return None,
    };
    Some(info)
}

fn mirror_finger(code: &str) -> Option<&'static str> {
    match code {
        "左1" => Some("右5"),
        "左2" => Some("右4"),
        "左3" => Some("右3"),
        "左4" => Some("右2"),
        "右2" => Some("左4"),
        "右3" => Some("左3"),
        "右4" => Some("左2"),
        "右5" => Some("左1"),
        _ => None,
    }
}

pub(crate) fn percentile_sorted(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    if sorted.len() == 1 {
        return sorted[0];
    }
    let idx = p.clamp(0.0, 1.0) * ((sorted.len() - 1) as f64);
    let lo = idx.floor() as usize;
    let hi = idx.ceil() as usize;
    let frac = idx - lo as f64;
    sorted[lo] * (1.0 - frac) + sorted[hi] * frac
}

/// Monkeytype kogasa mapping over per-second raw speed CV (stddev / mean).
pub(crate) fn compute_consistency_score(buckets: &[f64]) -> Option<f64> {
    if buckets.len() < 2 {
        return None;
    }
    let n = buckets.len() as f64;
    let mean = buckets.iter().sum::<f64>() / n;
    if mean <= 0.0 || !mean.is_finite() {
        return None;
    }
    let variance = buckets
        .iter()
        .map(|v| {
            let d = v - mean;
            d * d
        })
        .sum::<f64>()
        / n;
    let cv = variance.sqrt() / mean;
    let mapped = 100.0 * (1.0 - (cv + cv.powi(3) / 3.0 + cv.powi(5) / 5.0).tanh());
    Some((mapped.clamp(0.0, 100.0) * 10.0).round() / 10.0)
}

/// Given chronological `(ts_ms, latency_ms)` samples within a single session,
/// returns `(consistency_pct, iki_p50_ms, iki_p90_ms)`.
pub(crate) fn compute_session_consistency(samples: &[(i64, i64)]) -> (Option<f64>, f64, f64) {
    if samples.is_empty() {
        return (None, 0.0, 0.0);
    }
    let mut ikis: Vec<f64> = samples
        .iter()
        .filter(|(_, lat)| *lat > 0 && *lat <= 2000)
        .map(|(_, lat)| *lat as f64)
        .collect();
    ikis.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let p50 = percentile_sorted(&ikis, 0.5).round();
    let p90 = percentile_sorted(&ikis, 0.9).round();

    let mut min_ts = i64::MAX;
    let mut max_ts = i64::MIN;
    for &(ts, _) in samples {
        if ts < min_ts {
            min_ts = ts;
        }
        if ts > max_ts {
            max_ts = ts;
        }
    }
    if max_ts <= min_ts {
        return (None, p50, p90);
    }
    // Split contiguous active typing into 1s windows, skipping >2s pauses so breaks
    // between lines do not artificially tank rhythm consistency.
    let mut ordered: Vec<i64> = samples.iter().map(|&(ts, _)| ts).collect();
    ordered.sort_unstable();
    let mut active_sec_counts: Vec<f64> = Vec::new();
    let mut cur_sec = 0i64;
    let mut cur_count = 0f64;
    let mut elapsed_ms = 0i64;
    let mut prev_ts = ordered[0];
    for ts in ordered {
        let gap = (ts - prev_ts).max(0);
        if gap <= 2000 {
            elapsed_ms += gap;
        } else {
            // Pause boundary: start a new active second cleanly
            if cur_count > 0.0 {
                active_sec_counts.push(cur_count * 60.0);
            }
            cur_sec += 1;
            cur_count = 0.0;
            elapsed_ms = cur_sec * 1000;
        }
        let sec = elapsed_ms / 1000;
        if sec != cur_sec {
            if cur_count > 0.0 {
                active_sec_counts.push(cur_count * 60.0);
            }
            cur_sec = sec;
            cur_count = 0.0;
        }
        cur_count += 1.0;
        prev_ts = ts;
    }
    if cur_count >= 1.0 && !active_sec_counts.is_empty() {
        // Include trailing partial second only if it's representative (>= 2 keys)
        if cur_count >= 2.0 {
            active_sec_counts.push(cur_count * 60.0);
        }
    }
    let consistency = compute_consistency_score(&active_sec_counts);
    (consistency, p50, p90)
}

pub(crate) fn classify_confusion(
    expected: &str,
    actual: &str,
    possible_shift_miss: bool,
) -> &'static str {
    let exp_ch = expected.chars().next();
    let act_ch = actual.chars().next();
    if possible_shift_miss {
        return "漏按 Shift";
    }
    if let (Some(e), Some(a)) = (exp_ch, act_ch) {
        if e != a && base_physical_key(e) == base_physical_key(a) {
            return "漏按 Shift";
        }
        if let (Some((er, ec, ef)), Some((ar, ac, af))) = (ansi_key_info(e), ansi_key_info(a)) {
            if ef == af {
                return "同指滑偏";
            }
            let dist = ((er - ar).powi(2) + (ec - ac).powi(2)).sqrt();
            if dist <= 1.55 {
                return "邻键误触";
            }
            if mirror_finger(ef) == Some(af) && (er - ar).abs() < 0.01 {
                return "左右镜像";
            }
        }
    }
    "其他错敲"
}

pub fn get_finger_key_stats(db: &AppDb, range_days: Option<u32>) -> Result<FingerKeyStats, String> {
    let today = Local::now().date_naive();
    let since = range_days
        .map(|d| local_date_start_ms(today - Duration::days((d.max(1) as i64) - 1)))
        .unwrap_or(0);
    let conn = db.lock_conn()?;

    let mut key_stmt = conn
        .prepare(
            "SELECT expected, finger, COUNT(*),
                    SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN correct = 1 AND was_corrected = 0 THEN 1 ELSE 0 END),
                    AVG(CASE WHEN latency_ms > 0 AND latency_ms <= 5000 THEN latency_ms ELSE NULL END)
             FROM keystrokes
             WHERE ts >= ?1
             GROUP BY expected
             ORDER BY COUNT(*) DESC",
        )
        .map_err(|e| e.to_string())?;
    let key_rows = key_stmt
        .query_map(params![since], |r| {
            let count: i64 = r.get(2)?;
            let err: i64 = r.get(3)?;
            let first_try: i64 = r.get(4)?;
            let lat: Option<f64> = r.get(5)?;
            Ok(KeyStat {
                key: r.get(0)?,
                finger: r.get(1)?,
                count,
                error_count: err,
                error_rate: if count > 0 {
                    err as f64 / count as f64
                } else {
                    0.0
                },
                first_try_rate: if count > 0 {
                    first_try as f64 / count as f64
                } else {
                    1.0
                },
                avg_latency_ms: lat.unwrap_or(0.0).round(),
                p50_latency_ms: 0.0,
                p90_latency_ms: 0.0,
                relative_latency_ratio: 0.0,
            })
        })
        .map_err(|e| e.to_string())?;
    let mut keys: Vec<KeyStat> = key_rows.flatten().collect();

    // Collect recent latency samples + error confusion pairs in a single bounded pass
    let mut global_lats: Vec<f64> = Vec::new();
    let mut key_lats: HashMap<String, Vec<f64>> = HashMap::new();
    let mut finger_lats: HashMap<String, Vec<f64>> = HashMap::new();
    let mut confusion_counts: HashMap<(String, String), (i64, i64, String)> = HashMap::new();
    let mut session_samples: HashMap<String, Vec<(i64, i64)>> = HashMap::new();
    {
        let mut s_stmt = conn
            .prepare(
                "SELECT session_id, ts, expected, actual, correct, finger, possible_shift_miss, latency_ms
                 FROM keystrokes
                 WHERE ts >= ?1
                 ORDER BY ts DESC
                 LIMIT 30000",
            )
            .map_err(|e| e.to_string())?;
        let s_rows = s_stmt
            .query_map(params![since], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for (sid, ts, exp, act, correct, finger, shift_miss, lat) in s_rows.flatten() {
            if lat > 0 && lat <= 2000 {
                let lf = lat as f64;
                global_lats.push(lf);
                key_lats.entry(exp.clone()).or_default().push(lf);
                finger_lats.entry(finger.clone()).or_default().push(lf);
            }
            if correct == 0 && !exp.is_empty() && !act.is_empty() && exp != act {
                let entry = confusion_counts
                    .entry((exp, act))
                    .or_insert_with(|| (0, 0, finger));
                entry.0 += 1;
                if shift_miss != 0 {
                    entry.1 += 1;
                }
            }
            session_samples.entry(sid).or_default().push((ts, lat));
        }
    }
    global_lats.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let global_p50_latency_ms = percentile_sorted(&global_lats, 0.5).round();
    let global_p90_latency_ms = percentile_sorted(&global_lats, 0.9).round();

    for ks in &mut keys {
        if let Some(vals) = key_lats.get_mut(&ks.key) {
            vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
            ks.p50_latency_ms = percentile_sorted(vals, 0.5).round();
            ks.p90_latency_ms = percentile_sorted(vals, 0.9).round();
            if global_p50_latency_ms > 0.0 && ks.p50_latency_ms > 0.0 {
                ks.relative_latency_ratio =
                    ((ks.p50_latency_ms / global_p50_latency_ms) * 100.0).round() / 100.0;
            }
        }
    }

    // Aggregate weighted session consistency across sampled sessions
    let mut weighted_cons = 0.0f64;
    let mut total_cons_w = 0.0f64;
    for samples in session_samples.values() {
        if samples.len() >= 10 {
            if let (Some(c), _, _) = compute_session_consistency(samples) {
                let w = samples.len() as f64;
                weighted_cons += c * w;
                total_cons_w += w;
            }
        }
    }
    let consistency = if total_cons_w > 0.0 {
        Some(((weighted_cons / total_cons_w) * 10.0).round() / 10.0)
    } else {
        None
    };

    // Build global & per-key confusion pairs
    let mut errors_by_key: HashMap<String, i64> = HashMap::new();
    for ((exp, _), (cnt, _, _)) in &confusion_counts {
        *errors_by_key.entry(exp.clone()).or_insert(0) += *cnt;
    }
    let mut all_confusions: Vec<ConfusionPairStat> = confusion_counts
        .into_iter()
        .map(|((exp, act), (cnt, shift_miss_cnt, exp_finger))| {
            let denom = errors_by_key.get(&exp).copied().unwrap_or(cnt).max(1);
            let act_finger = act
                .chars()
                .next()
                .and_then(ansi_key_info)
                .map(|(_, _, f)| f.to_string())
                .unwrap_or_else(|| "未知".to_string());
            let category = classify_confusion(&exp, &act, shift_miss_cnt * 2 >= cnt).to_string();
            ConfusionPairStat {
                expected: exp,
                actual: act,
                count: cnt,
                key_error_share: cnt as f64 / denom as f64,
                expected_finger: exp_finger,
                actual_finger: act_finger,
                category,
            }
        })
        .collect();
    all_confusions.sort_by(|a, b| b.count.cmp(&a.count).then_with(|| a.expected.cmp(&b.expected)));

    let mut key_confusions: HashMap<String, Vec<ConfusionPairStat>> = HashMap::new();
    for pair in &all_confusions {
        let bucket = key_confusions.entry(pair.expected.clone()).or_default();
        if bucket.len() < 5 {
            bucket.push(pair.clone());
        }
    }
    let mut confusion_pairs = all_confusions;
    confusion_pairs.truncate(20);

    // 10-finger main bars: ALWAYS attributed to base target finger
    let mut f_map: HashMap<String, (i64, i64, f64)> = HashMap::new();
    let mut f_stmt = conn
        .prepare(
            "SELECT finger, COUNT(*),
                    SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END),
                    AVG(CASE WHEN latency_ms > 0 AND latency_ms <= 5000 THEN latency_ms ELSE NULL END)
             FROM keystrokes
             WHERE ts >= ?1
             GROUP BY finger",
        )
        .map_err(|e| e.to_string())?;
    let f_rows = f_stmt
        .query_map(params![since], |r| {
            Ok((
                r.get::<_, String>(0)?,
                r.get::<_, i64>(1)?,
                r.get::<_, i64>(2)?,
                r.get::<_, Option<f64>>(3)?.unwrap_or(0.0),
            ))
        })
        .map_err(|e| e.to_string())?;
    for row in f_rows.flatten() {
        f_map.insert(row.0, (row.1, row.2, row.3));
    }

    let fingers: Vec<FingerStat> = ALL_FINGERS
        .iter()
        .map(|code| {
            let (cnt, err, lat) = f_map.get(*code).copied().unwrap_or((0, 0, 0.0));
            let err_rate = if cnt > 0 {
                err as f64 / cnt as f64
            } else {
                0.0
            };
            let p50 = finger_lats
                .get_mut(*code)
                .map(|vals| {
                    vals.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
                    percentile_sorted(vals, 0.5).round()
                })
                .unwrap_or(0.0);
            let rel_excess = if global_p50_latency_ms > 0.0 && p50 > 0.0 {
                ((p50 / global_p50_latency_ms) - 1.0).max(0.0)
            } else {
                0.0
            };
            let drag_score = if cnt > 0 {
                ((err_rate * 100.0 * 1.4 + rel_excess * 100.0 * 0.8) * 10.0).round() / 10.0
            } else {
                0.0
            };
            FingerStat {
                code: (*code).to_string(),
                name: finger_name(code).to_string(),
                count: cnt,
                error_count: err,
                error_rate: err_rate,
                avg_latency_ms: lat.round(),
                p50_latency_ms: p50,
                drag_score,
            }
        })
        .collect();

    // Separate Shift combo breakdown
    let mut sc_stmt = conn
        .prepare(
            "SELECT shift_finger, COUNT(*),
                    SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END),
                    SUM(CASE WHEN possible_shift_miss = 1 THEN 1 ELSE 0 END)
             FROM keystrokes
             WHERE ts >= ?1 AND shift_finger IS NOT NULL
             GROUP BY shift_finger
             ORDER BY shift_finger ASC",
        )
        .map_err(|e| e.to_string())?;
    let sc_rows = sc_stmt
        .query_map(params![since], |r| {
            Ok(ShiftComboStat {
                shift_finger: r.get(0)?,
                count: r.get(1)?,
                error_count: r.get(2)?,
                possible_shift_miss_count: r.get(3)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let shift_combos: Vec<ShiftComboStat> = sc_rows.flatten().collect();

    // Bigram stats:
    // Fast path: aggregate stored bigrams directly in SQL (uses idx_keystrokes_ts_bigram).
    // Fallback path: ONLY if legacy pre-v0.3 rows exist with bigram IS NULL AND idx > 0,
    // stream those lines with an O(line_len) map cleared on every (session_id, line_id) transition.
    #[derive(Default)]
    struct BgAcc {
        count: i64,
        errors: i64,
        lat_sum: i64,
        lat_count: i64,
        same_finger: bool,
    }
    let mut bg_map: HashMap<String, BgAcc> = HashMap::new();

    {
        let mut sql_bg = conn
            .prepare(
                "SELECT bigram,
                        COUNT(*),
                        SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END),
                        SUM(CASE WHEN latency_ms > 0 AND latency_ms <= 5000 THEN latency_ms ELSE 0 END),
                        SUM(CASE WHEN latency_ms > 0 AND latency_ms <= 5000 THEN 1 ELSE 0 END),
                        MAX(same_finger)
                 FROM keystrokes
                 WHERE ts >= ?1 AND bigram IS NOT NULL
                 GROUP BY bigram",
            )
            .map_err(|e| e.to_string())?;
        let rows = sql_bg
            .query_map(params![since], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            })
            .map_err(|e| e.to_string())?;
        for (pair, count, errors, lat_sum, lat_count, same_f) in rows.flatten() {
            if pair.is_ascii() && pair.len() == 2 && !pair.contains(' ') {
                let acc = bg_map.entry(pair).or_default();
                acc.count += count;
                acc.errors += errors;
                acc.lat_sum += lat_sum;
                acc.lat_count += lat_count;
                acc.same_finger = acc.same_finger || same_f != 0;
            }
        }
    }

    let has_legacy_null_bigrams: i64 = conn
        .query_row(
            "SELECT EXISTS(
                 SELECT 1 FROM keystrokes
                 WHERE ts >= ?1 AND bigram IS NULL AND idx > 0
                 LIMIT 1
             )",
            params![since],
            |r| r.get(0),
        )
        .unwrap_or(0);

    if has_legacy_null_bigrams != 0 {
        let mut bg_stmt = conn
            .prepare(
                "SELECT k.session_id, k.line_id, k.idx, k.expected, k.finger, k.correct, k.latency_ms, k.bigram
                 FROM keystrokes k
                 WHERE k.ts >= ?1
                   AND EXISTS (
                       SELECT 1 FROM keystrokes k2
                       WHERE k2.session_id = k.session_id
                         AND k2.line_id = k.line_id
                         AND k2.ts >= ?1
                         AND k2.bigram IS NULL
                         AND k2.idx > 0
                   )
                 ORDER BY k.session_id ASC, k.line_id ASC, k.idx ASC, k.ts ASC",
            )
            .map_err(|e| e.to_string())?;
        let bg_rows = bg_stmt
            .query_map(params![since], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, Option<String>>(7)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        let mut cur_sess = String::new();
        let mut cur_line = String::new();
        let mut line_pos: HashMap<i64, (String, String)> = HashMap::new();

        for (sess, line, idx, exp, finger, correct, lat, stored_bg) in bg_rows.flatten() {
            if sess != cur_sess || line != cur_line {
                cur_sess = sess;
                cur_line = line;
                line_pos.clear();
            }

            if stored_bg.is_none() && idx > 0 && exp.is_ascii() && exp.len() == 1 {
                if let Some((pe, pf)) = line_pos.get(&(idx - 1)) {
                    if pe.is_ascii() && pe.len() == 1 && pe != " " && exp != " " {
                        let pair = format!("{}{}", pe, exp);
                        let same = *pf == finger;
                        let acc = bg_map.entry(pair).or_default();
                        acc.count += 1;
                        if correct == 0 {
                            acc.errors += 1;
                        }
                        if lat > 0 && lat <= 5000 {
                            acc.lat_sum += lat;
                            acc.lat_count += 1;
                        }
                        acc.same_finger = acc.same_finger || same;
                    }
                }
            }

            if exp.is_ascii() && exp.len() == 1 {
                line_pos.insert(idx, (exp, finger));
            }
        }
    }

    let mut bigrams: Vec<BigramStat> = bg_map
        .into_iter()
        .filter(|(_, a)| a.count >= 2 && (a.errors > 0 || a.lat_count > 0))
        .map(|(pair, a)| {
            let avg_lat = if a.lat_count > 0 {
                (a.lat_sum as f64 / a.lat_count as f64).round()
            } else {
                0.0
            };
            BigramStat {
                pair,
                count: a.count,
                error_count: a.errors,
                error_rate: a.errors as f64 / a.count as f64,
                avg_latency_ms: avg_lat,
                same_finger: a.same_finger,
            }
        })
        .collect();
    bigrams.sort_by(|a, b| {
        let sa = (a.error_rate * 2.0 + (a.avg_latency_ms / 400.0).min(1.5))
            * (1.0 + (a.error_count as f64).ln_1p())
            * if a.same_finger { 1.2 } else { 1.0 };
        let sb = (b.error_rate * 2.0 + (b.avg_latency_ms / 400.0).min(1.5))
            * (1.0 + (b.error_count as f64).ln_1p())
            * if b.same_finger { 1.2 } else { 1.0 };
        sb.partial_cmp(&sa).unwrap_or(std::cmp::Ordering::Equal)
    });
    bigrams.truncate(15);

    Ok(FingerKeyStats {
        keys,
        fingers,
        shift_combos,
        bigrams,
        global_p50_latency_ms,
        global_p90_latency_ms,
        consistency,
        iki_p50_ms: global_p50_latency_ms,
        iki_p90_ms: global_p90_latency_ms,
        confusion_pairs,
        key_confusions,
    })
}

pub fn get_wordbank_stats(db: &AppDb) -> Result<WordbankOverview, String> {
    let conn = db.lock_conn()?;
    let custom_names = load_custom_bank_names(&conn);

    let mut bank_map: HashMap<String, WordbankStat> = HashMap::new();
    for id in BANK_ORDER {
        bank_map.insert(
            id.to_string(),
            WordbankStat {
                bank_id: id.to_string(),
                bank_name: bank_display_name(id).to_string(),
                lines_count: 0,
                total_chars: 0,
                total_hanzi: 0,
                avg_cpm: 0.0,
                avg_wpm: 0.0,
                accuracy: 1.0,
                last_practiced_at: None,
            },
        );
    }

    {
        let mut stmt = conn
            .prepare(
                "SELECT bank_id, COUNT(*), SUM(char_count), SUM(hanzi_count),
                        SUM(duration_ms), SUM(corrected_count), MAX(ts)
                 FROM lines
                 GROUP BY bank_id",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, i64>(4)?,
                    r.get::<_, i64>(5)?,
                    r.get::<_, i64>(6)?,
                ))
            })
            .map_err(|e| e.to_string())?;

        for row in rows.flatten() {
            let (bid, lines_count, chars, hanzi, dur, corr, max_ts) = row;
            let cpm = if chars > 0 && dur >= 200 {
                ((chars as f64) * 60000.0 / (dur as f64) * 10.0).round() / 10.0
            } else {
                0.0
            };
            let name = resolve_bank_name(&bid, &custom_names);
            bank_map.insert(
                bid.clone(),
                WordbankStat {
                    bank_id: bid,
                    bank_name: name,
                    lines_count,
                    total_chars: chars,
                    total_hanzi: hanzi,
                    avg_cpm: cpm,
                    avg_wpm: (cpm / 5.0 * 10.0).round() / 10.0,
                    accuracy: if chars > 0 {
                        ((chars - corr).max(0) as f64) / (chars as f64)
                    } else {
                        1.0
                    },
                    last_practiced_at: Some(max_ts),
                },
            );
        }
    }

    let mut banks = Vec::with_capacity(bank_map.len());
    for id in BANK_ORDER {
        if let Some(st) = bank_map.remove(id) {
            banks.push(st);
        }
    }
    let mut extras: Vec<WordbankStat> = bank_map.into_values().collect();
    extras.sort_by_key(|a| std::cmp::Reverse(a.total_chars));
    banks.extend(extras);

    let mut m_stmt = conn
        .prepare(
            "SELECT expected, finger,
                    SUM(CASE WHEN correct = 0 THEN 1 ELSE 0 END) AS errs,
                    COUNT(*) AS cnt,
                    SUM(CASE WHEN possible_shift_miss = 1 THEN 1 ELSE 0 END)
             FROM keystrokes
             GROUP BY expected
             HAVING errs > 0
             ORDER BY errs DESC, CAST(errs AS REAL) / cnt DESC
             LIMIT 15",
        )
        .map_err(|e| e.to_string())?;
    let m_rows = m_stmt
        .query_map([], |r| {
            let err: i64 = r.get(2)?;
            let cnt: i64 = r.get(3)?;
            Ok(MissedCharStat {
                key: r.get(0)?,
                finger: r.get(1)?,
                error_count: err,
                total_count: cnt,
                error_rate: if cnt > 0 {
                    err as f64 / cnt as f64
                } else {
                    0.0
                },
                possible_shift_miss_count: r.get(4)?,
            })
        })
        .map_err(|e| e.to_string())?;
    let top_missed: Vec<MissedCharStat> = m_rows.flatten().collect();

    Ok(WordbankOverview { banks, top_missed })
}

fn query_sessions(
    db: &AppDb,
    limit: Option<u32>,
    offset: u32,
) -> Result<Vec<SessionSummaryRow>, String> {
    let conn = db.lock_conn()?;
    // Filter out legacy 0-keystroke 0-line ghost rows created without actual typing.
    let sql_base = "SELECT s.id, s.started_at, s.ended_at, s.duration_ms, s.bank_id, s.bank_name, s.language_id,
                    s.total_chars, s.total_keystrokes, s.error_count, s.corrected_count,
                    s.avg_cpm, s.avg_wpm, s.accuracy, s.keystroke_accuracy,
                    COALESCE(lc.cnt, 0) AS lines_count
             FROM sessions s
             LEFT JOIN (
                 SELECT session_id, COUNT(*) AS cnt
                 FROM lines
                 GROUP BY session_id
             ) lc ON lc.session_id = s.id
             WHERE s.total_keystrokes > 0 OR COALESCE(lc.cnt, 0) > 0
             ORDER BY s.started_at DESC";
    let sql = if limit.is_some() {
        format!("{} LIMIT ?1 OFFSET ?2", sql_base)
    } else {
        sql_base.to_string()
    };
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let map_row = |r: &rusqlite::Row<'_>| -> rusqlite::Result<SessionSummaryRow> {
        let bank_id: String = r.get(4)?;
        let raw_name: String = r.get(5)?;
        Ok(SessionSummaryRow {
            id: r.get(0)?,
            started_at: r.get(1)?,
            ended_at: r.get(2)?,
            duration_ms: r.get(3)?,
            bank_name: if raw_name.is_empty() {
                bank_display_name(&bank_id).to_string()
            } else {
                raw_name
            },
            bank_id,
            language_id: r.get(6)?,
            total_chars: r.get(7)?,
            total_keystrokes: r.get(8)?,
            error_count: r.get(9)?,
            corrected_count: r.get(10)?,
            avg_cpm: r.get(11)?,
            avg_wpm: r.get(12)?,
            accuracy: r.get(13)?,
            keystroke_accuracy: r.get(14)?,
            lines_count: r.get(15)?,
            consistency: None,
            iki_p50_ms: 0.0,
            iki_p90_ms: 0.0,
        })
    };
    let mut collected: Vec<SessionSummaryRow> = if let Some(lim) = limit {
        stmt.query_map(params![lim, offset], map_row)
            .map_err(|e| e.to_string())?
            .flatten()
            .collect()
    } else {
        stmt.query_map([], map_row)
            .map_err(|e| e.to_string())?
            .flatten()
            .collect()
    };

    // Single batched query to attach consistency & IKI P50/P90 per returned session.
    if !collected.is_empty() {
        let placeholders = collected
            .iter()
            .map(|_| "?")
            .collect::<Vec<_>>()
            .join(",");
        let ks_sql = format!(
            "SELECT session_id, ts, latency_ms FROM keystrokes WHERE session_id IN ({})",
            placeholders
        );
        if let Ok(mut ks_stmt) = conn.prepare(&ks_sql) {
            let params_vec: Vec<&dyn rusqlite::ToSql> = collected
                .iter()
                .map(|s| &s.id as &dyn rusqlite::ToSql)
                .collect();
            let mut per_sess: HashMap<String, Vec<(i64, i64)>> = HashMap::new();
            if let Ok(rows) = ks_stmt.query_map(params_vec.as_slice(), |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                ))
            }) {
                for (sid, ts, lat) in rows.flatten() {
                    per_sess.entry(sid).or_default().push((ts, lat));
                }
            }
            for s in &mut collected {
                if let Some(samples) = per_sess.get(&s.id) {
                    let (cons, p50, p90) = compute_session_consistency(samples);
                    s.consistency = cons;
                    s.iki_p50_ms = p50;
                    s.iki_p90_ms = p90;
                }
            }
        }
    }
    Ok(collected)
}

pub fn get_sessions(db: &AppDb, limit: u32, offset: u32) -> Result<Vec<SessionSummaryRow>, String> {
    query_sessions(db, Some(limit.min(200)), offset)
}

pub fn get_session_detail(db: &AppDb, session_id: &str) -> Result<Vec<LineDetailRow>, String> {
    let conn = db.lock_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT id, ts, prompt_text, target_text, char_count, hanzi_count,
                    total_keystrokes, corrected_count, error_count, duration_ms,
                    cpm, wpm, accuracy, keystroke_accuracy
             FROM lines
             WHERE session_id = ?1
             ORDER BY ts ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![session_id], |r| {
            let char_count: i64 = r.get(4)?;
            let corrected: i64 = r.get(7)?;
            Ok(LineDetailRow {
                id: r.get(0)?,
                ts: r.get(1)?,
                prompt_text: r.get(2)?,
                target_text: r.get(3)?,
                char_count,
                hanzi_count: r.get(5)?,
                total_keystrokes: r.get(6)?,
                first_try_correct: (char_count - corrected).max(0),
                corrected_count: corrected,
                error_count: r.get(8)?,
                duration_ms: r.get(9)?,
                cpm: r.get(10)?,
                wpm: r.get(11)?,
                accuracy: r.get(12)?,
                keystroke_accuracy: r.get(13)?,
            })
        })
        .map_err(|e| e.to_string())?;
    Ok(rows.flatten().collect())
}

fn csv_quote(val: &str) -> String {
    let sanitized = val.replace(['\r', '\n'], " ");
    let safe = match sanitized.as_bytes().first() {
        Some(b'=') | Some(b'+') | Some(b'-') | Some(b'@') | Some(b'\t') => {
            format!("'{}", sanitized)
        }
        _ => sanitized,
    };
    format!("\"{}\"", safe.replace('"', "\"\""))
}

pub fn export_data(db: &AppDb, format: &str) -> Result<String, String> {
    let sessions = query_sessions(db, None, 0)?;
    if format.eq_ignore_ascii_case("csv") {
        let mut out = String::from("id,started_at,bank_id,bank_name,duration_ms,total_chars,total_keystrokes,error_count,corrected_count,avg_cpm,avg_wpm,accuracy,keystroke_accuracy\n");
        for s in sessions {
            out.push_str(&format!(
                "{},{},{},{},{},{},{},{},{},{:.1},{:.1},{:.4},{:.4}\n",
                csv_quote(&s.id),
                s.started_at,
                csv_quote(&s.bank_id),
                csv_quote(&s.bank_name),
                s.duration_ms,
                s.total_chars,
                s.total_keystrokes,
                s.error_count,
                s.corrected_count,
                s.avg_cpm,
                s.avg_wpm,
                s.accuracy,
                s.keystroke_accuracy
            ));
        }
        Ok(out)
    } else {
        serde_json::to_string_pretty(&sessions).map_err(|e| e.to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_events_batch;

    #[test]
    fn streak_counts_consecutive_days_and_breaks_on_gap() {
        let today = NaiveDate::from_ymd_opt(2026, 12, 23).unwrap();
        let mut dates = HashSet::new();
        dates.insert("2026-12-23".into());
        dates.insert("2026-12-22".into());
        dates.insert("2026-12-21".into());
        dates.insert("2026-12-19".into());
        assert_eq!(compute_streak(&dates, today), 3);

        // Ending yesterday still counts
        dates.remove("2026-12-23");
        assert_eq!(compute_streak(&dates, today), 2);

        // Missing both today and yesterday resets to 0
        dates.remove("2026-12-22");
        assert_eq!(compute_streak(&dates, today), 0);
    }

    #[test]
    fn date_helpers_reject_corrupt_timestamps_and_handle_local_dates() {
        assert_eq!(date_string_from_ts(-1), None);
        assert_eq!(date_string_from_ts(i64::MAX), None);
        assert!(date_string_from_ts(1700000000000).is_some());

        let d = NaiveDate::from_ymd_opt(2026, 6, 15).unwrap();
        let start_ms = local_date_start_ms(d);
        assert!(start_ms > 1_700_000_000_000);
        assert_eq!(date_string_from_ts(start_ms).as_deref(), Some("2026-06-15"));
    }

    #[test]
    fn prescription_scales_proportionally_to_daily_goal_minutes() {
        for goal in [1, 2, 3, 5, 10, 15, 18, 30, 45, 60, 120] {
            let (s1, s2, s3) = scale_prescription_minutes(goal);
            assert_eq!(
                s1 + s2 + s3,
                goal,
                "goal {} scaled to ({},{},{})",
                goal,
                s1,
                s2,
                s3
            );
            if goal >= 3 {
                assert!(s1 >= 1 && s2 >= 1 && s3 >= 1);
            }
        }
        assert_eq!(scale_prescription_minutes(15), (3, 8, 4));
        assert_eq!(scale_prescription_minutes(18), (3, 10, 5));
    }

    #[test]
    fn settings_clamp_bounds_and_validate_theme() {
        let db = AppDb::open_memory().unwrap();
        let saved = save_settings(
            &db,
            &AppSettings {
                theme: "invalid-theme".to_string(),
                daily_goal_chars: 9_999_999,
                daily_goal_minutes: 9_999,
                autostart: true,
            },
        )
        .unwrap();
        assert_eq!(saved.theme, "system");
        assert_eq!(saved.daily_goal_chars, MAX_GOAL_CHARS);
        assert_eq!(saved.daily_goal_minutes, MAX_GOAL_MINUTES);
        assert!(saved.autostart);

        let loaded = get_settings(&db);
        assert_eq!(loaded, saved);
    }

    #[test]
    fn shift_attribution_keeps_base_finger_and_separates_shift_combo() {
        let db = AppDb::open_memory().unwrap();
        let now = Local::now().timestamp_millis();
        ingest_events_batch(
            &db,
            &[
                serde_json::json!({
                    "id": "k1", "ts": now, "sessionId": "s1", "epoch": 0, "type": "keystroke",
                    "bankId": "en-tech", "lineId": "l1", "idx": 0,
                    "expected": "S", "actual": "s", "correct": false, "wasCorrected": false,
                    "finger": "左2", "shiftFinger": "右5", "possibleShiftMiss": true, "latencyMs": 180
                }),
                serde_json::json!({
                    "id": "k2", "ts": now, "sessionId": "s1", "epoch": 0, "type": "keystroke",
                    "bankId": "en-tech", "lineId": "l1", "idx": 0,
                    "expected": "S", "actual": "S", "correct": true, "wasCorrected": true,
                    "finger": "左2", "shiftFinger": "右5", "possibleShiftMiss": false, "latencyMs": 140
                }),
            ],
        )
        .unwrap();

        let fk = get_finger_key_stats(&db, None).unwrap();
        let left2 = fk.fingers.iter().find(|f| f.code == "左2").unwrap();
        let right5 = fk.fingers.iter().find(|f| f.code == "右5").unwrap();
        assert_eq!(left2.count, 2);
        assert_eq!(left2.error_count, 1);
        assert_eq!(right5.count, 0); // NOT distorted by Shift uncertainty

        assert_eq!(fk.shift_combos.len(), 1);
        assert_eq!(fk.shift_combos[0].shift_finger, "右5");
        assert_eq!(fk.shift_combos[0].possible_shift_miss_count, 1);
    }

    #[test]
    fn overview_wordbanks_and_session_detail_aggregate_accurately() {
        let db = AppDb::open_memory().unwrap();
        let now = Local::now().timestamp_millis();
        ingest_events_batch(
            &db,
            &[
                serde_json::json!({
                    "id": "ss1", "ts": now - 5000, "sessionId": "s1", "epoch": 0, "type": "session_start",
                    "bankId": "zh-common", "bankName": "中文常用", "languageId": "c"
                }),
                serde_json::json!({
                    "id": "l1", "ts": now - 2000, "sessionId": "s1", "epoch": 0, "type": "line_complete",
                    "bankId": "zh-common", "promptText": "这只是一个测试。", "targetText": "zhezhishiyigeceshi.",
                    "charCount": 19, "hanziCount": 7, "totalKeystrokes": 21, "errorCount": 2,
                    "correctedCount": 1, "durationMs": 6000, "cpm": 190.0, "wpm": 38.0,
                    "accuracy": 18.0 / 19.0, "keystrokeAccuracy": 19.0 / 21.0
                }),
                serde_json::json!({
                    "id": "se1", "ts": now - 1000, "sessionId": "s1", "epoch": 0, "type": "session_end",
                    "durationMs": 6000, "totalChars": 19, "totalKeystrokes": 21, "errorCount": 2,
                    "correctedCount": 1, "avgCpm": 190.0, "avgWpm": 38.0,
                    "accuracy": 18.0 / 19.0, "keystrokeAccuracy": 19.0 / 21.0
                }),
            ],
        )
        .unwrap();

        let ov = get_overview(&db, 7).unwrap();
        assert_eq!(ov.today_keystrokes, 21);
        assert_eq!(ov.trend_series.last().unwrap().keystrokes, 21);
        assert_eq!(ov.streak_days, 1);
        assert!((ov.avg_cpm - 190.0).abs() < 0.1);
        assert_eq!(
            ov.prescription.iter().map(|s| s.minutes).sum::<i64>(),
            ov.daily_goal_minutes
        );

        let wb = get_wordbank_stats(&db).unwrap();
        assert_eq!(wb.banks.len(), 17);
        assert_eq!(wb.banks[0].bank_id, "num-pure");
        assert_eq!(wb.banks[0].bank_name, "纯数字");
        assert_eq!(wb.banks[1].bank_id, "sym-pure");
        assert_eq!(wb.banks[1].bank_name, "纯符号");
        let zh = wb.banks.iter().find(|b| b.bank_id == "zh-common").unwrap();
        assert_eq!(zh.total_chars, 19);
        assert_eq!(zh.total_hanzi, 7);

        let detail = get_session_detail(&db, "s1").unwrap();
        assert_eq!(detail.len(), 1);
        assert_eq!(detail[0].first_try_correct, 18);
        assert_eq!(detail[0].error_count, 2);
    }

    #[test]
    fn active_session_cpm_excludes_wrong_retries() {
        let db = AppDb::open_memory().unwrap();
        let now = Local::now().timestamp_millis();
        ingest_events_batch(
            &db,
            &[
                serde_json::json!({
                    "id": "ss-act", "ts": now - 4000, "sessionId": "s-act", "epoch": 0, "type": "session_start",
                    "bankId": "en-common", "bankName": "英文常用", "languageId": "c"
                }),
                serde_json::json!({
                    "id": "ka1", "ts": now - 3000, "sessionId": "s-act", "epoch": 0, "type": "keystroke",
                    "bankId": "en-common", "lineId": "la", "idx": 0,
                    "expected": "a", "actual": "x", "correct": false, "wasCorrected": false,
                    "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 500
                }),
                serde_json::json!({
                    "id": "ka2", "ts": now - 2500, "sessionId": "s-act", "epoch": 0, "type": "keystroke",
                    "bankId": "en-common", "lineId": "la", "idx": 0,
                    "expected": "a", "actual": "a", "correct": true, "wasCorrected": true,
                    "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 500
                }),
            ],
        )
        .unwrap();

        let ov = get_overview(&db, 7).unwrap();
        let act = ov.active_session.expect("expected active session");
        // 1 correct char in 1000ms => 60.0 CPM (NOT 2/1000 => 120.0 CPM)
        assert!((act.recent_cpm - 60.0).abs() < 0.1, "got {}", act.recent_cpm);
    }

    #[test]
    fn get_sessions_filters_ghost_rows_and_export_quotes_and_sanitizes_csv() {
        let db = AppDb::open_memory().unwrap();
        let mut batch = Vec::new();
        // Ghost 0-keystroke 0-line session must be excluded
        batch.push(serde_json::json!({
            "id": "ss-ghost",
            "ts": 1700000000000i64,
            "sessionId": "s-ghost",
            "epoch": 0,
            "type": "session_start",
            "bankId": "num-pure",
            "bankName": "纯数字",
            "languageId": "stealthtype-studio"
        }));
        for n in 0..210 {
            let sid = format!("s-exp-{}", n);
            let ts = 1700000001000i64 + n * 1000;
            batch.push(serde_json::json!({
                "id": format!("ss-exp-{}", n),
                "ts": ts,
                "sessionId": sid,
                "epoch": 0,
                "type": "session_start",
                "bankId": "custom",
                "bankName": if n == 0 { "=SUM(A1:A2)\nTest, \"Bank\"" } else { "Test, \"Bank\"" },
                "languageId": "c"
            }));
            batch.push(serde_json::json!({
                "id": format!("se-exp-{}", n),
                "ts": ts + 500,
                "sessionId": sid,
                "epoch": 0,
                "type": "session_end",
                "durationMs": 500,
                "totalChars": 5,
                "totalKeystrokes": 5,
                "errorCount": 0,
                "correctedCount": 0,
                "avgCpm": 600.0,
                "avgWpm": 120.0,
                "accuracy": 1.0,
                "keystrokeAccuracy": 1.0
            }));
        }
        ingest_events_batch(&db, &batch).unwrap();

        let page = get_sessions(&db, 50, 0).unwrap();
        assert_eq!(page.len(), 50);
        assert!(page.iter().all(|s| s.id != "s-ghost"));

        let csv = export_data(&db, "csv").unwrap();
        let data_rows = csv.lines().count() - 1;
        assert_eq!(data_rows, 210);
        assert!(csv.contains("\"Test, \"\"Bank\"\"\""));
        assert!(csv.contains("\"'=SUM(A1:A2) Test, \"\"Bank\"\"\""));
    }

    #[test]
    fn bigrams_sql_fast_path_and_legacy_fallback_both_work() {
        let db = AppDb::open_memory().unwrap();
        let now = Local::now().timestamp_millis();
        ingest_events_batch(
            &db,
            &[
                serde_json::json!({
                    "id": "ss-bg", "ts": now - 4000, "sessionId": "s-bg", "epoch": 0, "type": "session_start",
                    "bankId": "my-custom", "bankName": "我的自定义", "languageId": "c"
                }),
                // Legacy rows without stored bigram ("fr")
                serde_json::json!({
                    "id": "kb1", "ts": now - 3000, "sessionId": "s-bg", "epoch": 0, "type": "keystroke",
                    "bankId": "my-custom", "lineId": "l-bg", "idx": 0,
                    "expected": "f", "actual": "f", "correct": true, "wasCorrected": false,
                    "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 120
                }),
                serde_json::json!({
                    "id": "kb2", "ts": now - 2800, "sessionId": "s-bg", "epoch": 0, "type": "keystroke",
                    "bankId": "my-custom", "lineId": "l-bg", "idx": 1,
                    "expected": "r", "actual": "e", "correct": false, "wasCorrected": false,
                    "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 260
                }),
                serde_json::json!({
                    "id": "kb3", "ts": now - 2600, "sessionId": "s-bg", "epoch": 0, "type": "keystroke",
                    "bankId": "my-custom", "lineId": "l-bg", "idx": 1,
                    "expected": "r", "actual": "r", "correct": true, "wasCorrected": true,
                    "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false, "latencyMs": 210
                }),
                // Modern rows WITH stored bigram ("jk")
                serde_json::json!({
                    "id": "km1", "ts": now - 2500, "sessionId": "s-bg", "epoch": 0, "type": "keystroke",
                    "bankId": "my-custom", "lineId": "l-mod", "idx": 1,
                    "expected": "k", "actual": "l", "correct": false, "wasCorrected": false,
                    "finger": "右3", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 320, "bigram": "jk", "sameFinger": false
                }),
                serde_json::json!({
                    "id": "km2", "ts": now - 2400, "sessionId": "s-bg", "epoch": 0, "type": "keystroke",
                    "bankId": "my-custom", "lineId": "l-mod", "idx": 1,
                    "expected": "k", "actual": "k", "correct": true, "wasCorrected": true,
                    "finger": "右3", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 200, "bigram": "jk", "sameFinger": false
                }),
                serde_json::json!({
                    "id": "lb1", "ts": now - 2000, "sessionId": "s-bg", "epoch": 0, "type": "line_complete",
                    "bankId": "my-custom", "lineId": "l-bg", "promptText": "fr", "targetText": "fr",
                    "charCount": 2, "hanziCount": 0, "totalKeystrokes": 3, "errorCount": 1,
                    "correctedCount": 1, "durationMs": 600, "cpm": 200.0, "wpm": 40.0,
                    "accuracy": 0.5, "keystrokeAccuracy": 2.0 / 3.0, "avgErrorLagChars": 1.5
                }),
            ],
        )
        .unwrap();

        let fk = get_finger_key_stats(&db, None).unwrap();
        let fr = fk
            .bigrams
            .iter()
            .find(|b| b.pair == "fr")
            .expect("expected fallback bigram fr");
        assert!(fr.same_finger);
        assert_eq!(fr.error_count, 1);

        let jk = fk
            .bigrams
            .iter()
            .find(|b| b.pair == "jk")
            .expect("expected SQL bigram jk");
        assert!(!jk.same_finger);
        assert_eq!(jk.count, 2);
        assert_eq!(jk.error_count, 1);

        let ov = get_overview(&db, 7).unwrap();
        assert_eq!(ov.prescription.len(), 3);
        assert_eq!(
            ov.prescription[1].target_bank_id.as_deref(),
            Some("weak-drill")
        );
        assert_eq!(
            ov.prescription[2].target_bank_id.as_deref(),
            Some("my-custom")
        );
        assert!(ov.prescription[2].title.contains("我的自定义"));
        assert!((ov.avg_error_lag - 1.5).abs() < 0.01);

        let wb = get_wordbank_stats(&db).unwrap();
        let custom = wb.banks.iter().find(|b| b.bank_id == "my-custom").unwrap();
        assert_eq!(custom.bank_name, "我的自定义");
    }

    #[test]
    fn phase1_consistency_latency_percentiles_and_confusion_matrix() {
        assert_eq!(percentile_sorted(&[], 0.5), 0.0);
        assert_eq!(percentile_sorted(&[100.0, 200.0, 300.0], 0.5), 200.0);
        assert!((percentile_sorted(&[100.0, 200.0, 300.0, 400.0], 0.9) - 370.0).abs() < 0.01);

        let steady = compute_consistency_score(&[250.0, 250.0, 250.0, 250.0]).unwrap();
        let erratic = compute_consistency_score(&[100.0, 400.0, 120.0, 380.0]).unwrap();
        assert_eq!(steady, 100.0);
        assert!(erratic < 55.0, "expected erratic < 55, got {}", erratic);

        assert_eq!(classify_confusion("o", "p", false), "邻键误触");
        assert_eq!(classify_confusion("f", "j", false), "左右镜像");
        assert_eq!(classify_confusion("e", "d", false), "同指滑偏");
        assert_eq!(classify_confusion("$", "4", true), "漏按 Shift");

        let db = AppDb::open_memory().unwrap();
        let now = Local::now().timestamp_millis();
        crate::ingest::ingest_events_batch_with_source(
            &db,
            &[
                serde_json::json!({
                    "id": "ps1", "ts": now - 6000, "sessionId": "s-p1", "epoch": 0,
                    "type": "session_start", "bankId": "en-common", "bankName": "英文常用",
                    "languageId": "stealthtype-studio"
                }),
                serde_json::json!({
                    "id": "pk1", "ts": now - 5800, "sessionId": "s-p1", "epoch": 0,
                    "type": "keystroke", "bankId": "en-common", "lineId": "lp1", "idx": 0,
                    "expected": "o", "actual": "p", "correct": false, "wasCorrected": false,
                    "finger": "右4", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 260, "bigram": null, "sameFinger": false
                }),
                serde_json::json!({
                    "id": "pk2", "ts": now - 5500, "sessionId": "s-p1", "epoch": 0,
                    "type": "keystroke", "bankId": "en-common", "lineId": "lp1", "idx": 0,
                    "expected": "o", "actual": "p", "correct": false, "wasCorrected": false,
                    "finger": "右4", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 240, "bigram": null, "sameFinger": false
                }),
                serde_json::json!({
                    "id": "pk3", "ts": now - 5200, "sessionId": "s-p1", "epoch": 0,
                    "type": "keystroke", "bankId": "en-common", "lineId": "lp1", "idx": 0,
                    "expected": "o", "actual": "o", "correct": true, "wasCorrected": true,
                    "finger": "右4", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 140, "bigram": null, "sameFinger": false
                }),
                serde_json::json!({
                    "id": "pk4", "ts": now - 4000, "sessionId": "s-p1", "epoch": 0,
                    "type": "keystroke", "bankId": "en-common", "lineId": "lp1", "idx": 1,
                    "expected": "f", "actual": "f", "correct": true, "wasCorrected": false,
                    "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 120, "bigram": "of", "sameFinger": false
                }),
                serde_json::json!({
                    "id": "pl1", "ts": now - 3500, "sessionId": "s-p1", "epoch": 0,
                    "type": "line_complete", "bankId": "en-common", "lineId": "lp1",
                    "promptText": "of", "targetText": "of", "charCount": 2, "hanziCount": 0,
                    "totalKeystrokes": 4, "errorCount": 2, "correctedCount": 1,
                    "durationMs": 1800, "cpm": 66.7, "wpm": 13.3,
                    "accuracy": 0.5, "keystrokeAccuracy": 0.5, "avgErrorLagChars": 1.0
                }),
            ],
            false,
        )
        .unwrap();

        let fk = get_finger_key_stats(&db, None).unwrap();
        assert!(fk.global_p50_latency_ms > 0.0);
        assert_eq!(fk.confusion_pairs.len(), 1);
        assert_eq!(fk.confusion_pairs[0].expected, "o");
        assert_eq!(fk.confusion_pairs[0].actual, "p");
        assert_eq!(fk.confusion_pairs[0].count, 2);
        assert_eq!(fk.confusion_pairs[0].category, "邻键误触");
        assert!(fk.key_confusions.contains_key("o"));

        let sessions = get_sessions(&db, 10, 0).unwrap();
        assert_eq!(sessions.len(), 1);
        assert!(sessions[0].iki_p50_ms > 0.0);
    }
}
