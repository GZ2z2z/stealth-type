use crate::progression::CachedProgression;
use crate::wordbanks::CachedWeakDrill;
use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, MutexGuard};

pub fn get_data_dir() -> PathBuf {
    if let Ok(custom) = std::env::var("STEALTH_TYPE_HOME") {
        let trimmed = custom.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    dirs::home_dir()
        .unwrap_or_else(|| PathBuf::from("."))
        .join(".stealth-type")
}

pub struct AppDb {
    pub conn: Mutex<Connection>,
    pub io_lock: Mutex<()>,
    pub sync_lock: Mutex<()>,
    pub db_path: PathBuf,
    data_version: AtomicU64,
    progression_version: AtomicU64,
    pub(crate) weak_drill_cache: Mutex<Option<CachedWeakDrill>>,
    pub(crate) progression_cache: Mutex<Option<CachedProgression>>,
}

fn ensure_column(
    conn: &Connection,
    table: &'static str,
    column: &'static str,
    definition: &'static str,
) -> rusqlite::Result<()> {
    let pragma_sql = format!("PRAGMA table_info({})", table);
    let mut stmt = conn.prepare(&pragma_sql)?;
    let exists = stmt
        .query_map([], |row| row.get::<_, String>(1))?
        .collect::<rusqlite::Result<Vec<_>>>()?
        .iter()
        .any(|name| name == column);
    if !exists {
        let alter_sql = format!("ALTER TABLE {} ADD COLUMN {} {}", table, column, definition);
        conn.execute(&alter_sql, [])?;
    }
    Ok(())
}

impl AppDb {
    pub fn open_in_dir(data_dir: &Path) -> Result<Self, String> {
        fs::create_dir_all(data_dir)
            .map_err(|e| format!("failed to create data dir {}: {}", data_dir.display(), e))?;
        let db_path = data_dir.join("stats.db");
        let conn = Connection::open(&db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "
            PRAGMA auto_vacuum = INCREMENTAL;
            PRAGMA journal_mode = WAL;
            PRAGMA synchronous = NORMAL;
            PRAGMA busy_timeout = 5000;
            PRAGMA cache_size = -16000;
            PRAGMA temp_store = MEMORY;
            PRAGMA wal_autocheckpoint = 1000;
            ",
        )
        .map_err(|e| e.to_string())?;
        let db = Self {
            conn: Mutex::new(conn),
            io_lock: Mutex::new(()),
            sync_lock: Mutex::new(()),
            db_path,
            data_version: AtomicU64::new(0),
            progression_version: AtomicU64::new(0),
            weak_drill_cache: Mutex::new(None),
            progression_cache: Mutex::new(None),
        };
        db.init_schema().map_err(|e| e.to_string())?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        conn.execute_batch(
            "
            PRAGMA auto_vacuum = INCREMENTAL;
            PRAGMA temp_store = MEMORY;
            ",
        )?;
        let db = Self {
            conn: Mutex::new(conn),
            io_lock: Mutex::new(()),
            sync_lock: Mutex::new(()),
            db_path: PathBuf::from(":memory:"),
            data_version: AtomicU64::new(0),
            progression_version: AtomicU64::new(0),
            weak_drill_cache: Mutex::new(None),
            progression_cache: Mutex::new(None),
        };
        db.init_schema()?;
        Ok(db)
    }

    pub fn lock_conn(&self) -> Result<MutexGuard<'_, Connection>, String> {
        self.conn
            .lock()
            .map_err(|_| "database connection mutex poisoned".to_string())
    }

    pub fn lock_io(&self) -> Result<MutexGuard<'_, ()>, String> {
        self.io_lock
            .lock()
            .map_err(|_| "database I/O mutex poisoned".to_string())
    }

    pub fn lock_sync(&self) -> Result<MutexGuard<'_, ()>, String> {
        self.sync_lock
            .lock()
            .map_err(|_| "cloud sync mutex poisoned".to_string())
    }

    pub fn data_version(&self) -> u64 {
        self.data_version.load(Ordering::Acquire)
    }

    pub fn progression_version(&self) -> u64 {
        self.progression_version.load(Ordering::Acquire)
    }

    pub(crate) fn invalidate_progression_cache(&self) {
        self.progression_version.fetch_add(1, Ordering::AcqRel);
        if let Ok(mut guard) = self.progression_cache.lock() {
            *guard = None;
        }
    }

    pub fn bump_data_version(&self) -> u64 {
        let next = self.data_version.fetch_add(1, Ordering::AcqRel) + 1;
        self.invalidate_progression_cache();
        next
    }

    pub fn wal_checkpoint(&self) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute_batch("PRAGMA wal_checkpoint(PASSIVE);")
            .map_err(|e| e.to_string())
    }

    pub fn init_schema(&self) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute_batch(
            "
            CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                started_at INTEGER NOT NULL,
                ended_at INTEGER,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                bank_id TEXT NOT NULL,
                bank_name TEXT NOT NULL,
                language_id TEXT NOT NULL DEFAULT '',
                total_chars INTEGER NOT NULL DEFAULT 0,
                total_keystrokes INTEGER NOT NULL DEFAULT 0,
                error_count INTEGER NOT NULL DEFAULT 0,
                corrected_count INTEGER NOT NULL DEFAULT 0,
                avg_cpm REAL NOT NULL DEFAULT 0,
                avg_wpm REAL NOT NULL DEFAULT 0,
                accuracy REAL NOT NULL DEFAULT 1,
                keystroke_accuracy REAL NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS keystrokes (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                ts INTEGER NOT NULL,
                bank_id TEXT NOT NULL,
                line_id TEXT NOT NULL,
                idx INTEGER NOT NULL,
                expected TEXT NOT NULL,
                actual TEXT NOT NULL,
                correct INTEGER NOT NULL,
                was_corrected INTEGER NOT NULL,
                finger TEXT NOT NULL,
                shift_finger TEXT,
                possible_shift_miss INTEGER NOT NULL DEFAULT 0,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                bigram TEXT,
                same_finger INTEGER NOT NULL DEFAULT 0,
                token_text TEXT
            );

            CREATE TABLE IF NOT EXISTS lines (
                id TEXT PRIMARY KEY,
                session_id TEXT NOT NULL,
                ts INTEGER NOT NULL,
                bank_id TEXT NOT NULL,
                prompt_text TEXT NOT NULL,
                target_text TEXT NOT NULL,
                char_count INTEGER NOT NULL,
                hanzi_count INTEGER NOT NULL DEFAULT 0,
                total_keystrokes INTEGER NOT NULL,
                error_count INTEGER NOT NULL,
                corrected_count INTEGER NOT NULL,
                duration_ms INTEGER NOT NULL,
                cpm REAL NOT NULL,
                wpm REAL NOT NULL,
                accuracy REAL NOT NULL,
                keystroke_accuracy REAL NOT NULL,
                avg_error_lag REAL NOT NULL DEFAULT 0,
                line_id TEXT
            );

            CREATE TABLE IF NOT EXISTS checkins (
                date TEXT PRIMARY KEY,
                claimed_at INTEGER NOT NULL,
                xp_awarded INTEGER NOT NULL,
                coins_awarded INTEGER NOT NULL,
                streak_day INTEGER NOT NULL,
                used_shield INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS claimed_rewards (
                claim_key TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                xp_awarded INTEGER NOT NULL,
                coins_awarded INTEGER NOT NULL,
                claimed_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS unlocked_items (
                item_id TEXT PRIMARY KEY,
                category TEXT NOT NULL,
                cost_coins INTEGER NOT NULL,
                unlocked_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS equipped_items (
                slot TEXT PRIMARY KEY,
                item_id TEXT NOT NULL,
                updated_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS sync_outbox (
                seq INTEGER PRIMARY KEY AUTOINCREMENT,
                event_id TEXT UNIQUE NOT NULL,
                epoch INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS rank_exams (
                target_tier_id TEXT PRIMARY KEY,
                passed_at INTEGER NOT NULL,
                best_cpm REAL NOT NULL,
                best_accuracy REAL NOT NULL
            );
            ",
        )?;

        // Checked, idempotent column migrations for existing stats.db files (v0.3–v0.5)
        ensure_column(&conn, "keystrokes", "bigram", "TEXT")?;
        ensure_column(
            &conn,
            "keystrokes",
            "same_finger",
            "INTEGER NOT NULL DEFAULT 0",
        )?;
        ensure_column(&conn, "keystrokes", "token_text", "TEXT")?;
        ensure_column(&conn, "lines", "avg_error_lag", "REAL NOT NULL DEFAULT 0")?;
        ensure_column(&conn, "lines", "line_id", "TEXT")?;

        // Composite & covering indexes matching all hot queries in stats.rs & wordbanks.rs
        conn.execute_batch(
            "
            DROP INDEX IF EXISTS idx_keystrokes_ts;
            DROP INDEX IF EXISTS idx_keystrokes_expected;
            DROP INDEX IF EXISTS idx_keystrokes_finger;
            DROP INDEX IF EXISTS idx_lines_session;

            CREATE INDEX IF NOT EXISTS idx_keystrokes_ts_idx
                ON keystrokes(ts DESC, idx DESC);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_ts_bigram
                ON keystrokes(ts, bigram) WHERE bigram IS NOT NULL;
            CREATE INDEX IF NOT EXISTS idx_keystrokes_expected_err
                ON keystrokes(expected, correct, possible_shift_miss, finger);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_finger_err
                ON keystrokes(finger, correct);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_session
                ON keystrokes(session_id);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_sess_line_shift
                ON keystrokes(session_id, line_id, possible_shift_miss);
            -- Cover the correlated lookup for lines that need bigram reconstruction.
            CREATE INDEX IF NOT EXISTS idx_keystrokes_legacy_pairs
                ON keystrokes(session_id, line_id, ts) WHERE bigram IS NULL AND idx > 0;

            CREATE INDEX IF NOT EXISTS idx_lines_ts
                ON lines(ts);
            CREATE INDEX IF NOT EXISTS idx_lines_bank
                ON lines(bank_id);
            CREATE INDEX IF NOT EXISTS idx_lines_session_ts
                ON lines(session_id, ts);
            CREATE INDEX IF NOT EXISTS idx_lines_line_id
                ON lines(line_id);

            CREATE INDEX IF NOT EXISTS idx_sessions_started
                ON sessions(started_at);
            CREATE INDEX IF NOT EXISTS idx_sessions_bank_started
                ON sessions(bank_id, started_at);
            CREATE INDEX IF NOT EXISTS idx_sync_outbox_epoch_seq
                ON sync_outbox(epoch, seq);
            CREATE INDEX IF NOT EXISTS idx_sync_outbox_seq_epoch
                ON sync_outbox(seq, epoch);
            ",
        )?;
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> Result<Option<String>, String> {
        let conn = self.lock_conn()?;
        conn.query_row(
            "SELECT value FROM meta WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
        .map_err(|e| e.to_string())
    }

    pub fn set_meta(&self, key: &str, value: &str) -> Result<(), String> {
        let conn = self.lock_conn()?;
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )
        .map_err(|e| e.to_string())?;
        drop(conn);
        if matches!(
            key,
            "streak_shields_count"
                | "streak_shields_updated_at"
                | "coins_spent"
                | "growth_started_at"
                | "growth_coin_credit"
                | "reset_epoch"
                | "daily_goal_chars"
                | "daily_goal_minutes"
        ) {
            self.invalidate_progression_cache();
        }
        Ok(())
    }

    pub fn get_reset_epoch(&self) -> Result<u64, String> {
        Ok(self
            .get_meta("reset_epoch")?
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0))
    }

    pub fn clear_all(&self) -> Result<u64, String> {
        self.clear_all_to_epoch(None)
    }

    pub fn clear_all_to_epoch(&self, target_epoch: Option<u64>) -> Result<u64, String> {
        let conn = self.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        // Snapshot growth period & already-spent costs BEFORE deleting anything so
        // preserved owned items and past consumables settle cleanly to balance = 0.
        let old_growth_started_at: i64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'growth_started_at'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        let unlocked_spent: i64 = tx
            .query_row(
                "SELECT COALESCE(SUM(cost_coins), 0) FROM unlocked_items",
                [],
                |row| row.get(0),
            )
            .map_err(|e| e.to_string())?;
        let consumable_spent: i64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'coins_spent'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);
        let now_ms = chrono::Utc::now().timestamp_millis().max(0);
        let new_growth_started_at = now_ms.max(old_growth_started_at.saturating_add(1));
        let settled_coin_credit = unlocked_spent
            .max(0)
            .saturating_add(consumable_spent.max(0));

        tx.execute("DELETE FROM keystrokes", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM lines", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM sessions", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM checkins", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM claimed_rewards", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM sync_outbox", [])
            .map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM rank_exams", [])
            .map_err(|e| e.to_string())?;
        let _ = tx.execute("DELETE FROM exam_tickets", []);
        let current: u64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'reset_epoch'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()
            .map_err(|e| e.to_string())?
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let next_epoch = match target_epoch {
            Some(ep) => ep.max(current),
            None => current + 1,
        };
        let new_started_str = new_growth_started_at.to_string();
        let settled_credit_str = settled_coin_credit.to_string();
        for (k, v) in [
            ("growth_started_at", new_started_str.as_str()),
            ("growth_coin_credit", settled_credit_str.as_str()),
            ("events_offset", "0"),
            ("sync_last_pushed_seq", "0"),
            ("sync_last_pulled_seq", "0"),
        ] {
            tx.execute(
                "INSERT INTO meta (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                params![k, v],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('reset_epoch', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![next_epoch.to_string()],
        )
        .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        let _ = conn.execute_batch("PRAGMA incremental_vacuum;");
        let _ = conn.execute_batch("PRAGMA wal_checkpoint(TRUNCATE);");
        drop(conn);
        self.bump_data_version();
        Ok(next_epoch)
    }

    pub fn backup_to_path(&self, dest: &Path) -> Result<(), String> {
        {
            let conn = self.lock_conn()?;
            let dest_str = dest.to_string_lossy().to_string();
            conn.execute("VACUUM INTO ?1", params![dest_str])
                .map_err(|e| e.to_string())?;
        }
        // Scrub bearer sync token from exported/pre-realign backup files with
        // secure_delete enabled so raw token bytes are zeroed out of SQLite freeblocks.
        let scrub_res = Connection::open(dest)
            .and_then(|backup_conn| {
                backup_conn.execute_batch(
                    "PRAGMA secure_delete = ON; DELETE FROM meta WHERE key = 'sync_token';",
                )
            })
            .map_err(|e| format!("failed to scrub sync_token from backup: {}", e));
        if let Err(err) = scrub_res {
            let _ = fs::remove_file(dest);
            return Err(err);
        }
        Ok(())
    }

    pub fn backup_to_dir(&self, data_dir: &Path) -> Result<PathBuf, String> {
        let backup_dir = data_dir.join("backups");
        fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;
        let ts = chrono::Local::now().format("%Y%m%d-%H%M%S-%3f");
        let candidate = backup_dir.join(format!("stats-pre-realign-{}.db", ts));
        let dest = if !candidate.exists() {
            candidate
        } else {
            let suffix = &uuid::Uuid::new_v4().simple().to_string()[..6];
            backup_dir.join(format!("stats-pre-realign-{}-{}.db", ts, suffix))
        };
        self.backup_to_path(&dest)?;
        Ok(dest)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use uuid::Uuid;

    #[test]
    fn schema_is_idempotent_and_meta_roundtrips() {
        let db = AppDb::open_memory().unwrap();
        db.init_schema().unwrap();
        assert_eq!(db.get_meta("missing").unwrap(), None);
        db.set_meta("theme", "dark").unwrap();
        assert_eq!(db.get_meta("theme").unwrap().as_deref(), Some("dark"));
        db.set_meta("theme", "light").unwrap();
        assert_eq!(db.get_meta("theme").unwrap().as_deref(), Some("light"));
    }

    #[test]
    fn legacy_db_migrates_missing_columns_and_indexes() {
        let conn = Connection::open_in_memory().unwrap();
        // Simulate pre-v0.3 schema without bigram/same_finger/token_text/avg_error_lag/line_id
        conn.execute_batch(
            "
            CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            CREATE TABLE sessions (
                id TEXT PRIMARY KEY, started_at INTEGER NOT NULL, ended_at INTEGER,
                duration_ms INTEGER NOT NULL DEFAULT 0, bank_id TEXT NOT NULL, bank_name TEXT NOT NULL,
                language_id TEXT NOT NULL DEFAULT '', total_chars INTEGER NOT NULL DEFAULT 0,
                total_keystrokes INTEGER NOT NULL DEFAULT 0, error_count INTEGER NOT NULL DEFAULT 0,
                corrected_count INTEGER NOT NULL DEFAULT 0, avg_cpm REAL NOT NULL DEFAULT 0,
                avg_wpm REAL NOT NULL DEFAULT 0, accuracy REAL NOT NULL DEFAULT 1,
                keystroke_accuracy REAL NOT NULL DEFAULT 1
            );
            CREATE TABLE keystrokes (
                id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ts INTEGER NOT NULL,
                bank_id TEXT NOT NULL, line_id TEXT NOT NULL, idx INTEGER NOT NULL,
                expected TEXT NOT NULL, actual TEXT NOT NULL, correct INTEGER NOT NULL,
                was_corrected INTEGER NOT NULL, finger TEXT NOT NULL, shift_finger TEXT,
                possible_shift_miss INTEGER NOT NULL DEFAULT 0, latency_ms INTEGER NOT NULL DEFAULT 0
            );
            CREATE TABLE lines (
                id TEXT PRIMARY KEY, session_id TEXT NOT NULL, ts INTEGER NOT NULL,
                bank_id TEXT NOT NULL, prompt_text TEXT NOT NULL, target_text TEXT NOT NULL,
                char_count INTEGER NOT NULL, hanzi_count INTEGER NOT NULL DEFAULT 0,
                total_keystrokes INTEGER NOT NULL, error_count INTEGER NOT NULL,
                corrected_count INTEGER NOT NULL, duration_ms INTEGER NOT NULL,
                cpm REAL NOT NULL, wpm REAL NOT NULL, accuracy REAL NOT NULL,
                keystroke_accuracy REAL NOT NULL
            );
            CREATE INDEX idx_keystrokes_ts ON keystrokes(ts);
            ",
        )
        .unwrap();

        let db = AppDb {
            conn: Mutex::new(conn),
            io_lock: Mutex::new(()),
            sync_lock: Mutex::new(()),
            db_path: PathBuf::from(":memory:"),
            data_version: AtomicU64::new(0),
            progression_version: AtomicU64::new(0),
            weak_drill_cache: Mutex::new(None),
            progression_cache: Mutex::new(None),
        };
        db.init_schema().unwrap();
        db.init_schema().unwrap(); // idempotent

        let conn = db.lock_conn().unwrap();
        let ks_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(keystrokes)")
            .unwrap()
            .query_map([], |r| r.get(1))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert!(ks_cols.contains(&"bigram".to_string()));
        assert!(ks_cols.contains(&"same_finger".to_string()));
        assert!(ks_cols.contains(&"token_text".to_string()));

        let line_cols: Vec<String> = conn
            .prepare("PRAGMA table_info(lines)")
            .unwrap()
            .query_map([], |r| r.get(1))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert!(line_cols.contains(&"avg_error_lag".to_string()));
        assert!(line_cols.contains(&"line_id".to_string()));
    }

    #[test]
    fn clear_all_empties_tables_resets_offset_and_bumps_epoch_and_version() {
        let db = AppDb::open_memory().unwrap();
        let v0 = db.data_version();
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO sessions (id, started_at, bank_id, bank_name) VALUES ('s1', 100, 'zh-common', '中文常用')",
                [],
            ).unwrap();
            conn.execute(
                "INSERT INTO keystrokes (id, session_id, ts, bank_id, line_id, idx, expected, actual, correct, was_corrected, finger)
                 VALUES ('k1', 's1', 101, 'zh-common', 'l1', 0, 'z', 'z', 1, 0, '左1')",
                [],
            ).unwrap();
        }
        db.set_meta("events_offset", "512").unwrap();

        let e1 = db.clear_all().unwrap();
        assert_eq!(e1, 1);
        assert!(db.data_version() > v0);
        assert_eq!(db.get_meta("events_offset").unwrap().as_deref(), Some("0"));
        assert_eq!(db.get_reset_epoch().unwrap(), 1);

        let conn = db.lock_conn().unwrap();
        let sc: i64 = conn
            .query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0))
            .unwrap();
        let kc: i64 = conn
            .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
            .unwrap();
        drop(conn);
        assert_eq!(sc, 0);
        assert_eq!(kc, 0);

        let e2 = db.clear_all().unwrap();
        assert_eq!(e2, 2);
    }

    #[test]
    fn clear_all_clears_progression_and_outbox_while_preserving_sync_config() {
        let db = AppDb::open_memory().unwrap();
        db.set_meta("sync_server_url", "http://127.0.0.1:37890")
            .unwrap();
        db.set_meta("sync_token", "tok-123").unwrap();
        db.set_meta("sync_device_id", "dev-1").unwrap();
        db.set_meta("sync_device_name", "Work-PC").unwrap();
        db.set_meta("sync_last_pushed_seq", "42").unwrap();
        db.set_meta("sync_last_pulled_seq", "99").unwrap();
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO checkins (date, claimed_at, xp_awarded, coins_awarded, streak_day, used_shield)
                 VALUES ('2026-12-26', 1000, 60, 20, 1, 0)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                 VALUES ('milestone:ms_keys_1k', 'milestone', 100, 40, 1000)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                 VALUES ('ev-1', 0, '{}', 1000)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO rank_exams (target_tier_id, passed_at, best_cpm, best_accuracy)
                 VALUES ('silver', 1000, 125.0, 0.94)",
                [],
            )
            .unwrap();
        }

        let ep = db.clear_all().unwrap();
        assert_eq!(ep, 1);

        assert_eq!(
            db.get_meta("sync_server_url").unwrap().as_deref(),
            Some("http://127.0.0.1:37890")
        );
        assert_eq!(
            db.get_meta("sync_token").unwrap().as_deref(),
            Some("tok-123")
        );
        assert_eq!(
            db.get_meta("sync_device_id").unwrap().as_deref(),
            Some("dev-1")
        );
        assert_eq!(
            db.get_meta("sync_device_name").unwrap().as_deref(),
            Some("Work-PC")
        );
        assert_eq!(
            db.get_meta("sync_last_pushed_seq").unwrap().as_deref(),
            Some("0")
        );
        assert_eq!(
            db.get_meta("sync_last_pulled_seq").unwrap().as_deref(),
            Some("0")
        );

        let conn = db.lock_conn().unwrap();
        for table in ["checkins", "claimed_rewards", "sync_outbox", "rank_exams"] {
            let cnt: i64 = conn
                .query_row(&format!("SELECT COUNT(*) FROM {}", table), [], |r| r.get(0))
                .unwrap();
            assert_eq!(cnt, 0, "table {} should be empty after clear_all", table);
        }
    }

    #[test]
    fn clear_all_advances_growth_started_at_and_settles_preserved_item_costs() {
        let db = AppDb::open_memory().unwrap();
        db.set_meta("growth_started_at", "1000").unwrap();
        db.set_meta("coins_spent", "50").unwrap();
        {
            let conn = db.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                 VALUES ('soft_glow', 'key_effect', 160, 1200)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO equipped_items (slot, item_id, updated_at)
                 VALUES ('key_effect', 'soft_glow', 1200)",
                [],
            )
            .unwrap();
        }

        let ep1 = db.clear_all().unwrap();
        assert_eq!(ep1, 1);
        let started1: i64 = db
            .get_meta("growth_started_at")
            .unwrap()
            .unwrap()
            .parse()
            .unwrap();
        assert!(started1 > 1000, "growth_started_at must strictly advance");
        assert_eq!(
            db.get_meta("growth_coin_credit").unwrap().as_deref(),
            Some("210")
        );

        let ep2 = db.clear_all().unwrap();
        assert_eq!(ep2, 2);
        let started2: i64 = db
            .get_meta("growth_started_at")
            .unwrap()
            .unwrap()
            .parse()
            .unwrap();
        assert!(
            started2 > started1,
            "consecutive clears must stay strictly monotonic"
        );
        assert_eq!(
            db.get_meta("growth_coin_credit").unwrap().as_deref(),
            Some("210")
        );

        // backup_to_dir creates a readable snapshot under data_dir/backups
        let dir = std::env::temp_dir().join(format!("st-db-bakdir-{}", Uuid::new_v4().simple()));
        let snap = db.backup_to_dir(&dir).unwrap();
        assert!(snap.exists());
        assert_eq!(
            snap.parent().and_then(|p| p.file_name()).and_then(|n| n.to_str()),
            Some("backups")
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn open_in_dir_applies_pragmas_and_parameterized_backup_handles_special_chars() {
        let dir = std::env::temp_dir().join(format!("st-db-'quoted'-{}", Uuid::new_v4().simple()));
        let db = AppDb::open_in_dir(&dir).unwrap();
        {
            let conn = db.lock_conn().unwrap();
            let timeout: i64 = conn
                .query_row("PRAGMA busy_timeout;", [], |r| r.get(0))
                .unwrap();
            assert_eq!(timeout, 5000);
            let mode: String = conn
                .query_row("PRAGMA journal_mode;", [], |r| r.get(0))
                .unwrap();
            assert_eq!(mode.to_lowercase(), "wal");
        }
        db.set_meta("theme", "dark").unwrap();
        db.set_meta("sync_token", "secret-bearer-token-do-not-backup")
            .unwrap();

        let backup_dest = dir.join("backup's-snapshot.db");
        db.backup_to_path(&backup_dest).unwrap();
        assert!(backup_dest.exists());

        let check_conn = Connection::open(&backup_dest).unwrap();
        let theme: String = check_conn
            .query_row("SELECT value FROM meta WHERE key = 'theme'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(theme, "dark");
        let leaked_token: Option<String> = check_conn
            .query_row("SELECT value FROM meta WHERE key = 'sync_token'", [], |r| {
                r.get(0)
            })
            .optional()
            .unwrap();
        assert_eq!(
            leaked_token, None,
            "backup_to_path must scrub sync_token from snapshot DBs"
        );
        drop(check_conn);
        // Raw file bytes must also have zero remnants of the deleted bearer token.
        let raw_backup = fs::read(&backup_dest).unwrap();
        let needle = b"secret-bearer-token-do-not-backup";
        assert!(
            !raw_backup.windows(needle.len()).any(|w| w == needle),
            "raw backup file must not retain deleted sync_token bytes"
        );
        // Live database still retains its sync_token
        assert_eq!(
            db.get_meta("sync_token").unwrap().as_deref(),
            Some("secret-bearer-token-do-not-backup")
        );
        drop(db);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn hot_queries_use_indexes_without_temp_btree() {
        let db = AppDb::open_memory().unwrap();
        let conn = db.lock_conn().unwrap();
        let plan_for = |sql: &str| -> String {
            let mut stmt = conn.prepare(&format!("EXPLAIN QUERY PLAN {}", sql)).unwrap();
            stmt.query_map([], |r| r.get::<_, String>(3))
                .unwrap()
                .flatten()
                .collect::<Vec<_>>()
                .join(" | ")
        };

        let p_ks = plan_for(
            "SELECT line_id, idx, expected FROM keystrokes ORDER BY ts DESC, idx DESC LIMIT 10000",
        );
        assert!(
            p_ks.contains("idx_keystrokes_ts_idx") && !p_ks.contains("TEMP B-TREE"),
            "unexpected plan: {}",
            p_ks
        );

        let p_bg = plan_for(
            "SELECT bigram, COUNT(*) FROM keystrokes WHERE ts >= 0 AND bigram IS NOT NULL GROUP BY bigram",
        );
        assert!(
            p_bg.contains("idx_keystrokes_ts_bigram"),
            "unexpected plan: {}",
            p_bg
        );

        let p_lines = plan_for("SELECT id FROM lines WHERE session_id = 's1' ORDER BY ts ASC");
        assert!(
            p_lines.contains("idx_lines_session_ts") && !p_lines.contains("TEMP B-TREE"),
            "unexpected plan: {}",
            p_lines
        );

        let p_outbox = plan_for(
            "SELECT seq, payload_json FROM sync_outbox WHERE seq > 0 AND epoch >= 0 ORDER BY seq ASC LIMIT 100",
        );
        assert!(
            !p_outbox.contains("TEMP B-TREE"),
            "unexpected outbox plan: {}",
            p_outbox
        );

        let auto_vac: i64 = conn
            .query_row("PRAGMA auto_vacuum;", [], |r| r.get(0))
            .unwrap();
        assert_eq!(auto_vac, 2); // INCREMENTAL

        let has_shift_idx: i64 = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_keystrokes_sess_line_shift')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_shift_idx, 1);
        let has_outbox_idx: i64 = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE type='index' AND name='idx_sync_outbox_seq_epoch')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert_eq!(has_outbox_idx, 1);
    }

    #[test]
    fn set_meta_only_invalidates_progression_cache_for_progression_keys() {
        let db = AppDb::open_memory().unwrap();
        let v0 = db.progression_version();

        for non_prog_key in [
            "theme",
            "events_offset",
            "sync_last_pulled_seq",
            "sync_state",
            "ssh_tunnel_config",
        ] {
            db.set_meta(non_prog_key, "val").unwrap();
        }
        assert_eq!(db.progression_version(), v0);

        let mut expected = v0;
        for prog_key in [
            "streak_shields_count",
            "streak_shields_updated_at",
            "coins_spent",
            "growth_started_at",
            "growth_coin_credit",
            "reset_epoch",
            "daily_goal_chars",
            "daily_goal_minutes",
        ] {
            db.set_meta(prog_key, "1").unwrap();
            expected += 1;
            assert_eq!(
                db.progression_version(),
                expected,
                "key {} must invalidate progression cache",
                prog_key
            );
        }
    }
}
