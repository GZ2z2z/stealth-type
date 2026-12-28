use rusqlite::{params, Connection, OptionalExtension, Transaction};
use serde::{Deserialize, Deserializer, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;

fn deserialize_bool_or_int<'de, D>(deserializer: D) -> Result<bool, D::Error>
where
    D: Deserializer<'de>,
{
    let val = Value::deserialize(deserializer)?;
    match val {
        Value::Bool(b) => Ok(b),
        Value::Number(n) => Ok(n.as_i64().unwrap_or(0) != 0),
        Value::Null => Ok(false),
        other => Err(serde::de::Error::custom(format!(
            "expected boolean or integer for usedShield, got {}",
            other
        ))),
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CheckinSync {
    pub date: String,
    pub claimed_at: i64,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub streak_day: i64,
    #[serde(default, deserialize_with = "deserialize_bool_or_int")]
    pub used_shield: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ClaimedRewardSync {
    pub claim_key: String,
    pub kind: String,
    pub xp_awarded: i64,
    pub coins_awarded: i64,
    pub claimed_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct UnlockedItemSync {
    pub item_id: String,
    pub category: String,
    pub cost_coins: i64,
    pub unlocked_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct EquippedItemSync {
    pub item_id: String,
    pub updated_at: i64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct StreakShieldsSync {
    #[serde(default)]
    pub count: i64,
    #[serde(default)]
    pub updated_at: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SyncRankExam {
    pub target_tier_id: String,
    pub passed_at: i64,
    pub best_cpm: f64,
    pub best_accuracy: f64,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ProgressionSyncState {
    #[serde(default)]
    pub growth_started_at: i64,
    #[serde(default)]
    pub growth_coin_credit: i64,
    #[serde(default)]
    pub consumable_spent: i64,
    #[serde(default)]
    pub checkins: Vec<CheckinSync>,
    #[serde(default)]
    pub claimed_rewards: Vec<ClaimedRewardSync>,
    #[serde(default)]
    pub unlocked_items: Vec<UnlockedItemSync>,
    #[serde(default)]
    pub equipped_items: BTreeMap<String, EquippedItemSync>,
    #[serde(default)]
    pub streak_shields: StreakShieldsSync,
    #[serde(default)]
    pub passed_exams: Vec<SyncRankExam>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub app_version: String,
    pub last_seen_at: i64,
    pub last_sync_at: i64,
    pub total_events_pushed: i64,
}

/// Merge incoming progression state into SQLite inside an active transaction using
/// order-independent CRDT semantics:
/// - `checkins`: union by `date`, keeping earliest `claimed_at`.
/// - `claimed_rewards`: union by `claim_key`, keeping earliest `claimed_at`.
/// - `unlocked_items`: union by `item_id`, keeping earliest `unlocked_at`.
/// - `equipped_items`: LWW by `updated_at` (deterministic tie-break on `item_id`).
/// - `streak_shields`: LWW by `updated_at` (tie-break at `updated_at == 0` preserves higher count).
/// - `passed_exams`: union by `target_tier_id`, keeping earliest `passed_at` and max `best_cpm`/`best_accuracy`.
pub fn merge_progression_in_tx(
    tx: &Transaction<'_>,
    incoming: &ProgressionSyncState,
) -> Result<(), String> {
    let (start, _) = growth_period(tx)?;
    if incoming.growth_started_at > start {
        tx.execute_batch("DELETE FROM progression_checkins;
                          DELETE FROM progression_claims;
                          DELETE FROM progression_rank_exams;").map_err(|e| e.to_string())?;
        tx.execute("INSERT OR REPLACE INTO progression_meta(key, value_json, updated_at)
                    VALUES ('growth', ?1, ?2)",
            params![incoming.growth_coin_credit.max(0).to_string(), incoming.growth_started_at])
            .map_err(|e| e.to_string())?;
    }
    // Purchases and equipped items are independent of the rank/quest period.
    let current_period = incoming.growth_started_at >= start;
    for c in incoming.checkins.iter().filter(|_| current_period) {
        let date = c.date.trim();
        if date.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO progression_checkins (
                date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(date) DO UPDATE SET
                claimed_at = excluded.claimed_at,
                xp_awarded = excluded.xp_awarded,
                coins_awarded = excluded.coins_awarded,
                streak_day = excluded.streak_day,
                used_shield = excluded.used_shield
             WHERE excluded.claimed_at < progression_checkins.claimed_at
                OR (
                    excluded.claimed_at = progression_checkins.claimed_at
                    AND (
                        excluded.xp_awarded > progression_checkins.xp_awarded
                        OR (
                            excluded.xp_awarded = progression_checkins.xp_awarded
                            AND (
                                excluded.coins_awarded > progression_checkins.coins_awarded
                                OR (
                                    excluded.coins_awarded = progression_checkins.coins_awarded
                                    AND (
                                        excluded.streak_day > progression_checkins.streak_day
                                        OR (
                                            excluded.streak_day = progression_checkins.streak_day
                                            AND excluded.used_shield > progression_checkins.used_shield
                                        )
                                    )
                                )
                            )
                        )
                    )
                )",
            params![
                date,
                c.claimed_at.max(0),
                c.xp_awarded.max(0),
                c.coins_awarded.max(0),
                c.streak_day.max(0),
                if c.used_shield { 1i64 } else { 0i64 },
            ],
        )
        .map_err(|e| format!("merge checkins failed: {}", e))?;
    }

    for r in incoming.claimed_rewards.iter().filter(|_| current_period) {
        let claim_key = r.claim_key.trim();
        if claim_key.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO progression_claims (
                claim_key, kind, xp_awarded, coins_awarded, claimed_at
             ) VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(claim_key) DO UPDATE SET
                kind = excluded.kind,
                xp_awarded = excluded.xp_awarded,
                coins_awarded = excluded.coins_awarded,
                claimed_at = excluded.claimed_at
             WHERE excluded.claimed_at < progression_claims.claimed_at
                OR (
                    excluded.claimed_at = progression_claims.claimed_at
                    AND (
                        excluded.xp_awarded > progression_claims.xp_awarded
                        OR (
                            excluded.xp_awarded = progression_claims.xp_awarded
                            AND (
                                excluded.coins_awarded > progression_claims.coins_awarded
                                OR (
                                    excluded.coins_awarded = progression_claims.coins_awarded
                                    AND excluded.kind > progression_claims.kind
                                )
                            )
                        )
                    )
                )",
            params![
                claim_key,
                r.kind.trim(),
                r.xp_awarded.max(0),
                r.coins_awarded.max(0),
                r.claimed_at.max(0),
            ],
        )
        .map_err(|e| format!("merge claimed_rewards failed: {}", e))?;
    }

    for u in &incoming.unlocked_items {
        let item_id = u.item_id.trim();
        if item_id.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO progression_unlocks (
                item_id, category, cost_coins, unlocked_at
             ) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(item_id) DO UPDATE SET
                category = excluded.category,
                cost_coins = excluded.cost_coins,
                unlocked_at = excluded.unlocked_at
             WHERE excluded.unlocked_at < progression_unlocks.unlocked_at
                OR (
                    excluded.unlocked_at = progression_unlocks.unlocked_at
                    AND (
                        excluded.cost_coins > progression_unlocks.cost_coins
                        OR (
                            excluded.cost_coins = progression_unlocks.cost_coins
                            AND excluded.category > progression_unlocks.category
                        )
                    )
                )",
            params![
                item_id,
                u.category.trim(),
                u.cost_coins.max(0),
                u.unlocked_at.max(0),
            ],
        )
        .map_err(|e| format!("merge unlocked_items failed: {}", e))?;
    }

    for (slot, eq) in &incoming.equipped_items {
        let slot = slot.trim();
        let item_id = eq.item_id.trim();
        if slot.is_empty() || item_id.is_empty() {
            continue;
        }
        tx.execute(
            "INSERT INTO progression_equipped (slot, item_id, updated_at)
             VALUES (?1, ?2, ?3)
             ON CONFLICT(slot) DO UPDATE SET
                item_id = excluded.item_id,
                updated_at = excluded.updated_at
             WHERE excluded.updated_at > progression_equipped.updated_at
                OR (
                    excluded.updated_at = progression_equipped.updated_at
                    AND excluded.item_id > progression_equipped.item_id
                )",
            params![slot, item_id, eq.updated_at.max(0)],
        )
        .map_err(|e| format!("merge equipped_items failed: {}", e))?;
    }

    let shields_count = incoming.streak_shields.count.max(0);
    let shields_updated = incoming.streak_shields.updated_at.max(0);
    if shields_updated > 0 || shields_count > 0 {
        let existing: Option<(String, i64)> = tx
            .query_row(
                "SELECT value_json, updated_at FROM progression_meta WHERE key = 'streak_shields'",
                [],
                |row| Ok((row.get::<_, String>(0)?, row.get::<_, i64>(1)?)),
            )
            .optional()
            .map_err(|e| format!("read streak_shields failed: {}", e))?;

        let should_write = match existing {
            None => true,
            Some((existing_json, existing_updated)) => {
                if shields_updated > existing_updated {
                    true
                } else if shields_updated == existing_updated {
                    let existing_count = parse_shield_count(&existing_json);
                    shields_count > existing_count
                } else {
                    false
                }
            }
        };

        if should_write {
            let value_json = serde_json::json!({ "count": shields_count }).to_string();
            tx.execute(
                "INSERT INTO progression_meta (key, value_json, updated_at)
                 VALUES ('streak_shields', ?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET
                    value_json = excluded.value_json,
                    updated_at = excluded.updated_at",
                params![value_json, shields_updated],
            )
            .map_err(|e| format!("merge streak_shields failed: {}", e))?;
        }
    }

    let incoming_consumable_spent = incoming.consumable_spent.max(0);
    if incoming_consumable_spent > 0 {
        let existing_consumable_spent = read_consumable_spent(tx)?;
        if incoming_consumable_spent > existing_consumable_spent {
            tx.execute(
                "INSERT INTO progression_meta (key, value_json, updated_at)
                 VALUES ('consumable_spent', ?1, 0)
                 ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
                params![incoming_consumable_spent.to_string()],
            )
            .map_err(|e| format!("merge consumable_spent failed: {}", e))?;
        }
    }

    for exam in incoming.passed_exams.iter().filter(|_| current_period) {
        let tier_id = exam.target_tier_id.trim();
        if tier_id.is_empty() {
            continue;
        }
        let passed_at = exam.passed_at.max(0);
        let best_cpm = if exam.best_cpm.is_finite() {
            exam.best_cpm.max(0.0)
        } else {
            0.0
        };
        let best_accuracy = if exam.best_accuracy.is_finite() {
            exam.best_accuracy.clamp(0.0, 1.0)
        } else {
            0.0
        };
        tx.execute(
            "INSERT INTO progression_rank_exams (
                target_tier_id, passed_at, best_cpm, best_accuracy
             ) VALUES (?1, ?2, ?3, ?4)
             ON CONFLICT(target_tier_id) DO UPDATE SET
                passed_at = MIN(progression_rank_exams.passed_at, excluded.passed_at),
                best_cpm = MAX(progression_rank_exams.best_cpm, excluded.best_cpm),
                best_accuracy = MAX(progression_rank_exams.best_accuracy, excluded.best_accuracy)",
            params![tier_id, passed_at, best_cpm, best_accuracy],
        )
        .map_err(|e| format!("merge passed_exams failed: {}", e))?;
    }

    Ok(())
}

fn parse_shield_count(value_json: &str) -> i64 {
    serde_json::from_str::<Value>(value_json)
        .ok()
        .and_then(|v| {
            v.get("count")
                .and_then(|c| c.as_i64())
                .or_else(|| v.as_i64())
        })
        .unwrap_or(0)
        .max(0)
}

fn growth_period(conn: &Connection) -> Result<(i64, i64), String> {
    conn.query_row("SELECT updated_at, CAST(value_json AS INTEGER) FROM progression_meta WHERE key='growth'",
        [], |r| Ok((r.get(0)?, r.get(1)?)))
        .optional().map(|p| p.unwrap_or_default()).map_err(|e| e.to_string())
}

pub(crate) fn read_consumable_spent(conn: &Connection) -> Result<i64, String> {
    conn.query_row(
        "SELECT CAST(value_json AS INTEGER) FROM progression_meta WHERE key = 'consumable_spent'",
        [],
        |r| r.get::<_, i64>(0),
    )
    .optional()
    .map(|v| v.unwrap_or(0).max(0))
    .map_err(|e| e.to_string())
}

/// Read the complete canonical `ProgressionSyncState` from SQLite.
pub fn read_progression(conn: &Connection) -> Result<ProgressionSyncState, String> {
    let mut checkins = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield
                 FROM progression_checkins
                 ORDER BY date ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(CheckinSync {
                    date: row.get(0)?,
                    claimed_at: row.get(1)?,
                    xp_awarded: row.get(2)?,
                    coins_awarded: row.get(3)?,
                    streak_day: row.get(4)?,
                    used_shield: row.get::<_, i64>(5)? != 0,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            checkins.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut claimed_rewards = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT claim_key, kind, xp_awarded, coins_awarded, claimed_at
                 FROM progression_claims
                 ORDER BY claimed_at ASC, claim_key ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(ClaimedRewardSync {
                    claim_key: row.get(0)?,
                    kind: row.get(1)?,
                    xp_awarded: row.get(2)?,
                    coins_awarded: row.get(3)?,
                    claimed_at: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            claimed_rewards.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut unlocked_items = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT item_id, category, cost_coins, unlocked_at
                 FROM progression_unlocks
                 ORDER BY unlocked_at ASC, item_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(UnlockedItemSync {
                    item_id: row.get(0)?,
                    category: row.get(1)?,
                    cost_coins: row.get(2)?,
                    unlocked_at: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            unlocked_items.push(row.map_err(|e| e.to_string())?);
        }
    }

    let mut equipped_items = BTreeMap::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT slot, item_id, updated_at
                 FROM progression_equipped
                 ORDER BY slot ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok((
                    row.get::<_, String>(0)?,
                    EquippedItemSync {
                        item_id: row.get(1)?,
                        updated_at: row.get(2)?,
                    },
                ))
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            let (slot, item) = row.map_err(|e| e.to_string())?;
            equipped_items.insert(slot, item);
        }
    }

    let streak_shields = conn
        .query_row(
            "SELECT value_json, updated_at FROM progression_meta WHERE key = 'streak_shields'",
            [],
            |row| {
                let raw: String = row.get(0)?;
                let updated_at: i64 = row.get(1)?;
                Ok(StreakShieldsSync {
                    count: parse_shield_count(&raw),
                    updated_at,
                })
            },
        )
        .optional()
        .map_err(|e| e.to_string())?
        .unwrap_or_default();

    let mut passed_exams = Vec::new();
    {
        let mut stmt = conn
            .prepare(
                "SELECT target_tier_id, passed_at, best_cpm, best_accuracy
                 FROM progression_rank_exams
                 ORDER BY passed_at ASC, target_tier_id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([], |row| {
                Ok(SyncRankExam {
                    target_tier_id: row.get(0)?,
                    passed_at: row.get(1)?,
                    best_cpm: row.get(2)?,
                    best_accuracy: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?;
        for row in rows {
            passed_exams.push(row.map_err(|e| e.to_string())?);
        }
    }

    let (growth_started_at, growth_coin_credit) = growth_period(conn)?;
    let consumable_spent = read_consumable_spent(conn)?;
    Ok(ProgressionSyncState {
        growth_started_at,
        growth_coin_credit,
        consumable_spent,
        checkins,
        claimed_rewards,
        unlocked_items,
        equipped_items,
        streak_shields,
        passed_exams,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::SyncDb;

    fn sample_state_a() -> ProgressionSyncState {
        let mut equipped = BTreeMap::new();
        equipped.insert(
            "hand_material".to_string(),
            EquippedItemSync {
                item_id: "aurora".to_string(),
                updated_at: 2_000,
            },
        );
        equipped.insert(
            "desk_theme".to_string(),
            EquippedItemSync {
                item_id: "matcha".to_string(),
                updated_at: 1_500,
            },
        );
        equipped.insert(
            "key_effect".to_string(),
            EquippedItemSync {
                item_id: "aqua_ripple".to_string(),
                updated_at: 2_500,
            },
        );
        ProgressionSyncState {
            growth_started_at: 0,
            growth_coin_credit: 0,
            consumable_spent: 180,
            checkins: vec![
                CheckinSync {
                    date: "2026-12-25".to_string(),
                    claimed_at: 1_000,
                    xp_awarded: 60,
                    coins_awarded: 20,
                    streak_day: 1,
                    used_shield: false,
                },
                CheckinSync {
                    date: "2026-12-26".to_string(),
                    claimed_at: 2_000,
                    xp_awarded: 80,
                    coins_awarded: 25,
                    streak_day: 2,
                    used_shield: true,
                },
            ],
            claimed_rewards: vec![ClaimedRewardSync {
                claim_key: "daily:2026-12-26:daily_keys".to_string(),
                kind: "quest".to_string(),
                xp_awarded: 80,
                coins_awarded: 30,
                claimed_at: 2_100,
            }],
            unlocked_items: vec![UnlockedItemSync {
                item_id: "aurora".to_string(),
                category: "hand_material".to_string(),
                cost_coins: 240,
                unlocked_at: 1_900,
            }],
            equipped_items: equipped,
            streak_shields: StreakShieldsSync {
                count: 2,
                updated_at: 3_000,
            },
            passed_exams: vec![
                SyncRankExam {
                    target_tier_id: "silver".to_string(),
                    passed_at: 2_000,
                    best_cpm: 142.5,
                    best_accuracy: 0.91,
                },
                SyncRankExam {
                    target_tier_id: "gold".to_string(),
                    passed_at: 3_500,
                    best_cpm: 175.0,
                    best_accuracy: 0.94,
                },
            ],
        }
    }

    fn sample_state_b() -> ProgressionSyncState {
        let mut equipped = BTreeMap::new();
        equipped.insert(
            "hand_material".to_string(),
            EquippedItemSync {
                item_id: "ember".to_string(),
                updated_at: 1_000, // older -> must NOT overwrite aurora (2000)
            },
        );
        equipped.insert(
            "desk_theme".to_string(),
            EquippedItemSync {
                item_id: "graphite".to_string(),
                updated_at: 4_000, // newer -> MUST overwrite matcha (1500)
            },
        );
        equipped.insert(
            "key_effect".to_string(),
            EquippedItemSync {
                item_id: "spark_firework".to_string(),
                updated_at: 4_800, // newer -> MUST overwrite aqua_ripple (2500)
            },
        );
        ProgressionSyncState {
            growth_started_at: 0,
            growth_coin_credit: 0,
            consumable_spent: 480,
            checkins: vec![
                CheckinSync {
                    date: "2026-12-25".to_string(),
                    claimed_at: 500, // earlier -> MUST win over 1000
                    xp_awarded: 60,
                    coins_awarded: 20,
                    streak_day: 1,
                    used_shield: false,
                },
                CheckinSync {
                    date: "2026-12-27".to_string(),
                    claimed_at: 5_000,
                    xp_awarded: 100,
                    coins_awarded: 30,
                    streak_day: 3,
                    used_shield: false,
                },
            ],
            claimed_rewards: vec![
                ClaimedRewardSync {
                    claim_key: "daily:2026-12-26:daily_keys".to_string(),
                    kind: "quest".to_string(),
                    xp_awarded: 80,
                    coins_awarded: 30,
                    claimed_at: 2_500, // later duplicate -> ignored
                },
                ClaimedRewardSync {
                    claim_key: "ach:first_1k".to_string(),
                    kind: "achievement".to_string(),
                    xp_awarded: 120,
                    coins_awarded: 50,
                    claimed_at: 4_500,
                },
            ],
            unlocked_items: vec![UnlockedItemSync {
                item_id: "graphite".to_string(),
                category: "desk_theme".to_string(),
                cost_coins: 280,
                unlocked_at: 3_900,
            }],
            equipped_items: equipped,
            streak_shields: StreakShieldsSync {
                count: 0, // consumed all shields at newer timestamp
                updated_at: 5_000,
            },
            passed_exams: vec![
                SyncRankExam {
                    target_tier_id: "silver".to_string(),
                    passed_at: 1_200, // earlier -> MUST win over 2000
                    best_cpm: 130.0,  // lower -> must keep 142.5
                    best_accuracy: 0.955, // higher -> MUST win over 0.91
                },
                SyncRankExam {
                    target_tier_id: "platinum".to_string(),
                    passed_at: 6_000,
                    best_cpm: 210.0,
                    best_accuracy: 0.95,
                },
            ],
        }
    }

    #[test]
    fn new_growth_period_rejects_stale_claims_but_preserves_inventory() {
        let db = SyncDb::open_memory().unwrap();
        let conn = db.lock_conn().unwrap();
        let tx = conn.unchecked_transaction().unwrap();
        let old = sample_state_a();
        let new = ProgressionSyncState {
            growth_started_at: 4000, growth_coin_credit: 715, ..Default::default()
        };
        for state in [&old, &new, &old, &new] {
            merge_progression_in_tx(&tx, state).unwrap();
        }
        let merged = read_progression(&tx).unwrap();
        assert_eq!(merged.growth_started_at, 4000);
        assert_eq!(merged.growth_coin_credit, 715);
        assert!(merged.checkins.is_empty() && merged.claimed_rewards.is_empty() && merged.passed_exams.is_empty());
        assert_eq!(merged.unlocked_items.len(), old.unlocked_items.len());

        // Older period arriving later with checkins/claims/exams must not resurrect or overwrite credit,
        // while newer unlocks/equipped still merge cleanly.
        let mut late_old = old.clone();
        late_old.growth_started_at = 2000;
        late_old.growth_coin_credit = 9999;
        late_old.unlocked_items.push(UnlockedItemSync {
            item_id: "soft_glow".to_string(),
            category: "key_effect".to_string(),
            cost_coins: 160,
            unlocked_at: 3000,
        });
        merge_progression_in_tx(&tx, &late_old).unwrap();
        let after_late = read_progression(&tx).unwrap();
        assert_eq!(after_late.growth_started_at, 4000);
        assert_eq!(after_late.growth_coin_credit, 715);
        assert!(after_late.checkins.is_empty());
        assert!(after_late.claimed_rewards.is_empty());
        assert!(after_late.passed_exams.is_empty());
        assert!(after_late
            .unlocked_items
            .iter()
            .any(|u| u.item_id == "soft_glow"));
    }

    #[test]
    fn progression_merge_is_commutative_union_and_lww() {
        let db1 = SyncDb::open_memory().unwrap();
        let db2 = SyncDb::open_memory().unwrap();
        let a = sample_state_a();
        let b = sample_state_b();

        // Order A then B
        {
            let conn = db1.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            merge_progression_in_tx(&tx, &a).unwrap();
            merge_progression_in_tx(&tx, &b).unwrap();
            tx.commit().unwrap();
        }
        // Order B then A
        {
            let conn = db2.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            merge_progression_in_tx(&tx, &b).unwrap();
            merge_progression_in_tx(&tx, &a).unwrap();
            tx.commit().unwrap();
        }

        let res1 = read_progression(&db1.lock_conn().unwrap()).unwrap();
        let res2 = read_progression(&db2.lock_conn().unwrap()).unwrap();
        assert_eq!(res1, res2, "CRDT merge must be order-independent");

        assert_eq!(res1.consumable_spent, 480);
        assert_eq!(res1.checkins.len(), 3);
        assert_eq!(res1.checkins[0].date, "2026-12-25");
        assert_eq!(res1.checkins[0].claimed_at, 500);
        assert!(res1.checkins[1].used_shield);
        assert_eq!(res1.claimed_rewards.len(), 2);
        assert_eq!(res1.claimed_rewards[0].claimed_at, 2_100);
        assert_eq!(res1.unlocked_items.len(), 2);
        assert_eq!(res1.equipped_items["hand_material"].item_id, "aurora");
        assert_eq!(res1.equipped_items["desk_theme"].item_id, "graphite");
        assert_eq!(res1.equipped_items["key_effect"].item_id, "spark_firework");
        assert_eq!(res1.streak_shields.count, 0);
        assert_eq!(res1.streak_shields.updated_at, 5_000);
        assert_eq!(res1.passed_exams.len(), 3);
        assert_eq!(res1.passed_exams[0].target_tier_id, "silver");
        assert_eq!(res1.passed_exams[0].passed_at, 1_200);
        assert!((res1.passed_exams[0].best_cpm - 142.5).abs() < 1e-9);
        assert!((res1.passed_exams[0].best_accuracy - 0.955).abs() < 1e-9);
        assert_eq!(res1.passed_exams[1].target_tier_id, "gold");
        assert_eq!(res1.passed_exams[2].target_tier_id, "platinum");
    }

    #[test]
    fn used_shield_deserializes_bool_and_int() {
        let from_int: CheckinSync = serde_json::from_value(serde_json::json!({
            "date": "2026-12-26",
            "claimedAt": 1000,
            "xpAwarded": 60,
            "coinsAwarded": 20,
            "streakDay": 1,
            "usedShield": 1
        }))
        .unwrap();
        assert!(from_int.used_shield);

        let serialized = serde_json::to_value(&from_int).unwrap();
        assert_eq!(serialized["usedShield"], Value::Bool(true));
    }

    #[test]
    fn equal_timestamp_tie_breaks_are_commutative() {
        let state_x = ProgressionSyncState {
            checkins: vec![CheckinSync {
                date: "2026-12-28".to_string(),
                claimed_at: 1_000,
                xp_awarded: 60,
                coins_awarded: 20,
                streak_day: 1,
                used_shield: false,
            }],
            claimed_rewards: vec![ClaimedRewardSync {
                claim_key: "quest:tie".to_string(),
                kind: "alpha".to_string(),
                xp_awarded: 80,
                coins_awarded: 30,
                claimed_at: 2_000,
            }],
            unlocked_items: vec![UnlockedItemSync {
                item_id: "item_tie".to_string(),
                category: "desk_theme".to_string(),
                cost_coins: 100,
                unlocked_at: 3_000,
            }],
            ..Default::default()
        };
        let state_y = ProgressionSyncState {
            checkins: vec![CheckinSync {
                date: "2026-12-28".to_string(),
                claimed_at: 1_000,
                xp_awarded: 60,
                coins_awarded: 25,
                streak_day: 1,
                used_shield: false,
            }],
            claimed_rewards: vec![ClaimedRewardSync {
                claim_key: "quest:tie".to_string(),
                kind: "beta".to_string(),
                xp_awarded: 80,
                coins_awarded: 30,
                claimed_at: 2_000,
            }],
            unlocked_items: vec![UnlockedItemSync {
                item_id: "item_tie".to_string(),
                category: "key_effect".to_string(),
                cost_coins: 100,
                unlocked_at: 3_000,
            }],
            ..Default::default()
        };

        let db1 = SyncDb::open_memory().unwrap();
        let db2 = SyncDb::open_memory().unwrap();
        {
            let c1 = db1.lock_conn().unwrap();
            let t1 = c1.unchecked_transaction().unwrap();
            merge_progression_in_tx(&t1, &state_x).unwrap();
            merge_progression_in_tx(&t1, &state_y).unwrap();
            t1.commit().unwrap();
        }
        {
            let c2 = db2.lock_conn().unwrap();
            let t2 = c2.unchecked_transaction().unwrap();
            merge_progression_in_tx(&t2, &state_y).unwrap();
            merge_progression_in_tx(&t2, &state_x).unwrap();
            t2.commit().unwrap();
        }

        let r1 = read_progression(&db1.lock_conn().unwrap()).unwrap();
        let r2 = read_progression(&db2.lock_conn().unwrap()).unwrap();
        assert_eq!(r1, r2);
        assert_eq!(r1.checkins[0].coins_awarded, 25);
        assert_eq!(r1.claimed_rewards[0].kind, "beta");
        assert_eq!(r1.unlocked_items[0].category, "key_effect");
    }
}
