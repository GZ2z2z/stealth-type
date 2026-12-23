pub mod db;
pub mod ingest;
pub mod stats;

use db::{get_data_dir, AppDb};
use ingest::{clear_history_atomic, poll_jsonl, start_http_server, DaemonGuard};
use stats::AppSettings;
use std::fs;
use std::path::PathBuf;
use std::process::Command;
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
}

#[tauri::command]
fn get_overview(state: State<'_, AppState>, range_days: u32) -> Result<stats::OverviewStats, String> {
    stats::get_overview(&state.db, range_days)
}

#[tauri::command]
fn get_finger_key_stats(
    state: State<'_, AppState>,
    range_days: Option<u32>,
) -> Result<stats::FingerKeyStats, String> {
    stats::get_finger_key_stats(&state.db, range_days)
}

#[tauri::command]
fn get_wordbank_stats(state: State<'_, AppState>) -> Result<stats::WordbankOverview, String> {
    stats::get_wordbank_stats(&state.db)
}

#[tauri::command]
fn get_sessions(
    state: State<'_, AppState>,
    limit: u32,
    offset: u32,
) -> Result<Vec<stats::SessionSummaryRow>, String> {
    stats::get_sessions(&state.db, limit, offset)
}

#[tauri::command]
fn get_session_detail(
    state: State<'_, AppState>,
    session_id: String,
) -> Result<Vec<stats::LineDetailRow>, String> {
    stats::get_session_detail(&state.db, &session_id)
}

#[tauri::command]
fn get_settings(app: AppHandle, state: State<'_, AppState>) -> AppSettings {
    let mut settings = stats::get_settings(&state.db);
    if let Ok(enabled) = app.autolaunch().is_enabled() {
        settings.autostart = enabled;
    }
    settings
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: AppSettings,
) -> Result<AppSettings, String> {
    stats::save_settings(&state.db, &settings)?;
    if settings.autostart {
        let _ = app.autolaunch().enable();
    } else {
        let _ = app.autolaunch().disable();
    }
    Ok(settings)
}

#[tauri::command]
fn open_data_dir(state: State<'_, AppState>) -> Result<(), String> {
    let _ = fs::create_dir_all(&state.data_dir);
    Command::new("explorer")
        .arg(&state.data_dir)
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
fn get_data_dir_path(state: State<'_, AppState>) -> String {
    state.data_dir.to_string_lossy().to_string()
}

#[tauri::command]
fn export_data(state: State<'_, AppState>, format: String) -> Result<String, String> {
    let content = stats::export_data(&state.db, &format)?;
    let ext = if format.eq_ignore_ascii_case("csv") { "csv" } else { "json" };
    let export_dir = state.data_dir.join("exports");
    fs::create_dir_all(&export_dir).map_err(|e| e.to_string())?;
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let dest = export_dir.join(format!("stealth-type-report-{}.{}", ts, ext));
    fs::write(&dest, content).map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
fn backup_db(state: State<'_, AppState>) -> Result<String, String> {
    let backup_dir = state.data_dir.join("backups");
    fs::create_dir_all(&backup_dir).map_err(|e| e.to_string())?;
    let ts = chrono::Local::now().format("%Y%m%d-%H%M%S");
    let dest = backup_dir.join(format!("stats-{}.db", ts));
    let conn = state.db.conn.lock().expect("db mutex poisoned");
    let dest_str = dest.to_string_lossy().replace('\'', "''");
    conn.execute_batch(&format!("VACUUM INTO '{}';", dest_str))
        .map_err(|e| e.to_string())?;
    Ok(dest.to_string_lossy().to_string())
}

#[tauri::command]
fn clear_history(app: AppHandle, state: State<'_, AppState>) -> Result<u64, String> {
    let epoch = clear_history_atomic(&state.db, &state.data_dir)?;
    let _ = app.emit("stats-updated", 0);
    Ok(epoch)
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
    let _ = poll_jsonl(&db, &data_dir);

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
            let guard = start_http_server(db.clone(), data_dir.clone(), Some(handle.clone()))
                .ok()
                .map(|(_, _, g)| Arc::new(g));

            app.manage(AppState {
                db: db.clone(),
                data_dir: data_dir.clone(),
                daemon_guard: guard,
            });

            // Background JSONL catchup poller (handles offline VS Code writes or missed HTTP pushes)
            let db_poll = db.clone();
            let dir_poll = data_dir.clone();
            let handle_poll = handle.clone();
            thread::spawn(move || loop {
                thread::sleep(Duration::from_secs(1));
                if let Ok(n) = poll_jsonl(&db_poll, &dir_poll) {
                    if n > 0 {
                        let _ = handle_poll.emit("stats-updated", n);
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
                        let _ = fs::create_dir_all(&dir);
                        let _ = Command::new("explorer").arg(dir).spawn();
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

            // Start hidden if launched with --hidden (autostart)
            if std::env::args().any(|a| a == "--hidden") {
                if let Some(w) = app.get_webview_window("main") {
                    let _ = w.hide();
                }
            }

            Ok(())
        })
        .on_window_event(|window, event| {
            if let WindowEvent::CloseRequested { api, .. } = event {
                let state = window.app_handle().state::<AppState>();
                let settings = stats::get_settings(&state.db);
                if settings.close_to_tray {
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
        ])
        .build(tauri::generate_context!())
        .expect("error while building StealthType monitor")
        .run(|app_handle, event| {
            if let tauri::RunEvent::Exit = event {
                if let Some(state) = app_handle.try_state::<AppState>() {
                    if let Some(ref guard) = state.daemon_guard {
                        guard.cleanup();
                    }
                }
            }
        });
}
