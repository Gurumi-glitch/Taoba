use super::Error;
use crate::domain::Priority;
use futures_util::future;
use std::{
    collections::VecDeque,
    future::Future,
    pin::{
        Pin,
        pin, //
    },
    sync::{
        Arc,
        Mutex,
        PoisonError, //
    },
    time::Duration, //
};
use tokio::sync::Notify;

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

pub struct SystemClock;

impl Timer for SystemClock {
    fn now(&self) -> Duration {
        clock_reading()
    }

    fn sleep_until(&self, at: Duration) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(tokio::time::sleep(at.saturating_sub(self.now())))
    }
}

#[cfg(any(target_os = "linux", target_os = "android"))]
fn clock_reading() -> Duration {
    let now = rustix::time::clock_gettime(rustix::time::ClockId::Boottime);
    Duration::try_from(now).unwrap_or_default()
}

#[cfg(not(any(target_os = "linux", target_os = "android")))]
#[expect(
    clippy::disallowed_methods,
    reason = "std has no clock that counts sleep there, and the app ships only for Linux and Android"
)]
fn clock_reading() -> Duration {
    static FIRST: std::sync::LazyLock<std::time::Instant> =
        std::sync::LazyLock::new(std::time::Instant::now);
    FIRST.elapsed()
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

    pub(super) fn waits(self) -> bool {
        !matches!(self, Purpose::TripChange)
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

    pub async fn slot(&self, lead: &Lead) -> Result<(), Error> {
        self.slot_while(lead, || true).await
    }

    pub async fn slot_while(&self, lead: &Lead, needed: impl Fn() -> bool) -> Result<(), Error> {
        while needed() {
            let raised = pin!(lead.raised.notified());
            let purpose = lead.purpose();
            let Some(free_at) = self.take(purpose) else {
                return Ok(());
            };
            if !purpose.waits() {
                tracing::debug!("{purpose:?} request skipped: no slot until {free_at:?}");
                return Err(Error::Busy);
            }
            tracing::debug!("{purpose:?} request waits until {free_at:?}");
            future::select(self.clock.sleep_until(free_at), raised).await;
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

pub struct Lead {
    purpose: Mutex<Purpose>,
    raised: Notify,
}

impl Lead {
    pub fn new(purpose: Purpose) -> Self {
        Lead {
            purpose: Mutex::new(purpose),
            raised: Notify::new(),
        }
    }

    pub fn purpose(&self) -> Purpose {
        *self.purpose.lock().unwrap_or_else(PoisonError::into_inner)
    }

    pub fn raise(&self, to: Purpose) {
        let mut purpose = self.purpose.lock().unwrap_or_else(PoisonError::into_inner);
        let both_wait = to.waits() && purpose.waits();
        if !(both_wait && to.limit() > purpose.limit()) {
            return;
        }
        *purpose = to;
        self.raised.notify_waiters();
    }
}

#[cfg(test)]
mod tests {
    use super::{
        Lead,
        Purpose,
        SystemClock,
        Timer, //
    };
    use std::time::Duration;

    #[test]
    fn a_trip_change_neither_takes_nor_gives_up_a_lead() {
        let lead = Lead::new(Purpose::TripChange);
        lead.raise(Purpose::Tap);
        assert!(matches!(lead.purpose(), Purpose::TripChange));

        let lead = Lead::new(Purpose::CrossCheck);
        lead.raise(Purpose::TripChange);
        assert!(matches!(lead.purpose(), Purpose::CrossCheck));
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    fn boottime() -> Duration {
        let now = rustix::time::clock_gettime(rustix::time::ClockId::Boottime);
        Duration::try_from(now).unwrap()
    }

    #[cfg(any(target_os = "linux", target_os = "android"))]
    #[test]
    fn system_clock_reads_the_clock_that_counts_device_sleep() {
        let before = boottime();
        let now = SystemClock.now();
        let after = boottime();
        assert!(
            before <= now && now <= after,
            "{before:?} {now:?} {after:?}"
        );
    }

    #[tokio::test]
    async fn system_clock_sleeps_until_its_own_reading() {
        let at = SystemClock.now() + Duration::from_millis(20);
        let limit = Duration::from_secs(5);
        tokio::time::timeout(limit, SystemClock.sleep_until(at))
            .await
            .unwrap();
        assert!(SystemClock.now() >= at);
    }
}
