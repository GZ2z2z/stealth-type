pub mod db;
pub mod ingest;
pub mod stats;
pub mod wordbanks;

use db::{get_data_dir, AppDb};
use ingest::{clear_history_atomic, poll_jsonl, start_http_server, DaemonGuard};
use stats::AppSettings;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::Duration;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Emitter, Manager, State, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

pub struct AppState {
    pub db: Arc<AppDb>,
    pub data_dir: PathBuf,
    pub daemon_guard: Option<Arc<DaemonGuard>>,
    pub poller_stop: Arc<AtomicBool>,
    pub close_to_tray: Arc<AtomicBool>,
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
    tauri::async_runtime::spawn_blocking(move || stats::get_overview(&db, range_days))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_finger_key_stats(
    state: State<'_, AppState>,
    range_days: Option<u32>,
) -> Result<stats::FingerKeyStats, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || stats::get_finger_key_stats(&db, range_days))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_wordbank_stats(state: State<'_, AppState>) -> Result<stats::WordbankOverview, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || stats::get_wordbank_stats(&db))
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
async fn get_sessions(
    state: State<'_, AppState>,
    limit: u32,
    offset: u32,
) -> Result<Vec<stats::SessionSummaryRow>, String> {
    let db = state.db.clone();
    tauri::async_runtime::spawn_blocking(move || stats::get_sessions(&db, limit, offset))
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
    let close_to_tray = state.close_to_tray.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let normalized = stats::normalize_settings(&settings);
        let current_autostart = app
            .autolaunch()
            .is_enabled()
            .unwrap_or_else(|_| stats::get_settings(&db).autostart);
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
        }
        let saved = stats::save_settings(&db, &normalized)?;
        close_to_tray.store(saved.close_to_tray, Ordering::Relaxed);
        Ok(saved)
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

fn show_main_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.show();
        let _ = window.unminimize();
        let _ = window.set_focus();
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = get_data_dir();
    let db = Arc::new(AppDb::open_in_dir(&data_dir).expect("failed to open stats.db"));
    let initial_close_to_tray = stats::get_settings(&db).close_to_tray;

    tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }))
        .plugin(tauri_plugin_autostart::init(
            MacosLauncher::LaunchAgent,
            Some(vec!["--hidden"]),
        ))
        .setup(move |app| {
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
            let close_to_tray = Arc::new(AtomicBool::new(initial_close_to_tray));

            app.manage(AppState {
                db: db.clone(),
                data_dir: data_dir.clone(),
                daemon_guard: guard,
                poller_stop: poller_stop.clone(),
                close_to_tray,
            });

            // Background JSONL catchup poller (runs immediate non-blocking initial catchup,
            // then polls every 1s in 200ms interruptible slices for clean shutdown).
            let db_poll = db.clone();
            let dir_poll = data_dir.clone();
            let handle_poll = handle.clone();
            let stop_poll = poller_stop.clone();
            thread::spawn(move || {
                while !stop_poll.load(Ordering::SeqCst) {
                    if let Ok(n) = poll_jsonl(&db_poll, &dir_poll) {
                        if n > 0 {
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

            // System tray
            let show_item = MenuItem::with_id(app, "show", "显示主窗口", true, None::<&str>)?;
            let dir_item = MenuItem::with_id(app, "open_dir", "打开数据目录", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &dir_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("StealthType 打字监控")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "show" => show_main_window(app),
                    "open_dir" => {
                        let dir = app.state::<AppState>().data_dir.clone();
                        let _ = open_dir_in_os(&dir);
                    }
                    "quit" => {
                        app.exit(0);
                    }
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        show_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app)?;

            // Window starts hidden in tauri.conf.json to prevent startup flash in --hidden autostart mode.
            let start_hidden = std::env::args().any(|a| a == "--hidden");
            if !start_hidden {
                show_main_window(&handle);
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<AppState>();
                if state.close_to_tray.load(Ordering::Relaxed) {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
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
            ingest_local_events,
        ])
        .build(tauri::generate_context!())
        .expect("error while building StealthType monitor")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    state.poller_stop.store(true, Ordering::SeqCst);
                    if let Some(ref guard) = state.daemon_guard {
                        guard.cleanup();
                    }
                    let _ = state.db.wal_checkpoint();
                }
            }
        });
}
