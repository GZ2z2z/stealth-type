use crate::db::AppDb;
use chrono::{DateTime, Duration, Local, NaiveDate, TimeZone};
use rusqlite::{params, OptionalExtension};
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};

const ALL_FINGERS: [&str; 10] = [
    "左1", "左2", "左3", "左4", "左5", "右1", "右2", "右3", "右4", "右5",
];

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
pub struct OverviewStats {
    pub today_keystrokes: i64,
    pub today_duration_ms: i64,
    pub total_keystrokes: i64,
    pub avg_cpm: f64,
    pub avg_wpm: f64,
    pub accuracy: f64,
    pub streak_days: i64,
    pub daily_goal_chars: i64,
    pub daily_goal_minutes: i64,
    pub active_session: Option<ActiveSessionInfo>,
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
pub struct FingerKeyStats {
    pub keys: Vec<KeyStat>,
    pub fingers: Vec<FingerStat>,
    pub shift_combos: Vec<ShiftComboStat>,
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

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub daily_goal_chars: i64,
    pub daily_goal_minutes: i64,
    pub close_to_tray: bool,
    pub autostart: bool,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "system".to_string(),
            daily_goal_chars: 1500,
            daily_goal_minutes: 15,
            close_to_tray: true,
            autostart: false,
        }
    }
}

fn date_string_from_ts(ts_ms: i64) -> String {
    let secs = ts_ms / 1000;
    let nsecs = ((ts_ms % 1000).max(0) as u32) * 1_000_000;
    match DateTime::from_timestamp(secs, nsecs) {
        Some(utc) => utc.with_timezone(&Local).format("%Y-%m-%d").to_string(),
        None => Local::now().format("%Y-%m-%d").to_string(),
    }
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
    let theme = db
        .get_meta("theme")
        .ok()
        .flatten()
        .unwrap_or(defaults.theme);
    let daily_goal_chars = db
        .get_meta("daily_goal_chars")
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(defaults.daily_goal_chars);
    let daily_goal_minutes = db
        .get_meta("daily_goal_minutes")
        .ok()
        .flatten()
        .and_then(|v| v.parse().ok())
        .unwrap_or(defaults.daily_goal_minutes);
    let close_to_tray = db
        .get_meta("close_to_tray")
        .ok()
        .flatten()
        .map(|v| v != "false")
        .unwrap_or(defaults.close_to_tray);
    let autostart = db
        .get_meta("autostart")
        .ok()
        .flatten()
        .map(|v| v == "true")
        .unwrap_or(defaults.autostart);

    AppSettings {
        theme,
        daily_goal_chars: daily_goal_chars.max(100),
        daily_goal_minutes: daily_goal_minutes.max(1),
        close_to_tray,
        autostart,
    }
}

pub fn save_settings(db: &AppDb, settings: &AppSettings) -> Result<(), String> {
    db.set_meta("theme", &settings.theme).map_err(|e| e.to_string())?;
    db.set_meta("daily_goal_chars", &settings.daily_goal_chars.max(100).to_string())
        .map_err(|e| e.to_string())?;
    db.set_meta("daily_goal_minutes", &settings.daily_goal_minutes.max(1).to_string())
        .map_err(|e| e.to_string())?;
    db.set_meta("close_to_tray", if settings.close_to_tray { "true" } else { "false" })
        .map_err(|e| e.to_string())?;
    db.set_meta("autostart", if settings.autostart { "true" } else { "false" })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn day_start_ms(days_ago: i64) -> i64 {
    let today = Local::now().date_naive();
    let d = today - Duration::days(days_ago);
    let naive = d.and_hms_opt(0, 0, 0).unwrap();
    Local
        .from_local_datetime(&naive)
        .single()
        .map(|dt| dt.timestamp_millis())
        .unwrap_or(0)
}

pub fn get_overview(db: &AppDb, range_days: u32) -> Result<OverviewStats, String> {
    let settings = get_settings(db);
    let today = Local::now().date_naive();
    let today_str = today.format("%Y-%m-%d").to_string();
    let since_365 = day_start_ms(364);
    let now_ms = Local::now().timestamp_millis();

    let conn = db.conn.lock().expect("db mutex poisoned");

    // Aggregate per-day from completed lines (exact char counts, duration, accuracy)
    #[derive(Default)]
    struct DayAcc {
        chars: i64,
        duration_ms: i64,
        corrected: i64,
        keystrokes: i64,
    }
    let mut day_map: HashMap<String, DayAcc> = HashMap::new();

    let mut stmt = conn
        .prepare("SELECT ts, char_count, duration_ms, corrected_count, total_keystrokes FROM lines WHERE ts >= ?1")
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
        let ds = date_string_from_ts(row.0);
        let acc = day_map.entry(ds).or_default();
        acc.chars += row.1;
        acc.duration_ms += row.2;
        acc.corrected += row.3;
        acc.keystrokes += row.4;
    }

    // Also include keystrokes from in-progress / uncompleted lines for today's live count
    let mut k_stmt = conn
        .prepare("SELECT ts FROM keystrokes WHERE ts >= ?1")
        .map_err(|e| e.to_string())?;
    let k_rows = k_stmt
        .query_map(params![since_365], |r| r.get::<_, i64>(0))
        .map_err(|e| e.to_string())?;
    let mut day_ks_counts: HashMap<String, i64> = HashMap::new();
    for ts in k_rows.flatten() {
        let ds = date_string_from_ts(ts);
        *day_ks_counts.entry(ds).or_insert(0) += 1;
    }
    for (ds, cnt) in day_ks_counts {
        let acc = day_map.entry(ds).or_default();
        if cnt > acc.keystrokes {
            acc.keystrokes = cnt;
        }
    }

    let today_start = day_start_ms(0);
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

    // Distinct active dates across entire history for streak
    let mut all_dates: HashSet<String> = HashSet::new();
    let mut s_stmt = conn
        .prepare("SELECT started_at FROM sessions")
        .map_err(|e| e.to_string())?;
    let s_rows = s_stmt
        .query_map([], |r| r.get::<_, i64>(0))
        .map_err(|e| e.to_string())?;
    for ts in s_rows.flatten() {
        all_dates.insert(date_string_from_ts(ts));
    }
    for (k, v) in &day_map {
        if v.keystrokes > 0 || v.chars > 0 {
            all_dates.insert(k.clone());
        }
    }
    let streak_days = compute_streak(&all_dates, today);

    let today_acc = day_map.get(&today_str);
    let today_duration_ms = today_acc.map(|d| d.duration_ms).unwrap_or(0);
    let today_keystrokes = today_ks.max(today_acc.map(|d| d.chars).unwrap_or(0));

    // Overall range KPIs
    let range_n = range_days.clamp(1, 365) as i64;
    let mut range_chars = 0i64;
    let mut range_dur = 0i64;
    let mut range_corrected = 0i64;
    let mut trend_series = Vec::new();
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
            "SELECT k.session_id, k.bank_id, COALESCE(NULLIF(s.bank_name, ''), k.bank_id), MAX(k.ts), COUNT(*),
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

    // Filter out already-ended sessions accurately
    let active_session = active_session.filter(|info| {
        let ended: Option<i64> = conn
            .query_row(
                "SELECT ended_at FROM sessions WHERE id = ?1",
                params![info.session_id],
                |r| r.get(0),
            )
            .optional()
            .unwrap_or(None)
            .flatten();
        ended.is_none()
    });

    Ok(OverviewStats {
        today_keystrokes,
        today_duration_ms,
        total_keystrokes: total_ks,
        avg_cpm,
        avg_wpm,
        accuracy,
        streak_days,
        daily_goal_chars: settings.daily_goal_chars,
        daily_goal_minutes: settings.daily_goal_minutes,
        active_session,
        trend_series,
        heatmap365,
    })
}

pub fn get_finger_key_stats(db: &AppDb, range_days: Option<u32>) -> Result<FingerKeyStats, String> {
    let since = range_days.map(|d| day_start_ms((d.max(1) as i64) - 1)).unwrap_or(0);
    let conn = db.conn.lock().expect("db mutex poisoned");

    // Per-key stats aggregated by base lowercase/unshifted symbol or exact expected key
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
                error_rate: if count > 0 { err as f64 / count as f64 } else { 0.0 },
                first_try_rate: if count > 0 { first_try as f64 / count as f64 } else { 1.0 },
                avg_latency_ms: lat.unwrap_or(0.0).round(),
            })
        })
        .map_err(|e| e.to_string())?;
    let keys: Vec<KeyStat> = key_rows.flatten().collect();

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
            FingerStat {
                code: (*code).to_string(),
                name: finger_name(code).to_string(),
                count: cnt,
                error_count: err,
                error_rate: if cnt > 0 { err as f64 / cnt as f64 } else { 0.0 },
                avg_latency_ms: lat.round(),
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

    Ok(FingerKeyStats {
        keys,
        fingers,
        shift_combos,
    })
}

pub fn get_wordbank_stats(db: &AppDb) -> Result<WordbankOverview, String> {
    let conn = db.conn.lock().expect("db mutex poisoned");
    let builtin_order = [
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
        "weak-drill",
    ];

    let mut bank_map: HashMap<String, WordbankStat> = HashMap::new();
    for id in builtin_order {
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
        let name = bank_display_name(&bid).to_string();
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

    let mut banks = Vec::new();
    for id in builtin_order {
        if let Some(st) = bank_map.remove(id) {
            banks.push(st);
        }
    }
    let mut extras: Vec<WordbankStat> = bank_map.into_values().collect();
    extras.sort_by(|a, b| b.total_chars.cmp(&a.total_chars));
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
                error_rate: if cnt > 0 { err as f64 / cnt as f64 } else { 0.0 },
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
    let conn = db.conn.lock().expect("db mutex poisoned");
    let sql_base = "SELECT s.id, s.started_at, s.ended_at, s.duration_ms, s.bank_id, s.bank_name, s.language_id,
                    s.total_chars, s.total_keystrokes, s.error_count, s.corrected_count,
                    s.avg_cpm, s.avg_wpm, s.accuracy, s.keystroke_accuracy,
                    (SELECT COUNT(*) FROM lines l WHERE l.session_id = s.id)
             FROM sessions s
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
        })
    };
    let collected: Vec<SessionSummaryRow> = if let Some(lim) = limit {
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
    Ok(collected)
}

pub fn get_sessions(db: &AppDb, limit: u32, offset: u32) -> Result<Vec<SessionSummaryRow>, String> {
    query_sessions(db, Some(limit.min(200)), offset)
}

pub fn get_session_detail(db: &AppDb, session_id: &str) -> Result<Vec<LineDetailRow>, String> {
    let conn = db.conn.lock().expect("db mutex poisoned");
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
    format!("\"{}\"", val.replace('"', "\"\""))
}

pub fn export_data(db: &AppDb, format: &str) -> Result<String, String> {
    let sessions = query_sessions(db, None, 0)?;
    if format.eq_ignore_ascii_case("csv") {
        let mut out = String::from("id,started_at,bank_id,bank_name,duration_ms,total_chars,total_keystrokes,error_count,corrected_count,avg_cpm,avg_wpm,accuracy,keystroke_accuracy\n");
        for s in sessions {
            out.push_str(&format!(
                "{},{},{},{},{},{},{},{},{},{:.1},{:.1},{:.4},{:.4}\n",
                s.id,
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
        assert_eq!(ov.today_keystrokes, 19);
        assert_eq!(ov.streak_days, 1);
        assert!((ov.avg_cpm - 190.0).abs() < 0.1);

        let wb = get_wordbank_stats(&db).unwrap();
        assert_eq!(wb.banks.len(), 11);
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
    fn export_data_includes_more_than_200_sessions_and_quotes_csv() {
        let db = AppDb::open_memory().unwrap();
        let mut batch = Vec::new();
        for n in 0..210 {
            batch.push(serde_json::json!({
                "id": format!("ss-exp-{}", n),
                "ts": 1700000000000i64 + n * 1000,
                "sessionId": format!("s-exp-{}", n),
                "epoch": 0,
                "type": "session_start",
                "bankId": "custom",
                "bankName": "Test, \"Bank\"",
                "languageId": "c"
            }));
        }
        ingest_events_batch(&db, &batch).unwrap();

        let csv = export_data(&db, "csv").unwrap();
        let data_rows = csv.lines().count() - 1;
        assert_eq!(data_rows, 210);
        assert!(csv.contains("\"Test, \"\"Bank\"\"\""));
    }
}
