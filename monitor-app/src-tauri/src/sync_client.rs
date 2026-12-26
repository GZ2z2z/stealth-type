use crate::db::AppDb;
use crate::ingest::{clear_history_to_epoch, ingest_events_batch_with_source};
use crate::progression::{
    export_progression_sync_state, merge_progression_sync_state, ProgressionSyncState,
};
use chrono::Local;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::HashMap;
use std::path::Path;
use std::time::{Duration, Instant};
use uuid::Uuid;

pub const DEFAULT_SYNC_SERVER_URL: &str = "http://127.0.0.1:37890";
const PUSH_BATCH_LIMIT: usize = 2_000;
const MAX_PUSH_BATCHES_PER_RUN: usize = 20;
const PULL_PAGE_LIMIT: usize = 2_000;
const MAX_PULL_PAGES_PER_RUN: usize = 10;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SyncConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub server_url: String,
    #[serde(default)]
    pub token: String,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub device_name: String,
    #[serde(default, alias = "autoOnComplete")]
    pub auto_sync_on_complete: bool,
    #[serde(default, alias = "autoOnStartup")]
    pub auto_sync_on_startup: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RemoteDeviceInfo {
    pub device_id: String,
    pub device_name: String,
    pub platform: String,
    pub app_version: String,
    pub last_seen_at: i64,
    pub last_sync_at: i64,
    pub total_events_pushed: i64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncStatus {
    pub config: SyncConfig,
    pub state: String,
    pub pending_outbox: i64,
    pub last_pushed_seq: i64,
    pub last_pulled_seq: i64,
    pub last_sync_at: Option<i64>,
    pub last_error: Option<String>,
    pub server_version: Option<String>,
    pub devices: Vec<RemoteDeviceInfo>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncTestResult {
    pub ok: bool,
    pub latency_ms: i64,
    pub server_version: Option<String>,
    pub devices_count: i64,
    pub total_events: i64,
    pub authenticated: bool,
    pub message: String,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRunResult {
    pub ok: bool,
    pub pushed: usize,
    pub pulled: usize,
    pub duplicates: usize,
    pub progression_merged: bool,
    pub reset_epoch: u64,
    pub status: SyncStatus,
    pub message: String,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct HealthResponse {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    version: Option<String>,
    #[serde(default)]
    authenticated: bool,
    #[serde(default)]
    total_events: i64,
    #[serde(default)]
    devices_count: i64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PushRequest<'a> {
    device_id: &'a str,
    device_name: &'a str,
    platform: &'a str,
    app_version: &'a str,
    reset_epoch: u64,
    events: &'a [Value],
    progression: &'a ProgressionSyncState,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PushResponse {
    #[serde(default)]
    accepted: usize,
    #[serde(default)]
    duplicates: usize,
    #[serde(default)]
    reset_epoch: u64,
    #[serde(default)]
    devices: Vec<RemoteDeviceInfo>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ConflictResponse {
    #[serde(default)]
    server_reset_epoch: u64,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PullResponse {
    #[serde(default)]
    events: Vec<Value>,
    #[serde(default)]
    next_seq: i64,
    #[serde(default)]
    has_more: bool,
    #[serde(default)]
    reset_epoch: u64,
    #[serde(default)]
    progression: Option<ProgressionSyncState>,
    #[serde(default)]
    devices: Vec<RemoteDeviceInfo>,
}

fn default_device_name() -> String {
    std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "StealthType-PC".to_string())
}

pub fn normalize_server_url(raw: &str) -> Result<String, String> {
    let trimmed = raw.trim().trim_end_matches('/');
    let url = if trimmed.is_empty() {
        DEFAULT_SYNC_SERVER_URL
    } else {
        trimmed
    };
    if !url.starts_with("http://") && !url.starts_with("https://") {
        return Err("同步地址必须以 http:// 或 https:// 开头".to_string());
    }
    Ok(url.to_string())
}

fn ensure_device_id(db: &AppDb) -> Result<String, String> {
    if let Some(existing) = db.get_meta("sync_device_id")? {
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            return Ok(trimmed.to_string());
        }
    }
    let id = Uuid::new_v4().to_string();
    db.set_meta("sync_device_id", &id)?;
    Ok(id)
}

fn load_sync_meta(db: &AppDb) -> Result<HashMap<String, String>, String> {
    let conn = db.lock_conn()?;
    let mut map = HashMap::new();
    let mut stmt = conn
        .prepare("SELECT key, value FROM meta WHERE key LIKE 'sync_%'")
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))
        .map_err(|e| e.to_string())?;
    for (k, v) in rows.flatten() {
        map.insert(k, v);
    }
    Ok(map)
}

pub fn get_sync_config(db: &AppDb) -> Result<SyncConfig, String> {
    let device_id = ensure_device_id(db)?;
    let kv = load_sync_meta(db)?;
    let enabled = kv.get("sync_enabled").map(|v| v == "true").unwrap_or(false);
    let server_url = kv
        .get("sync_server_url")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| DEFAULT_SYNC_SERVER_URL.to_string());
    let token = kv.get("sync_token").cloned().unwrap_or_default();
    let device_name = kv
        .get("sync_device_name")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(default_device_name);
    let auto_sync_on_complete = kv
        .get("sync_auto_on_complete")
        .map(|v| v != "false")
        .unwrap_or(true);
    let auto_sync_on_startup = kv
        .get("sync_auto_on_startup")
        .map(|v| v != "false")
        .unwrap_or(true);

    Ok(SyncConfig {
        enabled,
        server_url,
        token,
        device_id,
        device_name,
        auto_sync_on_complete,
        auto_sync_on_startup,
    })
}

pub fn get_sync_status(db: &AppDb) -> Result<SyncStatus, String> {
    let config = get_sync_config(db)?;
    let kv = load_sync_meta(db)?;
    let last_pushed_seq = kv
        .get("sync_last_pushed_seq")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let last_pulled_seq = kv
        .get("sync_last_pulled_seq")
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let last_sync_at = kv
        .get("sync_last_sync_at")
        .and_then(|v| v.parse::<i64>().ok())
        .filter(|&ts| ts > 0);
    let last_error = kv
        .get("sync_last_error")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let server_version = kv
        .get("sync_server_version")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty());
    let devices: Vec<RemoteDeviceInfo> = kv
        .get("sync_devices_json")
        .and_then(|raw| serde_json::from_str(raw).ok())
        .unwrap_or_default();

    let current_epoch = db.get_reset_epoch()? as i64;
    let pending_outbox: i64 = {
        let conn = db.lock_conn()?;
        conn.query_row(
            "SELECT COUNT(*) FROM sync_outbox WHERE seq > ?1 AND epoch >= ?2",
            params![last_pushed_seq, current_epoch],
            |r| r.get(0),
        )
        .unwrap_or(0)
    };

    let saved_state = kv.get("sync_state").map(|s| s.as_str()).unwrap_or("");
    let state = if !config.enabled {
        "disabled".to_string()
    } else if !saved_state.is_empty() {
        saved_state.to_string()
    } else if last_sync_at.is_some() {
        "synced".to_string()
    } else {
        "idle".to_string()
    };

    Ok(SyncStatus {
        config,
        state,
        pending_outbox,
        last_pushed_seq,
        last_pulled_seq,
        last_sync_at,
        last_error,
        server_version,
        devices,
    })
}

pub fn update_sync_config(db: &AppDb, input: SyncConfig) -> Result<SyncStatus, String> {
    let existing_device_id = ensure_device_id(db)?;
    let server_url = normalize_server_url(&input.server_url)?;
    let token = input.token.trim().to_string();
    let device_id = if input.device_id.trim().is_empty() {
        existing_device_id
    } else {
        input.device_id.trim().to_string()
    };
    let device_name = if input.device_name.trim().is_empty() {
        default_device_name()
    } else {
        input.device_name.trim().chars().take(64).collect()
    };

    let next_state = if input.enabled { "idle" } else { "disabled" };
    {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        let pairs = [
            (
                "sync_enabled",
                if input.enabled { "true" } else { "false" }.to_string(),
            ),
            ("sync_server_url", server_url),
            ("sync_token", token),
            ("sync_device_id", device_id),
            ("sync_device_name", device_name),
            (
                "sync_auto_on_complete",
                if input.auto_sync_on_complete {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
            (
                "sync_auto_on_startup",
                if input.auto_sync_on_startup {
                    "true"
                } else {
                    "false"
                }
                .to_string(),
            ),
            ("sync_state", next_state.to_string()),
            ("sync_last_error", String::new()),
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
    }

    get_sync_status(db)
}

fn build_http_agent(read_timeout_secs: u64) -> ureq::Agent {
    ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(3))
        .timeout_read(Duration::from_secs(read_timeout_secs))
        .timeout_write(Duration::from_secs(read_timeout_secs))
        .build()
}

pub fn test_sync_connection(server_url: &str, token: &str) -> Result<SyncTestResult, String> {
    let base = normalize_server_url(server_url)?;
    let url = format!("{}/api/v1/health", base);
    let agent = build_http_agent(5);
    let trimmed_token = token.trim();

    let started = Instant::now();
    let mut req = agent.get(&url);
    if !trimmed_token.is_empty() {
        req = req.set("Authorization", &format!("Bearer {}", trimmed_token));
    }

    match req.call() {
        Ok(resp) => {
            let latency_ms = started.elapsed().as_millis() as i64;
            let parsed: HealthResponse = match resp.into_json() {
                Ok(v) => v,
                Err(err) => {
                    return Ok(SyncTestResult {
                        ok: false,
                        latency_ms,
                        server_version: None,
                        devices_count: 0,
                        total_events: 0,
                        authenticated: false,
                        message: format!("服务端返回格式异常: {}", err),
                    });
                }
            };
            if !parsed.ok {
                return Ok(SyncTestResult {
                    ok: false,
                    latency_ms,
                    server_version: parsed.version,
                    devices_count: parsed.devices_count,
                    total_events: parsed.total_events,
                    authenticated: parsed.authenticated,
                    message: "同步服务端状态异常".to_string(),
                });
            }
            if !trimmed_token.is_empty() && !parsed.authenticated {
                return Ok(SyncTestResult {
                    ok: false,
                    latency_ms,
                    server_version: parsed.version,
                    devices_count: parsed.devices_count,
                    total_events: parsed.total_events,
                    authenticated: false,
                    message: "服务端在线，但访问令牌（Token）校验未通过".to_string(),
                });
            }
            let message = if parsed.authenticated {
                format!("连接成功 · 延迟 {} ms", latency_ms)
            } else {
                format!(
                    "服务端在线（{} ms），请填写访问令牌后开启同步",
                    latency_ms
                )
            };
            Ok(SyncTestResult {
                ok: true,
                latency_ms,
                server_version: parsed.version,
                devices_count: parsed.devices_count,
                total_events: parsed.total_events,
                authenticated: parsed.authenticated,
                message,
            })
        }
        Err(ureq::Error::Status(code, _)) => {
            let latency_ms = started.elapsed().as_millis() as i64;
            Ok(SyncTestResult {
                ok: false,
                latency_ms,
                server_version: None,
                devices_count: 0,
                total_events: 0,
                authenticated: false,
                message: format!("同步服务返回 HTTP {}", code),
            })
        }
        Err(ureq::Error::Transport(err)) => {
            let latency_ms = started.elapsed().as_millis() as i64;
            Ok(SyncTestResult {
                ok: false,
                latency_ms,
                server_version: None,
                devices_count: 0,
                total_events: 0,
                authenticated: false,
                message: format!(
                    "无法连接同步服务（请确认 SSH 隧道与服务端已启动）：{}",
                    err
                ),
            })
        }
    }
}

fn read_outbox_batch(
    db: &AppDb,
    after_seq: i64,
    min_epoch: u64,
    limit: usize,
) -> Result<Vec<(i64, Value)>, String> {
    let conn = db.lock_conn()?;
    let mut stmt = conn
        .prepare(
            "SELECT seq, payload_json
             FROM sync_outbox
             WHERE seq > ?1 AND epoch >= ?2
             ORDER BY seq ASC
             LIMIT ?3",
        )
        .map_err(|e| e.to_string())?;
    let rows = stmt
        .query_map(params![after_seq, min_epoch as i64, limit as i64], |r| {
            Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?))
        })
        .map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    for (seq, raw) in rows.flatten() {
        if let Ok(val) = serde_json::from_str::<Value>(&raw) {
            out.push((seq, val));
        }
    }
    Ok(out)
}

fn record_sync_failure(db: &AppDb, state: &str, err_msg: &str) -> Result<SyncStatus, String> {
    db.set_meta("sync_state", state)?;
    db.set_meta("sync_last_error", err_msg)?;
    get_sync_status(db)
}

fn persist_devices(db: &AppDb, devices: &[RemoteDeviceInfo]) {
    if let Ok(json) = serde_json::to_string(devices) {
        let _ = db.set_meta("sync_devices_json", &json);
    }
}

/// Pre-sync builds already persisted events locally without populating sync_outbox.
/// Only queue complete, previously ingested rows from the current history epoch.
/// Remote pulls never append to events.jsonl, so they cannot re-enter the queue.
fn backfill_legacy_events(db: &AppDb, data_dir: &Path) -> Result<usize, String> {
    use std::io::{BufRead, BufReader, Read};

    if db.get_meta("sync_backfilled_v1")?.is_some() {
        return Ok(0);
    }
    let _io = db.lock_io()?;
    let offset = db.get_meta("events_offset")?
        .and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
    let epoch = db.get_reset_epoch()?;
    let path = data_dir.join("events.jsonl");
    let mut conn = db.lock_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut added = 0;
    if offset > 0 && path.try_exists().map_err(|e| e.to_string())? {
        let file = std::fs::File::open(path).map_err(|e| e.to_string())?;
        let mut insert = tx.prepare(
            "INSERT OR IGNORE INTO sync_outbox(event_id, epoch, payload_json, created_at)
             SELECT ?1, ?2, ?3, ?4 WHERE CASE ?5
             WHEN 'keystroke' THEN EXISTS(SELECT 1 FROM keystrokes WHERE id=?1 AND session_id=?6)
             WHEN 'line_complete' THEN EXISTS(SELECT 1 FROM lines WHERE id=?1 AND session_id=?6)
             WHEN 'session_start' THEN EXISTS(SELECT 1 FROM sessions WHERE id=?6)
             WHEN 'session_end' THEN EXISTS(SELECT 1 FROM sessions WHERE id=?6 AND ended_at IS NOT NULL)
             ELSE 0 END"
        ).map_err(|e| e.to_string())?;
        let now = Local::now().timestamp_millis();
        let mut reader = BufReader::new(file.take(offset));
        let mut line = Vec::new();
        loop {
            line.clear();
            let n = reader.by_ref().take(2 * 1024 * 1024).read_until(b'\n', &mut line)
                .map_err(|e| e.to_string())?;
            if n == 0 { break; }
            if !line.ends_with(b"\n") {
                reader.skip_until(b'\n').map_err(|e| e.to_string())?;
                continue;
            }
            let Ok(payload) = std::str::from_utf8(&line) else { continue };
            let payload = payload.trim().trim_start_matches('\u{feff}');
            let Ok(ev) = serde_json::from_str::<Value>(payload) else { continue };
            if ev["epoch"].as_u64().unwrap_or(0) != epoch { continue; }
            let (Some(id), Some(kind), Some(session)) =
                (ev["id"].as_str(), ev["type"].as_str(), ev["sessionId"].as_str())
                else { continue };
            if id.is_empty() || session.is_empty() { continue; }
            added += insert.execute(params![id, epoch, payload, now, kind, session])
                .map_err(|e| e.to_string())?;
        }
    }
    tx.execute("INSERT OR REPLACE INTO meta(key,value) VALUES ('sync_backfilled_v1','1')", [])
        .map_err(|e| e.to_string())?;
    tx.commit().map_err(|e| e.to_string())?;
    Ok(added)
}

pub fn sync_now(db: &AppDb, data_dir: &Path) -> Result<SyncRunResult, String> {
    let _sync_guard = db.lock_sync()?;
    let config = get_sync_config(db)?;
    let base = match normalize_server_url(&config.server_url) {
        Ok(u) => u,
        Err(msg) => {
            let status = record_sync_failure(db, "error", &msg)?;
            return Ok(SyncRunResult {
                ok: false,
                pushed: 0,
                pulled: 0,
                duplicates: 0,
                progression_merged: false,
                reset_epoch: db.get_reset_epoch().unwrap_or(0),
                status,
                message: msg,
            });
        }
    };
    if config.token.trim().is_empty() {
        let msg = "请先在云端同步设置中填写访问令牌（Token）".to_string();
        let status = record_sync_failure(db, "error", &msg)?;
        return Ok(SyncRunResult {
            ok: false,
            pushed: 0,
            pulled: 0,
            duplicates: 0,
            progression_merged: false,
            reset_epoch: db.get_reset_epoch().unwrap_or(0),
            status,
            message: msg,
        });
    }

    backfill_legacy_events(db, data_dir)?;
    let agent = build_http_agent(10);
    let auth_header = format!("Bearer {}", config.token.trim());
    let mut local_epoch = db.get_reset_epoch()?;
    let mut last_pushed_seq = db
        .get_meta("sync_last_pushed_seq")?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let mut last_pulled_seq = db
        .get_meta("sync_last_pulled_seq")?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);

    let mut total_pushed = 0usize;
    let mut total_duplicates = 0usize;
    let mut total_pulled = 0usize;
    let mut progression_merged = false;
    let mut epoch_realigned = false;

    // 1. Push outbox batches + local progression state
    let push_url = format!("{}/api/v1/sync/push", base);
    let progression_snapshot = export_progression_sync_state(db)?;
    for batch_num in 0..MAX_PUSH_BATCHES_PER_RUN {
        let batch = read_outbox_batch(db, last_pushed_seq, local_epoch, PUSH_BATCH_LIMIT)?;
        if batch.is_empty() && batch_num > 0 {
            break;
        }
        let max_seq = batch.last().map(|(seq, _)| *seq);
        let events: Vec<Value> = batch.into_iter().map(|(_, v)| v).collect();
        let sent_len = events.len();

        let payload = PushRequest {
            device_id: &config.device_id,
            device_name: &config.device_name,
            platform: std::env::consts::OS,
            app_version: env!("CARGO_PKG_VERSION"),
            reset_epoch: local_epoch,
            events: &events,
            progression: &progression_snapshot,
        };

        let resp = agent
            .post(&push_url)
            .set("Authorization", &auth_header)
            .send_json(&payload);

        match resp {
            Ok(ok_resp) => {
                let parsed: PushResponse = ok_resp
                    .into_json()
                    .map_err(|e| format!("解析同步推送响应失败: {}", e))?;
                total_pushed += parsed.accepted;
                total_duplicates += parsed.duplicates;
                if parsed.reset_epoch > local_epoch {
                    local_epoch = parsed.reset_epoch;
                }
                if !parsed.devices.is_empty() {
                    persist_devices(db, &parsed.devices);
                }
                if let Some(seq) = max_seq {
                    last_pushed_seq = seq;
                    db.set_meta("sync_last_pushed_seq", &last_pushed_seq.to_string())?;
                }
                if sent_len < PUSH_BATCH_LIMIT {
                    break;
                }
            }
            Err(ureq::Error::Status(401, _)) => {
                let msg = "访问令牌无效（HTTP 401）".to_string();
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Status(409, err_resp)) => {
                let conflict: ConflictResponse = err_resp
                    .into_json()
                    .unwrap_or(ConflictResponse {
                        server_reset_epoch: local_epoch + 1,
                    });
                if conflict.server_reset_epoch > local_epoch {
                    local_epoch = clear_history_to_epoch(
                        db,
                        data_dir,
                        Some(conflict.server_reset_epoch),
                    )?;
                    last_pulled_seq = 0;
                    epoch_realigned = true;
                    break; // Skip pushing stale local events; proceed directly to pull fresh remote state
                }
                let msg = format!(
                    "云端与本地历史代际冲突（server={} / local={}）",
                    conflict.server_reset_epoch, local_epoch
                );
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Status(code, _)) => {
                let msg = format!("推送同步失败（HTTP {}）", code);
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Transport(err)) => {
                let msg = format!("同步服务离线，本地队列已安全保留：{}", err);
                let status = record_sync_failure(db, "offline", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
        }
    }

    // 2. Pull incremental events + merged progression state from server
    for _ in 0..MAX_PULL_PAGES_PER_RUN {
        let pull_url = format!(
            "{}/api/v1/sync/pull?since={}&limit={}",
            base, last_pulled_seq, PULL_PAGE_LIMIT
        );
        let resp = agent
            .get(&pull_url)
            .set("Authorization", &auth_header)
            .call();

        match resp {
            Ok(ok_resp) => {
                let parsed: PullResponse = ok_resp
                    .into_json()
                    .map_err(|e| format!("解析同步拉取响应失败: {}", e))?;

                if parsed.reset_epoch > local_epoch {
                    local_epoch =
                        clear_history_to_epoch(db, data_dir, Some(parsed.reset_epoch))?;
                    last_pulled_seq = 0;
                    epoch_realigned = true;
                }

                if !parsed.events.is_empty() {
                    // queue_for_sync = false so pulled remote events NEVER re-enter sync_outbox
                    let inserted =
                        ingest_events_batch_with_source(db, &parsed.events, false)?;
                    total_pulled += inserted;
                }

                if let Some(ref remote_prog) = parsed.progression {
                    if merge_progression_sync_state(db, remote_prog)? {
                        progression_merged = true;
                    }
                }

                if !parsed.devices.is_empty() {
                    persist_devices(db, &parsed.devices);
                }

                let prev_seq = last_pulled_seq;
                if parsed.next_seq > last_pulled_seq {
                    last_pulled_seq = parsed.next_seq;
                    db.set_meta("sync_last_pulled_seq", &last_pulled_seq.to_string())?;
                }

                if !parsed.has_more || parsed.next_seq <= prev_seq {
                    break;
                }
            }
            Err(ureq::Error::Status(401, _)) => {
                let msg = "访问令牌无效（HTTP 401）".to_string();
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Status(code, _)) => {
                let msg = format!("拉取同步失败（HTTP {}）", code);
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Transport(err)) => {
                let msg = format!("拉取中断（服务离线）：{}", err);
                let status = record_sync_failure(db, "offline", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
        }
    }

    // Refresh cached server_version from health if missing (best-effort)
    if db
        .get_meta("sync_server_version")?
        .unwrap_or_default()
        .is_empty()
    {
        if let Ok(health) = test_sync_connection(&base, &config.token) {
            if let Some(ver) = health.server_version {
                let _ = db.set_meta("sync_server_version", &ver);
            }
        }
    }

    let now_ms = Local::now().timestamp_millis();
    db.set_meta("sync_last_sync_at", &now_ms.to_string())?;
    db.set_meta("sync_state", "synced")?;
    db.set_meta("sync_last_error", "")?;

    let status = get_sync_status(db)?;
    let message = if epoch_realigned {
        format!(
            "已对齐云端重置代际 #{}，拉取 {} 条记录",
            local_epoch, total_pulled
        )
    } else if total_pushed == 0 && total_pulled == 0 && !progression_merged {
        "云端已是最新状态".to_string()
    } else {
        format!(
            "同步完成：上传 {} 条、拉取 {} 条{}",
            total_pushed,
            total_pulled,
            if progression_merged { "、已合并成长进度" } else { "" }
        )
    };

    Ok(SyncRunResult {
        ok: true,
        pushed: total_pushed,
        pulled: total_pulled,
        duplicates: total_duplicates,
        progression_merged,
        reset_epoch: local_epoch,
        status,
        message,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ingest::ingest_local_events_batch;
    use crate::progression::{
        claim_daily_checkin, get_progression, submit_rank_exam, RankExamSubmission,
    };
    use serde_json::json;
    use std::fs;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::sync::{Arc, Mutex};
    use std::thread;
    use tiny_http::{Method, Response, Server, StatusCode};

    fn temp_dir(label: &str) -> std::path::PathBuf {
        let dir =
            std::env::temp_dir().join(format!("st-sync-{}-{}", label, Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[test]
    fn backfill_only_queues_known_local_events_once() {
        let db = AppDb::open_memory().unwrap();
        let dir = temp_dir("legacy");
        db.set_meta("reset_epoch", "1").unwrap();
        let event = |id: &str, epoch: u64| json!({
            "id": id, "sessionId": "s1", "type": "keystroke", "ts": 101, "epoch": epoch
        });
        ingest_events_batch_with_source(&db, &[event("old", 1), event("remote", 1)], false).unwrap();
        ingest_events_batch_with_source(&db, &[event("recent", 1)], true).unwrap();
        let lines = [event("old", 1), event("old", 1), event("recent", 1),
            event("unknown", 1), event("remote", 0)]
            .iter().map(|v| format!("{v}\n")).collect::<String>();
        fs::write(dir.join("events.jsonl"), format!("{lines}{}\n", event("remote", 1))).unwrap();
        db.set_meta("events_offset", &lines.len().to_string()).unwrap();
        assert_eq!(backfill_legacy_events(&db, &dir).unwrap(), 1);
        assert_eq!(backfill_legacy_events(&db, &dir).unwrap(), 0);
        let batch = read_outbox_batch(&db, 0, 1, 100).unwrap();
        assert_eq!(batch.len(), 2);
        assert_eq!(batch[1].1["id"], "old");
        fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn sync_config_normalizes_and_validates_url() {
        let db = AppDb::open_memory().unwrap();
        assert!(normalize_server_url("ftp://bad").is_err());
        assert_eq!(
            normalize_server_url("  http://127.0.0.1:37890/  ").unwrap(),
            "http://127.0.0.1:37890"
        );
        assert_eq!(normalize_server_url("").unwrap(), DEFAULT_SYNC_SERVER_URL);

        let st = update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: "http://127.0.0.1:37890/".to_string(),
                token: "  secret-token  ".to_string(),
                device_id: "".to_string(),
                device_name: "Work-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: false,
            },
        )
        .unwrap();
        assert!(st.config.enabled);
        assert_eq!(st.config.server_url, "http://127.0.0.1:37890");
        assert_eq!(st.config.token, "secret-token");
        assert!(!st.config.device_id.is_empty());
        assert_eq!(st.config.device_name, "Work-PC");
        assert!(st.config.auto_sync_on_complete);
        assert!(!st.config.auto_sync_on_startup);
        assert_eq!(st.state, "idle");
    }

    #[test]
    fn outbox_queues_local_events_and_roundtrips_push_pull_zero_duplicates() {
        // Start an in-memory mock sync server implementing the locked /api/v1/* contract
        struct MockState {
            events: Vec<(i64, Value)>,
            seen_ids: std::collections::HashSet<String>,
            progression: ProgressionSyncState,
            devices: Vec<RemoteDeviceInfo>,
        }
        let server = Arc::new(Server::http("127.0.0.1:0").unwrap());
        let port = server.server_addr().to_ip().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let token = "test-sync-token-123";
        let state = Arc::new(Mutex::new(MockState {
            events: vec![(
                1,
                json!({
                    "id": "remote-k1", "ts": 1700000005000i64, "sessionId": "s-remote",
                    "epoch": 0, "type": "keystroke", "bankId": "en-common", "lineId": "l-remote",
                    "idx": 0, "expected": "a", "actual": "a", "correct": true, "wasCorrected": false,
                    "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 110, "tokenText": "a", "sameFinger": false
                }),
            )],
            seen_ids: ["remote-k1".to_string()].into_iter().collect(),
            progression: ProgressionSyncState::default(),
            devices: Vec::new(),
        }));

        let server_bg = server.clone();
        let stop_bg = stop.clone();
        let state_bg = state.clone();
        let handle = thread::spawn(move || {
            while !stop_bg.load(Ordering::SeqCst) {
                let mut req = match server_bg.recv_timeout(Duration::from_millis(100)) {
                    Ok(Some(r)) => r,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                let auth_ok = req.headers().iter().any(|h| {
                    h.field.equiv("Authorization") && h.value.as_str() == format!("Bearer {}", token)
                });
                let url = req.url().to_string();
                if req.method() == &Method::Get && url == "/api/v1/health" {
                    let st = state_bg.lock().unwrap();
                    let body = json!({
                        "ok": true,
                        "version": "0.6.0",
                        "uptimeSec": 12,
                        "authenticated": auth_ok,
                        "totalEvents": st.events.len(),
                        "devicesCount": st.devices.len(),
                        "resetEpoch": 0,
                        "serverTimeMs": 1700000009000i64
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(200)));
                    continue;
                }
                if !auth_ok {
                    let _ = req.respond(
                        Response::from_string(r#"{"ok":false}"#).with_status_code(StatusCode(401)),
                    );
                    continue;
                }
                if req.method() == &Method::Post && url == "/api/v1/sync/push" {
                    let mut raw = String::new();
                    req.as_reader().read_to_string(&mut raw).unwrap();
                    let v: Value = serde_json::from_str(&raw).unwrap();
                    let mut st = state_bg.lock().unwrap();
                    let mut accepted = 0usize;
                    let mut duplicates = 0usize;
                    if let Some(arr) = v.get("events").and_then(|x| x.as_array()) {
                        for ev in arr {
                            let id = ev.get("id").and_then(|x| x.as_str()).unwrap_or("").to_string();
                            if st.seen_ids.insert(id) {
                                let seq = (st.events.len() as i64) + 1;
                                st.events.push((seq, ev.clone()));
                                accepted += 1;
                            } else {
                                duplicates += 1;
                            }
                        }
                    }
                    if let Some(prog) = v.get("progression") {
                        if let Ok(parsed) = serde_json::from_value::<ProgressionSyncState>(prog.clone()) {
                            for c in parsed.checkins {
                                if !st.progression.checkins.iter().any(|x| x.date == c.date) {
                                    st.progression.checkins.push(c);
                                }
                            }
                            for r in parsed.claimed_rewards {
                                if !st.progression.claimed_rewards.iter().any(|x| x.claim_key == r.claim_key) {
                                    st.progression.claimed_rewards.push(r);
                                }
                            }
                            for u in parsed.unlocked_items {
                                if !st.progression.unlocked_items.iter().any(|x| x.item_id == u.item_id) {
                                    st.progression.unlocked_items.push(u);
                                }
                            }
                            for (slot, eq) in parsed.equipped_items {
                                let replace = st
                                    .progression
                                    .equipped_items
                                    .get(&slot)
                                    .map(|cur| eq.updated_at > cur.updated_at)
                                    .unwrap_or(true);
                                if replace {
                                    st.progression.equipped_items.insert(slot, eq);
                                }
                            }
                            if parsed.streak_shields.updated_at > st.progression.streak_shields.updated_at {
                                st.progression.streak_shields = parsed.streak_shields;
                            }
                            for ex in parsed.passed_exams {
                                if let Some(cur) = st
                                    .progression
                                    .passed_exams
                                    .iter_mut()
                                    .find(|x| x.target_tier_id == ex.target_tier_id)
                                {
                                    cur.passed_at = cur.passed_at.min(ex.passed_at);
                                    cur.best_cpm = cur.best_cpm.max(ex.best_cpm);
                                    cur.best_accuracy = cur.best_accuracy.max(ex.best_accuracy);
                                } else {
                                    st.progression.passed_exams.push(ex);
                                }
                            }
                        }
                    }
                    let dev = RemoteDeviceInfo {
                        device_id: v["deviceId"].as_str().unwrap_or("").to_string(),
                        device_name: v["deviceName"].as_str().unwrap_or("").to_string(),
                        platform: v["platform"].as_str().unwrap_or("windows").to_string(),
                        app_version: v["appVersion"].as_str().unwrap_or("0.6.0").to_string(),
                        last_seen_at: 1700000009000,
                        last_sync_at: 1700000009000,
                        total_events_pushed: accepted as i64,
                    };
                    st.devices = vec![dev];
                    let body = json!({
                        "ok": true,
                        "accepted": accepted,
                        "duplicates": duplicates,
                        "serverSeq": st.events.len(),
                        "resetEpoch": 0,
                        "devices": st.devices
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(200)));
                } else if req.method() == &Method::Get && url.starts_with("/api/v1/sync/pull") {
                    let since: i64 = url
                        .split("since=")
                        .nth(1)
                        .and_then(|s| s.split('&').next())
                        .and_then(|n| n.parse().ok())
                        .unwrap_or(0);
                    let st = state_bg.lock().unwrap();
                    let slice: Vec<Value> = st
                        .events
                        .iter()
                        .filter(|(seq, _)| *seq > since)
                        .map(|(_, ev)| ev.clone())
                        .collect();
                    let next_seq = st.events.last().map(|(seq, _)| *seq).unwrap_or(since);
                    let body = json!({
                        "ok": true,
                        "events": slice,
                        "nextSeq": next_seq,
                        "hasMore": false,
                        "resetEpoch": 0,
                        "progression": st.progression,
                        "devices": st.devices
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(200)));
                }
            }
        });

        let dir = temp_dir("roundtrip");
        let db = AppDb::open_memory().unwrap();
        let base_url = format!("http://127.0.0.1:{}", port);

        // Health check: wrong token fails, valid token passes
        let bad_test = test_sync_connection(&base_url, "wrong").unwrap();
        assert!(!bad_test.ok);
        let ok_test = test_sync_connection(&base_url, token).unwrap();
        assert!(ok_test.ok && ok_test.authenticated);
        assert_eq!(ok_test.server_version.as_deref(), Some("0.6.0"));

        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: base_url.clone(),
                token: token.to_string(),
                device_id: "pc-a".to_string(),
                device_name: "Office-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        // Queue a local event + check-in
        let local_ev = vec![json!({
            "id": "local-k1", "ts": 1700000001000i64, "sessionId": "s-local", "type": "keystroke",
            "bankId": "num-pure", "lineId": "l-local", "idx": 0,
            "expected": "5", "actual": "5", "correct": true, "wasCorrected": false,
            "finger": "左4", "shiftFinger": null, "possibleShiftMiss": false,
            "latencyMs": 120, "tokenText": "5", "sameFinger": false
        })];
        assert_eq!(ingest_local_events_batch(&db, &dir, &local_ev).unwrap(), 1);
        claim_daily_checkin(&db).unwrap();
        db.lock_conn().unwrap().execute(
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'milestone', 10100, 0, 1000)", [],
        ).unwrap();
        submit_rank_exam(
            &db,
            &RankExamSubmission {
                target_tier_id: "silver".to_string(),
                avg_cpm: 135.0,
                accuracy: 0.93,
                keystroke_accuracy: 0.92,
                total_keystrokes: 200,
                duration_ms: 88_000,
                lines_completed: 4,
            },
        )
        .unwrap();
        assert_eq!(get_sync_status(&db).unwrap().pending_outbox, 1);

        // First sync: pushes local-k1 (1), pulls remote-k1 (1), does NOT re-queue remote-k1!
        let r1 = sync_now(&db, &dir).unwrap();
        assert!(r1.ok);
        assert_eq!(r1.pushed, 1);
        assert_eq!(r1.pulled, 1);
        assert_eq!(r1.status.pending_outbox, 0);
        assert_eq!(r1.status.state, "synced");
        assert_eq!(r1.status.devices.len(), 1);

        // Verify both keystrokes exist locally and sync_outbox STILL has only local-k1 (zero ping-pong!)
        {
            let conn = db.lock_conn().unwrap();
            let ks_cnt: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            let outbox_cnt: i64 = conn
                .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ks_cnt, 2);
            assert_eq!(outbox_cnt, 1);
        }

        // Second sync: zero pushes, zero pulls, zero duplicates
        let r2 = sync_now(&db, &dir).unwrap();
        assert!(r2.ok);
        assert_eq!(r2.pushed, 0);
        assert_eq!(r2.pulled, 0);
        assert_eq!(r2.duplicates, 0);

        // Second fresh PC pulls everything cleanly including check-in progression!
        let dir_b = temp_dir("pc-b");
        let db_b = AppDb::open_memory().unwrap();
        update_sync_config(
            &db_b,
            SyncConfig {
                enabled: true,
                server_url: base_url,
                token: token.to_string(),
                device_id: "pc-b".to_string(),
                device_name: "Home-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();
        let rb = sync_now(&db_b, &dir_b).unwrap();
        assert!(rb.ok);
        assert_eq!(rb.pulled, 2);
        assert!(rb.progression_merged);
        let prog_b = get_progression(&db_b).unwrap();
        assert!(prog_b.checked_in_today);
        assert_eq!(prog_b.passed_exams.len(), 1);
        assert_eq!(prog_b.passed_exams[0].target_tier_id, "silver");

        stop.store(true, Ordering::SeqCst);
        server.unblock();
        let _ = handle.join();
        let _ = fs::remove_dir_all(&dir);
        let _ = fs::remove_dir_all(&dir_b);
    }

    #[test]
    fn sync_offline_preserves_outbox_and_handles_409_epoch_realignment() {
        let dir = temp_dir("offline-409");
        let db = AppDb::open_memory().unwrap();

        // Point at a closed ephemeral port to simulate offline tunnel
        let closed_port = {
            let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: format!("http://127.0.0.1:{}", closed_port),
                token: "tok".to_string(),
                device_id: "pc-off".to_string(),
                device_name: "Offline-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        let local_ev = vec![json!({
            "id": "off-k1", "ts": 1700000001000i64, "sessionId": "s-off", "type": "keystroke",
            "bankId": "num-pure", "lineId": "l-off", "idx": 0,
            "expected": "7", "actual": "7", "correct": true, "wasCorrected": false,
            "finger": "右2", "shiftFinger": null, "possibleShiftMiss": false,
            "latencyMs": 100, "tokenText": "7", "sameFinger": false
        })];
        assert_eq!(ingest_local_events_batch(&db, &dir, &local_ev).unwrap(), 1);

        let off_res = sync_now(&db, &dir).unwrap();
        assert!(!off_res.ok);
        assert_eq!(off_res.status.state, "offline");
        assert_eq!(off_res.status.pending_outbox, 1); // Zero outbox loss!

        // Now spin up a mock server at serverResetEpoch = 3 returning 409 on epoch 0 push,
        // then serving a fresh epoch-3 event on pull.
        let server = Arc::new(Server::http("127.0.0.1:0").unwrap());
        let port = server.server_addr().to_ip().unwrap().port();
        let stop = Arc::new(AtomicBool::new(false));
        let server_bg = server.clone();
        let stop_bg = stop.clone();
        let handle = thread::spawn(move || {
            while !stop_bg.load(Ordering::SeqCst) {
                let req = match server_bg.recv_timeout(Duration::from_millis(100)) {
                    Ok(Some(r)) => r,
                    Ok(None) => continue,
                    Err(_) => break,
                };
                let url = req.url().to_string();
                if req.method() == &Method::Post && url == "/api/v1/sync/push" {
                    let body = json!({
                        "ok": false,
                        "error": "epoch_mismatch",
                        "serverResetEpoch": 3
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(409)));
                } else if req.method() == &Method::Get && url.starts_with("/api/v1/sync/pull") {
                    let body = json!({
                        "ok": true,
                        "events": [{
                            "id": "ep3-k1", "ts": 1700000099000i64, "sessionId": "s-ep3",
                            "epoch": 3, "type": "keystroke", "bankId": "num-pure", "lineId": "l-ep3",
                            "idx": 0, "expected": "9", "actual": "9", "correct": true, "wasCorrected": false,
                            "finger": "右4", "shiftFinger": null, "possibleShiftMiss": false,
                            "latencyMs": 95, "tokenText": "9", "sameFinger": false
                        }],
                        "nextSeq": 1,
                        "hasMore": false,
                        "resetEpoch": 3,
                        "progression": ProgressionSyncState::default(),
                        "devices": []
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(200)));
                } else if req.method() == &Method::Get && url == "/api/v1/health" {
                    let body = json!({
                        "ok": true, "version": "0.6.0", "authenticated": true,
                        "totalEvents": 1, "devicesCount": 1
                    })
                    .to_string();
                    let _ = req.respond(Response::from_string(body).with_status_code(StatusCode(200)));
                }
            }
        });

        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: format!("http://127.0.0.1:{}", port),
                token: "tok".to_string(),
                device_id: "pc-off".to_string(),
                device_name: "Offline-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        let res = sync_now(&db, &dir).unwrap();
        assert!(res.ok);
        assert_eq!(res.reset_epoch, 3);
        assert_eq!(res.pulled, 1);
        assert_eq!(db.get_reset_epoch().unwrap(), 3);
        assert_eq!(
            fs::read_to_string(dir.join("reset-epoch")).unwrap().trim(),
            "3"
        );

        stop.store(true, Ordering::SeqCst);
        server.unblock();
        let _ = handle.join();
        let _ = fs::remove_dir_all(&dir);
    }
}
