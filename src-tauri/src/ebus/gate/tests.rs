use super::{
    Answer,
    Gate,
    Lead,
    Reply,
    Sender, //
};
use crate::ebus::{
    Error,
    Request,
    fake_clock::{
        FakeClock,
        side_by_side,
        until, //
    },
    schedule::{
        Purpose,
        SystemClock,
        Timer, //
    }, //
};
use futures_util::future::join_all;
use serde_json::Value;
use std::{
    future::Future,
    sync::{
        Arc,
        Mutex, //
    },
    time::Duration, //
};

const ENDPOINT: &str = "api/live";
const SESSION: &str = "session";

fn live(name: &str) -> Request {
    Request::new(ENDPOINT, &name).unwrap()
}

fn read_text(answer: Answer<Value>) -> Result<Answer<String>, Error> {
    answer.read(|body| match body {
        Value::String(text) => Ok(text),
        _ => Err(Error::FormatChanged),
    })
}

struct Sent {
    at: Duration,
    what: String,
}

#[derive(Default)]
struct SiteState {
    sent: Vec<Sent>,
    session: Option<String>,
    loads: usize,
    latency: Duration,
    refusals: usize,
    failures: usize,
}

struct FakeSite {
    clock: Arc<dyn Timer>,
    state: Mutex<SiteState>,
}

impl FakeSite {
    fn new(clock: Arc<dyn Timer>, session: Option<&str>) -> Self {
        let state = SiteState {
            session: session.map(str::to_owned),
            ..SiteState::default()
        };
        FakeSite {
            clock,
            state: Mutex::new(state),
        }
    }

    fn lock(&self) -> std::sync::MutexGuard<'_, SiteState> {
        self.state.lock().unwrap()
    }

    fn answer_after(&self, latency: Duration) {
        self.lock().latency = latency;
    }

    fn fail_next(&self, posts: usize) {
        self.lock().failures = posts;
    }

    fn refuse_next(&self, posts: usize) {
        self.lock().refusals = posts;
    }

    async fn record(&self, what: String) {
        let at = self.clock.now();
        let latency = {
            let mut state = self.lock();
            state.sent.push(Sent { at, what });
            state.latency
        };
        self.clock.sleep_until(at + latency).await;
    }

    fn times_of(&self, what: &str) -> Vec<u64> {
        let state = self.lock();
        let sent = state.sent.iter().filter(|s| s.what == what);
        sent.map(|s| s.at.as_secs()).collect()
    }

    fn times(&self) -> Vec<u64> {
        let state = self.lock();
        let mut times: Vec<u64> = state.sent.iter().map(|s| s.at.as_secs()).collect();
        times.sort_unstable();
        times
    }
}

impl Sender for FakeSite {
    fn session(&self) -> Option<String> {
        self.lock().session.clone()
    }

    async fn load_session(&self) -> Result<(), Error> {
        self.record(SESSION.to_owned()).await;
        let mut state = self.lock();
        state.loads += 1;
        state.session = Some(format!("s{}", state.loads));
        Ok(())
    }

    async fn post(&self, request: &Request, session: Option<&str>) -> Result<Reply, Error> {
        self.record(request.key()).await;
        let mut state = self.lock();
        if state.refusals > 0 {
            state.refusals -= 1;
            return Ok(Reply::SessionExpired);
        }
        if state.session.as_deref() != session {
            return Ok(Reply::SessionExpired);
        }
        if state.failures > 0 {
            state.failures -= 1;
            return Err(Error::Unavailable);
        }
        Ok(Reply::Body(serde_json::from_str(&request.body).unwrap()))
    }

    async fn get(&self, endpoint: &str) -> Result<Value, Error> {
        self.record(endpoint.to_owned()).await;
        Ok(Value::Null)
    }
}

struct Rig {
    clock: Arc<FakeClock>,
    gate: Gate<FakeSite>,
}

impl Rig {
    fn with_session(session: Option<&str>) -> Self {
        let clock = Arc::<FakeClock>::default();
        let timer: Arc<dyn Timer> = Arc::<FakeClock>::clone(&clock);
        let site = FakeSite::new(Arc::clone(&timer), session);
        let gate = Gate::new(site, timer);
        Rig { clock, gate }
    }

    fn new() -> Self {
        Rig::with_session(Some("s0"))
    }

    fn at_launch() -> Self {
        Rig::with_session(None)
    }

    fn site(&self) -> &FakeSite {
        &self.gate.sender
    }

    async fn ask(&self, purpose: Purpose, name: &str) -> Result<Answer<String>, Error> {
        self.gate.ask(purpose, &live(name), read_text).await
    }

    async fn post(&self, purpose: Purpose, name: &str) -> Result<Value, Error> {
        self.gate.post(purpose, &live(name)).await
    }

    async fn spend(&self, requests: usize) {
        let now = self.clock.now().as_secs();
        let names: Vec<String> = (0..requests).map(|i| format!("spent {now} {i}")).collect();
        let posts = names.iter().map(|name| self.post(Purpose::Tap, name));
        for posted in join_all(posts).await {
            posted.unwrap();
        }
    }

    async fn run<T>(&self, work: impl Future<Output = T>) -> T {
        side_by_side(&self.clock, work, async {}).await.0
    }

    fn posts_of(&self, name: &str) -> Vec<u64> {
        self.site().times_of(&live(name).key())
    }

    fn loads(&self) -> Vec<u64> {
        self.site().times_of(SESSION)
    }
}

#[tokio::test]
async fn twelve_requests_in_any_60_s_session_loads_included() {
    let rig = Rig::at_launch();
    let taps = async {
        let names: Vec<String> = (0..12).map(|i| format!("R{i}")).collect();
        let asks = names.iter().map(|name| rig.ask(Purpose::Tap, name));
        for asked in join_all(asks).await {
            asked.unwrap();
        }
    };

    rig.run(taps).await;

    assert_eq!(rig.loads(), [0]);
    assert_eq!(rig.site().times(), [[0; 12].as_slice(), &[60]].concat());
}

#[tokio::test]
async fn a_tap_may_use_all_12() {
    let rig = Rig::new();
    let taps = async {
        rig.spend(11).await;
        rig.ask(Purpose::Tap, "T").await
    };

    rig.run(taps).await.unwrap();

    assert_eq!(rig.posts_of("T"), [0]);
}

#[tokio::test]
async fn a_refresh_waits_once_8_were_sent() {
    let rig = Rig::new();
    let asks = async {
        rig.spend(8).await;
        let (refresh, tap) =
            tokio::join!(rig.ask(Purpose::Refresh, "R"), rig.ask(Purpose::Tap, "T"));
        refresh.unwrap();
        tap.unwrap();
    };

    rig.run(asks).await;

    assert_eq!((rig.posts_of("R"), rig.posts_of("T")), (vec![60], vec![0]));
}

#[tokio::test]
async fn a_cross_check_waits_once_6_were_sent() {
    let rig = Rig::new();
    let asks = async {
        rig.spend(6).await;
        let (check, refresh) = tokio::join!(
            rig.ask(Purpose::CrossCheck, "C"),
            rig.ask(Purpose::Refresh, "R")
        );
        check.unwrap();
        refresh.unwrap();
    };

    rig.run(asks).await;

    assert_eq!((rig.posts_of("C"), rig.posts_of("R")), (vec![60], vec![0]));
}

#[tokio::test]
async fn a_trip_change_is_busy_once_8_were_sent() {
    let rig = Rig::new();
    rig.spend(7).await;
    let trip_changes = async {
        rig.post(Purpose::TripChange, "A").await.unwrap();
        rig.post(Purpose::TripChange, "B").await
    };

    let skipped = rig.run(trip_changes).await;

    assert_eq!(skipped.err(), Some(Error::Busy));
    assert_eq!((rig.posts_of("A"), rig.posts_of("B")), (vec![0], vec![]));
}

#[tokio::test]
async fn a_trip_change_sends_while_a_cross_check_waits() {
    let rig = Rig::new();
    rig.spend(6).await;
    let trip_change = async {
        rig.clock.sleep_s(1).await;
        rig.post(Purpose::TripChange, "T").await
    };

    let (check, changes) =
        side_by_side(&rig.clock, rig.ask(Purpose::CrossCheck, "C"), trip_change).await;

    check.unwrap();
    changes.unwrap();
    assert_eq!((rig.posts_of("C"), rig.posts_of("T")), (vec![60], vec![1]));
}

#[tokio::test]
async fn askers_of_one_request_in_flight_share_one_send() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(2));
    let second = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "R").await
    };
    let both = async { tokio::join!(rig.ask(Purpose::CrossCheck, "R"), second) };

    let (first, second) = rig.run(both).await;

    assert_eq!(first.unwrap().value, second.unwrap().value);
    assert_eq!(rig.posts_of("R"), [0]);
}

#[tokio::test]
async fn a_failed_send_reaches_every_asker() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(2));
    rig.site().fail_next(1);
    let second = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::CrossCheck, "R").await
    };
    let both = async { tokio::join!(rig.ask(Purpose::Tap, "R"), second) };

    let (first, second) = rig.run(both).await;

    assert_eq!(first.err(), Some(Error::Unavailable));
    assert_eq!(second.err(), Some(Error::Unavailable));
    assert_eq!(rig.posts_of("R"), [0]);
}

#[tokio::test]
async fn a_failure_is_not_kept() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(2));
    rig.site().fail_next(2);
    let failed_then_again = async {
        let first = rig.ask(Purpose::Tap, "R").await.err();
        let again = rig.ask(Purpose::Tap, "R").await.err();
        [first, again]
    };
    let shared = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "R").await.err()
    };
    let shares_the_second = async {
        rig.clock.sleep_s(3).await;
        rig.ask(Purpose::Tap, "R").await.err()
    };
    let all = async { tokio::join!(failed_then_again, shared, shares_the_second) };

    let ([first, again], shared, shares_the_second) = rig.run(all).await;

    let failed = Some(Error::Unavailable);
    assert_eq!([first, again, shared, shares_the_second], [failed; 4]);
    assert_eq!(rig.posts_of("R"), [0, 2]);
}

#[tokio::test]
async fn an_answer_in_an_unexpected_format_is_not_kept() {
    let rig = Rig::new();
    let unreadable = |_: Answer<Value>| Err::<String, _>(Error::FormatChanged);

    let first = rig.gate.ask(Purpose::Tap, &live("R"), unreadable).await;
    let second = rig.ask(Purpose::Tap, "R").await;

    assert_eq!(first.err(), Some(Error::FormatChanged));
    assert_eq!(second.unwrap().value, "R");
    assert_eq!(rig.posts_of("R"), [0, 0]);
}

#[tokio::test]
async fn different_requests_are_sent_apart() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(1));
    let both = async { tokio::join!(rig.ask(Purpose::Tap, "A"), rig.ask(Purpose::Tap, "B")) };

    let (a, b) = rig.run(both).await;

    assert_eq!(
        (a.unwrap().value, b.unwrap().value),
        ("A".into(), "B".into())
    );
    assert_eq!((rig.posts_of("A"), rig.posts_of("B")), (vec![0], vec![0]));
}

#[tokio::test]
async fn an_answer_is_kept_20_s_with_its_age() {
    let rig = Rig::new();
    let ages = async {
        let sent = rig.ask(Purpose::Tap, "R").await.unwrap().age_s;
        rig.clock.sleep_s(19).await;
        let kept = rig.ask(Purpose::CrossCheck, "R").await.unwrap().age_s;
        rig.clock.sleep_s(1).await;
        let sent_again = rig.ask(Purpose::Tap, "R").await.unwrap().age_s;
        [sent, kept, sent_again]
    };

    assert_eq!(rig.run(ages).await, [0, 19, 0]);
    assert_eq!(rig.posts_of("R"), [0, 20]);
}

const GAP_ROUNDS: usize = 20;
const GAP_SITE_DELAY: Duration = Duration::from_millis(20);
const ASKER_SPACING: Duration = Duration::from_millis(1);
const SENT_WITHIN: Duration = Duration::from_secs(5);

async fn until_sent(site: &FakeSite, what: &str) {
    let sent = || async { !site.times_of(what).is_empty() };
    until(&format!("{what} sent"), SENT_WITHIN, sent).await;
}

#[expect(
    clippy::disallowed_methods,
    reason = "askers arrive in real time while the system clock's answer lands"
)]
async fn posts_while_others_ask() -> usize {
    let clock: Arc<dyn Timer> = Arc::new(SystemClock);
    let site = FakeSite::new(Arc::clone(&clock), Some("s0"));
    site.answer_after(GAP_SITE_DELAY);
    let gate = Arc::new(Gate::new(site, clock));
    let ask = |gate: Arc<Gate<FakeSite>>| async move {
        gate.ask(Purpose::Tap, &live("R"), read_text).await.unwrap();
    };
    let first = tokio::spawn(ask(Arc::clone(&gate)));
    until_sent(&gate.sender, &live("R").key()).await;
    let mut later = Vec::new();
    while !first.is_finished() {
        later.push(tokio::spawn(ask(Arc::clone(&gate))));
        tokio::time::sleep(ASKER_SPACING).await;
    }
    first.await.unwrap();
    assert!(
        !later.is_empty(),
        "nobody asked while the first answer came"
    );
    for asked in later {
        asked.await.unwrap();
    }
    gate.sender.times_of(&live("R").key()).len()
}

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
async fn an_asker_arriving_as_an_answer_lands_shares_it() {
    for round in 0..GAP_ROUNDS {
        assert_eq!(posts_while_others_ask().await, 1, "round {round}");
    }
}

#[tokio::test]
async fn a_tap_raises_a_waiting_send_to_its_purpose() {
    let rig = Rig::new();
    let refresh = async {
        rig.spend(1).await;
        rig.clock.sleep_s(30).await;
        rig.spend(11).await;
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Refresh, "R").await.unwrap();
    };
    let tap = async {
        rig.clock.sleep_s(32).await;
        rig.ask(Purpose::Tap, "R").await.unwrap();
    };
    let both = async {
        tokio::join!(refresh, tap);
    };

    rig.run(both).await;

    assert_eq!(rig.posts_of("R"), [60]);
}

async fn trip_change_behind_a_waiting_reload(rig: &Rig) -> Result<Value, Error> {
    rig.spend(5).await;
    rig.site().refuse_next(2);
    let trip_change = async {
        rig.clock.sleep_s(1).await;
        rig.post(Purpose::TripChange, "T").await
    };
    let check = rig.ask(Purpose::CrossCheck, "C");
    let (check, changes) = side_by_side(&rig.clock, check, trip_change).await;
    check.unwrap();
    changes
}

#[tokio::test]
async fn a_trip_change_does_not_raise_a_waiting_reload() {
    let rig = Rig::new();

    trip_change_behind_a_waiting_reload(&rig).await.unwrap_err();

    assert_eq!(rig.loads(), [60]);
    assert_eq!(rig.posts_of("C"), [0, 60]);
}

#[test]
fn a_tap_does_not_take_a_trip_changes_lead() {
    let lead = Lead::new(Purpose::TripChange);

    lead.raise(Purpose::Tap);

    assert!(matches!(lead.purpose(), Purpose::TripChange));
}

#[test]
fn a_trip_change_does_not_take_a_cross_checks_lead() {
    let lead = Lead::new(Purpose::CrossCheck);

    lead.raise(Purpose::TripChange);

    assert!(matches!(lead.purpose(), Purpose::CrossCheck));
}

#[tokio::test]
async fn a_trip_change_is_busy_while_a_waiting_reload_is_not_sent() {
    let rig = Rig::new();

    let changes = trip_change_behind_a_waiting_reload(&rig).await;

    assert_eq!(changes.err(), Some(Error::Busy));
    assert_eq!(rig.posts_of("T"), [1]);
}

#[tokio::test]
async fn a_trip_change_is_busy_while_a_reload_left_by_its_cancelled_leader_waits() {
    let rig = Rig::new();
    rig.spend(3).await;
    rig.site().answer_after(Duration::from_secs(3));
    rig.site().refuse_next(3);
    let leader_cancelled_while_its_reload_is_sent = async {
        tokio::select! {
            _ = rig.ask(Purpose::CrossCheck, "C1") => panic!("the leader was answered"),
            () = rig.clock.sleep_s(5) => {}
        }
    };
    let check_joining_the_reload = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::CrossCheck, "C2").await
    };
    let trip_change = async {
        rig.clock.sleep_s(5).await;
        rig.post(Purpose::TripChange, "T").await
    };
    let all = async {
        tokio::join!(
            leader_cancelled_while_its_reload_is_sent,
            check_joining_the_reload,
            trip_change
        )
    };

    let ((), check, changes) = rig.run(all).await;

    check.unwrap();
    assert_eq!(changes.err(), Some(Error::Busy));
    assert_eq!((rig.posts_of("T"), rig.loads()), (vec![5], vec![3, 60]));
}

#[tokio::test]
async fn a_trip_change_joins_a_reload_already_sent() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(2));
    rig.site().refuse_next(2);
    let tap = async {
        rig.ask(Purpose::Tap, "R").await.unwrap();
    };
    let trip_change = async {
        rig.clock.sleep_s(1).await;
        rig.post(Purpose::TripChange, "T").await.unwrap();
    };
    let both = async {
        tokio::join!(tap, trip_change);
    };

    rig.run(both).await;

    assert_eq!(rig.loads(), [2]);
    assert_eq!(rig.posts_of("T"), [1, 4]);
}

#[tokio::test]
async fn a_waiting_purpose_told_busy_by_a_trip_change_reload_loads_again_at_its_own_purpose() {
    let rig = Rig::new();
    rig.spend(5).await;
    rig.site().answer_after(Duration::from_secs(4));
    rig.site().refuse_next(2);
    let trip_change_cancelled_while_its_reload_is_sent = async {
        tokio::select! {
            _ = rig.post(Purpose::TripChange, "T") => panic!("the trip change was answered"),
            () = rig.clock.sleep_s(6) => {}
        }
    };
    let tap_joining_the_reload = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "A").await
    };

    let ((), tap) = side_by_side(
        &rig.clock,
        trip_change_cancelled_while_its_reload_is_sent,
        tap_joining_the_reload,
    )
    .await;

    assert_eq!(tap.unwrap().value, "A");
    assert_eq!(rig.loads(), [4, 6]);
}

#[tokio::test]
async fn an_expired_session_is_reloaded_and_the_post_sent_again() {
    let rig = Rig::new();
    rig.site().refuse_next(1);

    let answer = rig.ask(Purpose::Tap, "R").await;

    assert_eq!(answer.unwrap().value, "R");
    assert_eq!((rig.posts_of("R"), rig.loads()), (vec![0, 0], vec![0]));
}

#[tokio::test]
async fn a_session_refused_after_its_reload_is_unavailable() {
    let rig = Rig::new();
    rig.site().refuse_next(2);

    let refused = rig.ask(Purpose::Tap, "R").await;

    assert_eq!(refused.err(), Some(Error::Unavailable));
    assert_eq!((rig.posts_of("R"), rig.loads()), (vec![0, 0], vec![0]));
}

#[tokio::test]
async fn requests_on_one_expired_session_share_one_reload() {
    let rig = Rig::new();
    rig.site().answer_after(Duration::from_secs(1));
    rig.site().refuse_next(3);
    let three = async {
        tokio::join!(
            rig.ask(Purpose::Tap, "T"),
            rig.ask(Purpose::Refresh, "R"),
            rig.ask(Purpose::CrossCheck, "C")
        )
    };

    let (tap, refresh, check) = rig.run(three).await;

    tap.unwrap();
    refresh.unwrap();
    check.unwrap();
    assert_eq!(rig.loads(), [1]);
}

#[tokio::test]
async fn a_shared_reload_waits_at_the_highest_purpose_among_its_askers() {
    let rig = Rig::new();
    rig.spend(5).await;
    rig.site().refuse_next(2);
    let check = async {
        rig.ask(Purpose::CrossCheck, "C").await.unwrap();
    };
    let tap = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "T").await.unwrap();
    };

    side_by_side(&rig.clock, check, tap).await;

    assert_eq!(rig.loads(), [1]);
    assert_eq!(rig.posts_of("T"), [1, 1]);
}

#[tokio::test]
async fn a_tap_joining_a_request_raises_the_reload_it_waits_for() {
    let rig = Rig::new();
    rig.spend(7).await;
    rig.site().refuse_next(1);
    let refresh = async {
        rig.ask(Purpose::Refresh, "R").await.unwrap();
    };
    let tap = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "R").await.unwrap();
    };

    side_by_side(&rig.clock, refresh, tap).await;

    assert_eq!((rig.posts_of("R"), rig.loads()), (vec![0, 1], vec![1]));
}

#[tokio::test]
async fn a_reload_done_for_another_asker_takes_no_slot() {
    let rig = Rig::new();
    rig.spend(5).await;
    rig.site().refuse_next(2);
    let checks = async {
        for route in 4..9 {
            let name = format!("C{route}");
            rig.ask(Purpose::CrossCheck, &name).await.unwrap();
        }
    };
    let tap = async {
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::Tap, "T").await.unwrap();
    };

    side_by_side(&rig.clock, checks, tap).await;

    let checked: Vec<Vec<u64>> = (4..9).map(|r| rig.posts_of(&format!("C{r}"))).collect();
    assert_eq!(
        checked,
        [vec![0, 60], vec![60], vec![60], vec![61], vec![61]]
    );
    assert_eq!(rig.loads(), [1]);
}

#[tokio::test]
async fn a_send_whose_askers_all_left_is_dropped_with_its_raised_purpose() {
    let rig = Rig::new();
    let cancel_a_tap_then_check = async {
        rig.spend(12).await;
        rig.clock.sleep_s(1).await;
        tokio::select! {
            _ = rig.ask(Purpose::Tap, "R") => panic!("the tap was answered before its slot"),
            () = rig.clock.sleep_s(1) => {}
        }
        rig.clock.sleep_s(58).await;
        rig.spend(6).await;
        rig.clock.sleep_s(1).await;
        rig.ask(Purpose::CrossCheck, "R").await.unwrap();
    };

    rig.run(cancel_a_tap_then_check).await;

    assert_eq!(rig.posts_of("R"), [120]);
}

#[tokio::test]
async fn a_reload_whose_askers_all_left_is_dropped_with_its_raised_purpose() {
    let rig = Rig::new();
    let cancel_a_tap_then_check = async {
        rig.spend(11).await;
        rig.site().refuse_next(1);
        tokio::select! {
            _ = rig.ask(Purpose::Tap, "T") => panic!("the tap was answered before its reload"),
            () = rig.clock.sleep_s(1) => {}
        }
        rig.clock.sleep_s(59).await;
        rig.spend(5).await;
        rig.clock.sleep_s(1).await;
        rig.site().refuse_next(1);
        rig.ask(Purpose::CrossCheck, "C").await.unwrap();
    };

    rig.run(cancel_a_tap_then_check).await;

    assert_eq!(rig.loads(), [120]);
}

#[tokio::test]
async fn a_waiting_send_left_by_a_cancelled_tap_keeps_the_taps_purpose() {
    let rig = Rig::new();
    let tap_then_cancel = async {
        rig.spend(4).await;
        rig.clock.sleep_s(30).await;
        rig.spend(8).await;
        rig.clock.sleep_s(1).await;
        tokio::select! {
            _ = rig.ask(Purpose::Tap, "R") => panic!("the tap was answered before its slot"),
            () = rig.clock.sleep_s(2) => {}
        }
    };
    let check = async {
        rig.clock.sleep_s(32).await;
        rig.ask(Purpose::CrossCheck, "R").await.unwrap();
    };

    side_by_side(&rig.clock, tap_then_cancel, check).await;

    assert_eq!(rig.posts_of("R"), [60]);
}
