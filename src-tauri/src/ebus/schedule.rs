use crate::domain::Priority;
use std::{
    future::Future,
    pin::Pin,
    time::Duration, //
};

const MAX_REQUESTS_PER_WINDOW: usize = 12;
pub(super) const WINDOW: Duration = Duration::from_secs(60);
const REQUESTS_PER_TAP: usize = 2;
const TAPS_KEPT_FREE: usize = 2;
const TAP_RESERVE: usize = REQUESTS_PER_TAP * TAPS_KEPT_FREE;
const TRIP_CHANGE_RESERVE: usize = TAP_RESERVE;
const CROSS_CHECK_RESERVE: usize = 6;
const SLEEP_STEP: Duration = Duration::from_secs(1);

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
        Box::pin(sleep_until_reading(clock_reading, at, SLEEP_STEP))
    }
}

#[expect(
    clippy::disallowed_methods,
    reason = "the one wait on tokio's clock, which does not count device sleep, so each step is short and the reading is taken again"
)]
async fn sleep_until_reading(read: impl Fn() -> Duration, at: Duration, step: Duration) {
    loop {
        let left = at.saturating_sub(read());
        if left.is_zero() {
            return;
        }
        tokio::time::sleep(left.min(step)).await;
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

#[cfg(test)]
mod tests {
    use super::{
        SystemClock,
        Timer,
        sleep_until_reading, //
    };
    use std::{
        sync::{
            Arc,
            Mutex, //
        },
        time::Duration, //
    };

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

    #[tokio::test]
    async fn a_sleep_ends_within_a_step_once_a_device_sleep_carries_the_reading_past_its_end() {
        let reading = Arc::new(Mutex::new(Duration::ZERO));
        let read = || *reading.lock().unwrap();
        let step = Duration::from_millis(10);
        let sleep = sleep_until_reading(read, Duration::from_secs(120), step);
        let device_sleeps = async {
            tokio::task::yield_now().await;
            *reading.lock().unwrap() = Duration::from_secs(120);
        };
        let limit = Duration::from_secs(1);

        let woke = tokio::time::timeout(limit, async { tokio::join!(sleep, device_sleeps) }).await;

        assert!(
            woke.is_ok(),
            "a wait the device slept 120 s through was still asleep {limit:?} later"
        );
    }
}
