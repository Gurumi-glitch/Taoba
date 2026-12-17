use super::schedule::Timer;
use std::{
    future::Future,
    pin::Pin,
    time::Duration, //
};

const NEVER_ADVANCED_AFTER: Duration = Duration::from_secs(10);
const GIVE_UP_AFTER: Duration = Duration::from_secs(30);
const POLL_SPACING: Duration = Duration::from_millis(1);

#[derive(Default)]
pub struct FakeClock {
    time: std::sync::Mutex<FakeTime>,
    ticks: tokio::sync::Notify,
}

#[derive(Default)]
struct FakeTime {
    now: Duration,
    sleepers: Vec<Duration>,
    changes: u64,
}

#[derive(Clone, Copy, PartialEq)]
struct Wake {
    at: Duration,
    changes: u64,
}

impl Timer for FakeClock {
    fn now(&self) -> Duration {
        self.time.lock().unwrap().now
    }

    fn sleep_until(&self, at: Duration) -> Pin<Box<dyn Future<Output = ()> + Send + '_>> {
        Box::pin(async move {
            let _asleep = Asleep::new(self, at);
            let woken = async {
                let mut tick = self.ticks.notified();
                while self.now() < at {
                    tick.await;
                    tick = self.ticks.notified();
                }
            };
            let in_time = tokio::time::timeout(NEVER_ADVANCED_AFTER, woken).await;
            assert!(
                in_time.is_ok(),
                "a fake clock sleep until {at:?} was not woken within {NEVER_ADVANCED_AFTER:?}: \
                 nothing advances this clock, or the test waits for a task that never sleeps"
            );
        })
    }
}

struct Asleep<'a> {
    clock: &'a FakeClock,
    until: Duration,
}

impl<'a> Asleep<'a> {
    fn new(clock: &'a FakeClock, until: Duration) -> Self {
        let mut time = clock.time.lock().unwrap();
        time.sleepers.push(until);
        time.changes += 1;
        Asleep { clock, until }
    }
}

impl Drop for Asleep<'_> {
    fn drop(&mut self) {
        let mut time = self.clock.time.lock().unwrap();
        let i = time.sleepers.iter().position(|s| *s == self.until).unwrap();
        time.sleepers.swap_remove(i);
        time.changes += 1;
    }
}

impl FakeClock {
    pub async fn sleep_s(&self, seconds: u64) {
        let at = self.now() + Duration::from_secs(seconds);
        self.sleep_until(at).await;
    }

    pub fn advance_to(&self, at: Duration) {
        self.time.lock().unwrap().now = at;
        self.ticks.notify_waiters();
    }

    fn next_wake(&self, tasks: usize) -> Option<Wake> {
        let time = self.time.lock().unwrap();
        let asleep = time.sleepers.iter().filter(|s| **s > time.now).count();
        if asleep < tasks {
            return None;
        }
        let at = time.sleepers.iter().min().copied()?;
        Some(Wake {
            at,
            changes: time.changes,
        })
    }
}

pub async fn side_by_side<A, B>(
    clock: &FakeClock,
    a: impl Future<Output = A>,
    b: impl Future<Output = B>,
) -> (A, B) {
    let running = std::cell::Cell::new(2);
    let a = Box::pin(async {
        let output = a.await;
        running.set(running.get() - 1);
        output
    });
    let b = Box::pin(async {
        let output = b.await;
        running.set(running.get() - 1);
        output
    });
    #[expect(
        clippy::disallowed_methods,
        reason = "a hang guard bounds real time, which the fake clock cannot"
    )]
    let drive = async {
        let give_up = std::time::Instant::now() + GIVE_UP_AFTER;
        let mut seen = None;
        while running.get() > 0 {
            assert!(std::time::Instant::now() < give_up, "a task never slept");
            let wake = clock.next_wake(running.get());
            if let Some(settled) = wake.filter(|w| seen == Some(*w)) {
                clock.advance_to(settled.at);
            }
            seen = wake;
            tokio::task::yield_now().await;
        }
    };
    let (a, b, ()) = tokio::join!(a, b, drive);
    (a, b)
}

#[expect(
    clippy::disallowed_methods,
    reason = "a test's deadline polls in real time, which the fake clock cannot"
)]
pub async fn until<F: Future<Output = bool>>(
    what: &str,
    within: Duration,
    mut done: impl FnMut() -> F,
) {
    let polled = async {
        while !done().await {
            tokio::time::sleep(POLL_SPACING).await;
        }
    };
    let in_time = tokio::time::timeout(within, polled).await;
    assert!(in_time.is_ok(), "{what} did not happen within {within:?}");
}
