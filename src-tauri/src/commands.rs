//! The Tauri commands the UI calls, and the types they return.
use crate::{
    checks::Checks,
    device_cache::DeviceCache,
    domain::{
        Evidence,
        Favorite,
        FavoriteDirection,
        FavoriteTimes,
        ListedRoute,
        ListedStation,
        Nearby,
        Point,
        Route,
        RouteGroup,
        RouteId,
        RouteLine,
        Station,
        StopId,
        favorite_stations, //
    },
    ebus::{
        self,
        schedule::Purpose, //
    },
    favorites::{
        self,
        Favorites, //
    },
    trip_changes::TripChanges, //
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
    kind: FailureKind,
    message: String,
}

/// Why a command failed: the site's [`ebus::Error`] or the file's
/// [`favorites::Error`]. The UI reads it to decide whether to retry.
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
}

impl From<ebus::Error> for CommandError {
    fn from(err: ebus::Error) -> Self {
        let kind = match err {
            ebus::Error::Offline => FailureKind::Offline,
            ebus::Error::Unavailable | ebus::Error::Refused => FailureKind::Unavailable,
            ebus::Error::FormatChanged => FailureKind::FormatChanged,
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
        };
        CommandError {
            kind,
            message: err.to_string(),
        }
    }
}

/// Every **Favorite**, in the order added.
#[tauri::command]
pub async fn favorites(
    favorites: tauri::State<'_, Favorites>,
) -> Result<Vec<Favorite>, CommandError> {
    Ok(favorites.list().await?)
}

/// Saves the **Route** `group` at the **Station** that holds `stop_id`,
/// with each **Direction** that stops there, and returns every
/// **Favorite**.
#[tauri::command]
pub async fn add_favorite(
    ebus: tauri::State<'_, ebus::Client>,
    favorites: tauri::State<'_, Favorites>,
    stop_id: StopId,
    group: RouteGroup,
) -> Result<Vec<Favorite>, CommandError> {
    let station = ebus.stop_arrivals(&stop_id).await?;
    let favorite = station
        .favorite(&group)
        .ok_or(favorites::Error::NotAtStation)?;
    Ok(favorites.add(favorite).await?)
}

/// Removes the **Favorite** of the **Route** `group` at the **Station**
/// `station`, and returns the rest.
#[tauri::command]
pub async fn remove_favorite(
    favorites: tauri::State<'_, Favorites>,
    station: StopId,
    group: RouteGroup,
) -> Result<Vec<Favorite>, CommandError> {
    Ok(favorites.remove(station, group).await?)
}

/// The next **Trip** of every **Favorite**, grouped by **Station** in the
/// order added.
#[tauri::command]
pub async fn favorite_times(
    ebus: tauri::State<'_, ebus::Client>,
    trip_changes: tauri::State<'_, TripChanges>,
    favorites: tauri::State<'_, Favorites>,
) -> Result<FavoriteTimes, CommandError> {
    let list = favorites.list().await?;
    let directions: Vec<&FavoriteDirection> = list.iter().flat_map(|f| &f.directions).collect();
    let times = ebus.fav_times(&directions).await?;
    let mut stations = favorite_stations(&list, times.etas);
    if let Some(now) = times.site_time {
        trip_changes
            .apply_to_favorites(&ebus, &mut stations, now)
            .await;
    }
    Ok(FavoriteTimes {
        stations,
        age_s: times.age_s,
    })
}

/// Lists the routes at the **Station** that holds `stop_id`, with their
/// **Trip changes**.
#[tauri::command]
pub async fn station(
    ebus: tauri::State<'_, ebus::Client>,
    trip_changes: tauri::State<'_, TripChanges>,
    stop_id: StopId,
) -> Result<Station, CommandError> {
    let mut station = ebus.stop_arrivals(&stop_id).await?;
    trip_changes.apply_to_station(&ebus, &mut station).await;
    Ok(station)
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
    let near = ebus.nearby(at, NEAR).await?;
    if !near.stations.is_empty() {
        return Ok(near);
    }
    let mut wide = ebus.nearby(at, WIDE).await?;
    wide.widened_from = Some(NEAR);
    Ok(wide)
}

/// Lists the **Stops**, ETAs and **Vehicles** of every **Direction** of the
/// **Route** `group`, each ETA checked against the **Vehicles**, with their
/// **Trip changes**.
#[tauri::command]
pub async fn route(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    trip_changes: tauri::State<'_, TripChanges>,
    group: RouteGroup,
) -> Result<Route, CommandError> {
    let mut route = ebus.route_live(&group, Purpose::Refresh).await?;
    checks.check(&mut route);
    trip_changes.apply_to_route(&ebus, &mut route).await;
    Ok(route)
}

/// Lists the **Route** `group` as [`route`] does, to cross-check the rows
/// of a screen that does not show the route: near the request cap it waits
/// before refreshes and trip changes do.
#[tauri::command]
pub async fn check_route(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    group: RouteGroup,
) -> Result<Route, CommandError> {
    let mut route = ebus.route_live(&group, Purpose::CrossCheck).await?;
    checks.check(&mut route);
    Ok(route)
}

/// The [`Evidence`] behind the ETA at `stop_id` in **Direction**
/// `route_id` of the **Route** `group`, a cross-check like
/// [`check_route`].
#[tauri::command]
pub async fn evidence(
    ebus: tauri::State<'_, ebus::Client>,
    checks: tauri::State<'_, Checks>,
    group: RouteGroup,
    route_id: RouteId,
    stop_id: StopId,
) -> Result<Evidence, CommandError> {
    let mut route = ebus.route_live(&group, Purpose::CrossCheck).await?;
    checks.check(&mut route);
    checks.evidence(&route, &route_id, &stop_id).ok_or_else(|| {
        tracing::warn!("routeLive: {} has no Stop {}", route_id.0, stop_id.0);
        ebus::Error::FormatChanged.into()
    })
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
    use crate::ebus::schedule::Timer;
    use serde_json::{
        Value,
        json, //
    };
    use std::{
        future::Future,
        pin::Pin,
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

    const STOP_ARRIVALS: &str = "/ibusWeb/api/stopArrivals/";

    fn sample(name: &str) -> Value {
        let file = format!("{}/../samples/{name}", env!("CARGO_MANIFEST_DIR"));
        serde_json::from_str(&std::fs::read_to_string(file).unwrap()).unwrap()
    }

    /// A fake site whose home page sets `csrftoken=tok`.
    async fn fake_site() -> MockServer {
        let site = MockServer::start().await;
        mount_home(&site).await;
        site
    }

    async fn mount_home(site: &MockServer) {
        Mock::given(method("GET"))
            .and(path("/ibusWeb/"))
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

    /// A clock that moves only when a test moves it, and knows who sleeps
    /// on it.
    #[derive(Default)]
    struct FakeClock {
        time: std::sync::Mutex<FakeTime>,
        ticks: tokio::sync::Notify,
    }

    #[derive(Default)]
    struct FakeTime {
        now: Duration,
        /// The wake time of each task asleep on the clock.
        sleepers: Vec<Duration>,
    }

    impl Timer for FakeClock {
        fn now(&self) -> Duration {
            self.time.lock().unwrap().now
        }

        fn sleep_until(&self, at: Duration) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
            Box::pin(async move {
                self.time.lock().unwrap().sleepers.push(at);
                loop {
                    let tick = self.ticks.notified();
                    if self.now() >= at {
                        break;
                    }
                    tick.await;
                }
                let mut time = self.time.lock().unwrap();
                let i = time.sleepers.iter().position(|s| *s == at).unwrap();
                time.sleepers.swap_remove(i);
            })
        }
    }

    impl FakeClock {
        fn advance_to(&self, at: Duration) {
            self.time.lock().unwrap().now = at;
            self.ticks.notify_waiters();
        }

        /// The earliest wake time once all `tasks` sleep on the clock.
        fn next_wake(&self, tasks: usize) -> Option<Duration> {
            let time = self.time.lock().unwrap();
            let asleep = time.sleepers.iter().filter(|s| **s > time.now).count();
            if asleep < tasks {
                return None;
            }
            time.sleepers.iter().min().copied()
        }
    }

    /// An app whose ebus client talks to `site` on a [`FakeClock`] that
    /// starts at 0.
    fn app_for(site: &MockServer) -> tauri::App<tauri::test::MockRuntime> {
        app_on(site, Arc::default())
    }

    /// An app whose ebus client talks to `site` on `clock`, which the app
    /// also holds for the test.
    fn app_on(site: &MockServer, clock: Arc<FakeClock>) -> tauri::App<tauri::test::MockRuntime> {
        let home = reqwest::Url::parse(&format!("{}/ibusWeb/", site.uri())).unwrap();
        let app = tauri::test::mock_app();
        app.manage(ebus::Client::new(home, Arc::clone(&clock) as Arc<dyn Timer>).unwrap());
        app.manage(clock);
        app.manage(Checks::default());
        app.manage(TripChanges::default());
        app
    }

    /// Moves the fake clock of `app` on by `seconds`.
    fn wait_s(app: &tauri::App<tauri::test::MockRuntime>, seconds: u64) {
        let clock = app.state::<Arc<FakeClock>>();
        clock.advance_to(clock.now() + Duration::from_secs(seconds));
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
        to_ui(station(app.state(), app.state(), StopId(stop_id.to_owned())).await)
    }

    const ROUTE_LIVE: &str = "/ibusWeb/api/routeLive/";
    const ROUTE_1: &str = "LHY30101,LHY30102";

    async fn run_route(site: &MockServer, group: &str) -> Result<Value, Value> {
        let app = app_for(site);
        to_route(&app, group).await
    }

    /// Runs the `route` command in `app`, whose checks remember earlier
    /// runs, one 20 s refresh after the last run.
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
                RouteGroup(group.to_owned()),
            )
            .await,
        )
    }

    /// `routeLive_route1_running.json` as the site answers it at
    /// `server_time`, changed by `edit`.
    fn route_1_at(server_time: &str, edit: impl FnOnce(&mut Value)) -> Value {
        let mut live = sample("routeLive_route1_running.json");
        live["server_time"] = json!(server_time);
        edit(&mut live);
        live
    }

    /// Makes `site` answer every `routeLive` with `live` from now on.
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

    /// The check of the `index`th Stop of route 1 towards 桃園巨蛋.
    fn go_check(route: &Value, index: usize) -> &Value {
        &route["directions"][0]["stops"][index]["check"]
    }

    /// The check of a backed ETA with nothing more to report.
    fn backed() -> Value {
        json!({"kind": "backed", "slip": null, "stalledMinutes": null})
    }

    // Stop 16 of route 1 (index 15) shows 7分 for EAL-0575.
    #[tokio::test]
    async fn an_eta_tied_to_a_vehicle_on_the_road_is_backed() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;

        let route = run_route(&site, ROUTE_1).await.unwrap();

        assert_eq!(go_check(&route, 15), &backed());
    }

    /// Route 1 at `server_time` with `minutes` at Stop 16, for EAL-0575.
    fn stop_16_shows(server_time: &str, minutes: u32) -> Value {
        route_1_at(server_time, |live| {
            live["go"][15]["time"] = json!([format!("{minutes}分"), ""]);
        })
    }

    /// Runs `route` in one app for each `(server_time, minutes)` read of
    /// Stop 16 and returns the last check of Stop 16.
    async fn check_after_reads(reads: &[(&str, u32)]) -> Value {
        let site = fake_site().await;
        let app = app_for(&site);
        let mut route = Value::Null;
        for (server_time, minutes) in reads {
            answer_route(&site, &stop_16_shows(server_time, *minutes)).await;
            route = to_route(&app, ROUTE_1).await.unwrap();
        }
        go_check(&route, 15).clone()
    }

    #[tokio::test]
    async fn a_trip_whose_predicted_time_moved_2_minutes_later_has_slipped() {
        let check =
            check_after_reads(&[("2026-12-10T16:40:14", 7), ("2026-12-10T16:41:14", 8)]).await;

        assert_eq!(
            check,
            json!({"kind": "backed", "slip": {"times": 1, "minutes": 2}, "stalledMinutes": null})
        );
    }

    #[tokio::test]
    async fn a_trip_whose_predicted_time_moved_1_minute_later_has_not_slipped() {
        let check =
            check_after_reads(&[("2026-12-10T16:40:14", 7), ("2026-12-10T16:41:14", 7)]).await;

        assert_eq!(check, backed());
    }

    #[tokio::test]
    async fn a_slip_counts_each_read_later_than_all_before_it() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", 7),
            ("2026-12-10T16:41:14", 8),
            ("2026-12-10T16:42:14", 6),
            ("2026-12-10T16:43:14", 7),
            ("2026-12-10T16:44:14", 7),
        ])
        .await;

        // Predicted 16:47, 16:49, 16:48, 16:50, 16:51.
        assert_eq!(check["slip"], json!({"times": 3, "minutes": 4}));
    }

    #[tokio::test]
    async fn a_trip_that_slipped_and_came_back_has_not_slipped() {
        let check = check_after_reads(&[
            ("2026-12-10T16:40:14", 7),
            ("2026-12-10T16:41:14", 9),
            ("2026-12-10T16:42:14", 6),
        ])
        .await;

        assert_eq!(check["slip"], Value::Null);
    }

    #[tokio::test]
    async fn another_vehicle_tied_to_a_stop_starts_a_new_trip() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &stop_16_shows("2026-12-10T16:40:14", 7)).await;
        to_route(&app, ROUTE_1).await.unwrap();
        let other_bus = route_1_at("2026-12-10T16:41:14", |live| {
            live["go"][15]["time"] = json!(["12分", ""]);
            live["go"][15]["car_no"] = json!("EAL-2512");
        });
        answer_route(&site, &other_bus).await;

        let route = to_route(&app, ROUTE_1).await.unwrap();

        assert_eq!(go_check(&route, 15), &backed());
    }

    /// The `routeLive` entry of EAL-0575, which backs Stop 16 and last
    /// passed Stop 11.
    fn eal_0575(live: &mut Value) -> &mut Value {
        let vehicles = live["vehicles"]["go"].as_array_mut().unwrap();
        vehicles
            .iter_mut()
            .find(|v| v["plate"] == "EAL-0575")
            .unwrap()
    }

    /// Metres per degree of latitude.
    const METRES_PER_LAT: f64 = 111_194.93;

    /// Reads route 1 at 16:40:14, when EAL-0575 reported 2 s earlier, then
    /// at `server_time`, when it reported just then after `moved_m` metres
    /// north with `after_idx`, and returns the check of Stop 16. Stop 16
    /// shows 7分 both times, so the **Trip** has slipped too.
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
    async fn a_vehicle_that_passed_a_stop_is_not_stalled() {
        let check = check_after_moving("2026-12-10T16:44:12", 0.0, 12).await;

        assert_eq!(check["stalledMinutes"], Value::Null);
    }

    /// The number of requests `site` received at `endpoint`.
    async fn requests_to(site: &MockServer, endpoint: &str) -> usize {
        let requests = site.received_requests().await.unwrap();
        requests.iter().filter(|r| r.url.path() == endpoint).count()
    }

    async fn run_check_route(
        app: &tauri::App<tauri::test::MockRuntime>,
        group: &str,
    ) -> Result<Value, Value> {
        to_ui(check_route(app.state(), app.state(), RouteGroup(group.to_owned())).await)
    }

    #[tokio::test]
    async fn a_route_fetched_under_20_s_ago_is_shared_by_every_screen() {
        let site = fake_site().await;
        answer_route(&site, &route_1_at("2026-12-10T16:40:14", |_| {})).await;
        let app = app_for(&site);
        let group = || RouteGroup(ROUTE_1.to_owned());
        let stop = || StopId(STOP_16.to_owned());
        let direction = || RouteId("LHY30101".to_owned());

        let mut shown = to_ui(route(app.state(), app.state(), app.state(), group()).await).unwrap();
        wait_s(&app, 19);
        let checked = run_check_route(&app, ROUTE_1).await.unwrap();
        evidence(app.state(), app.state(), group(), direction(), stop())
            .await
            .unwrap();

        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 1);
        shown["ageS"] = json!(19);
        assert_eq!(checked, shown);
        wait_s(&app, 1);
        run_check_route(&app, ROUTE_1).await.unwrap();
        assert_eq!(requests_to(&site, ROUTE_LIVE).await, 2);
    }

    #[tokio::test]
    async fn a_station_fetched_under_20_s_ago_is_not_asked_again() {
        let site = site_at_13209().await;
        let app = app_for(&site);
        let run = || station(app.state(), app.state(), StopId("13209".to_owned()));

        run().await.unwrap();
        wait_s(&app, 19);
        run().await.unwrap();

        assert_eq!(requests_to(&site, STOP_ARRIVALS).await, 1);
    }

    #[tokio::test]
    async fn a_kept_station_carries_the_age_of_the_answer() {
        let site = site_at_13209().await;
        let app = app_for(&site);
        let run = || station(app.state(), app.state(), StopId("13209".to_owned()));

        let first = to_ui(run().await).unwrap();
        wait_s(&app, 19);
        let kept = to_ui(run().await).unwrap();

        assert_eq!((&first["ageS"], &kept["ageS"]), (&json!(0), &json!(19)));
    }

    /// Runs `evidence` in `app` for Stop `stop_id` of route 1 towards
    /// 桃園巨蛋, 20 s after the last run.
    async fn to_evidence(
        app: &tauri::App<tauri::test::MockRuntime>,
        stop_id: &str,
    ) -> Result<Value, Value> {
        wait_s(app, 20);
        let result = evidence(
            app.state(),
            app.state(),
            RouteGroup(ROUTE_1.to_owned()),
            RouteId("LHY30101".to_owned()),
            StopId(stop_id.to_owned()),
        )
        .await;
        to_ui(result)
    }

    /// 日月光公司, Stop 16 of route 1 towards 桃園巨蛋.
    const STOP_16: &str = "4909";

    #[tokio::test]
    async fn evidence_shows_the_backing_vehicle_and_the_etas_read() {
        let site = fake_site().await;
        let app = app_for(&site);
        answer_route(&site, &stop_16_shows("2026-12-10T16:40:14", 7)).await;
        to_evidence(&app, STOP_16).await.unwrap();
        answer_route(&site, &stop_16_shows("2026-12-10T16:41:14", 8)).await;

        let found = to_evidence(&app, STOP_16).await.unwrap();

        assert_eq!(
            found,
            json!({
                "check": {"kind": "backed", "slip": {"times": 1, "minutes": 2}, "stalledMinutes": null},
                "vehicle": {
                    "plate": "EAL-0575",
                    "position": {"lat": 24.964_701_666_666_667, "lon": 121.2378},
                    "positionAgeS": 2,
                    "speed": 16.0,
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
                "speed": 0.0,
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
                "stopId": "9",
                "pole": "1340",
                "eta": {"kind": "arriving"},
                // getSchChange fails on this fake site, but does not refuse.
                "tripChangesKnown": true,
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
            "server_time": "2026-12-10T16:00:00",
            "spot": {"name": "東山里", "lat": 25.0, "lon": 121.3, "stop_ids": ["1"]},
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
                &json!({"kind": "suspended", "reason": null}),
                &json!({"kind": "lastBusGone"}),
                &json!({"kind": "suspended", "reason": null}),
                &json!({"kind": "noData"}),
                &json!({"kind": "noData"}),
            ]
        );
    }

    const SCH_CHANGE: &str = "/ibusWeb/ibus_gis/getSchChange/";
    const TT_CHANGE: &str = "/ibusWeb/api/ttChange/";

    /// Station 13209 at `server_time`, where 101 towards 桃園巨蛋
    /// (`LHY34201`) waits for its `time` **Trip**.
    fn station_101_waits_for(server_time: &str, time: &str) -> Value {
        let mut arrivals = sample("stopArrivals_spot_13209.json");
        arrivals["server_time"] = json!(server_time);
        arrivals["stops"][0]["routes"][0]["time"] = json!([time, time]);
        arrivals
    }

    /// A fake site that answers `arrivals`, and the trip-change samples,
    /// whose `LHY34201` cancels its 06:30 to 18:15 **Trips** of
    /// 2026-12-10 because of 駕駛臨時急事.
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

    /// The row of the route numbered `route_no`.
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
    async fn a_cancelled_trip_sorts_at_its_scheduled_place() {
        let site = trip_change_site(&station_101_waits_for("2026-12-10T18:05:00", "18:45")).await;

        let station = run_station(&site, "13209").await.unwrap();

        let route_nos: Vec<&str> = station["rows"].as_array().unwrap()[13..17]
            .iter()
            .map(|r| r["routeNo"].as_str().unwrap())
            .collect();
        // 101 at 18:15, after the last countdown and before 5068 at 18:43.
        assert_eq!(route_nos, ["139", "101", "5068", "5057"]);
    }

    /// A fake site like [`trip_change_site`] at 18:05, whose 101 waits for
    /// `time` and does not run all day.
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

    /// The `routeIds` of each request `site` received at `endpoint`.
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
        let sizes: Vec<usize> = batches.iter().map(Vec::len).collect();
        assert_eq!(sizes, [12, 12, 10]);
        let mut ids: Vec<String> = batches.concat();
        ids.sort();
        ids.dedup();
        assert_eq!(ids.len(), 34);
    }

    /// A fake site that answers the trip-change samples, and an app that
    /// talks to it.
    async fn trip_change_app() -> (MockServer, tauri::App<tauri::test::MockRuntime>) {
        let site = fake_site().await;
        answer_trip_changes(&site).await;
        let app = app_for(&site);
        (site, app)
    }

    /// Runs `station` for Station 13209 in `app` at `server_time`, with 101
    /// waiting for its 18:45 **Trip**, a minute after the last run, so that
    /// earlier runs leave the request cap.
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
        let result = station(app.state(), app.state(), StopId("13209".to_owned())).await;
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
        let clock: Arc<dyn Timer> = Arc::new(FakeClock::default());
        app.manage(ebus::Client::new(home, clock).unwrap());
        app.manage(TripChanges::default());

        let result = station(app.state(), app.state(), StopId("1".to_owned())).await;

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

    /// An app whose ebus client talks to `site` and whose Favorites live in
    /// `dir`.
    fn favorites_app(site: &MockServer, dir: &TempDir) -> tauri::App<tauri::test::MockRuntime> {
        let app = app_for(site);
        app.manage(Favorites::new(dir.path()));
        app
    }

    /// 5065 at 復興中正路口(桃園火車站): towards 桃客總站 from Stop 10 on
    /// Pole B, towards 體育大學行政教學大樓 from Stop 9 on Pole A.
    const ROUTE_5065: &str = "LHY50651,LHY50652";

    /// A fake site whose every `stopArrivals` is the 13209 sample.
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
    ) -> Result<Value, Value> {
        let result = add_favorite(
            app.state(),
            app.state(),
            StopId(stop_id.to_owned()),
            RouteGroup(group.to_owned()),
        )
        .await;
        to_ui(result)
    }

    async fn run_favorites(app: &tauri::App<tauri::test::MockRuntime>) -> Result<Value, Value> {
        to_ui(favorites(app.state()).await)
    }

    /// 5065 at 13209 as `favorites` lists it.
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

    #[tokio::test]
    async fn a_favorite_keeps_every_direction_of_its_route_at_the_station() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);

        run_add(&app, "13209", ROUTE_5065).await.unwrap();

        assert_eq!(run_favorites(&app).await.unwrap(), json!([favorite_5065()]));
    }

    async fn run_remove(
        app: &tauri::App<tauri::test::MockRuntime>,
        station: &str,
        group: &str,
    ) -> Result<Value, Value> {
        let result = remove_favorite(
            app.state(),
            StopId(station.to_owned()),
            RouteGroup(group.to_owned()),
        )
        .await;
        to_ui(result)
    }

    #[tokio::test]
    async fn removing_a_favorite_keeps_the_others() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "13209", ROUTE_5065).await.unwrap();
        run_add(&app, "13209", "LHY53011,LHY53012").await.unwrap();

        let left = run_remove(&app, "13209", "LHY53011,LHY53012")
            .await
            .unwrap();

        assert_eq!(left, json!([favorite_5065()]));
        assert_eq!(run_favorites(&app).await.unwrap(), left);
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
        run_add(&favorites_app(&site, &dir), "13209", ROUTE_5065)
            .await
            .unwrap();

        let restarted = favorites_app(&site, &dir);

        assert_eq!(
            run_favorites(&restarted).await.unwrap(),
            json!([favorite_5065()])
        );
        let files: Vec<_> = std::fs::read_dir(dir.path())
            .unwrap()
            .map(|e| e.unwrap().file_name())
            .collect();
        assert_eq!(files, ["favorites.json"]);
    }

    #[tokio::test]
    async fn adding_a_favorite_twice_keeps_one() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);
        run_add(&app, "13209", ROUTE_5065).await.unwrap();

        // Stop 10 stands at the same Station as 13209.
        let saved = run_add(&app, "10", ROUTE_5065).await.unwrap();

        assert_eq!(saved, json!([favorite_5065()]));
    }

    #[tokio::test]
    async fn a_route_that_does_not_stop_at_the_station_is_not_saved() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let app = favorites_app(&site, &dir);

        let refused = run_add(&app, "13209", "LHY99901,LHY99902").await;

        assert_eq!(refused, Err(failure("notAtStation", "這個站沒有這條路線")));
        assert_eq!(run_favorites(&app).await.unwrap(), json!([]));
    }

    #[tokio::test]
    async fn an_unreadable_favorites_file_is_never_overwritten() {
        let site = site_at_13209().await;
        let dir = TempDir::new().unwrap();
        let file = dir.path().join("favorites.json");
        std::fs::write(&file, "[{").unwrap();
        let app = favorites_app(&site, &dir);

        let refused = run_add(&app, "13209", ROUTE_5065).await;

        assert_eq!(refused, Err(failure("unreadable", "讀不到最愛的檔案")));
        assert_eq!(std::fs::read_to_string(&file).unwrap(), "[{");
    }

    const FAV_TIMES: &str = "/ibusWeb/api/favTimes/";

    /// Route 1 at 東山里: towards 中壢分局 from Stop 4856 on Pole A, towards
    /// 桃園 from Stop 4857 on Pole B.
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

    /// An app whose `favorites.json` in `dir` holds `saved`.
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

    /// A `favTimes` answer with one item per entry of `times`: a `[zh, en]`
    /// time, or `null` for a route the site does not find at that Stop.
    /// No live sample exists: the item keys follow the site's own
    /// `v2_pages_fav.js`, as written down in the research notes, and only
    /// `ok`, `reason` and `time` are read.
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

    /// Runs `favorite_times` in `app` and returns the Stations the UI gets.
    async fn run_times(app: &tauri::App<tauri::test::MockRuntime>) -> Result<Value, Value> {
        let times = to_ui(favorite_times(app.state(), app.state(), app.state()).await);
        times.map(|t| t["stations"].clone())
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
        let saved = json!([favorite_1_at_dongshanli(), favorite_5065()]);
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

    /// `count` Favorites of route `R{i % routes}` at Station `S{i}`, with
    /// `directions` **Directions** each, `R{i % routes}-{d}`.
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

    /// Answers a `favTimes` request with 5分 for each of its items.
    fn every_fav_in_5_minutes(request: &wiremock::Request) -> ResponseTemplate {
        let body: Value = request.body_json().unwrap();
        let n = body["items"].as_array().unwrap().len();
        let times = vec![json!(["5分", ""]); n];
        ResponseTemplate::new(200).set_body_json(fav_times_answer(&times))
    }

    /// The number of items in each `favTimes` request the site received
    /// for `count` Favorites over `routes` routes.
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

    /// One request the fake site received, and when on the fake clock.
    #[derive(Clone)]
    struct Sent {
        path: String,
        at: Duration,
    }

    /// A fake site that answers every endpoint the request cap tests use
    /// and notes when, on `clock`, each request arrived.
    struct Recording {
        clock: Arc<FakeClock>,
        sent: Arc<std::sync::Mutex<Vec<Sent>>>,
    }

    impl wiremock::Respond for Recording {
        fn respond(&self, request: &wiremock::Request) -> ResponseTemplate {
            let path = request.url.path().to_owned();
            let at = self.clock.now();
            self.sent.lock().unwrap().push(Sent {
                path: path.clone(),
                at,
            });
            let ok = ResponseTemplate::new(200);
            match path.as_str() {
                "/ibusWeb/" => ok.insert_header("set-cookie", "csrftoken=tok; Path=/"),
                FAV_TIMES => every_fav_in_5_minutes(request),
                ROUTE_LIVE => ok.set_body_json(sample("routeLive_route1_running.json")),
                STOP_ARRIVALS => ok.set_body_json(sample("stopArrivals_spot_13209.json")),
                SCH_CHANGE => ok.set_body_json(sample("schChange.json")),
                TT_CHANGE => ok.set_body_json(sample("ttChange.json")),
                _ => ResponseTemplate::new(404),
            }
        }
    }

    /// An app on a fake clock whose site is a [`Recording`], with `saved`
    /// as its Favorites.
    struct Rig {
        _site: MockServer,
        app: tauri::App<tauri::test::MockRuntime>,
        clock: Arc<FakeClock>,
        sent: Arc<std::sync::Mutex<Vec<Sent>>>,
    }

    impl Rig {
        async fn new(dir: &TempDir, saved: &Value) -> Self {
            let site = MockServer::start().await;
            let clock = Arc::<FakeClock>::default();
            let sent = Arc::default();
            let recording = Recording {
                clock: Arc::clone(&clock),
                sent: Arc::clone(&sent),
            };
            Mock::given(wiremock::matchers::any())
                .respond_with(recording)
                .mount(&site)
                .await;
            save_favorites(dir, saved);
            let app = app_on(&site, Arc::clone(&clock));
            app.manage(Favorites::new(dir.path()));
            Rig {
                _site: site,
                app,
                clock,
                sent,
            }
        }

        /// When, on the fake clock, each request to `endpoint` arrived.
        fn times_at(&self, endpoint: &str) -> Vec<u64> {
            let sent = self.sent.lock().unwrap();
            let at = sent.iter().filter(|s| s.path == endpoint);
            at.map(|s| s.at.as_secs()).collect()
        }

        /// The most requests the site received in any 60 s.
        fn busiest_minute(&self) -> usize {
            let sent = self.sent.lock().unwrap();
            let in_minute_from = |start: Duration| {
                let end = start + Duration::from_secs(60);
                sent.iter().filter(|s| start <= s.at && s.at < end).count()
            };
            sent.iter().map(|s| in_minute_from(s.at)).max().unwrap_or(0)
        }

        /// Sleeps on the fake clock for `seconds`.
        async fn sleep_s(&self, seconds: u64) {
            let at = self.clock.now() + Duration::from_secs(seconds);
            self.clock.sleep_until(at).await;
        }
    }

    /// Runs `a` and `b` side by side, moving `clock` to the next wake time
    /// whenever every task still running sleeps on it.
    async fn side_by_side(
        clock: &FakeClock,
        a: impl Future<Output = ()>,
        b: impl Future<Output = ()>,
    ) {
        let running = std::cell::Cell::new(2);
        let a = async {
            a.await;
            running.set(running.get() - 1);
        };
        let b = async {
            b.await;
            running.set(running.get() - 1);
        };
        let drive = async {
            let give_up = std::time::Instant::now() + Duration::from_secs(30);
            while running.get() > 0 {
                assert!(std::time::Instant::now() < give_up, "a task never slept");
                if let Some(at) = clock.next_wake(running.get()) {
                    clock.advance_to(at);
                }
                tokio::task::yield_now().await;
            }
        };
        tokio::join!(a, b, drive);
    }

    #[tokio::test]
    async fn fifteen_favorite_routes_stay_within_12_requests_a_minute() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &many_favorites(15, 15, 2)).await;
        let longest_refresh = std::cell::Cell::new(Duration::ZERO);
        let refreshes = async {
            for _ in 0..30 {
                let asked = rig.clock.now();
                run_times(&rig.app).await.unwrap();
                let took = rig.clock.now().saturating_sub(asked);
                longest_refresh.set(longest_refresh.get().max(took));
                rig.sleep_s(20).await;
            }
        };
        let checks = async {
            while rig.clock.now() < Duration::from_secs(600) {
                for route in 0..15 {
                    run_check_route(&rig.app, &format!("R{route}"))
                        .await
                        .unwrap();
                }
                rig.sleep_s(60).await;
            }
        };

        side_by_side(&rig.clock, refreshes, checks).await;

        assert_eq!(rig.busiest_minute(), 12);
        assert_eq!(longest_refresh.get(), Duration::ZERO);
        assert_eq!(rig.times_at(FAV_TIMES).len(), 60);
        let checked = rig.times_at(ROUTE_LIVE).len();
        assert!((15..150).contains(&checked), "{checked} cross-checks");
    }

    /// Opens Station 13209 in the app of `rig` 1 s from now.
    async fn open_13209_after_1_s(rig: &Rig) {
        rig.sleep_s(1).await;
        let opened = station(rig.app.state(), rig.app.state(), StopId("13209".to_owned())).await;
        to_ui(opened).unwrap();
    }

    #[tokio::test]
    async fn a_trip_change_goes_ahead_of_a_waiting_cross_check() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        // With the session load, the first 5 fill the 6 slots cross-checks may use.
        let checks = async {
            for route in 0..6 {
                run_check_route(&rig.app, &format!("R{route}"))
                    .await
                    .unwrap();
            }
        };

        side_by_side(&rig.clock, checks, open_13209_after_1_s(&rig)).await;

        assert_eq!(rig.times_at(ROUTE_LIVE), [0, 0, 0, 0, 0, 60]);
        assert_eq!(rig.times_at(SCH_CHANGE)[0], 1);
    }

    #[tokio::test]
    async fn a_station_refresh_never_waits_for_trip_changes() {
        let dir = TempDir::new().unwrap();
        let rig = Rig::new(&dir, &json!([])).await;
        // With the session load and route 1's trip changes, these fill the 8
        // slots trip changes may use.
        let refreshes = async {
            for group in 0..9 {
                let group = RouteGroup(format!("R{group}"));
                route(rig.app.state(), rig.app.state(), rig.app.state(), group)
                    .await
                    .unwrap();
            }
        };

        side_by_side(&rig.clock, refreshes, open_13209_after_1_s(&rig)).await;

        assert_eq!(rig.times_at(STOP_ARRIVALS), [1]);
        assert_eq!(rig.times_at(SCH_CHANGE), [0]);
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
    }
}
