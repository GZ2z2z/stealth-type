use std::process::ExitCode;
use std::sync::{Arc, OnceLock};
use stealth_type_server::db::SyncDb;
use stealth_type_server::http::{start_server, ServerHandle, SERVER_VERSION};
use stealth_type_server::{load_or_create_token, CliAction, DailyLogger, ServerConfig};

static SHUTDOWN_HANDLE: OnceLock<Arc<ServerHandle>> = OnceLock::new();

#[cfg(windows)]
fn install_signal_handler() {
    extern "system" {
        fn SetConsoleCtrlHandler(
            handler: Option<unsafe extern "system" fn(u32) -> i32>,
            add: i32,
        ) -> i32;
    }

    unsafe extern "system" fn on_ctrl(_ctrl_type: u32) -> i32 {
        if let Some(handle) = SHUTDOWN_HANDLE.get() {
            handle.signal_stop();
            return 1;
        }
        0
    }

    unsafe {
        let _ = SetConsoleCtrlHandler(Some(on_ctrl), 1);
    }
}

#[cfg(not(windows))]
fn install_signal_handler() {}

fn main() -> ExitCode {
    let cfg = match ServerConfig::from_env_and_args() {
        Ok(CliAction::Run(cfg)) => cfg,
        Ok(CliAction::ShowHelp) => {
            println!("{}", ServerConfig::usage_text());
            return ExitCode::SUCCESS;
        }
        Ok(CliAction::ShowVersion) => {
            println!("stealth-type-server {}", SERVER_VERSION);
            return ExitCode::SUCCESS;
        }
        Err(err) => {
            eprintln!("error: {}", err);
            return ExitCode::from(2);
        }
    };

    let logger = match DailyLogger::new(cfg.log_dir.clone(), true) {
        Ok(l) => Arc::new(l),
        Err(err) => {
            eprintln!("error: {}", err);
            return ExitCode::FAILURE;
        }
    };

    let token = match load_or_create_token(&cfg.data_dir, cfg.token_override.as_deref()) {
        Ok(t) => t,
        Err(err) => {
            logger.error(&format!("token initialization failed: {}", err));
            return ExitCode::FAILURE;
        }
    };

    let db = match SyncDb::open_in_dir(&cfg.data_dir) {
        Ok(db) => Arc::new(db),
        Err(err) => {
            logger.error(&format!("database initialization failed: {}", err));
            return ExitCode::FAILURE;
        }
    };

    let handle = match start_server(&cfg.bind, Arc::clone(&db), token.value, Arc::clone(&logger)) {
        Ok(h) => Arc::new(h),
        Err(err) => {
            logger.error(&format!("http server start failed: {}", err));
            return ExitCode::FAILURE;
        }
    };
    let _ = SHUTDOWN_HANDLE.set(Arc::clone(&handle));
    install_signal_handler();

    // Never log the raw token value to rotating logs; only record its source/file path.
    let token_notice = match &token.token_file_path {
        Some(path) if token.newly_generated => {
            format!("generated new 64-hex token at {}", path.display())
        }
        Some(path) => format!("loaded token from {}", path.display()),
        None => format!("using token from {}", token.source_label),
    };
    logger.info(&format!(
        "stealth-type-server v{} listening on http://{} | db={} | logs={} | {}",
        SERVER_VERSION,
        handle.addr(),
        db.db_path.display(),
        logger.current_log_path().display(),
        token_notice
    ));

    handle.wait();
    if let Err(err) = db.checkpoint_wal() {
        logger.warn(&format!("shutdown wal checkpoint failed: {}", err));
    }
    logger.info("stealth-type-server stopped cleanly");
    ExitCode::SUCCESS
}
