//! The one client for `ebus.tycg.gov.tw`: the `csrftoken` session, one
//! function per endpoint, the request [`schedule`], the 20 s cache of live
//! answers shared by every screen, and the site's JSON, which no other
//! module sees.
pub mod schedule;

use crate::domain::{
    Check,
    DayChanges,
    Direction,
    Eta,
    FavoriteDirection,
    ListedRoute,
    ListedStation,
    Nearby,
    NearbyStation,
    NextBus,
    Point,
    Pole,
    PoleId,
    Reason,
    Route,
    RouteGroup,
    RouteId,
    RouteLine,
    RouteStop,
    Row,
    SiteTime,
    Station,
    StationPlace,
    StopId,
    Vehicle, //
};
use reqwest::{
    StatusCode,
    Url,
    cookie::{
        CookieStore,
        Jar, //
    }, //
};
use schedule::{
    Purpose,
    Schedule,
    Timer, //
};
use serde::{
    Deserialize,
    Serialize,
    de::DeserializeOwned, //
};
use std::{
    collections::{
        HashMap,
        HashSet, //
    },
    sync::{
        Arc,
        Mutex,
        PoisonError, //
    },
    time::Duration, //
};

/// The website's home page, which sets `csrftoken`.
pub const HOME: &str = "https://ebus.tycg.gov.tw/ibusWeb/";

/// How long a request may take; the website's own pages wait as long.
const TIMEOUT: Duration = Duration::from_secs(10);

/// Why a request to the site failed. The text is what the UI shows.
#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[cfg_attr(test, derive(strum::EnumIter))]
pub enum Error {
    #[error("沒有網路連線")]
    Offline,
    #[error("公車網站暫時沒有回應")]
    Unavailable,
    /// The site answered with an `error` field instead of data.
    #[error("{}", Error::Unavailable)]
    Refused,
    #[error("公車網站改版了，這個 app 需要更新")]
    FormatChanged,
}

/// How long a live answer is reused instead of asked again.
const LIVE: Duration = Duration::from_secs(20);

/// The site session: a cookie store holding `csrftoken`.
pub struct Client {
    http: reqwest::Client,
    jar: Arc<Jar>,
    /// The page that sets `csrftoken`, also sent as the `Referer`.
    home: Url,
    schedule: Schedule,
    /// Live answers by endpoint and body, younger than [`LIVE`].
    live: Mutex<HashMap<String, Cached>>,
}

/// A value the site gave and its **Data age** in seconds.
struct Answer<T> {
    value: T,
    age_s: u32,
}

/// A live answer and when, on the schedule's clock, it was fetched.
struct Cached {
    at: Duration,
    body: serde_json::Value,
}

impl Client {
    /// Builds a client for the site whose home page is `home` ([`HOME`]
    /// outside tests), trusting only the bundled web PKI roots, whose
    /// schedule and cache run on `clock`.
    ///
    /// # Errors
    ///
    /// Returns the reqwest error when the TLS setup fails.
    pub fn new(home: Url, clock: Arc<dyn Timer>) -> Result<Self, reqwest::Error> {
        let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .map(|cert| reqwest::Certificate::from_der(cert))
            .collect::<reqwest::Result<Vec<_>>>()?;
        let jar = Arc::new(Jar::default());
        let http = reqwest::Client::builder()
            .tls_certs_only(roots)
            .cookie_provider(Arc::clone(&jar))
            .timeout(TIMEOUT)
            .build()?;
        Ok(Client {
            http,
            jar,
            home,
            schedule: Schedule::new(clock),
            live: Mutex::default(),
        })
    }

    /// Whether a request for `purpose` would go now, without waiting for the
    /// request cap.
    pub fn is_free(&self, purpose: Purpose) -> bool {
        self.schedule.is_free(purpose)
    }

    /// Fetches a **Station** by the `stop_id` of any of its **Stops**.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than arrivals.
    pub async fn stop_arrivals(&self, stop_id: &StopId) -> Result<Station, Error> {
        let body = StopArrivalsRequest {
            stop_id,
            spot: true,
        };
        let raw: Answer<StopArrivals> = self
            .live(Purpose::Refresh, "api/stopArrivals", &body)
            .await?;
        let mut station = raw.value.into_station().ok_or_else(|| {
            tracing::warn!(
                "stopArrivals: no server_time or no stop_ids for {}",
                stop_id.0
            );
            Error::FormatChanged
        })?;
        station.age_s = raw.age_s;
        Ok(station)
    }

    /// Fetches today's **Trip changes** of each **Direction** in `routes`;
    /// a **Direction** the site leaves out has none.
    ///
    /// # Errors
    ///
    /// Returns [`Error::Refused`] when the site will not tell them, and
    /// another [`Error`] when it cannot be reached or answers something
    /// other than trip changes.
    pub async fn sch_change(
        &self,
        routes: &[RouteId],
    ) -> Result<HashMap<RouteId, DayChanges>, Error> {
        let body = RoutesRequest::new(routes);
        let raw: SchChange = self
            .post(Purpose::TripChange, "ibus_gis/getSchChange", &body)
            .await?;
        raw.into_changes().ok_or_else(|| {
            tracing::warn!("getSchChange: a cancelled Trip has no departure time");
            Error::FormatChanged
        })
    }

    /// Fetches the operator's reasons for the cancelled **Trips** of each
    /// **Direction** in `routes`.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than timetable changes.
    pub async fn tt_change(
        &self,
        routes: &[RouteId],
    ) -> Result<HashMap<RouteId, Vec<Reason>>, Error> {
        let body = RoutesRequest::new(routes);
        let raw: TtChange = self
            .post(Purpose::TripChange, "api/ttChange", &body)
            .await?;
        Ok(raw.into_reasons())
    }

    /// The ETA of each of `directions` at its **Stop**, in order.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than one time per **Direction**.
    pub async fn fav_times(
        &self,
        directions: &[&FavoriteDirection],
    ) -> Result<FavoriteEtas, Error> {
        let mut times = Vec::with_capacity(directions.len());
        let mut site_time = None;
        let mut age_s = 0;
        for batch in fav_batches(directions) {
            let items = batch
                .iter()
                .map(|d| FavTimesItem {
                    route_id: &d.route_id,
                    stop_id: &d.stop_id,
                })
                .collect();
            let body = FavTimesRequest {
                items,
                with_next: false,
            };
            let Answer {
                value: raw,
                age_s: age,
            } = self
                .live::<FavTimes>(Purpose::Refresh, "api/favTimes", &body)
                .await?;
            age_s = age_s.max(age);
            if raw.items.len() != batch.len() {
                tracing::warn!("favTimes: {} items for {}", raw.items.len(), batch.len());
                return Err(Error::FormatChanged);
            }
            site_time = site_time.or(raw.server_time.as_deref().and_then(SiteTime::parse));
            times.extend(raw.items.into_iter().map(RawFavTime::into_eta));
        }
        Ok(FavoriteEtas {
            etas: times,
            site_time,
            age_s,
        })
    }

    /// Lists the **Stations** within `radius` metres of `at`, nearest first.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than a list of Stations.
    pub async fn nearby(&self, at: Point, radius: u32) -> Result<Nearby, Error> {
        let body = NearbyRequest {
            lat: at.lat,
            lon: at.lon,
            range: radius,
        };
        let raw: Answer<NearbyResponse> = self.live(Purpose::Refresh, "api/nearby", &body).await?;
        Ok(Nearby {
            radius,
            widened_from: None,
            stations: raw
                .value
                .spots
                .into_iter()
                .map(RawSpot::into_station)
                .collect(),
            age_s: raw.age_s,
        })
    }

    /// Fetches the **Stops**, ETAs and **Vehicle positions** of every
    /// **Direction** of one **Route**, for `purpose`.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than the route.
    pub async fn route_live(&self, group: &RouteGroup, purpose: Purpose) -> Result<Route, Error> {
        let body = RouteLiveRequest {
            route_ids: group,
            with_shape: false,
        };
        let raw: Answer<RouteLive> = self.live(purpose, "api/routeLive", &body).await?;
        let mut route = raw.value.into_route().ok_or_else(|| {
            tracing::warn!("routeLive: no Stops or no server_time for {}", group.0);
            Error::FormatChanged
        })?;
        route.age_s = raw.age_s;
        Ok(route)
    }

    /// Fetches the lines every **Direction** of one **Route** drives along.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or a line is not
    /// WKT.
    pub async fn route_line(&self, group: &RouteGroup) -> Result<Vec<RouteLine>, Error> {
        let body = RouteLiveRequest {
            route_ids: group,
            with_shape: true,
        };
        let raw: Shapes = self.post(Purpose::Refresh, "api/routeLive", &body).await?;
        let lines: Option<Vec<Vec<RouteLine>>> = raw
            .go_shape
            .into_iter()
            .chain(raw.back_shape)
            .map(Shape::into_lines)
            .collect();
        lines
            .map(|l| l.into_iter().flatten().collect())
            .ok_or_else(|| {
                tracing::warn!("routeLive: a shape of {} is not WKT", group.0);
                Error::FormatChanged
            })
    }

    /// Lists every **Station** the site has, merged from its list of every
    /// **Stop**.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than a list of Stops.
    pub async fn all_stations(&self) -> Result<Vec<ListedStation>, Error> {
        let raw: AllStops = self.get("ibus_gis/getAllStops").await?;
        Ok(raw.into_stations())
    }

    /// Lists every **Route** of every route group the site has, each
    /// **Route** once.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than route groups and routes.
    pub async fn all_routes(&self) -> Result<Vec<ListedRoute>, Error> {
        let groups: Vec<RawRouteGroup> = self.get("ibus_gis/getRouteGroup").await?;
        let mut routes: Vec<ListedRoute> = Vec::new();
        let mut seen = HashSet::new();
        for group in groups {
            let body = RoutesByClassRequest {
                class: &group.ordid,
                text: "",
            };
            let raw: RoutesByClass = self
                .post(Purpose::Refresh, "ibus_gis/getRoutesByClass", &body)
                .await?;
            for route in raw.routes {
                if seen.insert(route.route_ids.clone()) {
                    routes.push(route.into_listed());
                }
            }
        }
        Ok(routes)
    }

    /// POSTs `body` to `/ibusWeb/{endpoint}/` as [`Client::post`] does,
    /// unless the same request was answered less than [`LIVE`] ago.
    async fn live<T: DeserializeOwned>(
        &self,
        purpose: Purpose,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<Answer<T>, Error> {
        let key = format!(
            "{endpoint} {}",
            serde_json::to_string(body).unwrap_or_default()
        );
        let answer = if let Some(kept) = self.kept(&key) {
            kept
        } else {
            let value: serde_json::Value = self.post(purpose, endpoint, body).await?;
            self.keep(key, value.clone());
            Answer { value, age_s: 0 }
        };
        Ok(Answer {
            value: decode(endpoint, answer.value)?,
            age_s: answer.age_s,
        })
    }

    fn kept(&self, key: &str) -> Option<Answer<serde_json::Value>> {
        let now = self.schedule.now();
        let live = self.live.lock().unwrap_or_else(PoisonError::into_inner);
        let kept = live.get(key).filter(|k| now < k.at + LIVE)?;
        let age = now.saturating_sub(kept.at).as_secs();
        Some(Answer {
            value: kept.body.clone(),
            age_s: u32::try_from(age).unwrap_or(u32::MAX),
        })
    }

    /// Keeps `body` as the answer to `key`, dropping answers too old to use.
    fn keep(&self, key: String, body: serde_json::Value) {
        let at = self.schedule.now();
        let mut live = self.live.lock().unwrap_or_else(PoisonError::into_inner);
        live.retain(|_, k| at < k.at + LIVE);
        live.insert(key, Cached { at, body });
    }

    /// POSTs `body` to `/ibusWeb/{endpoint}/` for `purpose`, reloading the
    /// session once when the site answers 400 or 403.
    async fn post<T: DeserializeOwned>(
        &self,
        purpose: Purpose,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<T, Error> {
        if self.csrf_token().is_none() {
            self.load_session(purpose).await?;
        }
        let mut response = self.send_post(purpose, endpoint, body).await?;
        if matches!(
            response.status(),
            StatusCode::BAD_REQUEST | StatusCode::FORBIDDEN
        ) {
            self.load_session(purpose).await?;
            response = self.send_post(purpose, endpoint, body).await?;
        }
        read_body(endpoint, response).await
    }

    /// GETs `/ibusWeb/{endpoint}/`, which needs no session, as a
    /// [`Purpose::Refresh`].
    async fn get<T: DeserializeOwned>(&self, endpoint: &str) -> Result<T, Error> {
        self.schedule.slot(Purpose::Refresh).await;
        let response = self
            .http
            .get(format!("{}{endpoint}/", self.home))
            .header(reqwest::header::ACCEPT, "application/json")
            .send()
            .await
            .map_err(|err| transport_error(&err))?;
        read_body(endpoint, response).await
    }

    async fn send_post(
        &self,
        purpose: Purpose,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<reqwest::Response, Error> {
        self.schedule.slot(purpose).await;
        self.http
            .post(format!("{}{endpoint}/", self.home))
            .header("X-CSRFToken", self.csrf_token().unwrap_or_default())
            .header(reqwest::header::REFERER, self.home.as_str())
            .header(reqwest::header::ACCEPT, "application/json")
            .json(body)
            .send()
            .await
            .map_err(|err| transport_error(&err))
    }

    /// GETs `/ibusWeb/` for `purpose`, which sets a fresh `csrftoken`
    /// cookie.
    async fn load_session(&self, purpose: Purpose) -> Result<(), Error> {
        self.schedule.slot(purpose).await;
        let response = self
            .http
            .get(self.home.clone())
            .send()
            .await
            .map_err(|err| transport_error(&err))?;
        if response.status().is_success() {
            Ok(())
        } else {
            tracing::debug!("session: HTTP {}", response.status());
            Err(Error::Unavailable)
        }
    }

    fn csrf_token(&self) -> Option<String> {
        let cookies = self.jar.cookies(&self.home)?;
        cookies
            .to_str()
            .ok()?
            .split(';')
            .find_map(|pair| pair.trim().strip_prefix("csrftoken="))
            .map(str::to_owned)
    }
}

/// Turns a failed send into [`Error::Offline`] when no connection was made.
fn transport_error(err: &reqwest::Error) -> Error {
    tracing::debug!("request failed: {err}");
    if err.is_connect() {
        Error::Offline
    } else {
        Error::Unavailable
    }
}

/// Reads a response that is not a 2xx as [`Error::Unavailable`], and parses
/// the body of one that is.
async fn read_body<T: DeserializeOwned>(
    endpoint: &str,
    response: reqwest::Response,
) -> Result<T, Error> {
    if !response.status().is_success() {
        tracing::debug!("{endpoint}: HTTP {}", response.status());
        return Err(Error::Unavailable);
    }
    let bytes = response
        .bytes()
        .await
        .map_err(|err| transport_error(&err))?;
    parse_body(endpoint, &bytes)
}

/// Parses a 200 body; a string `error` field is the site refusing.
fn parse_body<T: DeserializeOwned>(endpoint: &str, bytes: &[u8]) -> Result<T, Error> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|err| {
        tracing::warn!("{endpoint}: body is not JSON: {err}");
        Error::FormatChanged
    })?;
    if let Some(error) = value.get("error").and_then(serde_json::Value::as_str) {
        tracing::debug!("{endpoint}: site error {error}");
        return Err(Error::Refused);
    }
    decode(endpoint, value)
}

/// Reads a body the site did not refuse as `T`.
fn decode<T: DeserializeOwned>(endpoint: &str, value: serde_json::Value) -> Result<T, Error> {
    serde_json::from_value(value).map_err(|err| {
        tracing::warn!("{endpoint}: unexpected JSON: {err}");
        Error::FormatChanged
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StopArrivalsRequest<'a> {
    stop_id: &'a StopId,
    spot: bool,
}

#[derive(Deserialize)]
struct StopArrivals {
    /// Taipei time, such as `2026-12-10T18:14:31`.
    server_time: String,
    spot: Spot,
    stops: Vec<RawStop>,
}

#[derive(Deserialize)]
struct Spot {
    name: String,
    lat: f64,
    lon: f64,
    /// The **Station**'s **Stops**, its representative one first.
    stop_ids: Vec<String>,
}

#[derive(Deserialize)]
struct RawStop {
    stop_id: String,
    station_id: String,
    lat: f64,
    lon: f64,
    routes: Vec<RawRoute>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRoute {
    route_id: String,
    route_ids: String,
    route_no: String,
    dest: String,
    /// `[zh, en]`, such as `["5分", "5 min"]`.
    #[serde(default)]
    time: Option<Vec<String>>,
}

impl StopArrivals {
    /// `None` when `server_time` is not a time or the spot lists no
    /// **Stop**.
    fn into_station(self) -> Option<Station> {
        let at = SiteTime::parse(&self.server_time)?;
        let mut poles: Vec<Pole> = Vec::new();
        let mut rows = Vec::new();
        for stop in self.stops {
            let i = poles
                .iter()
                .position(|p| p.id.0 == stop.station_id)
                .unwrap_or_else(|| {
                    let position = Point {
                        lat: stop.lat,
                        lon: stop.lon,
                    };
                    poles.push(Pole::new(PoleId(stop.station_id), position));
                    poles.len() - 1
                });
            let pole = &mut poles[i];
            pole.stop_ids.push(StopId(stop.stop_id.clone()));
            let place = StopPlace {
                stop_id: StopId(stop.stop_id),
                pole: pole.id.clone(),
            };
            rows.extend(stop.routes.into_iter().map(|r| r.into_row(&place)));
        }
        let place = StationPlace {
            stop_id: StopId(self.spot.stop_ids.into_iter().next()?),
            name: self.spot.name,
            position: Point {
                lat: self.spot.lat,
                lon: self.spot.lon,
            },
        };
        Some(Station::new(place, poles, rows, at))
    }
}

/// The **Stop** and **Pole** a [`RawRoute`] stops at.
struct StopPlace {
    stop_id: StopId,
    pole: PoleId,
}

impl RawRoute {
    fn into_row(self, place: &StopPlace) -> Row {
        Row {
            eta: eta_of(self.time.as_deref()),
            route_id: RouteId(self.route_id),
            route_group: RouteGroup(self.route_ids),
            route_no: self.route_no,
            destination: self.dest,
            stop_id: place.stop_id.clone(),
            pole: place.pole.clone(),
            trip_changes_known: true,
        }
    }
}

/// The most items one `favTimes` request may carry.
const FAV_ITEMS: usize = 50;
/// The most distinct `routeId`s one `favTimes` request may carry.
const FAV_ROUTES: usize = 20;

/// Splits `directions` into `favTimes` requests of at most [`FAV_ITEMS`]
/// items and [`FAV_ROUTES`] routes, in order, as the site's own page does.
fn fav_batches<'a>(directions: &'a [&'a FavoriteDirection]) -> Vec<&'a [&'a FavoriteDirection]> {
    let mut batches = Vec::new();
    let mut start = 0;
    let mut routes: HashSet<&RouteId> = HashSet::new();
    for (i, direction) in directions.iter().enumerate() {
        let new_route = !routes.contains(&direction.route_id);
        if i - start == FAV_ITEMS || (new_route && routes.len() == FAV_ROUTES) {
            batches.push(&directions[start..i]);
            start = i;
            routes.clear();
        }
        routes.insert(&direction.route_id);
    }
    if start < directions.len() {
        batches.push(&directions[start..]);
    }
    batches
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FavTimesRequest<'a> {
    items: Vec<FavTimesItem<'a>>,
    with_next: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FavTimesItem<'a> {
    route_id: &'a RouteId,
    stop_id: &'a StopId,
}

/// What `favTimes` says about some **Favorites**' **Directions**.
pub struct FavoriteEtas {
    /// One per **Direction** asked, in order; `None` where the site does
    /// not find the **Direction** at its **Stop**.
    pub etas: Vec<Option<Eta>>,
    /// When the site answered; `None` when it did not say.
    pub site_time: Option<SiteTime>,
    /// The **Data age** of the oldest answer, in seconds.
    pub age_s: u32,
}

/// One item per request item, in request order.
#[derive(Deserialize)]
struct FavTimes {
    /// Taipei time, as in [`StopArrivals`]. No recorded answer shows it;
    /// the site's own page reads it.
    #[serde(default)]
    server_time: Option<String>,
    items: Vec<RawFavTime>,
}

#[derive(Deserialize)]
struct RawFavTime {
    ok: bool,
    /// `not_found` when the route does not stop at the **Stop**.
    #[serde(default)]
    reason: Option<String>,
    /// `[zh, en]`, as in [`RawRoute`].
    #[serde(default)]
    time: Option<Vec<String>>,
}

impl RawFavTime {
    fn into_eta(self) -> Option<Eta> {
        if !self.ok && self.reason.as_deref() == Some("not_found") {
            return None;
        }
        Some(eta_of(self.time.as_deref()))
    }
}

#[derive(Serialize)]
struct NearbyRequest {
    lat: f64,
    lon: f64,
    /// Metres.
    range: u32,
}

#[derive(Deserialize)]
struct NearbyResponse {
    spots: Vec<RawSpot>,
}

#[derive(Deserialize)]
struct RawSpot {
    name: String,
    lat: f64,
    lon: f64,
    distance_m: u32,
    rep_stop_id: String,
    route_count: u32,
    nearest: Option<RawNearest>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawNearest {
    route_no: String,
    /// `[zh, en]`, as in [`RawRoute`].
    #[serde(default)]
    time: Option<Vec<String>>,
}

impl RawSpot {
    fn into_station(self) -> NearbyStation {
        NearbyStation {
            name: self.name,
            stop_id: StopId(self.rep_stop_id),
            at: Point {
                lat: self.lat,
                lon: self.lon,
            },
            distance: self.distance_m,
            route_count: self.route_count,
            next: self.nearest.map(|n| NextBus {
                eta: eta_of(n.time.as_deref()),
                route_no: n.route_no,
            }),
        }
    }
}

/// Reads the Chinese half of a `[zh, en]` time pair.
fn eta_of(time: Option<&[String]>) -> Eta {
    time.and_then(<[String]>::first)
        .map_or(Eta::NoData, |t| Eta::parse(t))
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RouteLiveRequest<'a> {
    route_ids: &'a RouteGroup,
    with_shape: bool,
}

/// `back` is missing for one-way and circular **Routes**.
#[derive(Deserialize)]
struct RouteLive {
    /// Taipei time, such as `2026-12-10T16:40:14`.
    server_time: String,
    go: Vec<RawRouteStop>,
    #[serde(default)]
    back: Vec<RawRouteStop>,
    vehicles: RawVehicles,
}

#[derive(Deserialize)]
struct RawVehicles {
    #[serde(default)]
    go: Vec<RawVehicle>,
    #[serde(default)]
    back: Vec<RawVehicle>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRouteStop {
    /// 1-based place in the **Direction**, matched by `afterIdx`.
    idx: u32,
    #[serde(rename = "stop_id")]
    stop_id: String,
    name: String,
    lon: f64,
    lat: f64,
    route_id: String,
    route_no: String,
    display_name: String,
    dest: String,
    #[serde(default)]
    time: Option<Vec<String>>,
    /// `""` when no **Vehicle** is tied to the ETA.
    #[serde(rename = "car_no", default)]
    car_no: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawVehicle {
    plate: String,
    lon: f64,
    lat: f64,
    gps_time: String,
    pos_age_s: u32,
    /// The `idx` of the last **Stop** passed; null off the route line.
    after_idx: Option<u32>,
    /// km/h.
    speed: f64,
}

impl RouteLive {
    /// `None` when `go` is empty, as the site always lists a **Route**'s
    /// **Stops**, or when `server_time` is not a time.
    fn into_route(self) -> Option<Route> {
        let site_time = SiteTime::parse(&self.server_time)?;
        let first = self.go.first()?;
        let number = first.route_no.clone();
        let name = first.display_name.clone();
        let mut directions = vec![into_direction(self.go, self.vehicles.go)];
        if !self.back.is_empty() {
            directions.push(into_direction(self.back, self.vehicles.back));
        }
        Some(Route {
            number,
            name,
            directions: directions.into_iter().flatten().collect(),
            age_s: 0,
            site_time,
        })
    }
}

/// `None` when `stops` is empty.
fn into_direction(stops: Vec<RawRouteStop>, vehicles: Vec<RawVehicle>) -> Option<Direction> {
    let first = stops.first()?;
    let route_id = RouteId(first.route_id.clone());
    let destination = first.dest.clone();
    let idxs: Vec<u32> = stops.iter().map(|s| s.idx).collect();
    let vehicles = vehicles
        .into_iter()
        .map(|v| v.into_vehicle(&idxs))
        .collect();
    Some(Direction {
        route_id,
        destination,
        stops: stops.into_iter().map(RawRouteStop::into_stop).collect(),
        vehicles,
    })
}

impl RawRouteStop {
    fn into_stop(self) -> RouteStop {
        RouteStop {
            stop_id: StopId(self.stop_id),
            name: self.name,
            position: Point {
                lon: self.lon,
                lat: self.lat,
            },
            eta: eta_of(self.time.as_deref()),
            vehicle_plate: Some(self.car_no).filter(|plate| !plate.is_empty()),
            check: Check::Unchecked,
        }
    }
}

impl RawVehicle {
    /// `idxs` holds the `idx` of each **Stop** of the **Direction**, in order.
    fn into_vehicle(self, idxs: &[u32]) -> Vehicle {
        let after_stop = self
            .after_idx
            .and_then(|after| idxs.iter().position(|idx| *idx == after))
            .and_then(|i| u32::try_from(i).ok());
        Vehicle {
            plate: self.plate,
            position: Point {
                lon: self.lon,
                lat: self.lat,
            },
            gps_time: self.gps_time,
            position_age_s: self.pos_age_s,
            after_stop,
            speed: self.speed,
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
struct Shapes {
    #[serde(default)]
    go_shape: Vec<Shape>,
    #[serde(default)]
    back_shape: Vec<Shape>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Shape {
    /// WKT, lon first: `LINESTRING(121.2 24.9,121.3 25.0)`.
    geometry: String,
    route_id: String,
    /// Where a circular **Route** turns back, as an index into the points.
    split_index: Option<usize>,
}

impl Shape {
    /// `None` when `geometry` is not a WKT line.
    fn into_lines(self) -> Option<Vec<RouteLine>> {
        let points = parse_wkt(&self.geometry)?;
        let parts = match self.split_index {
            Some(i) if 0 < i && i + 1 < points.len() => {
                vec![points[..=i].to_vec(), points[i..].to_vec()]
            }
            _ => vec![points],
        };
        let lines = parts.into_iter().map(|points| RouteLine {
            route_id: RouteId(self.route_id.clone()),
            points,
        });
        Some(lines.collect())
    }
}

/// Reads the points of a WKT `LINESTRING` or `MULTILINESTRING`.
fn parse_wkt(wkt: &str) -> Option<Vec<Point>> {
    let (_, coords) = wkt.split_once('(')?;
    coords
        .split(',')
        .map(|pair| {
            let pair = pair.trim_matches(|c: char| c == '(' || c == ')' || c.is_whitespace());
            let (lon, lat) = pair.split_once(' ')?;
            Some(Point {
                lon: lon.parse().ok()?,
                lat: lat.trim().parse().ok()?,
            })
        })
        .collect()
}

/// Stops of one name closer than this, in metres, form one **Station**. The
/// site's own Stations span under 25 m, and two of one name can stand
/// 290 m apart (復興中正路口(桃園火車站) 13209 and 275351).
const STATION_SPAN_M: f64 = 100.0;

#[derive(Deserialize)]
struct AllStops {
    items: Vec<RawListedStop>,
}

#[derive(Deserialize)]
struct RawListedStop {
    name: String,
    stop_id: String,
    lat: f64,
    lon: f64,
}

impl AllStops {
    /// Merges each **Stop** into the first **Station** of its name within
    /// [`STATION_SPAN_M`], keeping the site's order.
    fn into_stations(self) -> Vec<ListedStation> {
        let mut stations: Vec<ListedStation> = Vec::new();
        for stop in self.items {
            let at = Point {
                lat: stop.lat,
                lon: stop.lon,
            };
            let merged = stations
                .iter()
                .any(|s| s.name == stop.name && s.at.metres_to(at) < STATION_SPAN_M);
            if !merged {
                stations.push(ListedStation {
                    name: stop.name,
                    stop_id: StopId(stop.stop_id),
                    at,
                });
            }
        }
        stations
    }
}

/// One tab of the site's route list, such as 市區公車.
#[derive(Deserialize)]
struct RawRouteGroup {
    /// The `class` that `getRoutesByClass` takes.
    ordid: String,
}

#[derive(Serialize)]
struct RoutesByClassRequest<'a> {
    class: &'a str,
    /// A filter the site applies; empty lists the whole class.
    text: &'a str,
}

#[derive(Deserialize)]
struct RoutesByClass {
    routes: Vec<RawListedRoute>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawListedRoute {
    route_id: String,
    route_ids: String,
    route_no: String,
    display_name: String,
}

impl RawListedRoute {
    fn into_listed(self) -> ListedRoute {
        ListedRoute {
            route_id: RouteId(self.route_id),
            route_group: RouteGroup(self.route_ids),
            route_no: self.route_no,
            name: self.display_name,
        }
    }
}

/// The body of `getSchChange` and `ttChange`.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct RoutesRequest {
    /// Single **Direction** ids joined with commas.
    route_ids: String,
}

impl RoutesRequest {
    fn new(routes: &[RouteId]) -> Self {
        let ids: Vec<&str> = routes.iter().map(|r| r.0.as_str()).collect();
        RoutesRequest {
            route_ids: ids.join(","),
        }
    }
}

#[derive(Deserialize)]
struct SchChange {
    routes: HashMap<String, RawDayChanges>,
}

#[derive(Deserialize)]
struct RawDayChanges {
    whole_day: bool,
    items: Vec<RawSchItem>,
}

/// `CANCEL` and `ADD` carry `dep`; `EDIT` carries `dep_from` and `dep_to`.
#[derive(Deserialize)]
struct RawSchItem {
    act: String,
    /// Taipei time to the minute, such as `2026-12-10T06:30`.
    dep: Option<String>,
}

impl SchChange {
    /// `None` when a `CANCEL` has no departure time.
    fn into_changes(self) -> Option<HashMap<RouteId, DayChanges>> {
        self.routes
            .into_iter()
            .map(|(id, day)| Some((RouteId(id), day.into_changes()?)))
            .collect()
    }
}

impl RawDayChanges {
    fn into_changes(self) -> Option<DayChanges> {
        let cancelled = self
            .items
            .into_iter()
            .filter(|item| item.act == "CANCEL")
            .map(|item| SiteTime::parse(&format!("{}:00", item.dep?)))
            .collect::<Option<_>>()?;
        Some(DayChanges {
            whole_day: self.whole_day,
            cancelled,
        })
    }
}

#[derive(Deserialize)]
struct TtChange {
    enabled: bool,
    /// Keyed by date, such as `2026-12-10`.
    #[serde(default)]
    days: HashMap<String, RawTtDay>,
}

#[derive(Deserialize)]
struct RawTtDay {
    /// Whether the day's changes are complete; the site shows none until then.
    built: bool,
    #[serde(default)]
    routes: HashMap<String, Vec<RawTtItem>>,
}

#[derive(Deserialize)]
struct RawTtItem {
    /// Departure from the first **Stop**, such as `06:30`.
    t: String,
    /// `DEL` for a cancelled **Trip**, `ADD` for an added one.
    k: String,
    /// The reason in Chinese.
    r: Option<String>,
}

impl TtChange {
    /// Keeps the cancelled **Trips** that carry a reason, on days the site
    /// has built.
    fn into_reasons(self) -> HashMap<RouteId, Vec<Reason>> {
        let mut reasons: HashMap<RouteId, Vec<Reason>> = HashMap::new();
        if !self.enabled {
            return reasons;
        }
        for (date, day) in self.days.into_iter().filter(|(_, day)| day.built) {
            for (id, items) in day.routes {
                let found = items.into_iter().filter_map(|item| item.into_reason(&date));
                reasons.entry(RouteId(id)).or_default().extend(found);
            }
        }
        reasons
    }
}

impl RawTtItem {
    fn into_reason(self, date: &str) -> Option<Reason> {
        if self.k != "DEL" {
            return None;
        }
        Some(Reason {
            departure: SiteTime::parse(&format!("{date}T{}:00", self.t))?,
            text: self.r.filter(|r| !r.is_empty())?,
        })
    }
}
