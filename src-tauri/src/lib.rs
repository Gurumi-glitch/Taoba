mod basemap;
mod checks;
mod commands;
mod device_cache;
mod domain;
mod ebus;
mod favorites;
mod trip_changes;

use tauri::Manager;

pub fn run() -> tauri::Result<()> {
    let filter = tracing_subscriber::EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| tracing_subscriber::EnvFilter::new("warn"));
    tracing_subscriber::fmt()
        .with_env_filter(filter)
        .with_writer(std::io::stderr)
        .init();
    with_location(tauri::Builder::default())
        .setup(|app| {
            let home = reqwest::Url::parse(ebus::HOME)?;
            let clock = std::sync::Arc::new(ebus::schedule::SystemClock::default());
            app.manage(ebus::Client::new(home, clock)?);
            app.manage(checks::Checks::default());
            app.manage(trip_changes::TripChanges::default());
            let cache_dir = app.path().app_cache_dir()?;
            let nlsc = basemap::NLSC_WMTS.to_owned();
            app.manage(basemap::Tiles::new(nlsc, &cache_dir)?);
            app.manage(device_cache::DeviceCache::new(cache_dir));
            app.manage(favorites::Favorites::new(&app.path().app_data_dir()?));
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol(basemap::SCHEME, |ctx, request, responder| {
            let app = ctx.app_handle().clone();
            let path = request.uri().path().to_owned();
            tauri::async_runtime::spawn(async move {
                let tiles = app.state::<basemap::Tiles>();
                responder.respond(tiles.respond(&path).await);
            });
        })
        .invoke_handler(tauri::generate_handler![
            commands::app_info,
            commands::log_warning,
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
    #[cfg(target_os = "android")]
    paranoid_android::init(env!("CARGO_PKG_NAME"));
    if let Err(err) = run() {
        tracing::error!("app failed to start: {err}");
    }
}
