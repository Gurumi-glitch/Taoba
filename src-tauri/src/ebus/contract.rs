use super::{
    Client,
    HOME,
    RoutesRequest,
    WeekTimetable,
    schedule::{
        Lead,
        Purpose,
        SystemClock, //
    }, //
};
use crate::domain::{
    FavoriteDirection,
    Point,
    RouteGroup,
    RouteId,
    SiteDate,
    StopId, //
};
use std::sync::Arc;

const STATION: &str = "13209";
const ROUTE_1: &str = "LHY30101,LHY30102";
const ROUTE_1_GO: &str = "LHY30101";
const TAOYUAN_STATION: Point = Point {
    lat: 24.989_206,
    lon: 121.313_545,
};
const NEARBY_RADIUS_M: u32 = 300;

#[tokio::test]
#[ignore = "calls the live site: run manually or in ebus-contract.yml"]
async fn live_site_matches_parser_contract() {
    let home = reqwest::Url::parse(HOME).unwrap();
    let client = Client::new(home, Arc::new(SystemClock)).unwrap();
    let group = RouteGroup(ROUTE_1.to_owned());
    let stop_id = StopId(STATION.to_owned());
    let go = RouteId(ROUTE_1_GO.to_owned());

    client.sch_change(std::slice::from_ref(&go)).await.unwrap();
    client.tt_change(std::slice::from_ref(&go)).await.unwrap();

    let stations = client.all_stations().await.unwrap();
    assert!(!stations.is_empty());

    let routes = client.all_routes(Purpose::Tap).await.unwrap();
    assert!(!routes.is_empty());

    client.stop_arrivals(&stop_id, Purpose::Tap).await.unwrap();

    let nearby = client
        .nearby(TAOYUAN_STATION, NEARBY_RADIUS_M, Purpose::Tap)
        .await
        .unwrap();
    assert!(!nearby.stations.is_empty());

    client.route_live(&group, Purpose::Tap).await.unwrap();

    let lines = client.route_line(&group).await.unwrap();
    assert!(!lines.is_empty());

    let fav = FavoriteDirection {
        route_id: go,
        leg: None,
        stop_id,
        letter: None,
        destination: String::new(),
    };
    let fav_etas = client.fav_times(&[&fav], Purpose::Tap).await.unwrap();
    assert_eq!(fav_etas.etas.len(), 1);

    let week: WeekTimetable = client
        .post(
            &Lead::new(Purpose::Refresh),
            "ibus_gis/getRouteWeekTimeTable",
            &RoutesRequest {
                route_ids: group.0.clone(),
            },
        )
        .await
        .unwrap();
    let first_date = week.routes[0].days[0].date.clone();
    let date = SiteDate::try_from(first_date).unwrap();
    let timetable = week.into_timetable(&date).unwrap();
    assert!(!timetable.directions.is_empty());
}
