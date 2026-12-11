//! Near [`CAP`], cross-checks wait first, trip changes next, refreshes last.
use std::{
    collections::VecDeque,
    future::Future,
    pin::Pin,
    sync::{
        Arc,
        Mutex,
        PoisonError, //
    },
    time::Duration, //
};

const CAP: usize = 12;
const WINDOW: Duration = Duration::from_secs(60);
/// Slots trip changes leave free for refreshes: enough for the next two
/// 20 s refreshes of a screen that sends two requests each.
const TRIP_CHANGE_RESERVE: usize = 4;
const CROSS_CHECK_RESERVE: usize = 6;

/// Time since start, as the scheduler and the live cache count it.
pub trait Timer: Send + Sync {
    fn now(&self) -> Duration;
    fn sleep_until(&self, at: Duration) -> Pin<Box<dyn Future<Output = ()> + Send + '_>>;
}

pub struct SystemClock {
    start: tokio::time::Instant,
}

impl Default for SystemClock {
    fn default() -> Self {
        SystemClock {
            start: tokio::time::Instant::now(),
        }
    }
}

impl Timer for SystemClock {
    fn now(&self) -> Duration {
        self.start.elapsed()
    }

    fn sleep_until(&self, at: Duration) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(tokio::time::sleep_until(self.start + at))
    }
}

#[derive(Debug, Clone, Copy)]
pub enum Purpose {
    /// A screen's 20 s refresh, or a fetch the rider asked for.
    Refresh,
    TripChange,
    CrossCheck,
}

impl Purpose {
    /// Sends while fewer than this were sent in the last [`WINDOW`].
    fn limit(self) -> usize {
        match self {
            Purpose::Refresh => CAP,
            Purpose::TripChange => CAP - TRIP_CHANGE_RESERVE,
            Purpose::CrossCheck => CAP - CROSS_CHECK_RESERVE,
        }
    }
}

pub struct Schedule {
    clock: Arc<dyn Timer>,
    /// When each request of the last [`WINDOW`] was sent, oldest first.
    sent: Mutex<VecDeque<Duration>>,
}

impl Schedule {
    pub fn new(clock: Arc<dyn Timer>) -> Self {
        Schedule {
            clock,
            sent: Mutex::default(),
        }
    }

    pub fn now(&self) -> Duration {
        self.clock.now()
    }

    /// Waits until `purpose` may send, and counts the request as sent.
    pub async fn slot(&self, purpose: Purpose) {
        while let Some(free_at) = self.take(purpose) {
            tracing::debug!("{purpose:?} request waits until {free_at:?}");
            self.clock.sleep_until(free_at).await;
        }
    }

    pub fn is_free(&self, purpose: Purpose) -> bool {
        let now = self.clock.now();
        let sent = self.sent.lock().unwrap_or_else(PoisonError::into_inner);
        let recent = sent.iter().filter(|at| now < **at + WINDOW).count();
        recent < purpose.limit()
    }

    /// Counts a request for `purpose` as sent now and returns `None`, or,
    /// when it may not go yet, returns when it may.
    fn take(&self, purpose: Purpose) -> Option<Duration> {
        let now = self.clock.now();
        let mut sent = self.sent.lock().unwrap_or_else(PoisonError::into_inner);
        while sent.front().is_some_and(|at| *at + WINDOW <= now) {
            sent.pop_front();
        }
        let limit = purpose.limit();
        if sent.len() < limit {
            sent.push_back(now);
            return None;
        }
        Some(sent[sent.len() - limit] + WINDOW)
    }
}
