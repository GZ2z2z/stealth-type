//! Explicit maintenance utility. Run with the desktop app closed.
use std::fs;
use stealth_type_monitor_lib::{
    db::{get_data_dir, AppDb},
    progression::{get_progression, reset_growth},
};

fn main() -> Result<(), String> {
    let dir = get_data_dir();
    if !dir.join("stats.db").is_file() || dir.join("daemon.json").exists() {
        return Err("请先关闭桌面端，并确认数据目录已有 stats.db".into());
    }
    let db = AppDb::open_in_dir(&dir)?;
    let before = get_progression(&db)?;
    println!(
        "{} {} · {} RP · {} 积分",
        before.rank.tier_name, before.rank.division, before.total_xp, before.coins
    );
    if std::env::args().nth(1).as_deref() != Some("--confirm") {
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
