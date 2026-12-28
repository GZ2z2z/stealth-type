use crate::db::{PushOutcome, PushRequest, SyncDb};
use crate::mini_http::{
    self, BodyReadError, Header, HttpRequest, HttpResponse, Method,
};
pub use crate::mini_http::ServerHandle;
use crate::DailyLogger;
use chrono::Utc;
use serde_json::{json, Value};
use std::collections::{HashMap, VecDeque};
use std::net::{IpAddr, Ipv4Addr};
use std::sync::Arc;
use std::sync::Mutex;
use std::time::{Duration, Instant};

pub const SERVER_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const HTTP_WORKER_THREADS: usize = mini_http::HTTP_WORKER_THREADS;
pub const MAX_HTTP_BODY_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_EVENTS_PER_BATCH: usize = 10_000;
pub const DEFAULT_PULL_LIMIT: usize = 2_000;
pub const MIN_PULL_LIMIT: usize = 1;
pub const MAX_PULL_LIMIT: usize = 5_000;
const AUTH_FAIL_WINDOW: Duration = Duration::from_secs(60);
const AUTH_FAIL_LIMIT: usize = 20;
const AUTH_MAX_TRACKED_IPS: usize = 1_024;

struct AuthRateLimiter {
    failures: Mutex<HashMap<IpAddr, VecDeque<Instant>>>,
}

impl AuthRateLimiter {
    fn new() -> Self {
        Self {
            failures: Mutex::new(HashMap::new()),
        }
    }

    fn prune(queue: &mut VecDeque<Instant>, now: Instant) {
        while let Some(&front) = queue.front() {
            if now.duration_since(front) >= AUTH_FAIL_WINDOW {
                queue.pop_front();
            } else {
                break;
            }
        }
    }

    fn is_limited(&self, ip: IpAddr) -> Option<u64> {
        let now = Instant::now();
        let mut map = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        let queue = map.get_mut(&ip)?;
        Self::prune(queue, now);
        if queue.is_empty() {
            map.remove(&ip);
            return None;
        }
        if queue.len() >= AUTH_FAIL_LIMIT {
            let retry_after = queue
                .front()
                .map(|&oldest| {
                    AUTH_FAIL_WINDOW
                        .saturating_sub(now.duration_since(oldest))
                        .as_secs()
                        .max(1)
                })
                .unwrap_or(1);
            Some(retry_after)
        } else {
            None
        }
    }

    fn record_failure(&self, ip: IpAddr) -> (usize, Option<u64>) {
        let now = Instant::now();
        let mut map = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        if !map.contains_key(&ip) && map.len() >= AUTH_MAX_TRACKED_IPS {
            map.retain(|_, q| {
                Self::prune(q, now);
                !q.is_empty()
            });
            if map.len() >= AUTH_MAX_TRACKED_IPS {
                let evict_ip = map
                    .iter()
                    .filter(|(_, q)| q.len() < AUTH_FAIL_LIMIT)
                    .min_by_key(|(_, q)| q.back().copied().unwrap_or(now))
                    .or_else(|| {
                        map.iter()
                            .min_by_key(|(_, q)| q.back().copied().unwrap_or(now))
                    })
                    .map(|(&k, _)| k);
                if let Some(evict_ip) = evict_ip {
                    map.remove(&evict_ip);
                }
            }
        }
        let queue = map.entry(ip).or_default();
        Self::prune(queue, now);
        queue.push_back(now);
        let len = queue.len();
        let retry = if len >= AUTH_FAIL_LIMIT {
            queue
                .front()
                .map(|&oldest| {
                    AUTH_FAIL_WINDOW
                        .saturating_sub(now.duration_since(oldest))
                        .as_secs()
                        .max(1)
                })
                .or(Some(1))
        } else {
            None
        };
        (len, retry)
    }

    fn reset(&self, ip: IpAddr) {
        let mut map = self.failures.lock().unwrap_or_else(|e| e.into_inner());
        map.remove(&ip);
    }
}

fn client_ip(req: &HttpRequest) -> IpAddr {
    req.remote_addr()
        .map(|addr| addr.ip())
        .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED))
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    let mut diff = (a.len() ^ b.len()) as u64;
    let max_len = a.len().max(b.len());
    for i in 0..max_len {
        let x = a.get(i).copied().unwrap_or(0);
        let y = b.get(i).copied().unwrap_or(0);
        diff |= u64::from(x ^ y);
    }
    diff == 0
}

fn has_any_origin(headers: &[Header]) -> bool {
    headers.iter().any(|h| h.is_name("Origin"))
}

fn check_bearer(headers: &[Header], expected_token: &str) -> bool {
    let mut auth_value: Option<&str> = None;
    for h in headers {
        if h.is_name("Authorization") {
            if auth_value.is_some() {
                return false;
            }
            auth_value = Some(h.value.as_str());
        }
    }
    match auth_value {
        Some(val) => {
            let want = format!("Bearer {}", expected_token);
            constant_time_eq(val.as_bytes(), want.as_bytes())
        }
        None => false,
    }
}

fn has_authorization_header(headers: &[Header]) -> bool {
    headers.iter().any(|h| h.is_name("Authorization"))
}

fn respond_too_many_attempts(req: HttpRequest, retry_after_sec: u64) {
    let resp = json_response(
        429,
        &json!({
            "ok": false,
            "error": "too_many_attempts",
            "retryAfterSec": retry_after_sec
        }),
    )
    .with_header("Retry-After", retry_after_sec.to_string());
    req.respond(resp);
}

fn authorize_or_respond(
    req: HttpRequest,
    expected_token: &str,
    auth_limiter: &AuthRateLimiter,
    logger: &DailyLogger,
    route_label: &str,
) -> Option<HttpRequest> {
    let ip = client_ip(&req);
    if let Some(retry_after) = auth_limiter.is_limited(ip) {
        logger.warn(&format!("429 rate limited ({}) on {}", ip, route_label));
        respond_too_many_attempts(req, retry_after);
        return None;
    }
    if !check_bearer(req.headers(), expected_token) {
        let (count, retry_after) = auth_limiter.record_failure(ip);
        if let Some(retry_after) = retry_after {
            logger.warn(&format!(
                "429 auth failure limit ({} from {}) on {}",
                count, ip, route_label
            ));
            respond_too_many_attempts(req, retry_after);
        } else {
            logger.warn(&format!("401 unauthorized ({}) on {}", ip, route_label));
            req.respond(json_response(
                401,
                &json!({ "ok": false, "error": "unauthorized" }),
            ));
        }
        return None;
    }
    auth_limiter.reset(ip);
    Some(req)
}

fn json_response(status: u16, body: &Value) -> HttpResponse {
    HttpResponse::json(status, body)
}

fn split_path_query(url: &str) -> (&str, Option<&str>) {
    match url.split_once('?') {
        Some((path, query)) => (path, Some(query)),
        None => (url, None),
    }
}

fn parse_pull_query(query: Option<&str>) -> Result<(i64, usize), String> {
    let mut since = 0i64;
    let mut limit = DEFAULT_PULL_LIMIT;
    if let Some(q) = query {
        for pair in q.split('&') {
            if pair.is_empty() {
                continue;
            }
            let (k, v) = pair.split_once('=').unwrap_or((pair, ""));
            match k {
                "since" if !v.is_empty() => {
                    since = v
                        .parse::<i64>()
                        .map_err(|_| "invalid 'since' query parameter".to_string())?
                        .max(0);
                }
                "limit" if !v.is_empty() => {
                    let parsed = v
                        .parse::<i64>()
                        .map_err(|_| "invalid 'limit' query parameter".to_string())?;
                    limit = parsed.clamp(MIN_PULL_LIMIT as i64, MAX_PULL_LIMIT as i64) as usize;
                }
                _ => {}
            }
        }
    }
    Ok((since, limit))
}

fn read_bounded_body(req: &mut HttpRequest) -> Result<Vec<u8>, (u16, Value)> {
    req.read_body(MAX_HTTP_BODY_BYTES).map_err(|err| match err {
        BodyReadError::TooLarge => (
            413,
            json!({
                "ok": false,
                "error": "payload_too_large",
                "maxBytes": MAX_HTTP_BODY_BYTES
            }),
        ),
        BodyReadError::Timeout => (
            408,
            json!({
                "ok": false,
                "error": "request_timeout"
            }),
        ),
        BodyReadError::Invalid(_) | BodyReadError::Io => (
            400,
            json!({
                "ok": false,
                "error": "bad_body"
            }),
        ),
    })
}

pub fn start_server(
    bind_addr: &str,
    db: Arc<SyncDb>,
    token: String,
    logger: Arc<DailyLogger>,
) -> Result<ServerHandle, String> {
    let started_at = Instant::now();
    let auth_limiter = Arc::new(AuthRateLimiter::new());
    mini_http::spawn_http_server(bind_addr, HTTP_WORKER_THREADS, move |req| {
        handle_request(req, &db, &token, started_at, &logger, &auth_limiter);
    })
}

fn handle_request(
    mut req: HttpRequest,
    db: &SyncDb,
    expected_token: &str,
    started_at: Instant,
    logger: &DailyLogger,
    auth_limiter: &AuthRateLimiter,
) {
    if has_any_origin(req.headers()) {
        logger.warn(&format!("403 forbidden origin on {} {}", req.method(), req.url()));
        req.respond(json_response(
            403,
            &json!({ "ok": false, "error": "forbidden_origin" }),
        ));
        return;
    }

    let method = req.method().clone();
    let url = req.url().to_string();
    let (path, query) = split_path_query(&url);

    match path {
        "/api/v1/health" => {
            if method != Method::Get {
                req.respond(json_response(
                    405,
                    &json!({ "ok": false, "error": "method_not_allowed" }),
                ));
                return;
            }
            let has_auth = has_authorization_header(req.headers());
            let ip = client_ip(&req);
            let authenticated = if has_auth {
                if auth_limiter.is_limited(ip).is_some() {
                    false
                } else if check_bearer(req.headers(), expected_token) {
                    auth_limiter.reset(ip);
                    true
                } else {
                    let _ = auth_limiter.record_failure(ip);
                    false
                }
            } else {
                false
            };

            if !authenticated {
                let body = json!({
                    "ok": true,
                    "version": SERVER_VERSION,
                    "uptimeSec": started_at.elapsed().as_secs(),
                    "authenticated": false,
                    "totalEvents": 0,
                    "devicesCount": 0,
                    "resetEpoch": 0,
                    "serverTimeMs": Utc::now().timestamp_millis()
                });
                req.respond(json_response(200, &body));
                return;
            }

            match db.health_stats() {
                Ok(stats) => {
                    let body = json!({
                        "ok": true,
                        "version": SERVER_VERSION,
                        "uptimeSec": started_at.elapsed().as_secs(),
                        "authenticated": true,
                        "totalEvents": stats.total_events,
                        "devicesCount": stats.devices_count,
                        "resetEpoch": stats.reset_epoch,
                        "serverTimeMs": Utc::now().timestamp_millis()
                    });
                    req.respond(json_response(200, &body));
                }
                Err(err) => {
                    logger.error(&format!("health query failed: {}", err));
                    req.respond(json_response(
                        500,
                        &json!({ "ok": false, "error": "internal_error" }),
                    ));
                }
            }
        }
        "/api/v1/sync/push" => {
            if method != Method::Post {
                req.respond(json_response(
                    405,
                    &json!({ "ok": false, "error": "method_not_allowed" }),
                ));
                return;
            }
            req = match authorize_or_respond(
                req,
                expected_token,
                auth_limiter,
                logger,
                "POST /api/v1/sync/push",
            ) {
                Some(r) => r,
                None => return,
            };
            let body = match read_bounded_body(&mut req) {
                Ok(b) => b,
                Err((status, payload)) => {
                    req.respond(json_response(status, &payload));
                    return;
                }
            };
            let push_req: PushRequest = match serde_json::from_slice(&body) {
                Ok(parsed) => parsed,
                Err(err) => {
                    req.respond(json_response(
                        400,
                        &json!({
                            "ok": false,
                            "error": "invalid_json",
                            "message": err.to_string()
                        }),
                    ));
                    return;
                }
            };
            if push_req.reset_epoch > i64::MAX as u64 {
                req.respond(json_response(
                    400,
                    &json!({ "ok": false, "error": "invalid_reset_epoch" }),
                ));
                return;
            }
            if push_req.device_id.trim().is_empty() {
                req.respond(json_response(
                    400,
                    &json!({ "ok": false, "error": "invalid_device_id" }),
                ));
                return;
            }
            if push_req.events.len() > MAX_EVENTS_PER_BATCH {
                req.respond(json_response(
                    413,
                    &json!({
                        "ok": false,
                        "error": "batch_too_large",
                        "maxEvents": MAX_EVENTS_PER_BATCH
                    }),
                ));
                return;
            }

            let now_ms = Utc::now().timestamp_millis();
            match db.push_sync(&push_req, now_ms) {
                Ok(PushOutcome::EpochMismatch {
                    server_reset_epoch,
                    server_growth_started_at,
                }) => {
                    logger.info(&format!(
                        "push epoch_mismatch device={} clientEpoch={} serverEpoch={}",
                        push_req.device_id.trim(),
                        push_req.reset_epoch,
                        server_reset_epoch
                    ));
                    req.respond(json_response(
                        409,
                        &json!({
                            "ok": false,
                            "error": "epoch_mismatch",
                            "serverResetEpoch": server_reset_epoch,
                            "serverGrowthStartedAt": server_growth_started_at
                        }),
                    ));
                }
                Ok(PushOutcome::Accepted(res)) => {
                    logger.info(&format!(
                        "push ok device={} accepted={} dup={} seq={} epoch={}",
                        push_req.device_id.trim(),
                        res.accepted,
                        res.duplicates,
                        res.server_seq,
                        res.reset_epoch
                    ));
                    req.respond(json_response(
                        200,
                        &json!({
                            "ok": true,
                            "accepted": res.accepted,
                            "duplicates": res.duplicates,
                            "serverSeq": res.server_seq,
                            "resetEpoch": res.reset_epoch,
                            "devices": res.devices
                        }),
                    ));
                }
                Err(err) => {
                    logger.error(&format!("push failed: {}", err));
                    req.respond(json_response(
                        500,
                        &json!({ "ok": false, "error": "internal_error" }),
                    ));
                }
            }
        }
        "/api/v1/sync/pull" => {
            if method != Method::Get {
                req.respond(json_response(
                    405,
                    &json!({ "ok": false, "error": "method_not_allowed" }),
                ));
                return;
            }
            req = match authorize_or_respond(
                req,
                expected_token,
                auth_limiter,
                logger,
                "GET /api/v1/sync/pull",
            ) {
                Some(r) => r,
                None => return,
            };
            let (since, limit) = match parse_pull_query(query) {
                Ok(v) => v,
                Err(msg) => {
                    req.respond(json_response(
                        400,
                        &json!({ "ok": false, "error": "invalid_query", "message": msg }),
                    ));
                    return;
                }
            };

            match db.pull_sync(since, limit) {
                Ok(res) => {
                    logger.info(&format!(
                        "pull ok since={} limit={} returned={} nextSeq={} hasMore={}",
                        since,
                        limit,
                        res.events.len(),
                        res.next_seq,
                        res.has_more
                    ));
                    req.respond(json_response(
                        200,
                        &json!({
                            "ok": true,
                            "events": res.events,
                            "nextSeq": res.next_seq,
                            "hasMore": res.has_more,
                            "resetEpoch": res.reset_epoch,
                            "progression": res.progression,
                            "devices": res.devices
                        }),
                    ));
                }
                Err(err) => {
                    logger.error(&format!("pull failed: {}", err));
                    req.respond(json_response(
                        500,
                        &json!({ "ok": false, "error": "internal_error" }),
                    ));
                }
            }
        }
        "/api/v1/devices" => {
            if method != Method::Get {
                req.respond(json_response(
                    405,
                    &json!({ "ok": false, "error": "method_not_allowed" }),
                ));
                return;
            }
            req = match authorize_or_respond(
                req,
                expected_token,
                auth_limiter,
                logger,
                "GET /api/v1/devices",
            ) {
                Some(r) => r,
                None => return,
            };
            match db.list_devices() {
                Ok(devices) => {
                    req.respond(json_response(
                        200,
                        &json!({ "ok": true, "devices": devices }),
                    ));
                }
                Err(err) => {
                    logger.error(&format!("list_devices failed: {}", err));
                    req.respond(json_response(
                        500,
                        &json!({ "ok": false, "error": "internal_error" }),
                    ));
                }
            }
        }
        "/api/v1/reset" => {
            if method != Method::Post {
                req.respond(json_response(
                    405,
                    &json!({ "ok": false, "error": "method_not_allowed" }),
                ));
                return;
            }
            req = match authorize_or_respond(
                req,
                expected_token,
                auth_limiter,
                logger,
                "POST /api/v1/reset",
            ) {
                Some(r) => r,
                None => return,
            };
            if let Err((status, payload)) = read_bounded_body(&mut req) {
                req.respond(json_response(status, &payload));
                return;
            }
            match db.reset_all() {
                Ok(reset_epoch) => {
                    logger.warn(&format!("cloud sync reset executed; new resetEpoch={}", reset_epoch));
                    req.respond(json_response(
                        200,
                        &json!({ "ok": true, "resetEpoch": reset_epoch }),
                    ));
                }
                Err(err) => {
                    logger.error(&format!("reset_all failed: {}", err));
                    req.respond(json_response(
                        500,
                        &json!({ "ok": false, "error": "internal_error" }),
                    ));
                }
            }
        }
        _ => {
            req.respond(json_response(
                404,
                &json!({ "ok": false, "error": "not_found" }),
            ));
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::{SocketAddr, TcpStream};
    use std::thread;
    use uuid::Uuid;

    struct TestServer {
        handle: ServerHandle,
        token: String,
        temp_dir: std::path::PathBuf,
    }

    impl Drop for TestServer {
        fn drop(&mut self) {
            self.handle.stop();
            let _ = std::fs::remove_dir_all(&self.temp_dir);
        }
    }

    fn spawn_test_server() -> TestServer {
        let temp_dir =
            std::env::temp_dir().join(format!("st-sync-http-{}", Uuid::new_v4().simple()));
        let db = Arc::new(SyncDb::open_in_dir(&temp_dir.join("data")).unwrap());
        let logger = Arc::new(DailyLogger::new(temp_dir.join("logs"), false).unwrap());
        let token = "a".repeat(64);
        let handle = start_server("127.0.0.1:0", db, token.clone(), logger).unwrap();
        TestServer {
            handle,
            token,
            temp_dir,
        }
    }

    fn send_http(
        addr: SocketAddr,
        method: &str,
        path: &str,
        headers: &[(&str, &str)],
        body: &[u8],
    ) -> (u16, Value) {
        let mut stream = TcpStream::connect(addr).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(10)))
            .unwrap();
        let mut raw_req = format!(
            "{} {} HTTP/1.1\r\nHost: {}\r\nConnection: close\r\nContent-Length: {}\r\n",
            method,
            path,
            addr,
            body.len()
        );
        for (k, v) in headers {
            raw_req.push_str(&format!("{}: {}\r\n", k, v));
        }
        raw_req.push_str("\r\n");
        stream.write_all(raw_req.as_bytes()).unwrap();
        if !body.is_empty() {
            stream.write_all(body).unwrap();
        }
        stream.flush().unwrap();

        let mut resp_bytes = Vec::new();
        let _ = stream.read_to_end(&mut resp_bytes);
        let resp_str = String::from_utf8_lossy(&resp_bytes);
        let (head, body_part) = resp_str
            .split_once("\r\n\r\n")
            .unwrap_or((resp_str.as_ref(), ""));
        let status = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|s| s.parse::<u16>().ok())
            .unwrap_or(0);
        let parsed = serde_json::from_str(body_part).unwrap_or(Value::Null);
        (status, parsed)
    }

    fn auth_header(token: &str) -> String {
        format!("Bearer {}", token)
    }

    fn make_event(id: &str, epoch: u64) -> Value {
        json!({
            "id": id,
            "ts": 1700000000000i64,
            "sessionId": "s1",
            "epoch": epoch,
            "type": "keystroke",
            "bankId": "en-common",
            "expected": "a",
            "actual": "a",
            "correct": true
        })
    }

    #[test]
    fn health_auth_origin_and_413_guards() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Unauthenticated health works and sets authenticated=false
        let (st, body) = send_http(addr, "GET", "/api/v1/health", &[], &[]);
        assert_eq!(st, 200);
        assert_eq!(body["ok"], true);
        assert_eq!(body["version"], SERVER_VERSION);
        assert_eq!(body["authenticated"], false);
        assert_eq!(body["totalEvents"], 0);
        assert_eq!(body["devicesCount"], 0);
        assert_eq!(body["resetEpoch"], 0);
        assert!(body["serverTimeMs"].as_i64().unwrap_or(0) > 0);

        // Authenticated health sets authenticated=true
        let (st, body) = send_http(
            addr,
            "GET",
            "/api/v1/health",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(body["authenticated"], true);

        // Wrong token on health -> authenticated=false
        let (st, body) = send_http(
            addr,
            "GET",
            "/api/v1/health",
            &[("Authorization", "Bearer wrong-token")],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(body["authenticated"], false);

        // Non-empty Origin header -> 403 on both health and protected routes
        let (st, _) = send_http(
            addr,
            "GET",
            "/api/v1/health",
            &[("Origin", "https://evil.example")],
            &[],
        );
        assert_eq!(st, 403);

        let (st, _) = send_http(
            addr,
            "GET",
            "/api/v1/devices",
            &[
                ("Authorization", &auth),
                ("Origin", "http://localhost:5173"),
            ],
            &[],
        );
        assert_eq!(st, 403);

        // Auth 401 on all protected routes
        for (method, path) in [
            ("POST", "/api/v1/sync/push"),
            ("GET", "/api/v1/sync/pull"),
            ("GET", "/api/v1/devices"),
            ("POST", "/api/v1/reset"),
        ] {
            let (st, _) = send_http(addr, method, path, &[], &[]);
            assert_eq!(st, 401, "{} {} must require Bearer auth", method, path);

            let (st, _) = send_http(
                addr,
                method,
                path,
                &[("Authorization", "Bearer bad")],
                &[],
            );
            assert_eq!(st, 401, "{} {} must reject wrong token", method, path);
        }

        // Body > 4 MiB -> 413
        let oversized_len = MAX_HTTP_BODY_BYTES + 16;
        let mut stream = TcpStream::connect(addr).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(5)))
            .unwrap();
        let req_head = format!(
            "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nAuthorization: {}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
            addr, auth, oversized_len
        );
        stream.write_all(req_head.as_bytes()).unwrap();
        stream.flush().unwrap();
        let mut resp = Vec::new();
        let _ = stream.read_to_end(&mut resp);
        let resp_str = String::from_utf8_lossy(&resp);
        assert!(
            resp_str.starts_with("HTTP/1.1 413"),
            "expected 413 for >4MiB Content-Length, got: {}",
            resp_str
        );

        // Batch > 10,000 events -> 413 (still under 4 MiB body!)
        let mut tiny_events = Vec::with_capacity(MAX_EVENTS_PER_BATCH + 1);
        for _ in 0..(MAX_EVENTS_PER_BATCH + 1) {
            tiny_events.push(Value::Null);
        }
        let payload = serde_json::to_vec(&json!({
            "deviceId": "dev-1",
            "events": tiny_events
        }))
        .unwrap();
        assert!(payload.len() < MAX_HTTP_BODY_BYTES);
        let (st, body) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[
                ("Authorization", &auth),
                ("Content-Type", "application/json"),
            ],
            &payload,
        );
        assert_eq!(st, 413);
        assert_eq!(body["error"], "batch_too_large");
    }

    #[test]
    fn push_dedup_pull_pagination_multi_device_progression_and_reset() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Device A pushes 5 events + progression
        let push_a = serde_json::to_vec(&json!({
            "deviceId": "pc-work",
            "deviceName": "Work-Windows",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 0,
            "events": [
                make_event("ev-1", 0),
                make_event("ev-2", 0),
                make_event("ev-3", 0),
                "invalid-non-object",
                { "id": "missing-type" }
            ],
            "progression": {
                "checkins": [
                    {
                        "date": "2026-12-25",
                        "claimedAt": 2000,
                        "xpAwarded": 60,
                        "coinsAwarded": 20,
                        "streakDay": 1,
                        "usedShield": false
                    }
                ],
                "claimedRewards": [
                    {
                        "claimKey": "daily:2026-12-25:daily_keys",
                        "kind": "quest",
                        "xpAwarded": 80,
                        "coinsAwarded": 30,
                        "claimedAt": 2500
                    }
                ],
                "unlockedItems": [
                    {
                        "itemId": "aurora",
                        "category": "hand_material",
                        "costCoins": 240,
                        "unlockedAt": 2600
                    }
                ],
                "equippedItems": {
                    "hand_material": { "itemId": "aurora", "updatedAt": 3000 },
                    "desk_theme": { "itemId": "matcha", "updatedAt": 1000 }
                },
                "streakShields": { "count": 2, "updatedAt": 3000 }
            }
        }))
        .unwrap();

        let (st, body) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_a,
        );
        assert_eq!(st, 200);
        assert_eq!(body["ok"], true);
        assert_eq!(body["accepted"], 3);
        assert_eq!(body["duplicates"], 0);
        assert_eq!(body["resetEpoch"], 0);
        assert_eq!(body["devices"].as_array().unwrap().len(), 1);

        // Re-pushing exact same batch from Device A -> 0 accepted, 3 duplicates
        let (st, body) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_a,
        );
        assert_eq!(st, 200);
        assert_eq!(body["accepted"], 0);
        assert_eq!(body["duplicates"], 3);

        // Device B pushes 2 new events + 1 overlapping event + overlapping progression
        let push_b = serde_json::to_vec(&json!({
            "deviceId": "pc-home",
            "deviceName": "Home-Windows",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 0,
            "events": [
                make_event("ev-3", 0),
                make_event("ev-4", 0),
                make_event("ev-5", 0)
            ],
            "progression": {
                "checkins": [
                    {
                        "date": "2026-12-25",
                        "claimedAt": 1000,
                        "xpAwarded": 60,
                        "coinsAwarded": 20,
                        "streakDay": 1,
                        "usedShield": false
                    },
                    {
                        "date": "2026-12-26",
                        "claimedAt": 4000,
                        "xpAwarded": 80,
                        "coinsAwarded": 25,
                        "streakDay": 2,
                        "usedShield": true
                    }
                ],
                "claimedRewards": [
                    {
                        "claimKey": "ach:combo",
                        "kind": "achievement",
                        "xpAwarded": 100,
                        "coinsAwarded": 40,
                        "claimedAt": 4100
                    }
                ],
                "unlockedItems": [
                    {
                        "itemId": "graphite",
                        "category": "desk_theme",
                        "costCoins": 280,
                        "unlockedAt": 4200
                    }
                ],
                "equippedItems": {
                    "hand_material": { "itemId": "ember", "updatedAt": 1500 },
                    "desk_theme": { "itemId": "graphite", "updatedAt": 4300 }
                },
                "streakShields": { "count": 1, "updatedAt": 4500 }
            }
        }))
        .unwrap();

        let (st, body) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_b,
        );
        assert_eq!(st, 200);
        assert_eq!(body["accepted"], 2);
        assert_eq!(body["duplicates"], 1);
        assert_eq!(body["devices"].as_array().unwrap().len(), 2);

        // Pull paginated with limit=2 across all 5 events
        let mut cursor = 0i64;
        let mut collected = Vec::new();
        let mut pages = 0usize;
        let last_pull = loop {
            let (st, page) = send_http(
                addr,
                "GET",
                &format!("/api/v1/sync/pull?since={}&limit=2", cursor),
                &[("Authorization", &auth)],
                &[],
            );
            assert_eq!(st, 200);
            pages += 1;
            for ev in page["events"].as_array().unwrap() {
                collected.push(ev["id"].as_str().unwrap().to_string());
            }
            cursor = page["nextSeq"].as_i64().unwrap();
            let has_more = page["hasMore"].as_bool().unwrap();
            if !has_more {
                break page;
            }
        };
        assert_eq!(pages, 3);
        assert_eq!(collected, vec!["ev-1", "ev-2", "ev-3", "ev-4", "ev-5"]);

        // Verify CRDT/LWW merged progression
        let prog = &last_pull["progression"];
        assert_eq!(prog["checkins"].as_array().unwrap().len(), 2);
        assert_eq!(prog["checkins"][0]["claimedAt"], 1000); // earliest kept
        assert_eq!(prog["checkins"][1]["usedShield"], true);
        assert_eq!(prog["claimedRewards"].as_array().unwrap().len(), 2);
        assert_eq!(prog["unlockedItems"].as_array().unwrap().len(), 2);
        assert_eq!(prog["equippedItems"]["hand_material"]["itemId"], "aurora"); // 3000 > 1500
        assert_eq!(prog["equippedItems"]["desk_theme"]["itemId"], "graphite"); // 4300 > 1000
        assert_eq!(prog["streakShields"]["count"], 1);
        assert_eq!(prog["streakShields"]["updatedAt"], 4500);

        // Verify limit clamping (limit=0 -> 1)
        let (st, clamped) = send_http(
            addr,
            "GET",
            "/api/v1/sync/pull?since=0&limit=0",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(clamped["events"].as_array().unwrap().len(), 1);
        assert_eq!(clamped["hasMore"], true);

        // GET /api/v1/devices
        let (st, devs) = send_http(
            addr,
            "GET",
            "/api/v1/devices",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(devs["ok"], true);
        assert_eq!(devs["devices"].as_array().unwrap().len(), 2);

        // POST /api/v1/reset wipes events + progression and increments resetEpoch -> 1
        let (st, reset_body) = send_http(
            addr,
            "POST",
            "/api/v1/reset",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(reset_body["ok"], true);
        assert_eq!(reset_body["resetEpoch"], 1);

        // Stale push with resetEpoch=0 -> 409 epoch_mismatch
        let (st, conflict) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_a,
        );
        assert_eq!(st, 409);
        assert_eq!(conflict["ok"], false);
        assert_eq!(conflict["error"], "epoch_mismatch");
        assert_eq!(conflict["serverResetEpoch"], 1);

        // Pull after reset is completely empty
        let (st, after_reset) = send_http(
            addr,
            "GET",
            "/api/v1/sync/pull?since=0&limit=2000",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(after_reset["resetEpoch"], 1);
        assert_eq!(after_reset["events"].as_array().unwrap().len(), 0);
        assert_eq!(
            after_reset["progression"]["checkins"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            after_reset["progression"]["claimedRewards"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            after_reset["progression"]["unlockedItems"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            after_reset["progression"]["equippedItems"]
                .as_object()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(after_reset["progression"]["streakShields"]["count"], 0);
    }

    #[test]
    fn http_epoch_bump_high_limit_clamp_and_log_secret_isolation() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Push epoch 0 event
        let p0 = serde_json::to_vec(&json!({
            "deviceId": "dev-1",
            "deviceName": "PC-1",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 0,
            "events": [make_event("e-old", 0)]
        }))
        .unwrap();
        let (st, b0) = send_http(addr, "POST", "/api/v1/sync/push", &[("Authorization", &auth)], &p0);
        assert_eq!(st, 200);
        assert_eq!(b0["accepted"], 1);

        // Higher epoch push (epoch=3) bumps server reset_epoch and drops lower-epoch events
        let p3 = serde_json::to_vec(&json!({
            "deviceId": "dev-2",
            "deviceName": "PC-2",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 3,
            "events": [make_event("e-new", 3), make_event("e-stale", 2)]
        }))
        .unwrap();
        let (st, b3) = send_http(addr, "POST", "/api/v1/sync/push", &[("Authorization", &auth)], &p3);
        assert_eq!(st, 200);
        assert_eq!(b3["resetEpoch"], 3);
        assert_eq!(b3["accepted"], 1);

        // Pull with limit=99999 clamps cleanly and returns only epoch 3 event
        let (st, pulled) = send_http(
            addr,
            "GET",
            "/api/v1/sync/pull?since=0&limit=99999",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(pulled["resetEpoch"], 3);
        let evs = pulled["events"].as_array().unwrap();
        assert_eq!(evs.len(), 1);
        assert_eq!(evs[0]["id"], "e-new");
        assert_eq!(pulled["hasMore"], false);

        // Stale epoch=2 push returns 409 epoch_mismatch with serverResetEpoch=3
        let p2 = serde_json::to_vec(&json!({
            "deviceId": "dev-1",
            "resetEpoch": 2,
            "events": [make_event("e-late", 2)]
        }))
        .unwrap();
        let (st, conflict) = send_http(addr, "POST", "/api/v1/sync/push", &[("Authorization", &auth)], &p2);
        assert_eq!(st, 409);
        assert_eq!(conflict["error"], "epoch_mismatch");
        assert_eq!(conflict["serverResetEpoch"], 3);
        assert!(conflict["serverGrowthStartedAt"].as_i64().unwrap_or(0) > 0);

        // Verify rotating daily log file exists and NEVER contains the raw Bearer token
        let log_entries: Vec<_> = std::fs::read_dir(srv.temp_dir.join("logs"))
            .unwrap()
            .filter_map(|e| e.ok())
            .collect();
        assert!(!log_entries.is_empty());
        for entry in log_entries {
            let content = std::fs::read_to_string(entry.path()).unwrap();
            assert!(
                !content.contains(&srv.token),
                "raw Bearer token must never be written to rotating logs"
            );
        }
    }

    #[test]
    fn http_multi_device_passed_exams_and_key_effect_merge_and_reset() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Device A pushes silver+gold passedExams and key_effect="aqua_ripple"
        let push_a = serde_json::to_vec(&json!({
            "deviceId": "pc-work",
            "deviceName": "Work-PC",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 0,
            "events": [],
            "progression": {
                "equippedItems": {
                    "key_effect": { "itemId": "aqua_ripple", "updatedAt": 2000 }
                },
                "passedExams": [
                    {
                        "targetTierId": "silver",
                        "passedAt": 2000,
                        "bestCpm": 140.0,
                        "bestAccuracy": 0.91
                    },
                    {
                        "targetTierId": "gold",
                        "passedAt": 3000,
                        "bestCpm": 170.5,
                        "bestAccuracy": 0.94
                    }
                ]
            }
        }))
        .unwrap();
        let (st, _) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_a,
        );
        assert_eq!(st, 200);

        // Device B pushes earlier silver exam (higher accuracy, lower cpm), new platinum exam,
        // and newer key_effect="spark_firework"
        let push_b = serde_json::to_vec(&json!({
            "deviceId": "pc-home",
            "deviceName": "Home-PC",
            "platform": "windows",
            "appVersion": "0.6.0",
            "resetEpoch": 0,
            "events": [],
            "progression": {
                "equippedItems": {
                    "key_effect": { "itemId": "spark_firework", "updatedAt": 5000 }
                },
                "passedExams": [
                    {
                        "targetTierId": "silver",
                        "passedAt": 1000,
                        "bestCpm": 125.0,
                        "bestAccuracy": 0.96
                    },
                    {
                        "targetTierId": "platinum",
                        "passedAt": 6000,
                        "bestCpm": 205.0,
                        "bestAccuracy": 0.95
                    }
                ]
            }
        }))
        .unwrap();
        let (st, _) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &push_b,
        );
        assert_eq!(st, 200);

        // Pull and verify merged passedExams + equippedItems["key_effect"]
        let (st, pulled) = send_http(
            addr,
            "GET",
            "/api/v1/sync/pull?since=0&limit=100",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        let prog = &pulled["progression"];
        assert_eq!(
            prog["equippedItems"]["key_effect"]["itemId"],
            "spark_firework"
        );
        assert_eq!(prog["equippedItems"]["key_effect"]["updatedAt"], 5000);

        let exams = prog["passedExams"].as_array().unwrap();
        assert_eq!(exams.len(), 3);
        assert_eq!(exams[0]["targetTierId"], "silver");
        assert_eq!(exams[0]["passedAt"], 1000);
        assert_eq!(exams[0]["bestCpm"], 140.0);
        assert_eq!(exams[0]["bestAccuracy"], 0.96);
        assert_eq!(exams[1]["targetTierId"], "gold");
        assert_eq!(exams[2]["targetTierId"], "platinum");

        // Reset clears progression_rank_exams and progression_equipped
        let (st, reset) = send_http(
            addr,
            "POST",
            "/api/v1/reset",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(reset["resetEpoch"], 1);

        let (st, after_reset) = send_http(
            addr,
            "GET",
            "/api/v1/sync/pull?since=0&limit=100",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(
            after_reset["progression"]["passedExams"]
                .as_array()
                .unwrap()
                .len(),
            0
        );
        assert_eq!(
            after_reset["progression"]["equippedItems"]
                .as_object()
                .unwrap()
                .len(),
            0
        );
    }

    #[test]
    fn health_hides_counts_when_unauthenticated_and_auth_rate_limits_bruteforce() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Push 1 event so DB is non-empty
        let push = serde_json::to_vec(&json!({
            "deviceId": "dev-secret",
            "deviceName": "Private-PC",
            "resetEpoch": 0,
            "events": [make_event("e-priv", 0)]
        }))
        .unwrap();
        let (st, _) = send_http(addr, "POST", "/api/v1/sync/push", &[("Authorization", &auth)], &push);
        assert_eq!(st, 200);

        // Unauthenticated health must zero sensitive counts
        let (st, unauth_health) = send_http(addr, "GET", "/api/v1/health", &[], &[]);
        assert_eq!(st, 200);
        assert_eq!(unauth_health["authenticated"], false);
        assert_eq!(unauth_health["totalEvents"], 0);
        assert_eq!(unauth_health["devicesCount"], 0);
        assert_eq!(unauth_health["resetEpoch"], 0);

        // Authenticated health exposes real counts
        let (st, auth_health) = send_http(
            addr,
            "GET",
            "/api/v1/health",
            &[("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(auth_health["authenticated"], true);
        assert_eq!(auth_health["totalEvents"], 1);
        assert_eq!(auth_health["devicesCount"], 1);

        // Rapid failed auth attempts trigger 429
        let mut saw_429 = false;
        for _ in 0..25 {
            let (st, body) = send_http(
                addr,
                "GET",
                "/api/v1/devices",
                &[("Authorization", "Bearer bad-guess")],
                &[],
            );
            if st == 429 {
                assert_eq!(body["error"], "too_many_attempts");
                saw_429 = true;
                break;
            }
            assert_eq!(st, 401);
        }
        assert!(saw_429, "expected brute-force 401s to trigger 429 rate limit");
    }

    #[test]
    fn auth_rate_limiter_isolates_per_ip_without_blocking_other_clients() {
        let limiter = AuthRateLimiter::new();
        let ip_bad: IpAddr = "192.168.1.10".parse().unwrap();
        let ip_good: IpAddr = "192.168.1.20".parse().unwrap();

        let started = Instant::now();
        for _ in 0..AUTH_FAIL_LIMIT {
            let _ = limiter.record_failure(ip_bad);
        }
        // No blocking thread::sleep inside worker threads.
        assert!(started.elapsed() < Duration::from_millis(200));
        assert!(limiter.is_limited(ip_bad).is_some());
        assert_eq!(limiter.is_limited(ip_good), None);

        limiter.reset(ip_bad);
        assert_eq!(limiter.is_limited(ip_bad), None);
    }

    fn send_raw(addr: SocketAddr, raw: &[u8]) -> String {
        let mut stream = TcpStream::connect(addr).unwrap();
        stream
            .set_read_timeout(Some(Duration::from_secs(8)))
            .unwrap();
        stream.write_all(raw).unwrap();
        stream.flush().unwrap();
        let mut resp = Vec::new();
        let _ = stream.read_to_end(&mut resp);
        String::from_utf8_lossy(&resp).into_owned()
    }

    #[test]
    fn rejects_100gb_content_length_chunked_overflow_and_smuggling_headers() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // 100 GB Content-Length -> instant 413 with zero allocation or body draining.
        let started = Instant::now();
        let raw_100gb = format!(
            "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nAuthorization: {}\r\nContent-Length: 100000000000\r\nConnection: close\r\n\r\n",
            addr, auth
        );
        let resp = send_raw(addr, raw_100gb.as_bytes());
        assert!(started.elapsed() < Duration::from_secs(2));
        assert!(resp.starts_with("HTTP/1.1 413"), "got: {}", resp);
        assert!(resp.contains("payload_too_large"));
        assert!(resp.contains("Connection: close"));

        // Strict framing rejections -> 400 Bad Request
        for (label, bad_req) in [
            (
                "duplicate Content-Length",
                format!(
                    "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\n{{}}",
                    addr
                ),
            ),
            (
                "non-integer Content-Length",
                format!(
                    "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nContent-Length: +5\r\n\r\nhello",
                    addr
                ),
            ),
            (
                "CL + TE smuggling",
                format!(
                    "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nContent-Length: 5\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
                    addr
                ),
            ),
            (
                "unsupported TE",
                format!(
                    "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nTransfer-Encoding: gzip\r\n\r\n",
                    addr
                ),
            ),
        ] {
            let r = send_raw(addr, bad_req.as_bytes());
            assert!(r.starts_with("HTTP/1.1 400"), "{}: got {}", label, r);
            assert!(r.contains("Connection: close"), "{}: missing Connection: close", label);
        }

        // Valid chunked POST works cleanly.
        let chunk_payload = r#"{"deviceId":"chunk-dev","resetEpoch":0,"events":[]}"#;
        let chunk_req = format!(
            "POST /api/v1/sync/push HTTP/1.1\r\nHost: {}\r\nAuthorization: {}\r\nTransfer-Encoding: chunked\r\n\r\n{:x}\r\n{}\r\n0\r\n\r\n",
            addr,
            auth,
            chunk_payload.len(),
            chunk_payload
        );
        let chunk_resp = send_raw(addr, chunk_req.as_bytes());
        assert!(chunk_resp.starts_with("HTTP/1.1 200"), "got: {}", chunk_resp);

        // Oversized header -> 431
        let huge_hdr = format!(
            "GET /api/v1/health HTTP/1.1\r\nHost: {}\r\nX-Pad: {}\r\n\r\n",
            addr,
            "a".repeat(mini_http::MAX_HEADER_BYTES + 128)
        );
        let hdr_resp = send_raw(addr, huge_hdr.as_bytes());
        assert!(hdr_resp.starts_with("HTTP/1.1 431"), "got: {}", hdr_resp);

        // u64::MAX resetEpoch -> 400 invalid_reset_epoch
        let overflow_payload = serde_json::to_vec(&json!({
            "deviceId": "dev-ovf",
            "resetEpoch": u64::MAX,
            "events": []
        }))
        .unwrap();
        let (st, body) = send_http(
            addr,
            "POST",
            "/api/v1/sync/push",
            &[("Authorization", &auth)],
            &overflow_payload,
        );
        assert_eq!(st, 400);
        assert_eq!(body["error"], "invalid_reset_epoch");
    }

    #[test]
    fn rejects_empty_origin_and_duplicate_authorization_headers() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();
        let auth = auth_header(&srv.token);

        // Empty Origin header must still return 403 forbidden_origin.
        let (st, body) = send_http(addr, "GET", "/api/v1/health", &[("Origin", "")], &[]);
        assert_eq!(st, 403);
        assert_eq!(body["error"], "forbidden_origin");

        // Duplicate Authorization header (even with valid token included) must return 401 on protected routes.
        let (st, body) = send_http(
            addr,
            "GET",
            "/api/v1/devices",
            &[("Authorization", &auth), ("Authorization", "Bearer extra")],
            &[],
        );
        assert_eq!(st, 401);
        assert_eq!(body["error"], "unauthorized");

        // Duplicate valid Authorization headers also rejected.
        let (st, _) = send_http(
            addr,
            "GET",
            "/api/v1/devices",
            &[("Authorization", &auth), ("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 401);

        // On health, duplicate Authorization headers report authenticated=false.
        let (st, body) = send_http(
            addr,
            "GET",
            "/api/v1/health",
            &[("Authorization", &auth), ("Authorization", &auth)],
            &[],
        );
        assert_eq!(st, 200);
        assert_eq!(body["authenticated"], false);
    }

    #[test]
    fn slowloris_connections_timeout_without_wedging_workers() {
        let srv = spawn_test_server();
        let addr = srv.handle.addr();

        // Occupy all 4 workers with stalled incomplete HTTP requests.
        let mut stalled = Vec::new();
        for _ in 0..HTTP_WORKER_THREADS {
            let mut s = TcpStream::connect(addr).unwrap();
            s.write_all(b"GET /api/v1/health HTTP/1.1\r\nHost: 127.0.0.1\r\n")
                .unwrap();
            s.flush().unwrap();
            stalled.push(s);
        }

        // Queue a legitimate request on a background thread; once workers time out at ~5s, it succeeds.
        let started = Instant::now();
        let worker = thread::spawn(move || send_http(addr, "GET", "/api/v1/health", &[], &[]));
        let (st, body) = worker.join().unwrap();
        let elapsed = started.elapsed();
        assert_eq!(st, 200);
        assert_eq!(body["ok"], true);
        assert!(
            elapsed >= Duration::from_secs(4) && elapsed < Duration::from_secs(12),
            "expected timeout recovery around 5s, got {:?}",
            elapsed
        );
        drop(stalled);
    }

    #[test]
    fn auth_rate_limiter_eviction_prefers_non_limited_ips() {
        let limiter = AuthRateLimiter::new();
        let limited_ip = IpAddr::V4(Ipv4Addr::new(10, 0, 0, 1));
        for _ in 0..AUTH_FAIL_LIMIT {
            let _ = limiter.record_failure(limited_ip);
        }
        assert!(limiter.is_limited(limited_ip).is_some());

        // Fill table up to capacity with single-failure (non-limited) IPs and trigger eviction.
        for idx in 2..=(AUTH_MAX_TRACKED_IPS + 20) {
            let a = ((idx >> 8) & 0xff) as u8;
            let b = (idx & 0xff) as u8;
            let ip = IpAddr::V4(Ipv4Addr::new(10, 1, a, b));
            let _ = limiter.record_failure(ip);
        }

        // Actively rate-limited IP must NOT have been evicted by single-shot spam.
        assert!(
            limiter.is_limited(limited_ip).is_some(),
            "eviction must prefer non-limited IPs over actively limited IPs"
        );
    }
}
