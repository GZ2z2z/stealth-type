//! Manual sync for an already configured profile. No credentials on the command line.
use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::thread;
use std::time::{Duration, Instant};
use stealth_type_monitor_lib::{
    db::{get_data_dir, AppDb},
    ingest::poll_jsonl,
    ssh_tunnel,
    sync_client::{get_sync_config, sync_now, test_sync_connection},
};

fn is_local_port_open(port: u16) -> bool {
    if port == 0 {
        return false;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn is_daemon_running(dir: &Path) -> bool {
    let Ok(raw) = fs::read_to_string(dir.join("daemon.json")) else {
        return false;
    };
    let Ok(val) = serde_json::from_str::<serde_json::Value>(&raw) else {
        return false;
    };
    let Some(port) = val
        .get("port")
        .and_then(|v| v.as_u64())
        .and_then(|p| u16::try_from(p).ok())
    else {
        return false;
    };
    is_local_port_open(port)
}

fn main() -> Result<(), String> {
    let dir = get_data_dir();
    if !dir.join("stats.db").is_file() || is_daemon_running(&dir) {
        return Err("请先退出桌面端，并确认此目录已配置同步".into());
    }
    let db = AppDb::open_in_dir(&dir)?;
    let config = get_sync_config(&db)?;
    if !config.enabled || config.token.trim().is_empty() {
        return Err("请先在桌面端配置并启用同步".into());
    }

    let ssh_cfg = ssh_tunnel::load_config(&db);
    let tunnel_mgr = if ssh_cfg.enabled && !is_local_port_open(ssh_cfg.local_port) {
        println!(
            "正在启动 SSH 隧道（127.0.0.1:{} -> {}:{})...",
            ssh_cfg.local_port, ssh_cfg.remote_host, ssh_cfg.remote_port
        );
        let mgr = ssh_tunnel::SshTunnelManager::new(ssh_cfg);
        let deadline = Instant::now() + Duration::from_secs(8);
        let mut connected = false;
        while Instant::now() < deadline {
            let st = mgr.status();
            if st.state == "connected" {
                connected = true;
                println!("SSH 隧道已连接。");
                break;
            }
            if st.state == "error" || st.state == "disabled" {
                let err_msg = st.last_error.unwrap_or(st.message);
                mgr.stop();
                return Err(format!("SSH 隧道启动失败: {}", err_msg));
            }
            thread::sleep(Duration::from_millis(150));
        }
        if !connected {
            let st = mgr.status();
            mgr.stop();
            return Err(format!(
                "等待 SSH 隧道连接超时（状态：{}，信息：{}）",
                st.state,
                st.last_error.unwrap_or(st.message)
            ));
        }
        Some(mgr)
    } else {
        None
    };

    let outcome = (|| -> Result<(), String> {
        let health = test_sync_connection(&config.server_url, &config.token)?;
        if !health.ok || !health.authenticated {
            return Err(health.message);
        }
        poll_jsonl(&db, &dir)?;
        let result = sync_now(&db, &dir)?;
        if !result.ok {
            return Err(result.message);
        }
        println!(
            "uploaded={} received={} duplicates={} pending={} cursor={}",
            result.pushed,
            result.pulled,
            result.duplicates,
            result.status.pending_outbox,
            result.status.last_pulled_seq
        );
        Ok(())
    })();

    if let Some(mgr) = tunnel_mgr {
        mgr.stop();
    }
    outcome
}
