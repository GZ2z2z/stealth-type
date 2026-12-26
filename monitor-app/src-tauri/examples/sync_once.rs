//! Manual sync for an already configured profile. No credentials on the command line.
use stealth_type_monitor_lib::{
    db::{get_data_dir, AppDb},
    ingest::poll_jsonl,
    sync_client::{get_sync_config, sync_now, test_sync_connection},
};

fn main() -> Result<(), String> {
    let dir = get_data_dir();
    if !dir.join("stats.db").is_file() || dir.join("daemon.json").exists() {
        return Err("请先退出桌面端，并确认此目录已配置同步".into());
    }
    let db = AppDb::open_in_dir(&dir)?;
    let config = get_sync_config(&db)?;
    if !config.enabled || config.token.is_empty() {
        return Err("请先在桌面端配置并启用同步".into());
    }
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
        result.pushed, result.pulled, result.duplicates,
        result.status.pending_outbox, result.status.last_pulled_seq
    );
    Ok(())
}
