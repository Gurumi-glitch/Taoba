#[cfg(test)]
mod tests;

use super::{
    Error,
    Request,
    asker::{
        self,
        Asker, //
    },
    schedule::{
        Purpose,
        Timer,
        WINDOW, //
    }, //
};
use futures_util::future;
use serde_json::Value;
use std::{
    collections::{
        HashMap,
        VecDeque, //
    },
    future::Future,
    hash::Hash,
    ops::ControlFlow,
    pin::pin,
    sync::{
        Arc,
        Mutex,
        MutexGuard,
        PoisonError,
        atomic::{
            AtomicBool,
            Ordering::SeqCst, //
        }, //
    },
    time::Duration, //
};
use tokio::sync::Notify;

const KEPT_FOR: Duration = Duration::from_secs(20);

pub trait Sender: Send + Sync {
    fn session(&self) -> Option<String>;

    fn load_session(&self) -> impl Future<Output = Result<(), Error>> + Send;

    fn post(
        &self,
        request: &Request,
        session: Option<&str>,
    ) -> impl Future<Output = Result<Reply, Error>> + Send;

    fn get(&self, endpoint: &str) -> impl Future<Output = Result<Value, Error>> + Send;
}

pub enum Reply {
    Body(Value),
    SessionExpired,
}

pub struct Answer<T> {
    pub value: T,
    pub age_s: u32,
}

impl<T> Answer<T> {
    fn new(value: T, age_s: u32) -> Self {
        Answer { value, age_s }
    }

    pub fn read<U>(self, read: impl FnOnce(T) -> Result<U, Error>) -> Result<Answer<U>, Error> {
        Ok(Answer::new(read(self.value)?, self.age_s))
    }
}

pub struct Gate<S> {
    sender: S,
    budget: Budget,
    kept: Mutex<HashMap<String, Kept>>,
    asking: Flights<String, Value>,
    session: Flights<(), ()>,
}

struct Kept {
    at: Duration,
    body: Value,
}

impl<S: Sender> Gate<S> {
    pub fn new(sender: S, clock: Arc<dyn Timer>) -> Self {
        Gate {
            sender,
            budget: Budget::new(clock),
            kept: Mutex::default(),
            asking: Flights::default(),
            session: Flights::default(),
        }
    }

    pub async fn ask<T>(
        &self,
        purpose: Purpose,
        request: &Request,
        read: impl FnOnce(Answer<Value>) -> Result<T, Error>,
    ) -> Result<T, Error> {
        let key = request.key();
        let aboard = match self.asking.board(key.clone(), purpose, || self.kept(&key)) {
            ControlFlow::Break(kept) => return read(kept),
            ControlFlow::Continue(aboard) => aboard,
        };
        if aboard.joined {
            self.session.raise(purpose);
        }
        let send = || async {
            let wanted = || aboard.wanted();
            match self.post_as(&aboard.flight.lead, request, wanted).await {
                Err(Error::Left) => Err(Error::Left),
                sent => Ok(sent),
            }
        };
        let body = aboard.flight.done.get_or_try_init(send).await?.clone()?;
        let value = read(Answer::new(body.clone(), 0))?;
        self.keep(key, body);
        Ok(value)
    }

    pub async fn post(&self, purpose: Purpose, request: &Request) -> Result<Value, Error> {
        let asker = asker::current();
        let wanted = || !asker.has_left();
        self.post_as(&Lead::new(purpose), request, wanted).await
    }

    pub async fn get(&self, purpose: Purpose, endpoint: &str) -> Result<Value, Error> {
        let asker = asker::current();
        let wanted = || !asker.has_left();
        self.budget.slot(&Lead::new(purpose), wanted).await?;
        tracing::debug!("{purpose:?} GET {endpoint}");
        self.sender.get(endpoint).await
    }

    fn kept(&self, key: &str) -> Option<Answer<Value>> {
        let now = self.budget.now();
        let kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        let found = kept.get(key).filter(|k| now < k.at + KEPT_FOR)?;
        let age = now.saturating_sub(found.at).as_secs();
        let age_s = u32::try_from(age).unwrap_or(u32::MAX);
        Some(Answer::new(found.body.clone(), age_s))
    }

    fn keep(&self, key: String, body: Value) {
        let at = self.budget.now();
        let mut kept = self.kept.lock().unwrap_or_else(PoisonError::into_inner);
        kept.retain(|_, k| at < k.at + KEPT_FOR);
        kept.insert(key, Kept { at, body });
    }

    async fn post_as(
        &self,
        lead: &Lead,
        request: &Request,
        wanted: impl Fn() -> bool,
    ) -> Result<Value, Error> {
        self.open_session(lead).await?;
        let session = self.sender.session();
        if let Reply::Body(body) = self
            .send(lead, request, session.as_deref(), &wanted)
            .await?
        {
            return Ok(body);
        }
        self.renew_session(lead, session.as_deref()).await?;
        let renewed = self.sender.session();
        match self
            .send(lead, request, renewed.as_deref(), &wanted)
            .await?
        {
            Reply::Body(body) => Ok(body),
            Reply::SessionExpired => {
                tracing::debug!("{request}: refused again after a session reload");
                Err(Error::Unavailable)
            }
        }
    }

    async fn send(
        &self,
        lead: &Lead,
        request: &Request,
        session: Option<&str>,
        wanted: &impl Fn() -> bool,
    ) -> Result<Reply, Error> {
        self.budget.slot(lead, wanted).await?;
        tracing::debug!("{:?} {request}", lead.purpose());
        self.sender.post(request, session).await
    }

    async fn open_session(&self, lead: &Lead) -> Result<(), Error> {
        if self.sender.session().is_some() {
            return Ok(());
        }
        self.renew_session(lead, None).await
    }

    async fn renew_session(&self, lead: &Lead, expired: Option<&str>) -> Result<(), Error> {
        loop {
            let renewed = || (!self.session_is(expired)).then_some(());
            let aboard = match self.session.board((), lead.purpose(), renewed) {
                ControlFlow::Break(()) => return Ok(()),
                ControlFlow::Continue(aboard) => aboard,
            };
            let reload = &aboard.flight;
            if reload.refuses(lead) {
                return Err(Error::Busy);
            }
            let run = || self.lead_session_load(reload, expired);
            let loaded = *reload.done.get_or_init(run).await;
            if !(lead.purpose().waits() && matches!(loaded, Err(Error::Busy))) {
                return loaded;
            }
        }
    }

    async fn lead_session_load(
        &self,
        load: &Flight<()>,
        expired: Option<&str>,
    ) -> Result<(), Error> {
        let still_expired = || Ok(self.session_is(expired));
        self.budget.slot_while(&load.lead, still_expired).await?;
        let sending = Sending::start(&load.sending);
        if !self.session_is(expired) {
            sending.finish();
            return Ok(());
        }
        tracing::debug!("{:?} GET session", load.lead.purpose());
        let loaded = self.sender.load_session().await;
        sending.finish();
        loaded
    }

    fn session_is(&self, session: Option<&str>) -> bool {
        self.sender.session().as_deref() == session
    }
}

struct Budget {
    clock: Arc<dyn Timer>,
    sent: Mutex<VecDeque<Duration>>,
}

impl Budget {
    fn new(clock: Arc<dyn Timer>) -> Self {
        Budget {
            clock,
            sent: Mutex::default(),
        }
    }

    fn now(&self) -> Duration {
        self.clock.now()
    }

    async fn slot(&self, lead: &Lead, wanted: impl Fn() -> bool) -> Result<(), Error> {
        let needed = || if wanted() { Ok(true) } else { Err(Error::Left) };
        self.slot_while(lead, needed).await
    }

    async fn slot_while(
        &self,
        lead: &Lead,
        needed: impl Fn() -> Result<bool, Error>,
    ) -> Result<(), Error> {
        while needed()? {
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

struct Lead {
    purpose: Mutex<Purpose>,
    raised: Notify,
}

impl Lead {
    fn new(purpose: Purpose) -> Self {
        Lead {
            purpose: Mutex::new(purpose),
            raised: Notify::new(),
        }
    }

    fn purpose(&self) -> Purpose {
        *self.purpose.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn raise(&self, to: Purpose) {
        let mut purpose = self.purpose.lock().unwrap_or_else(PoisonError::into_inner);
        let both_wait = to.waits() && purpose.waits();
        if !(both_wait && to.limit() > purpose.limit()) {
            return;
        }
        *purpose = to;
        self.raised.notify_waiters();
    }
}

struct Flight<T> {
    lead: Lead,
    sending: AtomicBool,
    done: tokio::sync::OnceCell<Result<T, Error>>,
}

impl<T> Flight<T> {
    fn new(purpose: Purpose) -> Arc<Self> {
        Arc::new(Flight {
            lead: Lead::new(purpose),
            sending: AtomicBool::new(false),
            done: tokio::sync::OnceCell::new(),
        })
    }

    fn refuses(&self, asker: &Lead) -> bool {
        !asker.purpose().waits() && self.lead.purpose().waits() && !self.sending.load(SeqCst)
    }
}

struct Sending<'a> {
    flag: &'a AtomicBool,
}

impl<'a> Sending<'a> {
    fn start(flag: &'a AtomicBool) -> Self {
        flag.store(true, SeqCst);
        Sending { flag }
    }

    fn finish(self) {
        std::mem::forget(self);
    }
}

impl Drop for Sending<'_> {
    fn drop(&mut self) {
        self.flag.store(false, SeqCst);
    }
}

struct Flights<K, T> {
    flying: Mutex<HashMap<K, Flying<T>>>,
}

struct Flying<T> {
    flight: Arc<Flight<T>>,
    askers: Vec<Arc<Asker>>,
}

impl<K, T> Default for Flights<K, T> {
    fn default() -> Self {
        Flights {
            flying: Mutex::default(),
        }
    }
}

impl<K: Eq + Hash + Clone, T> Flights<K, T> {
    fn board<R>(
        &self,
        key: K,
        purpose: Purpose,
        answered: impl FnOnce() -> Option<R>,
    ) -> ControlFlow<R, Aboard<'_, K, T>> {
        let mut flying = self.lock();
        if let Some(found) = answered() {
            return ControlFlow::Break(found);
        }
        let asker = asker::current();
        let joined = flying.contains_key(&key);
        let taken = flying
            .entry(key.clone())
            .and_modify(|taken| taken.flight.lead.raise(purpose))
            .or_insert_with(|| Flying {
                flight: Flight::new(purpose),
                askers: Vec::new(),
            });
        taken.askers.push(Arc::clone(&asker));
        ControlFlow::Continue(Aboard {
            flights: self,
            key,
            flight: Arc::clone(&taken.flight),
            asker,
            joined,
        })
    }

    fn raise(&self, purpose: Purpose) {
        for taken in self.lock().values() {
            taken.flight.lead.raise(purpose);
        }
    }
}

impl<K: Eq + Hash, T> Flights<K, T> {
    fn lock(&self) -> MutexGuard<'_, HashMap<K, Flying<T>>> {
        self.flying.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

struct Aboard<'a, K: Eq + Hash, T> {
    flights: &'a Flights<K, T>,
    key: K,
    flight: Arc<Flight<T>>,
    asker: Arc<Asker>,
    joined: bool,
}

impl<K: Eq + Hash, T> Aboard<'_, K, T> {
    fn wanted(&self) -> bool {
        let flying = self.flights.lock();
        flying
            .get(&self.key)
            .filter(|taken| Arc::ptr_eq(&taken.flight, &self.flight))
            .is_some_and(|taken| taken.askers.iter().any(|a| !a.has_left()))
    }
}

impl<K: Eq + Hash, T> Drop for Aboard<'_, K, T> {
    fn drop(&mut self) {
        let mut flying = self.flights.lock();
        let Some(taken) = flying
            .get_mut(&self.key)
            .filter(|taken| Arc::ptr_eq(&taken.flight, &self.flight))
        else {
            return;
        };
        if let Some(mine) = taken
            .askers
            .iter()
            .position(|a| Arc::ptr_eq(a, &self.asker))
        {
            taken.askers.swap_remove(mine);
        }
        if taken.askers.is_empty() || self.flight.done.initialized() {
            flying.remove(&self.key);
        }
    }
}
