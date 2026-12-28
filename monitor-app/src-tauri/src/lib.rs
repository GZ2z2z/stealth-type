pub mod achievements;
pub mod catalog;
pub mod coach;
pub mod db;
pub mod ingest;
pub mod mini_http;
pub mod pools;
pub mod progression;
pub mod ssh_tunnel;
pub mod stats;
pub mod sync_client;
pub mod wordbanks;

use db::{get_data_dir, AppDb};
use ingest::{clear_history_atomic, poll_jsonl, start_http_server, DaemonGuard};
use stats::AppSettings;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager, State};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

fn diag_enabled() -> bool {
    static ENABLED: OnceLock<bool> = OnceLock::new();
    *ENABLED.get_or_init(|| {
        std::env::var("STEALTH_TYPE_DIAG")
            .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
            .unwrap_or(false)
    })
}

fn diag_log(label: &str, started: Instant) {
    if diag_enabled() {
        eprintln!(
            "[StealthType:diag] {}={:.2}ms",
            label,
            started.elapsed().as_secs_f64() * 1000.0
        );
    }
}

pub struct AppState {
    pub db: Arc<AppDb>,
    pub data_dir: PathBuf,
    pub daemon_guard: Option<Arc<DaemonGuard>>,
    pub poller_stop: Arc<AtomicBool>,
    pub poller_handle: Mutex<Option<thread::JoinHandle<()>>>,
    pub settings_lock: Arc<Mutex<()>>,
    pub ssh_tunnel: Arc<ssh_tunnel::SshTunnelManager>,
}

fn open_dir_in_os(dir: &Path) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = Command::new("explorer");
        c.arg(dir);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = Command::new("open");
        c.arg(dir);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = Command::new("xdg-open");
        c.arg(dir);
        c
    };
    cmd.spawn().map_err(|e| e.to_string())?;
    Ok(())
}

fn unique_timestamped_path(dir: &Path, prefix: &str, ext: &str) -> PathBuf {
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S-%3f");
    let candidate = dir.join(format!("{}-{}.{}", prefix, ts, ext));
    if !candidate.exists() {
        return candidate;
    }
    let suffix = &uuid::Uuid::new_v4().simple().to_string()[..6];
    dir.join(format!("{}-{}-{}.{}", prefix, ts, suffix, ext))
}

#[tauri::command]
async fn get_overview(
    state: State<'_, AppState>,
    range_days: u32,
) -> Result<stats::OverviewStats, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t0 = Instant::now();
        let res = stats::get_overview(&db, range_days);
        diag_log("get_overview", t0);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_finger_key_stats(
    state: State<'_, AppState>,
    range_days: Option<u32>,
) -> Result<stats::FingerKeyStats, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t0 = Instant::now();
        let res = stats::get_finger_key_stats(&db, range_days);
        diag_log("get_finger_key_stats", t0);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_wordbank_stats(state: State<'_, AppState>) -> Result<stats::WordbankOverview, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t0 = Instant::now();
        let res = stats::get_wordbank_stats(&db);
        diag_log("get_wordbank_stats", t0);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_sessions(
    state: State<'_, AppState>,
    limit: i64,
    offset: i64,
    source: Option<String>,
    bank_id: Option<String>,
) -> Result<Vec<stats::SessionSummaryRow>, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t0 = Instant::now();
        let res =
            stats::get_sessions(&db, limit, offset, source.as_deref(), bank_id.as_deref());
        diag_log("get_sessions", t0);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_session_detail(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Vec<stats::LineDetailRow>, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || stats::get_session_detail(&db, &session_id))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_settings(app: AppHandle, state: State<'_, AppState>) -> Result<AppSettings, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let mut settings = stats::get_settings(&db);
        if let Ok(enabled) = app.autolaunch().is_enabled() {
            settings.autostart = enabled;
        }
        Ok(settings)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    let db = state.db.clone();
    let settings_lock = state.settings_lock.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let _guard = settings_lock
            .lock()
            .map_err(|_| "settings lock poisoned".to_string())?;
        let normalized = stats::normalize_settings(&settings);
        let current_autostart = app
            .autolaunch()
            .is_enabled()
            .unwrap_or_else(|_| stats::get_settings(&db).autostart);
        let mut toggled = false;
        if current_autostart != normalized.autostart {
            if normalized.autostart {
                app.autolaunch()
                    .enable()
                    .map_err(|e| format!("启用开机自启失败: {}", e))?;
            } else {
                app.autolaunch()
                    .disable()
                    .map_err(|e| format!("关闭开机自启失败: {}", e))?;
            }
            toggled = true;
        }
        match stats::save_settings(&db, &normalized) {
            Ok(saved) => Ok(saved),
            Err(err) => {
                if toggled {
                    let rollback = if current_autostart {
                        app.autolaunch().enable()
                    } else {
                        app.autolaunch().disable()
                    };
                    if let Err(rb_err) = rollback {
                        eprintln!(
                            "[StealthType] failed to rollback autostart to {}: {}",
                            current_autostart, rb_err
                        );
                    }
                }
                Err(err)
            }
        }
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn open_data_dir(state: State<'_, AppState>) -> Result<(), String> {
    let dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || open_dir_in_os(&dir))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
fn get_data_dir_path(state: State<'_, AppState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

#[tauri::command]
async fn export_data(state: State<'_, AppState>, format: String) -> Result<String, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let content = stats::export_data(&db, &format)?;
        let ext = if format.eq_ignore_ascii_case("csv") {
            "csv"
        } else {
            "json"
        };
        let export_dir = data_dir.join("exports");
        fs::create_dir_all(&export_dir).map_err(|e| e.to_string())?;
        let dest = unique_timestamped_path(&export_dir, "stealth-type-report", ext);
        fs::write(&dest, content).map_err(|e| e.to_string())?;
        Ok(dest.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn backup_db(state: State<'_, AppState>) -> Result<String, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let backup_dir = data_dir.join("backups");
        fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;
        let dest = unique_timestamped_path(&backup_dir, "stats", "db");
        db.backup_to_path(&dest)?;
        Ok(dest.to_string_lossy().to_string())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<u64, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    let epoch = tauri::async_runtime::spawn_blocking(move || clear_history_atomic(&db, &data_dir))
        .await
        .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 0);
    Ok(epoch)
}

#[tauri::command]
async fn list_wordbanks(state: State<'_, AppState>) -> Result<Vec<wordbanks::WordbankMeta>, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || Ok(wordbanks::list_wordbanks(&db, &data_dir)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_wordbank_items(
    state: State<'_, AppState>,
    bank_id: String,
) -> Result<wordbanks::WordbankData, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        wordbanks::get_wordbank_items(&db, &data_dir, &bank_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_adaptive_coach_plan(
    state: State<'_, AppState>,
) -> Result<coach::AdaptiveCoachPlan, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || Ok(coach::build_adaptive_coach_plan(&db)))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_confusion_drill(
    expected: String,
    actual: String,
    lines: Option<usize>,
) -> Result<wordbanks::WordbankData, String> {
    tauri::async_runtime::spawn_blocking(move || {
        Ok(pools::build_confusion_drill(
            &expected,
            &actual,
            lines.unwrap_or(14),
        ))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn import_custom_wordbank(
    state: State<'_, AppState>,
    name: String,
    content: String,
    mode: String,
) -> Result<wordbanks::WordbankMeta, String> {
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        wordbanks::import_custom_wordbank(&data_dir, &name, &content, &mode)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn ingest_local_events(
    app: AppHandle,
    state: State<'_, AppState>,
    events: Vec<serde_json::Value>,
) -> Result<(), String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    let inserted = tauri::async_runtime::spawn_blocking(move || {
        ingest::ingest_local_events_batch(&db, &data_dir, &events)
    })
    .await
    .map_err(|e| e.to_string())??;
    if inserted > 0 {
        let _ = app.emit("stats-updated", inserted);
    }
    Ok(())
}

#[tauri::command]
async fn get_progression(
    state: State<'_, AppState>,
) -> Result<progression::ProgressionOverview, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let t0 = Instant::now();
        let res = progression::get_progression(&db);
        diag_log("get_progression", t0);
        res
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn claim_daily_checkin(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<progression::ClaimResult, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || progression::claim_daily_checkin(&db))
        .await
        .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn claim_reward(
    app: AppHandle,
    state: State<'_, AppState>,
    claim_key: String,
) -> Result<progression::ClaimResult, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::claim_reward(&db, &claim_key)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn claim_achievement_stages(
    app: AppHandle,
    state: State<'_, AppState>,
    family_id: String,
) -> Result<progression::ClaimResult, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::claim_achievement_stages(&db, &family_id)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn claim_all_rewards(
    app: AppHandle,
    state: State<'_, AppState>,
    scope: String,
) -> Result<progression::ClaimResult, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::claim_all_rewards(&db, &scope)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn purchase_reward_item(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
) -> Result<progression::ProgressionOverview, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::purchase_reward_item(&db, &item_id)
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn equip_reward_item(
    app: AppHandle,
    state: State<'_, AppState>,
    item_id: String,
    slot: Option<String>,
) -> Result<progression::ProgressionOverview, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::equip_reward_item(&db, &item_id, slot.as_deref())
    })
    .await
    .map_err(|e| e.to_string())??;
    let _ = app.emit("stats-updated", 1);
    Ok(result)
}

#[tauri::command]
async fn get_rank_exam(
    state: State<'_, AppState>,
    target_tier_id: String,
) -> Result<progression::RankExamSession, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    tauri::async_runtime::spawn_blocking(move || {
        progression::get_rank_exam(&db, &data_dir, &target_tier_id)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn submit_rank_exam(
    app: AppHandle,
    state: State<'_, AppState>,
    submission: progression::RankExamSubmission,
) -> Result<progression::RankExamResult, String> {
    let db = state.db.clone();
    let result = tauri::async_runtime::spawn_blocking(move || {
        progression::submit_rank_exam(&db, &submission)
    })
    .await
    .map_err(|e| e.to_string())??;
    if result.passed {
        let _ = app.emit("stats-updated", 1);
    }
    Ok(result)
}

#[tauri::command]
async fn get_sync_status(state: State<'_, AppState>) -> Result<sync_client::SyncStatus, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || sync_client::get_sync_status(&db))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn update_sync_config(
    state: State<'_, AppState>,
    config: sync_client::SyncConfig,
) -> Result<sync_client::SyncStatus, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || sync_client::update_sync_config(&db, config))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn test_sync_connection(
    server_url: String,
    token: String,
) -> Result<sync_client::SyncTestResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        sync_client::test_sync_connection(&server_url, &token)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn sync_now(
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<sync_client::SyncRunResult, String> {
    let db = state.db.clone();
    let data_dir = state.data_dir.clone();
    let result = tauri::async_runtime::spawn_blocking(move || sync_client::sync_now(&db, &data_dir))
        .await
        .map_err(|e| e.to_string())??;
    if result.pulled > 0 || result.progression_merged || result.epoch_realigned {
        let _ = app.emit("stats-updated", result.pulled.max(1));
    }
    Ok(result)
}

#[tauri::command]
fn get_ssh_tunnel_status(state: State<'_, AppState>) -> ssh_tunnel::SshTunnelStatus {
    state.ssh_tunnel.status()
}

#[tauri::command]
async fn update_ssh_tunnel_config(
    state: State<'_, AppState>,
    config: ssh_tunnel::SshTunnelConfig,
) -> Result<ssh_tunnel::SshTunnelStatus, String> {
    let db = state.db.clone();
    let mgr = state.ssh_tunnel.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let saved = ssh_tunnel::save_config(&db, &config)?;
        mgr.apply_config(saved);
        Ok(mgr.status())
    })
    .await
    .map_err(|e| e.to_string())?
}

// The webview sets its small title-bar icon. Windows also asks for ICON_BIG
// when building large task switcher tiles. Load the shared Tauri EXE resource.
#[cfg(windows)]
fn set_large_window_icon(app: &AppHandle) {
    use windows_sys::Win32::{
        System::LibraryLoader::GetModuleHandleW,
        UI::WindowsAndMessaging::{LoadImageW, SendMessageW, ICON_BIG, IMAGE_ICON, LR_SHARED, WM_SETICON},
    };
    let Some(window) = app.get_webview_window("main") else { return };
    let Ok(hwnd) = window.hwnd() else { return };
    // SAFETY: hwnd belongs to the live main window. LR_SHARED keeps the icon
    // valid for the lifetime of the module without manual handle destruction.
    unsafe {
        let module = GetModuleHandleW(std::ptr::null());
        if module.is_null() {
            return;
        }
        let icon = LoadImageW(module, 32512usize as *const u16, IMAGE_ICON, 64, 64, LR_SHARED);
        if !icon.is_null() {
            SendMessageW(hwnd.0, WM_SETICON, ICON_BIG as usize, icon as isize);
        }
    }
}

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let boot_start = Instant::now();

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_updater::Builder::new().build())
        .setup(move |app| {
            let data_dir = get_data_dir();
            let db_t0 = Instant::now();
            let db = Arc::new(AppDb::open_in_dir(&data_dir).expect("failed to open stats.db"));
            diag_log("db_open", db_t0);

            if let Ok(ep) = db.get_reset_epoch() {
                let disk_ep = fs::read_to_string(data_dir.join("reset-epoch"))
                    .ok()
                    .and_then(|s| s.trim().parse::<u64>().ok());
                if disk_ep.is_none_or(|d| d < ep) {
                    if let Err(err) = ingest::write_reset_epoch(&data_dir, ep) {
                        eprintln!(
                            "[StealthType] warning: failed to reconcile reset-epoch file: {}",
                            err
                        );
                    }
                }
            }

            let handle = app.handle().clone();
            let guard = match start_http_server(db.clone(), data_dir.clone(), Some(handle.clone()))
            {
                Ok((_, _, g)) => Some(Arc::new(g)),
                Err(err) => {
                    eprintln!(
                        "[StealthType] failed to start local ingest HTTP server: {}",
                        err
                    );
                    let _ = fs::remove_file(data_dir.join("daemon.json"));
                    None
                }
            };

            let poller_stop = Arc::new(AtomicBool::new(false));
            let initial_ssh = ssh_tunnel::load_config(&db);
            let ssh_tunnel_mgr = ssh_tunnel::SshTunnelManager::new(initial_ssh);

            // Background JSONL catchup poller (runs immediate non-blocking initial catchup,
            // then polls every 1s in 200ms interruptible slices for clean shutdown).
            let db_poll = db.clone();
            let dir_poll = data_dir.clone();
            let handle_poll = handle.clone();
            let stop_poll = poller_stop.clone();
            let poller_handle = thread::spawn(move || {
                while !stop_poll.load(Ordering::SeqCst) {
                    if let Ok(n) = poll_jsonl(&db_poll, &dir_poll) {
                        if n > 0 && !stop_poll.load(Ordering::SeqCst) {
                            let _ = handle_poll.emit("stats-updated", n);
                        }
                    }
                    for _ in 0..5 {
                        if stop_poll.load(Ordering::SeqCst) {
                            break;
                        }
                        thread::sleep(Duration::from_millis(200));
                    }
                }
            });

            app.manage(AppState {
                db: db.clone(),
                data_dir: data_dir.clone(),
                daemon_guard: guard,
                poller_stop,
                poller_handle: Mutex::new(Some(poller_handle)),
                settings_lock: Arc::new(Mutex::new(())),
                ssh_tunnel: ssh_tunnel_mgr,
            });

            // Warm gzipped wordbank pools off the UI thread so first tab opens stay instant.
            thread::spawn(|| {
                pools::warm_all_pools();
            });

            #[cfg(windows)]
            set_large_window_icon(&handle);
            let show_t0 = Instant::now();
            show_main_window(&handle);
            diag_log("window_show", show_t0);
            diag_log("boot_to_show", boot_start);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_overview,
            get_finger_key_stats,
            get_wordbank_stats,
            get_sessions,
            get_session_detail,
            get_settings,
            update_settings,
            open_data_dir,
            get_data_dir_path,
            export_data,
            backup_db,
            clear_history,
            list_wordbanks,
            get_wordbank_items,
            get_adaptive_coach_plan,
            get_confusion_drill,
            import_custom_wordbank,
            ingest_local_events,
            get_progression,
            claim_daily_checkin,
            claim_reward,
            claim_achievement_stages,
            claim_all_rewards,
            purchase_reward_item,
            equip_reward_item,
            get_rank_exam,
            submit_rank_exam,
            get_sync_status,
            update_sync_config,
            test_sync_connection,
            sync_now,
            get_ssh_tunnel_status,
            update_ssh_tunnel_config,
        ])
        .build(tauri::generate_context!())
        .expect("error while building StealthType monitor")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    state.poller_stop.store(true, Ordering::SeqCst);
                    state.ssh_tunnel.stop();
                    if let Some(ref guard) = state.daemon_guard {
                        guard.cleanup();
                    }
                    if let Ok(mut slot) = state.poller_handle.lock() {
                        if let Some(handle) = slot.take() {
                            let _ = handle.join();
                        }
                    }
                    let _ = state.db.wal_checkpoint();
                }
            }
        });
}
