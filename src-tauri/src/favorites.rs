use crate::{
    device_cache,
    domain::{
        DirectionKey,
        RouteGroup,
        StationFavorite,
        StopId, //
    }, //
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

pub struct Favorites {
    file: Arc<Mutex<PathBuf>>,
}

impl Favorites {
    pub fn new(dir: &Path) -> Self {
        Favorites {
            file: Arc::new(Mutex::new(dir.join(FILE))),
        }
    }

    pub async fn list(&self) -> Result<Vec<StationFavorite>, Error> {
        self.change(|_| false).await
    }

    pub async fn add(&self, favorite: StationFavorite) -> Result<Vec<StationFavorite>, Error> {
        self.change(move |list| {
            let Some(saved) = list
                .iter_mut()
                .find(|f| f.station == favorite.station && f.route_group == favorite.route_group)
            else {
                list.push(favorite);
                return true;
            };
            let before = saved.directions.len();
            for direction in favorite.directions {
                if !saved
                    .directions
                    .iter()
                    .any(|d| d.route_id == direction.route_id && d.leg == direction.leg)
                {
                    saved.directions.push(direction);
                }
            }
            saved.directions.len() != before
        })
        .await
    }

    pub async fn remove(
        &self,
        station: StopId,
        group: RouteGroup,
        directions: Vec<DirectionKey>,
    ) -> Result<Vec<StationFavorite>, Error> {
        self.change(move |list| {
            let before: usize = list.iter().map(|f| f.directions.len()).sum();
            for favorite in list.iter_mut() {
                if favorite.station == station && favorite.route_group == group {
                    favorite
                        .directions
                        .retain(|d| !directions.iter().any(|k| k.names(&d.route_id, d.leg)));
                }
            }
            list.retain(|f| !f.directions.is_empty());
            list.iter().map(|f| f.directions.len()).sum::<usize>() != before
        })
        .await
    }

    async fn change(
        &self,
        edit: impl FnOnce(&mut Vec<StationFavorite>) -> bool + Send + 'static,
    ) -> Result<Vec<StationFavorite>, Error> {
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

fn read(path: &Path) -> Result<Vec<StationFavorite>, Error> {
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

fn write(path: &Path, list: &[StationFavorite]) -> Result<(), Error> {
    let result = serde_json::to_vec_pretty(list)
        .map_err(std::io::Error::other)
        .and_then(|bytes| device_cache::replace(path, &bytes));
    result.map_err(|err| {
        tracing::warn!("{}: {err}", path.display());
        Error::NotSaved
    })
}
