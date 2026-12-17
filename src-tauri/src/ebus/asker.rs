use std::{
    future::Future,
    sync::{
        Arc,
        atomic::{
            AtomicBool,
            Ordering::SeqCst, //
        }, //
    },
};

tokio::task_local! {
    static ASKER: Arc<Asker>;
}

#[derive(Default)]
pub struct Asker {
    left: AtomicBool,
}

impl Asker {
    pub fn leave(&self) {
        self.left.store(true, SeqCst);
    }

    pub(super) fn has_left(&self) -> bool {
        self.left.load(SeqCst)
    }
}

pub async fn asking<F: Future>(asker: Arc<Asker>, work: F) -> F::Output {
    ASKER.scope(asker, work).await
}

pub(super) fn current() -> Arc<Asker> {
    ASKER.try_with(Arc::clone).unwrap_or_default()
}
