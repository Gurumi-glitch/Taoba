//! Domain types the commands hand to the UI, named as in `GLOSSARY.md`.
use serde::{
    Deserialize,
    Serialize, //
};
use std::collections::BTreeSet;
use ts_rs::TS;

/// The site's `stop_id` of one **Stop**.
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct StopId(pub String);

/// The site's `station_id`, which names a **Pole**, not a **Station**.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct PoleId(pub String);

/// The site's `routeId`: one **Direction** of a **Route**.
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteId(pub String);

/// The site's `routeIds`: every **Direction** of one **Route**, joined with
/// commas, as the site sends and expects it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteGroup(pub String);

/// Part of the line a **Direction** drives along. A circular **Route** has
/// two, which meet at the turning point.
#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteLine {
    pub route_id: RouteId,
    pub points: Vec<Point>,
}

/// A **Route** as it runs now: its **Directions** with their **Stops** and
/// **Vehicles**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Route {
    /// The number riders read, such as `1` or `5057A`.
    pub number: String,
    /// The site's name for the whole **Route**, such as `中壢 - 桃園`.
    pub name: String,
    pub directions: Vec<Direction>,
    /// The **Data age** in seconds: how long ago the site gave this
    /// answer, which the app may have kept from an earlier request.
    pub age_s: u32,
    /// When the site answered, on its clock.
    #[serde(skip)]
    #[ts(skip)]
    pub site_time: SiteTime,
}

/// One **Direction** of a [`Route`].
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Direction {
    pub route_id: RouteId,
    pub destination: String,
    /// In the order a **Vehicle** passes them.
    pub stops: Vec<RouteStop>,
    pub vehicles: Vec<Vehicle>,
}

/// A **Stop** of a [`Direction`] and the ETA of its next **Trip**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteStop {
    pub stop_id: StopId,
    pub name: String,
    pub position: Point,
    pub eta: Eta,
    /// The plate of the **Vehicle** the site ties `eta` to.
    pub vehicle_plate: Option<String>,
    pub check: Check,
}

/// What comparing an ETA with the **Vehicle positions** found: facts only.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Check {
    /// An **Unchecked ETA**: not yet compared.
    Unchecked,
    /// No **Vehicle position** on the road backs the ETA.
    NoVehicle,
    /// A **Backing vehicle** reports its position.
    Backed {
        /// Set once the **Trip** slipped 2 min or more in total.
        slip: Option<Slip>,
        /// Set once the **Backing vehicle** stood still for 3 min or more.
        #[serde(rename = "stalledMinutes")]
        stalled_minutes: Option<u32>,
    },
}

/// How a **Trip**'s predicted clock time moved later while the app ran.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Slip {
    /// How many reads moved it later than every read before.
    pub times: u32,
    /// From the first read to the last, in whole minutes.
    pub minutes: u32,
}

/// The facts behind one ETA, for its **Evidence panel**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Evidence {
    pub check: Check,
    /// `None` when no **Vehicle position** backs the ETA.
    pub vehicle: Option<BackingVehicle>,
    /// The ETAs of this **Trip** read while the app ran, oldest first.
    pub history: Vec<EtaRead>,
    /// The **Data age** in seconds: how long ago the site gave this
    /// answer, which the app may have kept from an earlier request.
    pub age_s: u32,
}

/// The **Backing vehicle** of an ETA and its last **Vehicle position**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct BackingVehicle {
    pub plate: String,
    pub position: Point,
    /// The **Data age** of `position` in seconds when the site answered.
    pub position_age_s: u32,
    /// Kilometres per hour.
    pub speed: f64,
    /// `None` off the route line or past the ETA's **Stop**.
    pub passed: Option<PassedStop>,
}

/// The last **Stop** a **Backing vehicle** passed.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct PassedStop {
    pub name: String,
    /// How many **Stops** on from `name` the ETA's **Stop** is.
    pub stops_away: u32,
}

/// An ETA and the site's clock time when it was read.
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

/// A time of day on the site's clock.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Clock {
    pub hour: u32,
    pub minute: u32,
}

impl Clock {
    /// The time of day of `at`.
    pub fn of(at: SiteTime) -> Self {
        let minute_of_day = at.minutes().rem_euclid(24 * 60);
        Clock {
            hour: u32::try_from(minute_of_day / 60).unwrap_or_default(),
            minute: u32::try_from(minute_of_day % 60).unwrap_or_default(),
        }
    }
}

/// A time on the site's clock (Taipei), in seconds.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord)]
pub struct SiteTime(i64);

impl SiteTime {
    /// Parses the site's `server_time`, such as `2026-12-10T16:59:45`.
    pub fn parse(text: &str) -> Option<Self> {
        let (date, time) = text.split_once('T')?;
        let [year, month, day] = numbers(date, '-')?;
        let [hour, minute, second] = numbers(time, ':')?;
        let days = days_from_civil(year, month, day);
        Some(SiteTime(days * 86_400 + hour * 3600 + minute * 60 + second))
    }

    /// Whole minutes since the clock's start.
    pub fn minutes(self) -> i64 {
        self.0.div_euclid(60)
    }

    /// Seconds from `earlier` to `self`.
    pub fn since(self, earlier: SiteTime) -> i64 {
        self.0 - earlier.0
    }

    /// `seconds` earlier.
    pub fn minus(self, seconds: u32) -> SiteTime {
        SiteTime(self.0 - i64::from(seconds))
    }

    /// Whole days since the clock's start.
    pub fn day(self) -> i64 {
        self.0.div_euclid(86_400)
    }

    /// The time `clock` on the day of `self`.
    pub fn on_same_day(self, clock: Clock) -> SiteTime {
        let seconds = i64::from(clock.hour * 3600 + clock.minute * 60);
        SiteTime(self.day() * 86_400 + seconds)
    }
}

/// Reads three numbers joined by `sep`, such as `2026-12-10`.
fn numbers(text: &str, sep: char) -> Option<[i64; 3]> {
    let mut parts = text.split(sep).map(|n| n.parse().ok());
    let found = [parts.next()??, parts.next()??, parts.next()??];
    parts.next().is_none().then_some(found)
}

/// Days from 1970-01-01 to a date of the Gregorian calendar.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let year_of_era = year - era * 400;
    let day_of_year = (153 * ((month + 9) % 12) + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

/// A **Vehicle position** reported for a [`Direction`].
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Vehicle {
    pub plate: String,
    pub position: Point,
    /// When the bus reported `position`, in UTC, such as
    /// `2026-12-10T08:40:03Z`.
    pub gps_time: String,
    /// The **Data age** of `position` in seconds when the site answered.
    pub position_age_s: u32,
    /// The index in [`Direction::stops`] of the last **Stop** passed;
    /// `None` when the bus is off the route line.
    pub after_stop: Option<u32>,
    /// Kilometres per hour.
    pub speed: f64,
}

/// A **Station**: its **Poles** and one [`Row`] per **Direction** that stops
/// there.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Station {
    /// The site's representative **Stop**, which opens the **Station**.
    stop_id: StopId,
    name: String,
    position: Point,
    poles: Vec<Pole>,
    /// Sorted by [`Eta::order`]; one per [`RouteId`], the next **Trip** only.
    rows: Vec<Row>,
    /// The **Data age** in seconds: how long ago the site gave this
    /// answer, which the app may have kept from an earlier request.
    pub age_s: u32,
    /// When the site answered, on its clock.
    #[serde(skip)]
    #[ts(skip)]
    pub site_time: SiteTime,
}

/// Where a [`Station`] is: its representative **Stop**, name and position.
pub struct StationPlace {
    pub stop_id: StopId,
    pub name: String,
    pub position: Point,
}

impl Station {
    /// Sorts `rows`, keeps the first row of each [`RouteId`], and letters
    /// the `poles` A, B, C… in their order when there is more than one.
    pub fn new(
        place: StationPlace,
        mut poles: Vec<Pole>,
        mut rows: Vec<Row>,
        site_time: SiteTime,
    ) -> Self {
        rows.sort_by_key(|row| row.eta.order());
        let mut seen = BTreeSet::new();
        rows.retain(|row| seen.insert(row.route_id.0.clone()));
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

    /// Lets `edit` change each row, then sorts the rows again.
    pub fn edit_rows(&mut self, edit: impl FnMut(&mut Row)) {
        self.rows.iter_mut().for_each(edit);
        self.rows.sort_by_key(|row| row.eta.order());
    }

    /// The **Route** `group` saved at this **Station**, with each of its
    /// **Directions** that stops here; `None` when none does.
    pub fn favorite(&self, group: &RouteGroup) -> Option<Favorite> {
        let rows: Vec<&Row> = self
            .rows
            .iter()
            .filter(|r| &r.route_group == group)
            .collect();
        let route_no = rows.first()?.route_no.clone();
        let directions = rows
            .into_iter()
            .map(|r| FavoriteDirection {
                route_id: r.route_id.clone(),
                stop_id: r.stop_id.clone(),
                letter: self
                    .poles
                    .iter()
                    .find(|p| p.id == r.pole)
                    .and_then(|p| p.letter),
                destination: r.destination.clone(),
            })
            .collect();
        Some(Favorite {
            station: self.stop_id.clone(),
            station_name: self.name.clone(),
            at: self.position,
            route_group: group.clone(),
            route_no,
            directions,
        })
    }
}

/// A **Favorite**: a **Route** the rider saved at one **Station**, as kept
/// in `favorites.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Favorite {
    /// The **Station**'s representative **Stop**.
    pub station: StopId,
    pub station_name: String,
    pub at: Point,
    pub route_group: RouteGroup,
    /// The number riders read, such as `1` or `5057A`.
    pub route_no: String,
    /// Each **Direction** of `route_group` that stopped at the **Station**
    /// when it was saved.
    pub directions: Vec<FavoriteDirection>,
}

/// One **Direction** of a [`Favorite`] and the **Stop** it stops at.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteDirection {
    pub route_id: RouteId,
    pub stop_id: StopId,
    /// The letter of the **Pole** of `stop_id` when saved; `None` at a
    /// **Station** with one **Pole**.
    pub letter: Option<char>,
    pub destination: String,
}

/// The **Stations** of the 最愛 tab.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteTimes {
    /// In the order added.
    pub stations: Vec<FavoriteStation>,
    /// The **Data age** in seconds: how long ago the site gave this
    /// answer, which the app may have kept from an earlier request.
    pub age_s: u32,
}

/// One **Station** of the 最愛 tab.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteStation {
    /// The **Station**'s representative **Stop**.
    pub stop_id: StopId,
    pub name: String,
    pub at: Point,
    /// Sorted by [`Eta::order`].
    pub rows: Vec<FavoriteRow>,
    /// The **Favorites** with a **Direction** the site no longer finds here.
    pub missing: Vec<MissingRoute>,
}

impl FavoriteStation {
    /// Lets `edit` change each row, then sorts the rows again.
    pub fn edit_rows(&mut self, edit: impl FnMut(&mut FavoriteRow)) {
        self.rows.iter_mut().for_each(edit);
        self.rows.sort_by_key(|row| row.eta.order());
    }
}

/// The next **Trip** of one **Direction** of a [`Favorite`].
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct FavoriteRow {
    pub route_id: RouteId,
    pub route_group: RouteGroup,
    pub route_no: String,
    pub destination: String,
    /// The **Stop** this row's time is for.
    pub stop_id: StopId,
    /// The letter of the **Pole** of `stop_id`, as saved.
    pub letter: Option<char>,
    pub eta: Eta,
    /// Whether the site told the **Trip changes** of this **Direction**;
    /// `eta` shows none when it did not.
    pub trip_changes_known: bool,
}

/// A [`Favorite`] whose **Route** the site no longer finds at its
/// **Station**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct MissingRoute {
    pub route_group: RouteGroup,
    pub route_no: String,
}

/// Groups `favorites` by **Station** in the order added. `times` holds one
/// entry per [`FavoriteDirection`] of `favorites` in order: its ETA, or
/// `None` when the site does not find it.
pub fn favorite_stations(
    favorites: &[Favorite],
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
    fn new(favorite: &Favorite, direction: &FavoriteDirection, eta: Eta) -> Self {
        FavoriteRow {
            route_id: direction.route_id.clone(),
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

/// A place on the map, in WGS 84 degrees.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Point {
    pub lat: f64,
    pub lon: f64,
}

impl Point {
    /// The distance to `other` in metres, flat-earth: exact enough within a
    /// city.
    pub fn metres_to(self, other: Point) -> f64 {
        const METRES_PER_DEGREE: f64 = 111_320.0;
        let dy = (self.lat - other.lat) * METRES_PER_DEGREE;
        let dx = (self.lon - other.lon) * METRES_PER_DEGREE * self.lat.to_radians().cos();
        dx.hypot(dy)
    }
}

/// A **Station** in the site's list of every **Stop**, for search and the
/// map.
#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct ListedStation {
    pub name: String,
    /// The **Stop** that opens this **Station**.
    pub stop_id: StopId,
    pub at: Point,
}

/// A **Route** in the site's route list.
#[derive(Debug, Serialize, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct ListedRoute {
    /// The **Direction** the route view shows first.
    pub route_id: RouteId,
    pub route_group: RouteGroup,
    /// The number riders read, such as `1` or `5057A`.
    pub route_no: String,
    /// The site's name for the whole **Route**, such as `中壢 - 桃園`.
    pub name: String,
}

/// The **Stations** around a [`Point`].
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Nearby {
    /// Metres from the [`Point`] that `stations` covers.
    pub radius: u32,
    /// The smaller radius, in metres, that held no **Station**.
    pub widened_from: Option<u32>,
    /// Nearest first.
    pub stations: Vec<NearbyStation>,
    /// The **Data age** in seconds: how long ago the site gave this
    /// answer, which the app may have kept from an earlier request.
    pub age_s: u32,
}

/// One row of the nearby list.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct NearbyStation {
    pub name: String,
    /// The **Stop** that opens this **Station**.
    pub stop_id: StopId,
    pub at: Point,
    /// Metres from the searched [`Point`].
    pub distance: u32,
    pub route_count: u32,
    /// `None` when the site names no next bus.
    pub next: Option<NextBus>,
}

/// The **Route** that reaches a **Station** first, and when.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct NextBus {
    pub route_no: String,
    pub eta: Eta,
}

/// One **Pole** and the **Stops** on it.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Pole {
    pub id: PoleId,
    /// Set by [`Station::new`]; `None` at a **Station** with one **Pole**.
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

/// The next **Trip** of one **Direction** at a **Station**.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Row {
    pub route_id: RouteId,
    pub route_group: RouteGroup,
    /// The number riders read, such as `1` or `5057A`.
    pub route_no: String,
    /// Where this **Direction** ends.
    pub destination: String,
    /// The **Stop** this row's time is for.
    pub stop_id: StopId,
    /// The **Pole** of `stop_id`.
    pub pole: PoleId,
    pub eta: Eta,
    /// Whether the site told the **Trip changes** of this **Direction**;
    /// `eta` shows none when it did not.
    pub trip_changes_known: bool,
}

/// What the site says about the next **Trip** at a **Stop**.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(tag = "kind", rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum Eta {
    /// A live countdown in whole minutes.
    Minutes { value: u32 },
    /// 即將進站.
    Arriving,
    /// 進站中.
    AtStop,
    /// A **Scheduled time**: no **Vehicle** is on the road for this **Trip**.
    Scheduled { hour: u32, minute: u32 },
    /// 末班已過.
    LastBusGone,
    /// The next **Trip** is cancelled. The site gives no time at this
    /// **Stop** for it, so the row shows and sorts by `at` and goes once
    /// `at` passes.
    Cancelled {
        /// The cancelled **Trip**'s departure from the first **Stop**.
        at: Clock,
        /// The **Scheduled time** of the **Trip** after it.
        next: Clock,
        /// The operator's reason; `None` when the site gives none.
        reason: Option<String>,
    },
    /// 今日停駛: no service today.
    Suspended {
        /// The operator's reason; `None` when the site gives none.
        reason: Option<String>,
    },
    /// 無資料: the site gave no time, or one the app does not know.
    NoData,
}

impl Eta {
    /// Whether a **Vehicle** is on its way: a countdown, 即將進站 or 進站中.
    pub fn is_live(&self) -> bool {
        matches!(self, Eta::Minutes { .. } | Eta::Arriving | Eta::AtStop)
    }

    /// Parses the site's Chinese time text, such as `5分`, `即將進站` or `16:03`.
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
        } else if let Some(eta) = parse_clock(text.trim_start_matches("首站").trim_start()) {
            eta
        } else if let Some(value) = text.strip_suffix('分').and_then(|n| n.trim().parse().ok()) {
            Eta::Minutes { value }
        } else {
            Eta::NoData
        }
    }

    /// The list order: countdowns ascending, then **Scheduled times** and
    /// cancelled **Trips** ascending, then 末班已過 and 今日停駛, then 無資料.
    pub fn order(&self) -> EtaOrder {
        let (group, minutes) = match self {
            Eta::AtStop => (0, 0),
            Eta::Arriving => (1, 0),
            Eta::Minutes { value } => (2, *value),
            Eta::Scheduled { hour, minute }
            | Eta::Cancelled {
                at: Clock { hour, minute },
                ..
            } => (3, hour * 60 + minute),
            Eta::LastBusGone | Eta::Suspended { .. } => (4, 0),
            Eta::NoData => (5, 0),
        };
        EtaOrder { group, minutes }
    }
}

/// Where an [`Eta`] sorts: by `group`, then by `minutes` within it.
#[derive(PartialEq, Eq, PartialOrd, Ord)]
pub struct EtaOrder {
    group: u8,
    minutes: u32,
}

/// Parses `H:MM` or `HH:MM` into [`Eta::Scheduled`].
fn parse_clock(text: &str) -> Option<Eta> {
    let (hour, minute) = text.split_once(':')?;
    if !(1..=2).contains(&hour.len()) || minute.len() != 2 {
        return None;
    }
    let hour: u32 = hour.parse().ok().filter(|h| *h < 24)?;
    let minute: u32 = minute.parse().ok().filter(|m| *m < 60)?;
    Some(Eta::Scheduled { hour, minute })
}

/// The **Trip changes** of one **Direction** today that rows show.
#[derive(Debug, Clone, Default)]
pub struct DayChanges {
    /// 今日停駛: no **Trip** runs today.
    pub whole_day: bool,
    /// The departures from the first **Stop** of the cancelled **Trips**.
    pub cancelled: Vec<SiteTime>,
}

/// The operator's reason for cancelling the **Trip** that leaves the first
/// **Stop** at `departure`.
#[derive(Debug, Clone)]
pub struct Reason {
    pub departure: SiteTime,
    pub text: String,
}
