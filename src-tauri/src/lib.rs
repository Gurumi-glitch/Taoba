//! Tauri app: registers the commands the UI calls and the ebus client they
//! share, and starts the window.

mod commands;
mod domain;
mod ebus;

use tauri::Manager;

/// Builds and runs the app until its last window closes.
///
/// # Errors
///
/// Returns the Tauri error when the window or the runtime cannot start.
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default()
        .setup(|app| {
            let home = reqwest::Url::parse(ebus::HOME)?;
            app.manage(ebus::Client::new(home)?);
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::station
        ])
        .run(tauri::generate_context!())
}

#[cfg(mobile)]
#[tauri::mobile_entry_point]
fn mobile_main() {
    // Without a subscriber the error below reaches no log, logcat included.
    #[cfg(target_os = "android")]
    paranoid_android::init(env!("CARGO_PKG_NAME"));
    if let Err(err) = run() {
        tracing::error!("app failed to start: {err}");
    }
}
