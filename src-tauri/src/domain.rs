use serde::{
    Deserialize,
    Serialize, //
};
use std::collections::BTreeSet;
use ts_rs::TS;

#[derive(Debug, Clone, Copy, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Priority {
    Tap,
    Poll,
}

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct StopId(pub String);

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct PoleId(pub String);

#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteId(pub String);

#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteGroup(pub String);

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Leg {
    Out,
    Back,
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct DirectionKey {
    pub route_id: RouteId,
    #[serde(default)]
    #[ts(optional)]
    pub leg: Option<Leg>,
}

impl DirectionKey {
    pub fn names(&self, route_id: &RouteId, leg: Option<Leg>) -> bool {
        &self.route_id == route_id && self.leg == leg
    }
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteLine {
    pub route_id: RouteId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leg: Option<Leg>,
    pub points: Vec<Point>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Route {
    pub number: String,
    pub name: String,
    pub directions: Vec<Direction>,
    pub age_s: u32,
    #[serde(skip)]
    #[ts(skip)]
    pub site_time: SiteTime,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Direction {
    pub route_id: RouteId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leg: Option<Leg>,
    pub destination: String,
    pub stops: Vec<RouteStop>,
    pub vehicles: Vec<Vehicle>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteStop {
    pub stop_id: StopId,
    pub name: String,
    pub position: Point,
    pub eta: Eta,
    pub vehicle_plate: Option<String>,
    pub check: Check,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Check {
    Unchecked,
    NoVehicle,
    Backed {
        slip: Option<Slip>,
        #[serde(rename = "stalledMinutes")]
        stalled_minutes: Option<u32>,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Slip {
    pub times: u32,
    pub minutes: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Evidence {
    pub check: Check,
    pub vehicle: Option<BackingVehicle>,
    pub history: Vec<EtaRead>,
    pub age_s: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct BackingVehicle {
    pub plate: String,
    pub position: Point,
    pub position_age_s: u32,
    pub speed_kmh: f64,
    pub accessible: bool,
    pub passed: Option<PassedStop>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct PassedStop {
    pub name: String,
    pub stops_away: u32,
}

#[derive(Debug, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct EtaRead {
    pub hour: u32,
    pub minute: u32,
    pub eta: Eta,
}

impl EtaRead {
    pub fn new(at: SiteTime, eta: Eta) -> Self {
        let clock = Clock::of(at);
        EtaRead {
            hour: clock.hour,
            minute: clock.minute,
            eta,
        }
    }
}

pub const SECONDS_PER_MINUTE: i64 = 60;
const MINUTES_PER_HOUR: i64 = 60;
const HOURS_PER_DAY: i64 = 24;
const MINUTES_PER_DAY: i64 = MINUTES_PER_HOUR * HOURS_PER_DAY;
const SECONDS_PER_HOUR: i64 = SECONDS_PER_MINUTE * MINUTES_PER_HOUR;
const SECONDS_PER_DAY: i64 = SECONDS_PER_HOUR * HOURS_PER_DAY;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Clock {
    pub hour: u32,
    pub minute: u32,
}

impl Clock {
    pub fn parse(text: &str) -> Option<Self> {
        let (hour, minute) = text.split_once(':')?;
        if !(1..=2).contains(&hour.len()) || minute.len() != 2 {
            return None;
        }
        let hour: u32 = hour
            .parse()
            .ok()
            .filter(|h| i64::from(*h) < HOURS_PER_DAY)?;
        let minute: u32 = minute
            .parse()
            .ok()
            .filter(|m| i64::from(*m) < MINUTES_PER_HOUR)?;
        Some(Clock { hour, minute })
    }

    pub fn of(at: SiteTime) -> Self {
        let minute_of_day = at.minutes().rem_euclid(MINUTES_PER_DAY);
        Clock {
            hour: u32::try_from(minute_of_day / MINUTES_PER_HOUR).unwrap_or_default(),
            minute: u32::try_from(minute_of_day % MINUTES_PER_HOUR).unwrap_or_default(),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct SiteTime(i64);

impl SiteTime {
    pub fn parse(text: &str) -> Option<Self> {
        let (date, time) = text.split_once('T')?;
        let [year, month, day] = numbers(date, '-')?;
        let [hour, minute, second] = numbers(time, ':')?;
        let days = days_from_civil(year, month, day);
        Some(SiteTime(
            days * SECONDS_PER_DAY + hour * SECONDS_PER_HOUR + minute * SECONDS_PER_MINUTE + second,
        ))
    }

    pub fn minutes(self) -> i64 {
        self.0.div_euclid(SECONDS_PER_MINUTE)
    }

    pub fn since(self, earlier: SiteTime) -> i64 {
        self.0 - earlier.0
    }

    pub fn minus(self, seconds: u32) -> SiteTime {
        SiteTime(self.0 - i64::from(seconds))
    }

    pub fn day(self) -> i64 {
        self.0.div_euclid(SECONDS_PER_DAY)
    }

    pub fn on_same_day(self, clock: Clock) -> SiteTime {
        let seconds =
            i64::from(clock.hour) * SECONDS_PER_HOUR + i64::from(clock.minute) * SECONDS_PER_MINUTE;
        SiteTime(self.day() * SECONDS_PER_DAY + seconds)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(try_from = "String")]
pub struct SiteDate(String);

#[derive(Debug, thiserror::Error)]
#[error("not a YYYY-MM-DD date: {0}")]
pub struct NotADate(String);

const SITE_DATE_LEN: usize = "2026-12-12".len();
const MONTHS: std::ops::RangeInclusive<i64> = 1..=12;
const DAYS_OF_MONTH: std::ops::RangeInclusive<i64> = 1..=31;

impl TryFrom<String> for SiteDate {
    type Error = NotADate;

    fn try_from(text: String) -> Result<Self, NotADate> {
        let valid = text.len() == SITE_DATE_LEN
            && numbers(&text, '-')
                .is_some_and(|[_, m, d]| MONTHS.contains(&m) && DAYS_OF_MONTH.contains(&d));
        if valid {
            Ok(SiteDate(text))
        } else {
            Err(NotADate(text))
        }
    }
}

impl SiteDate {
    pub fn is(&self, text: &str) -> bool {
        self.0 == text
    }
}

const DATE_OR_TIME_PARTS: usize = 3;

fn numbers(text: &str, sep: char) -> Option<[i64; DATE_OR_TIME_PARTS]> {
    let mut parts = text.split(sep).map(|n| n.parse().ok());
    let found = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(found)
}

const FEBRUARY: i64 = 2;
const MONTHS_PER_YEAR: i64 = 12;
const MARCH: i64 = 3;
const DAYS_PER_FIVE_MONTHS_FROM_MARCH: i64 = 153;
const FIVE_MONTHS: i64 = 5;
const DAYS_PER_YEAR: i64 = 365;
const YEARS_PER_LEAP: i64 = 4;
const YEARS_PER_CENTURY: i64 = 100;
const YEARS_PER_ERA: i64 = 400;
const DAYS_PER_ERA: i64 = 146_097;
const DAYS_FROM_MARCH_OF_YEAR_0_TO_EPOCH: i64 = 719_468;

fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= FEBRUARY { year - 1 } else { year };
    let era = year.div_euclid(YEARS_PER_ERA);
    let year_of_era = year - era * YEARS_PER_ERA;
    let months_since_march = (month - MARCH + MONTHS_PER_YEAR) % MONTHS_PER_YEAR;
    let day_of_year =
        (DAYS_PER_FIVE_MONTHS_FROM_MARCH * months_since_march + 2) / FIVE_MONTHS + day - 1;
    let day_of_era = year_of_era * DAYS_PER_YEAR + year_of_era / YEARS_PER_LEAP
        - year_of_era / YEARS_PER_CENTURY
        + day_of_year;
    era * DAYS_PER_ERA + day_of_era - DAYS_FROM_MARCH_OF_YEAR_0_TO_EPOCH
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Vehicle {
    pub plate: String,
    pub position: Point,
    pub gps_time: String,
    pub position_age_s: u32,
    pub after_stop: Option<u32>,
    pub speed_kmh: f64,
    pub accessible: bool,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Station {
    stop_id: StopId,
    name: String,
    position: Point,
    poles: Vec<Pole>,
    rows: Vec<Row>,
    pub age_s: u32,
    #[serde(skip)]
    #[ts(skip)]
    pub site_time: SiteTime,
}

pub struct StationPlace {
    pub stop_id: StopId,
    pub name: String,
    pub position: Point,
}

impl Station {
    pub fn new(
        place: StationPlace,
        mut poles: Vec<Pole>,
        mut rows: Vec<Row>,
        site_time: SiteTime,
    ) -> Self {
        rows.sort_by_key(|row| (row.eta == Eta::NoData, row.eta.order()));
        let mut seen = BTreeSet::new();
        rows.retain(|row| seen.insert((row.route_id.0.clone(), row.leg)));
        rows.sort_by_key(|row| row.eta.order());
        if poles.len() > 1 {
            for (letter, pole) in ('A'..='Z').zip(&mut poles) {
                pole.letter = Some(letter);
            }
        }
        Station {
            stop_id: place.stop_id,
            name: place.name,
            position: place.position,
            poles,
            rows,
            age_s: 0,
            site_time,
        }
    }

    pub fn rows(&self) -> &[Row] {
        &self.rows
    }

    pub fn edit_rows(&mut self, edit: impl FnMut(&mut Row)) {
        self.rows.iter_mut().for_each(edit);
        self.rows.sort_by_key(|row| row.eta.order());
    }

    pub fn favorite(
        &self,
        group: &RouteGroup,
        direction: &DirectionKey,
    ) -> Option<StationFavorite> {
        let row = self
            .rows
            .iter()
            .find(|r| &r.route_group == group && direction.names(&r.route_id, r.leg))?;
        let direction = FavoriteDirection {
            route_id: row.route_id.clone(),
            leg: row.leg,
            stop_id: row.stop_id.clone(),
            letter: self
                .poles
                .iter()
                .find(|p| p.id == row.pole)
                .and_then(|p| p.letter),
            destination: row.destination.clone(),
        };
        Some(StationFavorite {
            station: self.stop_id.clone(),
            station_name: self.name.clone(),
            at: self.position,
            route_group: group.clone(),
            route_no: row.route_no.clone(),
            directions: vec![direction],
        })
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct StationFavorite {
    pub station: StopId,
    pub station_name: String,
    pub at: Point,
    pub route_group: RouteGroup,
    pub route_no: String,
    pub directions: Vec<FavoriteDirection>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteFavorite {
    pub route_group: RouteGroup,
    pub route_id: RouteId,
    pub route_no: String,
    pub destinations: Vec<String>,
}

#[derive(Debug, Default, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Favorites {
    pub stations: Vec<StationFavorite>,
    pub routes: Vec<RouteFavorite>,
    pub revision: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteDirection {
    pub route_id: RouteId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leg: Option<Leg>,
    pub stop_id: StopId,
    pub letter: Option<char>,
    pub destination: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteTimes {
    pub stations: Vec<FavoriteStation>,
    pub age_s: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteStation {
    pub stop_id: StopId,
    pub name: String,
    pub at: Point,
    pub rows: Vec<FavoriteRow>,
    pub missing: Vec<MissingRoute>,
}

impl FavoriteStation {
    pub fn edit_rows(&mut self, edit: impl FnMut(&mut FavoriteRow)) {
        self.rows.iter_mut().for_each(edit);
        self.rows.sort_by_key(|row| row.eta.order());
    }
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteRow {
    pub route_id: RouteId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leg: Option<Leg>,
    pub route_group: RouteGroup,
    pub route_no: String,
    pub destination: String,
    pub stop_id: StopId,
    pub letter: Option<char>,
    pub eta: Eta,
    pub trip_changes_known: bool,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct MissingRoute {
    pub route_group: RouteGroup,
    pub route_no: String,
}

pub fn favorite_stations(
    favorites: &[StationFavorite],
    times: impl IntoIterator<Item = Option<Eta>>,
) -> Vec<FavoriteStation> {
    let mut times = times.into_iter();
    let mut stations: Vec<FavoriteStation> = Vec::new();
    for favorite in favorites {
        let i = stations
            .iter()
            .position(|s| s.stop_id == favorite.station)
            .unwrap_or_else(|| {
                stations.push(FavoriteStation {
                    stop_id: favorite.station.clone(),
                    name: favorite.station_name.clone(),
                    at: favorite.at,
                    rows: Vec::new(),
                    missing: Vec::new(),
                });
                stations.len() - 1
            });
        let station = &mut stations[i];
        let mut lost = false;
        for direction in &favorite.directions {
            match times.next().flatten() {
                Some(eta) => station
                    .rows
                    .push(FavoriteRow::new(favorite, direction, eta)),
                None => lost = true,
            }
        }
        if lost {
            station.missing.push(MissingRoute {
                route_group: favorite.route_group.clone(),
                route_no: favorite.route_no.clone(),
            });
        }
    }
    for station in &mut stations {
        station.rows.sort_by_key(|row| row.eta.order());
    }
    stations
}

impl FavoriteRow {
    fn new(favorite: &StationFavorite, direction: &FavoriteDirection, eta: Eta) -> Self {
        FavoriteRow {
            route_id: direction.route_id.clone(),
            leg: direction.leg,
            route_group: favorite.route_group.clone(),
            route_no: favorite.route_no.clone(),
            destination: direction.destination.clone(),
            stop_id: direction.stop_id.clone(),
            letter: direction.letter,
            eta,
            trip_changes_known: true,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Point {
    pub lat: f64,
    pub lon: f64,
}

impl Point {
    pub fn metres_to(self, other: Point) -> f64 {
        const METRES_PER_DEGREE: f64 = 111_320.0;
        let dy = (self.lat - other.lat) * METRES_PER_DEGREE;
        let dx = (self.lon - other.lon) * METRES_PER_DEGREE * self.lat.to_radians().cos();
        dx.hypot(dy)
    }
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct ListedStation {
    pub name: String,
    pub stop_id: StopId,
    pub at: Point,
}

#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct ListedRoute {
    pub route_id: RouteId,
    pub route_group: RouteGroup,
    pub route_no: String,
    pub name: String,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Nearby {
    pub radius_m: u32,
    pub widened_from_m: Option<u32>,
    pub stations: Vec<NearbyStation>,
    pub age_s: u32,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct NearbyStation {
    pub name: String,
    pub stop_id: StopId,
    pub at: Point,
    pub distance_m: u32,
    pub next: Option<NextBus>,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct NextBus {
    pub route_no: String,
    pub eta: Eta,
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Pole {
    pub id: PoleId,
    letter: Option<char>,
    pub position: Point,
    pub stop_ids: Vec<StopId>,
}

impl Pole {
    pub fn new(id: PoleId, position: Point) -> Self {
        Pole {
            id,
            letter: None,
            position,
            stop_ids: Vec::new(),
        }
    }
}

#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Row {
    pub route_id: RouteId,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional)]
    pub leg: Option<Leg>,
    pub route_group: RouteGroup,
    pub route_no: String,
    pub destination: String,
    pub stop_id: StopId,
    pub pole: PoleId,
    pub eta: Eta,
    pub trip_changes_known: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Eta {
    Minutes {
        value: u32,
    },
    Arriving,
    AtStop,
    Scheduled {
        hour: u32,
        minute: u32,
    },
    FirstStop {
        hour: u32,
        minute: u32,
    },
    Headway {
        minutes: u32,
    },
    LastBusGone,
    Cancelled {
        at: Clock,
        next: Clock,
        #[serde(rename = "nextIsFirstStop")]
        next_is_first_stop: bool,
        reason: Option<String>,
    },
    Suspended {
        reason: Option<String>,
    },
    NoData,
}

impl Eta {
    pub fn is_live(&self) -> bool {
        matches!(self, Eta::Minutes { .. } | Eta::Arriving | Eta::AtStop)
    }

    pub fn parse(text: &str) -> Self {
        let text = text.trim();
        if text.contains("未營運") || text.contains("停駛") {
            Eta::Suspended { reason: None }
        } else if text.contains("末班") || text.contains("已過") {
            Eta::LastBusGone
        } else if text.contains("即將進站") {
            Eta::Arriving
        } else if text.contains("進站中") {
            Eta::AtStop
        } else if let Some(Clock { hour, minute }) = Clock::parse(text) {
            Eta::Scheduled { hour, minute }
        } else if let Some(Clock { hour, minute }) = first_stop_departure(text) {
            Eta::FirstStop { hour, minute }
        } else if let Some(minutes) = text.strip_prefix('每').and_then(minutes_of) {
            Eta::Headway { minutes }
        } else if let Some(value) = minutes_of(text) {
            Eta::Minutes { value }
        } else {
            Eta::NoData
        }
    }

    pub fn order(&self) -> EtaOrder {
        let (group, minutes) = match self {
            Eta::AtStop => (EtaGroup::AtStop, 0),
            Eta::Arriving => (EtaGroup::Arriving, 0),
            Eta::Minutes { value } => (EtaGroup::Countdown, i64::from(*value)),
            Eta::Scheduled { hour, minute }
            | Eta::Cancelled {
                at: Clock { hour, minute },
                next_is_first_stop: false,
                ..
            } => (EtaGroup::Timetable, minute_of_day(*hour, *minute)),
            Eta::FirstStop { hour, minute }
            | Eta::Cancelled {
                at: Clock { hour, minute },
                next_is_first_stop: true,
                ..
            } => (EtaGroup::FirstStop, minute_of_day(*hour, *minute)),
            Eta::Headway { minutes } => (EtaGroup::Headway, i64::from(*minutes)),
            Eta::NoData => (EtaGroup::NoData, 0),
            Eta::LastBusGone | Eta::Suspended { .. } => (EtaGroup::NoMoreBuses, 0),
        };
        EtaOrder { group, minutes }
    }
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
pub struct EtaOrder {
    group: EtaGroup,
    minutes: i64,
}

#[derive(PartialEq, Eq, PartialOrd, Ord)]
enum EtaGroup {
    AtStop,
    Arriving,
    Countdown,
    Timetable,
    FirstStop,
    Headway,
    NoData,
    NoMoreBuses,
}

fn minute_of_day(hour: u32, minute: u32) -> i64 {
    i64::from(hour) * MINUTES_PER_HOUR + i64::from(minute)
}

fn first_stop_departure(text: &str) -> Option<Clock> {
    Clock::parse(text.strip_prefix("首站")?.trim_start())
}

fn minutes_of(text: &str) -> Option<u32> {
    text.strip_suffix('分')?.trim().parse().ok()
}

#[derive(Debug, Clone, Default)]
pub struct DayChanges {
    pub whole_day: bool,
    pub cancelled: Vec<SiteTime>,
}

#[derive(Debug, Clone)]
pub struct Reason {
    pub departure: SiteTime,
    pub text: String,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Timetable {
    pub directions: Vec<DirectionTimetable>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct DirectionTimetable {
    pub route_id: RouteId,
    pub days: Vec<TimetableDay>,
}

#[derive(Debug, Clone, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct TimetableDay {
    pub weekday: u8,
    pub departures: Vec<Clock>,
}
