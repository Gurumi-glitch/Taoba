//! The Tauri commands the UI calls, and the types they return.
use serde::Serialize;
use ts_rs::TS;

/// What the 關於 screen shows about the build.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct AppInfo {
    /// Semver from `package.json`, through `tauri.conf.json`.
    pub version: String,
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects the AppHandle by value"
)]
pub fn app_info(app: tauri::AppHandle) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
    }
}
