use crate::db::AppDb;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::net::{SocketAddr, TcpStream};
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use std::time::{Duration, Instant};

const SSH_META_KEY: &str = "ssh_tunnel_config";
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SshTunnelConfig {
    #[serde(default)]
    pub enabled: bool,
    #[serde(default)]
    pub host: String,
    #[serde(default = "default_ssh_port")]
    pub ssh_port: u16,
    #[serde(default)]
    pub username: String,
    #[serde(default)]
    pub identity_file: String,
    #[serde(default = "default_forward_port")]
    pub local_port: u16,
    #[serde(default = "default_remote_host")]
    pub remote_host: String,
    #[serde(default = "default_forward_port")]
    pub remote_port: u16,
    #[serde(default = "default_true")]
    pub strict_host_key: bool,
}

fn default_ssh_port() -> u16 {
    22
}
fn default_forward_port() -> u16 {
    37890
}
fn default_remote_host() -> String {
    "127.0.0.1".to_string()
}
fn default_true() -> bool {
    true
}

impl Default for SshTunnelConfig {
    fn default() -> Self {
        Self {
            enabled: false,
            host: String::new(),
            ssh_port: default_ssh_port(),
            username: String::new(),
            identity_file: String::new(),
            local_port: default_forward_port(),
            remote_host: default_remote_host(),
            remote_port: default_forward_port(),
            strict_host_key: true,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SshTunnelStatus {
    pub config: SshTunnelConfig,
    pub state: String,
    pub pid: Option<u32>,
    pub reconnect_count: u64,
    pub last_error: Option<String>,
    pub ssh_binary: Option<String>,
    pub message: String,
}

struct RuntimeState {
    config: SshTunnelConfig,
    state: String,
    pid: Option<u32>,
    reconnect_count: u64,
    last_error: Option<String>,
    ssh_binary: Option<String>,
    message: String,
}

pub struct SshTunnelManager {
    runtime: Arc<Mutex<RuntimeState>>,
    child: Arc<Mutex<Option<Child>>>,
    generation: Arc<AtomicU64>,
    shutdown: Arc<AtomicBool>,
}

pub fn normalize_config(cfg: &SshTunnelConfig) -> SshTunnelConfig {
    let remote_host = cfg.remote_host.trim();
    SshTunnelConfig {
        enabled: cfg.enabled,
        host: cfg.host.trim().to_string(),
        ssh_port: if cfg.ssh_port == 0 { 22 } else { cfg.ssh_port },
        username: cfg.username.trim().to_string(),
        identity_file: cfg.identity_file.trim().to_string(),
        local_port: if cfg.local_port == 0 {
            37890
        } else {
            cfg.local_port
        },
        remote_host: if remote_host.is_empty() {
            default_remote_host()
        } else {
            remote_host.to_string()
        },
        remote_port: if cfg.remote_port == 0 {
            37890
        } else {
            cfg.remote_port
        },
        strict_host_key: cfg.strict_host_key,
    }
}

pub fn validate_config(cfg: &SshTunnelConfig) -> Result<(), String> {
    if cfg.host.is_empty() {
        return Err("请填写 SSH 服务器地址".to_string());
    }
    if cfg.username.is_empty() {
        return Err("请填写 SSH 用户名".to_string());
    }
    if cfg.host.starts_with('-')
        || cfg.username.starts_with('-')
        || cfg.remote_host.starts_with('-')
        || cfg.identity_file.starts_with('-')
    {
        return Err("主机名、用户名或私钥路径不能以 '-' 开头".to_string());
    }
    if cfg.host.contains(char::is_whitespace)
        || cfg.username.contains(char::is_whitespace)
        || cfg.remote_host.contains(char::is_whitespace)
    {
        return Err("主机名或用户名不能包含空格".to_string());
    }
    if cfg.ssh_port == 0 || cfg.local_port == 0 || cfg.remote_port == 0 {
        return Err("端口号必须在 1–65535 之间".to_string());
    }
    if !cfg.identity_file.is_empty() && !Path::new(&cfg.identity_file).exists() {
        return Err(format!("找不到指定的 SSH 私钥文件：{}", cfg.identity_file));
    }
    Ok(())
}

pub fn find_ssh_binary() -> Option<String> {
    #[cfg(target_os = "windows")]
    {
        let sys_ssh = r"C:\Windows\System32\OpenSSH\ssh.exe";
        if Path::new(sys_ssh).exists() {
            return Some(sys_ssh.to_string());
        }
        let sysnative_ssh = r"C:\Windows\Sysnative\OpenSSH\ssh.exe";
        if Path::new(sysnative_ssh).exists() {
            return Some(sysnative_ssh.to_string());
        }
        if let Ok(path_var) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_var) {
                let candidate = dir.join("ssh.exe");
                if candidate.exists() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }
        None
    }
    #[cfg(not(target_os = "windows"))]
    {
        if let Ok(path_var) = std::env::var("PATH") {
            for dir in std::env::split_paths(&path_var) {
                let candidate = dir.join("ssh");
                if candidate.exists() {
                    return Some(candidate.to_string_lossy().to_string());
                }
            }
        }
        None
    }
}

pub fn build_ssh_args(cfg: &SshTunnelConfig) -> Vec<String> {
    let mut args = vec![
        "-N".to_string(),
        "-T".to_string(),
        "-p".to_string(),
        cfg.ssh_port.to_string(),
        "-o".to_string(),
        "BatchMode=yes".to_string(),
        "-o".to_string(),
        "ConnectTimeout=12".to_string(),
        "-o".to_string(),
        "ExitOnForwardFailure=yes".to_string(),
        "-o".to_string(),
        "ServerAliveInterval=30".to_string(),
        "-o".to_string(),
        "ServerAliveCountMax=3".to_string(),
        "-o".to_string(),
        format!(
            "StrictHostKeyChecking={}",
            if cfg.strict_host_key {
                "yes"
            } else {
                "accept-new"
            }
        ),
        "-L".to_string(),
        format!(
            "127.0.0.1:{}:{}:{}",
            cfg.local_port, cfg.remote_host, cfg.remote_port
        ),
    ];
    if !cfg.identity_file.is_empty() {
        args.push("-i".to_string());
        args.push(cfg.identity_file.clone());
    }
    args.push(format!("{}@{}", cfg.username, cfg.host));
    args
}

pub fn load_config(db: &AppDb) -> SshTunnelConfig {
    let raw = db
        .lock_conn()
        .ok()
        .and_then(|conn| {
            conn.query_row(
                "SELECT value FROM meta WHERE key = ?1",
                params![SSH_META_KEY],
                |r| r.get::<_, String>(0),
            )
            .ok()
        });
    raw.and_then(|s| serde_json::from_str::<SshTunnelConfig>(&s).ok())
        .map(|c| normalize_config(&c))
        .unwrap_or_default()
}

pub fn save_config(db: &AppDb, cfg: &SshTunnelConfig) -> Result<SshTunnelConfig, String> {
    let clean = normalize_config(cfg);
    let json = serde_json::to_string(&clean).map_err(|e| e.to_string())?;
    let conn = db.lock_conn()?;
    conn.execute(
        "INSERT INTO meta (key, value) VALUES (?1, ?2)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value",
        params![SSH_META_KEY, json],
    )
    .map_err(|e| e.to_string())?;
    Ok(clean)
}

fn is_local_port_open(port: u16) -> bool {
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(350)).is_ok()
}

fn sleep_interruptible(gen: u64, generation: &AtomicU64, shutdown: &AtomicBool, total: Duration) -> bool {
    let step = Duration::from_millis(250);
    let deadline = Instant::now() + total;
    while Instant::now() < deadline {
        if shutdown.load(Ordering::SeqCst) || generation.load(Ordering::SeqCst) != gen {
            return false;
        }
        let remain = deadline.saturating_duration_since(Instant::now());
        thread::sleep(remain.min(step));
    }
    !shutdown.load(Ordering::SeqCst) && generation.load(Ordering::SeqCst) == gen
}

impl SshTunnelManager {
    pub fn new(initial: SshTunnelConfig) -> Arc<Self> {
        let clean = normalize_config(&initial);
        let ssh_binary = find_ssh_binary();
        let manager = Arc::new(Self {
            runtime: Arc::new(Mutex::new(RuntimeState {
                config: clean.clone(),
                state: "disabled".to_string(),
                pid: None,
                reconnect_count: 0,
                last_error: None,
                ssh_binary,
                message: "SSH 内置隧道已关闭".to_string(),
            })),
            child: Arc::new(Mutex::new(None)),
            generation: Arc::new(AtomicU64::new(0)),
            shutdown: Arc::new(AtomicBool::new(false)),
        });
        if clean.enabled {
            manager.apply_config(clean);
        }
        manager
    }

    pub fn status(&self) -> SshTunnelStatus {
        let rt = self.runtime.lock().unwrap_or_else(|e| e.into_inner());
        SshTunnelStatus {
            config: rt.config.clone(),
            state: rt.state.clone(),
            pid: rt.pid,
            reconnect_count: rt.reconnect_count,
            last_error: rt.last_error.clone(),
            ssh_binary: rt.ssh_binary.clone(),
            message: rt.message.clone(),
        }
    }

    fn kill_current_child(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut c) = guard.take() {
                let _ = c.kill();
                let _ = c.wait();
            }
        }
    }

    pub fn stop(&self) {
        self.shutdown.store(true, Ordering::SeqCst);
        self.generation.fetch_add(1, Ordering::SeqCst);
        self.kill_current_child();
        if let Ok(mut rt) = self.runtime.lock() {
            rt.pid = None;
            rt.state = "disabled".to_string();
            rt.message = "SSH 内置隧道已停止".to_string();
        }
    }

    pub fn apply_config(&self, cfg: SshTunnelConfig) {
        let clean = normalize_config(&cfg);
        let gen = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
        self.shutdown.store(false, Ordering::SeqCst);
        self.kill_current_child();

        let ssh_bin = find_ssh_binary();
        {
            let mut rt = self.runtime.lock().unwrap_or_else(|e| e.into_inner());
            rt.config = clean.clone();
            rt.ssh_binary = ssh_bin.clone();
            rt.pid = None;
            rt.last_error = None;
            if !clean.enabled {
                rt.state = "disabled".to_string();
                rt.message = "SSH 内置隧道已关闭".to_string();
                return;
            }
            if let Err(err) = validate_config(&clean) {
                rt.state = "invalid_config".to_string();
                rt.last_error = Some(err.clone());
                rt.message = err;
                return;
            }
            if ssh_bin.is_none() {
                let msg = "未找到系统 OpenSSH (ssh.exe)，请在 Windows 可选功能中安装 OpenSSH 客户端".to_string();
                rt.state = "missing_ssh".to_string();
                rt.last_error = Some(msg.clone());
                rt.message = msg;
                return;
            }
            rt.state = "starting".to_string();
            rt.message = format!("正在建立 SSH 隧道（127.0.0.1:{} → {}:{}）…", clean.local_port, clean.remote_host, clean.remote_port);
        }

        let Some(ssh_path) = ssh_bin else {
            return;
        };
        let runtime = self.runtime.clone();
        let child_slot = self.child.clone();
        let generation = self.generation.clone();
        let shutdown = self.shutdown.clone();

        thread::spawn(move || {
            let backoffs = [2u64, 4, 8, 15, 30];
            let mut attempt = 0usize;

            while !shutdown.load(Ordering::SeqCst) && generation.load(Ordering::SeqCst) == gen {
                // Detect if the local port is already bound (e.g., old scheduled task still running)
                if is_local_port_open(clean.local_port) {
                    if let Ok(mut rt) = runtime.lock() {
                        if generation.load(Ordering::SeqCst) != gen {
                            break;
                        }
                        rt.pid = None;
                        rt.state = "port_in_use".to_string();
                        rt.message = format!(
                            "本地端口 {} 已被占用（若旧计划任务 StealthTypeSyncTunnel 仍在运行，请先停用）",
                            clean.local_port
                        );
                    }
                    if !sleep_interruptible(gen, &generation, &shutdown, Duration::from_secs(5)) {
                        break;
                    }
                    continue;
                }

                let mut cmd = Command::new(&ssh_path);
                cmd.args(build_ssh_args(&clean))
                    .stdin(Stdio::null())
                    .stdout(Stdio::null())
                    .stderr(Stdio::piped());
                #[cfg(target_os = "windows")]
                cmd.creation_flags(CREATE_NO_WINDOW);

                let mut spawned = match cmd.spawn() {
                    Ok(c) => c,
                    Err(err) => {
                        if let Ok(mut rt) = runtime.lock() {
                            if generation.load(Ordering::SeqCst) == gen {
                                rt.state = "error".to_string();
                                rt.last_error = Some(err.to_string());
                                rt.message = format!("启动 ssh.exe 失败：{}", err);
                            }
                        }
                        let wait_s = backoffs[attempt.min(backoffs.len() - 1)];
                        attempt += 1;
                        if !sleep_interruptible(gen, &generation, &shutdown, Duration::from_secs(wait_s)) {
                            break;
                        }
                        continue;
                    }
                };

                let pid = spawned.id();
                let last_stderr = Arc::new(Mutex::new(None::<String>));
                if let Some(stderr) = spawned.stderr.take() {
                    let slot = last_stderr.clone();
                    thread::spawn(move || {
                        let reader = BufReader::new(stderr);
                        for line in reader.lines().map_while(Result::ok) {
                            let trimmed = line.trim();
                            if !trimmed.is_empty() {
                                if let Ok(mut g) = slot.lock() {
                                    *g = Some(trimmed.chars().take(240).collect());
                                }
                            }
                        }
                    });
                }

                {
                    if let Ok(mut guard) = child_slot.lock() {
                        *guard = Some(spawned);
                    }
                    if let Ok(mut rt) = runtime.lock() {
                        if generation.load(Ordering::SeqCst) == gen {
                            rt.pid = Some(pid);
                            rt.state = "starting".to_string();
                            rt.message = format!("正在连接 {}@{}…", clean.username, clean.host);
                        }
                    }
                }

                let start_at = Instant::now();
                let mut connected = false;
                let mut exit_summary: Option<String> = None;

                while !shutdown.load(Ordering::SeqCst) && generation.load(Ordering::SeqCst) == gen {
                    let exited = {
                        let mut guard = child_slot.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some(ref mut c) = *guard {
                            match c.try_wait() {
                                Ok(Some(status)) => {
                                    guard.take();
                                    Some(format!("退出码 {:?}", status.code()))
                                }
                                Ok(None) => None,
                                Err(e) => {
                                    let _ = c.kill();
                                    let _ = c.wait();
                                    guard.take();
                                    Some(e.to_string())
                                }
                            }
                        } else {
                            Some("进程已结束".to_string())
                        }
                    };
                    if let Some(summary) = exited {
                        exit_summary = Some(summary);
                        break;
                    }

                    if !connected && is_local_port_open(clean.local_port) {
                        connected = true;
                        attempt = 0;
                        if let Ok(mut rt) = runtime.lock() {
                            if generation.load(Ordering::SeqCst) == gen {
                                rt.state = "connected".to_string();
                                rt.last_error = None;
                                rt.message = format!(
                                    "已连接（127.0.0.1:{} → {}:{}）",
                                    clean.local_port, clean.remote_host, clean.remote_port
                                );
                            }
                        }
                    } else if !connected && start_at.elapsed() > Duration::from_secs(14) {
                        if let Ok(mut rt) = runtime.lock() {
                            if generation.load(Ordering::SeqCst) == gen && rt.state == "starting" {
                                rt.message = "连接耗时较长，正在等待远端响应…".to_string();
                            }
                        }
                    }

                    thread::sleep(Duration::from_millis(300));
                }

                if shutdown.load(Ordering::SeqCst) || generation.load(Ordering::SeqCst) != gen {
                    if let Ok(mut guard) = child_slot.lock() {
                        if let Some(mut c) = guard.take() {
                            let _ = c.kill();
                            let _ = c.wait();
                        }
                    }
                    break;
                }

                let stderr_msg = last_stderr.lock().ok().and_then(|g| g.clone());
                let detail = stderr_msg
                    .or(exit_summary)
                    .unwrap_or_else(|| "SSH 连接已断开".to_string());
                let wait_s = backoffs[attempt.min(backoffs.len() - 1)];
                attempt += 1;

                if let Ok(mut rt) = runtime.lock() {
                    if generation.load(Ordering::SeqCst) == gen {
                        rt.pid = None;
                        rt.reconnect_count += 1;
                        rt.state = "reconnecting".to_string();
                        rt.last_error = Some(detail.clone());
                        rt.message = format!("连接断开，{} 秒后自动重连：{}", wait_s, detail);
                    }
                }
                if !sleep_interruptible(gen, &generation, &shutdown, Duration::from_secs(wait_s)) {
                    break;
                }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ssh_tunnel_validates_rejects_option_injection_and_builds_args() {
        let bad = SshTunnelConfig {
            enabled: true,
            host: "-oProxyCommand=calc".to_string(),
            username: "user".to_string(),
            ..Default::default()
        };
        assert!(validate_config(&bad).is_err());

        let bad_key = SshTunnelConfig {
            enabled: true,
            host: "example.com".to_string(),
            username: "user".to_string(),
            identity_file: "-oProxyCommand=calc".to_string(),
            ..Default::default()
        };
        assert!(validate_config(&bad_key).is_err());

        let ok = SshTunnelConfig {
            enabled: true,
            host: "example.com".to_string(),
            ssh_port: 2222,
            username: "sync".to_string(),
            identity_file: String::new(),
            local_port: 37890,
            remote_host: "127.0.0.1".to_string(),
            remote_port: 37890,
            strict_host_key: true,
        };
        assert!(validate_config(&ok).is_ok());
        let args = build_ssh_args(&ok);
        assert!(args.contains(&"-N".to_string()));
        assert!(args.contains(&"127.0.0.1:37890:127.0.0.1:37890".to_string()));
        assert!(args.contains(&"StrictHostKeyChecking=yes".to_string()));
        assert_eq!(args.last().map(String::as_str), Some("sync@example.com"));
    }

    #[test]
    fn ssh_tunnel_config_persists_locally_in_sqlite_meta() {
        let db = AppDb::open_memory().unwrap();
        let cfg = SshTunnelConfig {
            enabled: false,
            host: "tunnel.local".to_string(),
            ssh_port: 10092,
            username: "alice".to_string(),
            identity_file: String::new(),
            local_port: 37890,
            remote_host: "127.0.0.1".to_string(),
            remote_port: 37890,
            strict_host_key: false,
        };
        save_config(&db, &cfg).unwrap();
        let loaded = load_config(&db);
        assert_eq!(loaded, cfg);
    }
}
