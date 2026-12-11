//! Cross-checks: compares each ETA of a **Route** with the **Vehicle
//! positions** the site sends with it, and states what it finds as facts.
//! Keeps the reads of each **Trip** while the app runs.
use crate::domain::{
    BackingVehicle,
    Check,
    Direction,
    Eta,
    EtaRead,
    Evidence,
    PassedStop,
    Point,
    Route,
    RouteId,
    RouteStop,
    SiteTime,
    Slip,
    StopId,
    Vehicle, //
};
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        PoisonError, //
    },
};

/// The smallest total **ETA slip**, in minutes, that is reported.
const SLIP_FLOOR_MIN: i64 = 2;
/// A **Vehicle** that moves less than this, in metres, stands still.
const STILL_M: f64 = 50.0;
/// The shortest standstill, in seconds, that is reported.
const STALL_FLOOR_S: i64 = 180;

/// What the checks remember between reads while the app runs.
#[derive(Default)]
pub struct Checks {
    memory: Mutex<Memory>,
}

#[derive(Default)]
struct Memory {
    trips: HashMap<TripKey, Trip>,
    /// Where each **Vehicle**, by plate, started standing still.
    standing: HashMap<String, Standstill>,
}

/// A **Vehicle position** that later reports stayed near, before the next
/// **Stop**.
struct Standstill {
    after_stop: u32,
    position: Point,
    /// When the **Vehicle** reported `position`.
    since: SiteTime,
}

#[derive(PartialEq, Eq, Hash)]
struct TripKey {
    route_id: RouteId,
    stop_id: StopId,
}

/// The reads of the next **Trip** at one **Stop**, while the same
/// **Vehicle**, or none, is tied to it.
struct Trip {
    plate: Option<String>,
    /// Oldest first; no two in a row are alike.
    reads: Vec<Read>,
}

/// An ETA as the site gave it at `at`.
struct Read {
    at: SiteTime,
    eta: Eta,
}

impl Read {
    /// The clock minute a countdown points at; `None` for other ETAs.
    fn predicted(&self) -> Option<i64> {
        match self.eta {
            Eta::Minutes { value } => Some(self.at.minutes() + i64::from(value)),
            _ => None,
        }
    }
}

impl Checks {
    /// Records the ETAs of `route` and sets the [`Check`] of its **Stops**.
    pub fn check(&self, route: &mut Route) {
        let mut memory = self.memory.lock().unwrap_or_else(PoisonError::into_inner);
        for direction in &mut route.directions {
            memory.check_direction(direction, route.at);
        }
    }

    /// The [`Evidence`] of the ETA at `stop_id` in **Direction** `route_id`
    /// of `route`, which [`Checks::check`] has checked; `None` when
    /// `route` lacks that **Stop**.
    pub fn evidence(
        &self,
        route: &Route,
        route_id: &RouteId,
        stop_id: &StopId,
    ) -> Option<Evidence> {
        let direction = route.directions.iter().find(|d| &d.route_id == route_id)?;
        let index = direction.stops.iter().position(|s| &s.stop_id == stop_id)?;
        let stop = &direction.stops[index];
        let vehicle = stop
            .vehicle_plate
            .as_ref()
            .and_then(|plate| direction.vehicles.iter().find(|v| &v.plate == plate))
            .filter(|_| matches!(stop.check, Check::Backed { .. }))
            .map(|v| backing_vehicle(direction, v, index));
        let memory = self.memory.lock().unwrap_or_else(PoisonError::into_inner);
        let key = TripKey {
            route_id: route_id.clone(),
            stop_id: stop_id.clone(),
        };
        let history = memory.trips.get(&key).map_or_else(Vec::new, |trip| {
            trip.reads
                .iter()
                .map(|r| EtaRead::new(r.at, r.eta.clone()))
                .collect()
        });
        Some(Evidence {
            check: stop.check.clone(),
            vehicle,
            history,
            age_s: route.age_s,
        })
    }
}

/// `vehicle` as the **Backing vehicle** of the `index`th **Stop**.
fn backing_vehicle(direction: &Direction, vehicle: &Vehicle, index: usize) -> BackingVehicle {
    let passed = vehicle.after_stop.and_then(|after| {
        let after = usize::try_from(after).ok()?;
        Some(PassedStop {
            name: direction.stops.get(after)?.name.clone(),
            stops_away: u32::try_from(index.checked_sub(after)?).ok()?,
        })
    });
    BackingVehicle {
        plate: vehicle.plate.clone(),
        position: vehicle.position,
        position_age_s: vehicle.position_age_s,
        speed: vehicle.speed,
        passed,
    }
}

impl Memory {
    fn check_direction(&mut self, direction: &mut Direction, at: SiteTime) {
        let stalled: HashMap<String, Option<u32>> = direction
            .vehicles
            .iter()
            .map(|v| (v.plate.clone(), self.stalled_minutes(v, at)))
            .collect();
        for stop in &mut direction.stops {
            let backing = stop.vehicle_plate.as_ref().and_then(|p| stalled.get(p));
            let trip = self.record(&direction.route_id, stop, at);
            stop.check = match backing {
                Some(&stalled_minutes) => Check::Backed {
                    slip: trip.and_then(Trip::slip),
                    stalled_minutes,
                },
                None => Check::NoVehicle,
            };
        }
    }

    /// Whole minutes `vehicle` has neither passed a **Stop** nor moved
    /// [`STILL_M`], once that reaches [`STALL_FLOOR_S`]. `at` is when the
    /// site answered.
    fn stalled_minutes(&mut self, vehicle: &Vehicle, at: SiteTime) -> Option<u32> {
        let reported = at.minus(vehicle.position_age_s);
        let Some(after_stop) = vehicle.after_stop else {
            self.standing.remove(&vehicle.plate);
            return None;
        };
        let still = self.standing.get(&vehicle.plate).filter(|s| {
            s.after_stop == after_stop && metres(s.position, vehicle.position) < STILL_M
        });
        let Some(still) = still else {
            let start = Standstill {
                after_stop,
                position: vehicle.position,
                since: reported,
            };
            self.standing.insert(vehicle.plate.clone(), start);
            return None;
        };
        let seconds = reported.since(still.since);
        if seconds < STALL_FLOOR_S {
            return None;
        }
        u32::try_from(seconds / 60).ok()
    }

    /// Adds the ETA of `stop` to its **Trip**, which starts over when
    /// another **Vehicle** is tied to it and ends when no bus is coming.
    fn record(&mut self, route_id: &RouteId, stop: &RouteStop, at: SiteTime) -> Option<&Trip> {
        let key = TripKey {
            route_id: route_id.clone(),
            stop_id: stop.stop_id.clone(),
        };
        if !stop.eta.is_live() {
            self.trips.remove(&key);
            return None;
        }
        let trip = self.trips.entry(key).or_insert_with(|| Trip {
            plate: stop.vehicle_plate.clone(),
            reads: Vec::new(),
        });
        if trip.plate != stop.vehicle_plate {
            trip.plate.clone_from(&stop.vehicle_plate);
            trip.reads.clear();
        }
        trip.add(Read {
            at,
            eta: stop.eta.clone(),
        });
        Some(trip)
    }
}

impl Trip {
    /// Keeps `read` unless it is no newer than the last read or says the
    /// same.
    fn add(&mut self, read: Read) {
        if let Some(last) = self.reads.last() {
            let same = last.eta == read.eta && last.predicted() == read.predicted();
            if read.at <= last.at || same {
                return;
            }
        }
        self.reads.push(read);
    }

    /// The **ETA slip** from the first countdown to the last, once it
    /// reaches [`SLIP_FLOOR_MIN`].
    fn slip(&self) -> Option<Slip> {
        let predicted: Vec<i64> = self.reads.iter().filter_map(Read::predicted).collect();
        let (&first, &last) = (predicted.first()?, predicted.last()?);
        if last - first < SLIP_FLOOR_MIN {
            return None;
        }
        let mut latest = first;
        let mut times = 0;
        for &p in &predicted {
            if p > latest {
                latest = p;
                times += 1;
            }
        }
        Some(Slip {
            times,
            minutes: u32::try_from(last - first).ok()?,
        })
    }
}

/// The distance between `a` and `b` in metres, close enough for tens of
/// metres.
fn metres(a: Point, b: Point) -> f64 {
    const EARTH_M: f64 = 6_371_000.0;
    let mid_lat = f64::midpoint(a.lat, b.lat).to_radians();
    let x = (b.lon - a.lon).to_radians() * mid_lat.cos();
    let y = (b.lat - a.lat).to_radians();
    EARTH_M * x.hypot(y)
}
