//! Android's device location switch and its settings pages, for the
//! location dialog (#201). The desktop app has no location, so the crate is
//! empty there.
#![cfg(target_os = "android")]

use serde::{Deserialize, Serialize, Serializer};
use tauri::{
    AppHandle, Manager, Runtime,
    plugin::{Builder, PluginHandle, TauriPlugin, mobile::PluginInvokeError},
};

const PLUGIN_IDENTIFIER: &str = "app.taoba.locationsettings";
const PLUGIN_CLASS: &str = "LocationSettingsPlugin";

/// The settings page the location dialog sends the rider to.
#[derive(Clone, Copy, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum Page {
    /// The device's location switch.
    Location,
    /// The app's own page, where the rider turns the permission back on.
    App,
}

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("Android settings call failed: {0}")]
    Android(#[from] PluginInvokeError),
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}

#[derive(Deserialize)]
struct Enabled {
    enabled: bool,
}

#[derive(Serialize)]
struct OpenArgs {
    page: Page,
}

struct Android<R: Runtime>(PluginHandle<R>);

#[tauri::command]
async fn is_location_enabled<R: Runtime>(app: AppHandle<R>) -> Result<bool, Error> {
    let answer: Enabled = app
        .state::<Android<R>>()
        .0
        .run_mobile_plugin_async("isLocationEnabled", ())
        .await?;
    Ok(answer.enabled)
}

/// Opens `page` and answers once the rider comes back to the app.
#[tauri::command]
async fn open_settings<R: Runtime>(app: AppHandle<R>, page: Page) -> Result<(), Error> {
    app.state::<Android<R>>()
        .0
        .run_mobile_plugin_async::<()>("openSettings", OpenArgs { page })
        .await?;
    Ok(())
}

#[must_use]
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("location-settings")
        .invoke_handler(tauri::generate_handler![is_location_enabled, open_settings])
        .setup(|app, api| {
            let handle = api.register_android_plugin(PLUGIN_IDENTIFIER, PLUGIN_CLASS)?;
            app.manage(Android(handle));
            Ok(())
        })
        .build()
}
