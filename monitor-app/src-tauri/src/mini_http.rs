use std::io::{self, BufRead, BufReader, Read, Write};
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, Shutdown, SocketAddr, TcpListener, TcpStream, ToSocketAddrs};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Receiver, SyncSender, TrySendError};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

pub const DEFAULT_READ_TIMEOUT: Duration = Duration::from_secs(5);
pub const DEFAULT_WRITE_TIMEOUT: Duration = Duration::from_secs(5);
pub const MAX_HEADER_BYTES: usize = 16 * 1024;
pub const MAX_HEADERS: usize = 64;
pub const DEFAULT_WORKER_COUNT: usize = 4;
pub const DEFAULT_QUEUE_BOUND: usize = 64;

const MAX_BODY_TOTAL_TIMEOUT: Duration = Duration::from_secs(60);
const MAX_CHUNK_LINE_BYTES: usize = 1024;
const MAX_TRAILER_BYTES: usize = 4 * 1024;
const BODY_READ_CHUNK_BYTES: usize = 8 * 1024;
const BUSY_WRITE_TIMEOUT: Duration = Duration::from_millis(500);
const WAKE_CONNECT_TIMEOUT: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Header {
    pub name: String,
    pub value: String,
}

impl Header {
    pub fn eq_name(&self, expected: &str) -> bool {
        self.name.eq_ignore_ascii_case(expected)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum BodyError {
    TooLarge,
    BadRequest,
    Timeout,
    Io,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum BodyFraming {
    None,
    ContentLength(u64),
    TooLarge,
    Chunked,
}

pub struct Request {
    method: String,
    url: String,
    headers: Vec<Header>,
    reader: BufReader<TcpStream>,
    framing: BodyFraming,
    expect_continue: bool,
    max_body_bytes: usize,
    read_timeout: Duration,
    write_timeout: Duration,
    body_consumed: bool,
}

impl Request {
    pub fn method(&self) -> &str {
        &self.method
    }

    pub fn url(&self) -> &str {
        &self.url
    }

    pub fn headers(&self) -> &[Header] {
        &self.headers
    }

    pub fn content_length(&self) -> Option<u64> {
        match self.framing {
            BodyFraming::ContentLength(len) => Some(len),
            _ => None,
        }
    }

    fn send_continue(&mut self) -> Result<(), BodyError> {
        let stream = self.reader.get_mut();
        let _ = stream.set_write_timeout(Some(self.write_timeout));
        stream
            .write_all(b"HTTP/1.1 100 Continue\r\n\r\n")
            .and_then(|_| stream.flush())
            .map_err(map_body_io_err)
    }

    pub fn read_body(&mut self) -> Result<Vec<u8>, BodyError> {
        if self.body_consumed {
            return Ok(Vec::new());
        }
        self.body_consumed = true;
        let deadline = Instant::now() + body_total_timeout(self.read_timeout);
        match self.framing {
            BodyFraming::None => Ok(Vec::new()),
            BodyFraming::TooLarge => Err(BodyError::TooLarge),
            BodyFraming::ContentLength(len) => {
                if len > self.max_body_bytes as u64 {
                    return Err(BodyError::TooLarge);
                }
                if len == 0 {
                    return Ok(Vec::new());
                }
                if self.expect_continue {
                    self.send_continue()?;
                }
                read_fixed_body(&mut self.reader, len, deadline, self.read_timeout)
            }
            BodyFraming::Chunked => {
                if self.expect_continue {
                    self.send_continue()?;
                }
                read_chunked_body(
                    &mut self.reader,
                    self.max_body_bytes,
                    deadline,
                    self.read_timeout,
                )
            }
        }
    }

    pub fn read_body_string(&mut self) -> Result<String, BodyError> {
        let bytes = self.read_body()?;
        String::from_utf8(bytes).map_err(|_| BodyError::BadRequest)
    }

    fn into_stream(self) -> TcpStream {
        self.reader.into_inner()
    }
}

#[derive(Debug, Clone)]
pub struct Response {
    status: u16,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

impl Response {
    pub fn new(status: u16, body: Vec<u8>) -> Self {
        Self {
            status,
            headers: Vec::new(),
            body,
        }
    }

    pub fn text(status: u16, body: impl Into<String>) -> Self {
        Self::new(status, body.into().into_bytes())
    }

    pub fn json(status: u16, body: impl Into<String>) -> Self {
        Self::text(status, body).with_header("Content-Type", "application/json")
    }

    pub fn with_header(mut self, name: impl Into<String>, value: impl Into<String>) -> Self {
        let name = name.into();
        let value = value.into();
        if !name.contains(['\r', '\n']) && !value.contains(['\r', '\n']) {
            self.headers.push((name, value));
        }
        self
    }
}

fn reason_phrase(status: u16) -> &'static str {
    match status {
        200 => "OK",
        400 => "Bad Request",
        401 => "Unauthorized",
        403 => "Forbidden",
        404 => "Not Found",
        408 => "Request Timeout",
        409 => "Conflict",
        413 => "Payload Too Large",
        431 => "Request Header Fields Too Large",
        500 => "Internal Server Error",
        503 => "Service Unavailable",
        _ => "Status",
    }
}

fn write_response(stream: &mut TcpStream, resp: &Response) {
    let mut head = format!(
        "HTTP/1.1 {} {}\r\nContent-Length: {}\r\nConnection: close\r\n",
        resp.status,
        reason_phrase(resp.status),
        resp.body.len()
    );
    for (name, value) in &resp.headers {
        if !name.eq_ignore_ascii_case("Content-Length")
            && !name.eq_ignore_ascii_case("Connection")
            && !name.eq_ignore_ascii_case("Transfer-Encoding")
        {
            head.push_str(name);
            head.push_str(": ");
            head.push_str(value);
            head.push_str("\r\n");
        }
    }
    head.push_str("\r\n");

    let _ = stream.write_all(head.as_bytes());
    if !resp.body.is_empty() {
        let _ = stream.write_all(&resp.body);
    }
    let _ = stream.flush();
    let _ = stream.shutdown(Shutdown::Write);
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineStatus {
    Complete,
    Eof,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum LineError {
    TooLarge,
    BadRequest,
    Timeout,
    Io,
}

fn is_timeout_error(err: &io::Error) -> bool {
    matches!(
        err.kind(),
        io::ErrorKind::TimedOut | io::ErrorKind::WouldBlock
    )
}

fn map_body_io_err(err: io::Error) -> BodyError {
    if is_timeout_error(&err) {
        BodyError::Timeout
    } else {
        BodyError::Io
    }
}

fn body_total_timeout(read_timeout: Duration) -> Duration {
    read_timeout
        .saturating_mul(12)
        .min(MAX_BODY_TOTAL_TIMEOUT)
        .max(read_timeout)
}

fn set_remaining_read_timeout(
    stream: &TcpStream,
    deadline: Instant,
    per_read_cap: Duration,
) -> Result<(), BodyError> {
    let remaining = deadline.saturating_duration_since(Instant::now());
    if remaining.is_zero() {
        return Err(BodyError::Timeout);
    }
    let capped = remaining.min(per_read_cap);
    stream
        .set_read_timeout(Some(capped))
        .map_err(|_| BodyError::Io)
}

fn read_line_bounded(
    reader: &mut BufReader<TcpStream>,
    remaining: &mut usize,
    out: &mut Vec<u8>,
    deadline: Instant,
    per_read_cap: Duration,
) -> Result<LineStatus, LineError> {
    out.clear();
    loop {
        if let Err(err) = set_remaining_read_timeout(reader.get_ref(), deadline, per_read_cap) {
            return Err(match err {
                BodyError::Timeout => LineError::Timeout,
                _ => LineError::Io,
            });
        }
        let avail = match reader.fill_buf() {
            Ok(buf) => buf,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) if is_timeout_error(&err) => return Err(LineError::Timeout),
            Err(_) => return Err(LineError::Io),
        };
        if avail.is_empty() {
            return if out.is_empty() {
                Ok(LineStatus::Eof)
            } else {
                Err(LineError::BadRequest)
            };
        }
        if let Some(nl_pos) = avail.iter().position(|&b| b == b'\n') {
            let take = nl_pos + 1;
            if take > *remaining {
                return Err(LineError::TooLarge);
            }
            out.extend_from_slice(&avail[..nl_pos]);
            reader.consume(take);
            *remaining -= take;
            if out.ends_with(b"\r") {
                out.pop();
            }
            if out.contains(&b'\r') {
                return Err(LineError::BadRequest);
            }
            return Ok(LineStatus::Complete);
        }
        let len = avail.len();
        if len > *remaining {
            return Err(LineError::TooLarge);
        }
        out.extend_from_slice(avail);
        reader.consume(len);
        *remaining -= len;
    }
}

fn is_token_byte(b: u8) -> bool {
    matches!(
        b,
        b'!' | b'#' | b'$' | b'%' | b'&' | b'\'' | b'*' | b'+' | b'-' | b'.' | b'^' | b'_' | b'`'
            | b'|' | b'~' | b'0'..=b'9' | b'A'..=b'Z' | b'a'..=b'z'
    )
}

fn is_valid_token(s: &[u8]) -> bool {
    !s.is_empty() && s.iter().copied().all(is_token_byte)
}

fn validate_header_value(bytes: &[u8]) -> Option<&str> {
    if bytes.iter().any(|&b| (b < 0x20 && b != b'\t') || b == 0x7f) {
        return None;
    }
    let s = std::str::from_utf8(bytes).ok()?;
    Some(s.trim_matches(|c| c == ' ' || c == '\t'))
}

fn parse_request_line(line: &[u8]) -> Option<(String, String)> {
    let text = std::str::from_utf8(line).ok()?;
    let mut parts = text.split(' ');
    let method = parts.next()?;
    let target = parts.next()?;
    let version = parts.next()?;
    if parts.next().is_some() {
        return None;
    }
    if !is_valid_token(method.as_bytes()) {
        return None;
    }
    if target.is_empty() || target.bytes().any(|b| b <= 0x20 || b == 0x7f) {
        return None;
    }
    if version != "HTTP/1.1" && version != "HTTP/1.0" {
        return None;
    }
    Some((method.to_string(), target.to_string()))
}

fn validate_framing(headers: &[Header]) -> Result<(BodyFraming, bool), (u16, &'static str)> {
    let mut content_length: Option<Result<u64, ()>> = None;
    let mut is_chunked = false;
    let mut expect_continue = false;

    for h in headers {
        if h.eq_name("Content-Length") {
            if content_length.is_some() {
                return Err((400, "duplicate content-length"));
            }
            let raw = h.value.trim_matches(|c| c == ' ' || c == '\t');
            if raw.is_empty() || !raw.bytes().all(|b| b.is_ascii_digit()) {
                return Err((400, "invalid content-length"));
            }
            content_length = Some(raw.parse::<u64>().map_err(|_| ()));
        } else if h.eq_name("Transfer-Encoding") {
            if is_chunked {
                return Err((400, "duplicate transfer-encoding"));
            }
            let raw = h.value.trim_matches(|c| c == ' ' || c == '\t');
            if !raw.eq_ignore_ascii_case("chunked") {
                return Err((400, "unsupported transfer-encoding"));
            }
            is_chunked = true;
        } else if h.eq_name("Expect") && h.value.eq_ignore_ascii_case("100-continue") {
            expect_continue = true;
        }
    }

    if content_length.is_some() && is_chunked {
        return Err((400, "conflicting framing headers"));
    }
    if is_chunked {
        return Ok((BodyFraming::Chunked, expect_continue));
    }
    if let Some(parsed) = content_length {
        return match parsed {
            Ok(len) => Ok((BodyFraming::ContentLength(len), expect_continue)),
            Err(()) => Ok((BodyFraming::TooLarge, expect_continue)),
        };
    }
    Ok((BodyFraming::None, expect_continue))
}

fn read_fixed_body(
    reader: &mut BufReader<TcpStream>,
    len: u64,
    deadline: Instant,
    per_read_cap: Duration,
) -> Result<Vec<u8>, BodyError> {
    let mut remaining = len;
    let mut body = Vec::new();
    let mut buf = [0u8; BODY_READ_CHUNK_BYTES];
    while remaining > 0 {
        set_remaining_read_timeout(reader.get_ref(), deadline, per_read_cap)?;
        let want = (remaining as usize).min(buf.len());
        match reader.read(&mut buf[..want]) {
            Ok(0) => return Err(BodyError::BadRequest),
            Ok(n) => {
                body.extend_from_slice(&buf[..n]);
                remaining -= n as u64;
            }
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(map_body_io_err(err)),
        }
    }
    Ok(body)
}

fn read_crlf(
    reader: &mut BufReader<TcpStream>,
    deadline: Instant,
    per_read_cap: Duration,
) -> Result<(), BodyError> {
    let mut buf = [0u8; 2];
    let mut filled = 0usize;
    while filled < 2 {
        set_remaining_read_timeout(reader.get_ref(), deadline, per_read_cap)?;
        match reader.read(&mut buf[filled..]) {
            Ok(0) => return Err(BodyError::BadRequest),
            Ok(n) => filled += n,
            Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
            Err(err) => return Err(map_body_io_err(err)),
        }
    }
    if buf == *b"\r\n" {
        Ok(())
    } else {
        Err(BodyError::BadRequest)
    }
}

fn read_chunked_body(
    reader: &mut BufReader<TcpStream>,
    max_body_bytes: usize,
    deadline: Instant,
    per_read_cap: Duration,
) -> Result<Vec<u8>, BodyError> {
    let mut body = Vec::new();
    let mut line = Vec::new();
    let max_bytes = max_body_bytes as u64;

    loop {
        let mut line_remaining = MAX_CHUNK_LINE_BYTES;
        match read_line_bounded(reader, &mut line_remaining, &mut line, deadline, per_read_cap) {
            Ok(LineStatus::Complete) => {}
            Ok(LineStatus::Eof) => return Err(BodyError::BadRequest),
            Err(LineError::TooLarge) | Err(LineError::BadRequest) => {
                return Err(BodyError::BadRequest);
            }
            Err(LineError::Timeout) => return Err(BodyError::Timeout),
            Err(LineError::Io) => return Err(BodyError::Io),
        }
        let line_str = std::str::from_utf8(&line).map_err(|_| BodyError::BadRequest)?;
        let size_part = line_str
            .split(';')
            .next()
            .unwrap_or("")
            .trim_matches(|c| c == ' ' || c == '\t');
        if size_part.is_empty() || !size_part.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(BodyError::BadRequest);
        }
        let chunk_size = u64::from_str_radix(size_part, 16).map_err(|_| BodyError::TooLarge)?;
        if chunk_size == 0 {
            let mut trailer_remaining = MAX_TRAILER_BYTES;
            let mut trailer_count = 0usize;
            loop {
                match read_line_bounded(
                    reader,
                    &mut trailer_remaining,
                    &mut line,
                    deadline,
                    per_read_cap,
                ) {
                    Ok(LineStatus::Complete) => {
                        if line.is_empty() {
                            return Ok(body);
                        }
                        trailer_count += 1;
                        if trailer_count > MAX_HEADERS {
                            return Err(BodyError::BadRequest);
                        }
                    }
                    Ok(LineStatus::Eof) => return Err(BodyError::BadRequest),
                    Err(LineError::TooLarge) | Err(LineError::BadRequest) => {
                        return Err(BodyError::BadRequest);
                    }
                    Err(LineError::Timeout) => return Err(BodyError::Timeout),
                    Err(LineError::Io) => return Err(BodyError::Io),
                }
            }
        }
        let next_total = (body.len() as u64)
            .checked_add(chunk_size)
            .ok_or(BodyError::TooLarge)?;
        if next_total > max_bytes {
            return Err(BodyError::TooLarge);
        }
        let mut remaining = chunk_size;
        let mut buf = [0u8; BODY_READ_CHUNK_BYTES];
        while remaining > 0 {
            set_remaining_read_timeout(reader.get_ref(), deadline, per_read_cap)?;
            let want = (remaining as usize).min(buf.len());
            match reader.read(&mut buf[..want]) {
                Ok(0) => return Err(BodyError::BadRequest),
                Ok(n) => {
                    body.extend_from_slice(&buf[..n]);
                    remaining -= n as u64;
                }
                Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
                Err(err) => return Err(map_body_io_err(err)),
            }
        }
        read_crlf(reader, deadline, per_read_cap)?;
    }
}

fn wake_socket_addr(addr: SocketAddr) -> SocketAddr {
    let ip = match addr.ip() {
        IpAddr::V4(v4) if v4.is_unspecified() => IpAddr::V4(Ipv4Addr::LOCALHOST),
        IpAddr::V6(v6) if v6.is_unspecified() => IpAddr::V6(Ipv6Addr::LOCALHOST),
        other => other,
    };
    SocketAddr::new(ip, addr.port())
}

fn handle_connection<F>(
    stream: TcpStream,
    max_body_bytes: usize,
    read_timeout: Duration,
    write_timeout: Duration,
    handler: &F,
) where
    F: Fn(&mut Request) -> Response + Send + Sync + 'static,
{
    if stream.set_nonblocking(false).is_err() {
        return;
    }
    let _ = stream.set_read_timeout(Some(read_timeout));
    let _ = stream.set_write_timeout(Some(write_timeout));
    let _ = stream.set_nodelay(true);

    let mut reader = BufReader::new(stream);
    let header_deadline = Instant::now() + read_timeout;
    let mut remaining = MAX_HEADER_BYTES;
    let mut line = Vec::new();

    let (method, url) = match read_line_bounded(
        &mut reader,
        &mut remaining,
        &mut line,
        header_deadline,
        read_timeout,
    ) {
        Ok(LineStatus::Complete) => match parse_request_line(&line) {
            Some(parsed) => parsed,
            None => {
                let mut stream = reader.into_inner();
                write_response(&mut stream, &Response::text(400, "bad request"));
                return;
            }
        },
        Ok(LineStatus::Eof) => return,
        Err(LineError::TooLarge) => {
            let mut stream = reader.into_inner();
            write_response(&mut stream, &Response::text(431, "headers too large"));
            return;
        }
        Err(LineError::BadRequest) => {
            let mut stream = reader.into_inner();
            write_response(&mut stream, &Response::text(400, "bad request"));
            return;
        }
        Err(LineError::Timeout) => {
            let mut stream = reader.into_inner();
            write_response(&mut stream, &Response::text(408, "request timeout"));
            return;
        }
        Err(LineError::Io) => return,
    };

    let mut headers = Vec::new();
    loop {
        match read_line_bounded(
            &mut reader,
            &mut remaining,
            &mut line,
            header_deadline,
            read_timeout,
        ) {
            Ok(LineStatus::Complete) => {
                if line.is_empty() {
                    break;
                }
                if headers.len() >= MAX_HEADERS {
                    let mut stream = reader.into_inner();
                    write_response(&mut stream, &Response::text(431, "too many headers"));
                    return;
                }
                let Some(colon) = line.iter().position(|&b| b == b':') else {
                    let mut stream = reader.into_inner();
                    write_response(&mut stream, &Response::text(400, "malformed header"));
                    return;
                };
                let name_bytes = &line[..colon];
                if !is_valid_token(name_bytes) {
                    let mut stream = reader.into_inner();
                    write_response(&mut stream, &Response::text(400, "invalid header name"));
                    return;
                }
                let Some(val_str) = validate_header_value(&line[colon + 1..]) else {
                    let mut stream = reader.into_inner();
                    write_response(&mut stream, &Response::text(400, "invalid header value"));
                    return;
                };
                let name = std::str::from_utf8(name_bytes)
                    .unwrap_or_default()
                    .to_string();
                headers.push(Header {
                    name,
                    value: val_str.to_string(),
                });
            }
            Ok(LineStatus::Eof) => return,
            Err(LineError::TooLarge) => {
                let mut stream = reader.into_inner();
                write_response(&mut stream, &Response::text(431, "headers too large"));
                return;
            }
            Err(LineError::BadRequest) => {
                let mut stream = reader.into_inner();
                write_response(&mut stream, &Response::text(400, "bad request"));
                return;
            }
            Err(LineError::Timeout) => {
                let mut stream = reader.into_inner();
                write_response(&mut stream, &Response::text(408, "request timeout"));
                return;
            }
            Err(LineError::Io) => return,
        }
    }

    let (framing, expect_continue) = match validate_framing(&headers) {
        Ok(f) => f,
        Err((status, msg)) => {
            let mut stream = reader.into_inner();
            write_response(&mut stream, &Response::text(status, msg));
            return;
        }
    };

    let _ = reader.get_ref().set_read_timeout(Some(read_timeout));
    let mut req = Request {
        method,
        url,
        headers,
        reader,
        framing,
        expect_continue,
        max_body_bytes,
        read_timeout,
        write_timeout,
        body_consumed: false,
    };
    let resp = handler(&mut req);
    let mut stream = req.into_stream();
    write_response(&mut stream, &resp);
}

pub struct HttpServer {
    local_addr: SocketAddr,
    stop: Arc<AtomicBool>,
    accept_thread: Mutex<Option<JoinHandle<()>>>,
    worker_threads: Mutex<Vec<JoinHandle<()>>>,
}

impl HttpServer {
    pub fn start<A, F>(
        addr: A,
        max_body_bytes: usize,
        worker_count: usize,
        handler: F,
    ) -> io::Result<Self>
    where
        A: ToSocketAddrs,
        F: Fn(&mut Request) -> Response + Send + Sync + 'static,
    {
        Self::start_with_config(
            addr,
            max_body_bytes,
            worker_count,
            DEFAULT_QUEUE_BOUND,
            DEFAULT_READ_TIMEOUT,
            DEFAULT_WRITE_TIMEOUT,
            handler,
        )
    }

    pub(crate) fn start_with_config<A, F>(
        addr: A,
        max_body_bytes: usize,
        worker_count: usize,
        queue_bound: usize,
        read_timeout: Duration,
        write_timeout: Duration,
        handler: F,
    ) -> io::Result<Self>
    where
        A: ToSocketAddrs,
        F: Fn(&mut Request) -> Response + Send + Sync + 'static,
    {
        let listener = TcpListener::bind(addr)?;
        let local_addr = listener.local_addr()?;

        let workers = worker_count.max(1);
        let bound = queue_bound.max(1);
        let (tx, rx): (SyncSender<TcpStream>, Receiver<TcpStream>) = mpsc::sync_channel(bound);
        let rx = Arc::new(Mutex::new(rx));
        let stop = Arc::new(AtomicBool::new(false));
        let handler = Arc::new(handler);

        let mut worker_threads = Vec::with_capacity(workers);
        for _ in 0..workers {
            let rx_bg = rx.clone();
            let stop_bg = stop.clone();
            let handler_bg = handler.clone();
            let handle = thread::spawn(move || loop {
                if stop_bg.load(Ordering::SeqCst) {
                    break;
                }
                let stream = {
                    let Ok(guard) = rx_bg.lock() else {
                        break;
                    };
                    match guard.recv() {
                        Ok(s) => s,
                        Err(_) => break,
                    }
                };
                if stop_bg.load(Ordering::SeqCst) {
                    break;
                }
                handle_connection(
                    stream,
                    max_body_bytes,
                    read_timeout,
                    write_timeout,
                    &*handler_bg,
                );
            });
            worker_threads.push(handle);
        }

        let stop_accept = stop.clone();
        let accept_thread = thread::spawn(move || {
            for incoming in listener.incoming() {
                if stop_accept.load(Ordering::SeqCst) {
                    break;
                }
                let mut stream = match incoming {
                    Ok(s) => s,
                    Err(err) if err.kind() == io::ErrorKind::Interrupted => continue,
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
                match tx.try_send(stream) {
                    Ok(()) => {}
                    Err(TrySendError::Full(s)) => {
                        stream = s;
                        let _ = stream.set_nonblocking(false);
                        let _ = stream.set_write_timeout(Some(BUSY_WRITE_TIMEOUT));
                        write_response(&mut stream, &Response::text(503, "server busy"));
                    }
                    Err(TrySendError::Disconnected(_)) => break,
                }
            }
            drop(tx);
        });

        Ok(Self {
            local_addr,
            stop,
            accept_thread: Mutex::new(Some(accept_thread)),
            worker_threads: Mutex::new(worker_threads),
        })
    }

    pub fn port(&self) -> u16 {
        self.local_addr.port()
    }

    pub fn signal_stop(&self) {
        if !self.stop.swap(true, Ordering::SeqCst) {
            let wake_addr = wake_socket_addr(self.local_addr);
            let _ = TcpStream::connect_timeout(&wake_addr, WAKE_CONNECT_TIMEOUT);
        }
    }

    pub fn stop(&self) {
        self.signal_stop();
        self.join();
    }

    pub fn join(&self) {
        if let Ok(mut slot) = self.accept_thread.lock() {
            if let Some(handle) = slot.take() {
                let _ = handle.join();
            }
        }
        if let Ok(mut slot) = self.worker_threads.lock() {
            let handles = std::mem::take(&mut *slot);
            for handle in handles {
                let _ = handle.join();
            }
        }
    }
}

impl Drop for HttpServer {
    fn drop(&mut self) {
        self.stop();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn send_and_read(port: u16, raw: &[u8]) -> (u16, String) {
        let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
        stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
        let _ = stream.write_all(raw);
        let _ = stream.flush();
        let mut resp = String::new();
        let _ = stream.read_to_string(&mut resp);
        let status = resp
            .lines()
            .next()
            .unwrap_or("")
            .split_whitespace()
            .nth(1)
            .and_then(|c| c.parse().ok())
            .unwrap_or(0);
        (status, resp)
    }

    #[test]
    fn rejects_invalid_framing_and_oversized_headers() {
        let server = HttpServer::start("127.0.0.1:0", 1024, 2, |req| match req.read_body() {
            Ok(b) => Response::text(200, format!("{}", b.len())),
            Err(BodyError::TooLarge) => Response::text(413, "too large"),
            Err(BodyError::Timeout) => Response::text(408, "timeout"),
            Err(_) => Response::text(400, "bad"),
        })
        .unwrap();
        let port = server.port();

        // Duplicate Content-Length -> 400
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nContent-Length: 2\r\nContent-Length: 2\r\n\r\nhi",
        );
        assert_eq!(st, 400);

        // Simultaneous Content-Length + Transfer-Encoding -> 400
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nContent-Length: 2\r\nTransfer-Encoding: chunked\r\n\r\n",
        );
        assert_eq!(st, 400);

        // Unsupported Transfer-Encoding -> 400
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nTransfer-Encoding: gzip\r\n\r\n",
        );
        assert_eq!(st, 400);

        // Duplicate Transfer-Encoding -> 400
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nTransfer-Encoding: chunked\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n",
        );
        assert_eq!(st, 400);

        // Header bytes > MAX_HEADER_BYTES -> 431
        let huge_hdr = format!(
            "GET /x HTTP/1.1\r\nX-Pad: {}\r\n\r\n",
            "a".repeat(MAX_HEADER_BYTES + 16)
        );
        let (st, _) = send_and_read(port, huge_hdr.as_bytes());
        assert_eq!(st, 431);

        // Header count > MAX_HEADERS -> 431
        let mut many_hdrs = String::from("GET /x HTTP/1.1\r\n");
        for i in 0..=MAX_HEADERS {
            many_hdrs.push_str(&format!("X-H{}: 1\r\n", i));
        }
        many_hdrs.push_str("\r\n");
        let (st, _) = send_and_read(port, many_hdrs.as_bytes());
        assert_eq!(st, 431);

        // Valid chunked body -> 200
        let (st, resp) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n5\r\nhello\r\n0\r\n\r\n",
        );
        assert_eq!(st, 200);
        assert!(resp.ends_with("\r\n\r\n5"));

        // Oversized chunked declaration -> instant 413 without reading body
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nTransfer-Encoding: chunked\r\n\r\n100000\r\n",
        );
        assert_eq!(st, 413);

        // Huge Content-Length > u64::MAX digits -> 413
        let (st, _) = send_and_read(
            port,
            b"POST /x HTTP/1.1\r\nContent-Length: 999999999999999999999999999999\r\n\r\n",
        );
        assert_eq!(st, 413);

        server.stop();
    }

    #[test]
    fn enforces_overall_header_deadline_and_supports_expect_100_continue() {
        let server = HttpServer::start_with_config(
            "127.0.0.1:0",
            1024,
            2,
            8,
            Duration::from_millis(300),
            Duration::from_secs(2),
            |req| match req.read_body() {
                Ok(b) => Response::text(200, format!("{}", b.len())),
                Err(BodyError::TooLarge) => Response::text(413, "too large"),
                Err(BodyError::Timeout) => Response::text(408, "timeout"),
                Err(_) => Response::text(400, "bad"),
            },
        )
        .unwrap();
        let port = server.port();

        // Trickle 1 header line every 80ms; overall 300ms header deadline must still trigger 408.
        {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            let mut reader_stream = stream.try_clone().unwrap();
            let started = Instant::now();
            let reader_handle = thread::spawn(move || {
                let mut resp = String::new();
                let _ = reader_stream.read_to_string(&mut resp);
                resp
            });
            stream.write_all(b"GET /x HTTP/1.1\r\n").unwrap();
            let _ = stream.flush();
            for _ in 0..4 {
                thread::sleep(Duration::from_millis(80));
                if stream.write_all(b"X-Slow: 1\r\n").is_err() {
                    break;
                }
                let _ = stream.flush();
            }
            let resp = reader_handle.join().unwrap();
            assert!(resp.starts_with("HTTP/1.1 408"), "expected 408, got: {}", resp);
            assert!(started.elapsed() < Duration::from_secs(2));
        }

        // Expect: 100-continue receives 100 Continue before reading the body.
        {
            let mut stream = TcpStream::connect(("127.0.0.1", port)).unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(2)))
                .unwrap();
            stream
                .write_all(
                    b"POST /x HTTP/1.1\r\nHost: 127.0.0.1\r\nExpect: 100-continue\r\nContent-Length: 5\r\n\r\n",
                )
                .unwrap();
            stream.flush().unwrap();
            let mut interim = [0u8; 64];
            let n = stream.read(&mut interim).unwrap();
            let interim_str = String::from_utf8_lossy(&interim[..n]);
            assert!(
                interim_str.starts_with("HTTP/1.1 100 Continue\r\n\r\n"),
                "expected 100 Continue, got: {}",
                interim_str
            );
            stream.write_all(b"hello").unwrap();
            stream.flush().unwrap();
            let mut final_resp = String::new();
            let _ = stream.read_to_string(&mut final_resp);
            assert!(
                final_resp.starts_with("HTTP/1.1 200 OK"),
                "expected 200 OK, got: {}",
                final_resp
            );
            assert!(final_resp.ends_with("\r\n\r\n5"));
        }

        server.stop();
    }
}
