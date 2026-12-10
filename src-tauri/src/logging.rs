//! Sends `tracing` events to logcat on Android and to stderr elsewhere.

/// Installs the global subscriber. Panics if one is already set, so call it once.
#[cfg(target_os = "android")]
pub fn init() {
    paranoid_android::init(env!("CARGO_PKG_NAME"));
}

/// Installs the global subscriber. Panics if one is already set, so call it once.
#[cfg(not(target_os = "android"))]
pub fn init() {
    tracing_subscriber::fmt()
        .with_writer(std::io::stderr)
        .init();
}
