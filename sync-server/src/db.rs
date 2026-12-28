use crate::merge::{
    merge_progression_in_tx, read_consumable_spent, read_progression, DeviceInfo,
    ProgressionSyncState,
};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Deserialize;
use serde_json::Value;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, MutexGuard};

const SCHEMA_VERSION: &str = "1";

pub struct SyncDb {
    conn: Mutex<Connection>,
    pub db_path: PathBuf,
}

#[derive(Debug, Clone)]
pub struct DbHealthStats {
    pub total_events: i64,
    pub devices_count: i64,
    pub reset_epoch: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PushRequest {
    pub device_id: String,
    #[serde(default)]
    pub device_name: String,
    #[serde(default)]
    pub platform: String,
    #[serde(default)]
    pub app_version: String,
    #[serde(default)]
    pub reset_epoch: u64,
    #[serde(default)]
    pub growth_started_at: Option<i64>,
    #[serde(default)]
    pub growth_coin_credit: Option<i64>,
    #[serde(default)]
    pub events: Vec<Value>,
    #[serde(default)]
    pub progression: Option<ProgressionSyncState>,
}

#[derive(Debug, Clone)]
pub struct PushSuccess {
    pub accepted: usize,
    pub duplicates: usize,
    pub server_seq: i64,
    pub reset_epoch: u64,
    pub devices: Vec<DeviceInfo>,
}

#[derive(Debug, Clone)]
pub enum PushOutcome {
    Accepted(PushSuccess),
    EpochMismatch {
        server_reset_epoch: u64,
        server_growth_started_at: i64,
    },
}

#[derive(Debug, Clone)]
pub struct PullResult {
    pub events: Vec<Value>,
    pub next_seq: i64,
    pub has_more: bool,
    pub reset_epoch: u64,
    pub progression: ProgressionSyncState,
    pub devices: Vec<DeviceInfo>,
}

impl SyncDb {
    pub fn open_in_dir(data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("failed to create data dir {}: {}", data_dir.display(), e))?;
        let db_path = data_dir.join("cloud-sync.db");
        let conn = Connection::open(&db_path)
            .map_err(|e| format!("failed to open {}: {}", db_path.display(), e))?;
        conn.execute_batch(
            "
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA cache_size = -16000;
            PRAGMA temp_store = MEMORY;
            PRAGMA wal_autocheckpoint = 1000;
            ",
        )
        .map_err(|e| format!("failed to apply sqlite pragmas: {}", e))?;

        let db = Self {
            conn: Mutex::new(conn),
            db_path,
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn open_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            PRAGMA busy_timeout = 5000;
            PRAGMA cache_size = -16000;
            PRAGMA temp_store = MEMORY;
            ",
        )
        .map_err(|e| e.to_string())?;
        let db = Self {
            conn: Mutex::new(conn),
            db_path: PathBuf::from(":memory:"),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "database connection mutex poisoned".to_string())
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS devices (
                device_id TEXT PRIMARY KEY,
                device_name TEXT NOT NULL,
                platform TEXT NOT NULL,
                app_version TEXT NOT NULL,
                last_seen_at INTEGER NOT NULL,
                last_sync_at INTEGER NOT NULL,
                total_events_pushed INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS sync_events (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id TEXT UNIQUE NOT NULL,
                device_id TEXT NOT NULL,
                event_ts INTEGER NOT NULL,
                event_type TEXT NOT NULL,
                epoch INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                received_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_sync_events_epoch_seq
                ON sync_events(epoch, seq);

            CREATE TABLE IF NOT EXISTS progression_checkins (
                date TEXT PRIMARY KEY,
                claimed_at INTEGER NOT NULL,
                xp_awarded INTEGER NOT NULL,
                coins_awarded INTEGER NOT NULL,
                streak_day INTEGER NOT NULL,
                used_shield INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS progression_claims (
                claim_key TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                xp_awarded INTEGER NOT NULL,
                coins_awarded INTEGER NOT NULL,
                claimed_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS progression_unlocks (
                item_id TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                cost_coins INTEGER NOT NULL,
                unlocked_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS progression_equipped (
                slot TEXT PRIMARY KEY,
                item_id TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS progression_meta (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS progression_rank_exams (
                target_tier_id TEXT PRIMARY KEY,
                passed_at INTEGER NOT NULL,
                best_cpm REAL NOT NULL,
                best_accuracy REAL NOT NULL
            );
            ",
        )
        .map_err(|e| format!("failed to initialize schema: {}", e))?;

        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('reset_epoch', '0')",
            [],
        )
        .map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT OR IGNORE INTO meta (key, value) VALUES ('schema_version', ?1)",
            params![SCHEMA_VERSION],
        )
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub fn health_stats(&self) -> Result<DbHealthStats, String> {
        let conn = self.lock_conn()?;
        let reset_epoch = read_reset_epoch(&conn)?;
        let total_events: i64 = conn
            .query_row(
                "SELECT COUNT(*) FROM sync_events WHERE epoch = ?1",
                params![reset_epoch as i64],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        let devices_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM devices", [], |row| row.get(0))
            .map_err(|e| e.to_string())?;
        Ok(DbHealthStats {
            total_events,
            devices_count,
            reset_epoch,
        })
    }

    pub fn push_sync(&self, req: &PushRequest, now_ms: i64) -> Result<PushOutcome, String> {
        if req.reset_epoch > i64::MAX as u64 {
            return Err("invalid_reset_epoch: exceeds i64::MAX".to_string());
        }
        let device_id = req.device_id.trim();
        let device_name = req.device_name.trim();
        let platform = req.platform.trim();
        let app_version = req.app_version.trim();

        let conn = self.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let server_epoch = read_reset_epoch(&tx)?;

        if req.reset_epoch < server_epoch {
            let server_growth_started_at: i64 = tx
                .query_row(
                    "SELECT updated_at FROM progression_meta WHERE key = 'growth'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?
                .unwrap_or(0);
            return Ok(PushOutcome::EpochMismatch {
                server_reset_epoch: server_epoch,
                server_growth_started_at,
            });
        }

        let effective_epoch = if req.reset_epoch > server_epoch {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES ('reset_epoch', ?1)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![req.reset_epoch.to_string()],
            )
            .map_err(|e| e.to_string())?;
            tx.execute(
                "DELETE FROM sync_events WHERE epoch < ?1",
                params![req.reset_epoch as i64],
            )
            .map_err(|e| e.to_string())?;
            // Preserve progression_unlocks and progression_equipped per preservation manifest,
            // while clearing old-epoch check-ins, claims, and rank exams so they cannot resurrect.
            tx.execute_batch(
                "DELETE FROM progression_checkins;
                 DELETE FROM progression_claims;
                 DELETE FROM progression_rank_exams;",
            )
            .map_err(|e| e.to_string())?;
            let existing_started: i64 = tx
                .query_row(
                    "SELECT updated_at FROM progression_meta WHERE key = 'growth'",
                    [],
                    |row| row.get(0),
                )
                .optional()
                .map_err(|e| e.to_string())?
                .unwrap_or(0);
            let incoming_started = req
                .progression
                .as_ref()
                .map(|p| p.growth_started_at)
                .or(req.growth_started_at)
                .unwrap_or(0);
            let incoming_credit = req
                .progression
                .as_ref()
                .map(|p| p.growth_coin_credit)
                .or(req.growth_coin_credit)
                .unwrap_or(0)
                .max(0);
            let incoming_has_newer_growth = incoming_started > existing_started;
            if incoming_has_newer_growth {
                if req.progression.is_none() {
                    tx.execute(
                        "INSERT OR REPLACE INTO progression_meta (key, value_json, updated_at)
                         VALUES ('growth', ?1, ?2)",
                        params![incoming_credit.to_string(), incoming_started],
                    )
                    .map_err(|e| e.to_string())?;
                }
            } else {
                let min_new_started = now_ms.max(existing_started.saturating_add(1));
                let unlocked_spent: i64 = tx
                    .query_row(
                        "SELECT COALESCE(SUM(cost_coins), 0) FROM progression_unlocks",
                        [],
                        |row| row.get(0),
                    )
                    .map_err(|e| e.to_string())?;
                let consumable_spent = read_consumable_spent(&tx)?;
                let settled_credit = unlocked_spent
                    .max(0)
                    .saturating_add(consumable_spent.max(0));
                tx.execute(
                    "INSERT OR REPLACE INTO progression_meta (key, value_json, updated_at)
                     VALUES ('growth', ?1, ?2)",
                    params![settled_credit.to_string(), min_new_started],
                )
                .map_err(|e| e.to_string())?;
            }
            req.reset_epoch
        } else {
            server_epoch
        };

        let mut accepted = 0usize;
        let mut duplicates = 0usize;

        {
            let mut insert_stmt = tx
                .prepare(
                    "INSERT OR IGNORE INTO sync_events (
                        event_id, device_id, event_ts, event_type, epoch, payload_json, received_at
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
                )
                .map_err(|e| e.to_string())?;

            for ev in &req.events {
                let Some(obj) = ev.as_object() else {
                    continue;
                };
                let Some(event_id) = obj
                    .get("id")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };
                let Some(event_type) = obj
                    .get("type")
                    .and_then(|v| v.as_str())
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                else {
                    continue;
                };

                let payload_json = match obj.get("epoch") {
                    None | Some(Value::Null) => {
                        let mut normalized = obj.clone();
                        normalized.insert("epoch".to_string(), Value::from(effective_epoch));
                        match serde_json::to_string(&Value::Object(normalized)) {
                            Ok(s) => s,
                            Err(_) => continue,
                        }
                    }
                    Some(v) => {
                        let Some(ev_epoch) = v.as_u64() else {
                            continue;
                        };
                        if ev_epoch > i64::MAX as u64 || ev_epoch != effective_epoch {
                            continue;
                        }
                        match serde_json::to_string(ev) {
                            Ok(s) => s,
                            Err(_) => continue,
                        }
                    }
                };

                let event_ts = obj
                    .get("ts")
                    .and_then(|v| v.as_i64())
                    .unwrap_or(now_ms)
                    .max(0);

                let changed = insert_stmt
                    .execute(params![
                        event_id,
                        device_id,
                        event_ts,
                        event_type,
                        effective_epoch as i64,
                        payload_json,
                        now_ms,
                    ])
                    .map_err(|e| e.to_string())?;

                if changed > 0 {
                    accepted += 1;
                } else {
                    duplicates += 1;
                }
            }
        }

        tx.execute(
            "INSERT INTO devices (
                device_id, device_name, platform, app_version,
                last_seen_at, last_sync_at, total_events_pushed
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?6)
             ON CONFLICT(device_id) DO UPDATE SET
                device_name = CASE WHEN excluded.device_name != '' THEN excluded.device_name ELSE devices.device_name END,
                platform = CASE WHEN excluded.platform != '' THEN excluded.platform ELSE devices.platform END,
                app_version = CASE WHEN excluded.app_version != '' THEN excluded.app_version ELSE devices.app_version END,
                last_seen_at = MAX(devices.last_seen_at, excluded.last_seen_at),
                last_sync_at = MAX(devices.last_sync_at, excluded.last_sync_at),
                total_events_pushed = devices.total_events_pushed + excluded.total_events_pushed",
            params![
                device_id,
                device_name,
                platform,
                app_version,
                now_ms,
                accepted as i64,
            ],
        )
        .map_err(|e| e.to_string())?;

        if let Some(ref progression) = req.progression {
            merge_progression_in_tx(&tx, progression)?;
        }

        let server_seq: i64 = tx
            .query_row(
                "SELECT COALESCE(MAX(seq), 0) FROM sync_events WHERE epoch = ?1",
                params![effective_epoch as i64],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;

        let devices = list_devices_on_conn(&tx)?;
        tx.commit().map_err(|e| e.to_string())?;

        Ok(PushOutcome::Accepted(PushSuccess {
            accepted,
            duplicates,
            server_seq,
            reset_epoch: effective_epoch,
            devices,
        }))
    }

    pub fn pull_sync(&self, since: i64, limit: usize) -> Result<PullResult, String> {
        let clamped_since = since.max(0);
        let fetch_limit = (limit as i64) + 1;

        let mut raw_rows: Vec<(i64, String)> = Vec::with_capacity(limit.min(5_000));
        let mut has_more = false;
        let reset_epoch: u64;
        let progression: ProgressionSyncState;
        let devices: Vec<DeviceInfo>;
        {
            let conn = self.lock_conn()?;
            reset_epoch = read_reset_epoch(&conn)?;
            {
                let mut stmt = conn
                    .prepare(
                        "SELECT seq, payload_json
                         FROM sync_events
                         WHERE epoch = ?1 AND seq > ?2
                         ORDER BY seq ASC
                         LIMIT ?3",
                    )
                    .map_err(|e| e.to_string())?;
                let iter = stmt
                    .query_map(
                        params![reset_epoch as i64, clamped_since, fetch_limit],
                        |row| Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?)),
                    )
                    .map_err(|e| e.to_string())?;

                for item in iter {
                    let pair = item.map_err(|e| e.to_string())?;
                    if raw_rows.len() == limit {
                        has_more = true;
                        break;
                    }
                    raw_rows.push(pair);
                }
            }
            progression = read_progression(&conn)?;
            devices = list_devices_on_conn(&conn)?;
        }

        // Parse JSON payloads outside the connection lock so concurrent pushes/pulls aren't stalled.
        // Any corrupt row fails the pull before advancing next_seq so clients never skip lost events.
        let mut next_seq = clamped_since;
        let mut events: Vec<Value> = Vec::with_capacity(raw_rows.len());
        for (seq, raw) in raw_rows {
            let val = serde_json::from_str::<Value>(&raw)
                .map_err(|_| format!("corrupt sync_events payload at seq {}", seq))?;
            next_seq = seq;
            events.push(val);
        }

        Ok(PullResult {
            events,
            next_seq,
            has_more,
            reset_epoch,
            progression,
            devices,
        })
    }

    pub fn list_devices(&self) -> Result<Vec<DeviceInfo>, String> {
        let conn = self.lock_conn()?;
        list_devices_on_conn(&conn)
    }

    pub fn checkpoint_wal(&self) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);")
            .map_err(|e| e.to_string())
    }

    pub fn reset_all(&self) -> Result<u64, String> {
        let conn = self.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let current_epoch = read_reset_epoch(&tx)?;
        if current_epoch >= i64::MAX as u64 {
            return Err("reset_epoch overflow: cannot exceed i64::MAX".to_string());
        }
        let next_epoch = current_epoch + 1;
        let prev_started: i64 = tx
            .query_row(
                "SELECT updated_at FROM progression_meta WHERE key = 'growth'",
                [],
                |row| row.get(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .unwrap_or(0);
        let now_ms = chrono::Utc::now().timestamp_millis().max(0);
        let new_started = now_ms.max(prev_started.saturating_add(1));

        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('reset_epoch', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![next_epoch.to_string()],
        )
        .map_err(|e| e.to_string())?;

        tx.execute_batch(
            "
            DELETE FROM sync_events;
            DELETE FROM progression_checkins;
            DELETE FROM progression_claims;
            DELETE FROM progression_unlocks;
            DELETE FROM progression_equipped;
            DELETE FROM progression_meta;
            DELETE FROM progression_rank_exams;
            UPDATE devices SET total_events_pushed = 0;
            ",
        )
        .map_err(|e| e.to_string())?;

        tx.execute(
            "INSERT INTO progression_meta (key, value_json, updated_at)
             VALUES ('growth', '0', ?1)",
            params![new_started],
        )
        .map_err(|e| e.to_string())?;

        tx.commit().map_err(|e| e.to_string())?;
        Ok(next_epoch)
    }
}

fn read_reset_epoch(conn: &Connection) -> Result<u64, String> {
    Ok(conn
        .query_row(
            "SELECT value FROM meta WHERE key = 'reset_epoch'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0))
}

fn list_devices_on_conn(conn: &Connection) -> Result<Vec<DeviceInfo>, String> {
    let mut stmt = conn
        .prepare(
            "SELECT device_id, device_name, platform, app_version,
                    last_seen_at, last_sync_at, total_events_pushed
             FROM devices
             ORDER BY last_sync_at DESC, device_id ASC",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |row| {
            Ok(DeviceInfo {
                device_id: row.get(0)?,
                device_name: row.get(1)?,
                platform: row.get(2)?,
                app_version: row.get(3)?,
                last_seen_at: row.get(4)?,
                last_sync_at: row.get(5)?,
                total_events_pushed: row.get(6)?,
            })
        })
        .map_err(|e| e.to_string())?;

    let mut devices = Vec::new();
    for row in rows {
        devices.push(row.map_err(|e| e.to_string())?);
    }
    Ok(devices)
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    fn sample_event(id: &str, epoch: u64) -> Value {
        serde_json::json!({
            "id": id,
            "ts": 1700000000000i64,
            "sessionId": "sess-1",
            "epoch": epoch,
            "type": "keystroke",
            "bankId": "en-common",
            "expected": "a",
            "actual": "a",
            "correct": true
        })
    }

    #[test]
    fn open_in_dir_applies_wal_and_creates_schema() {
        let dir = std::env::temp_dir().join(format!("st-sync-db-{}", Uuid::new_v4().simple()));
        let db = SyncDb::open_in_dir(&dir).unwrap();
        assert!(dir.join("cloud-sync.db").exists());
        {
            let conn = db.lock_conn().unwrap();
            let mode: String = conn
                .query_row("PRAGMA journal_mode", [], |r| r.get(0))
                .unwrap();
            assert_eq!(mode.to_ascii_lowercase(), "wal");
            let schema_ver: String = conn
                .query_row(
                    "SELECT value FROM meta WHERE key = 'schema_version'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(schema_ver, "1");
        }
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn push_dedup_skips_invalid_items_and_pulls_paginated() {
        let db = SyncDb::open_memory().unwrap();
        let req = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "Office-PC".to_string(),
            platform: "windows".to_string(),
            app_version: "0.6.0".to_string(),
            reset_epoch: 0,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![
                sample_event("e1", 0),
                sample_event("e2", 0),
                sample_event("e1", 0),                  // duplicate in same batch
                Value::String("not-object".to_string()), // invalid
                serde_json::json!({"id": "", "type": "keystroke"}), // missing id
                sample_event("e3", 0),
            ],
            progression: None,
        };

        let PushOutcome::Accepted(res) = db.push_sync(&req, 10_000).unwrap() else {
            panic!("expected accepted");
        };
        assert_eq!(res.accepted, 3);
        assert_eq!(res.duplicates, 1);
        assert_eq!(res.devices.len(), 1);
        assert_eq!(res.devices[0].total_events_pushed, 3);

        // Pull page 1 (limit 2)
        let p1 = db.pull_sync(0, 2).unwrap();
        assert_eq!(p1.events.len(), 2);
        assert!(p1.has_more);
        assert_eq!(p1.events[0]["id"], "e1");
        assert_eq!(p1.events[1]["id"], "e2");

        // Pull page 2
        let p2 = db.pull_sync(p1.next_seq, 2).unwrap();
        assert_eq!(p2.events.len(), 1);
        assert!(!p2.has_more);
        assert_eq!(p2.events[0]["id"], "e3");
    }

    #[test]
    fn epoch_bump_clears_lower_epoch_and_rejects_stale_clients() {
        let db = SyncDb::open_memory().unwrap();

        let push0 = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "0.6.0".to_string(),
            reset_epoch: 0,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![sample_event("old-1", 0)],
            progression: None,
        };
        assert!(matches!(
            db.push_sync(&push0, 1_000).unwrap(),
            PushOutcome::Accepted(_)
        ));

        // Client B bumps epoch to 2
        let push2 = PushRequest {
            device_id: "dev-b".to_string(),
            device_name: "PC-B".to_string(),
            platform: "windows".to_string(),
            app_version: "0.6.0".to_string(),
            reset_epoch: 2,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![sample_event("new-1", 2), sample_event("stale-in-batch", 1)],
            progression: None,
        };
        let PushOutcome::Accepted(res2) = db.push_sync(&push2, 2_000).unwrap() else {
            panic!("expected accepted");
        };
        assert_eq!(res2.reset_epoch, 2);
        assert_eq!(res2.accepted, 1);

        let pull = db.pull_sync(0, 100).unwrap();
        assert_eq!(pull.reset_epoch, 2);
        assert_eq!(pull.events.len(), 1);
        assert_eq!(pull.events[0]["id"], "new-1");

        // Stale client A pushing epoch 1 gets EpochMismatch(2)
        let push_stale = PushRequest {
            reset_epoch: 1,
            ..push0
        };
        match db.push_sync(&push_stale, 3_000).unwrap() {
            PushOutcome::EpochMismatch {
                server_reset_epoch,
                server_growth_started_at,
            } => {
                assert_eq!(server_reset_epoch, 2);
                assert!(server_growth_started_at > 0);
            }
            _ => panic!("expected epoch mismatch"),
        }
    }

    #[test]
    fn epoch_bump_clears_old_progression_prevents_resurrection_and_settles_unlocks() {
        use crate::merge::{
            CheckinSync, ClaimedRewardSync, EquippedItemSync, SyncRankExam, UnlockedItemSync,
        };
        use std::collections::BTreeMap;

        let db = SyncDb::open_memory().unwrap();
        let mut equipped = BTreeMap::new();
        equipped.insert(
            "key_effect".to_string(),
            EquippedItemSync {
                item_id: "soft_glow".to_string(),
                updated_at: 1_000,
            },
        );
        let initial_claims: Vec<ClaimedRewardSync> = (0..53)
            .map(|i| ClaimedRewardSync {
                claim_key: format!("reward:{}", i),
                kind: "achievement".to_string(),
                xp_awarded: 100,
                coins_awarded: 40,
                claimed_at: 1_000 + i,
            })
            .collect();
        let initial_prog = ProgressionSyncState {
            growth_started_at: 0,
            growth_coin_credit: 0,
            consumable_spent: 180,
            checkins: vec![CheckinSync {
                date: "2026-12-27".to_string(),
                claimed_at: 1_000,
                xp_awarded: 60,
                coins_awarded: 20,
                streak_day: 1,
                used_shield: false,
            }],
            claimed_rewards: initial_claims,
            unlocked_items: vec![UnlockedItemSync {
                item_id: "soft_glow".to_string(),
                category: "key_effect".to_string(),
                cost_coins: 160,
                unlocked_at: 1_000,
            }],
            equipped_items: equipped,
            streak_shields: Default::default(),
            passed_exams: vec![SyncRankExam {
                target_tier_id: "silver".to_string(),
                passed_at: 1_000,
                best_cpm: 120.0,
                best_accuracy: 0.92,
            }],
        };

        let push_ep0 = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "1.2.2".to_string(),
            reset_epoch: 0,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![sample_event("e-0", 0)],
            progression: Some(initial_prog.clone()),
        };
        assert!(matches!(
            db.push_sync(&push_ep0, 2_000).unwrap(),
            PushOutcome::Accepted(_)
        ));

        // Device A clears locally (epoch 1, growth_started_at = 5000, settled credit = 160 + 180)
        let cleared_prog = ProgressionSyncState {
            growth_started_at: 5_000,
            growth_coin_credit: 340,
            consumable_spent: 180,
            checkins: vec![],
            claimed_rewards: vec![],
            unlocked_items: initial_prog.unlocked_items.clone(),
            equipped_items: initial_prog.equipped_items.clone(),
            streak_shields: Default::default(),
            passed_exams: vec![],
        };
        let push_ep1 = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "1.2.2".to_string(),
            reset_epoch: 1,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![],
            progression: Some(cleared_prog),
        };
        assert!(matches!(
            db.push_sync(&push_ep1, 5_000).unwrap(),
            PushOutcome::Accepted(_)
        ));

        // Verify old events, checkins, claims, exams are wiped while unlocks & equipped survive
        let pulled = db.pull_sync(0, 100).unwrap();
        assert_eq!(pulled.reset_epoch, 1);
        assert!(pulled.events.is_empty());
        assert_eq!(pulled.progression.growth_started_at, 5_000);
        assert_eq!(pulled.progression.growth_coin_credit, 340);
        assert_eq!(pulled.progression.consumable_spent, 180);
        assert!(pulled.progression.checkins.is_empty());
        assert!(pulled.progression.claimed_rewards.is_empty());
        assert!(pulled.progression.passed_exams.is_empty());
        assert_eq!(pulled.progression.unlocked_items.len(), 1);
        assert_eq!(pulled.progression.unlocked_items[0].item_id, "soft_glow");
        assert_eq!(
            pulled.progression.equipped_items["key_effect"].item_id,
            "soft_glow"
        );

        // Even if a client at epoch 1 pushes stale growth_started_at=0 progression, it cannot resurrect
        let stale_prog_push = PushRequest {
            device_id: "dev-b".to_string(),
            device_name: "PC-B".to_string(),
            platform: "windows".to_string(),
            app_version: "1.2.2".to_string(),
            reset_epoch: 1,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![],
            progression: Some(initial_prog),
        };
        assert!(matches!(
            db.push_sync(&stale_prog_push, 6_000).unwrap(),
            PushOutcome::Accepted(_)
        ));
        let pulled2 = db.pull_sync(0, 100).unwrap();
        assert!(pulled2.progression.checkins.is_empty());
        assert!(pulled2.progression.claimed_rewards.is_empty());
        assert!(pulled2.progression.passed_exams.is_empty());
        assert_eq!(pulled2.progression.unlocked_items.len(), 1);

        // Epoch bump with progression=None advances growth_started_at strictly and settles unlocked cost
        let push_ep2_none = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "1.2.2".to_string(),
            reset_epoch: 2,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![],
            progression: None,
        };
        assert!(matches!(
            db.push_sync(&push_ep2_none, 7_000).unwrap(),
            PushOutcome::Accepted(_)
        ));
        let pulled3 = db.pull_sync(0, 100).unwrap();
        assert_eq!(pulled3.reset_epoch, 2);
        assert_eq!(pulled3.progression.growth_started_at, 7_000);
        assert_eq!(pulled3.progression.growth_coin_credit, 340);
        assert_eq!(pulled3.progression.consumable_spent, 180);
        assert_eq!(pulled3.progression.unlocked_items.len(), 1);
    }

    #[test]
    fn pull_sync_fails_on_corrupt_mid_batch_event_and_recovers_after_repair() {
        let db = SyncDb::open_memory().unwrap();
        let req = PushRequest {
            device_id: "dev-corrupt".to_string(),
            device_name: "PC-Corrupt".to_string(),
            platform: "windows".to_string(),
            app_version: "1.4.0".to_string(),
            reset_epoch: 0,
            growth_started_at: None,
            growth_coin_credit: None,
            events: vec![
                sample_event("e-1", 0),
                sample_event("e-2", 0),
                sample_event("e-3", 0),
            ],
            progression: None,
        };
        assert!(matches!(
            db.push_sync(&req, 1_000).unwrap(),
            PushOutcome::Accepted(_)
        ));

        // Corrupt the middle row (seq = 2) directly in SQLite.
        let secret_bad_payload = "{corrupt-secret-raw-payload";
        {
            let conn = db.lock_conn().unwrap();
            let updated = conn
                .execute(
                    "UPDATE sync_events SET payload_json = ?1 WHERE seq = 2",
                    params![secret_bad_payload],
                )
                .unwrap();
            assert_eq!(updated, 1);
        }

        // Pull must fail with an explicit error referencing seq 2 without leaking raw payload text.
        let err = db.pull_sync(0, 10).unwrap_err();
        assert!(err.contains("seq 2"), "expected error to mention seq 2, got: {}", err);
        assert!(
            !err.contains("corrupt-secret-raw-payload"),
            "error must not leak raw payload: {}",
            err
        );

        // Repair the middle row and retry from the original cursor (since = 0).
        let repaired_json = serde_json::to_string(&sample_event("e-2", 0)).unwrap();
        {
            let conn = db.lock_conn().unwrap();
            let updated = conn
                .execute(
                    "UPDATE sync_events SET payload_json = ?1 WHERE seq = 2",
                    params![repaired_json],
                )
                .unwrap();
            assert_eq!(updated, 1);
        }

        let pulled = db.pull_sync(0, 10).unwrap();
        assert_eq!(pulled.events.len(), 3);
        let ids: Vec<&str> = pulled
            .events
            .iter()
            .filter_map(|v| v.get("id").and_then(|x| x.as_str()))
            .collect();
        assert_eq!(ids, vec!["e-1", "e-2", "e-3"]);
        assert_eq!(pulled.next_seq, 3);
        assert!(!pulled.has_more);
    }

    #[test]
    fn reset_all_sets_strictly_monotonic_growth_timestamp() {
        let db = SyncDb::open_memory().unwrap();

        let e1 = db.reset_all().unwrap();
        assert_eq!(e1, 1);
        let p1 = db.pull_sync(0, 10).unwrap();
        assert!(p1.progression.growth_started_at > 0);
        assert_eq!(p1.progression.growth_coin_credit, 0);

        let e2 = db.reset_all().unwrap();
        assert_eq!(e2, 2);
        let p2 = db.pull_sync(0, 10).unwrap();
        assert!(p2.progression.growth_started_at > p1.progression.growth_started_at);
        assert_eq!(p2.progression.growth_coin_credit, 0);

        // Even if previous growth timestamp was ahead of wall clock, reset stays strictly monotonic.
        let future_ts = p2.progression.growth_started_at.max(9_999_999_999_999i64);
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT OR REPLACE INTO progression_meta (key, value_json, updated_at)
                 VALUES ('growth', '500', ?1)",
                params![future_ts],
            )
            .unwrap();
        let e3 = db.reset_all().unwrap();
        assert_eq!(e3, 3);
        let p3 = db.pull_sync(0, 10).unwrap();
        assert_eq!(p3.progression.growth_started_at, future_ts + 1);
        assert_eq!(p3.progression.growth_coin_credit, 0);
    }

    #[test]
    fn multi_batch_epoch_bump_preserves_growth_started_at_and_normalizes_event_epoch() {
        use crate::merge::CheckinSync;

        let db = SyncDb::open_memory().unwrap();

        // Batch 1 arrives at server_now = 9_000 with progression=None but explicit growthStartedAt=5_000.
        let batch1 = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "1.4.1".to_string(),
            reset_epoch: 2,
            growth_started_at: Some(5_000),
            growth_coin_credit: Some(320),
            events: vec![
                serde_json::json!({ "id": "omitted", "ts": 5001, "type": "keystroke" }),
                serde_json::json!({ "id": "null-ep", "ts": 5002, "type": "keystroke", "epoch": null }),
                serde_json::json!({ "id": "bad-str", "ts": 5003, "type": "keystroke", "epoch": "2" }),
                serde_json::json!({ "id": "bad-neg", "ts": 5004, "type": "keystroke", "epoch": -1 }),
                serde_json::json!({ "id": "bad-future", "ts": 5005, "type": "keystroke", "epoch": 3 }),
                serde_json::json!({ "id": "bad-old", "ts": 5006, "type": "keystroke", "epoch": 1 }),
                serde_json::json!({ "id": "bad-overflow", "ts": 5007, "type": "keystroke", "epoch": u64::MAX }),
                sample_event("exact", 2),
            ],
            progression: None,
        };
        let PushOutcome::Accepted(res1) = db.push_sync(&batch1, 9_000).unwrap() else {
            panic!("expected accepted");
        };
        assert_eq!(res1.accepted, 3);

        // Verify server persisted growth_started_at=5_000 (NOT server_now=9_000) and normalized missing/null epochs.
        let mid = db.pull_sync(0, 100).unwrap();
        assert_eq!(mid.progression.growth_started_at, 5_000);
        assert_eq!(mid.progression.growth_coin_credit, 320);
        assert_eq!(mid.events.len(), 3);
        for ev in &mid.events {
            assert_eq!(ev["epoch"], 2, "event {} must carry normalized epoch 2", ev["id"]);
        }

        // Batch 2 arrives carrying progression with growth_started_at=5_000 and post-clear checkin.
        let batch2 = PushRequest {
            device_id: "dev-a".to_string(),
            device_name: "PC-A".to_string(),
            platform: "windows".to_string(),
            app_version: "1.4.1".to_string(),
            reset_epoch: 2,
            growth_started_at: Some(5_000),
            growth_coin_credit: Some(320),
            events: vec![],
            progression: Some(ProgressionSyncState {
                growth_started_at: 5_000,
                growth_coin_credit: 320,
                checkins: vec![CheckinSync {
                    date: "2026-12-28".to_string(),
                    claimed_at: 5_100,
                    xp_awarded: 60,
                    coins_awarded: 20,
                    streak_day: 1,
                    used_shield: false,
                }],
                ..Default::default()
            }),
        };
        assert!(matches!(
            db.push_sync(&batch2, 9_500).unwrap(),
            PushOutcome::Accepted(_)
        ));
        let final_pull = db.pull_sync(0, 100).unwrap();
        assert_eq!(final_pull.progression.checkins.len(), 1);
        assert_eq!(final_pull.progression.checkins[0].date, "2026-12-28");

        // u64::MAX reset_epoch must be rejected inside db::push_sync.
        let overflow_req = PushRequest {
            reset_epoch: u64::MAX,
            ..batch2
        };
        assert!(db.push_sync(&overflow_req, 10_000).is_err());
    }
}
