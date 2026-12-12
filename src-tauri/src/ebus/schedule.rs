use super::Error;
use crate::domain::Priority;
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

const MAX_REQUESTS_PER_WINDOW: usize = 12;
const WINDOW: Duration = Duration::from_secs(60);
const REQUESTS_PER_TAP: usize = 2;
const TAPS_KEPT_FREE: usize = 2;
const TAP_RESERVE: usize = REQUESTS_PER_TAP * TAPS_KEPT_FREE;
const TRIP_CHANGE_RESERVE: usize = TAP_RESERVE;
const CROSS_CHECK_RESERVE: usize = 6;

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
    Tap,
    Refresh,
    TripChange,
    CrossCheck,
}

impl Purpose {
    pub(super) fn limit(self) -> usize {
        const { assert!(CROSS_CHECK_RESERVE > TRIP_CHANGE_RESERVE) };
        match self {
            Purpose::Tap => MAX_REQUESTS_PER_WINDOW,
            Purpose::Refresh => MAX_REQUESTS_PER_WINDOW - TAP_RESERVE,
            Purpose::TripChange => MAX_REQUESTS_PER_WINDOW - TRIP_CHANGE_RESERVE,
            Purpose::CrossCheck => MAX_REQUESTS_PER_WINDOW - CROSS_CHECK_RESERVE,
        }
    }

    pub(super) fn can_wait_for(self, leader: Purpose) -> bool {
        leader.limit() >= self.limit()
    }
}

impl From<Priority> for Purpose {
    fn from(priority: Priority) -> Self {
        match priority {
            Priority::Tap => Purpose::Tap,
            Priority::Poll => Purpose::Refresh,
        }
    }
}

pub struct Schedule {
    clock: Arc<dyn Timer>,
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

    pub async fn slot(&self, purpose: Purpose) -> Result<(), Error> {
        self.slot_while(purpose, || true).await
    }

    pub async fn slot_while(
        &self,
        purpose: Purpose,
        needed: impl Fn() -> bool,
    ) -> Result<(), Error> {
        while needed() {
            let Some(free_at) = self.take(purpose) else {
                return Ok(());
            };
            if matches!(purpose, Purpose::TripChange) {
                tracing::debug!("{purpose:?} request skipped: no slot until {free_at:?}");
                return Err(Error::Busy);
            }
            tracing::debug!("{purpose:?} request waits until {free_at:?}");
            self.clock.sleep_until(free_at).await;
        }
        Ok(())
    }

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
