use crate::{
    checks::Checks,
    device_cache::DeviceCache,
    domain::{
        DirectionKey,
        Evidence,
        FavoriteDirection,
        FavoriteTimes,
        Favorites,
        ListedRoute,
        ListedStation,
        Nearby,
        Point,
        Priority,
        Route,
        RouteFavorite,
        RouteGroup,
        RouteLine,
        SiteDate,
        Station,
        StopId,
        Timetable,
        favorite_stations, //
    },
    ebus::{
        self,
        schedule::Purpose, //
    },
    favorites::{
        self,
        Store, //
    },
    report::{
        self,
        Report,
        ReportKind,
        Reporter, //
    },
    requests::{
        RequestId,
        Requests, //
    },
    timetables::Timetables,
    trip_changes::TripChanges, //
};
use serde::Serialize;
use std::{
    collections::HashSet,
    time::Duration, //
};
use ts_rs::TS;

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct AppInfo {
    pub version: String,
    pub report_max_chars: u16,
    pub report_model_max_chars: u16,
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects the AppHandle by value"
)]
pub fn app_info<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        report_max_chars: report::TEXT_MAX_CHARS,
        report_model_max_chars: report::MODEL_MAX_CHARS,
    }
}

#[tauri::command]
pub fn log_warning(message: &str) {
    tracing::warn!("ui: {message}");
}

#[tauri::command]
#[expect(
    clippy::needless_pass_by_value,
    reason = "Tauri injects each State by value"
)]
pub fn cancel(requests: tauri::State<'_, Requests>, id: RequestId) {
    requests.cancel(id);
}

#[derive(Debug, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct CommandError {
    kind: FailureKind,
    message: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum FailureKind {
    Offline,
    Unavailable,
    FormatChanged,
    Unreadable,
    NotSaved,
    NotAtStation,
    Invalid,
    Cancelled,
}

impl From<ebus::Error> for CommandError {
    fn from(err: ebus::Error) -> Self {
        let kind = match err {
            ebus::Error::Offline => FailureKind::Offline,
            ebus::Error::Unavailable
            | ebus::Error::Refused
            | ebus::Error::Busy
            | ebus::Error::DayNotInWeek => FailureKind::Unavailable,
            ebus::Error::FormatChanged => FailureKind::FormatChanged,
            ebus::Error::Left => FailureKind::Cancelled,
        };
        CommandError {
            kind,
            message: err.to_string(),
        }
    }
}

impl From<favorites::Error> for CommandError {
    fn from(err: favorites::Error) -> Self {
        let kind = match err {
            favorites::Error::Unreadable => FailureKind::Unreadable,
            favorites::Error::NotSaved => FailureKind::NotSaved,
            favorites::Error::NotAtStation => FailureKind::NotAtStation,
            favorites::Error::MalformedRoute => FailureKind::Invalid,
        };
        CommandError {
            kind,
            message: err.to_string(),
        }
    }
}

impl From<report::Error> for CommandError {
    fn from(err: report::Error) -> Self {
        let kind = match err {
            report::Error::Blank | report::Error::TooLong | report::Error::ModelTooLong => {
                FailureKind::Invalid
            }
            report::Error::Offline => FailureKind::Offline,
            report::Error::NotSent => FailureKind::Unavailable,
        };
        CommandError {
            kind,
            message: err.to_string(),
        }
    }
}

#[tauri::command]
pub async fn send_report<R: tauri::Runtime>(
    app: tauri::AppHandle<R>,
    reporter: tauri::State<'_, Reporter>,
    kind: ReportKind,
    text: String,
    model: String,
    screen: String,
) -> Result<(), CommandError> {
    let version = app.package_info().version.to_string();
    let report = Report::new(kind, text, &model, version, &screen)?;
    Ok(reporter.send(&report).await?)
}

#[tauri::command]
pub async fn favorites(favorites: tauri::State<'_, Store>) -> Result<Favorites, CommandError> {
    Ok(favorites.list().await?)
}

#[tauri::command]
pub async fn add_favorite(
    ebus: tauri::State<'_, ebus::Client>,
    favorites: tauri::State<'_, Store>,
    stop_id: StopId,
    group: RouteGroup,
    direction: DirectionKey,
) -> Result<Favorites, CommandError> {
    let station = ebus.stop_arrivals(&stop_id, Purpose::Tap).await?;
    let favorite = station
        .favorite(&group, &direction)
        .ok_or(favorites::Error::NotAtStation)?;
    Ok(favorites.add(favorite).await?)
}

#[tauri::command]
pub async fn remove_favorite(
    favorites: tauri::State<'_, Store>,
    station: StopId,
    group: RouteGroup,
    directions: Vec<DirectionKey>,
) -> Result<Favorites, CommandError> {
    Ok(favorites.remove(station, group, directions).await?)
}

#[tauri::command]
pub async fn add_route_favorite(
    favorites: tauri::State<'_, Store>,
    favorite: RouteFavorite,
) -> Result<Favorites, CommandError> {
    Ok(favorites.add_route(favorite).await?)
}

#[tauri::command]
pub async fn remove_route_favorite(
    favorites: tauri::State<'_, Store>,
    group: RouteGroup,
) -> Result<Favorites, CommandError> {
    Ok(favorites.remove_route(group).await?)
}

#[tauri::command]
pub async fn favorite_times(
    ebus: tauri::State<'_, ebus::Client>,
    trip_changes: tauri::State<'_, TripChanges>,
    favorites: tauri::State<'_, Store>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    priority: Priority,
) -> Result<FavoriteTimes, CommandError> {
    requests
        .run(id, async {
            let list = favorites.list().await?;
            let directions: Vec<&FavoriteDirection> =
                list.stations.iter().flat_map(|f| &f.directions).collect();
            let times = ebus.fav_times(&directions, priority.into()).await?;
            let mut stations = favorite_stations(&list.stations, times.etas);
            if let Some(now) = times.site_time {
                trip_changes
                    .apply_to_favorites(&ebus, &mut stations, now)
                    .await;
            }
            Ok(FavoriteTimes {
                stations,
                age_s: times.age_s,
            })
        })
        .await
}

#[tauri::command]
pub async fn station(
    ebus: tauri::State<'_, ebus::Client>,
    trip_changes: tauri::State<'_, TripChanges>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    stop_id: StopId,
    priority: Priority,
) -> Result<Station, CommandError> {
    requests
        .run(id, async {
            let mut station = ebus.stop_arrivals(&stop_id, priority.into()).await?;
            trip_changes.apply_to_station(&ebus, &mut station).await;
            Ok(station)
        })
        .await
}

const NEAR_RADIUS_M: u32 = 300;
const WIDE_RADIUS_M: u32 = 1000;

#[tauri::command]
pub async fn nearby(
    ebus: tauri::State<'_, ebus::Client>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    at: Point,
    priority: Priority,
) -> Result<Nearby, CommandError> {
    requests.run(id, nearby_of(&ebus, at, priority)).await
}

async fn nearby_of(
    ebus: &ebus::Client,
    at: Point,
    priority: Priority,
) -> Result<Nearby, CommandError> {
    let purpose = priority.into();
    let near = ebus.nearby(at, NEAR_RADIUS_M, purpose).await?;
    if !near.stations.is_empty() {
        return Ok(near);
    }
    let mut wide = ebus.nearby(at, WIDE_RADIUS_M, purpose).await?;
    wide.widened_from_m = Some(NEAR_RADIUS_M);
    Ok(wide)
}

#[tauri::command]
pub async fn route(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    trip_changes: tauri::State<'_, TripChanges>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    group: RouteGroup,
    priority: Priority,
) -> Result<Route, CommandError> {
    requests
        .run(id, async {
            let mut route = ebus.route_live(&group, priority.into()).await?;
            checks.check(&mut route);
            trip_changes.apply_to_route(&ebus, &mut route).await;
            Ok(route)
        })
        .await
}

#[tauri::command]
pub async fn check_route(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    group: RouteGroup,
) -> Result<Route, CommandError> {
    requests
        .run(id, async {
            let mut route = ebus.route_live(&group, Purpose::CrossCheck).await?;
            checks.check(&mut route);
            Ok(route)
        })
        .await
}

#[tauri::command]
#[expect(
    clippy::too_many_arguments,
    reason = "Tauri injects each State as its own argument"
)]
pub async fn evidence(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    requests: tauri::State<'_, Requests>,
    id: RequestId,
    group: RouteGroup,
    direction: DirectionKey,
    stop_id: StopId,
    priority: Priority,
) -> Result<Evidence, CommandError> {
    requests
        .run(id, async {
            let mut route = ebus.route_live(&group, priority.into()).await?;
            checks.check(&mut route);
            checks
                .evidence(&route, &direction, &stop_id)
                .ok_or_else(|| {
                    tracing::warn!(
                        "routeLive: {} has no Stop {}",
                        direction.route_id.0,
                        stop_id.0
                    );
                    ebus::Error::FormatChanged.into()
                })
        })
        .await
}

#[tauri::command]
pub async fn timetable(
    ebus: tauri::State<'_, ebus::Client>,
    timetables: tauri::State<'_, Timetables>,
    group: RouteGroup,
    date: SiteDate,
    priority: Priority,
) -> Result<Timetable, CommandError> {
    Ok(timetables
        .of_day(&ebus, &group, &date, priority.into())
        .await?)
}

#[tauri::command]
pub async fn route_line(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
    group: RouteGroup,
) -> Result<Vec<RouteLine>, CommandError> {
    let name = format!("route-line-{}.json", group.0);
    Ok(cache.kept_or_fetch(&name, ebus.route_line(&group)).await?)
}

#[tauri::command]
pub async fn stations(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
) -> Result<Vec<ListedStation>, CommandError> {
    Ok(cache
        .kept_or_fetch("stations.json", ebus.all_stations())
        .await?)
}

const ROUTE_LIST_FILE: &str = "routes.json";
const KEPT_ROUTE_LIST_IS_THE_SITES_ANSWER_FOR: Duration = Duration::from_mins(5);

#[tauri::command]
pub async fn routes(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
    priority: Priority,
) -> Result<Vec<ListedRoute>, CommandError> {
    Ok(cache
        .kept_or_fetch(ROUTE_LIST_FILE, ebus.all_routes(priority.into()))
        .await?)
}

#[tauri::command]
pub async fn unlisted_routes(
    ebus: tauri::State<'_, ebus::Client>,
    cache: tauri::State<'_, DeviceCache>,
    groups: Vec<RouteGroup>,
) -> Result<Vec<RouteGroup>, CommandError> {
    let answers_every_group = |all: &Vec<ListedRoute>, age: Option<Duration>| {
        age.is_some_and(|age| age < KEPT_ROUTE_LIST_IS_THE_SITES_ANSWER_FOR)
            || unlisted(&groups, all).is_empty()
    };
    let fetch = ebus.all_routes(Purpose::CrossCheck);
    let all = cache
        .kept_if_or_fetch(ROUTE_LIST_FILE, answers_every_group, fetch)
        .await?;
    Ok(unlisted(&groups, &all))
}

fn unlisted(groups: &[RouteGroup], all: &[ListedRoute]) -> Vec<RouteGroup> {
    let listed: HashSet<&RouteGroup> = all.iter().map(|r| &r.route_group).collect();
    groups
        .iter()
        .filter(|g| !listed.contains(g))
        .cloned()
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{
        domain::{
            Eta,
            Leg,
            RouteId, //
        },
        ebus::{
            fake_clock::{
                FakeClock,
                side_by_side,
                until, //
            },
            schedule::Timer, //
        }, //
    };
    use serde_json::{
        Value,
        json, //
    };
    use std::{
        sync::Arc,
        time::Duration, //
    };
    use tauri::Manager;
    use tempfile::TempDir;
    use wiremock::{
        Mock,
        MockServer,
        ResponseTemplate,
        matchers::{
            body_json,
            body_partial_json,
            header,
            method,
            path, //
        }, //
    };

    const HOME_PAGE: &str = "/ibusWeb/";
    const STOP_ARRIVALS: &str = "/ibusWeb/api/stopArrivals/";

    fn whole(route_id: &str) -> DirectionKey {
        DirectionKey {
            route_id: RouteId(route_id.to_owned()),
            leg: None,
        }
    }

    fn sample(name: &str) -> Value {
        let file = format!("{}/../samples/{name}", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    fn time_texts(value: &Value, texts: &mut std::collections::BTreeSet<String>) {
        match value {
            Value::Object(fields) => {
                if let Some(Value::String(text)) = fields.get("time").and_then(|t| t.get(0)) {
                    texts.insert(text.clone());
                }
                fields.values().for_each(|v| time_texts(v, texts));
            }
            Value::Array(items) => items.iter().for_each(|v| time_texts(v, texts)),
            _ => {}
        }
    }

    #[test]
    fn every_time_text_in_the_samples_reads_as_an_eta_of_its_own() {
        let dir = format!("{}/../samples", env!("CARGO_MANIFEST_DIR"));
        let mut texts = std::collections::BTreeSet::new();
        for entry in std::fs::read_dir(dir).unwrap() {
            let name = entry.unwrap().file_name().into_string().unwrap();
            time_texts(&sample(&name), &mut texts);
        }
        let mut read: Vec<(Eta, &str)> = Vec::new();
        for text in &texts {
            let eta = Eta::parse(text);
            assert_ne!(eta, Eta::NoData, "the site sends {text:?}; give it an Eta");
            let same = read.iter().find(|(e, _)| *e == eta && text.contains(':'));
            if let Some((_, other)) = same {
                panic!(
                    "{text:?} and {other:?} read as one Eta; keep the mark that tells them apart"
                );
            }
            read.push((eta, text));
        }
    }

    async fn fake_site() -> MockServer {
        let site = MockServer::start().await;
        mount_home(&site).await;
        site
    }

    async fn mount_home(site: &MockServer) {
        Mock::given(method("GET"))
            .and(path(HOME_PAGE))
            .respond_with(
                ResponseTemplate::new(200).insert_header("set-cookie", "csrftoken=tok; Path=/"),
            )
            .mount(site)
            .await;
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

    fn app_for(site: &MockServer) -> tauri::App<tauri::test::MockRuntime> {
        app_on(site, Arc::default())
    }

    fn client_on(site: &MockServer, clock: Arc<FakeClock>) -> ebus::Client {
        let home = reqwest::Url::parse(&format!("{}/ibusWeb/", site.uri())).unwrap();
        ebus::Client::new(home, clock).unwrap()
    }

    fn app_on(site: &MockServer, clock: Arc<FakeClock>) -> tauri::App<tauri::test::MockRuntime> {
        let app = tauri::test::mock_app();
        app.manage(client_on(site, Arc::clone(&clock)));
        app.manage(clock);
        app.manage(Checks::default());
        app.manage(TripChanges::default());
        app.manage(Timetables::default());
        app.manage(Requests::default());
        app
    }

    fn request_id() -> RequestId {
        static LAST: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
        let id = LAST.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        RequestId(id)
    }

    fn wait_s(app: &tauri::App<tauri::test::MockRuntime>, seconds: u64) {
        let clock = app.state::<Arc<FakeClock>>();
        clock.advance_to(clock.now() + Duration::from_secs(seconds));
    }

    fn to_ui<T: Serialize>(result: Result<T, CommandError>) -> Result<Value, Value> {
        result
            .map(|v| serde_json::to_value(v).unwrap())
            .map_err(|e| serde_json::to_value(e).unwrap())
    }

    async fn run_station(site: &MockServer, stop_id: &str) -> Result<Value, Value> {
        let app = app_for(site);
        to_ui(
            station(
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                StopId(stop_id.to_owned()),
                TAP,
            )
            .await,
        )
    }

    const TAP: Priority = Priority::Tap;
    const POLL: Priority = Priority::Poll;
    const FAVORITES_POLL: Duration = Duration::from_secs(20);
    const ROUTE_LIVE: &str = "/ibusWeb/api/routeLive/";
    const ROUTE_1: &str = "LHY30101,LHY30102";

    async fn run_route(site: &MockServer, group: &str) -> Result<Value, Value> {
        let app = app_for(site);
        to_route(&app, group).await
    }

    async fn to_route(
        app: &tauri::App<tauri::test::MockRuntime>,
        group: &str,
    ) -> Result<Value, Value> {
        wait_s(app, 20);
        to_ui(
            route(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                RouteGroup(group.to_owned()),
                TAP,
            )
            .await,
        )
    }

    fn route_1_at(server_time: &str, edit: impl FnOnce(&mut Value)) -> Value {
        let mut live = sample("routeLive_route1_running.json");
        live["server_time"] = json!(server_time);
        edit(&mut live);
        live
    }

    async fn answer_route(site: &MockServer, live: &Value) {
        site.reset().await;
        mount_home(site).await;
        answer_at(
            site,
            ROUTE_LIVE,
            ResponseTemplate::new(200).set_body_json(live),
        )
        .await;
    }

    fn go_check(route: &Value, index: usize) -> &Value {
        &route["directions"][0]["stops"][index]["check"]
    }

    fn backed() -> Value {
        json!({"kind": "backed", "slip": null, "stalledMinutes": null})
    }

    #[tokio::test]
    async fn an_eta_tied_to_a_vehicle_on_the_road_is_backed() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;

        let route = run_route(&site, ROUTE_1).await.unwrap();

        assert_eq!(go_check(&route, 15), &backed());
    }

    fn stop_16_shows(server_time: &str, eta: &str) -> Value {
        route_1_at(server_time, |live| {
            live["go"][15]["time"] = json!([eta, ""]);
        })
    }

    async fn read_stop_16(
        site: &MockServer,
        app: &tauri::App<tauri::test::MockRuntime>,
        reads: &[(&str, &str)],
    ) -> Value {
        let mut route = Value::Null;
        for (server_time, eta) in reads {
            answer_route(site, &stop_16_shows(server_time, eta)).await;
            route = to_route(app, ROUTE_1).await.unwrap();
        }
        route
    }

    async fn check_after_reads(reads: &[(&str, &str)]) -> Value {
        let site = fake_site().await;
        let app = app_for(&site);
        let route = read_stop_16(&site, &app, reads).await;
        go_check(&route, 15).clone()
    }

    #[tokio::test]
    async fn a_trip_whose_predicted_time_moved_2_minutes_later_has_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T16:41:14", "8分"),
        ])
        .await;

        assert_eq!(
            check,
            json!({"kind": "backed", "slip": {"times": 1, "minutes": 2}, "stalledMinutes": null})
        );
    }

    #[tokio::test]
    async fn a_trip_whose_predicted_time_moved_1_minute_later_has_not_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T16:41:14", "7分"),
        ])
        .await;

        assert_eq!(check, backed());
    }

    #[tokio::test]
    async fn a_slip_counts_each_read_later_than_all_before_it() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T16:41:14", "8分"),
            ("2026-12-10T16:42:14", "6分"),
            ("2026-12-10T16:43:14", "7分"),
            ("2026-12-10T16:44:14", "7分"),
        ])
        .await;

        assert_eq!(check["slip"], json!({"times": 3, "minutes": 4}));
    }

    #[tokio::test]
    async fn a_trip_that_slipped_and_came_back_has_not_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T16:41:14", "9分"),
            ("2026-12-10T16:42:14", "6分"),
        ])
        .await;

        assert_eq!(check["slip"], Value::Null);
    }

    #[tokio::test]
    async fn another_vehicle_tied_to_a_stop_starts_a_new_trip() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &stop_16_shows("2026-12-10T16:40:14", "7分")).await;
        to_route(&app, ROUTE_1).await.unwrap();
        let other_bus = route_1_at("2026-12-10T16:41:14", |live| {
            live["go"][15]["time"] = json!(["12分", ""]);
            live["go"][15]["car_no"] = json!("EAL-2512");
        });
        answer_route(&site, &other_bus).await;

        let route = to_route(&app, ROUTE_1).await.unwrap();

        assert_eq!(go_check(&route, 15), &backed());
    }

    const NEXT_LOOP: [(&str, &str); 3] = [
        ("2026-12-10T16:40:14", "7分"),
        ("2026-12-10T16:47:14", "進站中"),
        ("2026-12-10T16:48:14", "58分"),
    ];

    #[tokio::test]
    async fn the_same_vehicle_on_its_next_loop_has_not_slipped() {
        let check = check_after_reads(&NEXT_LOOP).await;

        assert_eq!(check["slip"], Value::Null);
    }

    #[tokio::test]
    async fn the_same_vehicle_read_again_on_a_later_loop_has_not_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T18:00:14", "10分"),
        ])
        .await;

        assert_eq!(check["slip"], Value::Null);
    }

    #[tokio::test]
    async fn a_vehicle_back_to_minutes_after_arriving_has_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", "7分"),
            ("2026-12-10T16:45:14", "即將進站"),
            ("2026-12-10T16:46:14", "4分"),
        ])
        .await;

        assert_eq!(check["slip"], json!({"times": 1, "minutes": 3}));
    }

    fn eal_0575(live: &mut Value) -> &mut Value {
        let vehicles = live["vehicles"]["go"].as_array_mut().unwrap();
        vehicles
            .iter_mut()
            .find(|v| v["plate"] == "EAL-0575")
            .unwrap()
    }

    const METRES_PER_LAT: f64 = 111_194.93;

    async fn check_after_moving(server_time: &str, moved_m: f64, after_idx: u32) -> Value {
        let site = fake_site().await;
        let app = app_for(&site);
        let first = route_1_at("2026-12-10T16:40:14", |_| {});
        let lat = eal_0575(&mut first.clone())["lat"].as_f64().unwrap();
        answer_route(&site, &first).await;
        to_route(&app, ROUTE_1).await.unwrap();
        let later = route_1_at(server_time, |live| {
            let bus = eal_0575(live);
            bus["lat"] = json!(lat + moved_m / METRES_PER_LAT);
            bus["posAgeS"] = json!(0);
            bus["afterIdx"] = json!(after_idx);
        });
        answer_route(&site, &later).await;
        let route = to_route(&app, ROUTE_1).await.unwrap();
        go_check(&route, 15).clone()
    }

    #[tokio::test]
    async fn a_vehicle_that_stood_still_for_3_minutes_is_stalled() {
        let check = check_after_moving("2026-12-10T16:43:12", 0.0, 11).await;

        assert_eq!(check["stalledMinutes"], 3);
    }

    #[tokio::test]
    async fn a_vehicle_that_stood_still_for_179_seconds_is_not_stalled() {
        let check = check_after_moving("2026-12-10T16:43:11", 0.0, 11).await;

        assert_eq!(check["stalledMinutes"], Value::Null);
    }

    #[tokio::test]
    async fn a_vehicle_that_moved_under_50_m_is_stalled() {
        let check = check_after_moving("2026-12-10T16:44:12", 49.5, 11).await;

        assert_eq!(check["stalledMinutes"], 4);
    }

    #[tokio::test]
    async fn a_vehicle_that_moved_50_m_is_not_stalled() {
        let check = check_after_moving("2026-12-10T16:44:12", 50.5, 11).await;

        assert_eq!(check["stalledMinutes"], Value::Null);
    }

    #[tokio::test]
    async fn a_vehicle_read_still_up_to_5_minutes_apart_stays_stalled() {
        let site = fake_site().await;
        let app = app_for(&site);
        let mut route = Value::Null;
        for at in [
            "2026-12-10T16:40:14",
            "2026-12-10T16:44:14",
            "2026-12-10T16:49:14",
        ] {
            let live = route_1_at(at, |live| eal_0575(live)["posAgeS"] = json!(0));
            answer_route(&site, &live).await;
            route = to_route(&app, ROUTE_1).await.unwrap();
        }

        assert_eq!(go_check(&route, 15)["stalledMinutes"], 9);
    }

    #[tokio::test]
    async fn a_vehicle_read_still_again_an_hour_later_is_not_stalled() {
        let check = check_after_moving("2026-12-10T17:40:14", 0.0, 11).await;

        assert_eq!(check["stalledMinutes"], Value::Null);
    }

    #[tokio::test]
    async fn a_vehicle_that_passed_a_stop_is_not_stalled() {
        let check = check_after_moving("2026-12-10T16:44:12", 0.0, 12).await;

        assert_eq!(check["stalledMinutes"], Value::Null);
    }

    async fn requests_to(site: &MockServer, endpoint: &str) -> usize {
        let requests = site.received_requests().await.unwrap();
        requests.iter().filter(|r| r.url.path() == endpoint).count()
    }

    async fn until_asked(site: &MockServer, endpoint: &str, count: usize, within: Duration) {
        let what = format!("{endpoint} asked {count} times");
        until(&what, within, || async {
            requests_to(site, endpoint).await >= count
        })
        .await;
    }

    async fn run_check_route(
        app: &tauri::App<tauri::test::MockRuntime>,
        group: &str,
    ) -> Result<Value, Value> {
        to_ui(
            check_route(
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                RouteGroup(group.to_owned()),
            )
            .await,
        )
    }

    #[tokio::test]
    async fn a_route_fetched_under_20_s_ago_is_shared_by_every_screen() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;
        let app = app_for(&site);
        let group = || RouteGroup(ROUTE_1.to_owned());
        let stop = || StopId(STOP_16.to_owned());
        let direction = || whole("LHY30101");

        let mut shown = to_ui(
            route(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                group(),
                TAP,
            )
            .await,
        )
        .unwrap();
        wait_s(&app, 19);
        let checked = run_check_route(&app, ROUTE_1).await.unwrap();
        evidence(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            group(),
            direction(),
            stop(),
            TAP,
        )
        .await
        .unwrap();

        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 1);
        shown["ageS"] = json!(19);
        assert_eq!(checked, shown);
        wait_s(&app, 1);
        run_check_route(&app, ROUTE_1).await.unwrap();
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 2);
    }

    const SITE_DELAY: Duration = Duration::from_millis(300);

    #[tokio::test]
    async fn a_kept_station_carries_the_age_of_the_answer() {
        let site = site_at_13209().await;
        let app = app_for(&site);
        let run = || {
            station(
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                StopId("13209".to_owned()),
                TAP,
            )
        };

        let first = to_ui(run().await).unwrap();
        wait_s(&app, 19);
        let kept = to_ui(run().await).unwrap();

        assert_eq!((&first["ageS"], &kept["ageS"]), (&json!(0), &json!(19)));
    }

    fn format_changed() -> Value {
        failure("formatChanged", "公車網站改版了，這個 app 需要更新")
    }

    #[tokio::test]
    async fn a_station_answer_the_app_cannot_read_is_asked_again_at_once() {
        let site = fake_site().await;
        let mut body = sample("stopArrivals_spot_13209.json");
        body["server_time"] = json!("not a time");
        answer(&site, ResponseTemplate::new(200).set_body_json(&body)).await;
        let app = app_for(&site);
        let ask = || {
            station(
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                StopId("13209".to_owned()),
                TAP,
            )
        };

        let first = to_ui(ask().await);
        let again = to_ui(ask().await);

        assert_eq!(
            [first, again],
            [Err(format_changed()), Err(format_changed())]
        );
        assert_eq!(requests_to(&site, STOP_ARRIVALS).await, 2);
    }

    #[tokio::test]
    async fn a_stop_the_site_keeps_out_of_any_spot_still_opens() {
        let site = fake_site().await;
        let body = sample("sa.json");
        answer(&site, ResponseTemplate::new(200).set_body_json(&body)).await;

        let station = run_station(&site, "4856").await.unwrap();

        let stop = &body["stops"][0];
        assert_eq!(station["name"], json!("東山里"));
        assert_eq!(station["stopId"], json!("4856"));
        assert_eq!(
            station["position"],
            json!({"lat": stop["lat"], "lon": stop["lon"]})
        );
        assert_eq!(row_of(&station, "265")["eta"], json!({"kind": "arriving"}));
    }

    #[tokio::test]
    async fn a_route_answer_the_app_cannot_read_is_asked_again_at_once() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("not a time", |_| {})).await;
        let app = app_for(&site);
        let group = || RouteGroup(ROUTE_1.to_owned());
        let ask = || {
            route(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                group(),
                TAP,
            )
        };

        let first = to_ui(ask().await);
        let again = to_ui(ask().await);

        assert_eq!(
            [first, again],
            [Err(format_changed()), Err(format_changed())]
        );
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 2);
    }

    async fn to_evidence(
        app: &tauri::App<tauri::test::MockRuntime>,
        stop_id: &str,
    ) -> Result<Value, Value> {
        wait_s(app, 20);
        evidence_at_once(app, stop_id).await
    }

    async fn evidence_at_once(
        app: &tauri::App<tauri::test::MockRuntime>,
        stop_id: &str,
    ) -> Result<Value, Value> {
        let result = evidence(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            RouteGroup(ROUTE_1.to_owned()),
            whole("LHY30101"),
            StopId(stop_id.to_owned()),
            TAP,
        )
        .await;
        to_ui(result)
    }

    const STOP_16: &str = "4909";

    #[tokio::test]
    async fn evidence_shows_the_backing_vehicle_and_the_etas_read() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &stop_16_shows("2026-12-10T16:40:14", "7分")).await;
        to_evidence(&app, STOP_16).await.unwrap();
        answer_route(&site, &stop_16_shows("2026-12-10T16:41:14", "8分")).await;

        let found = to_evidence(&app, STOP_16).await.unwrap();

        assert_eq!(
            found,
            json!({
                "check": {"kind": "backed", "slip": {"times": 1, "minutes": 2}, "stalledMinutes": null},
                "vehicle": {
                    "plate": "EAL-0575",
                    "position": {"lat": 24.964_701_666_666_667, "lon": 121.2378},
                    "positionAgeS": 2,
                    "speedKmh": 16.0,
                    "accessible": true,
                    "passed": {"name": "台灣拉鍊", "stopsAway": 5},
                },
                "history": [
                    {"hour": 16, "minute": 40, "eta": {"kind": "minutes", "value": 7}},
                    {"hour": 16, "minute": 41, "eta": {"kind": "minutes", "value": 8}},
                ],
                "ageS": 0,
            })
        );
    }

    #[tokio::test]
    async fn evidence_of_the_next_loop_shows_only_its_own_etas() {
        let site = fake_site().await;
        let app = app_for(&site);
        read_stop_16(&site, &app, &NEXT_LOOP).await;

        let found = to_evidence(&app, STOP_16).await.unwrap();

        assert_eq!(
            found["history"],
            json!([{
                "hour": 16,
                "minute": 48,
                "eta": {"kind": "minutes", "value": 58},
            }])
        );
    }

    #[tokio::test]
    async fn evidence_without_a_backing_vehicle_has_no_vehicle() {
        let site = fake_site().await;
        let app = app_for(&site);
        let live = route_1_at("2026-12-10T16:40:14", |live| {
            live["go"][15]["car_no"] = json!("");
        });
        answer_route(&site, &live).await;

        let found = to_evidence(&app, STOP_16).await.unwrap();

        assert_eq!(
            (&found["check"], &found["vehicle"]),
            (&json!({"kind": "noVehicle"}), &Value::Null)
        );
        assert_eq!(found["history"].as_array().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn evidence_for_a_stop_the_route_lacks_is_a_format_change() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;

        assert_eq!(
            to_evidence(&app, "13209").await,
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );
    }

    #[tokio::test]
    async fn a_route_answer_lacking_the_evidence_stop_is_still_kept_for_the_route() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;
        let group = RouteGroup(ROUTE_1.to_owned());

        let lacking = evidence_at_once(&app, "13209").await;
        let shown = route(
            app.state(),
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            group,
            TAP,
        )
        .await;
        let checked = run_check_route(&app, ROUTE_1).await;

        assert_eq!(lacking, Err(format_changed()));
        assert!(shown.is_ok() && checked.is_ok());
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 1);
    }

    #[tokio::test]
    async fn evidence_for_a_stop_the_route_lacks_is_not_asked_again_within_20_s() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;

        let first = evidence_at_once(&app, "13209").await;
        let again = evidence_at_once(&app, "13209").await;

        assert_eq!(
            [first, again],
            [Err(format_changed()), Err(format_changed())]
        );
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 1);
    }

    #[tokio::test]
    async fn an_eta_tied_to_no_vehicle_on_the_road_has_no_backing_vehicle() {
        let site = fake_site().await;
        let live = route_1_at("2026-12-10T16:40:14", |live| {
            live["go"][15]["car_no"] = json!("");
            live["go"][16]["car_no"] = json!("NOT-0000");
        });
        answer_route(&site, &live).await;

        let route = run_route(&site, ROUTE_1).await.unwrap();

        let no_vehicle = json!({"kind": "noVehicle"});
        assert_eq!(
            (go_check(&route, 15), go_check(&route, 16)),
            (&no_vehicle, &no_vehicle)
        );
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
                "check": backed(),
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
                "speedKmh": 0.0,
                "accessible": true,
            })
        );
        assert_eq!(vehicle("EAL-5951")["afterStop"], Value::Null);
    }

    #[tokio::test]
    async fn a_route_with_no_buses_has_no_vehicles() {
        let site = fake_site().await;
        answer_route(&site, &sample("routeLive.json")).await;

        let route = run_route(&site, "LHY34201").await.unwrap();

        let directions = route["directions"].as_array().unwrap();
        assert!(directions.iter().all(|d| d["vehicles"] == json!([])));
        assert_eq!(
            directions[0]["stops"][0]["eta"],
            json!({"kind": "scheduled", "hour": 16, "minute": 0})
        );
    }

    #[derive(Debug, PartialEq)]
    struct Half {
        leg: Value,
        to: Value,
        stops: usize,
        first: Value,
        last: Value,
    }

    fn half(leg: &str, to: &str, stops: usize, first: &str, last: &str) -> Half {
        Half {
            leg: json!(leg),
            to: json!(to),
            stops,
            first: json!(first),
            last: json!(last),
        }
    }

    fn halves(route: &Value) -> Vec<Half> {
        let directions = route["directions"].as_array().unwrap();
        directions
            .iter()
            .map(|d| {
                let stops = d["stops"].as_array().unwrap();
                Half {
                    leg: d["leg"].clone(),
                    to: d["destination"].clone(),
                    stops: stops.len(),
                    first: stops[0]["name"].clone(),
                    last: stops[stops.len() - 1]["name"].clone(),
                }
            })
            .collect()
    }

    async fn route_from(live: &Value) -> Value {
        let site = fake_site().await;
        answer_route(&site, live).await;
        run_route(&site, "R").await.unwrap()
    }

    #[tokio::test]
    async fn route_102_turns_back_into_two_directions_sharing_the_turning_stop() {
        let route = route_from(&sample("routeLive_route102_withShape.json")).await;

        assert_eq!(
            halves(&route),
            [
                half("out", "景雲新村", 16, "桃園公車站", "景雲新村"),
                half("back", "桃園", 19, "景雲新村", "統領百貨"),
            ]
        );
        assert_eq!(route["directions"][1]["routeId"], "LHY30301");
    }

    #[tokio::test]
    async fn route_101_turns_back_into_two_directions() {
        let route = route_from(&sample("routeLive.json")).await;

        let halves = halves(&route);
        let to: Vec<[&Value; 2]> = halves.iter().map(|h| [&h.to, &h.last]).collect();
        assert_eq!(
            to,
            [
                [&json!("果菜市場"), &json!("果菜市場")],
                [&json!("桃園巨蛋"), &json!("桃園巨蛋")],
            ]
        );
    }

    #[tokio::test]
    async fn a_turning_stop_not_shared_starts_the_way_back_after_it() {
        let mut live = sample("routeLive_route102_withShape.json");
        live["go"][15]["backStopShared"] = json!(false);

        let route = route_from(&live).await;

        let halves = halves(&route);
        assert_eq!((halves[1].stops, &halves[1].first), (18, &json!("福國街")));
    }

    #[tokio::test]
    async fn a_route_that_never_turns_back_stays_one_circular_direction() {
        let mut live = sample("routeLive.json");
        for stop in live["go"].as_array_mut().unwrap() {
            stop["isReturn"] = json!(false);
        }

        let route = route_from(&live).await;

        let directions = route["directions"].as_array().unwrap();
        assert_eq!(directions.len(), 1);
        assert_eq!(
            (directions[0].get("leg"), &directions[0]["destination"]),
            (None, &json!("桃園巨蛋"))
        );
    }

    fn buses_by_half(route: &Value) -> Vec<Vec<Value>> {
        fn buses(direction: &Value) -> Vec<Value> {
            let vehicles = direction["vehicles"].as_array().unwrap();
            let bus = |v: &Value| json!([v["plate"], v["afterStop"]]);
            vehicles.iter().map(bus).collect()
        }
        route["directions"]
            .as_array()
            .unwrap()
            .iter()
            .map(buses)
            .collect()
    }

    fn on_the_way_back(edit: impl FnOnce(&mut Value)) -> Value {
        let mut live = sample("routeLive_route102_withShape.json");
        let next = live["go"][21].clone();
        let bus = &mut live["vehicles"]["go"][0];
        bus["afterIdx"] = json!(21);
        bus["segment"] = json!(2);
        bus["lat"] = next["lat"].clone();
        bus["lon"] = next["lon"].clone();
        edit(bus);
        live
    }

    #[tokio::test]
    async fn a_bus_on_the_way_out_shows_only_on_the_way_out() {
        let route = route_from(&sample("routeLive_route102_withShape.json")).await;

        let buses = buses_by_half(&route);
        assert_eq!((&buses[0][0][0], buses[1].len()), (&json!("526-U7"), 0));
    }

    #[tokio::test]
    async fn a_bus_on_the_way_back_shows_on_it_after_its_local_stop() {
        let route = route_from(&on_the_way_back(|_| {})).await;

        assert_eq!(buses_by_half(&route), [vec![], vec![json!(["526-U7", 5])]]);
    }

    #[tokio::test]
    async fn a_bus_just_turned_whose_after_idx_lags_has_passed_the_turning_stop() {
        let live = sample("routeLive_route102_withShape.json");
        let turn = live["go"][15].clone();
        let live = on_the_way_back(|bus| {
            bus["afterIdx"] = json!(15);
            bus["lat"] = turn["lat"].clone();
            bus["lon"] = turn["lon"].clone();
        });

        let route = route_from(&live).await;

        assert_eq!(buses_by_half(&route)[1], [json!(["526-U7", 0])]);
    }

    #[tokio::test]
    async fn stops_numbered_backwards_still_split_without_a_panic() {
        let mut live = on_the_way_back(|_| {});
        for (i, stop) in live["go"].as_array_mut().unwrap().iter_mut().enumerate() {
            stop["idx"] = json!(100 - i);
        }

        let route = route_from(&live).await;

        assert_eq!(buses_by_half(&route)[1].len(), 1);
    }

    #[tokio::test]
    async fn a_bus_without_a_segment_past_the_turning_stop_is_on_the_way_back() {
        let live = on_the_way_back(|bus| {
            bus.as_object_mut().unwrap().remove("segment");
        });

        let route = route_from(&live).await;

        assert_eq!(buses_by_half(&route)[1].len(), 1);
    }

    #[tokio::test]
    async fn a_bus_on_the_way_out_backs_etas_on_the_way_back() {
        let route = route_from(&sample("routeLive_route102_withShape.json")).await;

        let way_back = &route["directions"][1]["stops"][5];
        assert_eq!(
            (&way_back["name"], &way_back["check"]),
            (&json!("大湳站(G04)"), &backed())
        );
    }

    #[tokio::test]
    async fn evidence_asked_without_a_leg_finds_the_half_with_its_stop() {
        let site = fake_site().await;
        answer_route(&site, &sample("routeLive_route102_withShape.json")).await;
        let app = app_for(&site);
        let group = RouteGroup("LHY30301".to_owned());
        let stop = StopId("576".to_owned());

        let found = evidence(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            group,
            whole("LHY30301"),
            stop,
            TAP,
        )
        .await;

        assert_eq!(to_ui(found).unwrap()["check"], backed());
    }

    #[tokio::test]
    async fn evidence_on_the_way_back_counts_stops_from_the_way_out() {
        let site = fake_site().await;
        answer_route(&site, &sample("routeLive_route102_withShape.json")).await;
        let app = app_for(&site);
        let way_back = DirectionKey {
            route_id: RouteId("LHY30301".to_owned()),
            leg: Some(Leg::Back),
        };
        let group = RouteGroup("LHY30301".to_owned());
        let stop = StopId("576".to_owned());

        let found = to_ui(
            evidence(
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                group,
                way_back,
                stop,
                TAP,
            )
            .await,
        );

        assert_eq!(
            found.unwrap()["vehicle"]["passed"],
            json!({"name": "南華街口", "stopsAway": 18})
        );
    }

    struct BusIn<'a> {
        file: &'a str,
        way: &'a str,
        plate: &'a str,
    }

    const KKA_1852: BusIn = BusIn {
        file: "routeLive_route1816.json",
        way: "back",
        plate: "KKA-1852",
    };

    async fn vehicle_of(bus: &BusIn<'_>, edit: impl FnOnce(&mut Value)) -> Value {
        let mut live = sample(bus.file);
        let raw = live["vehicles"][bus.way].as_array_mut().unwrap();
        edit(raw.iter_mut().find(|v| v["plate"] == bus.plate).unwrap());
        let site = fake_site().await;
        answer_route(&site, &live).await;
        let route = run_route(&site, "R").await.unwrap();
        let way = usize::from(bus.way == "back");
        let vehicles = route["directions"][way]["vehicles"].as_array().unwrap();
        let vehicle = vehicles.iter().find(|v| v["plate"] == bus.plate);
        vehicle.unwrap().clone()
    }

    async fn after_stop_of(bus: &BusIn<'_>, edit: impl FnOnce(&mut Value)) -> Value {
        vehicle_of(bus, edit).await["afterStop"].clone()
    }

    #[tokio::test]
    async fn only_a_vehicle_the_site_marks_1_is_accessible() {
        for (sent, accessible) in [
            (json!(1), true),
            (json!(0), false),
            (Value::Null, false),
            (json!(2), false),
            (json!(-1), false),
            (json!("1"), false),
            (json!({"lift": 1}), false),
        ] {
            let vehicle = vehicle_of(&KKA_1852, |bus| bus["accessibility"] = sent.clone()).await;

            assert_eq!(vehicle["accessible"], json!(accessible), "{sent}");
        }
    }

    #[tokio::test]
    async fn a_vehicle_the_site_says_nothing_about_is_not_accessible() {
        let vehicle = vehicle_of(&KKA_1852, |bus| {
            bus.as_object_mut()
                .unwrap()
                .remove("accessibility")
                .unwrap();
        })
        .await;

        assert_eq!(vehicle["accessible"], json!(false));
    }

    #[tokio::test]
    async fn a_vehicle_whose_after_idx_lags_its_position_passed_the_stop_before_it() {
        let after = after_stop_of(&KKA_1852, |bus| bus["afterIdx"] = json!(3)).await;

        assert_eq!(after, 6);
    }

    #[tokio::test]
    async fn a_vehicle_whose_position_is_over_2_minutes_old_keeps_its_after_idx() {
        let after = after_stop_of(&KKA_1852, |bus| {
            bus["afterIdx"] = json!(3);
            bus["posAgeS"] = json!(121);
        })
        .await;

        assert_eq!(after, 2);
    }

    #[tokio::test]
    async fn a_vehicle_whose_position_is_2_minutes_old_follows_it() {
        let after = after_stop_of(&KKA_1852, |bus| {
            bus["afterIdx"] = json!(3);
            bus["posAgeS"] = json!(120);
        })
        .await;

        assert_eq!(after, 6);
    }

    #[tokio::test]
    async fn a_vehicle_at_the_stop_after_its_after_idx_keeps_its_after_idx() {
        let after = after_stop_of(&KKA_1852, |_| {}).await;

        assert_eq!(after, 6);
    }

    const ON_ROUTE_102: BusIn = BusIn {
        file: "routeLive_route102_withShape.json",
        way: "go",
        plate: "526-U7",
    };

    #[tokio::test]
    async fn a_circular_vehicle_behind_its_after_idx_keeps_it() {
        let after = after_stop_of(&ON_ROUTE_102, |bus| bus["afterIdx"] = json!(6)).await;

        assert_eq!(after, 5);
    }

    #[tokio::test]
    async fn a_circular_vehicle_lagging_on_its_first_pass_stays_on_it() {
        let live = sample(ON_ROUTE_102.file);
        let return_pass = live["go"][31].clone();

        let after = after_stop_of(&ON_ROUTE_102, |bus| {
            bus["afterIdx"] = json!(1);
            bus["lat"] = return_pass["lat"].clone();
            bus["lon"] = return_pass["lon"].clone();
        })
        .await;

        assert_eq!(after, 1);
    }

    #[tokio::test]
    async fn a_vehicle_far_from_every_stop_ahead_keeps_its_after_idx() {
        let eal_3722 = BusIn {
            file: "routeLive_route1_running.json",
            way: "go",
            plate: "EAL-3722",
        };

        let after = after_stop_of(&eal_3722, |_| {}).await;

        assert_eq!(after, 0);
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
    async fn each_half_of_an_out_and_back_route_has_its_own_row_and_destination() {
        let site = site_at_13209().await;

        let station = run_station(&site, "13209").await.unwrap();

        let halves: Vec<(&Value, &Value, &Value)> = station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|r| r["routeNo"] == "130")
            .map(|r| (&r["stopId"], &r["leg"], &r["destination"]))
            .collect();
        assert_eq!(
            halves,
            [
                (&json!("3490"), &json!("back"), &json!("桃園")),
                (&json!("3469"), &json!("out"), &json!("榮民之家")),
            ]
        );
    }

    #[tokio::test]
    async fn a_row_of_a_route_not_out_and_back_keeps_its_dest() {
        let site = site_at_13209().await;

        let station = run_station(&site, "13209").await.unwrap();

        let row = row_of(&station, "5065");
        assert_eq!(
            (&row["destination"], row.get("leg")),
            (&json!("桃客總站"), None)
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
            route_nos[..24],
            [
                "9023", "T105", "9009", "1", "5023", "9069A", "5022", "9069", "5301", "101", "130",
                "5020", "5022A", "5014B", "139", "130", "5068", "5057", "NL", "129", "220A",
                "5016", "5071", "5073",
            ]
        );
        assert_eq!(rows.len(), 35);
        assert!(
            rows[24..]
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
                "stopId": "9",
                "pole": "1340",
                "eta": {"kind": "arriving"},
                "tripChangesKnown": true,
            })
        );
        assert_eq!(rows[10]["eta"], json!({"kind": "minutes", "value": 56}));
        assert_eq!(
            rows[16]["eta"],
            json!({"kind": "scheduled", "hour": 18, "minute": 43})
        );
    }

    fn arrivals_with_times(times: &[Value]) -> Value {
        let routes: Vec<Value> = times
            .iter()
            .enumerate()
            .map(|(i, time)| {
                json!({"routeId": format!("R{i}"), "routeIds": format!("R{i}"), "routeNo": format!("{i}"), "dest": "終點", "time": time})
            })
            .collect();
        json!({
            "server_time": "2026-12-10T16:00:00",
            "spot": {"name": "東山里", "lat": 25.0, "lon": 121.3, "stop_ids": ["1"]},
            "stops": [{"stop_id": "1", "name": "東山里", "station_id": "P", "lat": 25.0, "lon": 121.3, "routes": routes}],
        })
    }

    #[tokio::test]
    async fn a_stop_the_site_gives_the_first_stop_departure_shows_it_as_one() {
        let site = fake_site().await;
        answer_route(&site, &sample("routeLive_route1816.json")).await;

        let route = run_route(&site, "R").await.unwrap();

        let etas: Vec<&Value> = route["directions"][1]["stops"].as_array().unwrap()[..7]
            .iter()
            .map(|s| &s["eta"])
            .collect();
        let scheduled = |minute| json!({"kind": "scheduled", "hour": 22, "minute": minute});
        let first_stop = json!({"kind": "firstStop", "hour": 22, "minute": 30});
        assert_eq!(
            etas,
            [
                &scheduled(30),
                &scheduled(31),
                &scheduled(34),
                &first_stop,
                &first_stop,
                &first_stop,
                &first_stop,
            ]
        );
    }

    #[tokio::test]
    async fn a_route_at_two_poles_keeps_the_pole_that_knows_its_state() {
        let site = fake_site().await;
        let route = |time: Value| json!([{"routeId": "R", "routeIds": "R", "routeNo": "1", "dest": "終點", "time": time}]);
        let pole = |stop_id: &str, station_id: &str, time: Value| json!({"stop_id": stop_id, "name": "東山里", "station_id": station_id, "lat": 25.0, "lon": 121.3, "routes": route(time)});
        let arrivals = json!({
            "server_time": "2026-12-10T23:00:00",
            "spot": {"name": "東山里", "lat": 25.0, "lon": 121.3, "stop_ids": ["1", "2"]},
            "stops": [
                pole("1", "A", json!(["末班已過", "Last bus departed"])),
                pole("2", "B", Value::Null),
            ],
        });
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;

        let station = run_station(&site, "1").await.unwrap();

        let etas: Vec<&Value> = station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["eta"])
            .collect();
        assert_eq!(etas, [&json!({"kind": "lastBusGone"})]);
    }

    #[tokio::test]
    async fn station_puts_headways_shortest_first() {
        let site = fake_site().await;
        let times = [json!(["每30分", ""]), json!(["每8分", ""])];
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(arrivals_with_times(&times)),
        )
        .await;

        let station = run_station(&site, "1").await.unwrap();

        let minutes: Vec<&Value> = station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["eta"]["minutes"])
            .collect();
        assert_eq!(minutes, [&json!(8), &json!(30)]);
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
                &json!({"kind": "scheduled", "hour": 16, "minute": 3}),
                &json!({"kind": "firstStop", "hour": 6, "minute": 5}),
                &json!({"kind": "headway", "minutes": 15}),
                &json!({"kind": "noData"}),
                &json!({"kind": "suspended", "reason": null}),
                &json!({"kind": "lastBusGone"}),
                &json!({"kind": "suspended", "reason": null}),
            ]
        );
    }

    const SCH_CHANGE: &str = "/ibusWeb/ibus_gis/getSchChange/";
    const TT_CHANGE: &str = "/ibusWeb/api/ttChange/";

    fn station_101_waits_for(server_time: &str, time: &str) -> Value {
        let mut arrivals = sample("stopArrivals_spot_13209.json");
        arrivals["server_time"] = json!(server_time);
        arrivals["stops"][0]["routes"][0]["time"] = json!([time, time]);
        arrivals
    }

    async fn trip_change_site(arrivals: &Value) -> MockServer {
        let site = fake_site().await;
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        answer_trip_changes(&site).await;
        site
    }

    async fn answer_trip_changes(site: &MockServer) {
        let sch = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
        answer_at(site, SCH_CHANGE, sch).await;
        let tt = ResponseTemplate::new(200).set_body_json(sample("ttChange.json"));
        answer_at(site, TT_CHANGE, tt).await;
    }

    fn row_of<'a>(station: &'a Value, route_no: &str) -> &'a Value {
        station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .find(|r| r["routeNo"] == route_no)
            .unwrap()
    }

    #[tokio::test]
    async fn a_cancelled_next_trip_shows_its_reason_and_the_next_trip() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:45")).await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({
                "kind": "cancelled",
                "at": {"hour": 18, "minute": 15},
                "next": {"hour": 18, "minute": 45},
                "nextIsFirstStop": false,
                "reason": "駕駛臨時急事",
            })
        );
    }

    #[tokio::test]
    async fn a_cancelled_trip_shows_until_its_departure_passes() {
        let at_departure = station_101_waits_for("2026-12-10T18:15:00", "18:45");
        let site = trip_change_site(&at_departure).await;
        let station = run_station(&site, "13209").await.unwrap();
        assert_eq!(row_of(&station, "101")["eta"]["kind"], "cancelled");

        let after = station_101_waits_for("2026-12-10T18:15:01", "18:45");
        let site = trip_change_site(&after).await;
        let station = run_station(&site, "13209").await.unwrap();
        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({"kind": "scheduled", "hour": 18, "minute": 45})
        );
    }

    #[tokio::test]
    async fn a_cancelled_trip_after_the_next_trip_is_not_shown() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:10")).await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({"kind": "scheduled", "hour": 18, "minute": 10})
        );
    }

    #[tokio::test]
    async fn a_bus_on_the_road_hides_a_cancelled_trip() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "27分")).await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({"kind": "minutes", "value": 27})
        );
    }

    #[tokio::test]
    async fn a_first_stop_departure_is_checked_against_cancelled_trips() {
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "首站 18:45");
        let site = trip_change_site(&arrivals).await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({
                "kind": "cancelled",
                "at": {"hour": 18, "minute": 15},
                "next": {"hour": 18, "minute": 45},
                "nextIsFirstStop": true,
                "reason": "駕駛臨時急事",
            })
        );
    }

    #[tokio::test]
    async fn a_cancelled_trip_before_a_first_stop_departure_sorts_after_scheduled_times() {
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "首站 18:45");
        let site = trip_change_site(&arrivals).await;

        let station = run_station(&site, "13209").await.unwrap();

        let kinds: Vec<&str> = station["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["eta"]["kind"].as_str().unwrap())
            .collect();
        let cancelled = kinds.iter().position(|k| *k == "cancelled").unwrap();
        let last_scheduled = kinds.iter().rposition(|k| *k == "scheduled").unwrap();
        assert!(cancelled > last_scheduled, "{kinds:?}");
    }

    #[tokio::test]
    async fn a_cancelled_trip_sorts_at_its_scheduled_place() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:45")).await;

        let station = run_station(&site, "13209").await.unwrap();

        let route_nos: Vec<&str> = station["rows"].as_array().unwrap()[13..17]
            .iter()
            .map(|r| r["routeNo"].as_str().unwrap())
            .collect();
        assert_eq!(route_nos, ["139", "101", "130", "5068"]);
    }

    async fn suspended_site(time: &str) -> MockServer {
        let site = fake_site().await;
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", time);
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        let mut sch = sample("schChange.json");
        sch["routes"]["LHY34201"]["whole_day"] = json!(true);
        answer_at(
            &site,
            SCH_CHANGE,
            ResponseTemplate::new(200).set_body_json(sch),
        )
        .await;
        let tt = ResponseTemplate::new(200).set_body_json(sample("ttChange.json"));
        answer_at(&site, TT_CHANGE, tt).await;
        site
    }

    #[tokio::test]
    async fn a_whole_day_suspension_shows_the_reason() {
        let site = suspended_site("18:45").await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({"kind": "suspended", "reason": "駕駛臨時急事"})
        );
    }

    #[tokio::test]
    async fn a_bus_on_the_road_hides_a_whole_day_suspension() {
        let site = suspended_site("27分").await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({"kind": "minutes", "value": 27})
        );
    }

    async fn route_ids_sent(site: &MockServer, endpoint: &str) -> Vec<Vec<String>> {
        let requests = site.received_requests().await.unwrap();
        requests
            .iter()
            .filter(|r| r.url.path() == endpoint)
            .map(|r| {
                let body: Value = serde_json::from_slice(&r.body).unwrap();
                let ids = body["routeIds"].as_str().unwrap();
                ids.split(',').map(str::to_owned).collect()
            })
            .collect()
    }

    #[tokio::test]
    async fn trip_changes_are_asked_for_12_directions_at_a_time() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:45")).await;

        run_station(&site, "13209").await.unwrap();

        let batches = route_ids_sent(&site, SCH_CHANGE).await;
        let mut sizes: Vec<usize> = batches.iter().map(Vec::len).collect();
        sizes.sort_unstable();
        assert_eq!(sizes, [10, 12, 12]);
        let mut ids: Vec<String> = batches.concat();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), 34);
    }

    #[tokio::test]
    async fn trip_change_batches_are_asked_at_the_same_time() {
        const SCH_CHANGE_NEVER_ANSWERS: Duration = Duration::from_secs(60);
        const SOONER_THAN_THE_CLIENT_TIMEOUT: Duration = Duration::from_secs(5);
        let site = fake_site().await;
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "27分");
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        let sch = ResponseTemplate::new(200)
            .set_body_json(sample("schChange.json"))
            .set_delay(SCH_CHANGE_NEVER_ANSWERS);
        answer_at(&site, SCH_CHANGE, sch).await;

        tokio::select! {
            _ = run_station(&site, "13209") => panic!("a Station answered without its trip changes"),
            () = until_asked(&site, SCH_CHANGE, 3, SOONER_THAN_THE_CLIENT_TIMEOUT) => {}
        }
    }

    struct SessionPerLoad(std::sync::atomic::AtomicUsize);

    impl wiremock::Respond for SessionPerLoad {
        fn respond(&self, _: &wiremock::Request) -> ResponseTemplate {
            let load = self.0.fetch_add(1, std::sync::atomic::Ordering::SeqCst);
            let cookie = format!("csrftoken=tok{load}; Path=/");
            ResponseTemplate::new(200).insert_header("set-cookie", cookie.as_str())
        }
    }

    #[tokio::test]
    async fn trip_change_batches_sent_on_an_expired_session_reload_it_once() {
        let site = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(HOME_PAGE))
            .respond_with(SessionPerLoad(0.into()))
            .mount(&site)
            .await;
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "27分");
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        let expired = ResponseTemplate::new(400).set_delay(SITE_DELAY);
        Mock::given(method("POST"))
            .and(path(SCH_CHANGE))
            .and(header("X-CSRFToken", "tok0"))
            .respond_with(expired)
            .mount(&site)
            .await;
        let sch = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
        answer_at(&site, SCH_CHANGE, sch).await;

        run_station(&site, "13209").await.unwrap();

        assert_eq!(session_loads(&site).await, 2);
    }

    async fn trip_change_app() -> (MockServer, tauri::App<tauri::test::MockRuntime>) {
        let site = fake_site().await;
        answer_trip_changes(&site).await;
        let app = app_for(&site);
        (site, app)
    }

    async fn station_at(
        app: &tauri::App<tauri::test::MockRuntime>,
        site: &MockServer,
        server_time: &str,
    ) -> Value {
        let arrivals = station_101_waits_for(server_time, "18:45");
        Mock::given(method("POST"))
            .and(path(STOP_ARRIVALS))
            .respond_with(ResponseTemplate::new(200).set_body_json(arrivals))
            .up_to_n_times(1)
            .mount(site)
            .await;
        wait_s(app, 60);
        let result = station(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            StopId("13209".to_owned()),
            TAP,
        )
        .await;
        to_ui(result).unwrap()
    }

    #[tokio::test]
    async fn trip_changes_are_asked_again_after_5_minutes() {
        let (site, app) = trip_change_app().await;

        station_at(&app, &site, "2026-12-10T18:00:00").await;
        station_at(&app, &site, "2026-12-10T18:04:59").await;
        assert_eq!(route_ids_sent(&site, SCH_CHANGE).await.len(), 3);

        station_at(&app, &site, "2026-12-10T18:05:00").await;
        assert_eq!(route_ids_sent(&site, SCH_CHANGE).await.len(), 6);
    }

    #[tokio::test]
    async fn trip_changes_that_fail_to_arrive_again_keep_the_known_ones() {
        let (site, app) = trip_change_app().await;
        station_at(&app, &site, "2026-12-10T18:00:00").await;
        Mock::given(method("POST"))
            .and(path(SCH_CHANGE))
            .respond_with(ResponseTemplate::new(503))
            .with_priority(1)
            .mount(&site)
            .await;

        let station = station_at(&app, &site, "2026-12-10T18:05:00").await;

        assert_eq!(
            row_of(&station, "101")["eta"],
            json!({
                "kind": "cancelled",
                "at": {"hour": 18, "minute": 15},
                "next": {"hour": 18, "minute": 45},
                "nextIsFirstStop": false,
                "reason": "駕駛臨時急事",
            })
        );
    }

    #[tokio::test]
    async fn reasons_are_asked_for_a_cancelled_row_and_kept_30_minutes() {
        let (site, app) = trip_change_app().await;

        station_at(&app, &site, "2026-12-10T17:45:00").await;
        station_at(&app, &site, "2026-12-10T18:14:59").await;
        assert_eq!(
            route_ids_sent(&site, TT_CHANGE).await,
            [vec!["LHY34201".to_owned()]]
        );

        let station = station_at(&app, &site, "2026-12-10T18:15:00").await;
        assert_eq!(route_ids_sent(&site, TT_CHANGE).await.len(), 2);
        assert_eq!(row_of(&station, "101")["eta"]["reason"], "駕駛臨時急事");
    }

    #[tokio::test]
    async fn a_failed_reason_request_is_not_repeated_on_the_next_refresh() {
        let site = fake_site().await;
        let sch = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
        answer_at(&site, SCH_CHANGE, sch).await;
        answer_at(&site, TT_CHANGE, ResponseTemplate::new(400)).await;
        let app = app_for(&site);
        let sent = || async {
            let tt = route_ids_sent(&site, TT_CHANGE).await.len();
            (tt, session_loads(&site).await)
        };

        station_at(&app, &site, "2026-12-10T18:05:00").await;
        let first = sent().await;
        let station = station_at(&app, &site, "2026-12-10T18:06:00").await;

        assert_eq!(sent().await, first);
        assert_eq!(row_of(&station, "101")["eta"]["kind"], "cancelled");
    }

    #[tokio::test]
    async fn a_failed_reason_request_is_asked_again_after_5_minutes() {
        let site = fake_site().await;
        let sch = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
        answer_at(&site, SCH_CHANGE, sch).await;
        answer_at(&site, TT_CHANGE, ResponseTemplate::new(503)).await;
        let app = app_for(&site);

        station_at(&app, &site, "2026-12-10T18:05:00").await;
        station_at(&app, &site, "2026-12-10T18:10:00").await;

        assert_eq!(route_ids_sent(&site, TT_CHANGE).await.len(), 2);
    }

    #[tokio::test]
    async fn trip_changes_the_site_refuses_are_unknown_and_change_no_row() {
        let site = fake_site().await;
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "18:45");
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        let refused = json!({"error": "unavailable"});
        answer_at(
            &site,
            SCH_CHANGE,
            ResponseTemplate::new(200).set_body_json(refused),
        )
        .await;

        let station = run_station(&site, "13209").await.unwrap();

        let row = row_of(&station, "101");
        assert_eq!(
            (&row["eta"], &row["tripChangesKnown"]),
            (
                &json!({"kind": "scheduled", "hour": 18, "minute": 45}),
                &json!(false)
            )
        );
    }

    #[tokio::test]
    async fn a_favorite_row_shows_its_cancelled_next_trip() {
        let site = fake_site().await;
        answer_trip_changes(&site).await;
        let mut times = fav_times_answer(&[json!(["18:45", ""])]);
        times["server_time"] = json!("2026-12-10T18:05:00");
        answer_at(
            &site,
            FAV_TIMES,
            ResponseTemplate::new(200).set_body_json(times),
        )
        .await;
        let dir = TempDir::new().unwrap();
        let favorite_101 = json!({
            "station": "13209",
            "stationName": "復興中正路口(桃園火車站)",
            "at": {"lat": 24.99, "lon": 121.31},
            "routeGroup": "LHY34201",
            "routeNo": "101",
            "directions": [
                {"routeId": "LHY34201", "stopId": "13209", "letter": "A", "destination": "桃園巨蛋"},
            ],
        });
        let app = app_with_saved(&site, &dir, &json!([favorite_101]));

        let stations = run_times(&app).await.unwrap();

        assert_eq!(
            stations[0]["rows"][0]["eta"],
            json!({
                "kind": "cancelled",
                "at": {"hour": 18, "minute": 15},
                "next": {"hour": 18, "minute": 45},
                "nextIsFirstStop": false,
                "reason": "駕駛臨時急事",
            })
        );
    }

    #[tokio::test]
    async fn a_route_shows_a_whole_day_suspension_at_stops_with_no_bus() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;
        let sch = json!({"routes": {"LHY30101": {"whole_day": true, "items": []}}});
        answer_at(
            &site,
            SCH_CHANGE,
            ResponseTemplate::new(200).set_body_json(sch),
        )
        .await;
        let tt = ResponseTemplate::new(200).set_body_json(sample("ttChange.json"));
        answer_at(&site, TT_CHANGE, tt).await;

        let route = run_route(&site, ROUTE_1).await.unwrap();

        let stops = &route["directions"][0]["stops"];
        assert_eq!(
            stops[0]["eta"],
            json!({"kind": "suspended", "reason": null})
        );
        assert_eq!(stops[1]["eta"], json!({"kind": "arriving"}));
    }

    #[tokio::test]
    async fn trip_changes_that_fail_to_arrive_are_not_called_refused() {
        let site = fake_site().await;
        let arrivals = station_101_waits_for("2026-12-10T18:05:00", "18:45");
        answer(&site, ResponseTemplate::new(200).set_body_json(arrivals)).await;
        answer_at(&site, SCH_CHANGE, ResponseTemplate::new(503)).await;

        let station = run_station(&site, "13209").await.unwrap();

        assert_eq!(row_of(&station, "101")["tripChangesKnown"], json!(true));
    }

    #[tokio::test]
    async fn trip_changes_the_site_gives_are_known() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:45")).await;

        let station = run_station(&site, "13209").await.unwrap();

        let rows = station["rows"].as_array().unwrap();
        assert!(rows.iter().all(|r| r["tripChangesKnown"] == json!(true)));
    }

    #[tokio::test]
    async fn no_reasons_are_asked_without_a_cancelled_row() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "27分")).await;

        run_station(&site, "13209").await.unwrap();

        assert_eq!(route_ids_sent(&site, TT_CHANGE).await.len(), 0);
    }

    async fn run_route_line(site: &MockServer, dir: &TempDir, group: &str) -> Result<Value, Value> {
        let app = app_for(site);
        app.manage(DeviceCache::new(dir.path().to_owned()));
        to_ui(route_line(app.state(), app.state(), RouteGroup(group.to_owned())).await)
    }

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

    fn age_files(dir: &TempDir, days: u64) {
        age_files_s(dir, days * 24 * 3600);
    }

    fn age_files_s(dir: &TempDir, seconds: u64) {
        date_files(
            dir,
            std::time::SystemTime::now() - Duration::from_secs(seconds),
        );
    }

    fn date_files(dir: &TempDir, then: std::time::SystemTime) {
        for entry in std::fs::read_dir(dir.path()).unwrap() {
            let file = std::fs::File::options()
                .write(true)
                .open(entry.unwrap().path())
                .unwrap();
            file.set_modified(then).unwrap();
        }
    }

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
        let legs: Vec<&Value> = lines
            .as_array()
            .unwrap()
            .iter()
            .map(|l| &l["leg"])
            .collect();
        assert_eq!(legs, [&json!("out"), &json!("back")]);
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
    async fn a_route_line_that_is_not_wkt_is_asked_again_at_once() {
        let site = fake_site().await;
        let mut shapes = sample("routeDetails_route1.json");
        shapes["go_shape"][0]["geometry"] = json!("not wkt");
        answer_at(
            &site,
            ROUTE_LIVE,
            ResponseTemplate::new(200).set_body_json(shapes),
        )
        .await;
        let dir = TempDir::new().unwrap();
        let app = app_for(&site);
        app.manage(DeviceCache::new(dir.path().to_owned()));
        let ask = || route_line(app.state(), app.state(), RouteGroup(ROUTE_1.to_owned()));

        let first = to_ui(ask().await);
        let again = to_ui(ask().await);

        assert_eq!(
            [first, again],
            [Err(format_changed()), Err(format_changed())]
        );
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 2);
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

    fn failure(kind: &str, message: &str) -> Value {
        json!({"kind": kind, "message": message})
    }

    #[tokio::test]
    async fn a_session_that_cannot_be_renewed_is_unavailable() {
        let site = MockServer::start().await;
        Mock::given(method("GET"))
            .and(path(HOME_PAGE))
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
        let clock: Arc<dyn Timer> = Arc::new(FakeClock::default());
        app.manage(ebus::Client::new(home, clock).unwrap());
        app.manage(TripChanges::default());
        app.manage(Requests::default());

        let result = station(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            StopId("1".to_owned()),
            TAP,
        )
        .await;

        assert_eq!(
            serde_json::to_value(result.unwrap_err()).unwrap(),
            failure("offline", "沒有網路連線")
        );
    }

    const NEARBY: &str = "/ibusWeb/api/nearby/";

    async fn answer_nearby(site: &MockServer, range: u32, response: ResponseTemplate) {
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .and(body_partial_json(json!({"range": range})))
            .respond_with(response)
            .mount(site)
            .await;
    }

    async fn run_nearby(site: &MockServer) -> Result<Value, Value> {
        let app = app_for(site);
        let at = Point {
            lat: 24.989,
            lon: 121.3133,
        };
        to_ui(nearby(app.state(), app.state(), request_id(), at, TAP).await)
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

        assert_eq!(found["radiusM"], 300);
        assert_eq!(found["widenedFromM"], Value::Null);
        let stations = found["stations"].as_array().unwrap();
        assert_eq!(stations.len(), 16);
        assert_eq!(
            stations[2],
            json!({
                "name": "復興中正路口(桃園火車站)",
                "stopId": "13209",
                "at": {"lat": 24.990_577, "lon": 121.313_636},
                "distanceM": 178,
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
            (found["radiusM"].clone(), found["widenedFromM"].clone()),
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

        assert_eq!(found["radiusM"], 1000);
        assert_eq!(found["stations"], json!([]));
    }

    const ALL_STOPS: &str = "/ibusWeb/ibus_gis/getAllStops/";

    async fn answer_all_stops(site: &MockServer, body: &Value, times: u64) {
        Mock::given(method("GET"))
            .and(path(ALL_STOPS))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .expect(times)
            .mount(site)
            .await;
    }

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

    fn all_stops(stops: &[(&str, &str, f64, f64)]) -> Value {
        let items: Vec<Value> = stops
            .iter()
            .map(
                |(name, id, lat, lon)| json!({"name": name, "stop_id": id, "lat": lat, "lon": lon}),
            )
            .collect();
        json!({"status": 1, "items": items})
    }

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
    const ROUTE_GROUP: &str = "/ibusWeb/ibus_gis/getRouteGroup/";

    async fn answer_class(site: &MockServer, class: &str, body: Value) {
        Mock::given(method("POST"))
            .and(path(ROUTES_BY_CLASS))
            .and(body_json(json!({"class": class, "text": ""})))
            .respond_with(ResponseTemplate::new(200).set_body_json(body))
            .mount(site)
            .await;
    }

    async fn fake_route_list() -> MockServer {
        let site = fake_site().await;
        Mock::given(method("GET"))
            .and(path(ROUTE_GROUP))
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
        to_ui(routes(app.state(), app.state(), TAP).await)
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
        assert_eq!(class_requests(&site).await, 6);
    }

    const ROUTE_9023: &str = "LHY90231,LHY90232";

    fn keep_yesterdays_route_list(dir: &TempDir, groups: &[&str]) {
        let routes: Vec<Value> = groups
            .iter()
            .map(|g| json!({"routeId": g, "routeGroup": g, "routeNo": g, "name": "甲 - 乙"}))
            .collect();
        let text = serde_json::to_string(&routes).unwrap();
        std::fs::write(dir.path().join(ROUTE_LIST_FILE), text).unwrap();
        age_files(dir, 1);
    }

    async fn unlisted_on_favorites(
        app: &tauri::App<tauri::test::MockRuntime>,
        groups: &[&str],
    ) -> Result<Vec<String>, Value> {
        let groups = groups.iter().map(|g| RouteGroup((*g).to_owned())).collect();
        let unlisted = unlisted_routes(app.state(), app.state(), groups).await;
        to_ui(unlisted).map(|u| serde_json::from_value(u).unwrap())
    }

    async fn run_unlisted(
        site: &MockServer,
        dir: &TempDir,
        groups: &[&str],
    ) -> Result<Vec<String>, Value> {
        let clock = Arc::<FakeClock>::default();
        let app = app_on(site, Arc::clone(&clock));
        app.manage(DeviceCache::new(dir.path().to_owned()));
        let (unlisted, ()) =
            side_by_side(&clock, unlisted_on_favorites(&app, groups), async {}).await;
        unlisted
    }

    #[tokio::test]
    async fn a_saved_route_the_kept_list_lacks_is_listed_when_the_site_lists_it() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);

        let unlisted = run_unlisted(&site, &dir, &[ROUTE_9023]).await;

        assert_eq!(unlisted, Ok(vec![]));
    }

    async fn class_requests(site: &MockServer) -> usize {
        let received = site.received_requests().await.unwrap();
        received
            .iter()
            .filter(|r| r.url.path() == ROUTES_BY_CLASS)
            .count()
    }

    #[tokio::test]
    async fn a_saved_route_the_site_no_longer_lists_is_unlisted() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);

        let unlisted = run_unlisted(&site, &dir, &["LHY34201", "GONE1,GONE2"]).await;

        assert_eq!(unlisted, Ok(vec!["GONE1,GONE2".to_owned()]));
    }

    #[tokio::test]
    async fn a_kept_list_with_every_saved_route_answers_with_no_request() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201", ROUTE_9023]);

        let unlisted = run_unlisted(&site, &dir, &[ROUTE_9023]).await;

        assert_eq!(unlisted, Ok(vec![]));
        assert_eq!(class_requests(&site).await, 0);
    }

    #[tokio::test]
    async fn a_saved_route_the_site_dropped_is_asked_for_once_on_two_visits() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);
        let gone = ["GONE1,GONE2"];

        let first = run_unlisted(&site, &dir, &gone).await;
        let second = run_unlisted(&site, &dir, &gone).await;

        assert_eq!(
            (first, second),
            (Ok(vec![gone[0].to_owned()]), Ok(vec![gone[0].to_owned()]))
        );
        assert_eq!(class_requests(&site).await, 6);
    }

    #[tokio::test]
    async fn a_kept_list_dated_in_the_future_is_not_the_sites_answer() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);
        date_files(
            &dir,
            std::time::SystemTime::now() + Duration::from_secs(3600),
        );

        let unlisted = run_unlisted(&site, &dir, &[ROUTE_9023]).await;

        assert_eq!(unlisted, Ok(vec![]));
    }

    #[tokio::test]
    async fn a_list_asked_again_for_a_dropped_route_after_5_minutes_is_fetched_again() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);
        let gone = ["GONE1,GONE2"];

        run_unlisted(&site, &dir, &gone).await.unwrap();
        age_files_s(&dir, 5 * 60 + 1);
        run_unlisted(&site, &dir, &gone).await.unwrap();

        assert_eq!(class_requests(&site).await, 12);
    }

    #[tokio::test]
    async fn a_kept_list_older_than_7_days_is_asked_again_for_saved_routes() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &[ROUTE_9023]);
        age_files(&dir, 8);

        let unlisted = run_unlisted(&site, &dir, &[ROUTE_9023]).await;

        assert_eq!(unlisted, Ok(vec![]));
        assert_eq!(class_requests(&site).await, 6);
    }

    #[tokio::test]
    async fn the_list_asked_for_a_saved_route_is_kept_for_search() {
        let site = fake_route_list().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);

        run_unlisted(&site, &dir, &[ROUTE_9023]).await.unwrap();
        let searched = run_routes(&site, &dir).await.unwrap();

        assert_eq!(searched.as_array().unwrap().len(), 3);
        assert_eq!(class_requests(&site).await, 6);
    }

    #[tokio::test]
    async fn a_saved_route_the_kept_list_lacks_is_not_unlisted_while_the_site_fails() {
        let site = fake_site().await;
        let dir = TempDir::new().unwrap();
        keep_yesterdays_route_list(&dir, &["LHY34201"]);

        let unlisted = run_unlisted(&site, &dir, &[ROUTE_9023]).await;

        assert!(unlisted.is_err(), "{unlisted:?}");
    }

    fn favorites_app(site: &MockServer, dir: &TempDir) -> tauri::App<tauri::test::MockRuntime> {
        let app = app_for(site);
        app.manage(Store::new(dir.path()));
        app
    }

    const ROUTE_5065: &str = "LHY50651,LHY50652";

    async fn site_at_13209() -> MockServer {
        let site = fake_site().await;
        answer(
            &site,
            ResponseTemplate::new(200).set_body_json(sample("stopArrivals_spot_13209.json")),
        )
        .await;
        site
    }

    async fn run_add(
        app: &tauri::App<tauri::test::MockRuntime>,
        stop_id: &str,
        group: &str,
        direction: DirectionKey,
    ) -> Result<Value, Value> {
        let result = add_favorite(
            app.state(),
            app.state(),
            StopId(stop_id.to_owned()),
            RouteGroup(group.to_owned()),
            direction,
        )
        .await;
        stations_of(to_ui(result))
    }

    fn stations_of(saved: Result<Value, Value>) -> Result<Value, Value> {
        saved.map(|v| v["stations"].clone())
    }

    async fn run_favorites(app: &tauri::App<tauri::test::MockRuntime>) -> Result<Value, Value> {
        stations_of(to_ui(favorites(app.state()).await))
    }

    fn favorite_5065() -> Value {
        json!({
            "station": "13209",
            "stationName": "復興中正路口(桃園火車站)",
            "at": {"lat": 24.990_577, "lon": 121.313_636},
            "routeGroup": ROUTE_5065,
            "routeNo": "5065",
            "directions": [
                {"routeId": "LHY50652", "stopId": "10", "letter": "B", "destination": "桃客總站"},
                {"routeId": "LHY50651", "stopId": "9", "letter": "A", "destination": "體育大學行政教學大樓"},
            ],
        })
    }

    fn favorite_5065_to_taoke() -> Value {
        let mut favorite = favorite_5065();
        favorite["directions"].as_array_mut().unwrap().truncate(1);
        favorite
    }

    #[tokio::test]
    async fn a_star_saves_only_the_direction_tapped() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);

        run_add(&app, "10", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();

        assert_eq!(
            run_favorites(&app).await.unwrap(),
            json!([favorite_5065_to_taoke()])
        );
    }

    #[tokio::test]
    async fn a_star_on_the_other_direction_joins_the_same_favorite() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "10", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();

        let saved = run_add(&app, "9", ROUTE_5065, whole("LHY50651"))
            .await
            .unwrap();

        assert_eq!(saved, json!([favorite_5065()]));
    }

    async fn run_remove(
        app: &tauri::App<tauri::test::MockRuntime>,
        station: &str,
        group: &str,
        directions: &[DirectionKey],
    ) -> Result<Value, Value> {
        let result = remove_favorite(
            app.state(),
            StopId(station.to_owned()),
            RouteGroup(group.to_owned()),
            directions.to_vec(),
        )
        .await;
        stations_of(to_ui(result))
    }

    #[tokio::test]
    async fn removing_one_direction_keeps_the_other() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = app_with_saved(&site, &dir, &json!([favorite_5065()]));

        let left = run_remove(&app, "13209", ROUTE_5065, &[whole("LHY50651")])
            .await
            .unwrap();

        assert_eq!(left, json!([favorite_5065_to_taoke()]));
        assert_eq!(run_favorites(&app).await.unwrap(), left);
    }

    #[tokio::test]
    async fn removing_the_last_direction_removes_the_favorite_and_keeps_the_others() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "10", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();
        run_add(&app, "13209", "LHY53011,LHY53012", whole("LHY53011"))
            .await
            .unwrap();

        let left = run_remove(&app, "13209", "LHY53011,LHY53012", &[whole("LHY53011")])
            .await
            .unwrap();

        assert_eq!(left, json!([favorite_5065_to_taoke()]));
        assert_eq!(run_favorites(&app).await.unwrap(), left);
    }

    fn route_130(leg: Leg) -> DirectionKey {
        DirectionKey {
            route_id: RouteId("LHY1301".to_owned()),
            leg: Some(leg),
        }
    }

    #[tokio::test]
    async fn both_halves_of_an_out_and_back_route_are_starred_apart() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "13209", "LHY1301", route_130(Leg::Out))
            .await
            .unwrap();
        let both = run_add(&app, "13209", "LHY1301", route_130(Leg::Back))
            .await
            .unwrap();

        let left = run_remove(&app, "13209", "LHY1301", &[route_130(Leg::Out)])
            .await
            .unwrap();

        let halves = |saved: &Value| -> Vec<(Value, Value, Value)> {
            let directions = saved[0]["directions"].as_array().unwrap();
            let half = |d: &Value| {
                (
                    d["leg"].clone(),
                    d["stopId"].clone(),
                    d["destination"].clone(),
                )
            };
            directions.iter().map(half).collect()
        };
        let out = (json!("out"), json!("3469"), json!("榮民之家"));
        let back = (json!("back"), json!("3490"), json!("桃園"));
        assert_eq!(halves(&both), [out, back.clone()]);
        assert_eq!(halves(&left), [back]);
    }

    #[tokio::test]
    async fn no_favorites_before_the_first_add() {
        let site = fake_site().await;
        let dir = TempDir::new().unwrap();

        let saved = run_favorites(&favorites_app(&site, &dir)).await.unwrap();

        assert_eq!(saved, json!([]));
    }

    #[tokio::test]
    async fn favorites_are_kept_in_favorites_json_across_restarts() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        run_add(
            &favorites_app(&site, &dir),
            "10",
            ROUTE_5065,
            whole("LHY50652"),
        )
        .await
        .unwrap();

        let restarted = favorites_app(&site, &dir);

        assert_eq!(
            run_favorites(&restarted).await.unwrap(),
            json!([favorite_5065_to_taoke()])
        );
        let files: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(files, ["favorites.json"]);
    }

    #[tokio::test]
    async fn starring_a_direction_twice_keeps_one() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "10", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();

        let saved = run_add(&app, "13209", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();

        assert_eq!(saved, json!([favorite_5065_to_taoke()]));
    }

    #[tokio::test]
    async fn a_route_that_does_not_stop_at_the_station_is_not_saved() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);

        let refused = run_add(&app, "13209", "LHY99901,LHY99902", whole("LHY99901")).await;
        let other_group = run_add(&app, "13209", ROUTE_5065, whole("LHY53011")).await;

        assert_eq!(refused, Err(failure("notAtStation", "這個站沒有這條路線")));
        assert_eq!(other_group, refused);
        assert_eq!(run_favorites(&app).await.unwrap(), json!([]));
    }

    fn route_1_favorite() -> Value {
        json!({
            "routeGroup": ROUTE_1,
            "routeId": "LHY30101",
            "routeNo": "1",
            "destinations": ["桃園巨蛋", "中壢分局"],
        })
    }

    async fn run_add_route(
        app: &tauri::App<tauri::test::MockRuntime>,
        favorite: &Value,
    ) -> Result<Value, Value> {
        let favorite = serde_json::from_value(favorite.clone()).unwrap();
        to_ui(add_route_favorite(app.state(), favorite).await)
    }

    #[tokio::test]
    async fn the_route_head_star_saves_the_shown_route_without_asking_the_site() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "10", ROUTE_5065, whole("LHY50652"))
            .await
            .unwrap();

        let saved = run_add_route(&app, &route_1_favorite()).await;

        let both = json!({
            "stations": [favorite_5065_to_taoke()],
            "routes": [route_1_favorite()],
            "revision": 2,
        });
        assert_eq!(saved, Ok(both.clone()));
        assert_eq!(to_ui(favorites(app.state()).await), Ok(both));
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 0);
    }

    #[tokio::test]
    async fn a_route_favorite_that_does_not_name_its_route_is_not_saved() {
        let site = fake_site().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        let edits: [fn(&mut Value); 3] = [
            |f| f["routeId"] = json!("LHY99901"),
            |f| f["routeNo"] = json!(""),
            |f| f["destinations"] = json!([]),
        ];

        for edit in edits {
            let mut favorite = route_1_favorite();
            edit(&mut favorite);
            let refused = run_add_route(&app, &favorite).await;
            assert_eq!(refused, Err(failure("invalid", "這條路線無法加入最愛")));
        }
        assert_eq!(
            to_ui(favorites(app.state()).await),
            Ok(json!({"stations": [], "routes": [], "revision": 0}))
        );
    }

    #[tokio::test]
    async fn tapping_the_route_head_star_again_removes_only_the_route_favorite() {
        let site = fake_site().await;
        let dir = TempDir::new().unwrap();
        let saved = json!([favorite_5065(), route_1_favorite()]);
        let app = app_with_saved(&site, &dir, &saved);

        let left = remove_route_favorite(app.state(), RouteGroup(ROUTE_1.to_owned())).await;

        let only_station = json!({"stations": [favorite_5065()], "routes": [], "revision": 1});
        assert_eq!(to_ui(left), Ok(only_station));
    }

    #[tokio::test]
    async fn an_unreadable_favorites_file_is_never_overwritten() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("favorites.json");
        std::fs::write(&file, "[{").unwrap();
        let app = favorites_app(&site, &dir);

        let refused = run_add(&app, "10", ROUTE_5065, whole("LHY50652")).await;

        assert_eq!(refused, Err(failure("unreadable", "讀不到最愛的檔案")));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[{");
    }

    const FAV_TIMES: &str = "/ibusWeb/api/favTimes/";

    fn favorite_1_at_dongshanli() -> Value {
        json!({
            "station": "4856",
            "stationName": "東山里",
            "at": {"lat": 24.97, "lon": 121.26},
            "routeGroup": ROUTE_1,
            "routeNo": "1",
            "directions": [
                {"routeId": "LHY30101", "stopId": "4856", "letter": "A", "destination": "中壢分局"},
                {"routeId": "LHY30102", "stopId": "4857", "letter": "B", "destination": "桃園"},
            ],
        })
    }

    fn app_with_saved(
        site: &MockServer,
        dir: &TempDir,
        saved: &Value,
    ) -> tauri::App<tauri::test::MockRuntime> {
        save_favorites(dir, saved);
        favorites_app(site, dir)
    }

    fn save_favorites(dir: &TempDir, saved: &Value) {
        let text = serde_json::to_string(saved).unwrap();
        std::fs::write(dir.path().join("favorites.json"), text).unwrap();
    }

    fn fav_times_answer(times: &[Value]) -> Value {
        let items: Vec<Value> = times
            .iter()
            .map(|time| match time {
                Value::Null => json!({"ok": false, "reason": "not_found"}),
                time => json!({
                    "ok": true, "routeId": "", "stopId": "", "routeNo": "", "stopName": "",
                    "time": time, "late_time": null, "hold_mark": false, "hold_min": null,
                }),
            })
            .collect();
        json!({"server_time": "2026-12-10T16:40:14", "items": items})
    }

    async fn run_times(app: &tauri::App<tauri::test::MockRuntime>) -> Result<Value, Value> {
        let times = to_ui(
            favorite_times(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                TAP,
            )
            .await,
        );
        times.map(|t| t["stations"].clone())
    }

    #[tokio::test]
    async fn favorite_times_asks_for_a_half_by_the_sites_route_id_and_keeps_its_leg() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(FAV_TIMES))
            .and(body_json(json!({
                "items": [{"routeId": "LHY1301", "stopId": "3490"}],
                "withNext": false,
            })))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(fav_times_answer(&[json!(["56分", "56 min"])])),
            )
            .mount(&site)
            .await;
        let dir = TempDir::new().unwrap();
        let saved = json!([{
            "station": "13209",
            "stationName": "復興中正路口(桃園火車站)",
            "at": {"lat": 24.990_577, "lon": 121.313_636},
            "routeGroup": "LHY1301",
            "routeNo": "130",
            "directions": [
                {"routeId": "LHY1301", "leg": "back", "stopId": "3490", "letter": "B", "destination": "桃園"},
            ],
        }]);
        let app = app_with_saved(&site, &dir, &saved);

        let stations = run_times(&app).await.unwrap();

        assert_eq!(stations[0]["rows"][0]["leg"], "back");
    }

    #[tokio::test]
    async fn favorite_times_lists_each_station_in_the_order_added_with_rows_in_time_order() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(FAV_TIMES))
            .and(body_json(json!({
                "items": [
                    {"routeId": "LHY30101", "stopId": "4856"},
                    {"routeId": "LHY30102", "stopId": "4857"},
                    {"routeId": "LHY50652", "stopId": "10"},
                    {"routeId": "LHY50651", "stopId": "9"},
                ],
                "withNext": false,
            })))
            .respond_with(ResponseTemplate::new(200).set_body_json(fav_times_answer(&[
                json!(["12分", "12 min"]),
                json!(["6分", "6 min"]),
                json!(["末班已過", "Last bus departed"]),
                json!(["即將進站", "Arriving soon"]),
            ])))
            .mount(&site)
            .await;
        let dir = TempDir::new().unwrap();
        let saved = json!([
            favorite_1_at_dongshanli(),
            route_1_favorite(),
            favorite_5065()
        ]);
        let app = app_with_saved(&site, &dir, &saved);

        let stations = run_times(&app).await.unwrap();

        assert_eq!(
            stations,
            json!([
                {
                    "stopId": "4856",
                    "name": "東山里",
                    "at": {"lat": 24.97, "lon": 121.26},
                    "rows": [
                        {"routeId": "LHY30102", "routeGroup": ROUTE_1, "routeNo": "1", "destination": "桃園", "stopId": "4857", "letter": "B", "eta": {"kind": "minutes", "value": 6}, "tripChangesKnown": true},
                        {"routeId": "LHY30101", "routeGroup": ROUTE_1, "routeNo": "1", "destination": "中壢分局", "stopId": "4856", "letter": "A", "eta": {"kind": "minutes", "value": 12}, "tripChangesKnown": true},
                    ],
                    "missing": [],
                },
                {
                    "stopId": "13209",
                    "name": "復興中正路口(桃園火車站)",
                    "at": {"lat": 24.990_577, "lon": 121.313_636},
                    "rows": [
                        {"routeId": "LHY50651", "routeGroup": ROUTE_5065, "routeNo": "5065", "destination": "體育大學行政教學大樓", "stopId": "9", "letter": "A", "eta": {"kind": "arriving"}, "tripChangesKnown": true},
                        {"routeId": "LHY50652", "routeGroup": ROUTE_5065, "routeNo": "5065", "destination": "桃客總站", "stopId": "10", "letter": "B", "eta": {"kind": "lastBusGone"}, "tripChangesKnown": true},
                    ],
                    "missing": [],
                },
            ])
        );
    }

    #[tokio::test]
    async fn a_favorite_the_site_no_longer_finds_is_listed_as_missing_and_kept() {
        let site = fake_site().await;
        answer_at(
            &site,
            FAV_TIMES,
            ResponseTemplate::new(200)
                .set_body_json(fav_times_answer(&[json!(["6分", ""]), Value::Null])),
        )
        .await;
        let dir = TempDir::new().unwrap();
        let saved = json!([favorite_1_at_dongshanli()]);
        let app = app_with_saved(&site, &dir, &saved);

        let stations = run_times(&app).await.unwrap();

        let rows: Vec<&Value> = stations[0]["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| &r["routeId"])
            .collect();
        assert_eq!(rows, [&json!("LHY30101")]);
        assert_eq!(
            stations[0]["missing"],
            json!([{"routeGroup": ROUTE_1, "routeNo": "1"}])
        );
        assert_eq!(run_favorites(&app).await.unwrap(), saved);
    }

    #[tokio::test]
    async fn no_favorites_need_no_request() {
        let site = fake_site().await;
        let dir = TempDir::new().unwrap();

        let stations = run_times(&favorites_app(&site, &dir)).await.unwrap();

        assert_eq!(stations, json!([]));
        assert!(site.received_requests().await.unwrap().is_empty());
    }

    fn many_favorites(count: usize, routes: usize, directions: usize) -> Value {
        let list: Vec<Value> = (0..count)
            .map(|i| {
                let route = format!("R{}", i % routes);
                let stop = format!("S{i}");
                let directions: Vec<Value> = (0..directions)
                    .map(|d| json!({"routeId": format!("{route}-{d}"), "stopId": stop, "letter": null, "destination": "終點"}))
                    .collect();
                json!({
                    "station": stop, "stationName": format!("站 {i}"),
                    "at": {"lat": 25.0, "lon": 121.3}, "routeGroup": route, "routeNo": route,
                    "directions": directions,
                })
            })
            .collect();
        Value::Array(list)
    }

    fn every_fav_in_5_minutes(request: &wiremock::Request) -> ResponseTemplate {
        let body: Value = request.body_json().unwrap();
        let n = body["items"].as_array().unwrap().len();
        let times = vec![json!(["5分", ""]); n];
        ResponseTemplate::new(200).set_body_json(fav_times_answer(&times))
    }

    async fn fav_times_batches(count: usize, routes: usize) -> Vec<usize> {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(FAV_TIMES))
            .respond_with(every_fav_in_5_minutes)
            .mount(&site)
            .await;
        let dir = TempDir::new().unwrap();
        let app = app_with_saved(&site, &dir, &many_favorites(count, routes, 1));
        let stations = run_times(&app).await.unwrap();
        assert_eq!(stations.as_array().unwrap().len(), count);
        let requests = site.received_requests().await.unwrap();
        requests
            .iter()
            .filter(|r| r.url.path() == FAV_TIMES)
            .map(|r| {
                r.body_json::<Value>().unwrap()["items"]
                    .as_array()
                    .unwrap()
                    .len()
            })
            .collect()
    }

    #[tokio::test]
    async fn favorite_times_asks_for_at_most_50_items_at_a_time() {
        assert_eq!(fav_times_batches(51, 1).await, [50, 1]);
    }

    #[tokio::test]
    async fn favorite_times_asks_for_at_most_20_routes_at_a_time() {
        assert_eq!(fav_times_batches(22, 21).await, [20, 2]);
    }

    #[tokio::test]
    async fn a_favorite_times_answer_with_too_few_items_is_a_format_change() {
        let site = fake_site().await;
        answer_at(
            &site,
            FAV_TIMES,
            ResponseTemplate::new(200).set_body_json(fav_times_answer(&[json!(["6分", ""])])),
        )
        .await;
        let dir = TempDir::new().unwrap();
        let app = app_with_saved(&site, &dir, &json!([favorite_1_at_dongshanli()]));

        let failed = run_times(&app).await;

        assert_eq!(
            failed,
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );
    }

    #[tokio::test]
    async fn a_favorite_times_answer_with_too_few_items_is_asked_again_at_once() {
        let site = fake_site().await;
        let short = fav_times_answer(&[json!(["6分", ""])]);
        answer_at(
            &site,
            FAV_TIMES,
            ResponseTemplate::new(200).set_body_json(short),
        )
        .await;
        let dir = TempDir::new().unwrap();
        let app = app_with_saved(&site, &dir, &json!([favorite_1_at_dongshanli()]));

        let first = run_times(&app).await;
        let again = run_times(&app).await;

        assert_eq!(
            [first, again],
            [Err(format_changed()), Err(format_changed())]
        );
        assert_eq!(requests_to(&site, FAV_TIMES).await, 2);
    }

    #[derive(Clone)]
    struct Sent {
        path: String,
        body: Value,
        at: Duration,
    }

    struct Recording {
        clock: Arc<FakeClock>,
        sent: Arc<std::sync::Mutex<Vec<Sent>>>,
        sch_change: ResponseTemplate,
        delay: Duration,
    }

    impl wiremock::Respond for Recording {
        fn respond(&self, request: &wiremock::Request) -> ResponseTemplate {
            let path = request.url.path().to_owned();
            let at = self.clock.now();
            let body = request.body_json::<Value>().unwrap_or_default();
            self.sent.lock().unwrap().push(Sent {
                path: path.clone(),
                body: body.clone(),
                at,
            });
            let ok = ResponseTemplate::new(200);
            let with_shape = body["withShape"] == json!(true);
            let directions = body["routeIds"]
                .as_str()
                .map_or(0, |ids| ids.split(',').count());
            let answer = match path.as_str() {
                HOME_PAGE => ok.insert_header("set-cookie", "csrftoken=tok; Path=/"),
                FAV_TIMES => every_fav_in_5_minutes(request),
                ROUTE_LIVE if with_shape => ok.set_body_json(sample("routeDetails_route1.json")),
                ROUTE_LIVE => ok.set_body_json(sample("routeLive_route1_running.json")),
                NEARBY => ok.set_body_json(sample("nearby_taoyuanStation_300m.json")),
                ALL_STOPS => ok.set_body_json(sample("allStops_first30.json")),
                ROUTE_GROUP => ok.set_body_json(sample("routeGroup.json")),
                ROUTES_BY_CLASS => ok.set_body_json(sample("rbc.json")),
                STOP_ARRIVALS => ok.set_body_json(sample("stopArrivals_spot_13209.json")),
                SCH_CHANGE => self.sch_change.clone(),
                TT_CHANGE if directions > 2 => {
                    ResponseTemplate::new(400).set_body_json(json!({"error": "bad_request"}))
                }
                TT_CHANGE => ok.set_body_json(sample("ttChange.json")),
                WEEK_TIMETABLE => ok.set_body_json(sample("routeWeekTimeTable_route1_week.json")),
                _ => ResponseTemplate::new(404),
            };
            answer.set_delay(self.delay)
        }
    }

    struct Rig {
        site: MockServer,
        app: tauri::App<tauri::test::MockRuntime>,
        clock: Arc<FakeClock>,
        sent: Arc<std::sync::Mutex<Vec<Sent>>>,
    }

    impl Rig {
        async fn new(dir: &TempDir, saved: &Value) -> Self {
            let sch_change = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
            Rig::with_sch_change(dir, saved, sch_change).await
        }

        async fn with_sch_change(
            dir: &TempDir,
            saved: &Value,
            sch_change: ResponseTemplate,
        ) -> Self {
            Rig::answering_after(dir, saved, sch_change, Duration::ZERO).await
        }

        async fn slow(dir: &TempDir) -> Self {
            let sch_change = ResponseTemplate::new(200).set_body_json(sample("schChange.json"));
            Rig::answering_after(dir, &json!([]), sch_change, SLOW_SITE).await
        }

        async fn answering_after(
            dir: &TempDir,
            saved: &Value,
            sch_change: ResponseTemplate,
            delay: Duration,
        ) -> Self {
            let site = MockServer::start().await;
            let clock = Arc::<FakeClock>::default();
            let sent = Arc::default();
            let recording = Recording {
                clock: Arc::clone(&clock),
                sent: Arc::clone(&sent),
                sch_change,
                delay,
            };
            Mock::given(wiremock::matchers::any())
                .respond_with(recording)
                .mount(&site)
                .await;
            save_favorites(dir, saved);
            let app = app_on(&site, Arc::clone(&clock));
            app.manage(Store::new(dir.path()));
            app.manage(DeviceCache::new(dir.path().to_owned()));
            Rig {
                site,
                app,
                clock,
                sent,
            }
        }

        fn times_at(&self, endpoint: &str, body: Option<&Value>) -> Vec<u64> {
            let sent = self.sent.lock().unwrap();
            let asked = |s: &&Sent| s.path == endpoint && body.is_none_or(|b| s.body == *b);
            sent.iter().filter(asked).map(|s| s.at.as_secs()).collect()
        }

        fn busiest_minute(&self) -> usize {
            let sent = self.sent.lock().unwrap();
            let in_minute_from = |start: Duration| {
                let end = start + Duration::from_secs(60);
                sent.iter().filter(|s| start <= s.at && s.at < end).count()
            };
            sent.iter().map(|s| in_minute_from(s.at)).max().unwrap_or(0)
        }

        async fn read_routes(&self, groups: std::ops::Range<usize>) {
            for group in groups {
                let group = RouteGroup(format!("R{group}"));
                let app = &self.app;
                route(
                    app.state(),
                    app.state(),
                    app.state(),
                    app.state(),
                    request_id(),
                    group,
                    TAP,
                )
                .await
                .unwrap();
            }
        }

        async fn spend_the_minute(&self) {
            self.read_routes(0..10).await;
            let spent = (self.clock.now(), self.busiest_minute());
            assert_eq!(spent, (Duration::ZERO, 12));
        }

        async fn check_routes(&self, count: usize) {
            for route in 0..count {
                run_check_route(&self.app, &format!("R{route}"))
                    .await
                    .unwrap();
            }
        }
    }

    #[tokio::test]
    async fn fifteen_favorite_routes_stay_within_12_requests_a_minute() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &many_favorites(15, 15, 2)).await;
        let longest_refresh = std::cell::Cell::new(Duration::ZERO);
        let refreshes = async {
            for _ in 0..30 {
                let asked = rig.clock.now();
                let app = &rig.app;
                favorite_times(
                    app.state(),
                    app.state(),
                    app.state(),
                    app.state(),
                    request_id(),
                    POLL,
                )
                .await
                .unwrap();
                let took = rig.clock.now().saturating_sub(asked);
                longest_refresh.set(longest_refresh.get().max(took));
                rig.clock.sleep_s(20).await;
            }
        };
        let checks = async {
            while rig.clock.now() < Duration::from_secs(600) {
                rig.check_routes(15).await;
                rig.clock.sleep_s(60).await;
            }
        };

        side_by_side(&rig.clock, refreshes, checks).await;

        assert!(rig.busiest_minute() <= 12);
        assert!(longest_refresh.get() <= 2 * FAVORITES_POLL);
        assert_eq!(rig.times_at(FAV_TIMES, None).len(), 60);
        let checked = rig.times_at(ROUTE_LIVE, None).len();
        assert!((15..150).contains(&checked), "{checked} cross-checks");
    }

    #[tokio::test]
    async fn opening_three_favorite_routes_loads_one_session_and_checks_all_at_once() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &many_favorites(3, 3, 1)).await;
        let checks = async {
            for route in 0..3 {
                run_check_route(&rig.app, &format!("R{route}"))
                    .await
                    .unwrap();
            }
        };
        let times = async {
            run_times(&rig.app).await.unwrap();
        };

        side_by_side(&rig.clock, times, checks).await;

        assert_eq!(rig.times_at(HOME_PAGE, None), [0]);
        assert_eq!(rig.times_at(ROUTE_LIVE, None), [0, 0, 0]);
    }

    const TAP_ANSWERED_WITHIN: Duration = Duration::from_secs(3);

    async fn open_13209_after_1_s(rig: &Rig) {
        rig.clock.sleep_s(1).await;
        let tapped = rig.clock.now();
        let opened = station(
            rig.app.state(),
            rig.app.state(),
            rig.app.state(),
            request_id(),
            StopId("13209".to_owned()),
            TAP,
        )
        .await;
        to_ui(opened).unwrap();
        let took = rig.clock.now().saturating_sub(tapped);
        assert!(took < TAP_ANSWERED_WITHIN, "the Station took {took:?}");
    }

    #[tokio::test]
    async fn a_route_check_waits_at_the_cross_check_limit_while_a_trip_change_goes_ahead() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let checks = async {
            for route in 0..6 {
                run_check_route(&rig.app, &format!("R{route}"))
                    .await
                    .unwrap();
            }
        };

        side_by_side(&rig.clock, checks, open_13209_after_1_s(&rig)).await;

        assert_eq!(rig.times_at(ROUTE_LIVE, None), [0, 0, 0, 0, 0, 60]);
        assert_eq!(rig.times_at(SCH_CHANGE, None)[0], 1);
    }

    async fn tap_a_row_after_1_s(rig: &Rig) {
        rig.clock.sleep_s(1).await;
        let group = RouteGroup(ROUTE_1.to_owned());
        let direction = whole("LHY30101");
        let stop = StopId(STOP_16.to_owned());
        let app = &rig.app;
        evidence(
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            group,
            direction,
            stop,
            TAP,
        )
        .await
        .unwrap();
    }

    #[tokio::test]
    async fn a_tapped_row_does_not_wait_for_the_cross_check_share() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;

        side_by_side(&rig.clock, rig.check_routes(5), tap_a_row_after_1_s(&rig)).await;

        assert_eq!(rig.times_at(ROUTE_LIVE, None), [0, 0, 0, 0, 0, 1]);
        assert!(rig.busiest_minute() <= 12);
    }

    fn route_body(group: &str, with_shape: bool) -> Value {
        json!({"routeIds": group, "withShape": with_shape})
    }

    #[tokio::test]
    async fn a_route_line_asked_twice_while_the_minute_is_spent_is_posted_once() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let app = &rig.app;
        let group = || RouteGroup(ROUTE_1.to_owned());
        let line = || Box::pin(route_line(app.state(), app.state(), group()));
        let route_page_and_wait = async {
            rig.clock.sleep_s(1).await;
            let (route_page, wait) = tokio::join!(line(), line());
            route_page.unwrap();
            wait.unwrap();
        };

        side_by_side(&rig.clock, rig.spend_the_minute(), route_page_and_wait).await;

        assert_eq!(
            rig.times_at(ROUTE_LIVE, Some(&route_body(ROUTE_1, true))),
            [60]
        );
    }

    const MINUTE_SPENT_AT_0_FREES: Duration = Duration::from_secs(60);
    const UNREAD_ROUTES: [&str; 2] = ["R10", "R11"];

    fn poll_route(rig: &Rig, group: &str, id: RequestId) -> tokio::task::JoinHandle<()> {
        let app = rig.app.handle().clone();
        let group = RouteGroup(group.to_owned());
        tokio::spawn(async move {
            let polled = route(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                id,
                group,
                POLL,
            );
            let _ = polled.await;
        })
    }

    fn leave_the_screen(rig: &Rig, id: RequestId) {
        cancel(rig.app.state(), id);
    }

    fn routes_sent(rig: &Rig) -> Vec<Vec<u64>> {
        let sent = |group| rig.times_at(ROUTE_LIVE, Some(&route_body(group, false)));
        UNREAD_ROUTES.map(sent).into()
    }

    #[tokio::test]
    async fn a_route_poll_left_before_it_got_a_slot_is_not_sent() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let poll_then_leave = async {
            rig.clock.sleep_s(1).await;
            let id = request_id();
            let polled = poll_route(&rig, UNREAD_ROUTES[0], id);
            rig.clock.sleep_s(1).await;
            leave_the_screen(&rig, id);
            rig.clock.sleep_until(MINUTE_SPENT_AT_0_FREES).await;
            polled.await.unwrap();
        };

        side_by_side(&rig.clock, rig.spend_the_minute(), poll_then_leave).await;

        assert_eq!(routes_sent(&rig)[0], [0u64; 0]);
    }

    #[tokio::test]
    async fn leaving_one_screen_keeps_the_poll_of_a_screen_still_shown() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let two_polls_then_leave_one = async {
            rig.clock.sleep_s(1).await;
            let [left, kept] = [request_id(), request_id()];
            let polls = [
                poll_route(&rig, UNREAD_ROUTES[0], left),
                poll_route(&rig, UNREAD_ROUTES[1], kept),
            ];
            rig.clock.sleep_s(1).await;
            leave_the_screen(&rig, left);
            rig.clock.sleep_until(MINUTE_SPENT_AT_0_FREES).await;
            for polled in polls {
                polled.await.unwrap();
            }
        };

        side_by_side(&rig.clock, rig.spend_the_minute(), two_polls_then_leave_one).await;

        assert_eq!(routes_sent(&rig), [vec![], vec![60]]);
    }

    #[tokio::test]
    async fn a_screen_left_before_its_request_started_sends_nothing() {
        let site = fake_site().await;
        answer_at(&site, ROUTE_LIVE, ResponseTemplate::new(200)).await;
        let app = app_for(&site);
        let id = request_id();

        cancel(app.state(), id);
        let group = RouteGroup(ROUTE_1.to_owned());
        let polled = route(
            app.state(),
            app.state(),
            app.state(),
            app.state(),
            id,
            group,
            POLL,
        );

        assert_eq!(to_ui(polled.await).unwrap_err()["kind"], json!("cancelled"));
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 0);
    }

    const SLOW_SITE: Duration = Duration::from_millis(300);
    const SENT_WITHIN: Duration = Duration::from_secs(5);

    async fn until_sent(rig: &Rig, endpoint: &str) {
        let what = format!("a POST to {endpoint}");
        until(&what, SENT_WITHIN, || async {
            !rig.times_at(endpoint, None).is_empty()
        })
        .await;
    }

    fn open_station(rig: &Rig, id: RequestId) -> tokio::task::JoinHandle<Result<Value, Value>> {
        let app = rig.app.handle().clone();
        tokio::spawn(async move {
            let stop = StopId("13209".to_owned());
            to_ui(station(app.state(), app.state(), app.state(), id, stop, TAP).await)
        })
    }

    #[tokio::test]
    async fn a_station_left_while_its_request_is_sent_keeps_the_answer() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::slow(&dir).await;
        let id = request_id();
        let opened = open_station(&rig, id);
        until_sent(&rig, STOP_ARRIVALS).await;

        leave_the_screen(&rig, id);
        opened.await.unwrap().ok();
        let trip_changes_of_the_left_station = rig.times_at(SCH_CHANGE, None);
        let reopened = open_station(&rig, request_id()).await.unwrap();

        assert!(reopened.is_ok(), "{reopened:?}");
        assert_eq!(rig.times_at(STOP_ARRIVALS, None), [0]);
        assert_eq!(trip_changes_of_the_left_station, [0u64; 0]);
    }

    #[tokio::test]
    async fn a_shared_send_left_by_its_leader_is_sent_once_for_the_one_still_asking() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::slow(&dir).await;
        let [left, kept] = [request_id(), request_id()];
        let leader = poll_route(&rig, UNREAD_ROUTES[0], left);
        until_sent(&rig, ROUTE_LIVE).await;
        let app = rig.app.handle().clone();
        let group = RouteGroup(UNREAD_ROUTES[0].to_owned());
        let joiner = tokio::spawn(async move {
            to_ui(check_route(app.state(), app.state(), app.state(), kept, group).await)
        });
        tokio::task::yield_now().await;

        leave_the_screen(&rig, left);
        leader.await.unwrap();
        let answered = joiner.await.unwrap();

        assert!(answered.is_ok(), "{answered:?}");
        assert_eq!(routes_sent(&rig)[0], [0]);
    }

    #[tokio::test]
    async fn a_waiting_send_left_by_one_screen_is_sent_once_for_the_other() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let two_screens_then_leave_one = async {
            rig.clock.sleep_s(1).await;
            let [left, kept] = [request_id(), request_id()];
            let polls = [
                poll_route(&rig, UNREAD_ROUTES[0], left),
                poll_route(&rig, UNREAD_ROUTES[0], kept),
            ];
            rig.clock.sleep_s(1).await;
            leave_the_screen(&rig, left);
            rig.clock.sleep_until(MINUTE_SPENT_AT_0_FREES).await;
            for polled in polls {
                polled.await.unwrap();
            }
        };

        side_by_side(
            &rig.clock,
            rig.spend_the_minute(),
            two_screens_then_leave_one,
        )
        .await;

        assert_eq!(routes_sent(&rig)[0], [60]);
    }

    async fn spend_7_of_the_minute(rig: &Rig) {
        rig.read_routes(0..5).await;
        assert_eq!(rig.busiest_minute(), 7);
    }

    async fn expire_the_session_for(rig: &Rig, group: &str) {
        Mock::given(method("POST"))
            .and(path(ROUTE_LIVE))
            .and(body_json(route_body(group, false)))
            .respond_with(ResponseTemplate::new(403))
            .with_priority(1)
            .up_to_n_times(1)
            .mount(&rig.site)
            .await;
    }

    #[tokio::test]
    async fn a_screen_left_while_its_session_reload_waits_sends_no_reload() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        expire_the_session_for(&rig, UNREAD_ROUTES[0]).await;
        let poll_then_leave = async {
            rig.clock.sleep_s(1).await;
            let id = request_id();
            let polled = poll_route(&rig, UNREAD_ROUTES[0], id);
            rig.clock.sleep_s(1).await;
            leave_the_screen(&rig, id);
            rig.clock.sleep_until(MINUTE_SPENT_AT_0_FREES).await;
            polled.await.unwrap();
        };

        side_by_side(&rig.clock, spend_7_of_the_minute(&rig), poll_then_leave).await;

        assert_eq!(rig.times_at(HOME_PAGE, None), [0]);
    }

    async fn spend_the_refresh_share(rig: &Rig) {
        rig.read_routes(0..6).await;
        assert_eq!(rig.busiest_minute(), 8);
    }

    async fn retry_the_timetable_after_1_s(rig: &Rig) {
        rig.clock.sleep_s(1).await;
        let group = RouteGroup(ROUTE_1.to_owned());
        let date: SiteDate = serde_json::from_value(json!(SAMPLE_TODAY)).unwrap();
        timetable(rig.app.state(), rig.app.state(), group, date, TAP)
            .await
            .unwrap();
    }

    #[tokio::test]
    async fn a_tapped_timetable_retry_does_not_wait_for_the_refresh_share() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;

        side_by_side(
            &rig.clock,
            spend_the_refresh_share(&rig),
            retry_the_timetable_after_1_s(&rig),
        )
        .await;

        assert_eq!(rig.times_at(WEEK_TIMETABLE, None), [1]);
    }

    async fn launch_on_nearby(rig: &Rig) {
        let at = Point {
            lat: 24.99,
            lon: 121.31,
        };
        nearby(rig.app.state(), rig.app.state(), request_id(), at, TAP)
            .await
            .unwrap();
        stations(rig.app.state(), rig.app.state()).await.unwrap();
    }

    async fn launch_and_load_the_catalogue(rig: &Rig) {
        launch_on_nearby(rig).await;
        unlisted_on_favorites(&rig.app, &["LHY90231,LHY90232"])
            .await
            .unwrap();
    }

    fn three_directions_at_13209_suspended() -> ResponseTemplate {
        let day = json!({"whole_day": true, "items": []});
        let routes = json!({"LHY102": day, "LHY220101": day, "LHY50571": day});
        ResponseTemplate::new(200).set_body_json(json!({"routes": routes}))
    }

    #[tokio::test]
    async fn a_station_opened_after_launch_asks_reasons_2_directions_at_a_time() {
        let dir = TempDir::new().unwrap();
        let sch_change = three_directions_at_13209_suspended();
        let rig = Rig::with_sch_change(&dir, &json!([]), sch_change).await;

        side_by_side(
            &rig.clock,
            launch_on_nearby(&rig),
            open_13209_after_1_s(&rig),
        )
        .await;

        assert_eq!(rig.times_at(TT_CHANGE, None), [1]);
    }

    #[tokio::test]
    async fn a_station_opened_after_launch_does_not_wait_to_renew_the_session_for_trip_changes() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::with_sch_change(&dir, &json!([]), ResponseTemplate::new(403)).await;

        side_by_side(
            &rig.clock,
            launch_on_nearby(&rig),
            open_13209_after_1_s(&rig),
        )
        .await;

        assert!(rig.busiest_minute() <= 12);
    }

    async fn answer_13209_at_clock_time(rig: &Rig) {
        let clock = Arc::clone(&rig.clock);
        let arrivals = move |_: &wiremock::Request| {
            let s = clock.now().as_secs();
            let server_time = format!("2026-12-10T18:{:02}:{:02}", s / 60, s % 60);
            let answer = station_101_waits_for(&server_time, "27分");
            ResponseTemplate::new(200).set_body_json(answer)
        };
        Mock::given(method("POST"))
            .and(path(STOP_ARRIVALS))
            .respond_with(arrivals)
            .with_priority(1)
            .mount(&rig.site)
            .await;
    }

    #[tokio::test]
    async fn trip_changes_that_failed_are_asked_again_only_after_5_minutes() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::with_sch_change(&dir, &json!([]), ResponseTemplate::new(503)).await;
        answer_13209_at_clock_time(&rig).await;
        let polls = async {
            for _ in 0..17 {
                let stop = StopId("13209".to_owned());
                station(
                    rig.app.state(),
                    rig.app.state(),
                    rig.app.state(),
                    request_id(),
                    stop,
                    POLL,
                )
                .await
                .unwrap();
                rig.clock.sleep_s(20).await;
            }
        };

        side_by_side(&rig.clock, polls, async {}).await;

        let mut asked = rig.times_at(SCH_CHANGE, None);
        asked.dedup();
        assert_eq!(
            asked,
            [0, 300],
            "getSchChange at {:?}",
            rig.times_at(SCH_CHANGE, None)
        );
    }

    async fn search_after_1_s(rig: &Rig) {
        rig.clock.sleep_s(1).await;
        let typed = rig.clock.now();
        routes(rig.app.state(), rig.app.state(), TAP).await.unwrap();
        let took = rig.clock.now().saturating_sub(typed);
        assert!(took < TAP_ANSWERED_WITHIN, "the route list took {took:?}");
    }

    #[tokio::test]
    async fn a_route_search_after_launch_lists_the_routes_at_once() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;

        side_by_side(&rig.clock, launch_on_nearby(&rig), search_after_1_s(&rig)).await;

        assert_eq!(rig.times_at(ROUTES_BY_CLASS, None), [1; 6]);
        assert!(rig.busiest_minute() <= 12);
    }

    #[tokio::test]
    async fn two_screens_asking_for_the_route_list_at_once_share_its_requests() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;

        let search = || Box::pin(search_after_1_s(&rig));
        side_by_side(&rig.clock, search(), search()).await;

        assert_eq!(rig.times_at(ROUTES_BY_CLASS, None), [1; 6]);
    }

    #[tokio::test]
    async fn a_route_search_shares_the_requests_of_the_route_favorites_check() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let check = Box::pin(async {
            rig.clock.sleep_s(1).await;
            unlisted_on_favorites(&rig.app, &["LHY34201"])
                .await
                .unwrap();
        });

        side_by_side(&rig.clock, check, Box::pin(search_after_1_s(&rig))).await;

        assert_eq!(rig.times_at(ROUTES_BY_CLASS, None), [1; 6]);
    }

    async fn check_route_favorites(rig: &Rig) {
        unlisted_on_favorites(&rig.app, &["LHY34201"])
            .await
            .unwrap();
    }

    async fn show_favorite_times_for_80_s(rig: &Rig) {
        run_times(&rig.app).await.unwrap();
        for _ in 0..4 {
            rig.clock.sleep_s(20).await;
            let app = &rig.app;
            favorite_times(
                app.state(),
                app.state(),
                app.state(),
                app.state(),
                request_id(),
                POLL,
            )
            .await
            .unwrap();
        }
    }

    #[tokio::test]
    async fn a_route_favorites_check_after_the_first_times_delays_no_favorites_refresh() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &many_favorites(1, 1, 1)).await;
        let times = show_favorite_times_for_80_s(&rig);

        side_by_side(&rig.clock, times, check_route_favorites(&rig)).await;

        assert_eq!(rig.times_at(FAV_TIMES, None), [0, 20, 40, 60, 80]);
    }

    #[tokio::test]
    async fn a_route_favorites_check_ahead_of_the_times_delays_one_refresh_by_up_to_40_s() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &many_favorites(1, 1, 1)).await;
        let times = async {
            rig.clock.sleep_s(1).await;
            show_favorite_times_for_80_s(&rig).await;
        };

        side_by_side(&rig.clock, check_route_favorites(&rig), times).await;

        assert_eq!(rig.times_at(ROUTES_BY_CLASS, None), [0, 0, 0, 0, 60, 60]);
        assert_eq!(rig.times_at(FAV_TIMES, None), [1, 60, 80, 100, 120]);
    }

    #[tokio::test]
    async fn the_route_favorites_check_sends_the_catalogue_past_the_cross_check_limit_a_minute_later()
     {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        let check = async {
            unlisted_on_favorites(&rig.app, &["LHY34201"])
                .await
                .unwrap();
        };

        side_by_side(&rig.clock, check, async {}).await;

        assert_eq!(rig.times_at(HOME_PAGE, None), [0]);
        assert_eq!(rig.times_at(ROUTE_GROUP, None), [0]);
        assert_eq!(rig.times_at(ROUTES_BY_CLASS, None), [0, 0, 0, 0, 60, 60]);
    }

    async fn open_13209_then_a_route(rig: &Rig) {
        open_13209_after_1_s(rig).await;
        rig.clock.sleep_s(2).await;
        let tapped = rig.clock.now();
        let app = &rig.app;
        let group = || RouteGroup(ROUTE_1.to_owned());
        route(
            app.state(),
            app.state(),
            app.state(),
            app.state(),
            request_id(),
            group(),
            TAP,
        )
        .await
        .unwrap();
        route_line(app.state(), app.state(), group()).await.unwrap();
        let took = rig.clock.now().saturating_sub(tapped);
        assert!(took < TAP_ANSWERED_WITHIN, "the route took {took:?}");
    }

    #[tokio::test]
    async fn a_route_tapped_after_launch_does_not_wait_for_the_catalogue() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;

        side_by_side(
            &rig.clock,
            launch_and_load_the_catalogue(&rig),
            open_13209_then_a_route(&rig),
        )
        .await;

        assert!(rig.busiest_minute() <= 12);
    }

    #[tokio::test]
    async fn a_station_refresh_never_waits_for_trip_changes() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        side_by_side(
            &rig.clock,
            rig.read_routes(0..9),
            open_13209_after_1_s(&rig),
        )
        .await;

        assert_eq!(rig.times_at(STOP_ARRIVALS, None), [1]);
        assert_eq!(rig.times_at(SCH_CHANGE, None), [0]);
    }

    #[tokio::test]
    async fn trip_changes_skipped_for_no_slot_are_asked_on_the_next_refresh() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        side_by_side(
            &rig.clock,
            rig.read_routes(0..9),
            open_13209_after_1_s(&rig),
        )
        .await;
        let refresh = async {
            rig.clock.sleep_s(60).await;
            let stop = StopId("13209".to_owned());
            station(
                rig.app.state(),
                rig.app.state(),
                rig.app.state(),
                request_id(),
                stop,
                POLL,
            )
            .await
            .unwrap();
        };

        side_by_side(&rig.clock, refresh, async {}).await;

        assert_eq!(rig.times_at(SCH_CHANGE, None), [0, 61, 61, 61]);
    }

    #[test]
    fn every_ipc_enum_variant_serializes() {
        use strum::IntoEnumIterator;
        for eta in crate::domain::Eta::iter() {
            serde_json::to_value(&eta).unwrap();
        }
        for check in crate::domain::Check::iter() {
            assert!(serde_json::to_value(&check).unwrap()["kind"].is_string());
        }
        for leg in Leg::iter() {
            assert!(serde_json::to_value(leg).unwrap().is_string());
        }
        for kind in ReportKind::iter() {
            let sent = serde_json::to_value(kind).unwrap();
            assert_eq!(serde_json::from_value::<ReportKind>(sent).unwrap(), kind);
        }
        for kind in ebus::Error::iter() {
            let error = serde_json::to_value(CommandError::from(kind)).unwrap();
            assert_eq!(error["message"], kind.to_string());
            assert!(error["kind"].is_string());
        }
        for kind in favorites::Error::iter() {
            let error = serde_json::to_value(CommandError::from(kind)).unwrap();
            assert_eq!(error["message"], kind.to_string());
            assert!(error["kind"].is_string());
        }
        for kind in report::Error::iter() {
            let error = serde_json::to_value(CommandError::from(kind)).unwrap();
            assert_eq!(error["message"], kind.to_string());
            assert!(error["kind"].is_string());
        }
    }

    const WEEK_TIMETABLE: &str = "/ibusWeb/ibus_gis/getRouteWeekTimeTable/";
    const SAMPLE_TODAY: &str = "2026-12-12";

    async fn run_timetable(
        app: &tauri::App<tauri::test::MockRuntime>,
        group: &str,
        date: &str,
    ) -> Result<Value, Value> {
        let group = RouteGroup(group.to_owned());
        let date: SiteDate = serde_json::from_value(json!(date)).unwrap();
        to_ui(timetable(app.state(), app.state(), group, date, POLL).await)
    }

    #[tokio::test]
    async fn a_timetable_shows_today_and_tomorrow_from_the_first_stop() {
        let site = site_answering(WEEK_TIMETABLE, "routeWeekTimeTable_route1_week.json").await;
        let app = app_for(&site);

        let ui = run_timetable(&app, ROUTE_1, SAMPLE_TODAY).await.unwrap();

        let toward = &ui["directions"][0];
        assert_eq!(toward["routeId"], "LHY30101");
        let [today, tomorrow] = toward["days"].as_array().unwrap().as_slice() else {
            panic!("want two days, got {}", toward["days"]);
        };
        assert_eq!(today["weekday"], 6);
        assert_eq!(today["departures"].as_array().unwrap().len(), 75);
        assert_eq!(today["departures"][0], json!({"hour": 5, "minute": 25}));
        assert_eq!(today["departures"][74], json!({"hour": 22, "minute": 30}));
        assert_eq!(tomorrow["weekday"], 7);
    }

    #[tokio::test]
    async fn a_timetable_starts_at_the_asked_date() {
        let site = site_answering(WEEK_TIMETABLE, "routeWeekTimeTable_route1_week.json").await;
        let app = app_for(&site);

        let ui = run_timetable(&app, ROUTE_1, "2026-12-13").await.unwrap();

        let days = &ui["directions"][1]["days"];
        assert_eq!(days[0]["weekday"], 7);
        assert_eq!(days[1]["weekday"], 1);
        assert_eq!(days[1]["departures"].as_array().unwrap().len(), 114);
    }

    #[tokio::test]
    async fn a_day_without_departures_has_an_empty_list() {
        let site = site_answering(WEEK_TIMETABLE, "routeWeekTimeTable_route238_week.json").await;
        let app = app_for(&site);

        let ui = run_timetable(&app, "LHY23801,LHY23802", SAMPLE_TODAY)
            .await
            .unwrap();

        let days = &ui["directions"][0]["days"];
        assert_eq!(days[0]["departures"], json!([]));
        assert_eq!(days[1]["departures"], json!([]));
    }

    #[tokio::test]
    async fn a_timetable_is_asked_once_a_day() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(WEEK_TIMETABLE))
            .and(body_json(json!({"routeIds": ROUTE_1})))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(sample("routeWeekTimeTable_route1_week.json")),
            )
            .expect(2)
            .mount(&site)
            .await;
        let app = app_for(&site);

        run_timetable(&app, ROUTE_1, SAMPLE_TODAY).await.unwrap();
        wait_s(&app, 3600);
        run_timetable(&app, ROUTE_1, SAMPLE_TODAY).await.unwrap();
        run_timetable(&app, ROUTE_1, "2026-12-13").await.unwrap();
    }

    #[tokio::test]
    async fn a_day_missing_from_the_site_week_is_said_and_asked_again() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(WEEK_TIMETABLE))
            .respond_with(
                ResponseTemplate::new(200)
                    .set_body_json(sample("routeWeekTimeTable_route1_week.json")),
            )
            .expect(2)
            .mount(&site)
            .await;
        let app = app_for(&site);

        let missing = Err(failure("unavailable", "公車網站的時刻表還沒有今天的資料"));
        assert_eq!(run_timetable(&app, ROUTE_1, "2026-12-30").await, missing);
        assert_eq!(run_timetable(&app, ROUTE_1, "2026-12-30").await, missing);
    }

    #[test]
    fn a_date_that_is_not_year_month_day_is_refused() {
        assert!(serde_json::from_value::<SiteDate>(json!("2026-12-12")).is_ok());
        for bad in ["12/12/2026", "2026-12", "2026-13-01", "2026-12-32", "today"] {
            assert!(
                serde_json::from_value::<SiteDate>(json!(bad)).is_err(),
                "{bad}"
            );
        }
    }

    #[tokio::test]
    async fn a_departure_that_is_not_a_clock_time_is_a_format_change() {
        let mut body = sample("routeWeekTimeTable_route1_week.json");
        body["routes"][0]["Days"][0]["Departures"][0] = json!("5:25 AM");
        let site = fake_site().await;
        answer_at(
            &site,
            WEEK_TIMETABLE,
            ResponseTemplate::new(200).set_body_json(body),
        )
        .await;
        let app = app_for(&site);

        assert_eq!(
            run_timetable(&app, ROUTE_1, SAMPLE_TODAY).await,
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );
    }

    fn golden_path(name: &str) -> String {
        format!("{}/golden/{name}.json", env!("CARGO_MANIFEST_DIR"))
    }

    fn assert_golden(name: &str, ui: &Value) {
        let file = golden_path(name);
        if std::env::var_os("UPDATE_GOLDEN").is_some() {
            let text = serde_json::to_string_pretty(ui).unwrap() + "\n";
            std::fs::write(&file, text).unwrap();
            return;
        }
        let want: Value = serde_json::from_str(&std::fs::read_to_string(&file).unwrap()).unwrap();
        assert!(
            ui == &want,
            "{name} differs from {file}; rerun with UPDATE_GOLDEN=1 only when the change is intended"
        );
    }

    async fn site_answering(endpoint: &str, sample_name: &str) -> MockServer {
        let site = fake_site().await;
        let body = sample(sample_name);
        answer_at(
            &site,
            endpoint,
            ResponseTemplate::new(200).set_body_json(body),
        )
        .await;
        site
    }

    #[tokio::test]
    async fn commands_match_their_golden_outputs() {
        let site = site_answering(STOP_ARRIVALS, "stopArrivals_spot_13209.json").await;
        assert_golden("station_13209", &run_station(&site, "13209").await.unwrap());
        let site = site_answering(ROUTE_LIVE, "routeLive_route1_running.json").await;
        assert_golden("route_1", &run_route(&site, ROUTE_1).await.unwrap());
        let site = site_answering(ROUTE_LIVE, "routeLive_route102_withShape.json").await;
        assert_golden("route_102", &run_route(&site, "LHY30301").await.unwrap());
        let site = fake_site().await;
        answer_shape(&site, "routeDetails_route1.json", 1).await;
        let dir = TempDir::new().unwrap();
        let line = run_route_line(&site, &dir, ROUTE_1).await.unwrap();
        assert_golden("route_line_1", &line);
        let site = site_answering(NEARBY, "nearby_taoyuanStation_300m.json").await;
        assert_golden("nearby", &run_nearby(&site).await.unwrap());
        let site = site_answering(WEEK_TIMETABLE, "routeWeekTimeTable_route1_week.json").await;
        let app = app_for(&site);
        let week = run_timetable(&app, ROUTE_1, SAMPLE_TODAY).await.unwrap();
        assert_golden("timetable_1", &week);
    }

    #[tokio::test]
    async fn an_unparseable_live_answer_is_not_cached_for_retry() {
        let site = fake_site().await;
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .respond_with(ResponseTemplate::new(200).set_body_json(json!({"broken": true})))
            .up_to_n_times(1)
            .expect(1)
            .mount(&site)
            .await;
        Mock::given(method("POST"))
            .and(path(NEARBY))
            .respond_with(
                ResponseTemplate::new(200).set_body_json(sample("nearby_taoyuanStation_300m.json")),
            )
            .expect(1)
            .mount(&site)
            .await;
        let app = app_for(&site);
        let at = Point {
            lat: 24.989,
            lon: 121.3133,
        };

        assert_eq!(
            to_ui(nearby(app.state(), app.state(), request_id(), at, TAP).await),
            Err(failure(
                "formatChanged",
                "公車網站改版了，這個 app 需要更新"
            ))
        );
        assert!(to_ui(nearby(app.state(), app.state(), request_id(), at, TAP).await).is_ok());
    }

    const RELAY: &str = "/api/report";

    fn relay_app(site: &MockServer) -> tauri::App<tauri::test::MockRuntime> {
        let url = reqwest::Url::parse(&format!("{}{RELAY}", site.uri())).unwrap();
        let app = tauri::test::mock_app();
        app.manage(Reporter::new(url).unwrap());
        app
    }

    async fn run_send_report(site: &MockServer, text: &str) -> Result<Value, Value> {
        run_send_draft(site, text, "").await
    }

    async fn run_send_draft(site: &MockServer, text: &str, model: &str) -> Result<Value, Value> {
        let app = relay_app(site);
        to_ui(
            send_report(
                app.handle().clone(),
                app.state(),
                ReportKind::Problem,
                text.to_owned(),
                model.to_owned(),
                "候車".to_owned(),
            )
            .await,
        )
    }

    #[test]
    fn app_info_gives_the_report_limits() {
        let app = tauri::test::mock_app();
        let info = serde_json::to_value(app_info(app.handle().clone())).unwrap();
        assert_eq!(info["reportMaxChars"], report::TEXT_MAX_CHARS);
        assert_eq!(info["reportModelMaxChars"], report::MODEL_MAX_CHARS);
    }

    #[tokio::test]
    async fn a_report_carries_the_app_version_from_its_package_info() {
        let site = MockServer::start().await;
        let version = tauri::test::mock_app().package_info().version.to_string();
        Mock::given(method("POST"))
            .and(path(RELAY))
            .and(body_json(json!({
                "text": "1 路的時間不對",
                "version": version,
                "screen": "候車",
                "kind": "problem",
                "model": "範例手機 X1",
            })))
            .respond_with(ResponseTemplate::new(200))
            .expect(1)
            .mount(&site)
            .await;

        assert_eq!(
            run_send_draft(&site, "1 路的時間不對", " 範例手機 X1 ").await,
            Ok(Value::Null)
        );
    }

    #[tokio::test]
    async fn a_relay_that_refuses_the_report_means_it_was_not_sent() {
        let site = MockServer::start().await;
        answer_at(&site, RELAY, ResponseTemplate::new(502)).await;

        assert_eq!(
            run_send_report(&site, "1 路的時間不對").await,
            Err(failure("unavailable", "回報沒有送出"))
        );
    }

    #[tokio::test]
    async fn a_blank_report_is_refused_before_any_request() {
        let site = MockServer::start().await;
        Mock::given(method("POST"))
            .respond_with(ResponseTemplate::new(200))
            .expect(0)
            .mount(&site)
            .await;

        assert_eq!(
            run_send_report(&site, "  \n ").await,
            Err(failure("invalid", "回報內容是空的"))
        );
    }
    #[tokio::test]
    async fn a_model_over_the_limit_is_refused_before_any_request() {
        let site = MockServer::start().await;
        Mock::given(method("POST"))
            .respond_with(ResponseTemplate::new(200))
            .expect(0)
            .mount(&site)
            .await;
        let model = "機".repeat(usize::from(report::MODEL_MAX_CHARS) + 1);

        assert_eq!(
            run_send_draft(&site, "1 路的時間不對", &model).await,
            Err(failure("invalid", "手機型號超過 64 字"))
        );
    }
}
