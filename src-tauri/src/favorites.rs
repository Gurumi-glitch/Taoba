use crate::{
    device_cache,
    domain::{
        DirectionKey,
        Favorites,
        RouteFavorite,
        RouteGroup,
        StationFavorite,
        StopId, //
    }, //
};
use serde::{
    Deserialize,
    Serialize, //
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
    #[error("這條路線無法加入最愛")]
    MalformedRoute,
}

#[derive(Serialize, Deserialize)]
#[serde(untagged)]
enum Entry {
    Station(StationFavorite),
    Route(RouteFavorite),
}

struct FavoritesFile {
    path: PathBuf,
    revision: u32,
}

pub struct Store {
    file: Arc<Mutex<FavoritesFile>>,
}

impl Store {
    pub fn new(dir: &Path) -> Self {
        let file = FavoritesFile {
            path: dir.join(FILE),
            revision: 0,
        };
        Store {
            file: Arc::new(Mutex::new(file)),
        }
    }

    pub async fn list(&self) -> Result<Favorites, Error> {
        self.change(|_| false).await
    }

    pub async fn add(&self, favorite: StationFavorite) -> Result<Favorites, Error> {
        self.change(move |saved| {
            let list = &mut saved.stations;
            let Some(found) = list
                .iter_mut()
                .find(|f| f.station == favorite.station && f.route_group == favorite.route_group)
            else {
                list.push(favorite);
                return true;
            };
            let before = found.directions.len();
            for direction in favorite.directions {
                if !found
                    .directions
                    .iter()
                    .any(|d| d.route_id == direction.route_id && d.leg == direction.leg)
                {
                    found.directions.push(direction);
                }
            }
            found.directions.len() != before
        })
        .await
    }

    pub async fn remove(
        &self,
        station: StopId,
        group: RouteGroup,
        directions: Vec<DirectionKey>,
    ) -> Result<Favorites, Error> {
        self.change(move |saved| {
            let list = &mut saved.stations;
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

    pub async fn add_route(&self, favorite: RouteFavorite) -> Result<Favorites, Error> {
        if !names_its_route(&favorite) {
            return Err(Error::MalformedRoute);
        }
        self.change(move |saved| {
            if saved
                .routes
                .iter()
                .any(|r| r.route_group == favorite.route_group)
            {
                return false;
            }
            saved.routes.push(favorite);
            true
        })
        .await
    }

    pub async fn remove_route(&self, group: RouteGroup) -> Result<Favorites, Error> {
        self.change(move |saved| {
            let before = saved.routes.len();
            saved.routes.retain(|r| r.route_group != group);
            saved.routes.len() != before
        })
        .await
    }

    async fn change(
        &self,
        edit: impl FnOnce(&mut Favorites) -> bool + Send + 'static,
    ) -> Result<Favorites, Error> {
        let file = Arc::clone(&self.file);
        let job = move || {
            let mut file = file.lock().unwrap_or_else(PoisonError::into_inner);
            let mut saved = read(&file.path)?;
            if edit(&mut saved) {
                write(&file.path, &saved)?;
                file.revision = file.revision.saturating_add(1);
            }
            saved.revision = file.revision;
            Ok(saved)
        };
        tauri::async_runtime::spawn_blocking(job)
            .await
            .unwrap_or_else(|err| {
                tracing::warn!("favorites: job failed: {err}");
                Err(Error::NotSaved)
            })
    }
}

fn names_its_route(favorite: &RouteFavorite) -> bool {
    let in_group = favorite
        .route_group
        .0
        .split(',')
        .any(|id| id == favorite.route_id.0);
    let named = |text: &String| !text.trim().is_empty();
    in_group
        && named(&favorite.route_no)
        && !favorite.destinations.is_empty()
        && favorite.destinations.iter().all(named)
}

fn read(path: &Path) -> Result<Favorites, Error> {
    let bytes = match std::fs::read(path) {
        Ok(bytes) => bytes,
        Err(err) if err.kind() == ErrorKind::NotFound => return Ok(Favorites::default()),
        Err(err) => {
            tracing::warn!("{}: {err}", path.display());
            return Err(Error::Unreadable);
        }
    };
    let entries: Vec<Entry> = serde_json::from_slice(&bytes).map_err(|err| {
        tracing::warn!("{}: {err}", path.display());
        Error::Unreadable
    })?;
    let mut saved = Favorites::default();
    for entry in entries {
        match entry {
            Entry::Station(favorite) => saved.stations.push(favorite),
            Entry::Route(favorite) => saved.routes.push(favorite),
        }
    }
    Ok(saved)
}

fn write(path: &Path, saved: &Favorites) -> Result<(), Error> {
    let stations = saved.stations.iter().cloned().map(Entry::Station);
    let routes = saved.routes.iter().cloned().map(Entry::Route);
    let entries: Vec<Entry> = stations.chain(routes).collect();
    let result = serde_json::to_vec_pretty(&entries)
        .map_err(std::io::Error::other)
        .and_then(|bytes| device_cache::replace_durably(path, &bytes));
    result.map_err(|err| {
        tracing::warn!("{}: {err}", path.display());
        Error::NotSaved
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        device_cache::steps::Step,
        domain::{
            RouteFavorite,
            RouteId, //
        }, //
    };
    use serde_json::{
        Value,
        json, //
    };
    use tempfile::TempDir;

    const V0_2_0_FILE: &str = include_str!("../fixtures/favorites_v0.2.0.json");

    fn store_with(text: &str) -> (TempDir, Store) {
        let dir = TempDir::new().unwrap();
        std::fs::write(dir.path().join(FILE), text).unwrap();
        let store = Store::new(dir.path());
        (dir, store)
    }

    fn on_disk(dir: &TempDir) -> String {
        std::fs::read_to_string(dir.path().join(FILE)).unwrap()
    }

    fn route_2003() -> RouteFavorite {
        RouteFavorite {
            route_group: RouteGroup("TYB20031,TYB20032".to_owned()),
            route_id: RouteId("TYB20031".to_owned()),
            route_no: "2003".to_owned(),
            destinations: vec!["桃園區".to_owned(), "桃園市龜山區".to_owned()],
        }
    }

    fn v0_2_0_entries() -> Vec<Value> {
        serde_json::from_str(V0_2_0_FILE).unwrap()
    }

    #[tokio::test]
    async fn a_file_written_by_v0_2_0_loads_unchanged() {
        let (dir, store) = store_with(V0_2_0_FILE);

        let saved = store.list().await.unwrap();

        let stations = serde_json::to_value(&saved.stations).unwrap();
        assert_eq!(stations, Value::Array(v0_2_0_entries()));
        assert_eq!(saved.routes, []);
        assert_eq!(on_disk(&dir), V0_2_0_FILE);
    }

    #[tokio::test]
    async fn a_route_favorite_is_written_after_the_station_favorites_as_they_were() {
        let (dir, store) = store_with(V0_2_0_FILE);

        store.add_route(route_2003()).await.unwrap();

        let mut expected = v0_2_0_entries();
        expected.push(json!({
            "routeGroup": "TYB20031,TYB20032",
            "routeId": "TYB20031",
            "routeNo": "2003",
            "destinations": ["桃園區", "桃園市龜山區"],
        }));
        let written: Value = serde_json::from_str(&on_disk(&dir)).unwrap();
        assert_eq!(written, Value::Array(expected));
        let reloaded = Store::new(dir.path()).list().await.unwrap();
        assert_eq!(reloaded.routes, [route_2003()]);
        assert_eq!(reloaded.stations.len(), 3);
    }

    #[tokio::test]
    async fn a_route_saved_twice_is_kept_once() {
        let (_dir, store) = store_with("[]");

        store.add_route(route_2003()).await.unwrap();
        let saved = store.add_route(route_2003()).await.unwrap();

        assert_eq!(saved.routes, [route_2003()]);
    }

    fn route_t105() -> RouteFavorite {
        RouteFavorite {
            route_group: RouteGroup("LHY10501".to_owned()),
            route_id: RouteId("LHY10501".to_owned()),
            route_no: "T105".to_owned(),
            destinations: vec!["桃園區公所".to_owned()],
        }
    }

    #[tokio::test]
    async fn changes_made_at_once_answer_with_revisions_in_the_order_they_were_written() {
        let (_dir, store) = store_with("[]");

        let (one, other) =
            tokio::join!(store.add_route(route_2003()), store.add_route(route_t105()));

        let mut answers = [one.unwrap(), other.unwrap()];
        answers.sort_by_key(|answer| answer.revision);
        let [earlier, later] = answers;
        assert_eq!([earlier.revision, later.revision], [1, 2]);
        assert_eq!(earlier.routes.len(), 1);
        assert_eq!(later.routes.len(), 2);
        assert_eq!(store.list().await.unwrap().revision, 2);
    }

    #[tokio::test]
    async fn removing_a_route_favorite_keeps_the_station_favorites() {
        let (dir, store) = store_with(V0_2_0_FILE);
        store.add_route(route_2003()).await.unwrap();

        let left = store.remove_route(route_2003().route_group).await.unwrap();

        assert_eq!(left.routes, []);
        let written: Value = serde_json::from_str(&on_disk(&dir)).unwrap();
        assert_eq!(written, Value::Array(v0_2_0_entries()));
    }

    #[tokio::test]
    async fn a_saved_change_is_synced_to_disk_before_and_after_it_replaces_the_file() {
        let (dir, store) = store_with(V0_2_0_FILE);

        store.add_route(route_2003()).await.unwrap();

        let steps = device_cache::steps::taken_in(dir.path());
        let temp = steps.iter().find_map(|step| match step {
            Step::Renamed { from, .. } => Some(from.clone()),
            Step::Synced(_) => None,
        });
        let Some(temp) = temp else {
            panic!("the save renamed nothing: {steps:?}");
        };
        let file = dir.path().join(FILE);
        let expected = [
            Step::Synced(temp.clone()),
            Step::Renamed {
                from: temp,
                to: file,
            },
            Step::Synced(dir.path().to_owned()),
        ];
        assert_eq!(steps, expected);
    }

    #[tokio::test]
    async fn a_change_on_disk_is_saved_when_its_directory_cannot_be_synced() {
        let (dir, store) = store_with(V0_2_0_FILE);
        device_cache::steps::refuse_sync(dir.path());

        let saved = store.add_route(route_2003()).await;

        let saved = saved.expect("the renamed file holds the change");
        assert_eq!(saved.revision, 1);
        assert_eq!(saved.routes, [route_2003()]);
        let listed = store.list().await.unwrap();
        assert_eq!(listed.revision, 1);
        assert_eq!(listed.routes, [route_2003()]);
    }

    #[tokio::test]
    async fn a_first_save_syncs_the_directory_holding_the_data_directory_it_made() {
        let root = TempDir::new().unwrap();
        let data = root.path().join("data");
        let store = Store::new(&data);

        store.add_route(route_2003()).await.unwrap();

        let steps = device_cache::steps::taken_in(root.path());
        let synced: Vec<&Step> = steps
            .iter()
            .filter(|step| matches!(step, Step::Synced(path) if !path.starts_with(&data)))
            .collect();
        assert_eq!(synced, [&Step::Synced(root.path().to_owned())], "{steps:?}");
    }
}
