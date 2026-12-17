use serde::{
    Serialize,
    de::DeserializeOwned, //
};
use std::{
    fs::File,
    io::{
        self,
        Write, //
    },
    path::{
        Path,
        PathBuf, //
    },
    sync::atomic::{
        AtomicU64,
        Ordering, //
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
        self.kept_if_or_fetch(name, |_, _| true, fetch).await
    }

    pub async fn kept_if_or_fetch<T, E>(
        &self,
        name: &str,
        usable: impl Fn(&T, Option<Duration>) -> bool,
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
            .filter(|k| usable(&k.value, k.age));
        let stale = match kept {
            Some(k) if k.age.is_none_or(|age| age <= KEPT_FILE_MAX_AGE) => return Ok(k.value),
            stale => stale,
        };
        match fetch.await {
            Ok(value) => {
                write(path, &value).await;
                Ok(value)
            }
            Err(err) => stale.map(|k| k.value).ok_or(err),
        }
    }
}

struct KeptFile<T> {
    value: T,
    age: Option<Duration>,
}

fn read<T: DeserializeOwned>(path: &Path) -> Option<KeptFile<T>> {
    let bytes = std::fs::read(path).ok()?;
    let modified = std::fs::metadata(path).and_then(|m| m.modified()).ok()?;
    let age = SystemTime::now().duration_since(modified).ok();
    match serde_json::from_slice(&bytes) {
        Ok(value) => Some(KeptFile { value, age }),
        Err(err) => {
            tracing::warn!("{}: unreadable kept file: {err}", path.display());
            None
        }
    }
}

static TEMP_FILES_MADE: AtomicU64 = AtomicU64::new(0);

pub fn replace(path: &Path, bytes: &[u8]) -> io::Result<()> {
    swap_in(path, |temp| std::fs::write(temp, bytes))
}

pub fn replace_durably(path: &Path, bytes: &[u8]) -> io::Result<()> {
    path.parent().map_or(Ok(()), create_directories_durably)?;
    swap_in(path, |temp| {
        let mut file = File::create(temp)?;
        file.write_all(bytes)?;
        sync(&file, temp)
    })?;
    if let Err(err) = sync_directory_of(path) {
        tracing::warn!(
            "{}: replaced, but its directory not synced: {err}",
            path.display()
        );
    }
    Ok(())
}

fn create_directories_durably(dir: &Path) -> io::Result<()> {
    let missing: Vec<&Path> = dir.ancestors().take_while(|d| !d.exists()).collect();
    std::fs::create_dir_all(dir)?;
    missing.into_iter().rev().try_for_each(sync_directory_of)
}

fn swap_in(path: &Path, write: impl FnOnce(&Path) -> io::Result<()>) -> io::Result<()> {
    let made = TEMP_FILES_MADE.fetch_add(1, Ordering::Relaxed);
    let temp = path.with_extension(format!("{}-{made}.tmp", std::process::id()));
    path.parent().map_or(Ok(()), std::fs::create_dir_all)?;
    let replaced = write(&temp).and_then(|()| rename(&temp, path));
    if replaced.is_err()
        && let Err(err) = std::fs::remove_file(&temp)
    {
        tracing::warn!("{}: cannot remove: {err}", temp.display());
    }
    replaced
}

fn rename(from: &Path, to: &Path) -> io::Result<()> {
    std::fs::rename(from, to)?;
    steps::renamed(from, to);
    Ok(())
}

fn sync(file: &File, path: &Path) -> io::Result<()> {
    steps::refusal(path)?;
    file.sync_all()?;
    steps::synced(path);
    Ok(())
}

#[cfg(not(windows))]
fn sync_directory_of(path: &Path) -> io::Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| io::Error::other(format!("{}: no directory", path.display())))?;
    sync(&File::open(dir)?, dir)
}

#[cfg(windows)]
fn sync_directory_of(_: &Path) -> io::Result<()> {
    Ok(())
}

#[cfg(not(test))]
mod steps {
    use std::{
        io,
        path::Path, //
    };

    #[expect(
        clippy::unnecessary_wraps,
        reason = "the test build refuses chosen syncs through this signature"
    )]
    pub fn refusal(_: &Path) -> io::Result<()> {
        Ok(())
    }

    pub fn synced(_: &Path) {}

    pub fn renamed(_: &Path, _: &Path) {}
}

#[cfg(test)]
pub mod steps {
    use std::{
        io,
        path::{
            Path,
            PathBuf, //
        },
        sync::{
            Mutex,
            PoisonError, //
        },
    };

    #[derive(Debug, Clone, PartialEq, Eq)]
    pub enum Step {
        Synced(PathBuf),
        Renamed { from: PathBuf, to: PathBuf },
    }

    static TAKEN: Mutex<Vec<Step>> = Mutex::new(Vec::new());
    static REFUSED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());

    pub fn refuse_sync(path: &Path) {
        REFUSED
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(path.to_owned());
    }

    pub fn refusal(path: &Path) -> io::Result<()> {
        let refused = REFUSED.lock().unwrap_or_else(PoisonError::into_inner);
        if refused.iter().any(|r| r == path) {
            return Err(io::Error::other(format!(
                "{}: sync refused",
                path.display()
            )));
        }
        Ok(())
    }

    fn take(step: Step) {
        TAKEN
            .lock()
            .unwrap_or_else(PoisonError::into_inner)
            .push(step);
    }

    pub fn synced(path: &Path) {
        take(Step::Synced(path.to_owned()));
    }

    pub fn renamed(from: &Path, to: &Path) {
        take(Step::Renamed {
            from: from.to_owned(),
            to: to.to_owned(),
        });
    }

    pub fn taken_in(dir: &Path) -> Vec<Step> {
        let within = |step: &Step| match step {
            Step::Synced(path) | Step::Renamed { to: path, .. } => path.starts_with(dir),
        };
        let taken = TAKEN.lock().unwrap_or_else(PoisonError::into_inner);
        taken.iter().filter(|step| within(step)).cloned().collect()
    }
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

#[cfg(test)]
mod tests {
    use super::replace;
    use tempfile::TempDir;

    const WRITES_PER_WRITER: usize = 200;
    const FILE_BYTES: usize = 64 * 1024;

    #[test]
    fn two_writers_replacing_one_file_at_once_both_succeed_and_leave_it_whole() {
        let dir = TempDir::new().unwrap();
        let path = dir.path().join("routes.json");
        let (a, b) = (vec![b'a'; FILE_BYTES], vec![b'b'; FILE_BYTES]);
        let failed = |bytes: &[u8]| {
            (0..WRITES_PER_WRITER)
                .filter(|_| replace(&path, bytes).is_err())
                .count()
        };

        let failures = std::thread::scope(|s| {
            let first = s.spawn(|| failed(&a));
            let second = s.spawn(|| failed(&b));
            (first.join().unwrap(), second.join().unwrap())
        });

        assert_eq!(failures, (0, 0));
        let kept = std::fs::read(&path).unwrap();
        assert!(kept == a || kept == b, "a file of {} bytes", kept.len());
    }
}
