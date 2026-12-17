use crate::ebus::{
    self,
    asker::{
        Asker,
        asking, //
    }, //
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    future::Future,
    sync::{
        Arc,
        Mutex,
        MutexGuard,
        PoisonError, //
    },
};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RequestId(pub String);

#[derive(Default)]
pub struct Requests {
    asked: Mutex<HashMap<RequestId, Asked>>,
}

enum Asked {
    Running(Arc<Asker>),
    CancelledBeforeStart,
}

impl Requests {
    pub async fn run<T, E: From<ebus::Error>>(
        &self,
        id: RequestId,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        let Some(running) = self.start(id) else {
            return Err(ebus::Error::Left.into());
        };
        asking(Arc::clone(&running.asker), work).await
    }

    pub fn cancel(&self, id: RequestId) {
        let mut asked = self.lock();
        if let Some(Asked::Running(asker)) = asked.get(&id) {
            asker.leave();
            return;
        }
        asked.insert(id, Asked::CancelledBeforeStart);
    }

    fn start(&self, id: RequestId) -> Option<Running<'_>> {
        let mut asked = self.lock();
        if let Some(Asked::CancelledBeforeStart) = asked.remove(&id) {
            return None;
        }
        let screen = Arc::<Asker>::default();
        asked.insert(id.clone(), Asked::Running(Arc::clone(&screen)));
        Some(Running {
            requests: self,
            id,
            asker: screen,
        })
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<RequestId, Asked>> {
        self.asked.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

struct Running<'a> {
    requests: &'a Requests,
    id: RequestId,
    asker: Arc<Asker>,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.requests.lock().remove(&self.id);
    }
}
