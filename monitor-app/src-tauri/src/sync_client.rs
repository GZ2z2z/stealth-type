use crate::db::AppDb;
use crate::ingest::{clear_history_to_epoch, ingest_events_batch_with_source};
use crate::progression::{
    export_progression_sync_state, merge_progression_sync_state, ProgressionSyncState,
};
use chrono::Local;
use rusqlite::{params, Connection, OptionalExtension};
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
    pub epoch_realigned: bool,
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
    #[serde(skip_serializing_if = "Option::is_none")]
    growth_started_at: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    growth_coin_credit: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    progression: Option<&'a ProgressionSyncState>,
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
    #[serde(default)]
    server_growth_started_at: Option<i64>,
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

const INSECURE_HTTP_WARNING: &str =
    "⚠️ 警告：非本机地址使用明文 HTTP 存在令牌与击键泄露风险，建议改用 SSH 隧道或 HTTPS";

pub fn is_insecure_remote_http_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("http://") else {
        return false;
    };
    let authority = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host_port = authority.rsplit('@').next().unwrap_or(authority);
    let host = if let Some(after_bracket) = host_port.strip_prefix('[') {
        after_bracket.split(']').next().unwrap_or("")
    } else {
        host_port.split(':').next().unwrap_or("")
    };
    if host.is_empty() || host.eq_ignore_ascii_case("localhost") {
        return false;
    }
    if let Ok(ip) = host.parse::<std::net::IpAddr>() {
        return !ip.is_loopback();
    }
    true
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
    let enabled = kv
        .get("sync_enabled")
        .map(|v| matches!(v.trim(), "true" | "1"))
        .unwrap_or(false);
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
    let was_enabled = db
        .get_meta("sync_enabled")?
        .map(|v| matches!(v.trim(), "true" | "1"))
        .unwrap_or(false);
    {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        if input.enabled && !was_enabled {
            // Re-run idempotent backfill on next sync so events practiced while sync was off are caught up.
            tx.execute("DELETE FROM meta WHERE key = 'sync_backfilled_v1'", [])
                .map_err(|e| e.to_string())?;
        }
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
                let mut message = "服务端在线，但访问令牌（Token）校验未通过".to_string();
                if is_insecure_remote_http_url(&base) {
                    message.push_str(&format!("（{}）", INSECURE_HTTP_WARNING));
                }
                return Ok(SyncTestResult {
                    ok: false,
                    latency_ms,
                    server_version: parsed.version,
                    devices_count: parsed.devices_count,
                    total_events: parsed.total_events,
                    authenticated: false,
                    message,
                });
            }
            let mut message = if parsed.authenticated {
                format!("连接成功 · 延迟 {} ms", latency_ms)
            } else {
                format!(
                    "服务端在线（{} ms），请填写访问令牌后开启同步",
                    latency_ms
                )
            };
            if is_insecure_remote_http_url(&base) {
                message.push_str(&format!(" · {}", INSECURE_HTTP_WARNING));
            }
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

fn read_outbox_batch_bounded(
    db: &AppDb,
    after_seq: i64,
    upper_seq: i64,
    min_epoch: u64,
    limit: usize,
) -> Result<(Vec<(i64, Value)>, bool), String> {
    let fetch_limit = (limit as i64).saturating_add(1);
    let mut raw_rows: Vec<(i64, String)> = Vec::with_capacity(limit.min(PUSH_BATCH_LIMIT));
    {
        let conn = db.lock_conn()?;
        let mut stmt = conn
            .prepare(
                "SELECT seq, payload_json
                 FROM sync_outbox
                 WHERE seq > ?1 AND seq <= ?2 AND epoch >= ?3
                 ORDER BY seq ASC
                 LIMIT ?4",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(
                params![after_seq, upper_seq, min_epoch as i64, fetch_limit],
                |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
            )
            .map_err(|e| e.to_string())?;
        for row in rows {
            raw_rows.push(row.map_err(|e| e.to_string())?);
        }
    }
    // Parse JSON outside the SQLite connection lock so foreground typing/reads are not blocked.
    let has_more = raw_rows.len() > limit;
    if has_more {
        raw_rows.truncate(limit);
    }
    let mut out = Vec::with_capacity(raw_rows.len());
    for (seq, raw) in raw_rows {
        let val = serde_json::from_str::<Value>(&raw)
            .map_err(|_| format!("同步队列记录 #{} JSON 解析失败", seq))?;
        let Some(obj) = val.as_object() else {
            return Err(format!("同步队列记录 #{} 格式无效（非 JSON 对象）", seq));
        };
        let valid_id = obj
            .get("id")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.trim().is_empty());
        let valid_type = obj
            .get("type")
            .and_then(|v| v.as_str())
            .is_some_and(|s| !s.trim().is_empty());
        if !valid_id || !valid_type {
            return Err(format!("同步队列记录 #{} 缺少有效的 id 或 type 字段", seq));
        }
        if let Some(ev_epoch) = obj.get("epoch").and_then(|v| v.as_u64()) {
            if ev_epoch < min_epoch {
                return Err(format!(
                    "同步队列记录 #{} 历史代际过旧（epoch={} < {}）",
                    seq, ev_epoch, min_epoch
                ));
            }
        }
        out.push((seq, val));
    }
    Ok((out, has_more))
}

#[cfg(test)]
fn read_outbox_batch(
    db: &AppDb,
    after_seq: i64,
    min_epoch: u64,
    limit: usize,
) -> Result<Vec<(i64, Value)>, String> {
    let (batch, _) = read_outbox_batch_bounded(db, after_seq, i64::MAX, min_epoch, limit)?;
    Ok(batch)
}

fn read_epoch_in_conn(conn: &Connection) -> Result<u64, String> {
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

fn abort_due_to_concurrent_clear(
    db: &AppDb,
    pushed: usize,
    pulled: usize,
    duplicates: usize,
    progression_merged: bool,
    epoch_realigned: bool,
) -> Result<SyncRunResult, String> {
    let current_epoch = db.get_reset_epoch().unwrap_or(0);
    let status = get_sync_status(db)?;
    Ok(SyncRunResult {
        ok: false,
        pushed,
        pulled,
        duplicates,
        progression_merged,
        epoch_realigned,
        reset_epoch: current_epoch,
        status,
        message: "同步期间检测到本地历史已清空，已中止旧批次写入".to_string(),
    })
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
    let last_pulled_seq = db
        .get_meta("sync_last_pulled_seq")?
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
    let compacted_unsynced = db
        .get_meta("jsonl_compacted_while_unsynced")?
        .map(|v| v == "1")
        .unwrap_or(false);
    let mut conn = db.lock_conn()?;
    let tx = conn.transaction().map_err(|e| e.to_string())?;
    let mut added = 0;
    let now = Local::now().timestamp_millis();
    let mut backfilled_session_starts = std::collections::HashSet::<String>::new();
    let mut backfilled_session_ends = std::collections::HashSet::<String>::new();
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
            if kind == "session_start" {
                backfilled_session_starts.insert(session.to_string());
            } else if kind == "session_end" {
                backfilled_session_ends.insert(session.to_string());
            }
        }
    }
    if compacted_unsynced && last_pulled_seq == 0 {
        // No remote pulls have ever occurred in this DB, so every local SQLite row belongs
        // to this device and can safely recover events trimmed by events.jsonl compaction.
        let mut insert_raw = tx
            .prepare(
                "INSERT OR IGNORE INTO sync_outbox(event_id, epoch, payload_json, created_at)
                 VALUES (?1, ?2, ?3, ?4)",
            )
            .map_err(|e| e.to_string())?;
        {
            let mut s_stmt = tx
                .prepare(
                    "SELECT id, started_at, ended_at, duration_ms, bank_id, bank_name, language_id,
                            total_chars, total_keystrokes, error_count, corrected_count,
                            avg_cpm, avg_wpm, accuracy, keystroke_accuracy
                     FROM sessions",
                )
                .map_err(|e| e.to_string())?;
            let rows = s_stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, i64>(1)?,
                        r.get::<_, Option<i64>>(2)?,
                        r.get::<_, i64>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, i64>(8)?,
                        r.get::<_, i64>(9)?,
                        r.get::<_, i64>(10)?,
                        r.get::<_, f64>(11)?,
                        r.get::<_, f64>(12)?,
                        r.get::<_, f64>(13)?,
                        r.get::<_, f64>(14)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows.flatten() {
                let (sid, started_at, ended_at, duration_ms, bank_id, bank_name, language_id, total_chars, total_keystrokes, error_count, corrected_count, avg_cpm, avg_wpm, accuracy, keystroke_accuracy) = row;
                if !backfilled_session_starts.contains(&sid) {
                    let ss_id = format!("bf-ss-{}", sid);
                    let ss = serde_json::json!({
                        "id": ss_id, "ts": started_at, "sessionId": sid, "epoch": epoch,
                        "type": "session_start", "bankId": bank_id, "bankName": bank_name,
                        "languageId": language_id
                    });
                    if let Ok(payload) = serde_json::to_string(&ss) {
                        added += insert_raw
                            .execute(params![ss_id, epoch as i64, payload, now])
                            .map_err(|e| e.to_string())?;
                    }
                }
                if let Some(end_ts) = ended_at {
                    if !backfilled_session_ends.contains(&sid) {
                        let se_id = format!("bf-se-{}", sid);
                        let se = serde_json::json!({
                            "id": se_id, "ts": end_ts, "sessionId": sid, "epoch": epoch,
                            "type": "session_end", "durationMs": duration_ms, "totalChars": total_chars,
                            "totalKeystrokes": total_keystrokes, "errorCount": error_count,
                            "correctedCount": corrected_count, "avgCpm": avg_cpm, "avgWpm": avg_wpm,
                            "accuracy": accuracy, "keystrokeAccuracy": keystroke_accuracy
                        });
                        if let Ok(payload) = serde_json::to_string(&se) {
                            added += insert_raw
                                .execute(params![se_id, epoch as i64, payload, now])
                                .map_err(|e| e.to_string())?;
                        }
                    }
                }
            }
        }
        {
            let mut k_stmt = tx
                .prepare(
                    "SELECT id, session_id, ts, bank_id, line_id, idx, expected, actual,
                            correct, was_corrected, finger, shift_finger, possible_shift_miss,
                            latency_ms, bigram, same_finger, token_text
                     FROM keystrokes",
                )
                .map_err(|e| e.to_string())?;
            let rows = k_stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, i64>(5)?,
                        r.get::<_, String>(6)?,
                        r.get::<_, String>(7)?,
                        r.get::<_, i64>(8)? != 0,
                        r.get::<_, i64>(9)? != 0,
                        r.get::<_, String>(10)?,
                        r.get::<_, Option<String>>(11)?,
                        r.get::<_, i64>(12)? != 0,
                        r.get::<_, i64>(13)?,
                        r.get::<_, Option<String>>(14)?,
                        r.get::<_, i64>(15)? != 0,
                        r.get::<_, Option<String>>(16)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows.flatten() {
                let (id, sid, ts, bank_id, line_id, idx, exp, act, correct, was_corrected, finger, shift_finger, shift_miss, lat, bigram, same_finger, token_text) = row;
                let ev = serde_json::json!({
                    "id": id, "sessionId": sid, "ts": ts, "epoch": epoch, "type": "keystroke",
                    "bankId": bank_id, "lineId": line_id, "idx": idx,
                    "expected": exp, "actual": act, "correct": correct,
                    "wasCorrected": was_corrected, "finger": finger,
                    "shiftFinger": shift_finger, "possibleShiftMiss": shift_miss,
                    "latencyMs": lat, "bigram": bigram, "sameFinger": same_finger,
                    "tokenText": token_text
                });
                if let Ok(payload) = serde_json::to_string(&ev) {
                    added += insert_raw
                        .execute(params![id, epoch as i64, payload, now])
                        .map_err(|e| e.to_string())?;
                }
            }
        }
        {
            let mut l_stmt = tx
                .prepare(
                    "SELECT id, session_id, ts, bank_id, prompt_text, target_text,
                            char_count, hanzi_count, total_keystrokes, error_count,
                            corrected_count, duration_ms, cpm, wpm, accuracy,
                            keystroke_accuracy, avg_error_lag, line_id
                     FROM lines",
                )
                .map_err(|e| e.to_string())?;
            let rows = l_stmt
                .query_map([], |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, String>(3)?,
                        r.get::<_, String>(4)?,
                        r.get::<_, String>(5)?,
                        r.get::<_, i64>(6)?,
                        r.get::<_, i64>(7)?,
                        r.get::<_, i64>(8)?,
                        r.get::<_, i64>(9)?,
                        r.get::<_, i64>(10)?,
                        r.get::<_, i64>(11)?,
                        r.get::<_, f64>(12)?,
                        r.get::<_, f64>(13)?,
                        r.get::<_, f64>(14)?,
                        r.get::<_, f64>(15)?,
                        r.get::<_, f64>(16)?,
                        r.get::<_, Option<String>>(17)?,
                    ))
                })
                .map_err(|e| e.to_string())?;
            for row in rows.flatten() {
                let (id, sid, ts, bank_id, prompt_text, target_text, char_count, hanzi_count, total_keystrokes, error_count, corrected_count, duration_ms, cpm, wpm, accuracy, keystroke_accuracy, avg_error_lag, line_id) = row;
                let ev = serde_json::json!({
                    "id": id, "sessionId": sid, "ts": ts, "epoch": epoch, "type": "line_complete",
                    "bankId": bank_id, "lineId": line_id.unwrap_or_else(|| id.clone()),
                    "promptText": prompt_text, "targetText": target_text,
                    "charCount": char_count, "hanziCount": hanzi_count,
                    "totalKeystrokes": total_keystrokes, "errorCount": error_count,
                    "correctedCount": corrected_count, "durationMs": duration_ms,
                    "cpm": cpm, "wpm": wpm, "accuracy": accuracy,
                    "keystrokeAccuracy": keystroke_accuracy, "avgErrorLagChars": avg_error_lag
                });
                if let Ok(payload) = serde_json::to_string(&ev) {
                    added += insert_raw
                        .execute(params![id, epoch as i64, payload, now])
                        .map_err(|e| e.to_string())?;
                }
            }
        }
        tx.execute(
            "DELETE FROM meta WHERE key = 'jsonl_compacted_while_unsynced'",
            [],
        )
        .map_err(|e| e.to_string())?;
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
                epoch_realigned: false,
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
            epoch_realigned: false,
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

    // 1. Push outbox batches + local progression state.
    // Freeze the upper seq visible to this run so concurrent inserts cannot prolong the loop,
    // and look ahead by 1 row so exact multiples of PUSH_BATCH_LIMIT still attach progression.
    let push_url = format!("{}/api/v1/sync/push", base);
    let progression_snapshot = export_progression_sync_state(db)?;
    let run_upper_seq: i64 = db
        .lock_conn()?
        .query_row(
            "SELECT COALESCE(MAX(seq), 0) FROM sync_outbox WHERE epoch >= ?1",
            params![local_epoch as i64],
            |r| r.get(0),
        )
        .map_err(|e| e.to_string())?;
    for batch_num in 0..MAX_PUSH_BATCHES_PER_RUN {
        let (batch, has_more) = match read_outbox_batch_bounded(
            db,
            last_pushed_seq,
            run_upper_seq,
            local_epoch,
            PUSH_BATCH_LIMIT,
        ) {
            Ok(res) => res,
            Err(msg) => {
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
        };
        if batch.is_empty() && batch_num > 0 {
            break;
        }
        let max_seq = batch.last().map(|(seq, _)| *seq);
        let events: Vec<Value> = batch.into_iter().map(|(_, v)| v).collect();
        let sent_len = events.len();
        let is_last_batch = !has_more || batch_num + 1 == MAX_PUSH_BATCHES_PER_RUN;

        let (growth_started_at, growth_coin_credit) = if progression_snapshot.growth_started_at > 0
        {
            (
                Some(progression_snapshot.growth_started_at),
                Some(progression_snapshot.growth_coin_credit),
            )
        } else {
            (None, None)
        };
        let payload = PushRequest {
            device_id: &config.device_id,
            device_name: &config.device_name,
            platform: std::env::consts::OS,
            app_version: env!("CARGO_PKG_VERSION"),
            reset_epoch: local_epoch,
            events: &events,
            growth_started_at,
            growth_coin_credit,
            progression: if is_last_batch {
                Some(&progression_snapshot)
            } else {
                None
            },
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
                let acked = parsed.accepted.checked_add(parsed.duplicates);
                if acked != Some(sent_len) {
                    if db.get_reset_epoch()? != local_epoch {
                        return abort_due_to_concurrent_clear(
                            db,
                            total_pushed,
                            0,
                            total_duplicates,
                            false,
                            epoch_realigned,
                        );
                    }
                    let msg = format!(
                        "同步推送确认数量异常（发送 {} 条，服务端确认 accepted={} + duplicates={}），本地待发队列已保留以便重试",
                        sent_len, parsed.accepted, parsed.duplicates
                    );
                    let status = record_sync_failure(db, "error", &msg)?;
                    return Ok(SyncRunResult {
                        ok: false,
                        pushed: total_pushed,
                        pulled: 0,
                        duplicates: total_duplicates,
                        progression_merged: false,
                        epoch_realigned,
                        reset_epoch: local_epoch,
                        status,
                        message: msg,
                    });
                }
                let epoch_changed = {
                    let conn = db.lock_conn()?;
                    let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
                    if read_epoch_in_conn(&tx)? != local_epoch {
                        true
                    } else {
                        if let Some(seq) = max_seq {
                            tx.execute(
                                "INSERT INTO meta (key, value) VALUES ('sync_last_pushed_seq', ?1)
                                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                params![seq.to_string()],
                            )
                            .map_err(|e| e.to_string())?;
                            tx.execute("DELETE FROM sync_outbox WHERE seq <= ?1", params![seq])
                                .map_err(|e| e.to_string())?;
                            last_pushed_seq = seq;
                        }
                        tx.commit().map_err(|e| e.to_string())?;
                        false
                    }
                };
                if epoch_changed {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        0,
                        total_duplicates,
                        false,
                        epoch_realigned,
                    );
                }
                total_pushed += parsed.accepted;
                total_duplicates += parsed.duplicates;
                if parsed.reset_epoch > local_epoch {
                    local_epoch = parsed.reset_epoch;
                }
                if !parsed.devices.is_empty() {
                    persist_devices(db, &parsed.devices);
                }
                if !has_more {
                    break;
                }
            }
            Err(ureq::Error::Status(401, _)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        0,
                        total_duplicates,
                        false,
                        epoch_realigned,
                    );
                }
                let msg = "访问令牌无效（HTTP 401）".to_string();
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    epoch_realigned,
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
                        server_growth_started_at: None,
                    });
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        0,
                        total_duplicates,
                        false,
                        epoch_realigned,
                    );
                }
                if conflict.server_reset_epoch > local_epoch {
                    // Snapshot local DB before clearing so offline unsynced records stay recoverable.
                    let _ = db.backup_to_dir(data_dir);
                    local_epoch = clear_history_to_epoch(
                        db,
                        data_dir,
                        Some(conflict.server_reset_epoch),
                    )?;
                    if let Some(srv_started) = conflict.server_growth_started_at.filter(|&v| v > 0)
                    {
                        let epoch_changed = {
                            let conn = db.lock_conn()?;
                            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
                            if read_epoch_in_conn(&tx)? != local_epoch {
                                true
                            } else {
                                tx.execute(
                                    "INSERT INTO meta (key, value) VALUES ('growth_started_at', ?1)
                                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                    params![srv_started.to_string()],
                                )
                                .map_err(|e| e.to_string())?;
                                tx.commit().map_err(|e| e.to_string())?;
                                false
                            }
                        };
                        if epoch_changed {
                            return abort_due_to_concurrent_clear(
                                db,
                                total_pushed,
                                0,
                                total_duplicates,
                                false,
                                true,
                            );
                        }
                        db.invalidate_progression_cache();
                    }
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
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Status(code, _)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        0,
                        total_duplicates,
                        false,
                        epoch_realigned,
                    );
                }
                let msg = format!("推送同步失败（HTTP {}）", code);
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Transport(err)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        0,
                        total_duplicates,
                        false,
                        epoch_realigned,
                    );
                }
                let msg = format!("同步服务离线，本地队列已安全保留：{}", err);
                let status = record_sync_failure(db, "offline", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: 0,
                    duplicates: total_duplicates,
                    progression_merged: false,
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
        }
    }

    // 2. Pull incremental events + merged progression state from server
    let mut pulled_pages = 0usize;
    let mut realign_restarts = 0usize;
    while pulled_pages < MAX_PULL_PAGES_PER_RUN {
        let requested_since = last_pulled_seq;
        let pull_url = format!(
            "{}/api/v1/sync/pull?since={}&limit={}",
            base, requested_since, PULL_PAGE_LIMIT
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
                    if db.get_reset_epoch()? != local_epoch {
                        return abort_due_to_concurrent_clear(
                            db,
                            total_pushed,
                            total_pulled,
                            total_duplicates,
                            progression_merged,
                            epoch_realigned,
                        );
                    }
                    let _ = db.backup_to_dir(data_dir);
                    local_epoch =
                        clear_history_to_epoch(db, data_dir, Some(parsed.reset_epoch))?;
                    if let Some(ref remote_prog) = parsed.progression {
                        if remote_prog.growth_started_at > 0 {
                            let epoch_changed = {
                                let conn = db.lock_conn()?;
                                let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
                                if read_epoch_in_conn(&tx)? != local_epoch {
                                    true
                                } else {
                                    tx.execute(
                                        "INSERT INTO meta (key, value) VALUES ('growth_started_at', ?1)
                                         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                        params![remote_prog.growth_started_at.to_string()],
                                    )
                                    .map_err(|e| e.to_string())?;
                                    tx.commit().map_err(|e| e.to_string())?;
                                    false
                                }
                            };
                            if epoch_changed {
                                return abort_due_to_concurrent_clear(
                                    db,
                                    total_pushed,
                                    total_pulled,
                                    total_duplicates,
                                    progression_merged,
                                    true,
                                );
                            }
                            db.invalidate_progression_cache();
                        }
                    }
                    last_pulled_seq = 0;
                    epoch_realigned = true;
                    // If this request used a non-zero cursor from the old epoch, discard the
                    // partial response and restart cleanly from since=0 so we never skip
                    // new-epoch events with seq <= requested_since or overwrite the cursor back.
                    if requested_since > 0 {
                        realign_restarts += 1;
                        if realign_restarts > 2 {
                            break;
                        }
                        continue;
                    }
                }

                // Hold io_lock while applying this pull page so clear_history_atomic cannot race
                // between the epoch check and updating events, progression, or sync_last_pulled_seq.
                // Lock order is strictly sync_lock -> io_lock -> conn.
                let epoch_changed = {
                    let _io_guard = db.lock_io()?;
                    if db.get_reset_epoch()? != local_epoch {
                        true
                    } else {
                        if !parsed.events.is_empty() {
                            // queue_for_sync = false so pulled remote events NEVER re-enter sync_outbox
                            let inserted =
                                ingest_events_batch_with_source(db, &parsed.events, false)?;
                            total_pulled += inserted;
                        }

                        if let Some(ref remote_prog) = parsed.progression {
                            if epoch_realigned && remote_prog.growth_started_at > 0 {
                                let local_started = db
                                    .get_meta("growth_started_at")?
                                    .and_then(|v| v.parse::<i64>().ok())
                                    .unwrap_or(0);
                                if remote_prog.growth_started_at == local_started {
                                    let remote_unlocked_ids: std::collections::HashSet<&str> =
                                        remote_prog
                                            .unlocked_items
                                            .iter()
                                            .map(|u| u.item_id.trim())
                                            .collect();
                                    let (local_credit, local_only_pre_growth_cost) = {
                                        let conn = db.lock_conn()?;
                                        let mut extra_cost = 0i64;
                                        let mut stmt = conn
                                            .prepare(
                                                "SELECT item_id, cost_coins
                                                 FROM unlocked_items
                                                 WHERE unlocked_at < ?1",
                                            )
                                            .map_err(|e| e.to_string())?;
                                        let rows = stmt
                                            .query_map(
                                                params![remote_prog.growth_started_at],
                                                |r| Ok((r.get::<_, String>(0)?, r.get::<_, i64>(1)?)),
                                            )
                                            .map_err(|e| e.to_string())?;
                                        for row in rows.flatten() {
                                            let (item_id, cost_coins) = row;
                                            if !remote_unlocked_ids.contains(item_id.trim()) {
                                                extra_cost =
                                                    extra_cost.saturating_add(cost_coins.max(0));
                                            }
                                        }
                                        let local_consumable_spent: i64 = conn
                                            .query_row(
                                                "SELECT value FROM meta WHERE key = 'coins_spent'",
                                                [],
                                                |r| r.get::<_, String>(0),
                                            )
                                            .optional()
                                            .map_err(|e| e.to_string())?
                                            .and_then(|v| v.parse::<i64>().ok())
                                            .unwrap_or(0)
                                            .max(0);
                                        extra_cost = extra_cost.saturating_add(
                                            local_consumable_spent.saturating_sub(
                                                remote_prog.consumable_spent.max(0),
                                            ),
                                        );
                                        let local_credit: i64 = conn
                                            .query_row(
                                                "SELECT value FROM meta WHERE key = 'growth_coin_credit'",
                                                [],
                                                |r| r.get::<_, String>(0),
                                            )
                                            .optional()
                                            .map_err(|e| e.to_string())?
                                            .and_then(|v| v.parse::<i64>().ok())
                                            .unwrap_or(0)
                                            .max(0);
                                        (local_credit, extra_cost)
                                    };
                                    let settled_credit = local_credit.max(
                                        remote_prog
                                            .growth_coin_credit
                                            .max(0)
                                            .saturating_add(local_only_pre_growth_cost),
                                    );
                                    if settled_credit > local_credit {
                                        db.set_meta(
                                            "growth_coin_credit",
                                            &settled_credit.to_string(),
                                        )?;
                                    }
                                }
                            }
                            if merge_progression_sync_state(db, remote_prog)? {
                                progression_merged = true;
                            }
                        }

                        if !parsed.devices.is_empty() {
                            persist_devices(db, &parsed.devices);
                        }

                        if parsed.next_seq > last_pulled_seq {
                            let conn = db.lock_conn()?;
                            let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
                            if read_epoch_in_conn(&tx)? != local_epoch {
                                true
                            } else {
                                tx.execute(
                                    "INSERT INTO meta (key, value) VALUES ('sync_last_pulled_seq', ?1)
                                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                                    params![parsed.next_seq.to_string()],
                                )
                                .map_err(|e| e.to_string())?;
                                tx.commit().map_err(|e| e.to_string())?;
                                false
                            }
                        } else {
                            false
                        }
                    }
                };
                if epoch_changed {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        total_pulled,
                        total_duplicates,
                        progression_merged,
                        epoch_realigned,
                    );
                }

                let prev_seq = last_pulled_seq;
                if parsed.next_seq > last_pulled_seq {
                    last_pulled_seq = parsed.next_seq;
                }

                pulled_pages += 1;
                if !parsed.has_more || parsed.next_seq <= prev_seq {
                    break;
                }
            }
            Err(ureq::Error::Status(401, _)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        total_pulled,
                        total_duplicates,
                        progression_merged,
                        epoch_realigned,
                    );
                }
                let msg = "访问令牌无效（HTTP 401）".to_string();
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Status(code, _)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        total_pulled,
                        total_duplicates,
                        progression_merged,
                        epoch_realigned,
                    );
                }
                let msg = format!("拉取同步失败（HTTP {}）", code);
                let status = record_sync_failure(db, "error", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    epoch_realigned,
                    reset_epoch: local_epoch,
                    status,
                    message: msg,
                });
            }
            Err(ureq::Error::Transport(err)) => {
                if db.get_reset_epoch()? != local_epoch {
                    return abort_due_to_concurrent_clear(
                        db,
                        total_pushed,
                        total_pulled,
                        total_duplicates,
                        progression_merged,
                        epoch_realigned,
                    );
                }
                let msg = format!("拉取中断（服务离线）：{}", err);
                let status = record_sync_failure(db, "offline", &msg)?;
                return Ok(SyncRunResult {
                    ok: false,
                    pushed: total_pushed,
                    pulled: total_pulled,
                    duplicates: total_duplicates,
                    progression_merged,
                    epoch_realigned,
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
    let finalized = {
        let conn = db.lock_conn()?;
        let tx = conn.unchecked_transaction().map_err(|e| e.to_string())?;
        if read_epoch_in_conn(&tx)? != local_epoch {
            false
        } else {
            for (k, v) in [
                ("sync_last_sync_at", now_ms.to_string()),
                ("sync_state", "synced".to_string()),
                ("sync_last_error", String::new()),
            ] {
                tx.execute(
                    "INSERT INTO meta (key, value) VALUES (?1, ?2)
                     ON CONFLICT(key) DO UPDATE SET value = excluded.value",
                    params![k, v],
                )
                .map_err(|e| e.to_string())?;
            }
            tx.commit().map_err(|e| e.to_string())?;
            true
        }
    };
    if !finalized {
        return abort_due_to_concurrent_clear(
            db,
            total_pushed,
            total_pulled,
            total_duplicates,
            progression_merged,
            epoch_realigned,
        );
    }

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
        epoch_realigned,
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
    use crate::mini_http::{HttpServer, Response};
    use serde_json::json;
    use std::fs;
    use std::sync::{Arc, Mutex};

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
        db.set_meta("sync_enabled", "true").unwrap();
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

        db.set_meta("sync_enabled", "1").unwrap();
        assert!(get_sync_config(&db).unwrap().enabled);
        db.set_meta("sync_enabled", " 1 ").unwrap();
        assert!(get_sync_config(&db).unwrap().enabled);
        db.set_meta("sync_enabled", "0").unwrap();
        assert!(!get_sync_config(&db).unwrap().enabled);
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

        let state_bg = state.clone();
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let auth_ok = req.headers().iter().any(|h| {
                h.eq_name("Authorization") && h.value == format!("Bearer {}", token)
            });
            let url = req.url().to_string();
            if req.method() == "GET" && url == "/api/v1/health" {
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
                return Response::json(200, body);
            }
            if !auth_ok {
                return Response::json(401, r#"{"ok":false}"#);
            }
            if req.method() == "POST" && url == "/api/v1/sync/push" {
                let raw = req.read_body_string().unwrap();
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
                Response::json(200, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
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
                Response::json(200, body)
            } else {
                Response::json(404, r#"{"ok":false}"#)
            }
        })
        .unwrap();
        let port = server.port();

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
            "INSERT INTO claimed_rewards VALUES ('seed:rp', 'exam', 10100, 0, 1000)", [],
        ).unwrap();
        submit_rank_exam(
            &db,
            &RankExamSubmission {
                exam_id: None,
                target_tier_id: "silver".to_string(),
                avg_cpm: 135.0,
                accuracy: 0.93,
                keystroke_accuracy: 0.92,
                total_keystrokes: 200,
                duration_ms: 88_000,
                lines_completed: 4,
                session_id: None,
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

        // Verify both keystrokes exist locally and acknowledged outbox rows were pruned (remote-k1 never entered!)
        {
            let conn = db.lock_conn().unwrap();
            let ks_cnt: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            let outbox_cnt: i64 = conn
                .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ks_cnt, 2);
            assert_eq!(outbox_cnt, 0);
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

        server.stop();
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
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, |req| {
            let url = req.url().to_string();
            if req.method() == "POST" && url == "/api/v1/sync/push" {
                let body = json!({
                    "ok": false,
                    "error": "epoch_mismatch",
                    "serverResetEpoch": 3
                })
                .to_string();
                Response::json(409, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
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
                Response::json(200, body)
            } else if req.method() == "GET" && url == "/api/v1/health" {
                let body = json!({
                    "ok": true, "version": "0.6.0", "authenticated": true,
                    "totalEvents": 1, "devicesCount": 1
                })
                .to_string();
                Response::json(200, body)
            } else {
                Response::json(404, r#"{"ok":false}"#)
            }
        })
        .unwrap();
        let port = server.port();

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
        let backups_dir = dir.join("backups");
        let has_backup = fs::read_dir(&backups_dir)
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.path().extension().and_then(|s| s.to_str()) == Some("db"));
        assert!(
            has_backup,
            "expected recoverable backup snapshot before 409 epoch realignment"
        );

        server.stop();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn insecure_remote_http_detection_and_final_batch_progression() {
        assert!(!is_insecure_remote_http_url("http://127.0.0.1:37890"));
        assert!(!is_insecure_remote_http_url("http://localhost:37890"));
        assert!(!is_insecure_remote_http_url("http://[::1]:37890"));
        assert!(!is_insecure_remote_http_url("https://sync.example.com"));
        assert!(is_insecure_remote_http_url("http://sync.example.com:37890"));
        assert!(is_insecure_remote_http_url("http://192.168.1.5:37890"));

        // Re-enabling sync must clear sync_backfilled_v1 so events practiced while disabled are recovered
        let db = AppDb::open_memory().unwrap();
        db.set_meta("sync_backfilled_v1", "1").unwrap();
        db.set_meta("sync_enabled", "false").unwrap();
        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: "http://127.0.0.1:37890".to_string(),
                token: "tok".to_string(),
                device_id: "pc-1".to_string(),
                device_name: "PC-1".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();
        assert_eq!(db.get_meta("sync_backfilled_v1").unwrap(), None);

        // Multi-batch push (2001 events -> 2 batches) must attach progression ONLY on the final batch,
        // while attaching growthStartedAt / growthCoinCredit on EVERY batch when growth_started_at > 0.
        let prog_flags = Arc::new(Mutex::new(Vec::<bool>::new()));
        let growth_headers = Arc::new(Mutex::new(Vec::<(Option<i64>, Option<i64>)>::new()));
        let prog_flags_bg = prog_flags.clone();
        let growth_headers_bg = growth_headers.clone();
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let url = req.url().to_string();
            if req.method() == "POST" && url == "/api/v1/sync/push" {
                let raw = req.read_body_string().unwrap();
                let v: Value = serde_json::from_str(&raw).unwrap();
                prog_flags_bg
                    .lock()
                    .unwrap()
                    .push(v.get("progression").is_some_and(|p| !p.is_null()));
                growth_headers_bg.lock().unwrap().push((
                    v.get("growthStartedAt").and_then(|x| x.as_i64()),
                    v.get("growthCoinCredit").and_then(|x| x.as_i64()),
                ));
                let cnt = v["events"].as_array().map(|a| a.len()).unwrap_or(0);
                let body = json!({
                    "ok": true, "accepted": cnt, "duplicates": 0,
                    "serverSeq": cnt, "resetEpoch": 0, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                let body = json!({
                    "ok": true, "events": [], "nextSeq": 0, "hasMore": false,
                    "resetEpoch": 0, "progression": null, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else {
                let body = json!({
                    "ok": true, "version": "1.2.2", "authenticated": true,
                    "totalEvents": 0, "devicesCount": 0
                })
                .to_string();
                Response::json(200, body)
            }
        })
        .unwrap();
        let port = server.port();

        let dir = temp_dir("multibatch");
        let db2 = AppDb::open_memory().unwrap();
        update_sync_config(
            &db2,
            SyncConfig {
                enabled: true,
                server_url: format!("http://127.0.0.1:{}", port),
                token: "tok".to_string(),
                device_id: "pc-mb".to_string(),
                device_name: "MB-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();
        db2.set_meta("growth_started_at", "1700000005000").unwrap();
        db2.set_meta("growth_coin_credit", "321").unwrap();
        {
            let conn = db2.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            for n in 0..(PUSH_BATCH_LIMIT + 1) {
                let id = format!("mb-{}", n);
                let payload = json!({
                    "id": id, "ts": 1700000000000i64, "sessionId": "s-mb",
                    "epoch": 0, "type": "keystroke"
                })
                .to_string();
                tx.execute(
                    "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                     VALUES (?1, 0, ?2, 1700000000000)",
                    params![id, payload],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }
        let res = sync_now(&db2, &dir).unwrap();
        assert!(res.ok);
        assert_eq!(res.pushed, PUSH_BATCH_LIMIT + 1);
        assert_eq!(*prog_flags.lock().unwrap(), vec![false, true]);
        assert_eq!(
            *growth_headers.lock().unwrap(),
            vec![(Some(1700000005000), Some(321)), (Some(1700000005000), Some(321))]
        );
        let remaining: i64 = db2
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, 0);

        // Exact batch boundary regression: 2,000 events must still send progression on batch 0.
        prog_flags.lock().unwrap().clear();
        growth_headers.lock().unwrap().clear();
        db2.set_meta("growth_started_at", "0").unwrap();
        db2.set_meta("growth_coin_credit", "0").unwrap();
        {
            let conn = db2.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            for n in 0..PUSH_BATCH_LIMIT {
                let id = format!("eb-{}", n);
                let payload = json!({
                    "id": id, "ts": 1700000000000i64, "sessionId": "s-eb",
                    "epoch": 0, "type": "keystroke"
                })
                .to_string();
                tx.execute(
                    "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                     VALUES (?1, 0, ?2, 1700000000000)",
                    params![id, payload],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }
        let res_exact = sync_now(&db2, &dir).unwrap();
        assert!(res_exact.ok);
        assert_eq!(res_exact.pushed, PUSH_BATCH_LIMIT);
        assert_eq!(*prog_flags.lock().unwrap(), vec![true]);
        assert_eq!(*growth_headers.lock().unwrap(), vec![(None, None)]);
        let remaining_exact: i64 = db2
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_exact, 0);

        // Exact 2x batch boundary regression: 4,000 events must send progression only on batch 1.
        prog_flags.lock().unwrap().clear();
        {
            let conn = db2.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            for n in 0..(PUSH_BATCH_LIMIT * 2) {
                let id = format!("eb4k-{}", n);
                let payload = json!({
                    "id": id, "ts": 1700000000000i64, "sessionId": "s-eb4k",
                    "epoch": 0, "type": "keystroke"
                })
                .to_string();
                tx.execute(
                    "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                     VALUES (?1, 0, ?2, 1700000000000)",
                    params![id, payload],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }
        let res_4k = sync_now(&db2, &dir).unwrap();
        assert!(res_4k.ok);
        assert_eq!(res_4k.pushed, PUSH_BATCH_LIMIT * 2);
        assert_eq!(*prog_flags.lock().unwrap(), vec![false, true]);
        let remaining_4k: i64 = db2
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining_4k, 0);

        server.stop();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_push_rejects_partial_or_anomalous_ack_and_retries_cleanly() {
        use std::sync::atomic::{AtomicUsize, Ordering};

        let attempt = Arc::new(AtomicUsize::new(0));
        let attempt_bg = attempt.clone();
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let url = req.url().to_string();
            if req.method() == "POST" && url == "/api/v1/sync/push" {
                let raw = req.read_body_string().unwrap();
                let v: Value = serde_json::from_str(&raw).unwrap();
                let cnt = v["events"].as_array().map(|a| a.len()).unwrap_or(0);
                let turn = attempt_bg.fetch_add(1, Ordering::SeqCst);
                let (accepted, duplicates) = match turn {
                    // Turn 0: partial ack (server skipped 2 of 5 events)
                    0 => (cnt.saturating_sub(2), 0),
                    // Turn 1: anomalous over-ack (accepted + duplicates > sent_len)
                    1 => (cnt, 1),
                    // Turn 2: retry succeeds with 3 duplicates + 2 newly accepted
                    _ => (2, cnt.saturating_sub(2)),
                };
                let body = json!({
                    "ok": true,
                    "accepted": accepted,
                    "duplicates": duplicates,
                    "serverSeq": cnt,
                    "resetEpoch": 0,
                    "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                let body = json!({
                    "ok": true, "events": [], "nextSeq": 0, "hasMore": false,
                    "resetEpoch": 0, "progression": null, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else {
                let body = json!({
                    "ok": true, "version": "1.4.0", "authenticated": true,
                    "totalEvents": 5, "devicesCount": 1
                })
                .to_string();
                Response::json(200, body)
            }
        })
        .unwrap();
        let port = server.port();

        let dir = temp_dir("partial-ack");
        let db = AppDb::open_memory().unwrap();
        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: format!("http://127.0.0.1:{}", port),
                token: "tok".to_string(),
                device_id: "pc-ack".to_string(),
                device_name: "Ack-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();
        {
            let conn = db.lock_conn().unwrap();
            let tx = conn.unchecked_transaction().unwrap();
            for n in 0..5i64 {
                let id = format!("pa-{}", n);
                let payload = json!({
                    "id": id, "ts": 1700000000000i64 + n, "sessionId": "s-pa",
                    "epoch": 0, "type": "keystroke"
                })
                .to_string();
                tx.execute(
                    "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                     VALUES (?1, 0, ?2, 1700000000000)",
                    params![id, payload],
                )
                .unwrap();
            }
            tx.commit().unwrap();
        }

        // Partial ack must fail clearly without advancing cursor or deleting outbox rows.
        let r1 = sync_now(&db, &dir).unwrap();
        assert!(!r1.ok);
        assert_eq!(r1.pushed, 0);
        assert_eq!(r1.duplicates, 0);
        assert_eq!(r1.status.state, "error");
        assert_eq!(r1.status.last_pushed_seq, 0);
        assert_eq!(r1.status.pending_outbox, 5);
        assert!(r1.message.contains("确认数量异常"));
        assert_eq!(db.get_meta("sync_last_pushed_seq").unwrap(), None);

        // Anomalous over-ack must also fail without advancing cursor or deleting outbox rows.
        let r2 = sync_now(&db, &dir).unwrap();
        assert!(!r2.ok);
        assert_eq!(r2.status.state, "error");
        assert_eq!(r2.status.last_pushed_seq, 0);
        assert_eq!(r2.status.pending_outbox, 5);

        // Retry with complete ack (2 accepted + 3 duplicates == 5 sent) succeeds and drains outbox.
        let r3 = sync_now(&db, &dir).unwrap();
        assert!(r3.ok);
        assert_eq!(r3.pushed, 2);
        assert_eq!(r3.duplicates, 3);
        assert_eq!(r3.status.state, "synced");
        assert_eq!(r3.status.pending_outbox, 0);
        assert!(r3.status.last_pushed_seq >= 5);
        let remaining: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM sync_outbox", [], |r| r.get(0))
            .unwrap();
        assert_eq!(remaining, 0);
        assert_eq!(attempt.load(Ordering::SeqCst), 3);

        server.stop();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_now_records_error_on_corrupt_or_malformed_outbox_without_advancing_cursor() {
        let dir = temp_dir("corrupt-outbox");
        let db = AppDb::open_memory().unwrap();
        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: "http://127.0.0.1:1".to_string(),
                token: "tok".to_string(),
                device_id: "pc-bad".to_string(),
                device_name: "Bad-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        // 1. Corrupt JSON must return Ok(ok=false), persist error status, keep outbox, and not leak raw text.
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                 VALUES ('bad-json', 0, '{broken-secret-text', 1700000000000)",
                [],
            )
            .unwrap();
        let r_corrupt = sync_now(&db, &dir).unwrap();
        assert!(!r_corrupt.ok);
        assert_eq!(r_corrupt.status.state, "error");
        assert_eq!(r_corrupt.status.last_pushed_seq, 0);
        assert_eq!(r_corrupt.status.pending_outbox, 1);
        assert!(r_corrupt.message.contains("#1"));
        assert!(!r_corrupt.message.contains("broken-secret-text"));
        assert_eq!(db.get_meta("sync_state").unwrap().as_deref(), Some("error"));
        assert_eq!(db.get_meta("sync_last_pushed_seq").unwrap(), None);

        // 2. Valid JSON missing required `type` field must fail before HTTP push instead of wedging on partial ack.
        db.lock_conn()
            .unwrap()
            .execute("DELETE FROM sync_outbox", [])
            .unwrap();
        db.lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO sync_outbox (event_id, epoch, payload_json, created_at)
                 VALUES ('missing-type', 0, '{\"id\":\"missing-type\",\"epoch\":0}', 1700000000000)",
                [],
            )
            .unwrap();
        let r_malformed = sync_now(&db, &dir).unwrap();
        assert!(!r_malformed.ok);
        assert_eq!(r_malformed.status.state, "error");
        assert_eq!(r_malformed.status.last_pushed_seq, 0);
        assert_eq!(r_malformed.status.pending_outbox, 1);
        assert!(r_malformed.message.contains("id 或 type"));

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn sync_pull_merges_repeated_progression_across_pages_after_local_change() {
        let seed_db = AppDb::open_memory().unwrap();
        claim_daily_checkin(&seed_db).unwrap();
        seed_db
            .lock_conn()
            .unwrap()
            .execute(
                "INSERT INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                 VALUES ('test:multi-page:1', 'achievement', 120, 40, 1700000001000)",
                [],
            )
            .unwrap();
        let remote_prog = export_progression_sync_state(&seed_db).unwrap();

        let dir = temp_dir("pull-repeat-prog");
        let db = Arc::new(AppDb::open_memory().unwrap());

        let db_bg = db.clone();
        let prog_bg = remote_prog;
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let url = req.url().to_string();
            if req.method() == "POST" && url == "/api/v1/sync/push" {
                let raw = req.read_body_string().unwrap();
                let v: Value = serde_json::from_str(&raw).unwrap();
                let cnt = v["events"].as_array().map(|a| a.len()).unwrap_or(0);
                let body = json!({
                    "ok": true, "accepted": cnt, "duplicates": 0,
                    "serverSeq": cnt, "resetEpoch": 0, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                let since: i64 = url
                    .split("since=")
                    .nth(1)
                    .and_then(|s| s.split('&').next())
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(0);
                if since == 0 {
                    let body = json!({
                        "ok": true,
                        "events": [{
                            "id": "pull-p1", "ts": 1700000001000i64, "sessionId": "s-pull",
                            "epoch": 0, "type": "keystroke", "bankId": "num-pure", "lineId": "l-p",
                            "idx": 0, "expected": "1", "actual": "1", "correct": true,
                            "wasCorrected": false, "finger": "左1", "shiftFinger": null,
                            "possibleShiftMiss": false, "latencyMs": 100
                        }],
                        "nextSeq": 1,
                        "hasMore": true,
                        "resetEpoch": 0,
                        "progression": prog_bg,
                        "devices": []
                    })
                    .to_string();
                    Response::json(200, body)
                } else {
                    // Simulate a concurrent local progression mutation between page 1 and page 2
                    // while page 2 carries the exact same remote progression JSON as page 1.
                    {
                        let conn = db_bg.lock_conn().unwrap();
                        conn.execute(
                            "DELETE FROM claimed_rewards WHERE claim_key = 'test:multi-page:1'",
                            [],
                        )
                        .unwrap();
                    }
                    let body = json!({
                        "ok": true,
                        "events": [{
                            "id": "pull-p2", "ts": 1700000002000i64, "sessionId": "s-pull",
                            "epoch": 0, "type": "keystroke", "bankId": "num-pure", "lineId": "l-p",
                            "idx": 1, "expected": "2", "actual": "2", "correct": true,
                            "wasCorrected": false, "finger": "左2", "shiftFinger": null,
                            "possibleShiftMiss": false, "latencyMs": 110
                        }],
                        "nextSeq": 2,
                        "hasMore": false,
                        "resetEpoch": 0,
                        "progression": prog_bg,
                        "devices": []
                    })
                    .to_string();
                    Response::json(200, body)
                }
            } else {
                let body = json!({
                    "ok": true, "version": "1.4.0", "authenticated": true,
                    "totalEvents": 2, "devicesCount": 1
                })
                .to_string();
                Response::json(200, body)
            }
        })
        .unwrap();
        let port = server.port();

        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: format!("http://127.0.0.1:{}", port),
                token: "tok".to_string(),
                device_id: "pc-pull".to_string(),
                device_name: "Pull-PC".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        let res = sync_now(&db, &dir).unwrap();
        assert!(res.ok);
        assert_eq!(res.pulled, 2);
        assert!(res.progression_merged);
        {
            let conn = db.lock_conn().unwrap();
            let ks: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            let claim_cnt: i64 = conn
                .query_row(
                    "SELECT COUNT(*) FROM claimed_rewards WHERE claim_key = 'test:multi-page:1'",
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(ks, 2);
            assert_eq!(
                claim_cnt, 1,
                "page 2 must re-merge repeated remote progression instead of skipping without local version check"
            );
        }

        server.stop();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backfill_recovers_from_sqlite_when_compacted_unsynced_without_remote_pulls() {
        let dir = temp_dir("bf-compact");
        let db = AppDb::open_memory().unwrap();
        ingest_events_batch_with_source(
            &db,
            &[
                json!({
                    "id": "ss-1", "ts": 1000, "sessionId": "s1", "epoch": 0,
                    "type": "session_start", "bankId": "en-common", "bankName": "英文常用",
                    "languageId": "stealthtype-studio"
                }),
                json!({
                    "id": "k-1", "ts": 1100, "sessionId": "s1", "epoch": 0,
                    "type": "keystroke", "bankId": "en-common", "lineId": "l1", "idx": 0,
                    "expected": "a", "actual": "a", "correct": true, "wasCorrected": false,
                    "finger": "左1", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 120
                }),
            ],
            false,
        )
        .unwrap();
        db.set_meta("jsonl_compacted_while_unsynced", "1").unwrap();
        assert_eq!(backfill_legacy_events(&db, &dir).unwrap(), 2); // bf-ss-s1 + k-1
        assert_eq!(db.get_meta("jsonl_compacted_while_unsynced").unwrap(), None);
        assert_eq!(backfill_legacy_events(&db, &dir).unwrap(), 0);
        let batch = read_outbox_batch(&db, 0, 0, 100).unwrap();
        assert_eq!(batch.len(), 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn clear_history_sync_prevents_resurrection_and_preserves_coin_earnings() {
        use crate::ingest::clear_history_atomic;
        use std::collections::HashSet;

        struct ServerState {
            reset_epoch: u64,
            events: Vec<(i64, Value)>,
            seen_ids: HashSet<String>,
            progression: ProgressionSyncState,
        }

        let st_shared = Arc::new(Mutex::new(ServerState {
            reset_epoch: 0,
            events: Vec::new(),
            seen_ids: HashSet::new(),
            progression: ProgressionSyncState::default(),
        }));
        let st_bg = st_shared.clone();
        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let url = req.url().to_string();
            if req.method() == "GET" && url == "/api/v1/health" {
                let st = st_bg.lock().unwrap();
                let body = json!({
                    "ok": true, "version": "1.2.2", "authenticated": true,
                    "totalEvents": st.events.len(), "devicesCount": 1
                })
                .to_string();
                Response::json(200, body)
            } else if req.method() == "POST" && url == "/api/v1/sync/push" {
                let raw = req.read_body_string().unwrap();
                let v: Value = serde_json::from_str(&raw).unwrap();
                let req_epoch = v["resetEpoch"].as_u64().unwrap_or(0);
                let mut st = st_bg.lock().unwrap();
                if req_epoch < st.reset_epoch {
                    let body = json!({
                        "ok": false,
                        "error": "epoch_mismatch",
                        "serverResetEpoch": st.reset_epoch,
                        "serverGrowthStartedAt": st.progression.growth_started_at
                    })
                    .to_string();
                    return Response::json(409, body);
                }
                let incoming_prog = v
                    .get("progression")
                    .and_then(|p| serde_json::from_value::<ProgressionSyncState>(p.clone()).ok());
                if req_epoch > st.reset_epoch {
                    st.reset_epoch = req_epoch;
                    st.events.clear();
                    st.seen_ids.clear();
                    st.progression.checkins.clear();
                    st.progression.claimed_rewards.clear();
                    st.progression.passed_exams.clear();
                    let has_newer = incoming_prog
                        .as_ref()
                        .is_some_and(|p| p.growth_started_at > st.progression.growth_started_at);
                    if !has_newer {
                        st.progression.growth_started_at = st
                            .progression
                            .growth_started_at
                            .saturating_add(1)
                            .max(chrono::Utc::now().timestamp_millis());
                        st.progression.growth_coin_credit = st
                            .progression
                            .unlocked_items
                            .iter()
                            .map(|u| u.cost_coins)
                            .sum();
                    }
                }
                let mut accepted = 0usize;
                let mut duplicates = 0usize;
                if let Some(arr) = v["events"].as_array() {
                    for ev in arr {
                        let id = ev["id"].as_str().unwrap_or("").to_string();
                        if id.is_empty() {
                            continue;
                        }
                        if st.seen_ids.insert(id) {
                            let seq = (st.events.len() as i64) + 1;
                            st.events.push((seq, ev.clone()));
                            accepted += 1;
                        } else {
                            duplicates += 1;
                        }
                    }
                }
                if let Some(p) = incoming_prog {
                    if p.growth_started_at > st.progression.growth_started_at {
                        st.progression.growth_started_at = p.growth_started_at;
                        st.progression.growth_coin_credit = p.growth_coin_credit.max(0);
                        st.progression.checkins.clear();
                        st.progression.claimed_rewards.clear();
                        st.progression.passed_exams.clear();
                    }
                    if p.growth_started_at >= st.progression.growth_started_at {
                        for c in p.checkins {
                            if !st.progression.checkins.iter().any(|x| x.date == c.date) {
                                st.progression.checkins.push(c);
                            }
                        }
                        for r in p.claimed_rewards {
                            if !st
                                .progression
                                .claimed_rewards
                                .iter()
                                .any(|x| x.claim_key == r.claim_key)
                            {
                                st.progression.claimed_rewards.push(r);
                            }
                        }
                        for ex in p.passed_exams {
                            if !st
                                .progression
                                .passed_exams
                                .iter()
                                .any(|x| x.target_tier_id == ex.target_tier_id)
                            {
                                st.progression.passed_exams.push(ex);
                            }
                        }
                    }
                    for u in p.unlocked_items {
                        if !st
                            .progression
                            .unlocked_items
                            .iter()
                            .any(|x| x.item_id == u.item_id)
                        {
                            st.progression.unlocked_items.push(u);
                        }
                    }
                    for (slot, eq) in p.equipped_items {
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
                }
                let body = json!({
                    "ok": true, "accepted": accepted, "duplicates": duplicates,
                    "serverSeq": st.events.len(), "resetEpoch": st.reset_epoch, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                let since: i64 = url
                    .split("since=")
                    .nth(1)
                    .and_then(|s| s.split('&').next())
                    .and_then(|n| n.parse().ok())
                    .unwrap_or(0);
                let st = st_bg.lock().unwrap();
                let slice: Vec<Value> = st
                    .events
                    .iter()
                    .filter(|(seq, _)| *seq > since)
                    .map(|(_, ev)| ev.clone())
                    .collect();
                let next_seq = st.events.last().map(|(seq, _)| *seq).unwrap_or(since);
                let body = json!({
                    "ok": true, "events": slice, "nextSeq": next_seq, "hasMore": false,
                    "resetEpoch": st.reset_epoch, "progression": st.progression, "devices": []
                })
                .to_string();
                Response::json(200, body)
            } else {
                Response::json(404, r#"{"ok":false}"#)
            }
        })
        .unwrap();
        let port = server.port();

        let base_url = format!("http://127.0.0.1:{}", port);
        let dir_a = temp_dir("r11-a");
        let db_a = AppDb::open_memory().unwrap();
        update_sync_config(
            &db_a,
            SyncConfig {
                enabled: true,
                server_url: base_url.clone(),
                token: "tok".to_string(),
                device_id: "dev-a".to_string(),
                device_name: "PC-A".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();

        // Seed events, daily check-in, 53 claimed rewards, and 160-coin soft_glow unlock
        let ev_a = vec![json!({
            "id": "a-ep0-k1", "ts": 1700000001000i64, "sessionId": "s-a0", "type": "keystroke",
            "bankId": "num-pure", "lineId": "l-a0", "idx": 0, "expected": "1", "actual": "1",
            "correct": true, "wasCorrected": false, "finger": "左1", "shiftFinger": null,
            "possibleShiftMiss": false, "latencyMs": 120
        })];
        ingest_local_events_batch(&db_a, &dir_a, &ev_a).unwrap();
        claim_daily_checkin(&db_a).unwrap();
        {
            let conn = db_a.lock_conn().unwrap();
            for i in 0..53 {
                conn.execute(
                    "INSERT INTO claimed_rewards (claim_key, kind, xp_awarded, coins_awarded, claimed_at)
                     VALUES (?1, 'achievement', 100, 40, ?2)",
                    params![format!("old:r:{}", i), 1000 + i],
                )
                .unwrap();
            }
        }
        assert!(sync_now(&db_a, &dir_a).unwrap().ok);

        // Device B synced at epoch 0 BEFORE Device A bought soft_glow, then went offline
        // and earned an unsynced event (verifies coin credit adopts properly on realignment).
        let dir_b = temp_dir("r11-b");
        let db_b = AppDb::open_memory().unwrap();
        update_sync_config(
            &db_b,
            SyncConfig {
                enabled: true,
                server_url: base_url.clone(),
                token: "tok".to_string(),
                device_id: "dev-b".to_string(),
                device_name: "PC-B".to_string(),
                auto_sync_on_complete: true,
                auto_sync_on_startup: true,
            },
        )
        .unwrap();
        assert!(sync_now(&db_b, &dir_b).unwrap().ok);
        let ev_b_off = vec![json!({
            "id": "b-off-k1", "ts": 1700000002000i64, "sessionId": "s-b0", "type": "keystroke",
            "bankId": "num-pure", "lineId": "l-b0", "idx": 0, "expected": "2", "actual": "2",
            "correct": true, "wasCorrected": false, "finger": "左2", "shiftFinger": null,
            "possibleShiftMiss": false, "latencyMs": 130
        })];
        ingest_local_events_batch(&db_b, &dir_b, &ev_b_off).unwrap();

        // Now Device A unlocks 160-coin soft_glow and syncs
        {
            let conn = db_a.lock_conn().unwrap();
            conn.execute(
                "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                 VALUES ('soft_glow', 'key_effect', 160, 1500)",
                [],
            )
            .unwrap();
            conn.execute(
                "INSERT INTO equipped_items (slot, item_id, updated_at)
                 VALUES ('key_effect', 'soft_glow', 1500)",
                [],
            )
            .unwrap();
        }
        assert!(sync_now(&db_a, &dir_a).unwrap().ok);

        // Device A clears history (epoch 1) -> pushes empty epoch 1 -> pulls back
        let ep = clear_history_atomic(&db_a, &dir_a).unwrap();
        assert_eq!(ep, 1);
        let clear_sync = sync_now(&db_a, &dir_a).unwrap();
        assert!(clear_sync.ok);
        assert_eq!(clear_sync.reset_epoch, 1);

        let prog_after_clear = get_progression(&db_a).unwrap();
        assert_eq!(prog_after_clear.coins, 0);
        assert!(!prog_after_clear.checked_in_today);
        assert_eq!(prog_after_clear.total_xp, 0);
        assert_eq!(prog_after_clear.equipped.key_effect, "soft_glow");
        assert!(prog_after_clear
            .rewards
            .iter()
            .any(|r| r.id == "soft_glow" && r.unlocked));
        {
            let conn = db_a.lock_conn().unwrap();
            let ks: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            let claims: i64 = conn
                .query_row("SELECT COUNT(*) FROM claimed_rewards", [], |r| r.get(0))
                .unwrap();
            let checkins: i64 = conn
                .query_row("SELECT COUNT(*) FROM checkins", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ks, 0);
            assert_eq!(claims, 0);
            assert_eq!(checkins, 0);
        }

        // First post-clear check-in (+20 coins) must immediately yield balance 20 (NOT 0!)
        let checkin_res = claim_daily_checkin(&db_a).unwrap();
        assert_eq!(checkin_res.coins_awarded, 20);
        assert_eq!(checkin_res.progression.coins, 20);
        assert!(sync_now(&db_a, &dir_a).unwrap().ok);

        // Device B reconnects from epoch 0: gets 409, backs up DB, aligns epoch & growth period,
        // does NOT resurrect old epoch-0 rewards, and receives Device A's fresh +20 check-in!
        let sync_b = sync_now(&db_b, &dir_b).unwrap();
        assert!(sync_b.ok);
        assert_eq!(sync_b.reset_epoch, 1);
        let prog_b = get_progression(&db_b).unwrap();
        assert!(prog_b.checked_in_today);
        assert_eq!(prog_b.coins, 20);
        assert_eq!(prog_b.equipped.key_effect, "soft_glow");
        let b_has_backup = fs::read_dir(dir_b.join("backups"))
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.path().extension().and_then(|s| s.to_str()) == Some("db"));
        assert!(b_has_backup);
        {
            let conn = db_b.lock_conn().unwrap();
            let claims: i64 = conn
                .query_row("SELECT COUNT(*) FROM claimed_rewards", [], |r| r.get(0))
                .unwrap();
            let ks: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            assert_eq!(claims, 0);
            assert_eq!(ks, 0);
        }

        server.stop();
        let _ = fs::remove_dir_all(&dir_a);
        let _ = fs::remove_dir_all(&dir_b);
    }

    #[test]
    fn pull_epoch_realignment_restarts_from_seq_zero_without_corrupting_cursor() {
        let pull_sinces = Arc::new(Mutex::new(Vec::<String>::new()));
        let sinces_clone = pull_sinces.clone();

        let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
            let url = req.url().to_string();
            let method = req.method().to_string();
            let _ = req.read_body_string();

            let (status, payload) = if method == "GET" && url == "/api/v1/health" {
                (
                    200,
                    serde_json::json!({
                        "ok": true,
                        "version": "1.4.0",
                        "authenticated": true,
                        "totalEvents": 2,
                        "devicesCount": 1
                    }),
                )
            } else if method == "POST" && url == "/api/v1/sync/push" {
                (
                    200,
                    serde_json::json!({
                        "ok": true,
                        "accepted": 0,
                        "duplicates": 0,
                        "serverSeq": 500,
                        "resetEpoch": 0,
                        "devices": []
                    }),
                )
            } else if method == "GET" && url.starts_with("/api/v1/sync/pull") {
                let since = url
                    .split("since=")
                    .nth(1)
                    .and_then(|s| s.split('&').next())
                    .unwrap_or("0")
                    .to_string();
                sinces_clone.lock().unwrap().push(since.clone());
                if since == "500" {
                    // Server reset to epoch 1 between push and pull; nextSeq echoes requested since=500.
                    (
                        200,
                        serde_json::json!({
                            "ok": true,
                            "events": [],
                            "nextSeq": 500,
                            "hasMore": false,
                            "resetEpoch": 1,
                            "progression": {
                                "growthStartedAt": 1_700_000_999_000i64,
                                "growthCoinCredit": 0,
                                "consumableSpent": 0,
                                "checkins": [],
                                "claimedRewards": [],
                                "unlockedItems": [],
                                "equippedItems": {},
                                "streakShields": { "count": 1, "updatedAt": 1000 },
                                "passedExams": []
                            },
                            "devices": []
                        }),
                    )
                } else {
                    // Clean restart from since=0 returns new-epoch events at seq 1..2.
                    (
                        200,
                        serde_json::json!({
                            "ok": true,
                            "events": [
                                {
                                    "id": "ep1-ss-1",
                                    "ts": 1_700_001_000_000i64,
                                    "sessionId": "ep1-s1",
                                    "epoch": 1,
                                    "type": "session_start",
                                    "bankId": "en-common",
                                    "bankName": "英文常用",
                                    "languageId": "stealthtype-studio"
                                },
                                {
                                    "id": "ep1-ks-1",
                                    "ts": 1_700_001_000_200i64,
                                    "sessionId": "ep1-s1",
                                    "epoch": 1,
                                    "type": "keystroke",
                                    "bankId": "en-common",
                                    "lineId": "ep1-l1",
                                    "idx": 0,
                                    "expected": "a",
                                    "actual": "a",
                                    "correct": true,
                                    "wasCorrected": false,
                                    "finger": "左1",
                                    "shiftFinger": null,
                                    "possibleShiftMiss": false,
                                    "latencyMs": 0
                                }
                            ],
                            "nextSeq": 2,
                            "hasMore": false,
                            "resetEpoch": 1,
                            "progression": {
                                "growthStartedAt": 1_700_000_999_000i64,
                                "growthCoinCredit": 0,
                                "consumableSpent": 0,
                                "checkins": [],
                                "claimedRewards": [],
                                "unlockedItems": [],
                                "equippedItems": {},
                                "streakShields": { "count": 1, "updatedAt": 1000 },
                                "passedExams": []
                            },
                            "devices": []
                        }),
                    )
                }
            } else {
                (404, serde_json::json!({ "ok": false }))
            };

            Response::json(status, payload.to_string())
        })
        .unwrap();
        let base_url = format!("http://127.0.0.1:{}", server.port());

        let dir = temp_dir("pull-realign-cursor");
        let db = AppDb::open_memory().unwrap();
        update_sync_config(
            &db,
            SyncConfig {
                enabled: true,
                server_url: base_url,
                token: "test-token".to_string(),
                device_id: "dev-realign".to_string(),
                device_name: "PC-B".to_string(),
                auto_sync_on_complete: false,
                auto_sync_on_startup: false,
            },
        )
        .unwrap();
        db.set_meta("sync_last_pulled_seq", "500").unwrap();
        db.set_meta("sync_backfilled_v1", "1").unwrap();

        let res = sync_now(&db, &dir).unwrap();
        assert!(res.ok, "sync should succeed: {}", res.message);
        assert!(res.epoch_realigned);
        assert_eq!(res.reset_epoch, 1);
        assert_eq!(res.pulled, 2);
        assert_eq!(
            db.get_meta("sync_last_pulled_seq").unwrap().as_deref(),
            Some("2"),
            "pull cursor must reflect fresh epoch seq=2, NOT stale old-epoch seq=500"
        );
        assert_eq!(*pull_sinces.lock().unwrap(), vec!["500", "0"]);

        let ks_count: i64 = db
            .lock_conn()
            .unwrap()
            .query_row("SELECT COUNT(*) FROM keystrokes WHERE id = 'ep1-ks-1'", [], |r| {
                r.get(0)
            })
            .unwrap();
        assert_eq!(ks_count, 1);

        server.stop();
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn backfill_skips_duplicate_synthetic_session_events() {
        let dir = temp_dir("bf-dedup-sess");
        let db = AppDb::open_memory().unwrap();
        let ss1 = json!({
            "id": "ss-1", "ts": 1000, "sessionId": "s1", "epoch": 0,
            "type": "session_start", "bankId": "en-common", "bankName": "英文常用",
            "languageId": "stealthtype-studio"
        });
        let se1 = json!({
            "id": "se-1", "ts": 2000, "sessionId": "s1", "epoch": 0,
            "type": "session_end", "durationMs": 1000, "totalChars": 1,
            "totalKeystrokes": 1, "errorCount": 0, "correctedCount": 0,
            "avgCpm": 60.0, "avgWpm": 12.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
        });
        let ss2 = json!({
            "id": "ss-2", "ts": 3000, "sessionId": "s2", "epoch": 0,
            "type": "session_start", "bankId": "en-common", "bankName": "英文常用",
            "languageId": "stealthtype-studio"
        });
        let se2 = json!({
            "id": "se-2", "ts": 4000, "sessionId": "s2", "epoch": 0,
            "type": "session_end", "durationMs": 1000, "totalChars": 1,
            "totalKeystrokes": 1, "errorCount": 0, "correctedCount": 0,
            "avgCpm": 60.0, "avgWpm": 12.0, "accuracy": 1.0, "keystrokeAccuracy": 1.0
        });
        ingest_events_batch_with_source(&db, &[ss1.clone(), se1.clone(), ss2, se2], false)
            .unwrap();

        // Only s1's session_start/session_end remain in events.jsonl; s2 was trimmed by compaction.
        let jsonl = format!("{}\n{}\n", ss1, se1);
        fs::write(dir.join("events.jsonl"), &jsonl).unwrap();
        db.set_meta("events_offset", &jsonl.len().to_string())
            .unwrap();
        db.set_meta("jsonl_compacted_while_unsynced", "1").unwrap();

        assert_eq!(backfill_legacy_events(&db, &dir).unwrap(), 4);
        let ids: Vec<String> = read_outbox_batch(&db, 0, 0, 100)
            .unwrap()
            .into_iter()
            .map(|(_, v)| v["id"].as_str().unwrap().to_string())
            .collect();
        assert!(ids.contains(&"ss-1".to_string()));
        assert!(ids.contains(&"se-1".to_string()));
        assert!(!ids.contains(&"bf-ss-s1".to_string()));
        assert!(!ids.contains(&"bf-se-s1".to_string()));
        assert!(ids.contains(&"bf-ss-s2".to_string()));
        assert!(ids.contains(&"bf-se-s2".to_string()));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn concurrent_clear_during_push_or_pull_aborts_without_corrupting_cursors() {
        use crate::ingest::clear_history_atomic;

        for clear_on_push in [true, false] {
            let dir = temp_dir(if clear_on_push {
                "race-clear-push"
            } else {
                "race-clear-pull"
            });
            let db = Arc::new(AppDb::open_memory().unwrap());
            let db_bg = db.clone();
            let dir_bg = dir.clone();
            let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
                let url = req.url().to_string();
                if req.method() == "POST" && url == "/api/v1/sync/push" {
                    let raw = req.read_body_string().unwrap_or_default();
                    let v: Value = serde_json::from_str(&raw).unwrap();
                    let cnt = v["events"].as_array().map(|a| a.len()).unwrap_or(0);
                    if clear_on_push {
                        clear_history_atomic(&db_bg, &dir_bg).unwrap();
                    }
                    let body = json!({
                        "ok": true, "accepted": cnt, "duplicates": 0,
                        "serverSeq": cnt, "resetEpoch": 0, "devices": []
                    })
                    .to_string();
                    Response::json(200, body)
                } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                    if !clear_on_push {
                        clear_history_atomic(&db_bg, &dir_bg).unwrap();
                    }
                    let body = json!({
                        "ok": true,
                        "events": [{
                            "id": "stale-pull-k1", "ts": 1700000001000i64, "sessionId": "s-stale",
                            "epoch": 0, "type": "keystroke", "bankId": "num-pure", "lineId": "l1",
                            "idx": 0, "expected": "1", "actual": "1", "correct": true,
                            "wasCorrected": false, "finger": "左1", "shiftFinger": null,
                            "possibleShiftMiss": false, "latencyMs": 100
                        }],
                        "nextSeq": 5,
                        "hasMore": false,
                        "resetEpoch": 0,
                        "progression": {
                            "growthStartedAt": 0,
                            "growthCoinCredit": 0,
                            "consumableSpent": 0,
                            "checkins": [{
                                "date": "2026-12-27",
                                "claimedAt": 1000,
                                "xpAwarded": 60,
                                "coinsAwarded": 20,
                                "streakDay": 1,
                                "usedShield": false
                            }],
                            "claimedRewards": [],
                            "unlockedItems": [],
                            "equippedItems": {},
                            "streakShields": { "count": 0, "updatedAt": 0 },
                            "passedExams": []
                        },
                        "devices": []
                    })
                    .to_string();
                    Response::json(200, body)
                } else {
                    let body = json!({
                        "ok": true, "version": "1.4.1", "authenticated": true,
                        "totalEvents": 0, "devicesCount": 0
                    })
                    .to_string();
                    Response::json(200, body)
                }
            })
            .unwrap();
            let port = server.port();

            update_sync_config(
                &db,
                SyncConfig {
                    enabled: true,
                    server_url: format!("http://127.0.0.1:{}", port),
                    token: "tok".to_string(),
                    device_id: "pc-race".to_string(),
                    device_name: "Race-PC".to_string(),
                    auto_sync_on_complete: false,
                    auto_sync_on_startup: false,
                },
            )
            .unwrap();
            ingest_local_events_batch(
                &db,
                &dir,
                &[json!({
                    "id": "race-local-1", "ts": 1700000001000i64, "sessionId": "s-race",
                    "type": "keystroke", "bankId": "num-pure", "lineId": "l1", "idx": 0,
                    "expected": "2", "actual": "2", "correct": true, "wasCorrected": false,
                    "finger": "左2", "shiftFinger": null, "possibleShiftMiss": false,
                    "latencyMs": 100
                })],
            )
            .unwrap();

            let res = sync_now(&db, &dir).unwrap();
            assert!(!res.ok);
            assert_eq!(res.reset_epoch, 1);
            assert_eq!(
                db.get_meta("sync_last_pushed_seq").unwrap().as_deref(),
                Some("0")
            );
            assert_eq!(
                db.get_meta("sync_last_pulled_seq").unwrap().as_deref(),
                Some("0")
            );
            assert_ne!(res.status.state, "error");
            assert_ne!(res.status.state, "synced");

            let conn = db.lock_conn().unwrap();
            let ks: i64 = conn
                .query_row("SELECT COUNT(*) FROM keystrokes", [], |r| r.get(0))
                .unwrap();
            let checkins: i64 = conn
                .query_row("SELECT COUNT(*) FROM checkins", [], |r| r.get(0))
                .unwrap();
            assert_eq!(ks, 0);
            assert_eq!(checkins, 0);
            drop(conn);

            server.stop();
            let _ = fs::remove_dir_all(&dir);
        }
    }

    #[test]
    fn epoch_realign_credits_local_only_pre_growth_items_without_deficit() {
        let cases = [
            // (remote_credit, remote_unlocked, remote_consumable, local_item_unlocked_at, local_consumable, expected_credit)
            (
                220i64,
                vec![json!({
                    "itemId": "a_item", "category": "key_effect",
                    "costCoins": 200, "unlockedAt": 1000
                })],
                20i64,
                2000i64,
                50i64,
                410i64, // 220 + 160 (b_item < 5000) + (50 - 20)
            ),
            (
                0i64,
                vec![],
                0i64,
                2000i64,
                0i64,
                160i64, // remote credit 0 still credits local-only pre-growth item
            ),
            (
                200i64,
                vec![json!({
                    "itemId": "a_item", "category": "key_effect",
                    "costCoins": 200, "unlockedAt": 1000
                })],
                0i64,
                5500i64, // >= growth_started_at (5000): must NOT be added to remote credit
                0i64,
                200i64,
            ),
        ];

        for (idx, (rem_credit, rem_unlocked, rem_consumable, b_unlocked_at, local_consumable, expected_credit)) in
            cases.into_iter().enumerate()
        {
            let dir = temp_dir(&format!("realign-credit-{}", idx));
            let db = AppDb::open_memory().unwrap();
            let server = HttpServer::start("127.0.0.1:0", 8 * 1024 * 1024, 2, move |req| {
                let url = req.url().to_string();
                if req.method() == "POST" && url == "/api/v1/sync/push" {
                    let body = json!({
                        "ok": false,
                        "error": "epoch_mismatch",
                        "serverResetEpoch": 1,
                        "serverGrowthStartedAt": 5000
                    })
                    .to_string();
                    Response::json(409, body)
                } else if req.method() == "GET" && url.starts_with("/api/v1/sync/pull") {
                    let body = json!({
                        "ok": true,
                        "events": [],
                        "nextSeq": 0,
                        "hasMore": false,
                        "resetEpoch": 1,
                        "progression": {
                            "growthStartedAt": 5000,
                            "growthCoinCredit": rem_credit,
                            "consumableSpent": rem_consumable,
                            "checkins": [],
                            "claimedRewards": [],
                            "unlockedItems": rem_unlocked,
                            "equippedItems": {},
                            "streakShields": { "count": 0, "updatedAt": 0 },
                            "passedExams": []
                        },
                        "devices": []
                    })
                    .to_string();
                    Response::json(200, body)
                } else {
                    let body = json!({
                        "ok": true, "version": "1.4.1", "authenticated": true,
                        "totalEvents": 0, "devicesCount": 1
                    })
                    .to_string();
                    Response::json(200, body)
                }
            })
            .unwrap();
            let port = server.port();

            update_sync_config(
                &db,
                SyncConfig {
                    enabled: true,
                    server_url: format!("http://127.0.0.1:{}", port),
                    token: "tok".to_string(),
                    device_id: "pc-credit".to_string(),
                    device_name: "Credit-PC".to_string(),
                    auto_sync_on_complete: false,
                    auto_sync_on_startup: false,
                },
            )
            .unwrap();
            db.set_meta("coins_spent", &local_consumable.to_string())
                .unwrap();
            db.lock_conn()
                .unwrap()
                .execute(
                    "INSERT INTO unlocked_items (item_id, category, cost_coins, unlocked_at)
                     VALUES ('b_item', 'desk_theme', 160, ?1)",
                    params![b_unlocked_at],
                )
                .unwrap();

            let res = sync_now(&db, &dir).unwrap();
            assert!(res.ok);
            assert!(res.epoch_realigned);
            let actual_credit: i64 = db
                .get_meta("growth_coin_credit")
                .unwrap()
                .unwrap()
                .parse()
                .unwrap();
            assert_eq!(actual_credit, expected_credit, "case {}", idx);

            server.stop();
            let _ = fs::remove_dir_all(&dir);
        }
    }
}
