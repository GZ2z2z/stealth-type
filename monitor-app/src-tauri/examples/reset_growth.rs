//! Explicit maintenance utility. Run with the desktop app closed.
use std::fs;
use std::net::{SocketAddr, TcpStream};
use std::path::Path;
use std::time::Duration;
use stealth_type_monitor_lib::{
    db::{get_data_dir, AppDb},
    progression::{get_progression, reset_growth},
};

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
    if port == 0 {
        return false;
    }
    let addr = SocketAddr::from(([127, 0, 0, 1], port));
    TcpStream::connect_timeout(&addr, Duration::from_millis(250)).is_ok()
}

fn main() -> Result<(), String> {
    let dir = get_data_dir();
    if !dir.join("stats.db").is_file() || is_daemon_running(&dir) {
        return Err("请先关闭桌面端，并确认数据目录已有 stats.db".into());
    }
    let db = AppDb::open_in_dir(&dir)?;
    let before = get_progression(&db)?;
    println!(
        "{} {} · {} RP · {} 积分",
        before.rank.tier_name, before.rank.division, before.total_xp, before.coins
    );
    if std::env::args().nth(1).as_deref() != Some("--confirm") {
        println!("当前为预览（dry-run）模式，未执行成长重置。如需正式执行，请传入参数：--confirm");
        return Ok(());
    }
    let folder = dir.join("backups");
    fs::create_dir_all(&folder).map_err(|e| e.to_string())?;
    let dest = folder.join(format!(
        "before-growth-reset-{}.db",
        chrono::Local::now().timestamp_millis()
    ));
    db.backup_to_path(&dest)?;
    println!("备份 {}", dest.display());
    let after = reset_growth(&db)?;
    println!(
        "{} {} · {} RP · {} 积分 · {} 待领",
        after.rank.tier_name,
        after.rank.division,
        after.total_xp,
        after.coins,
        after.unclaimed_count
    );
    Ok(())
}
