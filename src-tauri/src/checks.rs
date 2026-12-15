use crate::domain::{
    BackingVehicle,
    Check,
    Direction,
    DirectionKey,
    Eta,
    EtaRead,
    Evidence,
    Leg,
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

const SLIP_FLOOR_MIN: i64 = 2;
const STILL_M: f64 = 50.0;
const STALL_FLOOR_S: i64 = 180;
const UNWATCHED_AFTER_S: i64 = 300;

#[derive(Default)]
pub struct Checks {
    memory: Mutex<Memory>,
}

#[derive(Default)]
struct Memory {
    trips: HashMap<TripKey, Trip>,
    standing: HashMap<String, Standstill>,
}

struct Standstill {
    after_stop: u32,
    position: Point,
    since: SiteTime,
    seen: SiteTime,
}

#[derive(PartialEq, Eq, Hash)]
struct TripKey {
    route_id: RouteId,
    stop_id: StopId,
}

struct Trip {
    plate: Option<String>,
    seen: SiteTime,
    reads: Vec<Read>,
}

struct Read {
    at: SiteTime,
    eta: Eta,
}

impl Read {
    fn predicted(&self) -> Option<i64> {
        match self.eta {
            Eta::Minutes { value } => Some(self.at.minutes() + i64::from(value)),
            _ => None,
        }
    }
}

impl Checks {
    pub fn check(&self, route: &mut Route) {
        let mut memory = self.memory.lock().unwrap_or_else(PoisonError::into_inner);
        let at = route.site_time;
        let stalled: HashMap<String, Option<u32>> = route
            .directions
            .iter()
            .flat_map(|d| &d.vehicles)
            .map(|v| (v.plate.clone(), memory.stalled_minutes(v, at)))
            .collect();
        for direction in &mut route.directions {
            memory.check_direction(direction, &stalled, at);
        }
    }

    pub fn evidence(
        &self,
        route: &Route,
        key: &DirectionKey,
        stop_id: &StopId,
    ) -> Option<Evidence> {
        let stops_there = |d: &&Direction| {
            d.route_id == key.route_id && d.stops.iter().any(|s| &s.stop_id == stop_id)
        };
        let direction = route
            .directions
            .iter()
            .find(|d| key.names(&d.route_id, d.leg))
            .or_else(|| route.directions.iter().find(stops_there))?;
        let index = direction.stops.iter().position(|s| &s.stop_id == stop_id)?;
        let stop = &direction.stops[index];
        let vehicle = stop
            .vehicle_plate
            .as_ref()
            .filter(|_| matches!(stop.check, Check::Backed { .. }))
            .and_then(|plate| backing_vehicle(route, plate, Boarding { direction, index }));
        let memory = self.memory.lock().unwrap_or_else(PoisonError::into_inner);
        let key = TripKey {
            route_id: key.route_id.clone(),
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

#[derive(Clone, Copy)]
struct Boarding<'a> {
    direction: &'a Direction,
    index: usize,
}

fn backing_vehicle(route: &Route, plate: &str, at: Boarding) -> Option<BackingVehicle> {
    let (on, vehicle) = route.directions.iter().find_map(|d| {
        let vehicle = d.vehicles.iter().find(|v| v.plate == plate)?;
        Some((d, vehicle))
    })?;
    let passed = vehicle.after_stop.and_then(|after| {
        let after = usize::try_from(after).ok()?;
        let index = at.index + stops_before(on, at.direction)?;
        Some(PassedStop {
            name: on.stops.get(after)?.name.clone(),
            stops_away: u32::try_from(index.checked_sub(after)?).ok()?,
        })
    });
    Some(BackingVehicle {
        plate: vehicle.plate.clone(),
        position: vehicle.position,
        position_age_s: vehicle.position_age_s,
        speed_kmh: vehicle.speed_kmh,
        accessible: vehicle.accessible,
        passed,
    })
}

fn stops_before(on: &Direction, to: &Direction) -> Option<usize> {
    if std::ptr::eq(on, to) {
        return Some(0);
    }
    let turns = on.route_id == to.route_id && on.leg == Some(Leg::Out) && to.leg == Some(Leg::Back);
    if !turns {
        return None;
    }
    let shared = on.stops.last()?.stop_id == to.stops.first()?.stop_id;
    Some(on.stops.len() - usize::from(shared))
}

impl Memory {
    fn check_direction(
        &mut self,
        direction: &mut Direction,
        stalled: &HashMap<String, Option<u32>>,
        at: SiteTime,
    ) {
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

    fn stalled_minutes(&mut self, vehicle: &Vehicle, at: SiteTime) -> Option<u32> {
        let reported = at.minus(vehicle.position_age_s);
        let Some(after_stop) = vehicle.after_stop else {
            self.standing.remove(&vehicle.plate);
            return None;
        };
        let still = self.standing.get_mut(&vehicle.plate).filter(|s| {
            s.after_stop == after_stop
                && s.position.metres_to(vehicle.position) < STILL_M
                && !unwatched(s.seen, at)
        });
        let Some(still) = still else {
            let start = Standstill {
                after_stop,
                position: vehicle.position,
                since: reported,
                seen: at,
            };
            self.standing.insert(vehicle.plate.clone(), start);
            return None;
        };
        still.seen = at;
        let seconds = reported.since(still.since);
        if seconds < STALL_FLOOR_S {
            return None;
        }
        u32::try_from(seconds / 60).ok()
    }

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
            seen: at,
            reads: Vec::new(),
        });
        if unwatched(trip.seen, at)
            || trip.plate != stop.vehicle_plate
            || trip.starts_new_trip(&stop.eta)
        {
            trip.plate.clone_from(&stop.vehicle_plate);
            trip.reads.clear();
        }
        trip.seen = at;
        trip.add(Read {
            at,
            eta: stop.eta.clone(),
        });
        Some(trip)
    }
}

fn unwatched(seen: SiteTime, at: SiteTime) -> bool {
    at.since(seen) > UNWATCHED_AFTER_S
}

impl Trip {
    fn add(&mut self, read: Read) {
        if let Some(last) = self.reads.last() {
            let same = last.eta == read.eta && last.predicted() == read.predicted();
            if read.at <= last.at || same {
                return;
            }
        }
        self.reads.push(read);
    }

    fn starts_new_trip(&self, eta: &Eta) -> bool {
        let at_stop = self.reads.last().is_some_and(|r| r.eta == Eta::AtStop);
        at_stop && matches!(eta, Eta::Minutes { .. })
    }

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
