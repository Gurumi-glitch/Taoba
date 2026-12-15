use super::schedule::Timer;
use std::{
    future::Future,
    pin::Pin,
    time::Duration, //
};

const NEVER_ADVANCED_AFTER: Duration = Duration::from_secs(10);

#[derive(Default)]
pub struct FakeClock {
    time: std::sync::Mutex<FakeTime>,
    ticks: tokio::sync::Notify,
}

#[derive(Default)]
struct FakeTime {
    now: Duration,
    sleepers: Vec<Duration>,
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
        clock.time.lock().unwrap().sleepers.push(until);
        Asleep { clock, until }
    }
}

impl Drop for Asleep<'_> {
    fn drop(&mut self) {
        let mut time = self.clock.time.lock().unwrap();
        let i = time.sleepers.iter().position(|s| *s == self.until).unwrap();
        time.sleepers.swap_remove(i);
    }
}

impl FakeClock {
    pub fn advance_to(&self, at: Duration) {
        self.time.lock().unwrap().now = at;
        self.ticks.notify_waiters();
    }

    pub fn sleeps_until(&self, at: Duration) -> bool {
        self.time.lock().unwrap().sleepers.contains(&at)
    }

    fn next_wake(&self, tasks: usize) -> Option<Duration> {
        let time = self.time.lock().unwrap();
        let asleep = time.sleepers.iter().filter(|s| **s > time.now).count();
        if asleep < tasks {
            return None;
        }
        time.sleepers.iter().min().copied()
    }
}

pub async fn side_by_side(
    clock: &FakeClock,
    a: impl Future<Output = ()>,
    b: impl Future<Output = ()>,
) {
    let running = std::cell::Cell::new(2);
    let a = async {
        a.await;
        running.set(running.get() - 1);
    };
    let b = async {
        b.await;
        running.set(running.get() - 1);
    };
    #[expect(
        clippy::disallowed_methods,
        reason = "a hang guard bounds real time, which the fake clock cannot"
    )]
    let drive = async {
        let give_up = std::time::Instant::now() + Duration::from_secs(30);
        while running.get() > 0 {
            assert!(std::time::Instant::now() < give_up, "a task never slept");
            if let Some(at) = clock.next_wake(running.get()) {
                clock.advance_to(at);
            }
            tokio::task::yield_now().await;
        }
    };
    tokio::join!(a, b, drive);
}
