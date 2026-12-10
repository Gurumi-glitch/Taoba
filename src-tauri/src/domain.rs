//! Domain types the commands hand to the UI, named as in `GLOSSARY.md`.
use serde::{
    Deserialize,
    Serialize, //
};
use std::collections::BTreeSet;
use ts_rs::TS;

/// The site's `stop_id` of one **Stop**.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct StopId(pub String);

/// The site's `station_id`, which names a **Pole**, not a **Station**.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct PoleId(pub String);

/// The site's `routeId`: one **Direction** of a **Route**.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RouteId(pub String);

/// A **Station**: its **Poles** and one [`Row`] per **Direction** that stops
/// there.
#[derive(Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub struct Station {
    name: String,
    poles: Vec<Pole>,
    /// Sorted by [`Eta::order`]; one per [`RouteId`], the next **Trip** only.
    rows: Vec<Row>,
}

impl Station {
    /// Sorts `rows`, keeps the first row of each [`RouteId`], and letters
    /// the `poles` A, B, C… in their order when there is more than one.
    pub fn new(name: String, mut poles: Vec<Pole>, mut rows: Vec<Row>) -> Self {
        rows.sort_by_key(|row| row.eta.order());
        let mut seen = BTreeSet::new();
        rows.retain(|row| seen.insert(row.route_id.0.clone()));
        if poles.len() > 1 {
            for (letter, pole) in ('A'..='Z').zip(&mut poles) {
                pole.letter = Some(letter);
            }
        }
        Station { name, poles, rows }
    }
}

/// A place on the map, in WGS 84 degrees.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct Point {
    pub lat: f64,
    pub lon: f64,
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
    /// The number riders read, such as `1` or `5057A`.
    pub route_no: String,
    /// Where this **Direction** ends.
    pub destination: String,
    /// The **Pole** whose **Stop** this row's time is for.
    pub pole: PoleId,
    pub eta: Eta,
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
    /// 今日停駛: no service today.
    Suspended,
    /// 無資料: the site gave no time, or one the app does not know.
    NoData,
}

impl Eta {
    /// Parses the site's Chinese time text, such as `5分`, `即將進站` or `16:03`.
    pub fn parse(text: &str) -> Self {
        let text = text.trim();
        if text.contains("未營運") || text.contains("停駛") {
            Eta::Suspended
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

    /// The list order: countdowns ascending, then **Scheduled times**
    /// ascending, then 末班已過 and 今日停駛, then 無資料.
    pub fn order(&self) -> (u8, u32) {
        match self {
            Eta::AtStop => (0, 0),
            Eta::Arriving => (1, 0),
            Eta::Minutes { value } => (2, *value),
            Eta::Scheduled { hour, minute } => (3, hour * 60 + minute),
            Eta::LastBusGone | Eta::Suspended => (4, 0),
            Eta::NoData => (5, 0),
        }
    }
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
