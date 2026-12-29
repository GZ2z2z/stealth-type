use crate::db::AppDb;
use rusqlite::params;
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::net::{SocketAddr, TcpStream};
#[cfg(target_os = "windows")]
use std::os::windows::io::AsRawHandle;
#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;
use std::path::Path;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

const SSH_META_KEY: &str = "ssh_tunnel_config";
#[cfg(windows)]
mod listener;
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(target_os = "windows")]
mod win_job {
    use super::*;
    use std::ffi::c_void;
    use std::mem::{size_of, zeroed};
    use std::ptr::null_mut;

    const JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS: u32 = 9;
    const JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE: u32 = 0x0000_2000;

    #[repr(C)]
    struct JobObjectBasicLimitInformation {
        per_process_user_time_limit: i64,
        per_job_user_time_limit: i64,
        limit_flags: u32,
        minimum_working_set_size: usize,
        maximum_working_set_size: usize,
        active_process_limit: u32,
        affinity: usize,
        priority_class: u32,
        scheduling_class: u32,
    }

    #[repr(C)]
    struct IoCounters {
        read_operation_count: u64,
        write_operation_count: u64,
        other_operation_count: u64,
        read_transfer_count: u64,
        write_transfer_count: u64,
        other_transfer_count: u64,
    }

    #[repr(C)]
    pub(crate) struct JobObjectExtendedLimitInformation {
        basic_limit_information: JobObjectBasicLimitInformation,
        io_info: IoCounters,
        process_memory_limit: usize,
        job_memory_limit: usize,
        peak_process_memory_used: usize,
        peak_job_memory_used: usize,
    }

    extern "system" {
        fn CreateJobObjectW(lp_job_attributes: *mut c_void, lp_name: *const u16) -> *mut c_void;
        fn SetInformationJobObject(
            h_job: *mut c_void,
            job_object_information_class: u32,
            lp_job_object_information: *const c_void,
            cb_job_object_information_length: u32,
        ) -> i32;
        fn AssignProcessToJobObject(h_job: *mut c_void, h_process: *mut c_void) -> i32;
        fn CloseHandle(h_object: *mut c_void) -> i32;
    }

    pub(crate) fn shared_kill_job() -> Option<usize> {
        static JOB: OnceLock<Option<usize>> = OnceLock::new();
        *JOB.get_or_init(|| unsafe {
            let job = CreateJobObjectW(null_mut(), null_mut());
            if job.is_null() {
                return None;
            }
            let mut info: JobObjectExtendedLimitInformation = zeroed();
            info.basic_limit_information.limit_flags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
            let ok = SetInformationJobObject(
                job,
                JOB_OBJECT_EXTENDED_LIMIT_INFORMATION_CLASS,
                (&info as *const JobObjectExtendedLimitInformation).cast::<c_void>(),
                size_of::<JobObjectExtendedLimitInformation>() as u32,
            );
            if ok == 0 {
                let _ = CloseHandle(job);
                return None;
            }
            Some(job as usize)
        })
    }

    pub(crate) fn attach_child(child: &Child) -> std::io::Result<()> {
        let job = shared_kill_job().ok_or_else(|| std::io::Error::other("无法建立进程清理任务"))?;
        if unsafe { AssignProcessToJobObject(job as *mut c_void, child.as_raw_handle()) } == 0 {
            return Err(std::io::Error::last_os_error());
        }
        Ok(())
    }
}

#[cfg(not(target_os = "windows"))]
mod win_job {
    use super::Child;
    pub(crate) fn attach_child(_child: &Child) -> std::io::Result<()> { Ok(()) }
}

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
    child: Arc<Mutex<Option<(u64, Child)>>>,
    generation: Arc<AtomicU64>,
    shutdown: Arc<AtomicBool>,
}

fn insert_child_if_current(
    child_slot: &Mutex<Option<(u64, Child)>>,
    generation: &AtomicU64,
    shutdown: &AtomicBool,
    gen: u64,
    mut spawned: Child,
) -> bool {
    let mut guard = child_slot.lock().unwrap_or_else(|e| e.into_inner());
    if shutdown.load(Ordering::SeqCst) || generation.load(Ordering::SeqCst) != gen {
        drop(guard);
        let _ = spawned.kill();
        let _ = spawned.wait();
        return false;
    }
    if let Some((_, mut prev)) = guard.replace((gen, spawned)) {
        let _ = prev.kill();
        let _ = prev.wait();
    }
    true
}

fn kill_child_if_generation(child_slot: &Mutex<Option<(u64, Child)>>, gen: u64) {
    let mut guard = child_slot.lock().unwrap_or_else(|e| e.into_inner());
    if guard.as_ref().is_some_and(|(slot_gen, _)| *slot_gen == gen) {
        if let Some((_, mut c)) = guard.take() {
            let _ = c.kill();
            let _ = c.wait();
        }
    }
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
    if cfg.host.chars().any(char::is_control)
        || cfg.username.chars().any(char::is_control)
        || cfg.remote_host.chars().any(char::is_control)
        || cfg.identity_file.chars().any(char::is_control)
    {
        return Err("主机名、用户名或私钥路径不能包含控制字符".to_string());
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
        {
            let remote_host = if cfg.remote_host.contains(':') && !cfg.remote_host.starts_with('[') {
                format!("[{}]", cfg.remote_host)
            } else {
                cfg.remote_host.clone()
            };
            format!(
                "127.0.0.1:{}:{}:{}",
                cfg.local_port, remote_host, cfg.remote_port
            )
        },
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

// A zero PID means a listener exists but its owner could not be verified.
fn local_listener(port: u16) -> Option<u32> {
    #[cfg(windows)]
    if let Ok(Some(pid)) = listener::owner(port) {
        return Some(pid);
    }
    // A dual-stack listener can be absent from the IPv4 table.
    is_local_port_open(port).then_some(0)
}

impl Drop for SshTunnelManager {
    fn drop(&mut self) {
        self.stop();
    }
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
            if let Some((_, mut c)) = guard.take() {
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
            rt.reconnect_count = 0;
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
                if let Some(owner) = local_listener(clean.local_port) {
                    #[cfg(windows)]
                    let reusable = owner != 0 && listener::compatible(owner, &ssh_path, &clean);
                    #[cfg(not(windows))]
                    let reusable = false;
                    if let Ok(mut rt) = runtime.lock() {
                        if generation.load(Ordering::SeqCst) != gen {
                            break;
                        }
                        rt.last_error = None;
                        if reusable {
                            attempt = 0;
                            rt.pid = Some(owner);
                            rt.state = "reused".into();
                            rt.message = format!("复用已有 SSH 隧道（端口 {}，PID {owner}），断开后自动接管", clean.local_port);
                        } else {
                            rt.pid = None;
                            rt.state = "port_in_use".into();
                            let who = if owner == 0 { "无法确认占用者".into() } else { format!("PID {owner}") };
                            rt.message = format!("本地端口 {} 已被占用（{who}），请核对转发配置或更换本地端口", clean.local_port);
                        }
                    }
                    // Monitor passively. Never put an external PID in our killable child slot.
                    let delay = if reusable { 10 } else { 30 };
                    if !sleep_interruptible(gen, &generation, &shutdown, Duration::from_secs(delay)) {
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
                if let Err(err) = win_job::attach_child(&spawned) {
                    let _ = spawned.kill();
                    let _ = spawned.wait();
                    if let Ok(mut rt) = runtime.lock() {
                        if generation.load(Ordering::SeqCst) == gen {
                            rt.pid = None;
                            rt.state = "error".into();
                            rt.message = format!("无法托管 SSH 进程，已停止本次连接：{err}");
                            rt.last_error = Some(rt.message.clone());
                        }
                    }
                    break;
                }
                let last_stderr = Arc::new(Mutex::new(None::<String>));
                let stderr_handle = spawned.stderr.take().map(|stderr| {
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
                    })
                });

                if !insert_child_if_current(&child_slot, &generation, &shutdown, gen, spawned) {
                    if let Some(handle) = stderr_handle {
                        let _ = handle.join();
                    }
                    break;
                }
                if let Ok(mut rt) = runtime.lock() {
                    if generation.load(Ordering::SeqCst) == gen {
                        rt.pid = Some(pid);
                        rt.state = "starting".to_string();
                        rt.message = format!("正在连接 {}@{}…", clean.username, clean.host);
                    }
                }

                let start_at = Instant::now();
                let mut connected = false;
                let mut exit_summary: Option<String> = None;

                while !shutdown.load(Ordering::SeqCst) && generation.load(Ordering::SeqCst) == gen {
                    let exited = {
                        let mut guard = child_slot.lock().unwrap_or_else(|e| e.into_inner());
                        if let Some((slot_gen, ref mut c)) = *guard {
                            if slot_gen != gen {
                                Some("隧道已切换".to_string())
                            } else {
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
                            }
                        } else {
                            Some("进程已结束".to_string())
                        }
                    };
                    if let Some(summary) = exited {
                        exit_summary = Some(summary);
                        break;
                    }

                    #[cfg(windows)]
                    let ready = !connected && listener::owner(clean.local_port) == Ok(Some(pid));
                    #[cfg(not(windows))]
                    let ready = !connected && is_local_port_open(clean.local_port);
                    if ready {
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
                    kill_child_if_generation(&child_slot, gen);
                    if let Some(handle) = stderr_handle {
                        let _ = handle.join();
                    }
                    break;
                }

                if let Some(handle) = stderr_handle {
                    let _ = handle.join();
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
    fn foreign_listener_is_not_mistaken_for_a_scheduled_task_or_terminated() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let port = listener.local_addr().unwrap().port();
        let cfg = SshTunnelConfig {
            enabled: true,
            host: "localhost".into(),
            username: "test".into(),
            local_port: port,
            ..Default::default()
        };
        let manager = SshTunnelManager::new(cfg);
        let until = Instant::now() + Duration::from_secs(5);
        while manager.status().state == "starting" && Instant::now() < until {
            thread::sleep(Duration::from_millis(30));
        }
        let status = manager.status();
        manager.stop();
        if status.state == "missing_ssh" {
            return;
        }
        assert_eq!(status.state, "port_in_use");
        assert!(!status.message.contains("StealthTypeSyncTunnel"));
        #[cfg(windows)]
        assert!(status.message.contains(&std::process::id().to_string()));
        assert!(is_local_port_open(port));
    }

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

    #[test]
    fn stale_generation_cannot_overwrite_or_kill_newer_child_slot() {
        let slot: Mutex<Option<(u64, Child)>> = Mutex::new(None);
        let generation = AtomicU64::new(2);
        let shutdown = AtomicBool::new(false);

        #[cfg(target_os = "windows")]
        let spawn_dummy = || {
            let mut cmd = Command::new("cmd.exe");
            cmd.args(["/C", "exit", "0"])
                .creation_flags(CREATE_NO_WINDOW)
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());
            cmd.spawn().unwrap()
        };
        #[cfg(not(target_os = "windows"))]
        let spawn_dummy = || Command::new("true").spawn().unwrap();

        let current_child = spawn_dummy();
        let current_pid = current_child.id();
        assert!(insert_child_if_current(
            &slot,
            &generation,
            &shutdown,
            2,
            current_child
        ));

        // Stale generation 1 must fail insertion and must not replace generation 2's child.
        let stale_child = spawn_dummy();
        assert!(!insert_child_if_current(
            &slot,
            &generation,
            &shutdown,
            1,
            stale_child
        ));
        assert_eq!(
            slot.lock().unwrap().as_ref().map(|(g, c)| (*g, c.id())),
            Some((2, current_pid))
        );

        // Stale cleanup must not remove generation 2's child.
        kill_child_if_generation(&slot, 1);
        assert!(slot.lock().unwrap().is_some());

        // Matching generation cleanup removes it cleanly.
        kill_child_if_generation(&slot, 2);
        assert!(slot.lock().unwrap().is_none());

        #[cfg(all(target_os = "windows", target_pointer_width = "64"))]
        {
            assert_eq!(
                std::mem::size_of::<win_job::JobObjectExtendedLimitInformation>(),
                144
            );
            assert!(win_job::shared_kill_job().is_some());
        }
    }

    #[test]
    fn ssh_tunnel_rejects_control_chars_and_brackets_ipv6_remote_host() {
        let base = SshTunnelConfig {
            enabled: true,
            host: "example.com".to_string(),
            username: "sync".to_string(),
            remote_host: "::1".to_string(),
            ..Default::default()
        };
        assert!(validate_config(&base).is_ok());
        assert!(build_ssh_args(&base).contains(&"127.0.0.1:37890:[::1]:37890".to_string()));

        let bracketed = SshTunnelConfig {
            remote_host: "[::1]".to_string(),
            ..base.clone()
        };
        assert!(build_ssh_args(&bracketed).contains(&"127.0.0.1:37890:[::1]:37890".to_string()));

        for bad in [
            SshTunnelConfig {
                host: "example.com\nInjected".to_string(),
                ..base.clone()
            },
            SshTunnelConfig {
                username: "sync\r".to_string(),
                ..base.clone()
            },
            SshTunnelConfig {
                remote_host: "::1\0".to_string(),
                ..base.clone()
            },
            SshTunnelConfig {
                identity_file: "key\x1bfile".to_string(),
                ..base
            },
        ] {
            assert!(validate_config(&bad).is_err());
        }
    }

    #[test]
    fn apply_config_resets_reconnect_count() {
        let mgr = SshTunnelManager::new(SshTunnelConfig::default());
        mgr.runtime.lock().unwrap().reconnect_count = 7;
        mgr.apply_config(SshTunnelConfig::default());
        assert_eq!(mgr.status().reconnect_count, 0);
    }
}
