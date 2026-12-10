//! The Tauri commands the UI calls, and the types they return.
use crate::{
    device_cache::DeviceCache,
    domain::{
        ListedRoute,
        ListedStation,
        Nearby,
        Point,
        Route,
        RouteGroup,
        RouteLine,
        Station,
        StopId, //
    },
    ebus, //
};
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

/// A failed command: why it failed, and the text the UI shows for it.
#[derive(Debug, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct CommandError {
    kind: ebus::Error,
    message: String,
}

impl From<ebus::Error> for CommandError {
    fn from(kind: ebus::Error) -> Self {
        CommandError {
            kind,
            message: kind.to_string(),
        }
    }
}

/// Lists the routes at the **Station** that holds `stop_id`.
#[tauri::command]
pub async fn station(
    ebus: tauri::State<'_, ebus::Client>,
    stop_id: StopId,
) -> Result<Station, CommandError> {
    Ok(ebus.stop_arrivals(&stop_id).await?)
}

/// The radius, in metres, searched first.
const NEAR: u32 = 300;
/// The radius, in metres, searched once when [`NEAR`] holds no **Station**.
const WIDE: u32 = 1000;

/// Lists the **Stations** within [`NEAR`] of `at`, or within [`WIDE`] when
/// [`NEAR`] holds none.
#[tauri::command]
pub async fn nearby(
    ebus: tauri::State<'_, ebus::Client>,
    at: Point,
) -> Result<Nearby, CommandError> {
    let stations = ebus.nearby(at, NEAR).await?;
    if !stations.is_empty() {
        return Ok(Nearby {
            radius: NEAR,
            widened_from: None,
            stations,
        });
    }
    Ok(Nearby {
        radius: WIDE,
        widened_from: Some(NEAR),
        stations: ebus.nearby(at, WIDE).await?,
    })
}

/// Lists the **Stops**, ETAs and **Vehicles** of every **Direction** of the
/// **Route** `group`.
#[tauri::command]
pub async fn route(
    ebus: tauri::State<'_, ebus::Client>,
    group: RouteGroup,
) -> Result<Route, CommandError> {
    Ok(ebus.route_live(&group).await?)
}

/// The lines of the **Route** `group`, kept on the device for a week.
#[tauri::command]
pub async fn route_line(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
    group: RouteGroup,
) -> Result<Vec<RouteLine>, CommandError> {
    let name = format!("route-line-{}.json", group.0);
    Ok(cache.kept_or_fetch(&name, ebus.route_line(&group)).await?)
}

/// Every **Station** the site has, kept on the device for a week.
#[tauri::command]
pub async fn stations(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
) -> Result<Vec<ListedStation>, CommandError> {
    Ok(cache
        .kept_or_fetch("stations.json", ebus.all_stations())
        .await?)
}

/// Every **Route** the site lists, kept on the device for a week.
#[tauri::command]
pub async fn routes(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
) -> Result<Vec<ListedRoute>, CommandError> {
    Ok(cache
        .kept_or_fetch("routes.json", ebus.all_routes())
        .await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{
        Value,
        json, //
    };
    use std::time::Duration;
    use tauri::Manager;
    use tempfile::TempDir;
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{
            body_json,
            body_partial_json,
            header,
            method,
            path, //
        },
    };

    const STOP_ARRIVALS: &str = "/ibusWeb/api/stopArrivals/";

    fn sample(name: &str) -> Value {
        let file = format!("{}/../samples/{name}", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    /// A fake site whose home page sets `csrftoken=tok`.
    async fn fake_site() -> MockServer {
        let site = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/ibusWeb/"))
            .respond_with(
                ResponseTemplate::new(200).insert_header("set-cookie", "csrftoken=tok; Path=/"),
            )
            .mount(&site)
            .await;
        site
    }

    async fn answer(site: &MockServer, response: ResponseTemplate) {
        answer_at(site, STOP_ARRIVALS, response).await;
    }

    async fn answer_at(site: &MockServer, endpoint: &str, response: ResponseTemplate) {
        Mock::given(method("POST"))
            .and(path(endpoint))
            .respond_with(response)
            .mount(site)
            .await;
    }

    /// An app whose ebus client talks to `site`.
    fn app_for(site: &MockServer) -> tauri::App<tauri::test::MockRuntime> {
        let home = reqwest::Url::parse(&format!("{}/ibusWeb/", site.uri())).unwrap();
        let app = tauri::test::mock_app();
        app.manage(ebus::Client::new(home).unwrap());
        app
    }

    /// What the UI gets from a command's result.
    fn to_ui<T: Serialize>(result: Result<T, CommandError>) -> Result<Value, Value> {
        result
            .map(|v| serde_json::to_value(v).unwrap())
            .map_err(|e| serde_json::to_value(e).unwrap())
    }

    /// Runs the `station` command against `site` and returns what the UI gets.
    async fn run_station(site: &MockServer, stop_id: &str) -> Result<Value, Value> {
        let app = app_for(site);
        to_ui(station(app.state(), StopId(stop_id.to_owned())).await)
    }

    const ROUTE_LIVE: &str = "/ibusWeb/api/routeLive/";
    const ROUTE_1: &str = "LHY30101,LHY30102";

    async fn run_route(site: &MockServer, group: &str) -> Result<Value, Value> {
        let app = app_for(site);
        to_ui(route(app.state(), RouteGroup(group.to_owned())).await)
    }

    #[tokio::test]
    async fn route_1_lists_both_directions_with_stops_and_vehicles() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(ROUTE_LIVE))
            .and(body_json(json!({"routeIds": ROUTE_1, "withShape": false})))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(sample("routeLive_route1_running.json")),
            )
            .mount(&site)
            .await;

        let route = run_route(&site, ROUTE_1).await.unwrap();

        assert_eq!(
            (&route["number"], &route["name"]),
            (&json!("1"), &json!("中壢 - 桃園"))
        );
        let directions = route["directions"].as_array().unwrap();
        let summary: Vec<(&Value, &Value, usize, usize)> = directions
            .iter()
            .map(|d| {
                let stops = d["stops"].as_array().unwrap().len();
                let vehicles = d["vehicles"].as_array().unwrap().len();
                (&d["routeId"], &d["destination"], stops, vehicles)
            })
            .collect();
        assert_eq!(
            summary,
            [
                (&json!("LHY30101"), &json!("桃園巨蛋"), 49, 14),
                (&json!("LHY30102"), &json!("中壢分局"), 43, 19),
            ]
        );
        let go = &directions[0];
        assert_eq!(
            go["stops"][4],
            json!({
                "stopId": "5550",
                "name": "新生路",
                "position": {"lon": 121.222_835_4, "lat": 24.959_314_4},
                "eta": {"kind": "atStop"},
                "vehiclePlate": "EAL-0565",
            })
        );
        assert_eq!(go["stops"][0]["vehiclePlate"], Value::Null);
        let vehicle = |plate: &str| {
            go["vehicles"]
                .as_array()
                .unwrap()
                .iter()
                .find(|v| v["plate"] == plate)
                .unwrap()
                .clone()
        };
        assert_eq!(
            vehicle("EAL-0565"),
            json!({
                "plate": "EAL-0565",
                "position": {"lon": 121.222_801_666_666_67, "lat": 24.959_605},
                "gpsTime": "2026-12-10T08:40:03Z",
                "positionAgeS": 12,
                "afterStop": 3,
            })
        );
        assert_eq!(vehicle("EAL-5951")["afterStop"], Value::Null);
    }

    #[tokio::test]
    async fn a_route_with_no_buses_has_no_vehicles() {
        let site = fake_site().await;
        answer_at(
            &site,
            ROUTE_LIVE,
            ResponseTemplate::new(200).set_body_json(sample("routeLive.json")),
        )
        .await;

        let route = run_route(&site, "LHY34201").await.unwrap();

        let directions = route["directions"].as_array().unwrap();
        assert_eq!(directions.len(), 1);
        assert_eq!(directions[0]["vehicles"], json!([]));
        assert_eq!(
            directions[0]["stops"][0]["eta"],
            json!({"kind": "scheduled", "hour": 16, "minute": 0})
        );
    }

    #[tokio::test]
    async fn station_13209_has_23_stops_on_4_poles() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(sample("stopArrivals_spot_13209.json")),
        )
        .await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(station["name"], "復興中正路口(桃園火車站)");
        let poles = station["poles"].as_array().unwrap();
        let stops: usize = poles
            .iter()
            .map(|p| p["stopIds"].as_array().unwrap().len())
            .sum();
        assert_eq!((poles.len(), stops), (4, 23));
        assert_eq!(
            poles[0],
            json!({
                "id": "1340",
                "letter": "A",
                "position": {"lat": 24.990_577, "lon": 121.313_636},
                "stopIds": ["13209", "2755", "3201", "3445", "3446", "3447", "3448", "3450", "3451", "3452", "3601", "64600", "6583", "9"],
            })
        );
        let letters: Vec<&Value> = poles.iter().map(|p| &p["letter"]).collect();
        assert_eq!(
            letters,
            [&json!("A"), &json!("B"), &json!("C"), &json!("D")]
        );
    }

    #[tokio::test]
    async fn each_row_names_the_pole_it_stops_at() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(sample("stopArrivals_spot_13209.json")),
        )
        .await;

        let station = run_station(&site, "13209").await.unwrap();

        let poles: Vec<(&str, &str)> = station["rows"].as_array().unwrap()[..4]
            .iter()
            .map(|r| (r["routeNo"].as_str().unwrap(), r["pole"].as_str().unwrap()))
            .collect();
        assert_eq!(
            poles,
            [
                ("9023", "139642"),
                ("T105", "1340"),
                ("9009", "104544"),
                ("1", "1340")
            ]
        );
    }

    #[tokio::test]
    async fn a_station_with_one_pole_has_no_letter() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200)
                .set_body_json(arrivals_with_times(&[json!(["5分", "5 min"])])),
        )
        .await;

        let station = run_station(&site, "1").await.unwrap();

        assert_eq!(station["poles"][0]["letter"], json!(null));
    }

    #[tokio::test]
    async fn station_rows_are_ordered_with_one_row_per_direction() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(sample("stopArrivals_spot_13209.json")),
        )
        .await;

        let station = run_station(&site, "13209").await.unwrap();

        let rows = station["rows"].as_array().unwrap();
        let route_nos: Vec<&str> = rows
            .iter()
            .map(|r| r["routeNo"].as_str().unwrap())
            .collect();
        assert_eq!(
            route_nos[..23],
            [
                "9023", "T105", "9009", "1", "5023", "9069A", "5022", "9069", "5301", "101", "130",
                "5020", "5022A", "5014B", "139", "5068", "5057", "NL", "129", "220A", "5016",
                "5071", "5073",
            ]
        );
        assert_eq!(rows.len(), 34);
        assert!(
            rows[23..]
                .iter()
                .all(|r| r["eta"] == json!({"kind": "lastBusGone"}))
        );
        assert_eq!(
            rows[1],
            json!({
                "routeId": "LHY10501",
                "routeGroup": "LHY10501",
                "routeNo": "T105",
                "destination": "桃園區公所",
                "pole": "1340",
                "eta": {"kind": "arriving"},
            })
        );
        assert_eq!(rows[10]["eta"], json!({"kind": "minutes", "value": 56}));
        assert_eq!(
            rows[15]["eta"],
            json!({"kind": "scheduled", "hour": 18, "minute": 43})
        );
    }

    /// A one-Stop answer whose routes carry the given time texts in order.
    fn arrivals_with_times(times: &[Value]) -> Value {
        let routes: Vec<Value> = times
            .iter()
            .enumerate()
            .map(|(i, time)| {
                json!({"routeId": format!("R{i}"), "routeIds": format!("R{i}"), "routeNo": format!("{i}"), "dest": "終點", "time": time})
            })
            .collect();
        json!({
            "spot": {"name": "東山里"},
            "stops": [{"stop_id": "1", "station_id": "P", "lat": 25.0, "lon": 121.3, "routes": routes}],
        })
    }

    #[tokio::test]
    async fn station_reads_every_eta_the_site_sends() {
        let site = fake_site().await;
        let times = [
            json!(["今日停駛", "No service today"]),
            json!(null),
            json!(["每15分", "Every 15 min"]),
            json!(["首站 6:05", "6:05"]),
            json!(["末班已過", "Last bus departed"]),
            json!(["12分", "12 min"]),
            json!(["進站中", "At the stop"]),
            json!(["即將進站", "Arriving soon"]),
            json!(["16:03", "16:03"]),
            json!(["今日未營運", "No service"]),
        ];
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(arrivals_with_times(&times)),
        )
        .await;

        let station = run_station(&site, "1").await.unwrap();

        let etas: Vec<&Value> = station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["eta"])
            .collect();
        assert_eq!(
            etas,
            [
                &json!({"kind": "atStop"}),
                &json!({"kind": "arriving"}),
                &json!({"kind": "minutes", "value": 12}),
                &json!({"kind": "scheduled", "hour": 6, "minute": 5}),
                &json!({"kind": "scheduled", "hour": 16, "minute": 3}),
                &json!({"kind": "suspended"}),
                &json!({"kind": "lastBusGone"}),
                &json!({"kind": "suspended"}),
                &json!({"kind": "noData"}),
                &json!({"kind": "noData"}),
            ]
        );
    }

    /// Runs `route_line` with the device cache in `dir`.
    async fn run_route_line(site: &MockServer, dir: &TempDir, group: &str) -> Result<Value, Value> {
        let app = app_for(site);
        app.manage(DeviceCache::new(dir.path().to_owned()));
        to_ui(route_line(app.state(), app.state(), RouteGroup(group.to_owned())).await)
    }

    /// Mounts a `routeLive` answer with the shape, for `times` requests.
    async fn answer_shape(site: &MockServer, file: &str, times: u64) {
        Mock::given(method("POST"))
            .and(path(ROUTE_LIVE))
            .and(body_json(json!({"routeIds": ROUTE_1, "withShape": true})))
            .respond_with(ResponseTemplate::new(200).set_body_json(sample(file)))
            .expect(times)
            .mount(site)
            .await;
    }

    fn line_lengths(lines: &Value) -> Vec<(&Value, usize)> {
        lines
            .as_array()
            .unwrap()
            .iter()
            .map(|l| (&l["routeId"], l["points"].as_array().unwrap().len()))
            .collect()
    }

    /// Ages every file in `dir` by `days`.
    fn age_files(dir: &TempDir, days: u64) {
        let then = std::time::SystemTime::now() - Duration::from_secs(days * 24 * 3600);
        for entry in std::fs::read_dir(dir.path()).unwrap() {
            let file = std::fs::File::options()
                .write(true)
                .open(entry.unwrap().path())
                .unwrap();
            file.set_modified(then).unwrap();
        }
    }

    // routeDetails_route1.json carries the same go_shape and back_shape as
    // routeLive with withShape:true.
    #[tokio::test]
    async fn route_line_reads_each_directions_wkt() {
        let site = fake_site().await;
        answer_shape(&site, "routeDetails_route1.json", 1).await;
        let dir = TempDir::new().unwrap();

        let lines = run_route_line(&site, &dir, ROUTE_1).await.unwrap();

        assert_eq!(
            line_lengths(&lines),
            [(&json!("LHY30101"), 388), (&json!("LHY30102"), 381)]
        );
        assert_eq!(
            lines[0]["points"][0],
            json!({"lon": 121.221_975, "lat": 24.953_67})
        );
    }

    #[tokio::test]
    async fn a_circular_route_line_is_split_at_its_split_index() {
        let site = fake_site().await;
        answer_at(
            &site,
            ROUTE_LIVE,
            ResponseTemplate::new(200).set_body_json(sample("routeLive_route102_withShape.json")),
        )
        .await;
        let dir = TempDir::new().unwrap();

        let lines = run_route_line(&site, &dir, "LHY30301").await.unwrap();

        assert_eq!(
            line_lengths(&lines),
            [(&json!("LHY30301"), 133), (&json!("LHY30301"), 159)]
        );
        let split = json!({"lon": 121.294_752_74, "lat": 24.959_515_06});
        assert_eq!(
            (&lines[0]["points"][132], &lines[1]["points"][0]),
            (&split, &split)
        );
    }

    #[tokio::test]
    async fn a_route_line_is_kept_on_the_device_for_7_days() {
        let site = fake_site().await;
        answer_shape(&site, "routeDetails_route1.json", 1).await;
        let dir = TempDir::new().unwrap();

        let first = run_route_line(&site, &dir, ROUTE_1).await.unwrap();
        age_files(&dir, 6);
        let again = run_route_line(&site, &dir, ROUTE_1).await.unwrap();

        assert_eq!(first, again);
    }

    #[tokio::test]
    async fn a_route_line_older_than_7_days_is_fetched_again() {
        let site = fake_site().await;
        answer_shape(&site, "routeDetails_route1.json", 2).await;
        let dir = TempDir::new().unwrap();

        run_route_line(&site, &dir, ROUTE_1).await.unwrap();
        age_files(&dir, 8);
        run_route_line(&site, &dir, ROUTE_1).await.unwrap();
    }

    #[tokio::test]
    async fn an_old_route_line_is_kept_when_the_fetch_fails() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(ROUTE_LIVE))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(sample("routeDetails_route1.json")),
            )
            .up_to_n_times(1)
            .mount(&site)
            .await;
        answer_at(&site, ROUTE_LIVE, ResponseTemplate::new(503)).await;
        let dir = TempDir::new().unwrap();

        let first = run_route_line(&site, &dir, ROUTE_1).await.unwrap();
        age_files(&dir, 8);
        let again = run_route_line(&site, &dir, ROUTE_1).await;

        assert_eq!(again, Ok(first));
    }

    #[tokio::test]
    async fn a_group_with_a_path_in_it_is_not_kept_outside_the_cache() {
        let site = fake_site().await;
        answer_at(
            &site,
            ROUTE_LIVE,
            ResponseTemplate::new(200).set_body_json(sample("routeDetails_route1.json")),
        )
        .await;
        let outer = TempDir::new().unwrap();
        let app = app_for(&site);
        app.manage(DeviceCache::new(outer.path().join("cache")));

        let group = RouteGroup("/../../escaped".to_owned());
        let lines = route_line(app.state(), app.state(), group).await;

        assert!(lines.is_ok());
        assert!(!outer.path().join("escaped.json").exists());
    }

    #[tokio::test]
    async fn no_route_line_and_no_site_is_an_error() {
        let site = fake_site().await;
        answer_at(&site, ROUTE_LIVE, ResponseTemplate::new(503)).await;
        let dir = TempDir::new().unwrap();

        assert_eq!(
            run_route_line(&site, &dir, ROUTE_1).await,
            Err(failure("unavailable", "公車網站暫時沒有回應"))
        );
    }

    #[tokio::test]
    async fn posts_carry_the_csrf_token_and_referer() {
        let site = fake_site().await;
        let referer = format!("{}/ibusWeb/", site.uri());
        Mock::given(method("POST"))
            .and(path(STOP_ARRIVALS))
            .and(header("x-csrftoken", "tok"))
            .and(header("referer", referer.as_str()))
            .respond_with(ResponseTemplate::new(200).set_body_json(arrivals_with_times(&[])))
            .expect(1)
            .mount(&site)
            .await;

        assert!(run_station(&site, "1").await.is_ok());
    }

    #[tokio::test]
    async fn a_403_reloads_the_session_once_and_retries() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(STOP_ARRIVALS))
            .respond_with(ResponseTemplate::new(403))
            .up_to_n_times(1)
            .mount(&site)
            .await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(arrivals_with_times(&[])),
        )
        .await;

        assert!(run_station(&site, "1").await.is_ok());
        assert_eq!(session_loads(&site).await, 2);
    }

    /// The error a command sends the UI.
    fn failure(kind: &str, message: &str) -> Value {
        json!({"kind": kind, "message": message})
    }

    #[tokio::test]
    async fn a_session_that_cannot_be_renewed_is_unavailable() {
        let site = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path("/ibusWeb/"))
            .respond_with(ResponseTemplate::new(503))
            .mount(&site)
            .await;

        assert_eq!(
            run_station(&site, "1").await,
            Err(failure("unavailable", "公車網站暫時沒有回應"))
        );
    }

    async fn session_loads(site: &MockServer) -> usize {
        let requests = site.received_requests().await.unwrap();
        requests
            .iter()
            .filter(|r| r.method == wiremock::http::Method::GET)
            .count()
    }

    #[tokio::test]
    async fn a_400_after_the_reload_is_an_error() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(400).set_body_json(json!({"error": "bad_request"})),
        )
        .await;

        assert_eq!(
            run_station(&site, "1").await,
            Err(failure("unavailable", "公車網站暫時沒有回應"))
        );
        assert_eq!(session_loads(&site).await, 2);
    }

    #[tokio::test]
    async fn a_200_with_an_error_string_is_an_error() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(json!({"error": "unavailable"})),
        )
        .await;

        assert_eq!(
            run_station(&site, "1").await,
            Err(failure("unavailable", "公車網站暫時沒有回應"))
        );
    }

    #[tokio::test]
    async fn an_unparseable_body_is_a_format_change() {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_string("<html>改版</html>"),
        )
        .await;
        assert_eq!(
            run_station(&site, "1").await,
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );

        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(json!({"stops": []})),
        )
        .await;
        assert_eq!(
            run_station(&site, "1").await,
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );
    }

    #[tokio::test]
    async fn no_connection_is_offline() {
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let home = reqwest::Url::parse(&format!("http://127.0.0.1:{port}/ibusWeb/")).unwrap();
        let app = tauri::test::mock_app();
        app.manage(ebus::Client::new(home).unwrap());

        let result = station(app.state(), StopId("1".to_owned())).await;

        assert_eq!(
            serde_json::to_value(result.unwrap_err()).unwrap(),
            failure("offline", "沒有網路連線")
        );
    }

    const NEARBY: &str = "/ibusWeb/api/nearby/";

    /// Answers `nearby` with `response` when the request's range is `range`.
    async fn answer_nearby(site: &MockServer, range: u32, response: ResponseTemplate) {
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .and(body_partial_json(json!({"range": range})))
            .respond_with(response)
            .mount(site)
            .await;
    }

    /// Runs the `nearby` command around 桃園火車站 against `site`.
    async fn run_nearby(site: &MockServer) -> Result<Value, Value> {
        let app = app_for(site);
        let at = Point {
            lat: 24.989,
            lon: 121.3133,
        };
        to_ui(nearby(app.state(), at).await)
    }

    #[tokio::test]
    async fn nearby_lists_the_stations_within_300_m() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .and(body_partial_json(
                json!({"lat": 24.989, "lon": 121.3133, "range": 300}),
            ))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(sample("nearby_taoyuanStation_300m.json")),
            )
            .expect(1)
            .mount(&site)
            .await;

        let found = run_nearby(&site).await.unwrap();

        assert_eq!(found["radius"], 300);
        assert_eq!(found["widenedFrom"], Value::Null);
        let stations = found["stations"].as_array().unwrap();
        assert_eq!(stations.len(), 16);
        assert_eq!(
            stations[2],
            json!({
                "name": "復興中正路口(桃園火車站)",
                "stopId": "13209",
                "at": {"lat": 24.990_577, "lon": 121.313_636},
                "distance": 178,
                "routeCount": 34,
                "next": {"routeNo": "9023", "eta": {"kind": "arriving"}},
            })
        );
        assert_eq!(
            stations[0]["next"],
            json!({"routeNo": "168", "eta": {"kind": "minutes", "value": 4}})
        );
        assert_eq!(stations[15]["name"], "桃園客運桃園總站");
        assert_eq!(stations[15]["next"], Value::Null);
    }

    #[tokio::test]
    async fn nearby_widens_once_to_1000_m_when_300_m_is_empty() {
        let site = fake_site().await;
        let empty = json!({"server_time": "2026-12-10T16:59:45", "spots": []});
        answer_nearby(&site, 300, ResponseTemplate::new(200).set_body_json(&empty)).await;
        answer_nearby(
            &site,
            1000,
            ResponseTemplate::new(200).set_body_json(sample("nearby_taoyuanStation_300m.json")),
        )
        .await;

        let found = run_nearby(&site).await.unwrap();

        assert_eq!(
            (found["radius"].clone(), found["widenedFrom"].clone()),
            (json!(1000), json!(300))
        );
        assert_eq!(found["stations"].as_array().unwrap().len(), 16);
    }

    #[tokio::test]
    async fn nearby_stops_after_1000_m_even_when_it_is_empty() {
        let site = fake_site().await;
        let empty = json!({"server_time": "2026-12-10T16:59:45", "spots": []});
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .respond_with(ResponseTemplate::new(200).set_body_json(&empty))
            .expect(2)
            .mount(&site)
            .await;

        let found = run_nearby(&site).await.unwrap();

        assert_eq!(found["radius"], 1000);
        assert_eq!(found["stations"], json!([]));
    }

    const ALL_STOPS: &str = "/ibusWeb/ibus_gis/getAllStops/";

    /// Answers `getAllStops` with `body` for `times` requests.
    async fn answer_all_stops(site: &MockServer, body: &Value, times: u64) {
        Mock::given(method("GET"))
            .and(path(ALL_STOPS))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .expect(times)
            .mount(site)
            .await;
    }

    /// Runs `stations` with the device cache in `dir`.
    async fn run_stations(site: &MockServer, dir: &TempDir) -> Result<Value, Value> {
        let app = app_for(site);
        app.manage(DeviceCache::new(dir.path().to_owned()));
        to_ui(stations(app.state(), app.state()).await)
    }

    #[tokio::test]
    async fn stations_lists_every_stop_name_the_site_has() {
        let site = fake_site().await;
        answer_all_stops(&site, &sample("allStops_first30.json"), 1).await;
        let dir = TempDir::new().unwrap();

        let found = run_stations(&site, &dir).await.unwrap();

        let found = found.as_array().unwrap();
        assert_eq!(found.len(), 30);
        assert_eq!(
            found[0],
            json!({
                "name": "王厝",
                "stopId": "62302",
                "at": {"lat": 24.838_027, "lon": 121.340_62},
            })
        );
        let wangcuo = found.iter().filter(|s| s["name"] == "王厝").count();
        assert_eq!(wangcuo, 6);
    }

    /// A `getAllStops` answer holding `stops` as `(name, stop_id, lat, lon)`.
    fn all_stops(stops: &[(&str, &str, f64, f64)]) -> Value {
        let items: Vec<Value> = stops
            .iter()
            .map(
                |(name, id, lat, lon)| json!({"name": name, "stop_id": id, "lat": lat, "lon": lon}),
            )
            .collect();
        json!({"status": 1, "items": items})
    }

    // 13209's 23 Stops stand within 25 m of each other; its namesake 275351
    // stands 290 m away and is another Station on the site.
    #[tokio::test]
    async fn stops_of_one_name_close_together_are_one_station() {
        let site = fake_site().await;
        let body = all_stops(&[
            ("復興中正路口(桃園火車站)", "13209", 24.990_577, 121.313_636),
            ("東山里", "4856", 24.96, 121.3),
            ("復興中正路口(桃園火車站)", "2755", 24.990_7, 121.313_7),
            (
                "復興中正路口(桃園火車站)",
                "275351",
                24.989_857,
                121.310_855,
            ),
        ]);
        answer_all_stops(&site, &body, 1).await;
        let dir = TempDir::new().unwrap();

        let found = run_stations(&site, &dir).await.unwrap();

        let ids: Vec<&Value> = found
            .as_array()
            .unwrap()
            .iter()
            .map(|s| &s["stopId"])
            .collect();
        assert_eq!(ids, [&json!("13209"), &json!("4856"), &json!("275351")]);
    }

    #[tokio::test]
    async fn stations_are_kept_on_the_device_for_7_days() {
        let site = fake_site().await;
        answer_all_stops(&site, &sample("allStops_first30.json"), 1).await;
        let dir = TempDir::new().unwrap();

        let first = run_stations(&site, &dir).await.unwrap();
        age_files(&dir, 6);
        let again = run_stations(&site, &dir).await.unwrap();

        assert_eq!(first, again);
    }

    #[tokio::test]
    async fn old_stations_are_kept_when_the_refetch_fails() {
        let site = fake_site().await;
        Mock::given(method("GET"))
            .and(path(ALL_STOPS))
            .respond_with(ResponseTemplate::new(200).set_body_json(sample("allStops_first30.json")))
            .up_to_n_times(1)
            .mount(&site)
            .await;
        Mock::given(method("GET"))
            .and(path(ALL_STOPS))
            .respond_with(ResponseTemplate::new(503))
            .expect(1)
            .mount(&site)
            .await;
        let dir = TempDir::new().unwrap();

        let first = run_stations(&site, &dir).await.unwrap();
        age_files(&dir, 8);
        let again = run_stations(&site, &dir).await;

        assert_eq!(again, Ok(first));
    }

    const ROUTES_BY_CLASS: &str = "/ibusWeb/ibus_gis/getRoutesByClass/";

    /// Answers `getRoutesByClass` for `class` with `body`.
    async fn answer_class(site: &MockServer, class: &str, body: Value) {
        Mock::given(method("POST"))
            .and(path(ROUTES_BY_CLASS))
            .and(body_json(json!({"class": class, "text": ""})))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(site)
            .await;
    }

    /// A site whose route groups are the sampled six: class `0` holds
    /// rbc.json's 101 and 5101, class `29` holds 5101 again and 9023.
    async fn fake_route_list() -> MockServer {
        let site = fake_site().await;
        Mock::given(method("GET"))
            .and(path("/ibusWeb/ibus_gis/getRouteGroup/"))
            .respond_with(ResponseTemplate::new(200).set_body_json(sample("routeGroup.json")))
            .mount(&site)
            .await;
        let rbc = sample("rbc.json");
        let intercity = json!({"routes": [
            rbc["routes"][1],
            {"RouteId": "LHY90231", "RouteNo": "9023", "RouteIds": "LHY90231,LHY90232", "DisplayName": "桃園 - 臺北"},
        ]});
        answer_class(&site, "0", rbc).await;
        answer_class(&site, "29", intercity).await;
        for class in ["1", "2", "3", "4"] {
            answer_class(&site, class, json!({"routes": []})).await;
        }
        site
    }

    async fn run_routes(site: &MockServer, dir: &TempDir) -> Result<Value, Value> {
        let app = app_for(site);
        app.manage(DeviceCache::new(dir.path().to_owned()));
        to_ui(routes(app.state(), app.state()).await)
    }

    #[tokio::test]
    async fn routes_lists_every_route_group_once() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();

        let found = run_routes(&site, &dir).await.unwrap();

        let numbers: Vec<&Value> = found
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["routeNo"])
            .collect();
        assert_eq!(numbers, [&json!("101"), &json!("5101"), &json!("9023")]);
        assert_eq!(
            found[2],
            json!({
                "routeId": "LHY90231",
                "routeGroup": "LHY90231,LHY90232",
                "routeNo": "9023",
                "name": "桃園 - 臺北",
            })
        );
    }

    #[tokio::test]
    async fn routes_are_kept_on_the_device() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();

        let first = run_routes(&site, &dir).await.unwrap();
        age_files(&dir, 6);
        let again = run_routes(&site, &dir).await.unwrap();

        assert_eq!(first, again);
        let lists = site.received_requests().await.unwrap();
        let class_requests = lists
            .iter()
            .filter(|r| r.url.path() == ROUTES_BY_CLASS)
            .count();
        assert_eq!(class_requests, 6);
    }

    #[test]
    fn every_ipc_enum_variant_serializes() {
        use strum::IntoEnumIterator;
        for eta in crate::domain::Eta::iter() {
            serde_json::to_value(&eta).unwrap();
        }
        for kind in ebus::Error::iter() {
            let error = serde_json::to_value(CommandError::from(kind)).unwrap();
            assert_eq!(error["message"], kind.to_string());
            assert!(error["kind"].is_string());
        }
    }
}
