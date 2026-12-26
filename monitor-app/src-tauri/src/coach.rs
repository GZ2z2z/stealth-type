use crate::db::AppDb;
use crate::stats::percentile_sorted;
use chrono::Local;
use serde::Serialize;
use std::collections::HashMap;

const HALF_LIFE_DAYS: f64 = 14.0;
const MAX_SCAN_KEYS: usize = 30_000;

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AdaptiveCoachStage {
    pub id: String,
    pub label: String,
    pub bank_id: String,
    pub target_lines: usize,
    pub tip: String,
    pub reason: String,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ConfusionSummary {
    pub expected: String,
    pub actual: String,
    pub count: i64,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct AdaptiveCoachPlan {
    pub is_cold_start: bool,
    pub sampled_keystrokes: usize,
    pub global_p50_ms: f64,
    pub weak_fingers: Vec<String>,
    pub slow_keys: Vec<String>,
    pub top_confusion: Option<ConfusionSummary>,
    pub diagnosis_bullets: Vec<String>,
    pub stages: Vec<AdaptiveCoachStage>,
}

fn bank_for_finger(code: &str) -> (&'static str, &'static str) {
    match code {
        "右5" => ("pinky-symbols", "右小指 [] \\ / ' ; - ="),
        "左1" => ("left-shift", "左小指 Shift 与右侧大写/符号"),
        "左2" | "左3" | "左4" => ("right-shift", "右小指配合左手键位"),
        _ => ("num-ladder", "顶排数字伸指回弹"),
    }
}

pub fn build_adaptive_coach_plan(db: &AppDb) -> AdaptiveCoachPlan {
    let now_ms = Local::now().timestamp_millis();

    #[derive(Default)]
    struct DecayAcc {
        w_total: f64,
        w_err: f64,
        lats: Vec<f64>,
    }

    let mut finger_acc: HashMap<String, DecayAcc> = HashMap::new();
    let mut key_acc: HashMap<String, DecayAcc> = HashMap::new();
    let mut confusion_counts: HashMap<(String, String), i64> = HashMap::new();
    let mut global_lats: Vec<f64> = Vec::new();
    let mut sampled = 0usize;
    let mut bank_acc: HashMap<String, (f64, f64)> = HashMap::new(); // (chars, corrected)

    if let Ok(conn) = db.lock_conn() {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT ts, expected, actual, correct, finger, latency_ms
             FROM keystrokes
             ORDER BY ts DESC
             LIMIT ?1",
        ) {
            if let Ok(rows) = stmt.query_map([MAX_SCAN_KEYS as i64], |r| {
                Ok((
                    r.get::<_, i64>(0)?,
                    r.get::<_, String>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, i64>(3)?,
                    r.get::<_, String>(4)?,
                    r.get::<_, i64>(5)?,
                ))
            }) {
                for (ts, exp, act, correct, finger, lat) in rows.flatten() {
                    if exp.is_empty() {
                        continue;
                    }
                    sampled += 1;
                    let age_days = ((now_ms - ts).max(0) as f64) / 86_400_000.0;
                    let w = 0.5_f64.powf(age_days / HALF_LIFE_DAYS);

                    let fa = finger_acc.entry(finger).or_default();
                    fa.w_total += w;
                    if correct == 0 {
                        fa.w_err += w;
                    }

                    let ka = key_acc.entry(exp.clone()).or_default();
                    ka.w_total += w;
                    if correct == 0 {
                        ka.w_err += w;
                    }

                    if lat > 0 && lat <= 2000 {
                        let lf = lat as f64;
                        global_lats.push(lf);
                        fa.lats.push(lf);
                        ka.lats.push(lf);
                    }

                    if correct == 0 && !act.is_empty() && exp != act {
                        *confusion_counts.entry((exp, act)).or_insert(0) += 1;
                    }
                }
            }
        }

        if let Ok(mut l_stmt) = conn.prepare(
            "SELECT bank_id, SUM(char_count), SUM(corrected_count)
             FROM lines
             WHERE char_count > 0
             GROUP BY bank_id",
        ) {
            if let Ok(rows) = l_stmt.query_map([], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)? as f64,
                    r.get::<_, i64>(2)? as f64,
                ))
            }) {
                for (bid, ch, corr) in rows.flatten() {
                    bank_acc.insert(bid, (ch, corr));
                }
            }
        }
    }

    if sampled < 120 {
        return AdaptiveCoachPlan {
            is_cold_start: true,
            sampled_keystrokes: sampled,
            global_p50_ms: 0.0,
            weak_fingers: vec!["右5".to_string(), "左1".to_string()],
            slow_keys: Vec::new(),
            top_confusion: None,
            diagnosis_bullets: vec![
                "历史击键样本不足 120 次，先用冷启动探针建立你的个人指法画像".to_string(),
                "完成 3 阶段后将自动生成包含时间衰减权重的专属弱项处方".to_string(),
            ],
            stages: vec![
                AdaptiveCoachStage {
                    id: "probe-en".to_string(),
                    label: "热身 · 英文高频".to_string(),
                    bank_id: "en-top-200".to_string(),
                    target_lines: 2,
                    tip: "保持轻松节奏，先建立英文字母基准延迟".to_string(),
                    reason: "冷启动基准采集".to_string(),
                },
                AdaptiveCoachStage {
                    id: "probe-zh".to_string(),
                    label: "探针 · 中文高频".to_string(),
                    bank_id: "zh-words-5k".to_string(),
                    target_lines: 2,
                    tip: "切换英文输入法直敲拼音，无需选词".to_string(),
                    reason: "冷启动拼音采集".to_string(),
                },
                AdaptiveCoachStage {
                    id: "probe-full".to_string(),
                    label: "全面摸底测试".to_string(),
                    bank_id: "full-benchmark".to_string(),
                    target_lines: 4,
                    tip: "跨全库抽样摸底，快速识别弱指与易混键位".to_string(),
                    reason: "生成初始五维画像".to_string(),
                },
            ],
        };
    }

    global_lats.sort_by(|a, b| a.partial_cmp(b).unwrap_or(std::cmp::Ordering::Equal));
    let global_p50_ms = percentile_sorted(&global_lats, 0.5).round();

    let mut scored_fingers: Vec<(String, f64, f64)> = finger_acc
        .into_iter()
        .filter(|(_, a)| a.w_total >= 4.0)
        .map(|(code, mut a)| {
            a.lats
                .sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
            let p50 = percentile_sorted(&a.lats, 0.5);
            let err_rate = (a.w_err + 0.5) / (a.w_total + 5.0);
            let excess = if global_p50_ms > 0.0 && p50 > 0.0 {
                ((p50 / global_p50_ms) - 1.0).max(0.0)
            } else {
                0.0
            };
            (code, err_rate * 2.0 + excess * 0.9, p50)
        })
        .collect();
    scored_fingers.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let weak_fingers: Vec<String> = scored_fingers.iter().take(2).map(|(c, _, _)| c.clone()).collect();

    let mut slow_keys_scored: Vec<(String, f64, f64)> = key_acc
        .into_iter()
        .filter(|(_, a)| a.lats.len() >= 5 && global_p50_ms > 0.0)
        .map(|(k, mut a)| {
            a.lats
                .sort_by(|x, y| x.partial_cmp(y).unwrap_or(std::cmp::Ordering::Equal));
            let p50 = percentile_sorted(&a.lats, 0.5);
            let ratio = p50 / global_p50_ms;
            let err_score = (a.w_err + 0.3) / (a.w_total + 4.0);
            (k, (ratio - 1.0).max(0.0) + err_score * 1.5, p50)
        })
        .filter(|(_, sc, p50)| *sc > 0.25 && *p50 > global_p50_ms * 1.15)
        .collect();
    slow_keys_scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let slow_keys: Vec<String> = slow_keys_scored.iter().take(5).map(|(k, _, _)| k.clone()).collect();

    let top_confusion = confusion_counts
        .into_iter()
        .max_by_key(|(_, cnt)| *cnt)
        .filter(|(_, cnt)| *cnt >= 2)
        .map(|((expected, actual), count)| ConfusionSummary {
            expected,
            actual,
            count,
        });

    let weakest_bank = bank_acc
        .into_iter()
        .filter(|(bid, (ch, _))| *ch >= 40.0 && bid != "weak-drill")
        .map(|(bid, (ch, corr))| (bid, ((ch - corr).max(0.0)) / ch))
        .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));

    let mut diagnosis_bullets = Vec::new();
    if let Some((ref wf, _, p50)) = scored_fingers.first() {
        diagnosis_bullets.push(format!(
            "最需关照手指：{}（中位延迟 {} ms，基线 {} ms）",
            wf,
            p50.round(),
            global_p50_ms.round()
        ));
    }
    if let Some(ref c) = top_confusion {
        diagnosis_bullets.push(format!(
            "最高频易混键位：「{} → {}」近期误触 {} 次",
            c.expected, c.actual, c.count
        ));
    }
    if !slow_keys.is_empty() {
        let shown: Vec<String> = slow_keys
            .iter()
            .take(4)
            .map(|k| if k == " " { "␣".to_string() } else { k.clone() })
            .collect();
        diagnosis_bullets.push(format!("相对最慢按键：{}", shown.join(" / ")));
    }

    let (warmup_bank, warmup_desc) = weak_fingers
        .first()
        .map(|f| bank_for_finger(f))
        .unwrap_or(("en-ngrams", "高频肌肉记忆组合"));

    let (consol_bank, consol_label, consol_reason) = if let Some((bid, acc)) = weakest_bank {
        (
            bid,
            "实战迁移巩固".to_string(),
            format!("该场景近期一次准确率 {:.1}%，强化实战切换", acc * 100.0),
        )
    } else {
        (
            "mixed-all".to_string(),
            "实战 · 中英混排".to_string(),
            "巩固中英数与标点自然切换".to_string(),
        )
    };

    let stage2_tip = if let Some(ref c) = top_confusion {
        format!(
            "重点纠正「{} → {}」误触与慢连击，稳准后再提速",
            c.expected, c.actual
        )
    } else {
        "自动聚集时间衰减后最薄弱的词、单键与二连键".to_string()
    };

    let stages = vec![
        AdaptiveCoachStage {
            id: "adaptive-warmup".to_string(),
            label: "热身 · 弱指激活".to_string(),
            bank_id: warmup_bank.to_string(),
            target_lines: 2,
            tip: format!("先唤醒 {}", warmup_desc),
            reason: "基于近 14 天半衰期弱指得分".to_string(),
        },
        AdaptiveCoachStage {
            id: "adaptive-blast".to_string(),
            label: "靶向弱项爆破".to_string(),
            bank_id: "weak-drill".to_string(),
            target_lines: 5,
            tip: stage2_tip,
            reason: "五维综合打分 + SRS 毕业追踪".to_string(),
        },
        AdaptiveCoachStage {
            id: "adaptive-transfer".to_string(),
            label: consol_label,
            bank_id: consol_bank,
            target_lines: 3,
            tip: "放稳节奏，把刚矫正的肌肉记忆迁入真实语境".to_string(),
            reason: consol_reason,
        },
    ];

    AdaptiveCoachPlan {
        is_cold_start: false,
        sampled_keystrokes: sampled,
        global_p50_ms,
        weak_fingers,
        slow_keys,
        top_confusion,
        diagnosis_bullets,
        stages,
    }
}
