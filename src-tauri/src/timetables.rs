use crate::{
    domain::{
        RouteGroup,
        SiteDate,
        Timetable, //
    },
    ebus::{
        self,
        schedule::Purpose, //
    },
};
use std::{
    collections::HashMap,
    sync::{
        Mutex,
        MutexGuard,
        PoisonError, //
    },
};

#[derive(Default)]
pub struct Timetables {
    kept: Mutex<HashMap<RouteGroup, Kept>>,
}

struct Kept {
    date: SiteDate,
    timetable: Timetable,
}

impl Timetables {
    pub async fn of_day(
        &self,
        ebus: &ebus::Client,
        group: &RouteGroup,
        date: &SiteDate,
        purpose: Purpose,
    ) -> Result<Timetable, ebus::Error> {
        if let Some(kept) = self.kept().get(group).filter(|k| k.date == *date) {
            return Ok(kept.timetable.clone());
        }
        let timetable = ebus.timetable(group, date, purpose).await?;
        let mut kept = self.kept();
        kept.retain(|_, k| k.date == *date);
        let entry = Kept {
            date: date.clone(),
            timetable: timetable.clone(),
        };
        kept.insert(group.clone(), entry);
        Ok(timetable)
    }

    fn kept(&self) -> MutexGuard<'_, HashMap<RouteGroup, Kept>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
