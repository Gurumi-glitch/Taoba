use crate::{
    domain::{
        Clock,
        DayChanges,
        Eta,
        FavoriteStation,
        Reason,
        Route,
        RouteId,
        SECONDS_PER_MINUTE,
        SiteTime,
        Station, //
    },
    ebus, //
};
use futures_util::future::join_all;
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

const TRIP_CHANGES_KEPT_S: i64 = 5 * SECONDS_PER_MINUTE;
const REASONS_KEPT_S: i64 = 30 * SECONDS_PER_MINUTE;
const FAILED_REASONS_KEPT_S: i64 = TRIP_CHANGES_KEPT_S;

#[derive(Default)]
pub struct TripChanges {
    memory: Mutex<Memory>,
}

#[derive(Default)]
struct Memory {
    days: HashMap<RouteId, Kept<Days>>,
    reasons: HashMap<RouteId, Kept<Option<Vec<Reason>>>>,
}

enum Days {
    Known(DayChanges),
    Refused,
    Failed,
}

struct Kept<T> {
    at: SiteTime,
    value: T,
}

impl<T> Kept<T> {
    fn is_fresh(&self, now: SiteTime, kept_s: i64) -> bool {
        now.since(self.at) < kept_s
    }
}

struct Shown<'a> {
    route_id: &'a RouteId,
    eta: &'a Eta,
}

impl TripChanges {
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

    async fn fetch(&self, ebus: &ebus::Client, rows: &[Shown<'_>], now: SiteTime) {
        let routes: BTreeSet<&RouteId> = rows.iter().map(|r| r.route_id).collect();
        let stale: Vec<RouteId> = {
            let memory = self.memory();
            let fresh = |id: &RouteId| {
                memory
                    .days
                    .get(id)
                    .is_some_and(|k| k.is_fresh(now, TRIP_CHANGES_KEPT_S))
            };
            routes
                .into_iter()
                .filter(|id| !fresh(id))
                .cloned()
                .collect()
        };
        let chunks = stale.chunks(ebus::Client::SCH_CHANGE_MAX_DIRECTIONS);
        let asked = chunks.clone().map(|chunk| ebus.sch_change(chunk));
        let answers = join_all(asked).await;
        let wanting = {
            let mut memory = self.memory();
            for (chunk, found) in chunks.zip(answers) {
                memory.keep_days(chunk, found, now);
            }
            memory.wanting_reasons(rows, now)
        };
        for chunk in wanting.chunks(ebus::Client::TT_CHANGE_MAX_DIRECTIONS) {
            match ebus.tt_change(chunk).await {
                Ok(found) => self.memory().keep_reasons(chunk, Some(found), now),
                Err(ebus::Error::Busy | ebus::Error::Left) => return,
                Err(err) => {
                    tracing::debug!("ttChange: {err}");
                    self.memory().keep_reasons(chunk, None, now);
                }
            }
        }
    }

    fn memory(&self) -> MutexGuard<'_, Memory> {
        self.memory.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

impl Memory {
    fn keep_days(
        &mut self,
        routes: &[RouteId],
        mut found: Result<HashMap<RouteId, DayChanges>, ebus::Error>,
        now: SiteTime,
    ) {
        if let Err(err) = &found {
            tracing::debug!("getSchChange: {err}");
        }
        for id in routes {
            let value = match &mut found {
                Ok(days) => Days::Known(days.remove(id).unwrap_or_default()),
                Err(ebus::Error::Busy | ebus::Error::Left) => return,
                Err(ebus::Error::Refused) => Days::Refused,
                Err(_) => self.days.remove(id).map_or(Days::Failed, |k| k.value),
            };
            self.days.insert(id.clone(), Kept { at: now, value });
        }
    }

    fn keep_reasons(
        &mut self,
        routes: &[RouteId],
        mut found: Option<HashMap<RouteId, Vec<Reason>>>,
        now: SiteTime,
    ) {
        for id in routes {
            let value = found
                .as_mut()
                .map(|reasons| reasons.remove(id).unwrap_or_default());
            self.reasons.insert(id.clone(), Kept { at: now, value });
        }
    }

    fn wanting_reasons(&self, rows: &[Shown], now: SiteTime) -> Vec<RouteId> {
        let mut wanting = BTreeSet::new();
        for row in rows {
            let Some(day) = self.day(row.route_id) else {
                continue;
            };
            let fresh = self
                .reasons
                .get(row.route_id)
                .is_some_and(|k| k.is_fresh(now, reasons_kept_s(k)));
            if !fresh && changed_eta(row.eta, day, &[], now).is_some() {
                wanting.insert(row.route_id.clone());
            }
        }
        wanting.into_iter().collect()
    }

    fn day(&self, id: &RouteId) -> Option<&DayChanges> {
        match &self.days.get(id)?.value {
            Days::Known(day) => Some(day),
            Days::Refused | Days::Failed => None,
        }
    }

    fn is_refused(&self, id: &RouteId) -> bool {
        self.days
            .get(id)
            .is_some_and(|k| matches!(k.value, Days::Refused))
    }

    fn edit(&self, id: &RouteId, eta: &mut Eta, now: SiteTime) {
        let Some(day) = self.day(id) else {
            return;
        };
        let reasons = self
            .reasons
            .get(id)
            .and_then(|k| k.value.as_deref())
            .unwrap_or_default();
        if let Some(changed) = changed_eta(eta, day, reasons, now) {
            *eta = changed;
        }
    }
}

fn reasons_kept_s(kept: &Kept<Option<Vec<Reason>>>) -> i64 {
    if kept.value.is_some() {
        REASONS_KEPT_S
    } else {
        FAILED_REASONS_KEPT_S
    }
}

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
    let (hour, minute, next_is_first_stop) = match *eta {
        Eta::Scheduled { hour, minute } => (hour, minute, false),
        Eta::FirstStop { hour, minute } => (hour, minute, true),
        _ => return None,
    };
    let next = Clock { hour, minute };
    let cancelled = next_cancelled(day, now, now.on_same_day(next))?;
    let reason = reasons.iter().find(|r| r.departure == cancelled);
    Some(Eta::Cancelled {
        at: Clock::of(cancelled),
        next,
        next_is_first_stop,
        reason: reason.map(|r| r.text.clone()),
    })
}

fn next_cancelled(day: &DayChanges, now: SiteTime, next: SiteTime) -> Option<SiteTime> {
    day.cancelled
        .iter()
        .copied()
        .filter(|c| now <= *c && *c < next)
        .min()
}
