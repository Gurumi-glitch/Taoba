use crate::{
    device_cache,
    ebus, //
};
use std::{
    path::{
        Path,
        PathBuf, //
    },
    time::Duration,
};
use tauri::http::{
    HeaderValue,
    Response,
    StatusCode,
    header::ACCESS_CONTROL_ALLOW_ORIGIN, //
};

pub const SCHEME: &str = "basemap";
pub const NLSC_WMTS: &str = "https://wmts.nlsc.gov.tw/wmts/";
const LAYERS: [&str; 2] = ["EMAP6_OPENDATA", "EMAP16"];
const KEPT_TILES_DIR: &str = "tiles";
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
const NLSC_CLOSES_IDLE_AFTER: Duration = Duration::from_secs(59);

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("not a basemap tile: {0}")]
    NotATile(String),
    #[error("NLSC answered HTTP {0}")]
    Refused(StatusCode),
    #[error("NLSC request failed: {0}")]
    Transport(#[from] reqwest::Error),
}

pub struct Tiles {
    http: reqwest::Client,
    nlsc_wmts: String,
    dir: PathBuf,
}

struct Tile {
    layer: &'static str,
    z: u32,
    x: u32,
    y: u32,
}

impl Tile {
    fn parse(path: &str) -> Option<Tile> {
        let parts: Vec<&str> = path.strip_prefix('/')?.split('/').collect();
        let [layer, z, x, y] = parts[..] else {
            return None;
        };
        Some(Tile {
            layer: LAYERS.into_iter().find(|known| *known == layer)?,
            z: z.parse().ok()?,
            x: x.parse().ok()?,
            y: y.parse().ok()?,
        })
    }

    fn file(&self, dir: &Path) -> PathBuf {
        dir.join(format!("{}/{}/{}/{}", self.layer, self.z, self.x, self.y))
    }

    fn nlsc_url(&self, nlsc_wmts: &str) -> String {
        format!(
            "{nlsc_wmts}{layer}/default/GoogleMapsCompatible/{z}/{row}/{col}",
            layer = self.layer,
            z = self.z,
            row = self.y,
            col = self.x,
        )
    }
}

impl Tiles {
    pub fn new(nlsc_wmts: String, cache_dir: &Path) -> Result<Self, reqwest::Error> {
        const { assert!(NLSC_CLOSES_IDLE_AFTER.as_secs() > ebus::IDLE_MARGIN.as_secs()) };
        let http = ebus::https_client()?
            .timeout(FETCH_TIMEOUT)
            .pool_idle_timeout(NLSC_CLOSES_IDLE_AFTER.saturating_sub(ebus::IDLE_MARGIN))
            .build()?;
        Ok(Tiles {
            http,
            nlsc_wmts,
            dir: cache_dir.join(KEPT_TILES_DIR),
        })
    }

    pub async fn respond(&self, path: &str) -> Response<Vec<u8>> {
        let mut response = match self.tile(path).await {
            Ok(bytes) => Response::new(bytes),
            Err(err) => {
                tracing::debug!("{path}: {err}");
                let mut failed = Response::new(Vec::new());
                *failed.status_mut() = StatusCode::BAD_GATEWAY;
                failed
            }
        };
        response
            .headers_mut()
            .insert(ACCESS_CONTROL_ALLOW_ORIGIN, HeaderValue::from_static("*"));
        response
    }

    async fn tile(&self, path: &str) -> Result<Vec<u8>, Error> {
        let tile = Tile::parse(path).ok_or_else(|| Error::NotATile(path.to_owned()))?;
        let file = tile.file(&self.dir);
        if let Ok(kept) = std::fs::read(&file) {
            return Ok(kept);
        }
        let response = self.http.get(tile.nlsc_url(&self.nlsc_wmts)).send().await?;
        if !response.status().is_success() {
            return Err(Error::Refused(response.status()));
        }
        let bytes = response.bytes().await?.to_vec();
        if let Err(err) = device_cache::replace(&file, &bytes) {
            tracing::warn!("{}: cannot keep tile: {err}", file.display());
        }
        Ok(bytes)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    use std::time::Instant;
    use tempfile::TempDir;
    use wiremock::{
        Mock,
        MockServer,
        ResponseTemplate,
        matchers::{
            method,
            path, //
        }, //
    };

    const TILE: &str = "/EMAP16/16/54852/28068";
    const NLSC_TILE: &str = "/wmts/EMAP16/default/GoogleMapsCompatible/16/28068/54852";
    const JPEG: &[u8] = b"\xff\xd8 a tile";

    struct Site {
        nlsc: MockServer,
        dir: TempDir,
        tiles: Tiles,
    }

    async fn site() -> Site {
        let nlsc = MockServer::start().await;
        let dir = TempDir::new().unwrap();
        let tiles = Tiles::new(format!("{}/wmts/", nlsc.uri()), dir.path()).unwrap();
        Site { nlsc, dir, tiles }
    }

    async fn answer(nlsc: &MockServer, response: ResponseTemplate, times: u64) {
        Mock::given(method("GET"))
            .and(path(NLSC_TILE))
            .respond_with(response)
            .up_to_n_times(times)
            .mount(nlsc)
            .await;
    }

    async fn upstream_requests(nlsc: &MockServer) -> usize {
        nlsc.received_requests().await.unwrap().len()
    }

    #[tokio::test]
    async fn a_tile_read_twice_asks_nlsc_once() {
        let site = site().await;
        answer(
            &site.nlsc,
            ResponseTemplate::new(200).set_body_bytes(JPEG),
            1,
        )
        .await;

        let first = site.tiles.respond(TILE).await;
        let second = site.tiles.respond(TILE).await;

        assert_eq!(first.status(), StatusCode::OK);
        assert_eq!(first.body(), JPEG);
        assert_eq!(first.headers()[ACCESS_CONTROL_ALLOW_ORIGIN], "*");
        assert_eq!(second.status(), StatusCode::OK);
        assert_eq!(second.body(), JPEG);
        assert_eq!(upstream_requests(&site.nlsc).await, 1);
    }

    #[tokio::test]
    async fn a_refused_tile_is_not_kept_and_is_asked_again() {
        let site = site().await;
        answer(&site.nlsc, ResponseTemplate::new(500), 1).await;
        answer(
            &site.nlsc,
            ResponseTemplate::new(200).set_body_bytes(JPEG),
            1,
        )
        .await;

        let refused = site.tiles.respond(TILE).await;
        let kept = site.dir.path().join(KEPT_TILES_DIR).exists();
        let retried = site.tiles.respond(TILE).await;

        assert_eq!(refused.status(), StatusCode::BAD_GATEWAY);
        assert_eq!(refused.body().as_slice(), b"");
        assert!(!kept);
        assert_eq!(retried.body(), JPEG);
        assert_eq!(upstream_requests(&site.nlsc).await, 2);
    }

    #[tokio::test]
    async fn an_unreachable_nlsc_answers_an_error() {
        let dir = TempDir::new().unwrap();
        let closed = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/wmts/", closed.local_addr().unwrap());
        drop(closed);
        let tiles = Tiles::new(url, dir.path()).unwrap();

        let response = tiles.respond(TILE).await;

        assert_eq!(response.status(), StatusCode::BAD_GATEWAY);
        assert!(!dir.path().join(KEPT_TILES_DIR).exists());
    }

    #[tokio::test]
    async fn only_known_layers_and_integer_tiles_are_asked_for() {
        let site = site().await;
        let bad = [
            "/EMAP6/16/54852/28068",
            "/../16/54852/28068",
            "/EMAP16/16/../28068",
            "/EMAP16/16/54852/28068/extra",
            "/EMAP16/16/54852",
            "/EMAP16/z/54852/28068",
            "/EMAP16/16/-1/28068",
            "EMAP16/16/54852/28068",
        ];

        for path in bad {
            assert_eq!(
                site.tiles.respond(path).await.status(),
                StatusCode::BAD_GATEWAY,
                "{path}"
            );
        }
        assert_eq!(upstream_requests(&site.nlsc).await, 0);
    }

    const TAOYUAN_STATION_Z16: Tile = Tile {
        layer: "EMAP16",
        z: 16,
        x: 54852,
        y: 28068,
    };
    const AROUND: u32 = 1;

    fn median_ms(times: &mut [Duration]) -> f64 {
        times.sort();
        times[times.len() / 2].as_secs_f64() * 1000.0
    }

    #[tokio::test]
    #[ignore = "calls NLSC: run it by hand"]
    #[expect(
        clippy::disallowed_methods,
        reason = "a bench measures real time on purpose"
    )]
    async fn disk_hit_and_nlsc_fetch_apart() {
        let dir = TempDir::new().unwrap();
        let tiles = Tiles::new(NLSC_WMTS.to_owned(), dir.path()).unwrap();
        let centre = TAOYUAN_STATION_Z16;
        let mut fetches = Vec::new();
        let mut hits = Vec::new();
        for x in centre.x - AROUND..=centre.x + AROUND {
            for y in centre.y - AROUND..=centre.y + AROUND {
                let path = format!("/{}/{}/{x}/{y}", centre.layer, centre.z);
                let start = Instant::now();
                tiles.tile(&path).await.unwrap();
                fetches.push(start.elapsed());
                let start = Instant::now();
                tiles.tile(&path).await.unwrap();
                hits.push(start.elapsed());
            }
        }
        let report = json!({
            "tiles": fetches.len(),
            "nlscFetchMedianMs": median_ms(&mut fetches),
            "nlscFetchMaxMs": fetches.iter().max().unwrap().as_secs_f64() * 1000.0,
            "diskHitMedianMs": median_ms(&mut hits),
            "diskHitMaxMs": hits.iter().max().unwrap().as_secs_f64() * 1000.0,
        });
        let out = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/bench/tiles.json");
        std::fs::create_dir_all(out.parent().unwrap()).unwrap();
        std::fs::write(out, serde_json::to_string_pretty(&report).unwrap()).unwrap();
    }
}
