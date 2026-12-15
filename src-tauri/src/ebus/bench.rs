use super::{
    Client,
    HOME,
    NearbyResponse,
    RawSpot,
    RouteLive,
    RouteLiveRequest,
    StopArrivals,
    StopArrivalsRequest,
    decode,
    parse_body,
    schedule::{
        Lead,
        Purpose,
        SystemClock, //
    }, //
};
use crate::{
    checks::Checks,
    domain::{
        RouteGroup,
        StopId, //
    }, //
};
use criterion::Criterion;
use serde::{
    Serialize,
    de::DeserializeOwned, //
};
use serde_json::{
    Value,
    json, //
};
use std::{
    hint::black_box,
    path::PathBuf,
    sync::Arc,
    time::Instant, //
};

const STATION: &str = "13209";
const ROUTE_1: &str = "LHY30101,LHY30102";
const LIVE_ROUNDS: usize = 3;

struct Case {
    name: &'static str,
    sample: &'static str,
    own_code: fn(&[u8]) -> String,
}

const CASES: [Case; 4] = [
    Case {
        name: "station 13209",
        sample: "stopArrivals_spot_13209.json",
        own_code: station_json,
    },
    Case {
        name: "route 1",
        sample: "routeLive_route1_running.json",
        own_code: route_json,
    },
    Case {
        name: "route 102",
        sample: "routeLive_route102_withShape.json",
        own_code: route_json,
    },
    Case {
        name: "nearby",
        sample: "nearby_taoyuanStation_300m.json",
        own_code: nearby_json,
    },
];

fn live_answer<T: DeserializeOwned>(endpoint: &str, body: &[u8]) -> T {
    let value: Value = parse_body(endpoint, body).unwrap();
    decode(endpoint, value.clone()).unwrap()
}

fn station_json(body: &[u8]) -> String {
    let raw: StopArrivals = live_answer("api/stopArrivals", body);
    serde_json::to_string(&raw.into_station().unwrap()).unwrap()
}

fn route_json(body: &[u8]) -> String {
    let raw: RouteLive = live_answer("api/routeLive", body);
    let mut route = raw.into_route().unwrap();
    Checks::default().check(&mut route);
    serde_json::to_string(&route).unwrap()
}

fn nearby_json(body: &[u8]) -> String {
    let raw: NearbyResponse = live_answer("api/nearby", body);
    let stations: Vec<_> = raw.spots.into_iter().map(RawSpot::into_station).collect();
    serde_json::to_string(&stations).unwrap()
}

fn sample(name: &str) -> Vec<u8> {
    std::fs::read(format!("{}/../samples/{name}", env!("CARGO_MANIFEST_DIR"))).unwrap()
}

fn criterion() -> Criterion {
    let c = Criterion::default().with_output_color(false);
    if let Ok(name) = std::env::var("BENCH_SAVE_BASELINE") {
        return c.save_baseline(name);
    }
    match std::env::var("BENCH_COMPARE_BASELINE") {
        Ok(name) => c.retain_baseline(name, true),
        Err(_) => c,
    }
}

#[test]
#[ignore = "benchmark: run it with scripts/bench.sh"]
fn eta_path() {
    let mut c = criterion();
    for case in &CASES {
        let body = sample(case.sample);
        c.bench_function(case.name, |b| {
            b.iter(|| (case.own_code)(black_box(&body)));
        });
    }
    c.final_summary();
}

struct Split {
    network_ms: f64,
    own_code_ms: f64,
}

#[expect(
    clippy::disallowed_methods,
    reason = "a bench measures real time on purpose"
)]
async fn split(
    client: &Client,
    endpoint: &str,
    body: &impl Serialize,
    own_code: fn(&[u8]) -> String,
) -> Split {
    let token = client.csrf_token();
    let start = Instant::now();
    let response = client
        .send_post(&Lead::new(Purpose::Tap), endpoint, body, token.as_deref())
        .await
        .unwrap();
    let bytes = response.bytes().await.unwrap();
    let network = start.elapsed();
    let start = Instant::now();
    black_box(own_code(&bytes));
    Split {
        network_ms: network.as_secs_f64() * 1000.0,
        own_code_ms: start.elapsed().as_secs_f64() * 1000.0,
    }
}

fn medians(splits: &mut [Split]) -> Value {
    splits.sort_by(|a, b| a.network_ms.total_cmp(&b.network_ms));
    let network = splits[splits.len() / 2].network_ms;
    splits.sort_by(|a, b| a.own_code_ms.total_cmp(&b.own_code_ms));
    let own_code = splits[splits.len() / 2].own_code_ms;
    json!({"networkMs": network, "ownCodeMs": own_code})
}

fn report_path() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("target/bench/network.json")
}

#[tokio::test]
#[ignore = "calls the live site: run it with scripts/bench.sh"]
async fn network_and_own_code_apart() {
    let home = reqwest::Url::parse(HOME).unwrap();
    let client = Client::new(home, Arc::new(SystemClock)).unwrap();
    client.open_session(&Lead::new(Purpose::Tap)).await.unwrap();
    let stop_id = StopId(STATION.to_owned());
    let station = StopArrivalsRequest {
        stop_id: &stop_id,
        spot: true,
    };
    let group = RouteGroup(ROUTE_1.to_owned());
    let route = RouteLiveRequest {
        route_ids: &group,
        with_shape: false,
    };
    let mut stations = Vec::new();
    let mut routes = Vec::new();
    for _ in 0..LIVE_ROUNDS {
        stations.push(split(&client, "api/stopArrivals", &station, station_json).await);
        routes.push(split(&client, "api/routeLive", &route, route_json).await);
    }
    let report = json!({
        "station 13209": medians(&mut stations),
        "route 1": medians(&mut routes),
    });
    let path = report_path();
    std::fs::create_dir_all(path.parent().unwrap()).unwrap();
    std::fs::write(path, serde_json::to_string_pretty(&report).unwrap()).unwrap();
}
