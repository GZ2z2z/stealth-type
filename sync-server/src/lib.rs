pub mod db;
pub mod http;
pub mod merge;
pub mod mini_http;

use chrono::Local;
use std::fs::{self, File, OpenOptions};
use std::io::Write;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use uuid::Uuid;

pub const DEFAULT_BIND_ADDR: &str = "127.0.0.1:37890";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ServerConfig {
    pub bind: String,
    pub data_dir: PathBuf,
    pub log_dir: PathBuf,
    pub token_override: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CliAction {
    Run(ServerConfig),
    ShowHelp,
    ShowVersion,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedToken {
    pub value: String,
    pub source_label: String,
    pub token_file_path: Option<PathBuf>,
    pub newly_generated: bool,
}

fn default_base_dir() -> PathBuf {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            return parent.to_path_buf();
        }
    }
    if let Ok(pd) = std::env::var("ProgramData") {
        let trimmed = pd.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join("StealthTypeServer");
        }
    }
    PathBuf::from(".")
}

fn non_empty_env<F>(get_env: &F, key: &str) -> Option<String>
where
    F: Fn(&str) -> Option<String>,
{
    get_env(key)
        .map(|v| v.trim().to_string())
        .filter(|v| !v.is_empty())
}

fn validate_non_flag_value(flag: &str, raw: &str) -> Result<String, String> {
    let val = raw.trim();
    if val.is_empty() {
        return Err(format!("{} requires a non-empty value", flag));
    }
    if val.starts_with('-') {
        return Err(format!("{} value cannot start with '-'", flag));
    }
    Ok(val.to_string())
}

fn validate_bind_addr(raw: &str) -> Result<String, String> {
    let val = validate_non_flag_value("--bind", raw)?;
    if val.chars().any(|c| c.is_control()) {
        return Err("--bind contains control characters".to_string());
    }
    if let Ok(addr) = val.parse::<SocketAddr>() {
        if addr.port() == 0 {
            return Err("--bind port must be between 1 and 65535".to_string());
        }
        return Ok(val);
    }
    if val.len() > 10 && val[..10].eq_ignore_ascii_case("localhost:") {
        let port_str = &val[10..];
        let port = port_str
            .parse::<u16>()
            .map_err(|_| "--bind localhost port must be between 1 and 65535".to_string())?;
        if port == 0 {
            return Err("--bind port must be between 1 and 65535".to_string());
        }
        return Ok(val);
    }
    Err(format!(
        "invalid --bind address '{}': expected <IP:PORT> or localhost:<PORT> with port 1..=65535",
        val
    ))
}

fn validate_token_value(token: &str, source: &str) -> Result<(), String> {
    if token.chars().any(|c| c.is_control()) {
        return Err(format!("token from {} contains control characters", source));
    }
    Ok(())
}

impl ServerConfig {
    pub fn from_env_and_args() -> Result<CliAction, String> {
        let args: Vec<String> = std::env::args().skip(1).collect();
        let base_dir = default_base_dir();
        Self::parse_from(&args, |k| std::env::var(k).ok(), &base_dir)
    }

    pub fn parse_from<F>(args: &[String], get_env: F, base_dir: &Path) -> Result<CliAction, String>
    where
        F: Fn(&str) -> Option<String>,
    {
        let mut bind =
            non_empty_env(&get_env, "STEALTH_SYNC_BIND").unwrap_or_else(|| DEFAULT_BIND_ADDR.into());
        let mut data_dir = non_empty_env(&get_env, "STEALTH_SYNC_DATA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| base_dir.join("data"));
        let mut log_dir = non_empty_env(&get_env, "STEALTH_SYNC_LOG_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| base_dir.join("logs"));
        let mut token_override = non_empty_env(&get_env, "STEALTH_SYNC_TOKEN");

        let mut i = 0usize;
        while i < args.len() {
            let arg = args[i].as_str();
            match arg {
                "-h" | "--help" => return Ok(CliAction::ShowHelp),
                "-V" | "--version" => return Ok(CliAction::ShowVersion),
                "--bind" => {
                    i += 1;
                    let raw = args
                        .get(i)
                        .map(|s| s.as_str())
                        .ok_or_else(|| "--bind requires a value (e.g. 127.0.0.1:37890)".to_string())?;
                    bind = validate_non_flag_value("--bind", raw)?;
                }
                "--data-dir" => {
                    i += 1;
                    let raw = args
                        .get(i)
                        .map(|s| s.as_str())
                        .ok_or_else(|| "--data-dir requires a directory path".to_string())?;
                    data_dir = PathBuf::from(validate_non_flag_value("--data-dir", raw)?);
                }
                "--log-dir" => {
                    i += 1;
                    let raw = args
                        .get(i)
                        .map(|s| s.as_str())
                        .ok_or_else(|| "--log-dir requires a directory path".to_string())?;
                    log_dir = PathBuf::from(validate_non_flag_value("--log-dir", raw)?);
                }
                "--token" => {
                    i += 1;
                    let raw = args
                        .get(i)
                        .map(|s| s.as_str())
                        .ok_or_else(|| "--token requires a non-empty token".to_string())?;
                    token_override = Some(validate_non_flag_value("--token", raw)?);
                }
                other => {
                    if let Some(val) = other.strip_prefix("--bind=") {
                        bind = validate_non_flag_value("--bind", val)?;
                    } else if let Some(val) = other.strip_prefix("--data-dir=") {
                        data_dir = PathBuf::from(validate_non_flag_value("--data-dir", val)?);
                    } else if let Some(val) = other.strip_prefix("--log-dir=") {
                        log_dir = PathBuf::from(validate_non_flag_value("--log-dir", val)?);
                    } else if let Some(val) = other.strip_prefix("--token=") {
                        token_override = Some(validate_non_flag_value("--token", val)?);
                    } else {
                        return Err(format!("unknown argument: {} (use --help)", other));
                    }
                }
            }
            i += 1;
        }

        bind = validate_bind_addr(&bind)?;
        if let Some(ref tok) = token_override {
            validate_token_value(tok, "cli/env")?;
        }

        Ok(CliAction::Run(ServerConfig {
            bind,
            data_dir,
            log_dir,
            token_override,
        }))
    }

    pub fn usage_text() -> &'static str {
        concat!(
            "stealth-type-server ",
            env!("CARGO_PKG_VERSION"),
            " - Windows-native remote cloud sync server for StealthType

USAGE:
  stealth-type-server [OPTIONS]

OPTIONS:
  --bind <ADDR:PORT>      Bind address [env: STEALTH_SYNC_BIND] [default: 127.0.0.1:37890]
  --data-dir <DIR>        SQLite & token directory [env: STEALTH_SYNC_DATA_DIR] [default: <exe-dir>/data]
  --log-dir <DIR>         Daily rotating log directory [env: STEALTH_SYNC_LOG_DIR] [default: <exe-dir>/logs]
  --token <TOKEN>         Bearer auth token [env: STEALTH_SYNC_TOKEN]
                          (if omitted, reads or auto-generates <data-dir>/server-token.txt)
  -h, --help              Show this help message
  -V, --version           Show version"
        )
    }
}

/// Generate a uniform 256-bit cryptographic random token encoded as 64 lowercase hex characters.
/// Combines independent OS CSPRNG UUIDv4 blocks with rotated XOR so every output bit is uniform.
pub fn generate_hex_token_64() -> String {
    let a = *Uuid::new_v4().as_bytes();
    let b = *Uuid::new_v4().as_bytes();
    let c = *Uuid::new_v4().as_bytes();
    let d = *Uuid::new_v4().as_bytes();

    let mut out = [0u8; 32];
    for i in 0..16 {
        out[i] = a[i] ^ b[(i + 7) % 16];
        out[16 + i] = c[i] ^ d[(i + 7) % 16];
    }

    let mut hex = String::with_capacity(64);
    for byte in out {
        hex.push_str(&format!("{:02x}", byte));
    }
    hex
}

pub fn load_or_create_token(
    data_dir: &Path,
    token_override: Option<&str>,
) -> Result<ResolvedToken, String> {
    if let Some(raw) = token_override {
        let trimmed = raw.trim();
        if !trimmed.is_empty() {
            validate_token_value(trimmed, "cli/env")?;
            return Ok(ResolvedToken {
                value: trimmed.to_string(),
                source_label: "cli/env".to_string(),
                token_file_path: None,
                newly_generated: false,
            });
        }
    }

    fs::create_dir_all(data_dir)
        .map_err(|e| format!("failed to create data dir {}: {}", data_dir.display(), e))?;
    let token_path = data_dir.join("server-token.txt");

    if token_path.exists() {
        let existing = fs::read_to_string(&token_path)
            .map_err(|e| format!("failed to read {}: {}", token_path.display(), e))?;
        let trimmed = existing.trim();
        if !trimmed.is_empty() {
            validate_token_value(trimmed, "token-file")?;
            return Ok(ResolvedToken {
                value: trimmed.to_string(),
                source_label: "token-file".to_string(),
                token_file_path: Some(token_path),
                newly_generated: false,
            });
        }
    }

    let token = generate_hex_token_64();
    let tmp_path = data_dir.join("server-token.txt.tmp");
    fs::write(&tmp_path, format!("{}\n", token))
        .map_err(|e| format!("failed to write {}: {}", tmp_path.display(), e))?;
    if fs::rename(&tmp_path, &token_path).is_err() {
        fs::write(&token_path, format!("{}\n", token))
            .map_err(|e| format!("failed to write {}: {}", token_path.display(), e))?;
        let _ = fs::remove_file(&tmp_path);
    }

    Ok(ResolvedToken {
        value: token,
        source_label: "generated-token-file".to_string(),
        token_file_path: Some(token_path),
        newly_generated: true,
    })
}

struct LoggerInner {
    current_date: String,
    file: Option<File>,
}

/// Independent daily rotating file logger writing `server-YYYY-MM-DD.log` inside `log_dir`.
pub struct DailyLogger {
    log_dir: PathBuf,
    echo_stderr: bool,
    inner: Mutex<LoggerInner>,
}

impl DailyLogger {
    pub fn new(log_dir: PathBuf, echo_stderr: bool) -> Result<Self, String> {
        fs::create_dir_all(&log_dir)
            .map_err(|e| format!("failed to create log dir {}: {}", log_dir.display(), e))?;
        let logger = Self {
            log_dir,
            echo_stderr,
            inner: Mutex::new(LoggerInner {
                current_date: String::new(),
                file: None,
            }),
        };
        logger.ensure_open_for_today()?;
        Ok(logger)
    }

    pub fn current_log_path(&self) -> PathBuf {
        let today = Local::now().format("%Y-%m-%d").to_string();
        self.log_dir.join(format!("server-{}.log", today))
    }

    fn ensure_open_for_today(&self) -> Result<(), String> {
        let today = Local::now().format("%Y-%m-%d").to_string();
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.current_date != today || guard.file.is_none() {
            fs::create_dir_all(&self.log_dir).map_err(|e| e.to_string())?;
            let path = self.log_dir.join(format!("server-{}.log", today));
            let file = OpenOptions::new()
                .create(true)
                .append(true)
                .open(&path)
                .map_err(|e| format!("failed to open log file {}: {}", path.display(), e))?;
            guard.current_date = today;
            guard.file = Some(file);
        }
        Ok(())
    }

    pub fn log(&self, level: &str, message: &str) {
        let now = Local::now();
        let today = now.format("%Y-%m-%d").to_string();
        let sanitized = message.replace(['\r', '\n'], " ");
        let line = format!("[{}] [{}] {}\n", now.to_rfc3339(), level, sanitized);

        if self.echo_stderr {
            let _ = std::io::stderr().write_all(line.as_bytes());
        }

        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if guard.current_date != today || guard.file.is_none() {
            let _ = fs::create_dir_all(&self.log_dir);
            let path = self.log_dir.join(format!("server-{}.log", today));
            match OpenOptions::new().create(true).append(true).open(&path) {
                Ok(file) => {
                    guard.current_date = today;
                    guard.file = Some(file);
                }
                Err(_) => {
                    guard.current_date = today;
                    guard.file = None;
                }
            }
        }
        if let Some(ref mut file) = guard.file {
            if file.write_all(line.as_bytes()).is_err() || file.flush().is_err() {
                guard.file = None;
            }
        }
    }

    pub fn info(&self, message: &str) {
        self.log("INFO", message);
    }

    pub fn warn(&self, message: &str) {
        self.log("WARN", message);
    }

    pub fn error(&self, message: &str) {
        self.log("ERROR", message);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    #[test]
    fn cli_and_env_precedence_works() {
        let mut env = HashMap::new();
        env.insert("STEALTH_SYNC_BIND", "127.0.0.1:40000");
        env.insert("STEALTH_SYNC_DATA_DIR", "C:\\env\\data");
        env.insert("STEALTH_SYNC_LOG_DIR", "C:\\env\\logs");
        env.insert("STEALTH_SYNC_TOKEN", "env-secret");

        let base = PathBuf::from("C:\\app");
        let CliAction::Run(cfg_env) = ServerConfig::parse_from(
            &[],
            |k| env.get(k).map(|v| (*v).to_string()),
            &base,
        )
        .unwrap() else {
            panic!("expected Run");
        };
        assert_eq!(cfg_env.bind, "127.0.0.1:40000");
        assert_eq!(cfg_env.data_dir, PathBuf::from("C:\\env\\data"));
        assert_eq!(cfg_env.log_dir, PathBuf::from("C:\\env\\logs"));
        assert_eq!(cfg_env.token_override.as_deref(), Some("env-secret"));

        let args = vec![
            "--bind".to_string(),
            "127.0.0.1:41000".to_string(),
            "--data-dir=C:\\cli\\data".to_string(),
            "--log-dir".to_string(),
            "C:\\cli\\logs".to_string(),
            "--token=cli-secret".to_string(),
        ];
        let CliAction::Run(cfg_cli) = ServerConfig::parse_from(
            &args,
            |k| env.get(k).map(|v| (*v).to_string()),
            &base,
        )
        .unwrap() else {
            panic!("expected Run");
        };
        assert_eq!(cfg_cli.bind, "127.0.0.1:41000");
        assert_eq!(cfg_cli.data_dir, PathBuf::from("C:\\cli\\data"));
        assert_eq!(cfg_cli.log_dir, PathBuf::from("C:\\cli\\logs"));
        assert_eq!(cfg_cli.token_override.as_deref(), Some("cli-secret"));
    }

    #[test]
    fn token_auto_generates_64_hex_and_persists() {
        let dir = std::env::temp_dir().join(format!("st-sync-tok-{}", Uuid::new_v4().simple()));
        let first = load_or_create_token(&dir, None).unwrap();
        assert!(first.newly_generated);
        assert_eq!(first.value.len(), 64);
        assert!(first
            .value
            .bytes()
            .all(|b| b.is_ascii_hexdigit() && !b.is_ascii_uppercase()));
        assert!(first.token_file_path.as_ref().unwrap().exists());

        let second = load_or_create_token(&dir, None).unwrap();
        assert!(!second.newly_generated);
        assert_eq!(second.value, first.value);

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_logger_writes_isolated_daily_file() {
        let dir = std::env::temp_dir().join(format!("st-sync-log-{}", Uuid::new_v4().simple()));
        let logger = DailyLogger::new(dir.clone(), false).unwrap();
        logger.info("hello sync server");
        let log_path = logger.current_log_path();
        assert!(log_path.exists());
        let content = fs::read_to_string(&log_path).unwrap();
        assert!(content.contains("[INFO] hello sync server"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn daily_logger_sanitizes_newlines_and_reopens_after_rollover_failure() {
        let dir = std::env::temp_dir().join(format!("st-sync-log-inj-{}", Uuid::new_v4().simple()));
        let logger = DailyLogger::new(dir.clone(), false).unwrap();
        logger.info("line1\r\n[INFO] forged\nline3");
        let content = fs::read_to_string(logger.current_log_path()).unwrap();
        let lines: Vec<&str> = content.lines().collect();
        assert_eq!(lines.len(), 1, "CRLF/LF must be sanitized into a single log line");
        assert!(lines[0].contains("line1  [INFO] forged line3"));

        // Force rollover to a stale date where log_dir is obstructed by a file, ensuring old handle is dropped.
        {
            let mut guard = logger.inner.lock().unwrap();
            guard.current_date = "1999-01-01".to_string();
        }
        let blocker_dir = dir.join("blocker");
        fs::write(&blocker_dir, b"not a directory").unwrap();
        let bad_logger = DailyLogger {
            log_dir: blocker_dir,
            echo_stderr: false,
            inner: Mutex::new(LoggerInner {
                current_date: "1999-01-01".to_string(),
                file: Some(OpenOptions::new().create(true).append(true).open(logger.current_log_path()).unwrap()),
            }),
        };
        let before = fs::read_to_string(logger.current_log_path()).unwrap();
        bad_logger.info("should not append to yesterday");
        let after = fs::read_to_string(logger.current_log_path()).unwrap();
        assert_eq!(before, after);
        assert!(bad_logger.inner.lock().unwrap().file.is_none());

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn cli_rejects_flag_values_invalid_binds_and_control_tokens() {
        let base = PathBuf::from("C:\\app");
        let empty_env = |_: &str| None;

        for bad_args in [
            vec!["--bind", "--token"],
            vec!["--data-dir", "-x"],
            vec!["--log-dir", "--bind"],
            vec!["--token", "--help"],
            vec!["--bind=--other"],
            vec!["--bind", "not-an-addr"],
            vec!["--bind", "127.0.0.1:0"],
            vec!["--bind", "localhost:0"],
            vec!["--bind", "localhost:99999"],
            vec!["--bind", "example.com:37890"],
            vec!["--token", "abc\ndef"],
            vec!["--token", "abc\rdef"],
        ] {
            let owned: Vec<String> = bad_args.into_iter().map(String::from).collect();
            assert!(
                ServerConfig::parse_from(&owned, empty_env, &base).is_err(),
                "expected error for args {:?}",
                owned
            );
        }

        for good_bind in ["127.0.0.1:37890", "[::1]:37890", "localhost:37890", "LOCALHOST:1"] {
            let owned = vec!["--bind".to_string(), good_bind.to_string()];
            assert!(
                ServerConfig::parse_from(&owned, empty_env, &base).is_ok(),
                "expected ok for bind {}",
                good_bind
            );
        }

        let dir = std::env::temp_dir().join(format!("st-sync-tok-ctl-{}", Uuid::new_v4().simple()));
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join("server-token.txt"), "good\npart\n").unwrap();
        assert!(load_or_create_token(&dir, None).is_err());
        assert!(load_or_create_token(&dir, Some("bad\r\ntok")).is_err());
        let _ = fs::remove_dir_all(&dir);
    }
}
