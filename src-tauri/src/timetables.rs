use crate::{
    domain::{
        RouteGroup,
        Timetable, //
    },
    ebus, //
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
    kept: Mutex<HashMap<String, Kept>>,
}

struct Kept {
    date: String,
    timetable: Timetable,
}

impl Timetables {
    pub async fn of_day(
        &self,
        ebus: &ebus::Client,
        group: &RouteGroup,
        date: &str,
    ) -> Result<Timetable, ebus::Error> {
        if let Some(kept) = self.kept().get(&group.0).filter(|k| k.date == date) {
            return Ok(kept.timetable.clone());
        }
        let timetable = ebus.timetable(group, date).await?;
        let mut kept = self.kept();
        kept.retain(|_, k| k.date == date);
        let entry = Kept {
            date: date.to_owned(),
            timetable: timetable.clone(),
        };
        kept.insert(group.0.clone(), entry);
        Ok(timetable)
    }

    fn kept(&self) -> MutexGuard<'_, HashMap<String, Kept>> {
        self.kept.lock().unwrap_or_else(PoisonError::into_inner)
    }
}
