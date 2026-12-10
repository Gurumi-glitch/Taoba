//! Tauri app: registers the commands the UI calls and starts the window.

mod commands;
mod logging;

/// Builds and runs the app until its last window closes.
///
/// # Errors
///
/// Returns the Tauri error when the window or the runtime cannot start.
pub fn run() -> tauri::Result<()> {
    logging::init();
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![commands::app_info])
        .run(tauri::generate_context!())
}

#[cfg(mobile)]
#[tauri::mobile_entry_point]
fn mobile_main() {
    if let Err(err) = run() {
        tracing::error!("app failed to start: {err}");
    }
}
