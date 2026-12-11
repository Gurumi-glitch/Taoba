//! **Trip changes** on the rows of a **Station**, of the 最愛 tab and of a
//! **Route**: a cancelled next **Trip** and 今日停駛, with the operator's
//! reason. Keeps what the site said for a while, so a screen that refreshes
//! every 20 s asks it rarely, and asks only when the request cap lets a
//! request go at once, so the refresh never waits.
use crate::{
    domain::{
        Clock,
        DayChanges,
        Eta,
        FavoriteStation,
        Reason,
        Route,
        RouteId,
        SiteTime,
        Station, //
    },
    ebus::{
        self,
        schedule::Purpose, //
    },
};
use std::{
    collections::{
        BTreeSet,
        HashMap, //
    },
    sync::{
        Mutex,
        MutexGuard,
        PoisonError, //
    },
};

/// How long, in seconds, a **Direction**'s trip changes are kept.
const DAY_KEPT_S: i64 = 5 * 60;
/// How long, in seconds, a **Direction**'s reasons are kept.
const REASONS_KEPT_S: i64 = 30 * 60;
/// The most **Directions** `getSchChange` answers in one request.
const PER_REQUEST: usize = 12;

/// What the site said about trip changes, while the app runs.
#[derive(Default)]
pub struct TripChanges {
    memory: Mutex<Memory>,
}

#[derive(Default)]
struct Memory {
    /// `None` when the site refused to say.
    days: HashMap<RouteId, Kept<Option<DayChanges>>>,
    reasons: HashMap<RouteId, Kept<Vec<Reason>>>,
}

/// A value and when, on the site's clock, it was fetched.
struct Kept<T> {
    at: SiteTime,
    value: T,
}

impl<T> Kept<T> {
    fn is_fresh(&self, now: SiteTime, kept_s: i64) -> bool {
        now.since(self.at) < kept_s
    }
}

/// A row's **Direction** and the ETA it shows.
struct Shown<'a> {
    route_id: &'a RouteId,
    eta: &'a Eta,
}

impl TripChanges {
    /// Shows the trip changes on `station`'s rows.
    pub async fn apply_to_station(&self, ebus: &ebus::Client, station: &mut Station) {
        let now = station.site_time;
        let shown: Vec<Shown> = station
            .rows()
            .iter()
            .map(|r| Shown {
                route_id: &r.route_id,
                eta: &r.eta,
            })
            .collect();
        self.fetch(ebus, &shown, now).await;
        let memory = self.memory();
        station.edit_rows(|row| {
            row.trip_changes_known = !memory.is_refused(&row.route_id);
            memory.edit(&row.route_id, &mut row.eta, now);
        });
    }

    /// Shows the trip changes on the rows of the 最愛 tab's `stations`, as
    /// of `now`.
    pub async fn apply_to_favorites(
        &self,
        ebus: &ebus::Client,
        stations: &mut [FavoriteStation],
        now: SiteTime,
    ) {
        let shown: Vec<Shown> = stations
            .iter()
            .flat_map(|s| &s.rows)
            .map(|r| Shown {
                route_id: &r.route_id,
                eta: &r.eta,
            })
            .collect();
        self.fetch(ebus, &shown, now).await;
        let memory = self.memory();
        for station in stations {
            station.edit_rows(|row| {
                row.trip_changes_known = !memory.is_refused(&row.route_id);
                memory.edit(&row.route_id, &mut row.eta, now);
            });
        }
    }

    /// Shows the trip changes on the **Stops** of `route`.
    pub async fn apply_to_route(&self, ebus: &ebus::Client, route: &mut Route) {
        let now = route.site_time;
        let shown: Vec<Shown> = route
            .directions
            .iter()
            .flat_map(|d| {
                d.stops.iter().map(|s| Shown {
                    route_id: &d.route_id,
                    eta: &s.eta,
                })
            })
            .collect();
        self.fetch(ebus, &shown, now).await;
        let memory = self.memory();
        for direction in &mut route.directions {
            for stop in &mut direction.stops {
                memory.edit(&direction.route_id, &mut stop.eta, now);
            }
        }
    }

    /// Fetches the trip changes of each **Direction** in `rows` older than
    /// [`DAY_KEPT_S`] and, for rows that need one, reasons older than
    /// [`REASONS_KEPT_S`], while a request can go without waiting.
    async fn fetch(&self, ebus: &ebus::Client, rows: &[Shown<'_>], now: SiteTime) {
        let routes: BTreeSet<&RouteId> = rows.iter().map(|r| r.route_id).collect();
        let stale: Vec<RouteId> = {
            let memory = self.memory();
            let fresh = |id: &RouteId| {
                memory
                    .days
                    .get(id)
                    .is_some_and(|k| k.is_fresh(now, DAY_KEPT_S))
            };
            routes
                .into_iter()
                .filter(|id| !fresh(id))
                .cloned()
                .collect()
        };
        for chunk in stale.chunks(PER_REQUEST) {
            if !ebus.is_free(Purpose::TripChange) {
                break;
            }
            let found = ebus.sch_change(chunk).await;
            self.memory().keep_days(chunk, found, now);
        }
        let wanting = self.memory().wanting_reasons(rows, now);
        if !wanting.is_empty() && ebus.is_free(Purpose::TripChange) {
            match ebus.tt_change(&wanting).await {
                Ok(found) => self.memory().keep_reasons(&wanting, found, now),
                Err(err) => tracing::debug!("ttChange: {err}"),
            }
        }
    }

    fn memory(&self) -> MutexGuard<'_, Memory> {
        self.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Memory {
    /// Keeps `found` for each of `routes`; a **Direction** the site left
    /// out has no changes, and every one is unknown when the site refused.
    /// Any other failure keeps what was known, to be asked again.
    fn keep_days(
        &mut self,
        routes: &[RouteId],
        found: Result<HashMap<RouteId, DayChanges>, ebus::Error>,
        now: SiteTime,
    ) {
        let mut found = match found {
            Ok(days) => Some(days),
            Err(ebus::Error::Refused) => None,
            Err(err) => {
                tracing::debug!("getSchChange: {err}");
                return;
            }
        };
        for id in routes {
            let value = found
                .as_mut()
                .map(|days| days.remove(id).unwrap_or_default());
            self.days.insert(id.clone(), Kept { at: now, value });
        }
    }

    fn keep_reasons(
        &mut self,
        routes: &[RouteId],
        mut found: HashMap<RouteId, Vec<Reason>>,
        now: SiteTime,
    ) {
        for id in routes {
            let value = found.remove(id).unwrap_or_default();
            self.reasons.insert(id.clone(), Kept { at: now, value });
        }
    }

    /// The **Directions** whose rows show a trip change and whose reasons
    /// are not fresh.
    fn wanting_reasons(&self, rows: &[Shown], now: SiteTime) -> Vec<RouteId> {
        let mut wanting = BTreeSet::new();
        for row in rows {
            let Some(day) = self.day(row.route_id) else {
                continue;
            };
            let fresh = self
                .reasons
                .get(row.route_id)
                .is_some_and(|k| k.is_fresh(now, REASONS_KEPT_S));
            if !fresh && changed_eta(row.eta, day, &[], now).is_some() {
                wanting.insert(row.route_id.clone());
            }
        }
        wanting.into_iter().collect()
    }

    fn day(&self, id: &RouteId) -> Option<&DayChanges> {
        self.days.get(id)?.value.as_ref()
    }

    /// Whether the site refused to tell the trip changes of `id`.
    fn is_refused(&self, id: &RouteId) -> bool {
        self.days.get(id).is_some_and(|k| k.value.is_none())
    }

    /// Shows the trip changes of **Direction** `id` on `eta`; an ETA the
    /// site has told none for stays as it is.
    fn edit(&self, id: &RouteId, eta: &mut Eta, now: SiteTime) {
        let Some(day) = self.day(id) else {
            return;
        };
        let reasons = self.reasons.get(id).map_or(&[][..], |k| &k.value);
        if let Some(changed) = changed_eta(eta, day, reasons, now) {
            *eta = changed;
        }
    }
}

/// The ETA a row shows instead of `eta` because of `day`'s changes:
/// 今日停駛, or the cancelled **Trip** it waits for. `None` when none
/// applies, as when a bus is on its way.
fn changed_eta(eta: &Eta, day: &DayChanges, reasons: &[Reason], now: SiteTime) -> Option<Eta> {
    if eta.is_live() {
        return None;
    }
    if day.whole_day {
        let today = reasons.iter().find(|r| r.departure.day() == now.day());
        return Some(Eta::Suspended {
            reason: today.map(|r| r.text.clone()),
        });
    }
    let Eta::Scheduled { hour, minute } = *eta else {
        return None;
    };
    let next = Clock { hour, minute };
    let cancelled = next_cancelled(day, now, now.on_same_day(next))?;
    let reason = reasons.iter().find(|r| r.departure == cancelled);
    Some(Eta::Cancelled {
        at: Clock::of(cancelled),
        next,
        reason: reason.map(|r| r.text.clone()),
    })
}

/// The first cancelled departure from `now` on that comes before `next`,
/// the **Scheduled time** of the row's next **Trip**.
fn next_cancelled(day: &DayChanges, now: SiteTime, next: SiteTime) -> Option<SiteTime> {
    day.cancelled
        .iter()
        .copied()
        .filter(|c| now <= *c && *c < next)
        .min()
}
