use serde_json::{json, Value};
use std::fmt;
use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpListener, TcpStream};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub const HTTP_WORKER_THREADS: usize = 4;
pub const ACCEPT_QUEUE_CAPACITY: usize = 64;
pub const MAX_HEADER_BYTES: usize = 16 * 1024;
pub const MAX_HEADERS: usize = 64;
pub const SOCKET_IO_TIMEOUT: Duration = Duration::from_secs(5);
const BODY_TOTAL_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_CHUNK_LINE_BYTES: usize = 1024;
const MAX_TRAILER_BYTES: usize = 4 * 1024;
const MAX_TRAILER_LINES: usize = 32;
const INITIAL_BODY_CAP: usize = 64 * 1024;
const READ_SCRATCH_CAP: usize = 64 * 1024;
const BUSY_WRITE_TIMEOUT: Duration = Duration::from_millis(250);
const WAKE_CONNECT_TIMEOUT: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub name: String,
    pub value: String,
}

impl Header {
    pub fn is_name(&self, expected: &str) -> bool {
        self.name.eq_ignore_ascii_case(expected)
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Method {
    Get,
    Post,
    Put,
    Delete,
    Head,
    Options,
    Patch,
    Other(String),
}

impl Method {
    fn from_raw(raw: &str) -> Self {
        match raw {
            "GET" => Self::Get,
            "POST" => Self::Post,
            "PUT" => Self::Put,
            "DELETE" => Self::Delete,
            "HEAD" => Self::Head,
            "OPTIONS" => Self::Options,
            "PATCH" => Self::Patch,
            other => Self::Other(other.to_string()),
        }
    }

    pub fn as_str(&self) -> &str {
        match self {
            Self::Get => "GET",
            Self::Post => "POST",
            Self::Put => "PUT",
            Self::Delete => "DELETE",
            Self::Head => "HEAD",
            Self::Options => "OPTIONS",
            Self::Patch => "PATCH",
            Self::Other(s) => s.as_str(),
        }
    }
}

impl fmt::Display for Method {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(self.as_str())
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BodyFraming {
    None,
    ContentLength(u64),
    Chunked,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BodyReadError {
    TooLarge,
    Invalid(String),
    Timeout,
    Io,
}

pub struct HttpResponse {
    pub status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl HttpResponse {
    pub fn json(status: u16, body: &Value) -> Self {
        let payload =
            serde_json::to_vec(body).unwrap_or_else(|_| br#"{"ok":false}"#.to_vec());
        Self {
            status,
            headers: vec![
                (
                    "Content-Type".to_string(),
                    "application/json; charset=utf-8".to_string(),
                ),
                ("Cache-Control".to_string(), "no-store".to_string()),
            ],
            body: payload,
        }
    }

    pub fn with_header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        let name_s = name.into();
        let value_s = value.into();
        if !name_s.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
            && !value_s.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
        {
            self.headers.push((name_s, value_s));
        }
        self
    }
}

pub struct HttpRequest {
    method: Method,
    target: String,
    headers: Vec<Header>,
    remote_addr: Option<SocketAddr>,
    framing: BodyFraming,
    expect_continue: bool,
    body_consumed: bool,
    reader: BufReader<TcpStream>,
}

impl HttpRequest {
    pub fn method(&self) -> &Method {
        &self.method
    }

    pub fn url(&self) -> &str {
        &self.target
    }

    pub fn headers(&self) -> &[Header] {
        &self.headers
    }

    pub fn remote_addr(&self) -> Option<SocketAddr> {
        self.remote_addr
    }

    pub fn content_length(&self) -> Option<u64> {
        match self.framing {
            BodyFraming::ContentLength(n) => Some(n),
            _ => None,
        }
    }

    /// Reads the request body up to `max_bytes`.
    /// Rejects oversized `Content-Length` or chunked payloads immediately without draining or allocating.
    pub fn read_body(&mut self, max_bytes: usize) -> Result<Vec<u8>, BodyReadError> {
        if self.body_consumed {
            return Ok(Vec::new());
        }
        self.body_consumed = true;

        match self.framing {
            BodyFraming::None => Ok(Vec::new()),
            BodyFraming::ContentLength(len) => {
                if len > max_bytes as u64 {
                    return Err(BodyReadError::TooLarge);
                }
                if len == 0 {
                    return Ok(Vec::new());
                }
                if self.expect_continue {
                    self.send_continue()?;
                }
                self.read_fixed_body(len as usize)
            }
            BodyFraming::Chunked => {
                if self.expect_continue {
                    self.send_continue()?;
                }
                self.read_chunked_body(max_bytes)
            }
        }
    }

    fn send_continue(&mut self) -> Result<(), BodyReadError> {
        let stream = self.reader.get_mut();
        let _ = stream.set_write_timeout(Some(SOCKET_IO_TIMEOUT));
        stream
            .write_all(b"HTTP/1.1 100 Continue\r\n\r\n")
            .and_then(|_| stream.flush())
            .map_err(map_io_err)
    }

    fn read_fixed_body(&mut self, expected_len: usize) -> Result<Vec<u8>, BodyReadError> {
        let deadline = Instant::now() + BODY_TOTAL_TIMEOUT;
        let mut body = Vec::with_capacity(expected_len.min(INITIAL_BODY_CAP));
        let mut scratch = [0u8; 16 * 1024];

        while body.len() < expected_len {
            set_remaining_read_timeout(self.reader.get_ref(), deadline)?;
            let want = (expected_len - body.len()).min(scratch.len());
            match self.reader.read(&mut scratch[..want]) {
                Ok(0) => return Err(BodyReadError::Invalid("unexpected EOF".to_string())),
                Ok(n) => body.extend_from_slice(&scratch[..n]),
                Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                Err(err) => return Err(map_io_err(err)),
            }
        }
        Ok(body)
    }

    fn read_chunked_body(&mut self, max_bytes: usize) -> Result<Vec<u8>, BodyReadError> {
        let deadline = Instant::now() + BODY_TOTAL_TIMEOUT;
        let mut body = Vec::new();
        let mut scratch = [0u8; READ_SCRATCH_CAP];

        loop {
            let line = read_crlf_line(&mut self.reader, MAX_CHUNK_LINE_BYTES, deadline)?;
            let size_part = match line.split_once(';') {
                Some((size, ext)) => {
                    if ext.bytes().any(is_disallowed_ctl) {
                        return Err(BodyReadError::Invalid(
                            "invalid chunk extension".to_string(),
                        ));
                    }
                    size
                }
                None => line.as_str(),
            };
            if size_part.is_empty() || !size_part.bytes().all(|b| b.is_ascii_hexdigit()) {
                return Err(BodyReadError::Invalid("invalid chunk size".to_string()));
            }
            let chunk_size = usize::from_str_radix(size_part, 16)
                .map_err(|_| BodyReadError::Invalid("chunk size overflow".to_string()))?;

            if chunk_size == 0 {
                let mut trailer_bytes = 0usize;
                let mut trailer_lines = 0usize;
                loop {
                    let remaining = MAX_TRAILER_BYTES.saturating_sub(trailer_bytes);
                    if remaining == 0 {
                        return Err(BodyReadError::Invalid("trailers too large".to_string()));
                    }
                    let trailer = read_crlf_line(&mut self.reader, remaining, deadline)?;
                    if trailer.is_empty() {
                        break;
                    }
                    trailer_lines += 1;
                    trailer_bytes = trailer_bytes.saturating_add(trailer.len() + 2);
                    if trailer_lines > MAX_TRAILER_LINES || trailer_bytes > MAX_TRAILER_BYTES {
                        return Err(BodyReadError::Invalid("trailers too large".to_string()));
                    }
                }
                return Ok(body);
            }

            let new_total = body.len().checked_add(chunk_size);
            if new_total.is_none_or(|t| t > max_bytes) {
                return Err(BodyReadError::TooLarge);
            }

            let mut remaining = chunk_size;
            while remaining > 0 {
                set_remaining_read_timeout(self.reader.get_ref(), deadline)?;
                let want = remaining.min(scratch.len());
                match self.reader.read(&mut scratch[..want]) {
                    Ok(0) => {
                        return Err(BodyReadError::Invalid(
                            "unexpected EOF in chunk".to_string(),
                        ))
                    }
                    Ok(n) => {
                        body.extend_from_slice(&scratch[..n]);
                        remaining -= n;
                    }
                    Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                    Err(err) => return Err(map_io_err(err)),
                }
            }

            let mut crlf = [0u8; 2];
            read_exact_with_deadline(&mut self.reader, &mut crlf, deadline)?;
            if crlf != *b"\r\n" {
                return Err(BodyReadError::Invalid("missing chunk CRLF".to_string()));
            }
        }
    }

    pub fn respond(mut self, resp: HttpResponse) {
        let _ = write_response(self.reader.get_mut(), &resp);
        let _ = self.reader.get_ref().shutdown(Shutdown::Write);
    }
}

pub struct ServerHandle {
    addr: SocketAddr,
    stop: Arc<AtomicBool>,
    accept_thread: Mutex<Option<JoinHandle<()>>>,
    workers: Mutex<Vec<JoinHandle<()>>>,
}

impl ServerHandle {
    pub fn addr(&self) -> SocketAddr {
        self.addr
    }

    pub fn signal_stop(&self) {
        if !self.stop.swap(true, Ordering::SeqCst) {
            let wake_addr = wake_socket_addr(self.addr);
            let _ = TcpStream::connect_timeout(&wake_addr, WAKE_CONNECT_TIMEOUT);
        }
    }

    pub fn stop(&self) {
        self.signal_stop();
        self.wait();
    }

    pub fn wait(&self) {
        if let Some(accept_handle) = self
            .accept_thread
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            let _ = accept_handle.join();
        }
        let handles: Vec<JoinHandle<()>> = {
            let mut guard = self.workers.lock().unwrap_or_else(|e| e.into_inner());
            std::mem::take(&mut *guard)
        };
        for handle in handles {
            let _ = handle.join();
        }
    }
}

impl Drop for ServerHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

pub fn spawn_http_server<F>(
    bind_addr: &str,
    worker_threads: usize,
    handler: F,
) -> Result<ServerHandle, String>
where
    F: Fn(HttpRequest) + Send + Sync + 'static,
{
    let listener = TcpListener::bind(bind_addr)
        .map_err(|e| format!("failed to bind HTTP server on {}: {}", bind_addr, e))?;
    let addr = listener
        .local_addr()
        .map_err(|e| format!("failed to read local socket address: {}", e))?;

    let stop = Arc::new(AtomicBool::new(false));
    let handler = Arc::new(handler);
    let (tx, rx) = mpsc::sync_channel::<TcpStream>(ACCEPT_QUEUE_CAPACITY);
    let rx = Arc::new(Mutex::new(rx));

    let num_workers = worker_threads.max(1);
    let mut workers = Vec::with_capacity(num_workers);
    for worker_idx in 0..num_workers {
        let rx_bg = Arc::clone(&rx);
        let stop_bg = Arc::clone(&stop);
        let handler_bg = Arc::clone(&handler);
        let handle = thread::Builder::new()
            .name(format!("sync-http-{}", worker_idx))
            .spawn(move || loop {
                if stop_bg.load(Ordering::SeqCst) {
                    break;
                }
                let stream = {
                    let guard = rx_bg.lock().unwrap_or_else(|e| e.into_inner());
                    guard.recv()
                };
                let stream = match stream {
                    Ok(s) => s,
                    Err(_) => break,
                };
                if stop_bg.load(Ordering::SeqCst) {
                    break;
                }
                serve_connection(stream, handler_bg.as_ref());
            })
            .map_err(|e| format!("failed to spawn HTTP worker {}: {}", worker_idx, e))?;
        workers.push(handle);
    }

    let stop_accept = Arc::clone(&stop);
    let accept_thread = thread::Builder::new()
        .name("sync-http-accept".to_string())
        .spawn(move || {
            for incoming in listener.incoming() {
                if stop_accept.load(Ordering::SeqCst) {
                    break;
                }
                let stream = match incoming {
                    Ok(s) => s,
                    Err(_) => {
                        if stop_accept.load(Ordering::SeqCst) {
                            break;
                        }
                        thread::sleep(Duration::from_millis(10));
                        continue;
                    }
                };
                if stop_accept.load(Ordering::SeqCst) {
                    break;
                }
                let _ = stream.set_read_timeout(Some(SOCKET_IO_TIMEOUT));
                let _ = stream.set_write_timeout(Some(SOCKET_IO_TIMEOUT));
                let _ = stream.set_nodelay(true);

                match tx.try_send(stream) {
                    Ok(()) => {}
                    Err(TrySendError::Full(mut full_stream)) => {
                        let _ = full_stream.set_write_timeout(Some(BUSY_WRITE_TIMEOUT));
                        let resp = HttpResponse::json(
                            503,
                            &json!({ "ok": false, "error": "server_busy" }),
                        )
                        .with_header("Retry-After", "1");
                        let _ = write_response(&mut full_stream, &resp);
                        let _ = full_stream.shutdown(Shutdown::Write);
                    }
                    Err(TrySendError::Disconnected(_)) => break,
                }
            }
            drop(tx);
        })
        .map_err(|e| format!("failed to spawn HTTP accept thread: {}", e))?;

    Ok(ServerHandle {
        addr,
        stop,
        accept_thread: Mutex::new(Some(accept_thread)),
        workers: Mutex::new(workers),
    })
}

fn wake_socket_addr(addr: SocketAddr) -> SocketAddr {
    let ip = match addr.ip() {
        IpAddr::V4(v4) if v4.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(v6) if v6.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
        other => other,
    };
    SocketAddr::new(ip, addr.port())
}

fn serve_connection<F>(stream: TcpStream, handler: &F)
where
    F: Fn(HttpRequest),
{
    let remote_addr = stream.peer_addr().ok();
    let _ = stream.set_read_timeout(Some(SOCKET_IO_TIMEOUT));
    let _ = stream.set_write_timeout(Some(SOCKET_IO_TIMEOUT));

    let mut reader = BufReader::with_capacity(8 * 1024, stream);
    let deadline = Instant::now() + SOCKET_IO_TIMEOUT;
    let header_bytes = match read_header_block(&mut reader, deadline) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => {
            let _ = reader.get_ref().shutdown(Shutdown::Both);
            return;
        }
        Err((status, error_code)) => {
            let resp = HttpResponse::json(status, &json!({ "ok": false, "error": error_code }));
            let _ = write_response(reader.get_mut(), &resp);
            let _ = reader.get_ref().shutdown(Shutdown::Write);
            return;
        }
    };

    // Restore standard per-read timeout for subsequent body reads.
    let _ = reader.get_ref().set_read_timeout(Some(SOCKET_IO_TIMEOUT));

    let parsed = match parse_header_block(&header_bytes) {
        Ok(head) => head,
        Err((status, error_code)) => {
            let resp = HttpResponse::json(status, &json!({ "ok": false, "error": error_code }));
            let _ = write_response(reader.get_mut(), &resp);
            let _ = reader.get_ref().shutdown(Shutdown::Write);
            return;
        }
    };

    handler(HttpRequest {
        method: parsed.method,
        target: parsed.target,
        headers: parsed.headers,
        remote_addr,
        framing: parsed.framing,
        expect_continue: parsed.expect_continue,
        body_consumed: false,
        reader,
    });
}

fn read_header_block(
    reader: &mut BufReader<TcpStream>,
    deadline: Instant,
) -> Result<Option<Vec<u8>>, (u16, &'static str)> {
    let mut header_buf = Vec::with_capacity(512);
    loop {
        if set_remaining_read_timeout(reader.get_ref(), deadline).is_err() {
            return Err((408, "request_timeout"));
        }
        let chunk = match reader.fill_buf() {
            Ok([]) => {
                if header_buf.is_empty() {
                    return Ok(None);
                }
                return Err((400, "incomplete_headers"));
            }
            Ok(bytes) => bytes,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) if is_timeout_error(&err) => return Err((408, "request_timeout")),
            Err(_) => return Err((400, "bad_request")),
        };

        let prev_len = header_buf.len();
        let remaining_cap = (MAX_HEADER_BYTES + 4).saturating_sub(prev_len);
        let take = chunk.len().min(remaining_cap);
        header_buf.extend_from_slice(&chunk[..take]);

        let scan_start = prev_len.saturating_sub(3);
        if let Some(rel) = find_header_end(&header_buf[scan_start..]) {
            let end_pos = scan_start + rel;
            if end_pos > MAX_HEADER_BYTES {
                return Err((431, "header_too_large"));
            }
            let consumed_from_chunk = (end_pos + 4).saturating_sub(prev_len);
            reader.consume(consumed_from_chunk);
            header_buf.truncate(end_pos);
            return Ok(Some(header_buf));
        }

        reader.consume(take);
        if header_buf.len() >= MAX_HEADER_BYTES + 4 {
            return Err((431, "header_too_large"));
        }
    }
}

fn find_header_end(buf: &[u8]) -> Option<usize> {
    buf.windows(4).position(|w| w == b"\r\n\r\n")
}

struct ParsedRequestHead {
    method: Method,
    target: String,
    headers: Vec<Header>,
    framing: BodyFraming,
    expect_continue: bool,
}

fn parse_header_block(raw: &[u8]) -> Result<ParsedRequestHead, (u16, &'static str)> {
    let text = std::str::from_utf8(raw).map_err(|_| (400, "invalid_header_encoding"))?;
    let mut lines = text.split("\r\n");

    let request_line = lines.next().ok_or((400, "empty_request"))?;
    if request_line.is_empty() || request_line.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0) {
        return Err((400, "invalid_request_line"));
    }
    let mut parts = request_line.split(' ');
    let method_raw = parts.next().ok_or((400, "invalid_request_line"))?;
    let target = parts.next().ok_or((400, "invalid_request_line"))?;
    let version = parts.next().ok_or((400, "invalid_request_line"))?;
    if parts.next().is_some() {
        return Err((400, "invalid_request_line"));
    }
    if method_raw.is_empty() || !method_raw.bytes().all(is_tchar) {
        return Err((400, "invalid_method"));
    }
    if !target.starts_with('/') || target.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return Err((400, "invalid_target"));
    }
    if version != "HTTP/1.1" && version != "HTTP/1.0" {
        return Err((505, "http_version_not_supported"));
    }

    let mut headers = Vec::new();
    let mut content_length: Option<u64> = None;
    let mut transfer_encoding_seen = false;
    let mut expect_continue = false;

    for line in lines {
        if headers.len() >= MAX_HEADERS {
            return Err((431, "too_many_headers"));
        }
        if line.is_empty()
            || line.starts_with(' ')
            || line.starts_with('\t')
            || line.bytes().any(|b| b == b'\r' || b == b'\n' || b == 0)
        {
            return Err((400, "invalid_header"));
        }
        let Some((name, raw_val)) = line.split_once(':') else {
            return Err((400, "invalid_header"));
        };
        if name.is_empty() || !name.bytes().all(is_tchar) {
            return Err((400, "invalid_header_name"));
        }
        let value = raw_val.trim_matches(|c| c == ' ' || c == '\t');
        if value.bytes().any(is_disallowed_ctl) {
            return Err((400, "invalid_header_value"));
        }

        if name.eq_ignore_ascii_case("Content-Length") {
            if content_length.is_some() {
                return Err((400, "duplicate_content_length"));
            }
            if value.is_empty() || !value.bytes().all(|b| b.is_ascii_digit()) {
                return Err((400, "invalid_content_length"));
            }
            let parsed_len = value
                .parse::<u64>()
                .map_err(|_| (400, "invalid_content_length"))?;
            content_length = Some(parsed_len);
        } else if name.eq_ignore_ascii_case("Transfer-Encoding") {
            if transfer_encoding_seen {
                return Err((400, "unsupported_transfer_encoding"));
            }
            if !value.eq_ignore_ascii_case("chunked") {
                return Err((400, "unsupported_transfer_encoding"));
            }
            transfer_encoding_seen = true;
        } else if name.eq_ignore_ascii_case("Expect") && value.eq_ignore_ascii_case("100-continue")
        {
            expect_continue = true;
        }

        headers.push(Header {
            name: name.to_string(),
            value: value.to_string(),
        });
    }

    if content_length.is_some() && transfer_encoding_seen {
        return Err((400, "ambiguous_framing"));
    }

    let framing = if transfer_encoding_seen {
        BodyFraming::Chunked
    } else if let Some(len) = content_length {
        BodyFraming::ContentLength(len)
    } else {
        BodyFraming::None
    };

    Ok(ParsedRequestHead {
        method: Method::from_raw(method_raw),
        target: target.to_string(),
        headers,
        framing,
        expect_continue,
    })
}

fn read_crlf_line(
    reader: &mut BufReader<TcpStream>,
    max_len: usize,
    deadline: Instant,
) -> Result<String, BodyReadError> {
    let mut buf = Vec::with_capacity(64.min(max_len.saturating_add(2)));
    loop {
        set_remaining_read_timeout(reader.get_ref(), deadline)?;
        let chunk = match reader.fill_buf() {
            Ok(bytes) => bytes,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(map_io_err(err)),
        };
        if chunk.is_empty() {
            return Err(BodyReadError::Invalid("unexpected EOF".to_string()));
        }
        if let Some(pos) = chunk.iter().position(|&b| b == b'\n') {
            if pos == 0 {
                let Some(last) = buf.last().copied() else {
                    return Err(BodyReadError::Invalid("bare LF".to_string()));
                };
                if last != b'\r' {
                    return Err(BodyReadError::Invalid("bare LF".to_string()));
                }
                buf.pop();
                reader.consume(1);
            } else {
                let take = pos + 1;
                if buf.len().saturating_add(pos) > max_len.saturating_add(1) {
                    return Err(BodyReadError::Invalid("line too long".to_string()));
                }
                buf.extend_from_slice(&chunk[..pos]);
                reader.consume(take);
                if buf.last().copied() != Some(b'\r') {
                    return Err(BodyReadError::Invalid("bare LF".to_string()));
                }
                buf.pop();
            }
            if buf.len() > max_len {
                return Err(BodyReadError::Invalid("line too long".to_string()));
            }
            return String::from_utf8(buf)
                .map_err(|_| BodyReadError::Invalid("invalid UTF-8 in line".to_string()));
        }

        if buf.len().saturating_add(chunk.len()) > max_len.saturating_add(1) {
            return Err(BodyReadError::Invalid("line too long".to_string()));
        }
        let len = chunk.len();
        buf.extend_from_slice(chunk);
        reader.consume(len);
    }
}

fn read_exact_with_deadline(
    reader: &mut BufReader<TcpStream>,
    dst: &mut [u8],
    deadline: Instant,
) -> Result<(), BodyReadError> {
    let mut filled = 0usize;
    while filled < dst.len() {
        set_remaining_read_timeout(reader.get_ref(), deadline)?;
        match reader.read(&mut dst[filled..]) {
            Ok(0) => return Err(BodyReadError::Invalid("unexpected EOF".to_string())),
            Ok(n) => filled += n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(map_io_err(err)),
        }
    }
    Ok(())
}

fn set_remaining_read_timeout(stream: &TcpStream, deadline: Instant) -> Result<(), BodyReadError> {
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return Err(BodyReadError::Timeout);
    }
    let capped = remaining.min(SOCKET_IO_TIMEOUT);
    stream
        .set_read_timeout(Some(capped))
        .map_err(|_| BodyReadError::Io)
}

fn is_timeout_error(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
    )
}

fn map_io_err(err: io::Error) -> BodyReadError {
    if is_timeout_error(&err) {
        BodyReadError::Timeout
    } else {
        BodyReadError::Io
    }
}

fn is_tchar(b: u8) -> bool {
    b.is_ascii_alphanumeric()
        || matches!(
            b,
            b'!' | b'#'
                | b'$'
                | b'%'
                | b'&'
                | b'\''
                | b'*'
                | b'+'
                | b'-'
                | b'.'
                | b'^'
                | b'_'
                | b'`'
                | b'|'
                | b'~'
        )
}

fn is_disallowed_ctl(b: u8) -> bool {
    (b < 0x20 && b != b'\t') || b == 0x7f
}

fn write_response(stream: &mut TcpStream, resp: &HttpResponse) -> io::Result<()> {
    let reason = reason_phrase(resp.status);
    let mut head = String::with_capacity(256);
    head.push_str("HTTP/1.1 ");
    head.push_str(&resp.status.to_string());
    head.push(' ');
    head.push_str(reason);
    head.push_str("\r\nContent-Length: ");
    head.push_str(&resp.body.len().to_string());
    head.push_str("\r\nConnection: close\r\n");
    for (k, v) in &resp.headers {
        if k.eq_ignore_ascii_case("Content-Length")
            || k.eq_ignore_ascii_case("Connection")
            || k.eq_ignore_ascii_case("Transfer-Encoding")
        {
            continue;
        }
        head.push_str(k);
        head.push_str(": ");
        head.push_str(v);
        head.push_str("\r\n");
    }
    head.push_str("\r\n");

    stream.write_all(head.as_bytes())?;
    if !resp.body.is_empty() {
        stream.write_all(&resp.body)?;
    }
    stream.flush()
}

fn reason_phrase(status: u16) -> &'static str {
    match status {
        200 => "OK",
        201 => "Created",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        405 => "Method Not Allowed",
        408 => "Request Timeout",
        409 => "Conflict",
        413 => "Payload Too Large",
        429 => "Too Many Requests",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        505 => "HTTP Version Not Supported",
        _ => "Unknown",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reason_phrases_include_conflict_and_common_statuses() {
        assert_eq!(reason_phrase(200), "OK");
        assert_eq!(reason_phrase(408), "Request Timeout");
        assert_eq!(reason_phrase(409), "Conflict");
        assert_eq!(reason_phrase(413), "Payload Too Large");
        assert_eq!(reason_phrase(429), "Too Many Requests");
        assert_eq!(reason_phrase(431), "Request Header Fields Too Large");
        assert_eq!(reason_phrase(503), "Service Unavailable");
    }
}
