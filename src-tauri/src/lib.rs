//! Tauri app: registers the commands the UI calls, the ebus client, the
//! checks, the trip changes, the device cache and the Favorites they share
//! and, on phones, the location plugin, and starts the window.

mod checks;
mod commands;
mod device_cache;
mod domain;
mod ebus;
mod favorites;
mod trip_changes;

use tauri::Manager;

/// Builds and runs the app until its last window closes.
///
/// # Errors
///
/// Returns the Tauri error when the window or the runtime cannot start.
pub fn run() -> tauri::Result<()> {
    with_location(tauri::Builder::default())
        .setup(|app| {
            let home = reqwest::Url::parse(ebus::HOME)?;
            let clock = std::sync::Arc::new(ebus::schedule::SystemClock::default());
            app.manage(ebus::Client::new(home, clock)?);
            app.manage(checks::Checks::default());
            app.manage(trip_changes::TripChanges::default());
            let cache_dir = app.path().app_cache_dir()?;
            app.manage(device_cache::DeviceCache::new(cache_dir));
            app.manage(favorites::Favorites::new(&app.path().app_data_dir()?));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::nearby,
            commands::station,
            commands::route,
            commands::check_route,
            commands::evidence,
            commands::route_line,
            commands::stations,
            commands::routes,
            commands::favorites,
            commands::add_favorite,
            commands::remove_favorite,
            commands::favorite_times
        ])
        .run(tauri::generate_context!())
}

/// Adds the location plugin. Its desktop build answers a made-up position,
/// so desktop goes without it and the UI finds no location source.
#[cfg(mobile)]
fn with_location(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder.plugin(tauri_plugin_geolocation::init())
}

#[cfg(desktop)]
fn with_location(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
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
