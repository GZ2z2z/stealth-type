use crate::db::AppDb;
use crate::mini_http::{BodyError, Header, HttpServer, Response};
use rusqlite::{params, OptionalExtension, Transaction};
use serde_json::Value;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
use uuid::Uuid;

pub const MAX_HTTP_BODY_BYTES: usize = 2 * 1024 * 1024;
pub const MAX_HTTP_BATCH_EVENTS: usize = 5_000;
const JSONL_CHUNK_BYTES: usize = 512 * 1024;
const JSONL_MAX_LINE_BYTES: usize = 2 * 1024 * 1024;
const JSONL_COMPACT_THRESHOLD_BYTES: u64 = 8 * 1024 * 1024;
const JSONL_COMPACT_KEEP_BYTES: u64 = 1024 * 1024;
const JSONL_COMPACT_IDLE_SECS: u64 = 10;
const HTTP_WORKER_THREADS: usize = 4;

pub fn write_reset_epoch(data_dir: &Path, epoch: u64) -> std::io::Result<()> {
    fs::create_dir_all(data_dir)?;
    let dest = data_dir.join("reset-epoch");
    let tmp = data_dir.join("reset-epoch.tmp");
    let content = epoch.to_string();
    fs::write(&tmp, &content)?;
    if fs::rename(&tmp, &dest).is_err() {
        fs::write(&dest, &content)?;
        let _ = fs::remove_file(&tmp);
    }
    Ok(())
}

pub fn clear_history_atomic(db: &AppDb, data_dir: &Path) -> Result<u64, String> {
    clear_history_to_epoch(db, data_dir, None)
}

pub fn clear_history_to_epoch(
    db: &AppDb,
    data_dir: &Path,
    target_epoch: Option<u64>,
) -> Result<u64, String> {
    let _io_guard = db.lock_io()?;
    let next_epoch = db.clear_all_to_epoch(target_epoch)?;
    let events_path = data_dir.join("events.jsonl");
    if events_path.exists() {
        OpenOptions::new()
            .write(true)
            .truncate(true)
            .open(&events_path)
            .map_err(|e| e.to_string())?;
    }
    write_reset_epoch(data_dir, next_epoch).map_err(|e| e.to_string())?;
    Ok(next_epoch)
}

fn s(v: &Value, key: &str) -> String {
    v.get(key)
        .and_then(|x| x.as_str())
        .unwrap_or("")
        .to_string()
}

fn i(v: &Value, key: &str) -> i64 {
    v.get(key)
        .and_then(|x| {
            x.as_i64().or_else(|| {
                x.as_f64()
                    .filter(|n| n.is_finite())
                    .map(|n| n.round() as i64)
            })
        })
        .unwrap_or(0)
}

fn f(v: &Value, key: &str) -> f64 {
    v.get(key)
        .and_then(|x| x.as_f64())
        .filter(|x| x.is_finite())
        .unwrap_or(0.0)
}

fn b(v: &Value, key: &str) -> i64 {
    if v.get(key).and_then(|x| x.as_bool()).unwrap_or(false) {
        1
    } else {
        0
    }
}

fn is_valid_ascii_bigram(s: &str) -> bool {
    s.len() == 2 && s.bytes().all(|byte| (0x20..=0x7E).contains(&byte))
}

fn read_epoch_in_tx(tx: &Transaction<'_>) -> Result<u64, String> {
    Ok(tx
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

fn is_sync_enabled_in_tx(tx: &Transaction<'_>) -> Result<bool, String> {
    Ok(tx
        .query_row(
            "SELECT value FROM meta WHERE key = 'sync_enabled'",
            [],
            |row| row.get::<_, String>(0),
        )
        .optional()
        .map_err(|e| e.to_string())?
        .map(|v| matches!(v.trim(), "true" | "1"))
        .unwrap_or(false))
}

fn ingest_events_in_tx(
    tx: &Transaction<'_>,
    current_epoch: u64,
    raw_events: &[Value],
    queue_for_sync: bool,
    mut accepted_indices: Option<&mut Vec<usize>>,
) -> Result<usize, String> {
    if raw_events.is_empty() {
        return Ok(0);
    }
    let mut inserted = 0usize;
    let now_ms = chrono::Utc::now().timestamp_millis();
    let should_enqueue = queue_for_sync && is_sync_enabled_in_tx(tx)?;

    // Prepare statements once per transaction instead of re-compiling SQL for every event.
    let mut stmt_session_start = tx
        .prepare(
            "INSERT INTO sessions (id, started_at, bank_id, bank_name, language_id)
             VALUES (?1, ?2, ?3, ?4, ?5)
             ON CONFLICT(id) DO UPDATE SET
                started_at = MIN(sessions.started_at, excluded.started_at),
                bank_id = CASE WHEN sessions.bank_id = '' THEN excluded.bank_id ELSE sessions.bank_id END,
                bank_name = CASE WHEN sessions.bank_name = '' THEN excluded.bank_name ELSE sessions.bank_name END,
                language_id = CASE WHEN sessions.language_id = '' THEN excluded.language_id ELSE sessions.language_id END
             WHERE excluded.started_at < sessions.started_at
                OR (sessions.bank_id = '' AND excluded.bank_id != '')
                OR (sessions.bank_name = '' AND excluded.bank_name != '')
                OR (sessions.language_id = '' AND excluded.language_id != '')",
        )
        .map_err(|e| e.to_string())?;
    let mut stmt_keystroke = tx
        .prepare(
            "INSERT OR IGNORE INTO keystrokes (
                id, session_id, ts, bank_id, line_id, idx, expected, actual,
                correct, was_corrected, finger, shift_finger, possible_shift_miss,
                latency_ms, bigram, same_finger, token_text
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
        )
        .map_err(|e| e.to_string())?;
    let mut stmt_line_complete = tx
        .prepare(
            "INSERT OR IGNORE INTO lines (
                id, session_id, ts, bank_id, prompt_text, target_text,
                char_count, hanzi_count, total_keystrokes, error_count,
                corrected_count, duration_ms, cpm, wpm, accuracy, keystroke_accuracy,
                avg_error_lag, line_id
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17, ?18)",
        )
        .map_err(|e| e.to_string())?;
    let mut stmt_session_end = tx
        .prepare(
            "INSERT INTO sessions (
                id, started_at, ended_at, duration_ms, bank_id, bank_name,
                total_chars, total_keystrokes, error_count, corrected_count,
                avg_cpm, avg_wpm, accuracy, keystroke_accuracy
             ) VALUES (?1, ?2, ?3, ?4, '', '', ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)
             ON CONFLICT(id) DO UPDATE SET
                ended_at = excluded.ended_at,
                duration_ms = excluded.duration_ms,
                total_chars = excluded.total_chars,
                total_keystrokes = excluded.total_keystrokes,
                error_count = excluded.error_count,
                corrected_count = excluded.corrected_count,
                avg_cpm = excluded.avg_cpm,
                avg_wpm = excluded.avg_wpm,
                accuracy = excluded.accuracy,
                keystroke_accuracy = excluded.keystroke_accuracy
             WHERE sessions.ended_at IS NOT excluded.ended_at
                OR sessions.duration_ms != excluded.duration_ms
                OR sessions.total_chars != excluded.total_chars
                OR sessions.total_keystrokes != excluded.total_keystrokes
                OR sessions.error_count != excluded.error_count
                OR sessions.corrected_count != excluded.corrected_count
                OR sessions.avg_cpm != excluded.avg_cpm
                OR sessions.avg_wpm != excluded.avg_wpm
                OR sessions.accuracy != excluded.accuracy
                OR sessions.keystroke_accuracy != excluded.keystroke_accuracy",
        )
        .map_err(|e| e.to_string())?;
    let mut stmt_outbox = if should_enqueue {
        Some(
            tx.prepare(
                "INSERT OR IGNORE INTO sync_outbox (event_id, epoch, payload_json, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
            )
            .map_err(|e| e.to_string())?,
        )
    } else {
        None
    };

    for (idx_in_batch, ev) in raw_events.iter().enumerate() {
        let ev_epoch = match ev.get("epoch") {
            None | Some(Value::Null) => 0,
            Some(x) => match x.as_u64() {
                Some(v) if v <= i64::MAX as u64 => v,
                _ => continue,
            },
        };
        if ev_epoch != current_epoch {
            continue;
        }
        let id = s(ev, "id");
        let ev_type = s(ev, "type");
        let session_id = s(ev, "sessionId");
        let ts = i(ev, "ts").max(0);
        if id.is_empty() || ev_type.is_empty() || session_id.is_empty() {
            continue;
        }

        let changed = match ev_type.as_str() {
            "session_start" => stmt_session_start
                .execute(params![
                    session_id,
                    ts,
                    s(ev, "bankId"),
                    s(ev, "bankName"),
                    s(ev, "languageId")
                ])
                .map_err(|e| e.to_string())?,
            "keystroke" => {
                let shift_finger = ev
                    .get("shiftFinger")
                    .and_then(|x| x.as_str())
                    .filter(|x| !x.is_empty())
                    .map(|x| x.to_string());
                let bigram = ev
                    .get("bigram")
                    .and_then(|x| x.as_str())
                    .filter(|x| is_valid_ascii_bigram(x))
                    .map(|x| x.to_string());
                let token_text = ev
                    .get("tokenText")
                    .and_then(|x| x.as_str())
                    .map(|x| x.trim())
                    .filter(|x| !x.is_empty())
                    .map(|x| x.to_string());
                stmt_keystroke
                    .execute(params![
                        id,
                        session_id,
                        ts,
                        s(ev, "bankId"),
                        s(ev, "lineId"),
                        i(ev, "idx").max(0),
                        s(ev, "expected"),
                        s(ev, "actual"),
                        b(ev, "correct"),
                        b(ev, "wasCorrected"),
                        s(ev, "finger"),
                        shift_finger,
                        b(ev, "possibleShiftMiss"),
                        i(ev, "latencyMs").max(0),
                        bigram,
                        b(ev, "sameFinger"),
                        token_text,
                    ])
                    .map_err(|e| e.to_string())?
            }
            "line_complete" => {
                let char_count = i(ev, "charCount").max(0);
                let hanzi_count = i(ev, "hanziCount").max(0);
                let total_keystrokes = i(ev, "totalKeystrokes").max(0);
                let error_count = i(ev, "errorCount").max(0);
                let corrected_count = i(ev, "correctedCount").clamp(0, char_count);
                let duration_ms = i(ev, "durationMs").max(0);
                let line_id = ev
                    .get("lineId")
                    .and_then(|x| x.as_str())
                    .filter(|x| !x.is_empty())
                    .map(|x| x.to_string())
                    .unwrap_or_else(|| id.clone());
                stmt_line_complete
                    .execute(params![
                        id,
                        session_id,
                        ts,
                        s(ev, "bankId"),
                        s(ev, "promptText"),
                        s(ev, "targetText"),
                        char_count,
                        hanzi_count,
                        total_keystrokes,
                        error_count,
                        corrected_count,
                        duration_ms,
                        f(ev, "cpm").max(0.0),
                        f(ev, "wpm").max(0.0),
                        f(ev, "accuracy").clamp(0.0, 1.0),
                        f(ev, "keystrokeAccuracy").clamp(0.0, 1.0),
                        f(ev, "avgErrorLagChars").max(0.0),
                        line_id,
                    ])
                    .map_err(|e| e.to_string())?
            }
            "session_end" => {
                let duration_ms = i(ev, "durationMs").max(0);
                let est_started_at = ts.saturating_sub(duration_ms).max(0);
                let total_chars = i(ev, "totalChars").max(0);
                let total_keystrokes = i(ev, "totalKeystrokes").max(0);
                let error_count = i(ev, "errorCount").max(0);
                let corrected_count = i(ev, "correctedCount").max(0);
                let avg_cpm = f(ev, "avgCpm").max(0.0);
                let avg_wpm = f(ev, "avgWpm").max(0.0);
                let accuracy = f(ev, "accuracy").clamp(0.0, 1.0);
                let keystroke_accuracy = f(ev, "keystrokeAccuracy").clamp(0.0, 1.0);
                stmt_session_end
                    .execute(params![
                        session_id,
                        est_started_at,
                        ts,
                        duration_ms,
                        total_chars,
                        total_keystrokes,
                        error_count,
                        corrected_count,
                        avg_cpm,
                        avg_wpm,
                        accuracy,
                        keystroke_accuracy,
                    ])
                    .map_err(|e| e.to_string())?
            }
            _ => 0,
        };

        if changed > 0 {
            inserted += changed;
            if let Some(ref mut outbox_stmt) = stmt_outbox {
                if let Ok(payload_json) = serde_json::to_string(ev) {
                    outbox_stmt
                        .execute(params![id, ev_epoch as i64, payload_json, now_ms])
                        .map_err(|e| e.to_string())?;
                }
            }
            if let Some(indices) = accepted_indices.as_deref_mut() {
                indices.push(idx_in_batch);
            }
        }
    }

    Ok(inserted)
}

pub fn ingest_events_batch(db: &AppDb, raw_events: &[Value]) -> Result<usize, String> {
    ingest_events_batch_with_source(db, raw_events, true)
}

pub fn ingest_events_batch_with_source(
    db: &AppDb,
    raw_events: &[Value],
    queue_for_sync: bool,
) -> Result<usize, String> {
    if raw_events.is_empty() {
        return Ok(0);
    }
    let conn = db.lock_conn()?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    // Read reset_epoch INSIDE the DB lock + transaction so clear_history_atomic cannot race.
    let current_epoch = read_epoch_in_tx(&tx)?;
    let inserted = ingest_events_in_tx(&tx, current_epoch, raw_events, queue_for_sync, None)?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(conn);
    if inserted > 0 {
        db.bump_data_version();
    }
    Ok(inserted)
}

fn ingest_events_and_set_offset(
    db: &AppDb,
    raw_events: &[Value],
    new_offset: u64,
) -> Result<usize, String> {
    let conn = db.lock_conn()?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let current_epoch = read_epoch_in_tx(&tx)?;
    let inserted = if raw_events.is_empty() {
        0
    } else {
        ingest_events_in_tx(&tx, current_epoch, raw_events, true, None)?
    };
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('events_offset', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![new_offset.to_string()],
    )
    .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    drop(conn);
    if inserted > 0 {
        db.bump_data_version();
    }
    Ok(inserted)
}

fn append_events_jsonl(data_dir: &Path, events: &[Value], indices: &[usize]) -> std::io::Result<()> {
    if indices.is_empty() {
        return Ok(());
    }
    fs::create_dir_all(data_dir)?;
    let events_path = data_dir.join("events.jsonl");
    let mut chunk = String::new();
    for &idx in indices {
        if let Ok(line) = serde_json::to_string(&events[idx]) {
            chunk.push_str(&line);
            chunk.push('\n');
        }
    }
    if chunk.is_empty() {
        return Ok(());
    }
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(&events_path)?;
    file.write_all(chunk.as_bytes())?;
    Ok(())
}

fn compact_events_jsonl_if_needed(db: &AppDb, data_dir: &Path) -> Result<bool, String> {
    compact_events_jsonl_with_min_idle(db, data_dir, Duration::from_secs(JSONL_COMPACT_IDLE_SECS))
}

fn compact_events_jsonl_with_min_idle(
    db: &AppDb,
    data_dir: &Path,
    min_idle: Duration,
) -> Result<bool, String> {
    let events_path = data_dir.join("events.jsonl");
    if !events_path.exists() {
        return Ok(false);
    }
    let meta = fs::metadata(&events_path).map_err(|e| e.to_string())?;
    let file_len = meta.len();
    if file_len <= JSONL_COMPACT_THRESHOLD_BYTES {
        return Ok(false);
    }
    let file_mtime = meta.modified().ok();
    if !min_idle.is_zero() {
        let Some(elapsed) = file_mtime.and_then(|m| m.elapsed().ok()) else {
            return Ok(false);
        };
        if elapsed < min_idle {
            return Ok(false);
        }
    }

    let offset = db
        .get_meta("events_offset")?
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);
    if offset != file_len {
        return Ok(false);
    }

    // Keep the most recent ~1 MiB starting strictly on a clean line boundary
    // so VS Code's weakness.ts tail reader retains recent context without unbounded growth.
    // Bound the read strictly to file_len so concurrent cross-process appends are never
    // silently absorbed into the retained tail and marked ingested.
    let seek_pos = file_len.saturating_sub(JSONL_COMPACT_KEEP_BYTES);
    let read_len = file_len - seek_pos;
    let mut file = File::open(&events_path).map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(seek_pos))
        .map_err(|e| e.to_string())?;
    let mut tail = Vec::with_capacity(read_len as usize);
    file.take(read_len)
        .read_to_end(&mut tail)
        .map_err(|e| e.to_string())?;

    let retained: &[u8] = if seek_pos == 0 {
        &tail
    } else if let Some(first_nl) = tail.iter().position(|&b| b == b'\n') {
        &tail[(first_nl + 1)..]
    } else {
        &[]
    };

    let tmp_path = data_dir.join("events.jsonl.compact.tmp");
    {
        let mut tmp = File::create(&tmp_path).map_err(|e| e.to_string())?;
        tmp.write_all(retained).map_err(|e| e.to_string())?;
        tmp.sync_all().map_err(|e| e.to_string())?;
    }

    // Re-check file size & mtime immediately before atomic swap so a concurrent VS Code
    // append is never overwritten by the compacted snapshot.
    let post_meta = fs::metadata(&events_path).map_err(|e| e.to_string())?;
    if post_meta.len() != file_len || post_meta.modified().ok() != file_mtime {
        let _ = fs::remove_file(&tmp_path);
        return Ok(false);
    }

    if fs::rename(&tmp_path, &events_path).is_err() {
        let _ = fs::remove_file(&tmp_path);
        return Ok(false);
    }

    let new_len = retained.len() as u64;
    let conn = db.lock_conn()?;
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let sync_enabled = is_sync_enabled_in_tx(&tx)?;
    tx.execute(
        "INSERT INTO meta (key, value) VALUES ('events_offset', ?1)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![new_len.to_string()],
    )
    .map_err(|e| e.to_string())?;
    if !sync_enabled {
        tx.execute(
            "INSERT INTO meta (key, value) VALUES ('jsonl_compacted_while_unsynced', '1')
             ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            [],
        )
        .map_err(|e| e.to_string())?;
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(true)
}

pub fn ingest_local_events_batch(
    db: &AppDb,
    data_dir: &Path,
    raw_events: &[Value],
) -> Result<usize, String> {
    if raw_events.is_empty() {
        return Ok(0);
    }
    let _io_guard = db.lock_io()?;
    let (inserted, normalized, accepted_indices) = {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let current_epoch = read_epoch_in_tx(&tx)?;
        let mut normalized = Vec::with_capacity(raw_events.len());
        for ev in raw_events {
            let needs_epoch = matches!(ev.get("epoch"), None | Some(Value::Null));
            if needs_epoch {
                if let Some(obj) = ev.as_object() {
                    let mut cloned = obj.clone();
                    cloned.insert("epoch".to_string(), Value::from(current_epoch));
                    normalized.push(Value::Object(cloned));
                    continue;
                }
            }
            normalized.push(ev.clone());
        }
        let mut accepted_indices = Vec::new();
        let inserted = ingest_events_in_tx(
            &tx,
            current_epoch,
            &normalized,
            true,
            Some(&mut accepted_indices),
        )?;
        tx.commit().map_err(|e| e.to_string())?;
        (inserted, normalized, accepted_indices)
    };

    if inserted > 0 {
        db.bump_data_version();
        // Append newly persisted desktop practice events to shared events.jsonl (under io_lock)
        // so VS Code's weakness analyzer sees unified history. Do NOT advance events_offset
        // blindly so any unread VS Code lines ahead of us are still consumed cleanly; our
        // idempotent SQLite guards guarantee poll_jsonl scans past these lines with 0 changes.
        if let Err(err) = append_events_jsonl(data_dir, &normalized, &accepted_indices) {
            eprintln!(
                "[StealthType] warning: failed to mirror local events to events.jsonl: {}",
                err
            );
        }
    }
    if let Err(err) = compact_events_jsonl_if_needed(db, data_dir) {
        eprintln!(
            "[StealthType] warning: failed to compact events.jsonl: {}",
            err
        );
    }
    Ok(inserted)
}

pub fn poll_jsonl(db: &AppDb, data_dir: &Path) -> Result<usize, String> {
    let _io_guard = db.lock_io()?;
    let events_path = data_dir.join("events.jsonl");
    if !events_path.exists() {
        return Ok(0);
    }

    let meta = fs::metadata(&events_path).map_err(|e| e.to_string())?;
    let file_len = meta.len();

    let mut offset = db
        .get_meta("events_offset")?
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    if file_len < offset {
        // File was truncated externally; restart from beginning
        offset = 0;
        db.set_meta("events_offset", "0")?;
    }

    if file_len == offset {
        let _ = compact_events_jsonl_if_needed(db, data_dir);
        return Ok(0);
    }

    let mut file = File::open(&events_path).map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(offset))
        .map_err(|e| e.to_string())?;

    let mut total_inserted = 0usize;
    let mut pending = Vec::new();
    let mut chunk = vec![0u8; JSONL_CHUNK_BYTES];

    loop {
        let n = file.read(&mut chunk).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        pending.extend_from_slice(&chunk[..n]);

        // Wait for trailing newline so partial concurrent appends are never skipped
        if let Some(last_nl) = pending.iter().rposition(|&b| b == b'\n') {
            let complete = &pending[..=last_nl];
            let mut parsed_events = Vec::new();
            for line in complete.split(|&b| b == b'\n') {
                let trimmed = match std::str::from_utf8(line) {
                    Ok(t) => t.trim(),
                    Err(_) => continue,
                };
                if trimmed.is_empty() {
                    continue;
                }
                if let Ok(val) = serde_json::from_str::<Value>(trimmed) {
                    parsed_events.push(val);
                }
            }
            let consumed = (last_nl as u64) + 1;
            let new_offset = offset + consumed;
            let inserted = ingest_events_and_set_offset(db, &parsed_events, new_offset)?;
            total_inserted += inserted;
            offset = new_offset;
            pending.drain(..=last_nl);
        } else if pending.len() > JSONL_MAX_LINE_BYTES {
            // Skip pathological >2 MiB corrupt line with no newline so memory stays bounded
            let skipped = pending.len() as u64;
            offset += skipped;
            pending.clear();
            db.set_meta("events_offset", &offset.to_string())?;
        }
    }

    drop(file);
    if offset == file_len {
        let _ = compact_events_jsonl_if_needed(db, data_dir);
    }

    Ok(total_inserted)
}

pub struct DaemonGuard {
    daemon_path: PathBuf,
    token: String,
    server: Arc<HttpServer>,
}

impl DaemonGuard {
    pub fn cleanup(&self) {
        self.server.signal_stop();
        if let Ok(raw) = fs::read_to_string(&self.daemon_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                if val.get("token").and_then(|x| x.as_str()) == Some(&self.token) {
                    let _ = fs::remove_file(&self.daemon_path);
                }
            }
        }
        self.server.stop();
    }
}

impl Drop for DaemonGuard {
    fn drop(&mut self) {
        self.cleanup();
    }
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff = (a.len() ^ b.len()) as u64;
    let max_len = a.len().max(b.len());
    for i in 0..max_len {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= u64::from(x ^ y);
    }
    diff == 0
}

fn check_bearer(req_headers: &[Header], expected: &str) -> bool {
    let mut auth_header: Option<&str> = None;
    for h in req_headers {
        if h.eq_name("Authorization") {
            if auth_header.is_some() {
                return false;
            }
            auth_header = Some(h.value.as_str());
        }
    }
    let Some(val) = auth_header else {
        return false;
    };
    let want = format!("Bearer {}", expected);
    constant_time_eq(val.as_bytes(), want.as_bytes())
}

fn has_origin_header(req_headers: &[Header]) -> bool {
    req_headers.iter().any(|h| h.eq_name("Origin"))
}

pub fn start_http_server(
    db: Arc<AppDb>,
    data_dir: PathBuf,
    app_handle: Option<AppHandle>,
) -> Result<(u16, String, DaemonGuard), String> {
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let token = Uuid::new_v4().simple().to_string();

    let db_bg = db.clone();
    let token_bg = token.clone();
    let handle_bg = app_handle.clone();
    let make_handler = move || {
        let db_h = db_bg.clone();
        let token_h = token_bg.clone();
        let handle_h = handle_bg.clone();
        move |req: &mut crate::mini_http::Request| -> Response {
            if has_origin_header(req.headers()) {
                return Response::text(403, "forbidden origin");
            }

            if req.method() != "POST" || req.url() != "/ingest" {
                return Response::text(404, "not found");
            }

            if !check_bearer(req.headers(), &token_h) {
                return Response::text(401, "unauthorized");
            }

            let body = match req.read_body() {
                Ok(b) => b,
                Err(BodyError::TooLarge) => return Response::text(413, "payload too large"),
                Err(BodyError::Timeout) => return Response::text(408, "request timeout"),
                Err(_) => return Response::text(400, "bad body"),
            };

            let events: Vec<Value> = match serde_json::from_slice::<Value>(&body) {
                Ok(Value::Array(arr)) => arr,
                Ok(obj @ Value::Object(_)) => vec![obj],
                _ => return Response::text(400, "invalid json"),
            };

            if events.len() > MAX_HTTP_BATCH_EVENTS {
                return Response::text(413, "too many events");
            }

            match ingest_events_batch(&db_h, &events) {
                Ok(inserted) => {
                    if inserted > 0 {
                        if let Some(ref handle) = handle_h {
                            let _ = handle.emit("stats-updated", inserted);
                        }
                    }
                    Response::text(200, "ok")
                }
                Err(err) => {
                    eprintln!("[StealthType] ingest HTTP error: {}", err);
                    Response::text(500, "internal error")
                }
            }
        }
    };

    let server = Arc::new(
        HttpServer::start(
            "127.0.0.1:37821",
            MAX_HTTP_BODY_BYTES,
            HTTP_WORKER_THREADS,
            make_handler(),
        )
        .or_else(|_| {
            HttpServer::start(
                "127.0.0.1:0",
                MAX_HTTP_BODY_BYTES,
                HTTP_WORKER_THREADS,
                make_handler(),
            )
        })
        .map_err(|e| e.to_string())?,
    );
    let port = server.port();

    let daemon_path = data_dir.join("daemon.json");
    let daemon_tmp = data_dir.join("daemon.json.tmp");
    let daemon_json = serde_json::json!({ "port": port, "token": token }).to_string();
    fs::write(&daemon_tmp, &daemon_json).map_err(|e| e.to_string())?;
    if fs::rename(&daemon_tmp, &daemon_path).is_err() {
        fs::write(&daemon_path, &daemon_json).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&daemon_tmp);
    }

    Ok((
        port,
        token.clone(),
        DaemonGuard {
            daemon_path,
            token,
            server,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir =
            std::env::temp_dir().join(format!("st-rust-{}-{}", label, Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn sample_key(id: &str, epoch: u64) -> Value {
        serde_json::json!({
            "id": id,
            "ts": 1700000000000i64,
            "sessionId": "s1",
            "epoch": epoch,
            "type": "keystroke",
            "bankId": "en-common",
            "lineId": "l1",
            "idx": 0,
            "expected": "s",
            "actual": "s",
            "correct": true,
            "wasCorrected": false,
            "finger": "左2",
            "shiftFinger": null,
            "possibleShiftMiss": false,
            "latencyMs": 120,
            "tokenText": "sample"
        })
    }

    #[test]
    fn ingest_is_idempotent_by_event_id_and_diff_guards_session_updates() {
        let db = AppDb::open_memory().unwrap();
        let start = serde_json::json!({
            "id": "ss1", "ts": 1000i64, "sessionId": "s1", "epoch": 0, "type": "session_start",
            "bankId": "en-common", "bankName": "英文常用", "languageId": "c"
        });
        let ev = sample_key("k1", 0);
        let end = serde_json::json!({
            "id": "se1", "ts": 2000i64, "sessionId": "s1", "epoch": 0, "type": "session_end",
            "durationMs": 1000, "totalChars": 1, "totalKeystrokes": 1,
            "errorCount": 0, "correctedCount": 0, "avgCpm": 60.0, "avgWpm": 12.0,
            "accuracy": 1.0, "keystrokeAccuracy": 1.0
        });
        assert_eq!(ingest_events_batch(&db, std::slice::from_ref(&ev)).unwrap(), 1);
        assert_eq!(ingest_events_batch(&db, std::slice::from_ref(&ev)).unwrap(), 0);
        assert_eq!(ingest_events_batch(&db, &[start.clone(), end.clone()]).unwrap(), 2);
        // Replaying identical session_start / session_end must report 0 changes (no spurious stats-updated)
        assert_eq!(ingest_events_batch(&db, &[start, end]).unwrap(), 0);
    }

    #[test]
    fn poll_jsonl_waits_for_newline_and_skips_corrupt_lines() {
        let dir = temp_dir("poll");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");

        // Write line 1 + partial line 2 (no trailing newline)
        let mut content = format!("{}\n", sample_key("k1", 0));
        content.push_str(&sample_key("k2", 0).to_string()[..25]);
        fs::write(&path, &content).unwrap();

        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1);

        // Append corrupt complete line + finish line 2 + line 3
        let mut f = OpenOptions::new().append(true).open(&path).unwrap();
        f.write_all(b"\"}\n{corrupt json}\n").unwrap();
        writeln!(f, "{}", sample_key("k3", 0)).unwrap();

        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1); // k3 ingested, truncated/corrupt skipped
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn poll_jsonl_streams_multi_chunk_backlog_across_512k_boundary() {
        let dir = temp_dir("chunked");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");

        // Write ~3,200 lines (~700 KB > JSONL_CHUNK_BYTES = 512 KB) to force multi-chunk streaming
        let total = 3_200usize;
        {
            let mut f = OpenOptions::new()
                .create(true)
                .write(true)
                .truncate(true)
                .open(&path)
                .unwrap();
            for n in 0..total {
                writeln!(f, "{}", sample_key(&format!("ck-{}", n), 0)).unwrap();
            }
        }
        assert!(fs::metadata(&path).unwrap().len() > JSONL_CHUNK_BYTES as u64);

        let inserted = poll_jsonl(&db, &dir).unwrap();
        assert_eq!(inserted, total);
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 0);

        let conn = db.lock_conn().unwrap();
        let count: i64 = conn
            .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(count as usize, total);
        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn poll_jsonl_resets_offset_when_file_shrinks() {
        let dir = temp_dir("trunc");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");

        let line = format!("{}\n{}\n", sample_key("a1", 0), sample_key("a2", 0));
        fs::write(&path, &line).unwrap();
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 2);

        // Truncate file to a single smaller line
        fs::write(&path, format!("{}\n", sample_key("b1", 0))).unwrap();
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn ingest_local_mirrors_to_events_jsonl_and_poll_jsonl_is_zero_duplicate() {
        let dir = temp_dir("mirror");
        let db = AppDb::open_memory().unwrap();
        let events_path = dir.join("events.jsonl");

        // Pre-populate an unread VS Code event in events.jsonl
        let vs_ev = sample_key("vs-1", 0);
        fs::write(&events_path, format!("{}\n", vs_ev)).unwrap();

        // Ingest local desktop events (no epoch field; backend stamps active epoch)
        let local_batch = vec![
            serde_json::json!({
                "id": "ss-local", "ts": 1700000001000i64, "sessionId": "s-local", "type": "session_start",
                "bankId": "num-pure", "bankName": "纯数字", "languageId": "stealthtype-studio"
            }),
            serde_json::json!({
                "id": "k-local", "ts": 1700000001100i64, "sessionId": "s-local", "type": "keystroke",
                "bankId": "num-pure", "lineId": "l-local", "idx": 0,
                "expected": "4", "actual": "4", "correct": true, "wasCorrected": false,
                "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
                "latencyMs": 100, "tokenText": "4", "sameFinger": false
            }),
        ];
        assert_eq!(ingest_local_events_batch(&db, &dir, &local_batch).unwrap(), 2);
        // Re-sending same batch produces 0 changes and does not duplicate events.jsonl
        let size_after_first = fs::metadata(&events_path).unwrap().len();
        assert_eq!(ingest_local_events_batch(&db, &dir, &local_batch).unwrap(), 0);
        assert_eq!(fs::metadata(&events_path).unwrap().len(), size_after_first);

        // poll_jsonl consumes the pre-existing unread VS Code line (1) and scans past mirrored local lines with 0 duplicates!
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1);
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 0);

        let conn = db.lock_conn().unwrap();
        let kc: i64 = conn
            .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(kc, 2); // vs-1 + k-local
        drop(conn);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn clear_history_atomic_truncates_and_rejects_stale_epoch_concurrently() {
        let dir = temp_dir("clear");
        let db = Arc::new(AppDb::open_memory().unwrap());
        let path = dir.join("events.jsonl");
        fs::write(&path, format!("{}\n", sample_key("old", 0))).unwrap();
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1);

        let epoch = clear_history_atomic(&db, &dir).unwrap();
        assert_eq!(epoch, 1);
        assert_eq!(fs::metadata(&path).unwrap().len(), 0);
        assert_eq!(
            fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(),
            "1"
        );

        // Stale event from epoch 0 rejected
        assert_eq!(
            ingest_events_batch(&db, &[sample_key("stale", 0)]).unwrap(),
            0
        );
        // Concurrent writers hammering epoch-1 while clear_history_atomic bumps to epoch 2
        let db_w = db.clone();
        let writer = std::thread::spawn(move || {
            for n in 0..200 {
                let _ = ingest_events_batch(&db_w, &[sample_key(&format!("race-{}", n), 1)]);
            }
        });
        let e2 = clear_history_atomic(&db, &dir).unwrap();
        assert_eq!(e2, 2);
        writer.join().unwrap();

        // After epoch 2 clear completes, NO epoch-1 rows may exist in the DB!
        let conn = db.lock_conn().unwrap();
        let remaining: i64 = conn
            .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, 0);
        drop(conn);

        // Fresh event at epoch 2 accepted
        assert_eq!(
            ingest_events_batch(&db, &[sample_key("fresh", 2)]).unwrap(),
            1
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_reset_epoch_overwrites_existing_epoch_file() {
        let dir = temp_dir("epoch-ow");
        write_reset_epoch(&dir, 1).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(),
            "1"
        );
        write_reset_epoch(&dir, 2).unwrap();
        assert_eq!(
            fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(),
            "2"
        );
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn session_start_after_session_end_backfills_metadata() {
        let db = AppDb::open_memory().unwrap();
        let end_ev = serde_json::json!({
            "id": "se-oo", "ts": 2000i64, "sessionId": "s-oo", "epoch": 0, "type": "session_end",
            "durationMs": 1000, "totalChars": 5, "totalKeystrokes": 5,
            "errorCount": 0, "correctedCount": 0, "avgCpm": 300.0, "avgWpm": 60.0,
            "accuracy": 1.0, "keystrokeAccuracy": 1.0
        });
        let start_ev = serde_json::json!({
            "id": "ss-oo", "ts": 1000i64, "sessionId": "s-oo", "epoch": 0, "type": "session_start",
            "bankId": "zh-common", "bankName": "中文常用", "languageId": "c"
        });
        ingest_events_batch(&db, &[end_ev]).unwrap();
        ingest_events_batch(&db, &[start_ev]).unwrap();

        let conn = db.lock_conn().unwrap();
        let (started, bank_id, bank_name, lang): (i64, String, String, String) = conn
            .query_row(
                "SELECT started_at, bank_id, bank_name, language_id FROM sessions WHERE id = 's-oo'",
                [],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?)),
            )
            .unwrap();
        assert_eq!(started, 1000);
        assert_eq!(bank_id, "zh-common");
        assert_eq!(bank_name, "中文常用");
        assert_eq!(lang, "c");
    }

    #[test]
    fn http_server_enforces_auth_origin_and_payload_limits() {
        let dir = temp_dir("http");
        let db = Arc::new(AppDb::open_memory().unwrap());
        let (port, token, _guard) = start_http_server(db.clone(), dir.clone(), None).unwrap();

        let send_raw = |method: &str, path: &str, extra_headers: &str, body: &str| -> u16 {
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let req = format!(
                "{} {} HTTP/1.1\r\nHost: 127.0.0.1\r\n{}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                method,
                path,
                extra_headers,
                body.len(),
                body
            );
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            resp.lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(1)
                .and_then(|c| c.parse().ok())
                .unwrap_or(0)
        };

        let payload = serde_json::json!([sample_key("h1", 0)]).to_string();
        let auth_ok = format!("Authorization: Bearer {}\r\n", token);

        // Unauthorized
        assert_eq!(
            send_raw("POST", "/ingest", "Authorization: Bearer wrong\r\n", &payload),
            401
        );
        // Cross-origin blocked with 403
        assert_eq!(
            send_raw(
                "POST",
                "/ingest",
                &format!("{}Origin: https://evil.example\r\n", auth_ok),
                &payload
            ),
            403
        );
        // Wrong route
        assert_eq!(send_raw("GET", "/ingest", &auth_ok, ""), 404);
        // Oversized Content-Length (> 2 MiB) -> 413
        {
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let req = format!(
                "POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\n{}Content-Length: {}\r\nConnection: close\r\n\r\n",
                auth_ok,
                MAX_HTTP_BODY_BYTES + 1
            );
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            let status: u16 = resp
                .lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(1)
                .and_then(|c| c.parse().ok())
                .unwrap_or(0);
            assert_eq!(status, 413);
        }
        // Too many events (> 5000) -> 413
        let too_many: Vec<Value> = (0..=MAX_HTTP_BATCH_EVENTS).map(|_| Value::Null).collect();
        let too_many_body = serde_json::to_string(&too_many).unwrap();
        assert_eq!(send_raw("POST", "/ingest", &auth_ok, &too_many_body), 413);

        // Valid request -> 200
        assert_eq!(send_raw("POST", "/ingest", &auth_ok, &payload), 200);

        // Empty Origin header must be rejected with 403
        assert_eq!(
            send_raw("POST", "/ingest", &format!("{}Origin:\r\n", auth_ok), &payload),
            403
        );
        // Duplicate Authorization headers (even if identical and valid) must be rejected with 401
        assert_eq!(
            send_raw("POST", "/ingest", &format!("{}{}", auth_ok, auth_ok), &payload),
            401
        );
        // Unauthenticated 100 GB Content-Length must return 401 immediately without body drain
        {
            let started = std::time::Instant::now();
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let req = "POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Length: 100000000000\r\nConnection: close\r\n\r\n";
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            let status: u16 = resp
                .lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(1)
                .and_then(|c| c.parse().ok())
                .unwrap_or(0);
            assert_eq!(status, 401);
            assert!(
                started.elapsed() < Duration::from_secs(1),
                "expected instant 401, took {:?}",
                started.elapsed()
            );
        }
        // Authenticated 100 GB Content-Length must return 413 immediately without OOM or body drain
        {
            let started = std::time::Instant::now();
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let req = format!(
                "POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\n{}Content-Length: 100000000000\r\nConnection: close\r\n\r\n",
                auth_ok
            );
            stream.write_all(req.as_bytes()).unwrap();
            let mut resp = String::new();
            stream.read_to_string(&mut resp).unwrap();
            let status: u16 = resp
                .lines()
                .next()
                .unwrap_or("")
                .split_whitespace()
                .nth(1)
                .and_then(|c| c.parse().ok())
                .unwrap_or(0);
            assert_eq!(status, 413);
            assert!(
                started.elapsed() < Duration::from_secs(1),
                "expected instant 413, took {:?}",
                started.elapsed()
            );
        }

        let conn = db.lock_conn().unwrap();
        let (count, tok): (i64, Option<String>) = conn
            .query_row(
                "SELECT COUNT(*), MAX(token_text) FROM keystrokes",
                [],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap();
        drop(conn);
        assert_eq!(count, 1);
        assert_eq!(tok.as_deref(), Some("sample"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn http_server_times_out_stalled_slowloris_clients_without_wedging_workers() {
        let dir = temp_dir("slowloris");
        let db = Arc::new(AppDb::open_memory().unwrap());
        let (port, token, guard) = start_http_server(db, dir.clone(), None).unwrap();

        // Saturate all 4 worker threads with stalled Slowloris clients sending partial headers.
        let mut stalled = Vec::new();
        for _ in 0..HTTP_WORKER_THREADS {
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .write_all(b"POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\n")
                .unwrap();
            stream.flush().unwrap();
            stalled.push(stream);
        }

        // Wait past the 5s read timeout so stalled workers drop those sockets cleanly,
        // and confirm a 5th valid request succeeds immediately without waiting forever.
        std::thread::sleep(Duration::from_millis(200));
        let mut client = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
        client
            .set_read_timeout(Some(Duration::from_secs(8)))
            .unwrap();
        let payload = serde_json::json!([sample_key("after-stall", 0)]).to_string();
        let req = format!(
            "POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: Bearer {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
            token,
            payload.len(),
            payload
        );
        let started = std::time::Instant::now();
        client.write_all(req.as_bytes()).unwrap();
        let mut resp = String::new();
        client.read_to_string(&mut resp).unwrap();
        let status: u16 = resp
            .lines()
            .next()
            .unwrap_or("")
            .split_whitespace()
            .nth(1)
            .and_then(|c| c.parse().ok())
            .unwrap_or(0);
        assert_eq!(status, 200);
        assert!(
            started.elapsed() < Duration::from_secs(7),
            "5th request waited too long: {:?}",
            started.elapsed()
        );
        drop(stalled);
        guard.cleanup();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn outbox_only_enqueues_when_sync_enabled() {
        let db = AppDb::open_memory().unwrap();
        assert_eq!(ingest_events_batch(&db, &[sample_key("off-1", 0)]).unwrap(), 1);
        let cnt_off: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cnt_off, 0);

        db.set_meta("sync_enabled", "false").unwrap();
        assert_eq!(ingest_events_batch(&db, &[sample_key("off-2", 0)]).unwrap(), 1);
        let cnt_false: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cnt_false, 0);

        db.set_meta("sync_enabled", "true").unwrap();
        assert_eq!(ingest_events_batch(&db, &[sample_key("on-1", 0)]).unwrap(), 1);
        db.set_meta("sync_enabled", "1").unwrap();
        assert_eq!(ingest_events_batch(&db, &[sample_key("on-2", 0)]).unwrap(), 1);
        let cnt_on: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cnt_on, 2);

        // Pulled remote events never enqueue even when sync is enabled
        assert_eq!(
            ingest_events_batch_with_source(&db, &[sample_key("rem-1", 0)], false).unwrap(),
            1
        );
        let cnt_after_remote: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(cnt_after_remote, 2);
    }

    #[test]
    fn poll_jsonl_compacts_large_fully_ingested_file_on_line_boundary() {
        let dir = temp_dir("compact");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");

        // Create a >8 MiB JSONL file with valid lines
        let template_line = "{\"id\":\"c-000000\",\"ts\":1700000000000,\"sessionId\":\"s1\",\"epoch\":0,\"type\":\"keystroke\",\"bankId\":\"en-common\",\"lineId\":\"l1\",\"idx\":0,\"expected\":\"a\",\"actual\":\"a\",\"correct\":true,\"wasCorrected\":false,\"finger\":\"左1\",\"shiftFinger\":null,\"possibleShiftMiss\":false,\"latencyMs\":100}\n";
        let line_len = template_line.len();
        let repeat_count = ((JSONL_COMPACT_THRESHOLD_BYTES as usize) + 512 * 1024) / line_len + 1;
        {
            let mut f = std::io::BufWriter::new(File::create(&path).unwrap());
            for n in 0..repeat_count {
                let s = format!("{{\"id\":\"c-{:06}\",\"ts\":1700000000000,\"sessionId\":\"s1\",\"epoch\":0,\"type\":\"keystroke\",\"bankId\":\"en-common\",\"lineId\":\"l1\",\"idx\":0,\"expected\":\"a\",\"actual\":\"a\",\"correct\":true,\"wasCorrected\":false,\"finger\":\"左1\",\"shiftFinger\":null,\"possibleShiftMiss\":false,\"latencyMs\":100}}\n", n);
                f.write_all(s.as_bytes()).unwrap();
            }
            f.flush().unwrap();
        }
        let orig_len = fs::metadata(&path).unwrap().len();
        assert!(orig_len > JSONL_COMPACT_THRESHOLD_BYTES);

        // If offset < file_len, compaction must NOT run
        assert!(!compact_events_jsonl_with_min_idle(&db, &dir, Duration::ZERO).unwrap());
        assert_eq!(fs::metadata(&path).unwrap().len(), orig_len);

        // Simulate all lines already persisted in SQLite
        db.set_meta("events_offset", &orig_len.to_string()).unwrap();

        // Freshly written file (< 10s idle) must defer compaction during poll_jsonl so
        // concurrent cross-process VS Code appends are never raced.
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 0);
        assert_eq!(fs::metadata(&path).unwrap().len(), orig_len);

        // Once quiescent (min_idle = 0 in test), compaction trims cleanly on a line boundary.
        assert!(compact_events_jsonl_with_min_idle(&db, &dir, Duration::ZERO).unwrap());

        let new_len = fs::metadata(&path).unwrap().len();
        assert!(new_len <= JSONL_COMPACT_KEEP_BYTES);
        assert!(new_len > 0);
        assert_eq!(
            db.get_meta("events_offset").unwrap().as_deref(),
            Some(new_len.to_string().as_str())
        );
        assert_eq!(
            db.get_meta("jsonl_compacted_while_unsynced")
                .unwrap()
                .as_deref(),
            Some("1")
        );
        let retained = fs::read_to_string(&path).unwrap();
        assert!(retained.ends_with('\n'));
        for line in retained.lines() {
            let parsed: Value = serde_json::from_str(line).expect("retained line must be valid JSON");
            assert!(parsed.get("id").is_some());
        }
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn compact_rejects_offset_greater_than_file_len_and_future_mtime() {
        let dir = temp_dir("compact-guards");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");

        let line = "{\"id\":\"c-000000\",\"ts\":1700000000000,\"sessionId\":\"s1\",\"epoch\":0,\"type\":\"keystroke\",\"bankId\":\"en-common\",\"lineId\":\"l1\",\"idx\":0,\"expected\":\"a\",\"actual\":\"a\",\"correct\":true,\"wasCorrected\":false,\"finger\":\"左1\",\"shiftFinger\":null,\"possibleShiftMiss\":false,\"latencyMs\":100}\n";
        let repeat_count = ((JSONL_COMPACT_THRESHOLD_BYTES as usize) + 64 * 1024) / line.len() + 1;
        {
            let mut f = std::io::BufWriter::new(File::create(&path).unwrap());
            for _ in 0..repeat_count {
                f.write_all(line.as_bytes()).unwrap();
            }
            f.flush().unwrap();
        }
        let orig_len = fs::metadata(&path).unwrap().len();

        // offset > file_len must NOT compact (prevents silently discarding unread tail data)
        db.set_meta("events_offset", &(orig_len + 128).to_string())
            .unwrap();
        assert!(!compact_events_jsonl_with_min_idle(&db, &dir, Duration::ZERO).unwrap());
        assert_eq!(fs::metadata(&path).unwrap().len(), orig_len);

        // Exact offset with future mtime (clock skew) must conservatively defer compaction
        db.set_meta("events_offset", &orig_len.to_string()).unwrap();
        let future_time = std::time::SystemTime::now() + Duration::from_secs(3600);
        OpenOptions::new()
            .write(true)
            .open(&path)
            .unwrap()
            .set_modified(future_time)
            .unwrap();
        assert!(
            !compact_events_jsonl_with_min_idle(&db, &dir, Duration::from_secs(10)).unwrap()
        );
        assert_eq!(fs::metadata(&path).unwrap().len(), orig_len);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn constant_time_eq_and_epoch_and_float_int_parsing() {
        assert!(constant_time_eq(b"", b""));
        assert!(constant_time_eq(b"secret-token", b"secret-token"));
        assert!(!constant_time_eq(b"secret-token", b"secret-tokeN"));
        assert!(!constant_time_eq(b"secret", b"secret-token"));
        assert!(!constant_time_eq(b"secret-token", b"secret"));

        let parsed = serde_json::json!({
            "int": 42,
            "float_up": 12.6,
            "float_neg": -3.2,
            "str": "10"
        });
        assert_eq!(i(&parsed, "int"), 42);
        assert_eq!(i(&parsed, "float_up"), 13);
        assert_eq!(i(&parsed, "float_neg"), -3);
        assert_eq!(i(&parsed, "str"), 0);

        let db = AppDb::open_memory().unwrap();
        db.set_meta("reset_epoch", "1").unwrap();
        let batch = vec![
            sample_key("past", 0),
            sample_key("exact", 1),
            sample_key("future", 2),
            sample_key("huge", u64::MAX),
            serde_json::json!({
                "id": "bad-epoch",
                "ts": 1000,
                "sessionId": "s1",
                "epoch": "invalid",
                "type": "keystroke",
                "bankId": "en-common",
                "lineId": "l1",
                "idx": 0,
                "expected": "a",
                "actual": "a",
                "correct": true,
                "wasCorrected": false,
                "finger": "左1"
            }),
        ];
        assert_eq!(ingest_events_batch(&db, &batch).unwrap(), 1);
        let ids: Vec<String> = db
            .lock_conn()
            .unwrap()
            .prepare("SELECT id FROM keystrokes ORDER BY id")
            .unwrap()
            .query_map([], |r| r.get(0))
            .unwrap()
            .collect::<rusqlite::Result<Vec<_>>>()
            .unwrap();
        assert_eq!(ids, vec!["exact"]);
    }
}
