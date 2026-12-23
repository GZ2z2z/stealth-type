use rusqlite::{params, Connection, OptionalExtension};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Mutex;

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
    pub db_path: PathBuf,
}

impl AppDb {
    pub fn open_in_dir(data_dir: &Path) -> rusqlite::Result<Self> {
        let _ = fs::create_dir_all(data_dir);
        let db_path = data_dir.join("stats.db");
        let conn = Connection::open(&db_path)?;
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")?;
        let db = Self {
            conn: Mutex::new(conn),
            io_lock: Mutex::new(()),
            db_path,
        };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_memory() -> rusqlite::Result<Self> {
        let conn = Connection::open_in_memory()?;
        let db = Self {
            conn: Mutex::new(conn),
            io_lock: Mutex::new(()),
            db_path: PathBuf::from(":memory:"),
        };
        db.init_schema()?;
        Ok(db)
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
                latency_ms INTEGER NOT NULL DEFAULT 0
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
                keystroke_accuracy REAL NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_keystrokes_ts ON keystrokes(ts);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_expected ON keystrokes(expected);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_finger ON keystrokes(finger);
            CREATE INDEX IF NOT EXISTS idx_keystrokes_session ON keystrokes(session_id);
            CREATE INDEX IF NOT EXISTS idx_lines_ts ON lines(ts);
            CREATE INDEX IF NOT EXISTS idx_lines_bank ON lines(bank_id);
            CREATE INDEX IF NOT EXISTS idx_lines_session ON lines(session_id);
            CREATE INDEX IF NOT EXISTS idx_sessions_started ON sessions(started_at);
            ",
        )?;
        // Idempotent column migrations for existing stats.db files (v0.3.0)
        let _ = conn.execute("ALTER TABLE keystrokes ADD COLUMN bigram TEXT", []);
        let _ = conn.execute("ALTER TABLE keystrokes ADD COLUMN same_finger INTEGER NOT NULL DEFAULT 0", []);
        let _ = conn.execute("ALTER TABLE lines ADD COLUMN avg_error_lag REAL NOT NULL DEFAULT 0", []);
        Ok(())
    }

    pub fn get_meta(&self, key: &str) -> rusqlite::Result<Option<String>> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.query_row(
            "SELECT value FROM meta WHERE key = ?1",
            params![key],
            |row| row.get(0),
        )
        .optional()
    }

    pub fn set_meta(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        conn.execute(
            "INSERT INTO meta (key, value) VALUES (?1, ?2)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![key, value],
        )?;
        Ok(())
    }

    pub fn get_reset_epoch(&self) -> rusqlite::Result<u64> {
        Ok(self
            .get_meta("reset_epoch")?
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0))
    }

    pub fn clear_all(&self) -> rusqlite::Result<u64> {
        let conn = self.conn.lock().expect("db mutex poisoned");
        let tx = conn.unchecked_transaction()?;
        tx.execute("DELETE FROM keystrokes", [])?;
        tx.execute("DELETE FROM lines", [])?;
        tx.execute("DELETE FROM sessions", [])?;
        let current: u64 = tx
            .query_row(
                "SELECT value FROM meta WHERE key = 'reset_epoch'",
                [],
                |row| row.get::<_, String>(0),
            )
            .optional()?
            .and_then(|v| v.parse::<u64>().ok())
            .unwrap_or(0);
        let next_epoch = current + 1;
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('events_offset', '0')
             ON CONFLICT(key) DO UPDATE SET value = '0'",
            [],
        )?;
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('reset_epoch', ?1)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            params![next_epoch.to_string()],
        )?;
        tx.commit()?;
        Ok(next_epoch)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn clear_all_empties_tables_resets_offset_and_bumps_epoch() {
        let db = AppDb::open_memory().unwrap();
        {
            let conn = db.conn.lock().unwrap();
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
        assert_eq!(db.get_meta("events_offset").unwrap().as_deref(), Some("0"));
        assert_eq!(db.get_reset_epoch().unwrap(), 1);

        let conn = db.conn.lock().unwrap();
        let sc: i64 = conn.query_row("SELECT COUNT(*) FROM sessions", [], |r| r.get(0)).unwrap();
        let kc: i64 = conn.query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0)).unwrap();
        drop(conn);
        assert_eq!(sc, 0);
        assert_eq!(kc, 0);

        let e2 = db.clear_all().unwrap();
        assert_eq!(e2, 2);
    }
}
