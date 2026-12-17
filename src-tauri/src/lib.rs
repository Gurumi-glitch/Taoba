mod basemap;
mod checks;
mod commands;
mod device_cache;
mod domain;
mod ebus;
mod favorites;
#[cfg(test)]
mod idle_connections;
mod report;
mod requests;
mod timetables;
mod trip_changes;

use tauri::Manager;

#[derive(Debug, thiserror::Error)]
enum EndpointError {
    #[error("invalid URL: {0}")]
    Parse(String),
    #[cfg(debug_assertions)]
    #[error("{name} must be an http://127.0.0.1 or http://localhost URL ending with '/': {value}")]
    NotLoopback { name: &'static str, value: String },
}

fn parse_url(raw: &str) -> Result<reqwest::Url, EndpointError> {
    reqwest::Url::parse(raw).map_err(|err| EndpointError::Parse(err.to_string()))
}

#[cfg(debug_assertions)]
fn parse_override(
    name: &'static str,
    raw: Option<&str>,
    default: &str,
) -> Result<reqwest::Url, EndpointError> {
    let Some(value) = raw.filter(|s| !s.is_empty()) else {
        return parse_url(default);
    };
    let parsed = parse_url(value)?;
    let is_loopback = parsed.scheme() == "http"
        && matches!(parsed.host_str(), Some("127.0.0.1" | "localhost"))
        && parsed.path().ends_with('/');
    if !is_loopback {
        return Err(EndpointError::NotLoopback {
            name,
            value: value.to_owned(),
        });
    }
    Ok(parsed)
}

#[cfg(debug_assertions)]
fn ebus_home() -> Result<reqwest::Url, EndpointError> {
    let raw = std::env::var("TAOBA_EBUS_HOME").ok();
    parse_override("TAOBA_EBUS_HOME", raw.as_deref(), ebus::HOME)
}

#[cfg(not(debug_assertions))]
fn ebus_home() -> Result<reqwest::Url, EndpointError> {
    parse_url(ebus::HOME)
}

#[cfg(debug_assertions)]
fn nlsc_wmts() -> Result<String, EndpointError> {
    let raw = std::env::var("TAOBA_NLSC_WMTS").ok();
    Ok(parse_override("TAOBA_NLSC_WMTS", raw.as_deref(), basemap::NLSC_WMTS)?.into())
}

#[cfg(not(debug_assertions))]
fn nlsc_wmts() -> Result<String, EndpointError> {
    Ok(basemap::NLSC_WMTS.to_owned())
}

pub fn run() -> tauri::Result<()> {
    with_location(tauri::Builder::default())
        .setup(|app| {
            let home = ebus_home()?;
            let clock = std::sync::Arc::new(ebus::schedule::SystemClock);
            app.manage(ebus::Client::new(home, clock)?);
            app.manage(checks::Checks::default());
            app.manage(trip_changes::TripChanges::default());
            app.manage(timetables::Timetables::default());
            app.manage(requests::Requests::default());
            let cache_dir = app.path().app_cache_dir()?;
            let nlsc = nlsc_wmts()?;
            app.manage(basemap::Tiles::new(nlsc, &cache_dir)?);
            app.manage(device_cache::DeviceCache::new(cache_dir));
            app.manage(favorites::Store::new(&app.path().app_data_dir()?));
            app.manage(report::Reporter::new(parse_url(report::REPORT_URL)?)?);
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
            commands::cancel,
            commands::nearby,
            commands::station,
            commands::route,
            commands::check_route,
            commands::evidence,
            commands::timetable,
            commands::route_line,
            commands::stations,
            commands::routes,
            commands::unlisted_routes,
            commands::favorites,
            commands::add_favorite,
            commands::remove_favorite,
            commands::add_route_favorite,
            commands::remove_route_favorite,
            commands::favorite_times,
            commands::send_report
        ])
        .run(tauri::generate_context!())
}

#[cfg(target_os = "android")]
fn with_location(builder: tauri::Builder<tauri::Wry>) -> tauri::Builder<tauri::Wry> {
    builder
        .plugin(tauri_plugin_geolocation::init())
        .plugin(tauri_plugin_location_settings::init())
}

#[cfg(target_os = "ios")]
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

#[cfg(all(test, debug_assertions))]
mod tests {
    use super::{
        EndpointError,
        parse_override, //
    };

    #[test]
    fn override_uses_default_when_unset_or_empty() {
        let default = "https://example.invalid/base/";
        assert_eq!(
            parse_override("TAOBA_EBUS_HOME", None, default)
                .unwrap()
                .as_str(),
            default
        );
        assert_eq!(
            parse_override("TAOBA_EBUS_HOME", Some(""), default)
                .unwrap()
                .as_str(),
            default
        );
    }

    #[test]
    fn override_accepts_loopback_http_urls_ending_with_slash() {
        let default = "https://example.invalid/base/";
        for url in [
            "http://127.0.0.1:43210/ibusWeb/",
            "http://localhost:43210/wmts/",
        ] {
            assert_eq!(
                parse_override("TAOBA_EBUS_HOME", Some(url), default)
                    .unwrap()
                    .as_str(),
                url
            );
        }
    }

    #[test]
    fn override_rejects_non_loopback_https_or_missing_slash() {
        let default = "https://example.invalid/base/";
        for bad in [
            "https://127.0.0.1:43210/ibusWeb/",
            "http://example.com/ibusWeb/",
            "http://127.0.0.1:43210/ibusWeb",
        ] {
            assert!(
                matches!(
                    parse_override("TAOBA_EBUS_HOME", Some(bad), default),
                    Err(EndpointError::NotLoopback { .. })
                ),
                "{bad}"
            );
        }
    }
}
