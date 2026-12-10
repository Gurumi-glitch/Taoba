//! The rider's **Favorites**, kept in `favorites.json` in the app data
//! folder. Only the rider's own adds and removes change the file.
use crate::domain::{
    Favorite,
    RouteGroup,
    StopId, //
};
use std::{
    io::ErrorKind,
    path::{
        Path,
        PathBuf, //
    },
    sync::{
        Arc,
        Mutex,
        PoisonError, //
    },
};

const FILE: &str = "favorites.json";

/// Why the **Favorites** could not be read or changed. The text is what
/// the UI shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[cfg_attr(test, derive(strum::EnumIter))]
pub enum Error {
    #[error("讀不到最愛的檔案")]
    Unreadable,
    #[error("最愛沒有存成功")]
    NotSaved,
    #[error("這個站沒有這條路線")]
    NotAtStation,
}

/// The `favorites.json` file; one change at a time.
pub struct Favorites {
    /// The lock serializes reads and writes of the file.
    file: Arc<Mutex<PathBuf>>,
}

impl Favorites {
    /// Keeps the **Favorites** in `dir`, the app data folder.
    pub fn new(dir: &Path) -> Self {
        Favorites {
            file: Arc::new(Mutex::new(dir.join(FILE))),
        }
    }

    /// The **Favorites** in the order added; none before the first add.
    ///
    /// # Errors
    ///
    /// Returns [`Error::Unreadable`] when the file cannot be read.
    pub async fn list(&self) -> Result<Vec<Favorite>, Error> {
        self.change(|_| false).await
    }

    /// Adds `favorite` unless a **Favorite** of its **Route** at its
    /// **Station** exists, and returns them all.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the file cannot be read or written.
    pub async fn add(&self, favorite: Favorite) -> Result<Vec<Favorite>, Error> {
        self.change(move |list| {
            let found = list
                .iter()
                .any(|f| f.station == favorite.station && f.route_group == favorite.route_group);
            if !found {
                list.push(favorite);
            }
            !found
        })
        .await
    }

    /// Removes the **Favorite** of **Route** `group` at the **Station**
    /// `station`, and returns the rest.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the file cannot be read or written.
    pub async fn remove(&self, station: StopId, group: RouteGroup) -> Result<Vec<Favorite>, Error> {
        self.change(move |list| {
            let before = list.len();
            list.retain(|f| f.station != station || f.route_group != group);
            list.len() != before
        })
        .await
    }

    /// Reads the file, applies `edit`, and writes the file back when `edit`
    /// says it changed the list.
    async fn change(
        &self,
        edit: impl FnOnce(&mut Vec<Favorite>) -> bool + Send + 'static,
    ) -> Result<Vec<Favorite>, Error> {
        let file = Arc::clone(&self.file);
        let job = move || {
            let path = file.lock().unwrap_or_else(PoisonError::into_inner);
            let mut list = read(&path)?;
            if edit(&mut list) {
                write(&path, &list)?;
            }
            Ok(list)
        };
        tauri::async_runtime::spawn_blocking(job)
            .await
            .unwrap_or_else(|err| {
                tracing::warn!("favorites: job failed: {err}");
                Err(Error::NotSaved)
            })
    }
}

/// Reads the list at `path`; a missing file is an empty list.
fn read(path: &Path) -> Result<Vec<Favorite>, Error> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(err) => {
            tracing::warn!("{}: {err}", path.display());
            return Err(Error::Unreadable);
        }
    };
    serde_json::from_slice(&bytes).map_err(|err| {
        tracing::warn!("{}: {err}", path.display());
        Error::Unreadable
    })
}

/// Writes `list` to a temp file and renames it to `path`, so a crash never
/// leaves half a file.
fn write(path: &Path, list: &[Favorite]) -> Result<(), Error> {
    let temp = path.with_extension("tmp");
    let result = serde_json::to_vec_pretty(list)
        .map_err(std::io::Error::other)
        .and_then(|bytes| {
            path.parent().map_or(Ok(()), std::fs::create_dir_all)?;
            std::fs::write(&temp, bytes)?;
            std::fs::rename(&temp, path)
        });
    result.map_err(|err| {
        tracing::warn!("{}: {err}", path.display());
        Error::NotSaved
    })
}
