use crate::ebus::{
    self,
    asker::{
        Asker,
        asking, //
    }, //
};
use serde::Deserialize;
use std::{
    collections::{
        BTreeSet,
        HashMap, //
    },
    future::Future,
    sync::{
        Arc,
        Mutex,
        MutexGuard,
        PoisonError, //
    },
};
use ts_rs::TS;

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Deserialize, TS)]
#[ts(export, export_to = "ipc.ts")]
pub struct RequestId(pub u32);

#[derive(Default)]
pub struct Requests {
    asked: Mutex<Asked>,
}

#[derive(Default)]
struct Asked {
    running: HashMap<RequestId, Arc<Asker>>,
    cancelled_early: BTreeSet<RequestId>,
    last_started: Option<RequestId>,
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
        if let Some(asker) = asked.running.get(&id) {
            asker.leave();
        } else if asked.last_started.is_none_or(|last| id > last) {
            asked.cancelled_early.insert(id);
        }
    }

    fn start(&self, id: RequestId) -> Option<Running<'_>> {
        let mut asked = self.lock();
        let last = asked.last_started.map_or(id, |last| last.max(id));
        asked.last_started = Some(last);
        let cancelled = asked.cancelled_early.remove(&id);
        asked.cancelled_early.retain(|early| *early > last);
        if cancelled {
            return None;
        }
        let screen = Arc::<Asker>::default();
        asked.running.insert(id, Arc::clone(&screen));
        Some(Running {
            requests: self,
            id,
            asker: screen,
        })
    }

    fn lock(&self) -> MutexGuard<'_, Asked> {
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
        self.requests.lock().running.remove(&self.id);
    }
}

#[cfg(test)]
mod tests {
    use super::{
        RequestId,
        Requests, //
    };
    use crate::ebus;

    fn id(n: u32) -> RequestId {
        RequestId(n)
    }

    fn remembered(requests: &Requests) -> usize {
        let asked = requests.lock();
        asked.running.len() + asked.cancelled_early.len()
    }

    async fn finish(requests: &Requests, n: u32) {
        let done = requests.run(id(n), async { Ok::<_, ebus::Error>(()) });
        done.await.unwrap();
    }

    #[tokio::test]
    async fn cancels_that_come_after_their_request_finished_are_forgotten() {
        let requests = Requests::default();

        for n in 0..100 {
            finish(&requests, n).await;
            requests.cancel(id(n));
        }

        assert_eq!(remembered(&requests), 0);
    }

    #[tokio::test]
    async fn a_cancel_for_a_request_that_never_started_is_forgotten_once_a_later_one_starts() {
        let requests = Requests::default();

        requests.cancel(id(0));
        finish(&requests, 1).await;

        assert_eq!(remembered(&requests), 0);
    }
}
