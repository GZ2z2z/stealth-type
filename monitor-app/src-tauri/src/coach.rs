use crate::db::AppDb;
use crate::stats::empirical_bayes_rate;
use chrono::Local;
use serde::Serialize;
use std::collections::HashMap;

const HALF_LIFE_DAYS: f64 = 14.0;
const MAX_SCAN_KEYS: usize = 30_000;
const MIN_CLEAN_IKI_MS: i64 = 15;
const MAX_CLEAN_IKI_MS: i64 = 2_000;
const EB_ALPHA: f64 = 8.0;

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
    #[serde(default)]
    pub weighted_count: f64,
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

fn decay_weight(now_ms: i64, ts_ms: i64) -> f64 {
    let age_days = ((now_ms - ts_ms).max(0) as f64) / 86_400_000.0;
    0.5_f64.powf(age_days / HALF_LIFE_DAYS)
}

/// Kish effective sample size: (sum w)^2 / sum(w^2).
fn effective_sample_size(w_sum: f64, w_sq_sum: f64) -> f64 {
    if w_sq_sum <= 0.0 || !w_sum.is_finite() || !w_sq_sum.is_finite() {
        0.0
    } else {
        (w_sum * w_sum) / w_sq_sum
    }
}

fn weighted_percentile(samples: &mut [(f64, f64)], p: f64) -> f64 {
    if samples.is_empty() {
        return 0.0;
    }
    samples.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));
    let total_w: f64 = samples.iter().map(|(_, w)| (*w).max(0.0)).sum();
    if total_w <= 0.0 {
        return 0.0;
    }
    let target = p.clamp(0.0, 1.0) * total_w;
    let mut acc = 0.0;
    for &(val, w) in samples.iter() {
        acc += w.max(0.0);
        if acc >= target {
            return val;
        }
    }
    samples.last().map(|&(v, _)| v).unwrap_or(0.0)
}

fn is_digit_key(k: &str) -> bool {
    k.len() == 1 && k.bytes().all(|b| b.is_ascii_digit())
}

fn is_symbol_key(k: &str) -> bool {
    k.len() == 1 && k.bytes().all(|b| b.is_ascii_punctuation())
}

fn is_safe_confusion_pair(expected: &str, actual: &str) -> bool {
    if expected.is_empty() || actual.is_empty() || expected == actual {
        return false;
    }
    let safe_tok = |s: &str| {
        s.chars().count() == 1
            && !s.contains(':')
            && !s.chars().any(|c| c.is_control() || c.is_whitespace())
    };
    safe_tok(expected) && safe_tok(actual)
}

#[derive(Default)]
struct FingerCulprit {
    w_err: f64,
    w_shift_miss: f64,
    w_digit_err: f64,
    w_symbol_err: f64,
}

fn bank_for_finger(code: &str, culprit: Option<&FingerCulprit>) -> (&'static str, &'static str) {
    if let Some(c) = culprit {
        if c.w_err > 0.0 {
            if c.w_shift_miss >= c.w_err * 0.35 {
                return match code {
                    "左1" | "左2" | "左3" | "左4" => ("right-shift", "右小指 Shift 协同左手大写/符号"),
                    "右2" | "右3" | "右4" | "右5" => ("left-shift", "左小指 Shift 协同右手大写/符号"),
                    _ => ("right-shift", "Shift 组合键协同与回弹"),
                };
            }
            if c.w_digit_err >= c.w_err * 0.35 {
                return ("num-ladder", "顶排数字伸指回弹");
            }
            if c.w_symbol_err >= c.w_err * 0.45 && code == "左1" {
                return ("en-dev-vocab", "左小指编程符号与命名风格切换");
            }
        }
    }

    match code {
        "右5" => ("pinky-symbols", "右小指 [] \\ / ' ; - ="),
        "左1" => ("en-top-1k", "左小指高频 q / a / z 击键"),
        "左2" => ("en-double", "左无名指 w / s / x 与双字母连击"),
        "右4" => ("zh-words-5k", "右无名指 o / l / . 韵母与高频词"),
        "左3" => ("en-top-1k", "左中指 e / d / c 高频词"),
        "右3" => ("zh-pinyin-contrast", "右中指 i / k / , 易混声韵母"),
        "左4" => ("en-ngrams", "左手食指高频肌肉记忆组合"),
        "右2" => ("en-top-5k", "右手食指高频词宽视野连击"),
        "左5" | "右1" => ("en-quotes", "拇指空格节奏与真实句式"),
        _ => ("en-ngrams", "高频肌肉记忆组合"),
    }
}

pub fn build_adaptive_coach_plan(db: &AppDb) -> AdaptiveCoachPlan {
    build_adaptive_coach_plan_at(db, Local::now().timestamp_millis())
}

fn build_adaptive_coach_plan_at(db: &AppDb, now_ms: i64) -> AdaptiveCoachPlan {
    #[derive(Default)]
    struct DecayAcc {
        w_total: f64,
        w_sq_sum: f64,
        w_err: f64,
        w_lat_sum: f64,
        w_lat_cnt: f64,
        weighted_lats: Vec<(f64, f64)>,
    }

    #[derive(Default)]
    struct ConfusionAcc {
        raw_count: i64,
        w_count: f64,
        w_shift_miss: f64,
    }

    #[derive(Default)]
    struct BankDecayAcc {
        lines_count: i64,
        w_chars: f64,
        w_corr: f64,
    }

    let mut finger_acc: HashMap<String, DecayAcc> = HashMap::new();
    let mut finger_culprit: HashMap<String, FingerCulprit> = HashMap::new();
    let mut key_acc: HashMap<String, DecayAcc> = HashMap::new();
    let mut confusion_counts: HashMap<(String, String), ConfusionAcc> = HashMap::new();
    let mut global_lats: Vec<(f64, f64)> = Vec::new();
    let mut global_w_total = 0.0_f64;
    let mut global_w_err = 0.0_f64;
    let mut sampled = 0usize;
    let mut bank_acc: HashMap<String, BankDecayAcc> = HashMap::new();
    let mut total_line_w_chars = 0.0_f64;
    let mut total_line_w_corr = 0.0_f64;

    if let Ok(conn) = db.lock_conn() {
        if let Ok(mut stmt) = conn.prepare(
            "SELECT ts, expected, actual, correct, was_corrected, finger, possible_shift_miss, latency_ms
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
                    r.get::<_, i64>(4)?,
                    r.get::<_, String>(5)?,
                    r.get::<_, i64>(6)?,
                    r.get::<_, i64>(7)?,
                ))
            }) {
                for (ts, exp, act, correct, was_corrected, finger, shift_miss, lat) in rows.flatten()
                {
                    if exp.is_empty() {
                        continue;
                    }
                    sampled += 1;
                    let w = decay_weight(now_ms, ts);
                    global_w_total += w;

                    let fa = finger_acc.entry(finger.clone()).or_default();
                    fa.w_total += w;
                    fa.w_sq_sum += w * w;
                    let ka = key_acc.entry(exp.clone()).or_default();
                    ka.w_total += w;
                    ka.w_sq_sum += w * w;

                    if correct == 0 {
                        global_w_err += w;
                        fa.w_err += w;
                        ka.w_err += w;
                        let cul = finger_culprit.entry(finger).or_default();
                        cul.w_err += w;
                        if shift_miss != 0 {
                            cul.w_shift_miss += w;
                        }
                        if is_digit_key(&exp) {
                            cul.w_digit_err += w;
                        }
                        if is_symbol_key(&exp) {
                            cul.w_symbol_err += w;
                        }
                    }

                    // Weighted latency ONLY on clean correct keystrokes (15..=2000ms)
                    if correct == 1
                        && was_corrected == 0
                        && (MIN_CLEAN_IKI_MS..=MAX_CLEAN_IKI_MS).contains(&lat)
                    {
                        let lf = lat as f64;
                        global_lats.push((lf, w));
                        fa.w_lat_sum += lf * w;
                        fa.w_lat_cnt += w;
                        fa.weighted_lats.push((lf, w));
                        ka.w_lat_sum += lf * w;
                        ka.w_lat_cnt += w;
                        ka.weighted_lats.push((lf, w));
                    }

                    if correct == 0 && !act.is_empty() && exp != act {
                        let c = confusion_counts.entry((exp, act)).or_default();
                        c.raw_count += 1;
                        c.w_count += w;
                        if shift_miss != 0 {
                            c.w_shift_miss += w;
                        }
                    }
                }
            }
        }

        let cutoff_180d = now_ms - 180 * 86_400_000;
        if let Ok(mut l_stmt) = conn.prepare(
            "SELECT bank_id, ts, char_count, corrected_count
             FROM lines
             WHERE char_count > 0 AND ts >= ?1",
        ) {
            if let Ok(rows) = l_stmt.query_map([cutoff_180d], |r| {
                Ok((
                    r.get::<_, String>(0)?,
                    r.get::<_, i64>(1)?,
                    r.get::<_, i64>(2)?,
                    r.get::<_, i64>(3)?,
                ))
            }) {
                for (bid, ts, ch, corr) in rows.flatten() {
                    let w = decay_weight(now_ms, ts);
                    let ch_f = ch.max(0) as f64;
                    let corr_f = corr.clamp(0, ch.max(0)) as f64;
                    total_line_w_chars += w * ch_f;
                    total_line_w_corr += w * corr_f;
                    let b = bank_acc.entry(bid).or_default();
                    b.lines_count += 1;
                    b.w_chars += w * ch_f;
                    b.w_corr += w * corr_f;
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

    let key_p0 = if global_w_total > 0.0 {
        (global_w_err / global_w_total).clamp(0.01, 0.25)
    } else {
        0.04
    };
    let bank_p0 = if total_line_w_chars > 0.0 {
        (total_line_w_corr / total_line_w_chars).clamp(0.01, 0.25)
    } else {
        0.04
    };

    let global_p50_ms = weighted_percentile(&mut global_lats, 0.5).round();

    let mut scored_fingers: Vec<(String, f64, f64, f64, f64)> = finger_acc
        .into_iter()
        .filter(|(_, a)| {
            a.w_total >= 4.0 && effective_sample_size(a.w_total, a.w_sq_sum) >= 15.0
        })
        .map(|(code, mut a)| {
            let p50 = weighted_percentile(&mut a.weighted_lats, 0.5);
            let w_mean = if a.w_lat_cnt > 0.0 {
                a.w_lat_sum / a.w_lat_cnt
            } else {
                p50
            };
            let lat_ref = if p50 > 0.0 { p50 } else { w_mean };
            let eb_err_rate = empirical_bayes_rate(a.w_err, a.w_total, key_p0, EB_ALPHA);
            let rel_p50 = if global_p50_ms > 0.0 && lat_ref > 0.0 {
                lat_ref / global_p50_ms
            } else {
                1.0
            };
            let excess = (rel_p50 - 1.0).max(0.0);
            (code, eb_err_rate * 2.0 + excess * 0.9, lat_ref, eb_err_rate, rel_p50)
        })
        .filter(|(_, _, _, eb_err_rate, rel_p50)| {
            *eb_err_rate > key_p0 + 0.025 || *rel_p50 > 1.15
        })
        .collect();
    scored_fingers.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let weak_fingers: Vec<String> = scored_fingers
        .iter()
        .take(2)
        .map(|(c, _, _, _, _)| c.clone())
        .collect();

    let mut slow_keys_scored: Vec<(String, f64, f64)> = key_acc
        .into_iter()
        .filter(|(_, a)| {
            effective_sample_size(a.w_total, a.w_sq_sum) >= 15.0
                && a.w_lat_cnt >= 1.5
                && global_p50_ms > 0.0
        })
        .map(|(k, mut a)| {
            let p50 = weighted_percentile(&mut a.weighted_lats, 0.5);
            let rel_p50 = p50 / global_p50_ms;
            let eb_err_rate = empirical_bayes_rate(a.w_err, a.w_total, key_p0, EB_ALPHA);
            (k, (rel_p50 - 1.0).max(0.0) + eb_err_rate * 1.5, p50, eb_err_rate, rel_p50)
        })
        .filter(|(_, _, _, eb_err_rate, rel_p50)| {
            *eb_err_rate > key_p0 + 0.025 || *rel_p50 > 1.15
        })
        .map(|(k, sc, p50, _, _)| (k, sc, p50))
        .collect();
    slow_keys_scored.sort_by(|a, b| b.1.partial_cmp(&a.1).unwrap_or(std::cmp::Ordering::Equal));
    let slow_keys: Vec<String> = slow_keys_scored
        .iter()
        .take(5)
        .map(|(k, _, _)| k.clone())
        .collect();

    let top_confusion_raw = confusion_counts
        .into_iter()
        .filter(|(_, acc)| acc.raw_count >= 2 && acc.w_count >= 0.8)
        .max_by(|a, b| {
            a.1.w_count
                .partial_cmp(&b.1.w_count)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.1.raw_count.cmp(&b.1.raw_count))
        });

    let top_confusion_is_shift_miss = top_confusion_raw
        .as_ref()
        .map(|(_, acc)| acc.w_shift_miss * 2.0 >= acc.w_count)
        .unwrap_or(false);

    let top_confusion = top_confusion_raw.map(|((expected, actual), acc)| ConfusionSummary {
        expected,
        actual,
        count: acc.raw_count,
        weighted_count: (acc.w_count * 100.0).round() / 100.0,
    });

    if weak_fingers.is_empty() && slow_keys.is_empty() && top_confusion.is_none() {
        return AdaptiveCoachPlan {
            is_cold_start: false,
            sampled_keystrokes: sampled,
            global_p50_ms,
            weak_fingers: Vec::new(),
            slow_keys: Vec::new(),
            top_confusion: None,
            diagnosis_bullets: vec![
                "当前各指节奏均衡，暂无显著弱项 · 建议常规巩固或拓展新词库".to_string(),
            ],
            stages: vec![
                AdaptiveCoachStage {
                    id: "balanced-en".to_string(),
                    label: "巩固 · 英文高频".to_string(),
                    bank_id: "en-top-1k".to_string(),
                    target_lines: 3,
                    tip: "保持当前均衡节奏，稳步巩固高频英文词流".to_string(),
                    reason: "暂无显著弱项，常规速度维护".to_string(),
                },
                AdaptiveCoachStage {
                    id: "balanced-zh".to_string(),
                    label: "拓展 · 中文高频".to_string(),
                    bank_id: "zh-words-5k".to_string(),
                    target_lines: 3,
                    tip: "平稳推进常用拼音词组，保持节奏均匀".to_string(),
                    reason: "拓展中文词库覆盖".to_string(),
                },
                AdaptiveCoachStage {
                    id: "balanced-mixed".to_string(),
                    label: "实战 · 中英混排".to_string(),
                    bank_id: "mixed-all".to_string(),
                    target_lines: 3,
                    tip: "巩固中英数与标点自然切换".to_string(),
                    reason: "综合场景迁移巩固".to_string(),
                },
            ],
        };
    }

    let weakest_bank = bank_acc
        .into_iter()
        .filter(|(bid, b)| {
            b.lines_count >= 3
                && b.w_chars >= 20.0
                && bid != "weak-drill"
                && !bid.starts_with("confusion-")
                && !bid.starts_with("confusion:")
        })
        .max_by(|a, b| {
            let ea = empirical_bayes_rate(a.1.w_corr, a.1.w_chars, bank_p0, EB_ALPHA);
            let eb = empirical_bayes_rate(b.1.w_corr, b.1.w_chars, bank_p0, EB_ALPHA);
            ea.partial_cmp(&eb).unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(bid, b)| (bid, ((b.w_chars - b.w_corr).max(0.0)) / b.w_chars));

    let mut diagnosis_bullets = Vec::new();
    if let Some((ref wf, _, p50, eb_err, rel_p50)) = scored_fingers.first() {
        let is_err = *eb_err > key_p0 + 0.025;
        let is_slow = *rel_p50 > 1.15;
        let trait_label = match (is_err, is_slow) {
            (true, true) => "偏慢且易错",
            (false, true) => "偏慢",
            _ => "易错",
        };
        diagnosis_bullets.push(format!(
            "标准指法中「{}」负责的键位{}（衰减加权 P50 {} ms，基线 {} ms，平滑错率 {:.1}%）",
            wf,
            trait_label,
            p50.round(),
            global_p50_ms.round(),
            eb_err * 100.0
        ));
    }
    if let Some(ref c) = top_confusion {
        diagnosis_bullets.push(format!(
            "最高频易混键位：「{} → {}」近期误触 {} 次（加权 {:.1}）",
            c.expected, c.actual, c.count, c.weighted_count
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
        .map(|f| bank_for_finger(f, finger_culprit.get(f)))
        .unwrap_or(("en-ngrams", "高频肌肉记忆组合"));

    let (consol_bank, consol_label, consol_reason) = if let Some((bid, acc)) = weakest_bank {
        (
            bid,
            "实战迁移巩固".to_string(),
            format!("该场景 14 天衰减一次准确率 {:.1}%，强化实战切换", acc * 100.0),
        )
    } else {
        (
            "mixed-all".to_string(),
            "实战 · 中英混排".to_string(),
            "巩固中英数与标点自然切换".to_string(),
        )
    };

    let warmup_label = if weak_fingers.is_empty() {
        "热身 · 节奏激活"
    } else {
        "热身 · 弱指激活"
    };
    let mut stages = vec![AdaptiveCoachStage {
        id: "adaptive-warmup".to_string(),
        label: warmup_label.to_string(),
        bank_id: warmup_bank.to_string(),
        target_lines: 2,
        tip: format!("先唤醒 {}", warmup_desc),
        reason: "基于近 14 天半衰期弱指得分与实际错键类型".to_string(),
    }];

    if let Some(ref c) = top_confusion {
        if !top_confusion_is_shift_miss && is_safe_confusion_pair(&c.expected, &c.actual) {
            stages.push(AdaptiveCoachStage {
                id: "adaptive-confusion".to_string(),
                label: format!("易混纠正 · {} ↔ {}", c.expected, c.actual),
                bank_id: format!("confusion:{}:{}", c.expected, c.actual),
                target_lines: 3,
                tip: format!("放慢节奏区分「{}」与「{}」落指轨迹", c.expected, c.actual),
                reason: format!("近 14 天衰减加权误触 {:.1} 次", c.weighted_count),
            });
        }
    }

    let stage_blast_tip = if let Some(ref c) = top_confusion {
        format!(
            "重点纠正「{} → {}」误触与慢连击，稳准后再提速",
            c.expected, c.actual
        )
    } else {
        "自动聚集时间衰减后最薄弱的词、单键与二连键".to_string()
    };

    stages.push(AdaptiveCoachStage {
        id: "adaptive-blast".to_string(),
        label: "靶向弱项爆破".to_string(),
        bank_id: "weak-drill".to_string(),
        target_lines: 4,
        tip: stage_blast_tip,
        reason: "五维综合打分 + SRS 毕业追踪".to_string(),
    });

    stages.push(AdaptiveCoachStage {
        id: "adaptive-transfer".to_string(),
        label: consol_label,
        bank_id: consol_bank,
        target_lines: 3,
        tip: "放稳节奏，把刚矫正的肌肉记忆迁入真实语境".to_string(),
        reason: consol_reason,
    });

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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_events_batch;
    use serde_json::json;

    const DAY_MS: i64 = 86_400_000;

    fn is_valid_executable_bank_id(id: &str) -> bool {
        if id == "weak-drill" || id == "full-benchmark" {
            return true;
        }
        if let Some(rest) = id.strip_prefix("confusion:") {
            let parts: Vec<&str> = rest.split(':').collect();
            return parts.len() == 2 && !parts[0].is_empty() && !parts[1].is_empty();
        }
        crate::wordbanks::BANK_ORDER.contains(&id)
            || crate::pools::POOL_BANK_SPECS.iter().any(|s| s.id == id)
    }

    #[test]
    fn finger_bank_mapping_targets_real_banks_and_actual_culprits() {
        let shift_cul = FingerCulprit {
            w_err: 10.0,
            w_shift_miss: 6.0,
            ..Default::default()
        };
        assert_eq!(bank_for_finger("左1", Some(&shift_cul)).0, "right-shift");
        assert_eq!(bank_for_finger("左2", Some(&shift_cul)).0, "right-shift");
        assert_eq!(bank_for_finger("右2", Some(&shift_cul)).0, "left-shift");
        assert_eq!(bank_for_finger("右5", Some(&shift_cul)).0, "left-shift");

        let digit_cul = FingerCulprit {
            w_err: 10.0,
            w_digit_err: 5.0,
            ..Default::default()
        };
        assert_eq!(bank_for_finger("左2", Some(&digit_cul)).0, "num-ladder");

        for f in ["左1", "左2", "左3", "左4", "左5", "右1", "右2", "右3", "右4", "右5"] {
            let (bid, _) = bank_for_finger(f, None);
            assert!(
                is_valid_executable_bank_id(bid),
                "bank {} for finger {} must be executable",
                bid,
                f
            );
        }
        assert_eq!(bank_for_finger("左2", None).0, "en-double");
        assert_eq!(bank_for_finger("右4", None).0, "zh-words-5k");
        assert_eq!(bank_for_finger("右5", None).0, "pinky-symbols");
        assert_eq!(bank_for_finger("左4", None).0, "en-ngrams");
    }

    #[test]
    fn cold_start_produces_executable_stages() {
        let db = AppDb::open_memory().unwrap();
        let plan = build_adaptive_coach_plan_at(&db, 1_700_000_000_000);
        assert!(plan.is_cold_start);
        assert_eq!(plan.stages.len(), 3);
        for st in &plan.stages {
            assert!(is_valid_executable_bank_id(&st.bank_id), "invalid bank {}", st.bank_id);
        }
    }

    #[test]
    fn half_life_decay_applies_to_latency_confusion_and_banks() {
        let db = AppDb::open_memory().unwrap();
        let now = 1_750_000_000_000_i64;
        let mut events = Vec::new();

        // 130 recent clean fast keystrokes (120ms) across 'f'/'j'
        for i in 0..130 {
            let (exp, finger) = if i % 2 == 0 { ("f", "左4") } else { ("j", "右2") };
            events.push(json!({
                "id": format!("rec-ok-{}", i), "ts": now - i * 100, "sessionId": "s-rec",
                "epoch": 0, "type": "keystroke", "bankId": "en-top-1k", "lineId": "lr",
                "idx": i % 20, "expected": exp, "actual": exp, "correct": true,
                "wasCorrected": false, "finger": finger, "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 120
            }));
        }
        // 4 recent 'o' -> 'p' confusions
        for i in 0..4 {
            events.push(json!({
                "id": format!("rec-conf-{}", i), "ts": now - 500 - i * 50, "sessionId": "s-rec",
                "epoch": 0, "type": "keystroke", "bankId": "en-top-1k", "lineId": "lr",
                "idx": i, "expected": "o", "actual": "p", "correct": false,
                "wasCorrected": false, "finger": "右4", "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 900
            }));
        }
        // 60 stale slow keystrokes (900ms) + 20 stale 'a' -> 's' confusions from 90 days ago
        let old_ts = now - 90 * DAY_MS;
        for i in 0..60 {
            events.push(json!({
                "id": format!("old-slow-{}", i), "ts": old_ts + i * 100, "sessionId": "s-old",
                "epoch": 0, "type": "keystroke", "bankId": "en-common", "lineId": "lo",
                "idx": i % 20, "expected": "k", "actual": "k", "correct": true,
                "wasCorrected": false, "finger": "右3", "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 900
            }));
        }
        for i in 0..20 {
            events.push(json!({
                "id": format!("old-conf-{}", i), "ts": old_ts + 10_000 + i * 50, "sessionId": "s-old",
                "epoch": 0, "type": "keystroke", "bankId": "en-common", "lineId": "lo",
                "idx": i % 10, "expected": "a", "actual": "s", "correct": false,
                "wasCorrected": false, "finger": "左1", "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 800
            }));
        }

        // Stale bad bank (90 days ago, 3 lines, 50% error) vs recent moderately weak bank (today, 3 lines, 20% error)
        for i in 0..3 {
            events.push(json!({
                "id": format!("old-l-{}", i), "ts": old_ts + i * 1000, "sessionId": "s-old",
                "epoch": 0, "type": "line_complete", "bankId": "en-common", "lineId": format!("ol-{}", i),
                "promptText": "aaaaaaaaaa", "targetText": "aaaaaaaaaa",
                "charCount": 20, "hanziCount": 0, "totalKeystrokes": 30,
                "errorCount": 10, "correctedCount": 10, "durationMs": 5000,
                "cpm": 240.0, "wpm": 48.0, "accuracy": 0.5, "keystrokeAccuracy": 0.67
            }));
            events.push(json!({
                "id": format!("rec-l-{}", i), "ts": now - 1000 - i * 1000, "sessionId": "s-rec",
                "epoch": 0, "type": "line_complete", "bankId": "zh-words-5k", "lineId": format!("rl-{}", i),
                "promptText": "测试文本练习十个汉字", "targetText": "ceshiwenben",
                "charCount": 20, "hanziCount": 10, "totalKeystrokes": 24,
                "errorCount": 4, "correctedCount": 4, "durationMs": 4000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 0.8, "keystrokeAccuracy": 0.83
            }));
        }

        ingest_events_batch(&db, &events).unwrap();

        let plan = build_adaptive_coach_plan_at(&db, now);
        assert!(!plan.is_cold_start);
        // Weighted clean P50 should stay anchored near recent 120ms, NOT dragged up by 90-day-old 900ms or wrong keystrokes
        assert_eq!(plan.global_p50_ms, 120.0);
        // Recent 4 'o' -> 'p' must beat stale 90-day-old 20 'a' -> 's' (weight ≈ 20 * 0.0116 = 0.23 < 4.0)
        let tc = plan.top_confusion.as_ref().expect("expected top confusion");
        assert_eq!(tc.expected, "o");
        assert_eq!(tc.actual, "p");
        assert_eq!(tc.count, 4);
        assert!(tc.weighted_count > 3.5);
        // Confusion stage emitted with executable bank_id
        assert!(plan.stages.iter().any(|s| s.bank_id == "confusion:o:p"));
        // Transfer stage picks decayed recent weak bank zh-words-5k over stale 90-day-old en-common
        assert_eq!(plan.stages.last().unwrap().bank_id, "zh-words-5k");
        for st in &plan.stages {
            assert!(is_valid_executable_bank_id(&st.bank_id), "invalid bank {}", st.bank_id);
        }
    }

    #[test]
    fn uniform_accurate_keystrokes_report_no_weakness_and_balanced_stages() {
        let db = AppDb::open_memory().unwrap();
        let now = 1_750_000_000_000_i64;
        let fingers = [("a", "左1"), ("s", "左2"), ("d", "左3"), ("f", "左4")];
        let mut events = Vec::with_capacity(180);
        for i in 0..180 {
            let (exp, finger) = fingers[(i as usize) % fingers.len()];
            events.push(json!({
                "id": format!("uni-{}", i), "ts": now - i * 100, "sessionId": "s-uni",
                "epoch": 0, "type": "keystroke", "bankId": "en-top-1k", "lineId": "l-uni",
                "idx": i % 20, "expected": exp, "actual": exp, "correct": true,
                "wasCorrected": false, "finger": finger, "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 250
            }));
        }
        ingest_events_batch(&db, &events).unwrap();

        let plan = build_adaptive_coach_plan_at(&db, now);
        assert!(!plan.is_cold_start);
        assert_eq!(plan.sampled_keystrokes, 180);
        assert_eq!(plan.global_p50_ms, 250.0);
        assert!(plan.weak_fingers.is_empty(), "got {:?}", plan.weak_fingers);
        assert!(plan.slow_keys.is_empty(), "got {:?}", plan.slow_keys);
        assert!(plan.top_confusion.is_none());
        assert_eq!(
            plan.diagnosis_bullets,
            vec!["当前各指节奏均衡，暂无显著弱项 · 建议常规巩固或拓展新词库"]
        );
        let bank_ids: Vec<&str> = plan.stages.iter().map(|s| s.bank_id.as_str()).collect();
        assert_eq!(bank_ids, vec!["en-top-1k", "zh-words-5k", "mixed-all"]);
        for st in &plan.stages {
            assert!(is_valid_executable_bank_id(&st.bank_id));
        }
    }

    #[test]
    fn weakest_bank_excludes_confusion_drills_and_lines_older_than_180d() {
        let db = AppDb::open_memory().unwrap();
        let now = 1_750_000_000_000_i64;
        let mut events = Vec::new();
        for i in 0..130 {
            let (exp, finger) = if i % 2 == 0 { ("f", "左4") } else { ("j", "右2") };
            events.push(json!({
                "id": format!("cf-ok-{}", i), "ts": now - i * 100, "sessionId": "s-cf",
                "epoch": 0, "type": "keystroke", "bankId": "en-top-1k", "lineId": "lcf",
                "idx": i % 20, "expected": exp, "actual": exp, "correct": true,
                "wasCorrected": false, "finger": finger, "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 120
            }));
        }
        // Trigger a weakness so coach builds transfer stage
        for i in 0..6 {
            events.push(json!({
                "id": format!("cf-err-{}", i), "ts": now - 100 - i * 50, "sessionId": "s-cf",
                "epoch": 0, "type": "keystroke", "bankId": "en-top-1k", "lineId": "lcf",
                "idx": i, "expected": "o", "actual": "p", "correct": false,
                "wasCorrected": false, "finger": "右4", "shiftFinger": null,
                "possibleShiftMiss": false, "latencyMs": 500
            }));
        }
        // Dynamic confusion banks and >180d old lines must be ignored
        for i in 0..3 {
            events.push(json!({
                "id": format!("cf-b1-{}", i), "ts": now - 1000 - i * 500, "sessionId": "s-cf",
                "epoch": 0, "type": "line_complete", "bankId": "confusion-o-p", "lineId": format!("cb1-{}", i),
                "promptText": "op", "targetText": "op", "charCount": 20, "hanziCount": 0,
                "totalKeystrokes": 30, "errorCount": 15, "correctedCount": 15, "durationMs": 4000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 0.25, "keystrokeAccuracy": 0.5
            }));
            events.push(json!({
                "id": format!("cf-b2-{}", i), "ts": now - 1000 - i * 500, "sessionId": "s-cf",
                "epoch": 0, "type": "line_complete", "bankId": "confusion:o:p", "lineId": format!("cb2-{}", i),
                "promptText": "op", "targetText": "op", "charCount": 20, "hanziCount": 0,
                "totalKeystrokes": 30, "errorCount": 15, "correctedCount": 15, "durationMs": 4000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 0.25, "keystrokeAccuracy": 0.5
            }));
            events.push(json!({
                "id": format!("cf-old-{}", i), "ts": now - 200 * DAY_MS + i * 500, "sessionId": "s-old",
                "epoch": 0, "type": "line_complete", "bankId": "en-common", "lineId": format!("co-{}", i),
                "promptText": "ab", "targetText": "ab", "charCount": 20, "hanziCount": 0,
                "totalKeystrokes": 30, "errorCount": 15, "correctedCount": 15, "durationMs": 4000,
                "cpm": 300.0, "wpm": 60.0, "accuracy": 0.25, "keystrokeAccuracy": 0.5
            }));
        }
        ingest_events_batch(&db, &events).unwrap();
        let plan = build_adaptive_coach_plan_at(&db, now);
        assert_eq!(plan.stages.last().unwrap().bank_id, "mixed-all");
    }
}
