use crate::db::AppDb;
use rusqlite::params;
use serde_json::Value;
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use tauri::{AppHandle, Emitter};
use tiny_http::{Header, Method, Response, Server, StatusCode};
use uuid::Uuid;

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
    let _io_guard = db.io_lock.lock().expect("io_lock poisoned");
    let next_epoch = db.clear_all().map_err(|e| e.to_string())?;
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
    v.get(key).and_then(|x| x.as_i64()).unwrap_or(0)
}

fn f(v: &Value, key: &str) -> f64 {
    v.get(key).and_then(|x| x.as_f64()).unwrap_or(0.0)
}

fn b(v: &Value, key: &str) -> i64 {
    if v.get(key).and_then(|x| x.as_bool()).unwrap_or(false) {
        1
    } else {
        0
    }
}

pub fn ingest_events_batch(db: &AppDb, raw_events: &[Value]) -> Result<usize, String> {
    if raw_events.is_empty() {
        return Ok(0);
    }
    let current_epoch = db.get_reset_epoch().map_err(|e| e.to_string())?;
    let conn = db.conn.lock().expect("db mutex poisoned");
    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut inserted = 0usize;

    for ev in raw_events {
        let ev_epoch = ev.get("epoch").and_then(|x| x.as_u64()).unwrap_or(0);
        if ev_epoch < current_epoch {
            continue;
        }
        let id = s(ev, "id");
        let ev_type = s(ev, "type");
        let session_id = s(ev, "sessionId");
        let ts = i(ev, "ts");
        if id.is_empty() || ev_type.is_empty() || session_id.is_empty() {
            continue;
        }

        match ev_type.as_str() {
            "session_start" => {
                let changed = tx
                    .execute(
                        "INSERT INTO sessions (id, started_at, bank_id, bank_name, language_id)
                         VALUES (?1, ?2, ?3, ?4, ?5)
                         ON CONFLICT(id) DO UPDATE SET
                            started_at = MIN(started_at, excluded.started_at),
                            bank_id = CASE WHEN bank_id = '' THEN excluded.bank_id ELSE bank_id END,
                            bank_name = CASE WHEN bank_name = '' THEN excluded.bank_name ELSE bank_name END,
                            language_id = CASE WHEN language_id = '' THEN excluded.language_id ELSE language_id END",
                        params![id_or_session(&session_id), ts, s(ev, "bankId"), s(ev, "bankName"), s(ev, "languageId")],
                    )
                    .map_err(|e| e.to_string())?;
                inserted += changed;
            }
            "keystroke" => {
                let shift_finger = ev
                    .get("shiftFinger")
                    .and_then(|x| x.as_str())
                    .map(|x| x.to_string());
                let bigram = ev
                    .get("bigram")
                    .and_then(|x| x.as_str())
                    .filter(|x| x.len() == 2)
                    .map(|x| x.to_string());
                let changed = tx
                    .execute(
                        "INSERT OR IGNORE INTO keystrokes (
                            id, session_id, ts, bank_id, line_id, idx, expected, actual,
                            correct, was_corrected, finger, shift_finger, possible_shift_miss,
                            latency_ms, bigram, same_finger
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16)",
                        params![
                            id,
                            session_id,
                            ts,
                            s(ev, "bankId"),
                            s(ev, "lineId"),
                            i(ev, "idx"),
                            s(ev, "expected"),
                            s(ev, "actual"),
                            b(ev, "correct"),
                            b(ev, "wasCorrected"),
                            s(ev, "finger"),
                            shift_finger,
                            b(ev, "possibleShiftMiss"),
                            i(ev, "latencyMs"),
                            bigram,
                            b(ev, "sameFinger"),
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                inserted += changed;
            }
            "line_complete" => {
                let changed = tx
                    .execute(
                        "INSERT OR IGNORE INTO lines (
                            id, session_id, ts, bank_id, prompt_text, target_text,
                            char_count, hanzi_count, total_keystrokes, error_count,
                            corrected_count, duration_ms, cpm, wpm, accuracy, keystroke_accuracy,
                            avg_error_lag
                         ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?17)",
                        params![
                            id,
                            session_id,
                            ts,
                            s(ev, "bankId"),
                            s(ev, "promptText"),
                            s(ev, "targetText"),
                            i(ev, "charCount"),
                            i(ev, "hanziCount"),
                            i(ev, "totalKeystrokes"),
                            i(ev, "errorCount"),
                            i(ev, "correctedCount"),
                            i(ev, "durationMs"),
                            f(ev, "cpm"),
                            f(ev, "wpm"),
                            f(ev, "accuracy"),
                            f(ev, "keystrokeAccuracy"),
                            f(ev, "avgErrorLagChars"),
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                inserted += changed;
            }
            "session_end" => {
                let changed = tx
                    .execute(
                        "INSERT INTO sessions (
                            id, started_at, ended_at, duration_ms, bank_id, bank_name,
                            total_chars, total_keystrokes, error_count, corrected_count,
                            avg_cpm, avg_wpm, accuracy, keystroke_accuracy
                         ) VALUES (?1, ?2, ?2, ?3, '', '', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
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
                            keystroke_accuracy = excluded.keystroke_accuracy",
                        params![
                            session_id,
                            ts,
                            i(ev, "durationMs"),
                            i(ev, "totalChars"),
                            i(ev, "totalKeystrokes"),
                            i(ev, "errorCount"),
                            i(ev, "correctedCount"),
                            f(ev, "avgCpm"),
                            f(ev, "avgWpm"),
                            f(ev, "accuracy"),
                            f(ev, "keystrokeAccuracy"),
                        ],
                    )
                    .map_err(|e| e.to_string())?;
                inserted += changed;
            }
            _ => {}
        }
    }

    tx.commit().map_err(|e| e.to_string())?;
    Ok(inserted)
}

fn id_or_session(session_id: &str) -> &str {
    session_id
}

pub fn poll_jsonl(db: &AppDb, data_dir: &Path) -> Result<usize, String> {
    let _io_guard = db.io_lock.lock().expect("io_lock poisoned");
    let events_path = data_dir.join("events.jsonl");
    if !events_path.exists() {
        return Ok(0);
    }

    let meta = fs::metadata(&events_path).map_err(|e| e.to_string())?;
    let file_len = meta.len();

    let mut offset = db
        .get_meta("events_offset")
        .map_err(|e| e.to_string())?
        .and_then(|v| v.parse::<u64>().ok())
        .unwrap_or(0);

    if file_len < offset {
        // File was truncated externally; restart from beginning
        offset = 0;
        db.set_meta("events_offset", "0").map_err(|e| e.to_string())?;
    }

    if file_len == offset {
        return Ok(0);
    }

    let mut file = File::open(&events_path).map_err(|e| e.to_string())?;
    file.seek(SeekFrom::Start(offset)).map_err(|e| e.to_string())?;
    let mut buf = Vec::new();
    file.read_to_end(&mut buf).map_err(|e| e.to_string())?;

    // Wait for trailing newline so partial concurrent appends are never skipped
    let last_nl = match buf.iter().rposition(|&b| b == b'\n') {
        Some(pos) => pos,
        None => return Ok(0),
    };

    let complete = &buf[..=last_nl];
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

    let inserted = ingest_events_batch(db, &parsed_events)?;
    let new_offset = offset + (last_nl as u64) + 1;
    db.set_meta("events_offset", &new_offset.to_string())
        .map_err(|e| e.to_string())?;
    Ok(inserted)
}

pub struct DaemonGuard {
    daemon_path: PathBuf,
    token: String,
    stop: Arc<AtomicBool>,
}

impl DaemonGuard {
    pub fn cleanup(&self) {
        self.stop.store(true, Ordering::SeqCst);
        if let Ok(raw) = fs::read_to_string(&self.daemon_path) {
            if let Ok(val) = serde_json::from_str::<Value>(&raw) {
                if val.get("token").and_then(|x| x.as_str()) == Some(&self.token) {
                    let _ = fs::remove_file(&self.daemon_path);
                }
            }
        }
    }
}

impl Drop for DaemonGuard {
    fn drop(&mut self) {
        self.cleanup();
    }
}

fn check_bearer(req_headers: &[Header], expected: &str) -> bool {
    let want = format!("Bearer {}", expected);
    for h in req_headers {
        if h.field.equiv("Authorization") {
            return h.value.as_str() == want;
        }
    }
    false
}

pub fn start_http_server(
    db: Arc<AppDb>,
    data_dir: PathBuf,
    app_handle: Option<AppHandle>,
) -> Result<(u16, String, DaemonGuard), String> {
    fs::create_dir_all(&data_dir).map_err(|e| e.to_string())?;
    let server = Server::http("127.0.0.1:37821")
        .or_else(|_| Server::http("127.0.0.1:0"))
        .map_err(|e| e.to_string())?;
    let port = server
        .server_addr()
        .to_ip()
        .map(|a| a.port())
        .ok_or_else(|| "failed to get server port".to_string())?;
    let token = Uuid::new_v4().simple().to_string();

    let daemon_path = data_dir.join("daemon.json");
    let daemon_tmp = data_dir.join("daemon.json.tmp");
    let daemon_json = serde_json::json!({ "port": port, "token": token }).to_string();
    fs::write(&daemon_tmp, &daemon_json).map_err(|e| e.to_string())?;
    if fs::rename(&daemon_tmp, &daemon_path).is_err() {
        fs::write(&daemon_path, &daemon_json).map_err(|e| e.to_string())?;
        let _ = fs::remove_file(&daemon_tmp);
    }

    let stop = Arc::new(AtomicBool::new(false));
    let stop_bg = stop.clone();
    let token_bg = token.clone();

    thread::spawn(move || {
        while !stop_bg.load(Ordering::SeqCst) {
            let req = match server.recv_timeout(std::time::Duration::from_millis(300)) {
                Ok(Some(r)) => r,
                Ok(None) => continue,
                Err(_) => break,
            };

            if req.method() != &Method::Post || req.url() != "/ingest" {
                let _ = req.respond(Response::from_string("not found").with_status_code(StatusCode(404)));
                continue;
            }

            if !check_bearer(req.headers(), &token_bg) {
                let _ = req.respond(Response::from_string("unauthorized").with_status_code(StatusCode(401)));
                continue;
            }

            let mut body = String::new();
            let mut req = req;
            if req.as_reader().read_to_string(&mut body).is_err() {
                let _ = req.respond(Response::from_string("bad body").with_status_code(StatusCode(400)));
                continue;
            }

            let events: Vec<Value> = match serde_json::from_str::<Value>(&body) {
                Ok(Value::Array(arr)) => arr,
                Ok(obj @ Value::Object(_)) => vec![obj],
                _ => {
                    let _ = req.respond(Response::from_string("invalid json").with_status_code(StatusCode(400)));
                    continue;
                }
            };

            match ingest_events_batch(&db, &events) {
                Ok(inserted) => {
                    if inserted > 0 {
                        if let Some(ref handle) = app_handle {
                            let _ = handle.emit("stats-updated", inserted);
                        }
                    }
                    let _ = req.respond(Response::from_string("ok").with_status_code(StatusCode(200)));
                }
                Err(err) => {
                    let _ = req.respond(Response::from_string(err).with_status_code(StatusCode(500)));
                }
            }
        }
    });

    Ok((
        port,
        token.clone(),
        DaemonGuard {
            daemon_path,
            token,
            stop,
        },
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_dir(label: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("st-rust-{}-{}", label, Uuid::new_v4().simple()));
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
            "latencyMs": 120
        })
    }

    #[test]
    fn ingest_is_idempotent_by_event_id() {
        let db = AppDb::open_memory().unwrap();
        let ev = sample_key("k1", 0);
        assert_eq!(ingest_events_batch(&db, &[ev.clone()]).unwrap(), 1);
        assert_eq!(ingest_events_batch(&db, &[ev]).unwrap(), 0);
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
        use std::io::Write;
        let mut f = OpenOptions::new().append(true).open(&path).unwrap();
        f.write_all(b"\"}\n{corrupt json}\n").unwrap();
        writeln!(f, "{}", sample_key("k3", 0)).unwrap();

        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1); // k3 ingested, truncated/corrupt skipped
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
    fn clear_history_atomic_truncates_and_rejects_stale_epoch() {
        let dir = temp_dir("clear");
        let db = AppDb::open_memory().unwrap();
        let path = dir.join("events.jsonl");
        fs::write(&path, format!("{}\n", sample_key("old", 0))).unwrap();
        assert_eq!(poll_jsonl(&db, &dir).unwrap(), 1);

        let epoch = clear_history_atomic(&db, &dir).unwrap();
        assert_eq!(epoch, 1);
        assert_eq!(fs::metadata(&path).unwrap().len(), 0);
        assert_eq!(fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(), "1");

        // Stale event from epoch 0 rejected
        assert_eq!(ingest_events_batch(&db, &[sample_key("stale", 0)]).unwrap(), 0);
        // Fresh event at epoch 1 accepted
        assert_eq!(ingest_events_batch(&db, &[sample_key("fresh", 1)]).unwrap(), 1);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn write_reset_epoch_overwrites_existing_epoch_file() {
        let dir = temp_dir("epoch-ow");
        write_reset_epoch(&dir, 1).unwrap();
        assert_eq!(fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(), "1");
        write_reset_epoch(&dir, 2).unwrap();
        assert_eq!(fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(), "2");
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

        let conn = db.conn.lock().unwrap();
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
    fn http_server_checks_bearer_token_and_ingests() {
        let dir = temp_dir("http");
        let db = Arc::new(AppDb::open_memory().unwrap());
        let (port, token, _guard) = start_http_server(db.clone(), dir.clone(), None).unwrap();

        // Raw TCP HTTP test (zero extra dev-dependency)
        let send_post = |auth: &str, body: &str| -> u16 {
            use std::io::Write;
            let mut stream = std::net::TcpStream::connect(("127.0.0.1", port)).unwrap();
            let req = format!(
                "POST /ingest HTTP/1.1\r\nHost: 127.0.0.1\r\nAuthorization: {}\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                auth,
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
        assert_eq!(send_post("Bearer wrong", &payload), 401);
        assert_eq!(send_post(&format!("Bearer {}", token), &payload), 200);

        let conn = db.conn.lock().unwrap();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0)).unwrap();
        drop(conn);
        assert_eq!(count, 1);
        let _ = fs::remove_dir_all(&dir);
    }
}
