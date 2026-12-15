#[cfg(test)]
mod bench;
#[cfg(test)]
mod contract;
#[cfg(test)]
pub mod fake_clock;
pub mod schedule;

use crate::domain::{
    Check,
    Clock,
    DayChanges,
    Direction,
    DirectionTimetable,
    Eta,
    FavoriteDirection,
    Leg,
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
    SiteDate,
    SiteTime,
    Station,
    StationPlace,
    StopId,
    Timetable,
    TimetableDay,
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
    Lead,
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
    hash::{
        BuildHasher,
        Hash,
        RandomState, //
    },
    ops::ControlFlow,
    sync::{
        Arc,
        LazyLock,
        Mutex,
        MutexGuard,
        PoisonError, //
        atomic::{
            AtomicBool,
            Ordering::SeqCst, //
        },
    },
    time::Duration, //
};

/// The website's home page, which sets `csrftoken`.
pub const HOME: &str = "https://ebus.tycg.gov.tw/ibusWeb/";

/// The site's own pages wait this long.
const TIMEOUT: Duration = Duration::from_secs(10);

/// Measured: the site closed an idle connection after 9.9 s.
const SITE_CLOSES_IDLE_AFTER: Duration = Duration::from_secs(9);

/// Covers the time an answer and the next request take to arrive.
pub const IDLE_MARGIN: Duration = Duration::from_secs(5);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[cfg_attr(test, derive(strum::EnumIter))]
pub enum Error {
    #[error("沒有網路連線")]
    Offline,
    #[error("公車網站暫時沒有回應")]
    Unavailable,
    #[error("{}", Error::Unavailable)]
    Refused,
    #[error("{}", Error::Unavailable)]
    Busy,
    #[error("公車網站改版了，這個 app 需要更新")]
    FormatChanged,
    #[error("公車網站的時刻表還沒有今天的資料")]
    DayNotInWeek,
}

const LIVE: Duration = Duration::from_secs(20);

pub struct Client {
    http: reqwest::Client,
    jar: Arc<Jar>,
    /// The page that sets `csrftoken`, also sent as the `Referer`.
    home: Url,
    schedule: Schedule,
    live: Mutex<HashMap<String, Cached>>,
    asking: Flights<String, serde_json::Value>,
    session: Flights<(), ()>,
}

struct Answer<T> {
    value: T,
    age_s: u32,
}

struct Flight<T> {
    lead: Lead,
    sending: AtomicBool,
    done: tokio::sync::OnceCell<Result<T, Error>>,
}

impl<T> Flight<T> {
    fn new(purpose: Purpose) -> Arc<Self> {
        Arc::new(Flight {
            lead: Lead::new(purpose),
            sending: AtomicBool::new(false),
            done: tokio::sync::OnceCell::new(),
        })
    }
}

struct Flights<K, T> {
    seated: Mutex<HashMap<K, Seated<T>>>,
}

struct Seated<T> {
    flight: Arc<Flight<T>>,
    askers: usize,
}

impl<K, T> Default for Flights<K, T> {
    fn default() -> Self {
        Flights {
            seated: Mutex::default(),
        }
    }
}

impl<K: Eq + Hash + Clone, T> Flights<K, T> {
    fn board<R>(
        &self,
        key: K,
        lead: &Lead,
        landed: impl FnOnce() -> Option<R>,
    ) -> ControlFlow<R, Seat<'_, K, T>> {
        let mut seated = self.lock();
        if let Some(found) = landed() {
            return ControlFlow::Break(found);
        }
        let purpose = lead.purpose();
        let joined = seated.contains_key(&key);
        let taken = seated
            .entry(key.clone())
            .and_modify(|taken| {
                taken.flight.lead.raise(purpose);
                taken.askers += 1;
            })
            .or_insert_with(|| Seated {
                flight: Flight::new(purpose),
                askers: 1,
            });
        ControlFlow::Continue(Seat {
            flights: self,
            key,
            flight: Arc::clone(&taken.flight),
            joined,
        })
    }

    fn raise(&self, purpose: Purpose) {
        for taken in self.lock().values() {
            taken.flight.lead.raise(purpose);
        }
    }
}

impl<K: Eq + Hash, T> Flights<K, T> {
    fn lock(&self) -> MutexGuard<'_, HashMap<K, Seated<T>>> {
        self.seated.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

struct Seat<'a, K: Eq + Hash, T> {
    flights: &'a Flights<K, T>,
    key: K,
    flight: Arc<Flight<T>>,
    joined: bool,
}

impl<K: Eq + Hash, T> Drop for Seat<'_, K, T> {
    fn drop(&mut self) {
        let mut seated = self.flights.lock();
        let Some(taken) = seated
            .get_mut(&self.key)
            .filter(|taken| Arc::ptr_eq(&taken.flight, &self.flight))
        else {
            return;
        };
        taken.askers -= 1;
        if taken.askers == 0 || self.flight.done.initialized() {
            seated.remove(&self.key);
        }
    }
}

struct Asked {
    value: serde_json::Value,
    age_s: u32,
}

struct Cached {
    at: Duration,
    body: serde_json::Value,
}

impl Client {
    pub fn new(home: Url, clock: Arc<dyn Timer>) -> Result<Self, reqwest::Error> {
        const { assert!(SITE_CLOSES_IDLE_AFTER.as_secs() > IDLE_MARGIN.as_secs()) };
        let jar = Arc::new(Jar::default());
        let http = https_client()?
            .cookie_provider(Arc::clone(&jar))
            .timeout(TIMEOUT)
            .pool_idle_timeout(SITE_CLOSES_IDLE_AFTER.saturating_sub(IDLE_MARGIN))
            .build()?;
        Ok(Client {
            http,
            jar,
            home,
            schedule: Schedule::new(clock),
            live: Mutex::default(),
            asking: Flights::default(),
            session: Flights::default(),
        })
    }

    /// Any `stop_id` of the **Station** returns all of it.
    pub async fn stop_arrivals(
        &self,
        stop_id: &StopId,
        purpose: Purpose,
    ) -> Result<Station, Error> {
        let body = StopArrivalsRequest {
            stop_id,
            spot: true,
        };
        let raw: Answer<StopArrivals> = self.ask_once(purpose, "api/stopArrivals", &body).await?;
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

    pub const SCH_CHANGE_MAX_DIRECTIONS: usize = 12;

    /// The site leaves out a **Direction** that has no changes.
    pub async fn sch_change(
        &self,
        routes: &[RouteId],
    ) -> Result<HashMap<RouteId, DayChanges>, Error> {
        let body = RoutesRequest::new(routes);
        let raw: SchChange = self
            .post(
                &Lead::new(Purpose::TripChange),
                "ibus_gis/getSchChange",
                &body,
            )
            .await?;
        raw.into_changes().ok_or_else(|| {
            tracing::warn!("getSchChange: a cancelled Trip has no departure time");
            Error::FormatChanged
        })
    }

    /// The site answers 400 to a `ttChange` for more **Directions**.
    pub const TT_CHANGE_MAX_DIRECTIONS: usize = 2;

    pub async fn tt_change(
        &self,
        routes: &[RouteId],
    ) -> Result<HashMap<RouteId, Vec<Reason>>, Error> {
        let body = RoutesRequest::new(routes);
        let raw: TtChange = self
            .post(&Lead::new(Purpose::TripChange), "api/ttChange", &body)
            .await?;
        Ok(raw.into_reasons())
    }

    pub async fn fav_times(
        &self,
        directions: &[&FavoriteDirection],
        purpose: Purpose,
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
                .ask_once::<FavTimes>(purpose, "api/favTimes", &body)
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

    pub async fn nearby(&self, at: Point, radius: u32, purpose: Purpose) -> Result<Nearby, Error> {
        let body = NearbyRequest {
            lat: at.lat,
            lon: at.lon,
            range: radius,
        };
        let raw: Answer<NearbyResponse> = self.ask_once(purpose, "api/nearby", &body).await?;
        Ok(Nearby {
            radius_m: radius,
            widened_from_m: None,
            stations: raw
                .value
                .spots
                .into_iter()
                .map(RawSpot::into_station)
                .collect(),
            age_s: raw.age_s,
        })
    }

    pub async fn route_live(&self, group: &RouteGroup, purpose: Purpose) -> Result<Route, Error> {
        let body = RouteLiveRequest {
            route_ids: group,
            with_shape: false,
        };
        let raw: Answer<RouteLive> = self.ask_once(purpose, ROUTE_LIVE, &body).await?;
        let mut route = raw.value.into_route().ok_or_else(|| {
            tracing::warn!("routeLive: no Stops or no server_time for {}", group.0);
            Error::FormatChanged
        })?;
        route.age_s = raw.age_s;
        Ok(route)
    }

    pub async fn route_line(&self, group: &RouteGroup) -> Result<Vec<RouteLine>, Error> {
        let body = RouteLiveRequest {
            route_ids: group,
            with_shape: true,
        };
        let raw: Answer<Shapes> = self.ask_once(Purpose::Tap, ROUTE_LIVE, &body).await?;
        let lines: Option<Vec<Vec<RouteLine>>> = raw
            .value
            .go_shape
            .into_iter()
            .chain(raw.value.back_shape)
            .map(Shape::into_lines)
            .collect();
        lines
            .map(|l| l.into_iter().flatten().collect())
            .ok_or_else(|| {
                tracing::warn!("routeLive: a shape of {} is not WKT", group.0);
                Error::FormatChanged
            })
    }

    /// One request covers every **Direction** for today and the next 6 days.
    pub async fn timetable(&self, group: &RouteGroup, date: &SiteDate) -> Result<Timetable, Error> {
        let body = RoutesRequest {
            route_ids: group.0.clone(),
        };
        let raw: WeekTimetable = self
            .post(
                &Lead::new(Purpose::Refresh),
                "ibus_gis/getRouteWeekTimeTable",
                &body,
            )
            .await?;
        raw.into_timetable(date).inspect_err(|err| {
            if *err == Error::FormatChanged {
                tracing::warn!(
                    "getRouteWeekTimeTable: a departure of {} is not HH:MM",
                    group.0
                );
            }
        })
    }

    pub async fn all_stations(&self) -> Result<Vec<ListedStation>, Error> {
        let raw: AllStops = self.get(Purpose::Refresh, "ibus_gis/getAllStops").await?;
        Ok(raw.into_stations())
    }

    pub async fn all_routes(&self, purpose: Purpose) -> Result<Vec<ListedRoute>, Error> {
        let groups: Vec<RawRouteGroup> = self.get(purpose, "ibus_gis/getRouteGroup").await?;
        let mut routes: Vec<ListedRoute> = Vec::new();
        let mut seen = HashSet::new();
        for group in groups {
            let body = RoutesByClassRequest {
                class: &group.ordid,
                text: "",
            };
            let raw: Answer<RoutesByClass> = self
                .ask_once(purpose, "ibus_gis/getRoutesByClass", &body)
                .await?;
            for route in raw.value.routes {
                if seen.insert(route.route_ids.clone()) {
                    routes.push(route.into_listed());
                }
            }
        }
        Ok(routes)
    }

    async fn ask_once<T: DeserializeOwned>(
        &self,
        purpose: Purpose,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<Answer<T>, Error> {
        let key = request_key(endpoint, body);
        let asker = Lead::new(purpose);
        let seat = match self.asking.board(key.clone(), &asker, || self.kept(&key)) {
            ControlFlow::Break(Asked { value, age_s }) => {
                let value = decode(endpoint, value)?;
                return Ok(Answer { value, age_s });
            }
            ControlFlow::Continue(seat) => seat,
        };
        if seat.joined {
            self.session.raise(purpose);
        }
        let send = || self.post(&seat.flight.lead, endpoint, body);
        let value = seat.flight.done.get_or_init(send).await.clone()?;
        let decoded = decode(endpoint, value.clone())?;
        self.keep(key, value);
        Ok(Answer {
            value: decoded,
            age_s: 0,
        })
    }

    fn kept(&self, key: &str) -> Option<Asked> {
        let now = self.schedule.now();
        let live = self.live.lock().unwrap_or_else(PoisonError::into_inner);
        let kept = live.get(key).filter(|k| now < k.at + LIVE)?;
        let age = now.saturating_sub(kept.at).as_secs();
        Some(Asked {
            value: kept.body.clone(),
            age_s: u32::try_from(age).unwrap_or(u32::MAX),
        })
    }

    fn keep(&self, key: String, body: serde_json::Value) {
        let at = self.schedule.now();
        let mut live = self.live.lock().unwrap_or_else(PoisonError::into_inner);
        live.retain(|_, k| at < k.at + LIVE);
        live.insert(key, Cached { at, body });
    }

    /// The site answers 400 or 403 once the session has expired.
    async fn post<T: DeserializeOwned>(
        &self,
        lead: &Lead,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<T, Error> {
        self.open_session(lead).await?;
        let token = self.csrf_token();
        let mut response = self
            .send_post(lead, endpoint, body, token.as_deref())
            .await?;
        if matches!(
            response.status(),
            StatusCode::BAD_REQUEST | StatusCode::FORBIDDEN
        ) {
            self.renew_session(lead, token.as_deref()).await?;
            let token = self.csrf_token();
            response = self
                .send_post(lead, endpoint, body, token.as_deref())
                .await?;
        }
        read_body(endpoint, response).await
    }

    /// GET endpoints need no session.
    async fn get<T: DeserializeOwned>(&self, purpose: Purpose, endpoint: &str) -> Result<T, Error> {
        self.schedule.slot(&Lead::new(purpose)).await?;
        tracing::debug!("{purpose:?} GET {endpoint}");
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
        lead: &Lead,
        endpoint: &str,
        body: &impl Serialize,
        token: Option<&str>,
    ) -> Result<reqwest::Response, Error> {
        self.schedule.slot(lead).await?;
        tracing::debug!(
            "{:?} POST {endpoint} {}",
            lead.purpose(),
            request_label(endpoint, body)
        );
        self.http
            .post(format!("{}{endpoint}/", self.home))
            .header("X-CSRFToken", token.unwrap_or_default())
            .header(reqwest::header::REFERER, self.home.as_str())
            .header(reqwest::header::ACCEPT, "application/json")
            .json(body)
            .send()
            .await
            .map_err(|err| transport_error(&err))
    }

    async fn open_session(&self, lead: &Lead) -> Result<(), Error> {
        if self.csrf_token().is_some() {
            return Ok(());
        }
        self.renew_session(lead, None).await
    }

    async fn renew_session(&self, lead: &Lead, expired: Option<&str>) -> Result<(), Error> {
        loop {
            let renewed = || (!self.has_token(expired)).then_some(());
            let seat = match self.session.board((), lead, renewed) {
                ControlFlow::Break(()) => return Ok(()),
                ControlFlow::Continue(seat) => seat,
            };
            let reload = &seat.flight;
            if !lead.purpose().waits()
                && reload.lead.purpose().waits()
                && !reload.sending.load(SeqCst)
            {
                return Err(Error::Busy);
            }
            let run = || self.lead_session_load(reload, expired);
            let loaded = *reload.done.get_or_init(run).await;
            if !(lead.purpose().waits() && matches!(loaded, Err(Error::Busy))) {
                return loaded;
            }
        }
    }

    async fn lead_session_load(
        &self,
        load: &Flight<()>,
        expired: Option<&str>,
    ) -> Result<(), Error> {
        let still_expired = || self.has_token(expired);
        self.schedule.slot_while(&load.lead, still_expired).await?;
        load.sending.store(true, SeqCst);
        self.load_session(load.lead.purpose(), expired).await
    }

    async fn load_session(&self, purpose: Purpose, expired: Option<&str>) -> Result<(), Error> {
        if !self.has_token(expired) {
            return Ok(());
        }
        tracing::debug!("{purpose:?} GET session");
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

    fn has_token(&self, token: Option<&str>) -> bool {
        self.csrf_token().as_deref() == token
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

pub fn https_client() -> Result<reqwest::ClientBuilder, reqwest::Error> {
    let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS
        .iter()
        .map(|cert| reqwest::Certificate::from_der(cert))
        .collect::<reqwest::Result<Vec<_>>>()?;
    Ok(reqwest::Client::builder().tls_certs_only(roots))
}

fn request_key(endpoint: &str, body: &impl Serialize) -> String {
    format!(
        "{endpoint} {}",
        serde_json::to_string(body).unwrap_or_default()
    )
}

const ROUTE_LIVE: &str = "api/routeLive";
const REQUEST_TAG_LEN: usize = 8;
const HASH_HEX_DIGITS: usize = 2 * size_of::<u64>();

static REQUEST_TAG_SEED: LazyLock<RandomState> = LazyLock::new(RandomState::new);

/// A `routeLive` body holds only route ids and `withShape`; other bodies can
/// hold the rider's position or Favorites.
fn request_label(endpoint: &str, body: &impl Serialize) -> String {
    if endpoint == ROUTE_LIVE {
        return serde_json::to_string(body).unwrap_or_default();
    }
    let hash = REQUEST_TAG_SEED.hash_one(request_key(endpoint, body));
    let mut tag = format!("{hash:0HASH_HEX_DIGITS$x}");
    tag.truncate(REQUEST_TAG_LEN);
    format!("#{tag}")
}

fn transport_error(err: &reqwest::Error) -> Error {
    tracing::debug!("request failed: {err}");
    if err.is_connect() {
        Error::Offline
    } else {
        Error::Unavailable
    }
}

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

/// A string `error` field in a 200 body is the site refusing.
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
    /// Names the destination of a `segment`; `dest` is the far end of both.
    #[serde(default)]
    headsign: Option<String>,
    /// Absent unless the **Route** is out-and-back.
    #[serde(default)]
    segment: Option<u8>,
    /// `[zh, en]`, such as `["5分", "5 min"]`.
    #[serde(default)]
    time: Option<Vec<String>>,
}

impl StopArrivals {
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

struct StopPlace {
    stop_id: StopId,
    pole: PoleId,
}

impl RawRoute {
    fn into_row(self, place: &StopPlace) -> Row {
        let leg = self.segment.and_then(leg_of);
        let headsign = self.headsign.filter(|h| leg.is_some() && !h.is_empty());
        Row {
            eta: eta_of(self.time.as_deref()),
            route_id: RouteId(self.route_id),
            leg,
            route_group: RouteGroup(self.route_ids),
            route_no: self.route_no,
            destination: headsign.unwrap_or(self.dest),
            stop_id: place.stop_id.clone(),
            pole: place.pole.clone(),
            trip_changes_known: true,
        }
    }
}

const FAV_TIMES_MAX_ITEMS: usize = 50;
const FAV_TIMES_MAX_ROUTES: usize = 20;

/// Batches as the site's own page does.
fn fav_batches<'a>(directions: &'a [&'a FavoriteDirection]) -> Vec<&'a [&'a FavoriteDirection]> {
    let mut batches = Vec::new();
    let mut start = 0;
    let mut routes: HashSet<&RouteId> = HashSet::new();
    for (i, direction) in directions.iter().enumerate() {
        let new_route = !routes.contains(&direction.route_id);
        if i - start == FAV_TIMES_MAX_ITEMS || (new_route && routes.len() == FAV_TIMES_MAX_ROUTES) {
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

pub struct FavoriteEtas {
    pub etas: Vec<Option<Eta>>,
    pub site_time: Option<SiteTime>,
    pub age_s: u32,
}

/// One item per request item, in request order.
#[derive(Deserialize)]
struct FavTimes {
    /// Absent from every recorded answer; the site's own page reads it.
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
    nearest: Option<RawNearest>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawNearest {
    route_no: String,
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
            distance_m: self.distance_m,
            next: self.nearest.map(|n| NextBus {
                eta: eta_of(n.time.as_deref()),
                route_no: n.route_no,
            }),
        }
    }
}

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

/// `back` is missing for one-way, circular and out-and-back **Routes**.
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

#[derive(Clone, Deserialize)]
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
    /// True from the **Stop** where an out-and-back **Route** turns back.
    #[serde(default)]
    is_return: Option<bool>,
    /// The destination of this **Stop**'s half of an out-and-back **Route**.
    #[serde(default)]
    headsign: Option<String>,
    /// False when the way back starts after the turning **Stop**.
    #[serde(default)]
    back_stop_shared: Option<bool>,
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
    /// 1 or 2: the half of an out-and-back **Route** the **Vehicle** drives.
    #[serde(default)]
    segment: Option<u8>,
    /// 1 for a low floor or a lift, 0 for neither, null when not known.
    #[serde(default)]
    accessibility: serde_json::Value,
}

impl RouteLive {
    fn into_route(self) -> Option<Route> {
        let site_time = SiteTime::parse(&self.server_time)?;
        let first = self.go.first()?;
        let number = first.route_no.clone();
        let name = first.display_name.clone();
        let directions = if self.back.is_empty() {
            one_list_directions(self.go, self.vehicles.go)
        } else {
            let go = into_direction(self.go, self.vehicles.go);
            let back = into_direction(self.back, self.vehicles.back);
            go.into_iter().chain(back).collect()
        };
        Some(Route {
            number,
            name,
            directions,
            age_s: 0,
            site_time,
        })
    }
}

const ACCESSIBLE: i32 = 1;
const OUT_SEGMENT: u8 = 1;
const BACK_SEGMENT: u8 = 2;

fn leg_of(segment: u8) -> Option<Leg> {
    match segment {
        OUT_SEGMENT => Some(Leg::Out),
        BACK_SEGMENT => Some(Leg::Back),
        _ => None,
    }
}

fn into_direction(stops: Vec<RawRouteStop>, vehicles: Vec<RawVehicle>) -> Option<Direction> {
    let first = stops.first()?;
    let route_id = RouteId(first.route_id.clone());
    let destination = first.dest.clone();
    let idxs: Vec<u32> = stops.iter().map(|s| s.idx).collect();
    let stops: Vec<RouteStop> = stops.into_iter().map(RawRouteStop::into_stop).collect();
    let vehicles = vehicles
        .into_iter()
        .map(|v| v.into_vehicle(&idxs, &stops))
        .collect();
    Some(Direction {
        route_id,
        leg: None,
        destination,
        stops,
        vehicles,
    })
}

fn half_of(
    stops: Vec<RawRouteStop>,
    vehicles: Vec<RawVehicle>,
    leg: Leg,
    destination: String,
) -> Option<Direction> {
    let mut direction = into_direction(stops, vehicles)?;
    direction.leg = Some(leg);
    direction.destination = destination;
    Some(direction)
}

/// The site sends an out-and-back **Route** as one `go` list, like a circular one.
fn one_list_directions(stops: Vec<RawRouteStop>, vehicles: Vec<RawVehicle>) -> Vec<Direction> {
    let Some(turn) = turning_stop(&stops) else {
        return into_direction(stops, vehicles).into_iter().collect();
    };
    let back_from = turn + usize::from(stops[turn].back_stop_shared == Some(false));
    let out_to = headsign_or(&stops[0], &stops[turn].name);
    let back_to = headsign_or(&stops[turn], &stops[0].name);
    let halves = Halves {
        out: stops[..=turn].to_vec(),
        back: stops[back_from..].to_vec(),
    };
    let buses = vehicles_by_half(vehicles, stops[turn].idx, &halves);
    let out = half_of(halves.out, buses.out, Leg::Out, out_to);
    let back = half_of(halves.back, buses.back, Leg::Back, back_to);
    out.into_iter().chain(back).collect()
}

struct Halves<T> {
    out: T,
    back: T,
}

fn vehicles_by_half(
    vehicles: Vec<RawVehicle>,
    turn_idx: u32,
    stops: &Halves<Vec<RawRouteStop>>,
) -> Halves<Vec<RawVehicle>> {
    let (back, out): (Vec<_>, Vec<_>) = vehicles
        .into_iter()
        .partition(|v| v.leg(turn_idx) == Leg::Back);
    Halves {
        out: out.into_iter().map(|v| v.kept_on(&stops.out)).collect(),
        back: back.into_iter().map(|v| v.kept_on(&stops.back)).collect(),
    }
}

fn turning_stop(stops: &[RawRouteStop]) -> Option<usize> {
    let turn = stops.iter().position(|s| s.is_return == Some(true))?;
    (turn > 0 && turn + 1 < stops.len()).then_some(turn)
}

fn headsign_or(stop: &RawRouteStop, name: &str) -> String {
    stop.headsign
        .clone()
        .filter(|h| !h.is_empty())
        .unwrap_or_else(|| name.to_owned())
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
    fn leg(&self, turn_idx: u32) -> Leg {
        match self.segment.and_then(leg_of) {
            Some(leg) => leg,
            None if self.after_idx.is_some_and(|after| after > turn_idx) => Leg::Back,
            None => Leg::Out,
        }
    }

    /// `afterIdx` can lag a turn, still naming a **Stop** of the other half.
    fn kept_on(mut self, stops: &[RawRouteStop]) -> Self {
        let idxs = stops.iter().map(|s| s.idx);
        if let (Some(low), Some(high)) = (idxs.clone().min(), idxs.max()) {
            self.after_idx = self.after_idx.map(|after| after.clamp(low, high));
        }
        self
    }

    fn into_vehicle(self, idxs: &[u32], stops: &[RouteStop]) -> Vehicle {
        let position = Point {
            lon: self.lon,
            lat: self.lat,
        };
        let after_stop = self
            .after_idx
            .and_then(|after| idxs.iter().position(|idx| *idx == after))
            .map(|after| self.passed_stop(after, position, stops))
            .and_then(|i| u32::try_from(i).ok());
        Vehicle {
            plate: self.plate,
            position,
            gps_time: self.gps_time,
            position_age_s: self.pos_age_s,
            after_stop,
            speed_kmh: self.speed,
            accessible: self.accessibility == ACCESSIBLE,
        }
    }

    /// `afterIdx` can lag the same record's GPS position by several **Stops**.
    fn passed_stop(&self, after: usize, at: Point, stops: &[RouteStop]) -> usize {
        if self.pos_age_s > MAX_POSITION_AGE_S {
            return after;
        }
        let ahead = nearest_stop_ahead(after, at, stops);
        if stops[ahead].position.metres_to(at) > NEAR_STOP_M {
            return after;
        }
        after.max(ahead.saturating_sub(1))
    }
}

const MAX_POSITION_AGE_S: u32 = 120;
const NEAR_STOP_M: f64 = 500.0;

fn nearest_stop_ahead(after: usize, at: Point, stops: &[RouteStop]) -> usize {
    let metres = |i: usize| stops[i].position.metres_to(at);
    (after..stops.len() - 1)
        .find(|&i| metres(i + 1) >= metres(i))
        .unwrap_or(stops.len() - 1)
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
    /// Where an out-and-back **Route** turns back, as an index into the points.
    split_index: Option<usize>,
}

impl Shape {
    fn into_lines(self) -> Option<Vec<RouteLine>> {
        let points = parse_wkt(&self.geometry)?;
        let line = |leg, points: &[Point]| RouteLine {
            route_id: RouteId(self.route_id.clone()),
            leg,
            points: points.to_vec(),
        };
        let lines = match self.split_index {
            Some(i) if 0 < i && i + 1 < points.len() => vec![
                line(Some(Leg::Out), &points[..=i]),
                line(Some(Leg::Back), &points[i..]),
            ],
            _ => vec![line(None, &points)],
        };
        Some(lines)
    }
}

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

/// The site's Stations span under 25 m; same-name ones can stand 290 m apart.
const SAME_STATION_MAX_SPAN_M: f64 = 100.0;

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
    fn into_stations(self) -> Vec<ListedStation> {
        let mut stations: Vec<ListedStation> = Vec::new();
        for stop in self.items {
            let at = Point {
                lat: stop.lat,
                lon: stop.lon,
            };
            let merged = stations
                .iter()
                .any(|s| s.name == stop.name && s.at.metres_to(at) < SAME_STATION_MAX_SPAN_M);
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

const TIMETABLE_DAYS_SHOWN: usize = 2;

#[derive(Deserialize)]
struct WeekTimetable {
    routes: Vec<RawWeekRoute>,
}

#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawWeekRoute {
    #[serde(rename = "RouteID")]
    route_id: String,
    days: Vec<RawWeekDay>,
}

/// Departures from the first **Stop**, such as `05:25`, sorted.
#[derive(Deserialize)]
#[serde(rename_all = "PascalCase")]
struct RawWeekDay {
    /// Such as `2026-12-12`.
    date: String,
    /// 1 is Monday, 7 is Sunday.
    weekday: u8,
    departures: Vec<String>,
}

impl WeekTimetable {
    fn into_timetable(self, date: &SiteDate) -> Result<Timetable, Error> {
        let directions = self
            .routes
            .into_iter()
            .map(|r| r.into_direction(date))
            .collect::<Result<_, _>>()?;
        Ok(Timetable { directions })
    }
}

impl RawWeekRoute {
    fn into_direction(self, date: &SiteDate) -> Result<DirectionTimetable, Error> {
        let days: Vec<_> = self
            .days
            .into_iter()
            .skip_while(|d| !date.is(&d.date))
            .take(TIMETABLE_DAYS_SHOWN)
            .collect();
        if days.is_empty() {
            return Err(Error::DayNotInWeek);
        }
        let days = days
            .into_iter()
            .map(RawWeekDay::into_day)
            .collect::<Option<_>>()
            .ok_or(Error::FormatChanged)?;
        Ok(DirectionTimetable {
            route_id: RouteId(self.route_id),
            days,
        })
    }
}

impl RawWeekDay {
    fn into_day(self) -> Option<TimetableDay> {
        let departures = self
            .departures
            .iter()
            .map(|d| Clock::parse(d))
            .collect::<Option<_>>()?;
        Some(TimetableDay {
            weekday: self.weekday,
            departures,
        })
    }
}
