//! The Tauri commands the UI calls, and the types they return.
use crate::{
    domain::{
        Nearby,
        Point,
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

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{
        Value,
        json, //
    };
    use tauri::Manager;
    use wiremock::{
        Mock, MockServer, ResponseTemplate,
        matchers::{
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
        Mock::given(method("POST"))
            .and(path(STOP_ARRIVALS))
            .respond_with(response)
            .mount(site)
            .await;
    }

    /// Runs the `station` command against `site` and returns what the UI gets.
    async fn run_station(site: &MockServer, stop_id: &str) -> Result<Value, Value> {
        let home = reqwest::Url::parse(&format!("{}/ibusWeb/", site.uri())).unwrap();
        let app = tauri::test::mock_app();
        app.manage(ebus::Client::new(home).unwrap());
        let result = station(app.state(), StopId(stop_id.to_owned())).await;
        result
            .map(|s| serde_json::to_value(s).unwrap())
            .map_err(|e| serde_json::to_value(e).unwrap())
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
                json!({"routeId": format!("R{i}"), "routeNo": format!("{i}"), "dest": "終點", "time": time})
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
        let home = reqwest::Url::parse(&format!("{}/ibusWeb/", site.uri())).unwrap();
        let app = tauri::test::mock_app();
        app.manage(ebus::Client::new(home).unwrap());
        let at = Point {
            lat: 24.989,
            lon: 121.3133,
        };
        let result = nearby(app.state(), at).await;
        result
            .map(|n| serde_json::to_value(n).unwrap())
            .map_err(|e| serde_json::to_value(e).unwrap())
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
