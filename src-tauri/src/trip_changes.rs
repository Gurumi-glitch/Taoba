//! **Trip changes** on a **Station**'s rows: a cancelled next **Trip** and
//! 今日停駛, with the operator's reason. Keeps what the site said for a while,
//! so a screen that refreshes every 20 s asks it rarely, and asks only when
//! the request cap lets a request go at once, so the refresh never waits.
use crate::{
    domain::{
        Clock,
        DayChanges,
        Eta,
        Reason,
        RouteId,
        Row,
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

impl TripChanges {
    /// Shows the trip changes of each row's **Direction** on `station`,
    /// fetching those older than [`DAY_KEPT_S`] and, for rows that need
    /// one, reasons older than [`REASONS_KEPT_S`], while a request can go
    /// without waiting.
    pub async fn apply(&self, ebus: &ebus::Client, station: &mut Station) {
        let now = station.at;
        let routes: BTreeSet<RouteId> = station
            .rows()
            .iter()
            .map(|row| row.route_id.clone())
            .collect();
        let stale: Vec<RouteId> = {
            let memory = self.memory();
            let fresh = |id: &RouteId| {
                memory
                    .days
                    .get(id)
                    .is_some_and(|k| k.is_fresh(now, DAY_KEPT_S))
            };
            routes.into_iter().filter(|id| !fresh(id)).collect()
        };
        for chunk in stale.chunks(PER_REQUEST) {
            if !ebus.is_free(Purpose::TripChange) {
                break;
            }
            let found = ebus.sch_change(chunk).await;
            self.memory().keep_days(chunk, found, now);
        }
        let wanting = self.memory().wanting_reasons(station.rows(), now);
        if !wanting.is_empty() && ebus.is_free(Purpose::TripChange) {
            match ebus.tt_change(&wanting).await {
                Ok(found) => self.memory().keep_reasons(&wanting, found, now),
                Err(err) => tracing::debug!("ttChange: {err}"),
            }
        }
        let memory = self.memory();
        station.edit_rows(|row| memory.edit(row, now));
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
    fn wanting_reasons(&self, rows: &[Row], now: SiteTime) -> Vec<RouteId> {
        let mut wanting = BTreeSet::new();
        for row in rows {
            let Some(day) = self.day(&row.route_id) else {
                continue;
            };
            let fresh = self
                .reasons
                .get(&row.route_id)
                .is_some_and(|k| k.is_fresh(now, REASONS_KEPT_S));
            if !fresh && changed_eta(&row.eta, day, &[], now).is_some() {
                wanting.insert(row.route_id.clone());
            }
        }
        wanting.into_iter().collect()
    }

    fn day(&self, id: &RouteId) -> Option<&DayChanges> {
        self.days.get(id)?.value.as_ref()
    }

    /// Shows the trip changes of `row`'s **Direction**; a row the site has
    /// not answered for yet stays as it is.
    fn edit(&self, row: &mut Row, now: SiteTime) {
        let Some(kept) = self.days.get(&row.route_id) else {
            return;
        };
        let Some(day) = &kept.value else {
            row.trip_changes_known = false;
            return;
        };
        let reasons = self
            .reasons
            .get(&row.route_id)
            .map_or(&[][..], |k| &k.value);
        if let Some(eta) = changed_eta(&row.eta, day, reasons, now) {
            row.eta = eta;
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
