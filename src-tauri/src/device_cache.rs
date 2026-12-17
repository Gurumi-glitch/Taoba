use serde::{
    Serialize,
    de::DeserializeOwned, //
};
use std::{
    path::{
        Path,
        PathBuf, //
    },
    time::{
        Duration,
        SystemTime, //
    },
};

const DAYS_KEPT: u64 = 7;
const HOURS_PER_DAY: u64 = 24;
pub const KEPT_FILE_MAX_AGE: Duration = Duration::from_hours(DAYS_KEPT * HOURS_PER_DAY);

pub struct DeviceCache {
    dir: PathBuf,
}

impl DeviceCache {
    pub fn new(dir: PathBuf) -> Self {
        DeviceCache { dir }
    }

    pub async fn kept_or_fetch<T, E>(
        &self,
        name: &str,
        fetch: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E>
    where
        T: Serialize + DeserializeOwned + Send + 'static,
    {
        self.kept_if_or_fetch(name, |_| true, fetch).await
    }

    pub async fn kept_if_or_fetch<T, E>(
        &self,
        name: &str,
        usable: impl Fn(&T) -> bool,
        fetch: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E>
    where
        T: Serialize + DeserializeOwned + Send + 'static,
    {
        if Path::new(name).file_name().is_none_or(|file| file != name) {
            tracing::warn!("not keeping {name:?}: not a plain file name");
            return fetch.await;
        }
        let path = self.dir.join(name);
        let reading = path.clone();
        let kept = tauri::async_runtime::spawn_blocking(move || read::<T>(&reading))
            .await
            .ok()
            .flatten()
            .filter(|k| usable(&k.value));
        if let Some(KeptFile {
            value,
            stale: false,
        }) = kept
        {
            return Ok(value);
        }
        match fetch.await {
            Ok(value) => {
                write(path, &value).await;
                Ok(value)
            }
            Err(err) => kept.map(|k| k.value).ok_or(err),
        }
    }
}

struct KeptFile<T> {
    value: T,
    stale: bool,
}

fn read<T: DeserializeOwned>(path: &Path) -> Option<KeptFile<T>> {
    let bytes = std::fs::read(path).ok()?;
    let modified = std::fs::metadata(path).and_then(|m| m.modified()).ok()?;
    let stale = SystemTime::now()
        .duration_since(modified)
        .is_ok_and(|age| age > KEPT_FILE_MAX_AGE);
    match serde_json::from_slice(&bytes) {
        Ok(value) => Some(KeptFile { value, stale }),
        Err(err) => {
            tracing::warn!("{}: unreadable kept file: {err}", path.display());
            None
        }
    }
}

pub fn replace(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let temp = path.with_extension("tmp");
    path.parent().map_or(Ok(()), std::fs::create_dir_all)?;
    std::fs::write(&temp, bytes)?;
    std::fs::rename(&temp, path)
}

async fn write<T: Serialize>(path: PathBuf, value: &T) {
    let bytes = match serde_json::to_vec(value) {
        Ok(bytes) => bytes,
        Err(err) => {
            tracing::warn!("{}: cannot serialize: {err}", path.display());
            return;
        }
    };
    let job = move || {
        if let Err(err) = replace(&path, &bytes) {
            tracing::warn!("{}: cannot keep: {err}", path.display());
        }
    };
    if tauri::async_runtime::spawn_blocking(job).await.is_err() {
        tracing::warn!("keeping a file panicked");
    }
}
