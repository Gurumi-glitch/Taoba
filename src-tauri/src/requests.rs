use futures_util::future::{
    AbortHandle,
    Abortable, //
};
use serde::Deserialize;
use std::{
    collections::HashMap,
    future::Future,
    sync::{
        Mutex,
        MutexGuard,
        PoisonError, //
    },
};
use ts_rs::TS;

#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RequestId(pub String);

#[derive(Debug, thiserror::Error)]
#[error("the screen that asked was left")]
pub struct Cancelled;

#[derive(Default)]
pub struct Requests {
    asked: Mutex<HashMap<RequestId, Asked>>,
}

enum Asked {
    Running(AbortHandle),
    CancelledBeforeStart,
}

impl Requests {
    pub async fn run<T, E: From<Cancelled>>(
        &self,
        id: RequestId,
        work: impl Future<Output = Result<T, E>>,
    ) -> Result<T, E> {
        let (handle, registration) = AbortHandle::new_pair();
        let _running = self.start(id, handle)?;
        Abortable::new(work, registration)
            .await
            .unwrap_or_else(|_| Err(Cancelled.into()))
    }

    pub fn cancel(&self, id: RequestId) {
        let mut asked = self.lock();
        if let Some(Asked::Running(handle)) = asked.get(&id) {
            handle.abort();
            return;
        }
        asked.insert(id, Asked::CancelledBeforeStart);
    }

    fn start(&self, id: RequestId, handle: AbortHandle) -> Result<Running<'_>, Cancelled> {
        let mut asked = self.lock();
        if let Some(Asked::CancelledBeforeStart) = asked.remove(&id) {
            return Err(Cancelled);
        }
        asked.insert(id.clone(), Asked::Running(handle));
        Ok(Running { requests: self, id })
    }

    fn lock(&self) -> MutexGuard<'_, HashMap<RequestId, Asked>> {
        self.asked.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

struct Running<'a> {
    requests: &'a Requests,
    id: RequestId,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        self.requests.lock().remove(&self.id);
    }
}
