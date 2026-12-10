//! The one client for `ebus.tycg.gov.tw`: the `csrftoken` session, one
//! function per endpoint, and the site's JSON, which no other module sees.
use crate::domain::{
    Eta,
    Pole,
    PoleId,
    Position,
    RouteId,
    Row,
    Station,
    StopId, //
};
use reqwest::{
    StatusCode, Url,
    cookie::{
        CookieStore,
        Jar, //
    },
};
use serde::{
    Deserialize,
    Serialize,
    de::DeserializeOwned, //
};
use std::{
    sync::Arc,
    time::Duration, //
};

/// The website's home page, which sets `csrftoken`.
pub const HOME: &str = "https://ebus.tycg.gov.tw/ibusWeb/";

/// How long a request may take; the website's own pages wait as long.
const TIMEOUT: Duration = Duration::from_secs(10);

/// Why a request to the site failed. The text is what the UI shows.
#[derive(Debug, PartialEq, Eq, thiserror::Error)]
#[cfg_attr(test, derive(strum::EnumIter))]
pub enum Error {
    #[error("沒有網路連線")]
    Offline,
    #[error("公車網站暫時沒有回應")]
    Unavailable,
    #[error("公車網站改版了，這個 app 需要更新")]
    FormatChanged,
}

/// Serializes to the message the UI shows.
impl Serialize for Error {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(self)
    }
}

/// The site session: a cookie store holding `csrftoken`.
pub struct Client {
    http: reqwest::Client,
    jar: Arc<Jar>,
    /// The page that sets `csrftoken`, also sent as the `Referer`.
    home: Url,
}

impl Client {
    /// Builds a client for the site whose home page is `home` ([`HOME`]
    /// outside tests), trusting only the bundled web PKI roots.
    ///
    /// # Errors
    ///
    /// Returns the reqwest error when the TLS setup fails.
    pub fn new(home: Url) -> Result<Self, reqwest::Error> {
        let roots = webpki_root_certs::TLS_SERVER_ROOT_CERTS
            .iter()
            .map(|cert| reqwest::Certificate::from_der(cert))
            .collect::<reqwest::Result<Vec<_>>>()?;
        let jar = Arc::new(Jar::default());
        let http = reqwest::Client::builder()
            .tls_certs_only(roots)
            .cookie_provider(Arc::clone(&jar))
            .timeout(TIMEOUT)
            .build()?;
        Ok(Client { http, jar, home })
    }

    /// Fetches a **Station** by the `stop_id` of any of its **Stops**.
    ///
    /// # Errors
    ///
    /// Returns an [`Error`] when the site cannot be reached or answers
    /// something other than arrivals.
    pub async fn stop_arrivals(&self, stop_id: &StopId) -> Result<Station, Error> {
        let body = StopArrivalsRequest {
            stop_id,
            spot: true,
        };
        let raw: StopArrivals = self.post("stopArrivals", &body).await?;
        Ok(raw.into_station())
    }

    /// POSTs `body` to `/ibusWeb/api/{endpoint}/`, reloading the session once
    /// when the site answers 400 or 403.
    async fn post<T: DeserializeOwned>(
        &self,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<T, Error> {
        if self.csrf_token().is_none() {
            self.load_session().await?;
        }
        let mut response = self.send_post(endpoint, body).await?;
        if matches!(
            response.status(),
            StatusCode::BAD_REQUEST | StatusCode::FORBIDDEN
        ) {
            self.load_session().await?;
            response = self.send_post(endpoint, body).await?;
        }
        if !response.status().is_success() {
            tracing::debug!("{endpoint}: HTTP {}", response.status());
            return Err(Error::Unavailable);
        }
        let bytes = response
            .bytes()
            .await
            .map_err(|err| transport_error(&err))?;
        parse_body(endpoint, &bytes)
    }

    async fn send_post(
        &self,
        endpoint: &str,
        body: &impl Serialize,
    ) -> Result<reqwest::Response, Error> {
        self.http
            .post(format!("{}api/{endpoint}/", self.home))
            .header("X-CSRFToken", self.csrf_token().unwrap_or_default())
            .header(reqwest::header::REFERER, self.home.as_str())
            .header(reqwest::header::ACCEPT, "application/json")
            .json(body)
            .send()
            .await
            .map_err(|err| transport_error(&err))
    }

    /// GETs `/ibusWeb/`, which sets a fresh `csrftoken` cookie.
    async fn load_session(&self) -> Result<(), Error> {
        let response = self
            .http
            .get(self.home.clone())
            .send()
            .await
            .map_err(|err| transport_error(&err))?;
        if response.status().is_success() {
            Ok(())
        } else {
            tracing::debug!("session: HTTP {}", response.status());
            Err(Error::Unavailable)
        }
    }

    fn csrf_token(&self) -> Option<String> {
        let cookies = self.jar.cookies(&self.home)?;
        cookies
            .to_str()
            .ok()?
            .split(';')
            .find_map(|pair| pair.trim().strip_prefix("csrftoken="))
            .map(str::to_owned)
    }
}

/// Turns a failed send into [`Error::Offline`] when no connection was made.
fn transport_error(err: &reqwest::Error) -> Error {
    tracing::debug!("request failed: {err}");
    if err.is_connect() {
        Error::Offline
    } else {
        Error::Unavailable
    }
}

/// Parses a 200 body; a string `error` field is the site refusing.
fn parse_body<T: DeserializeOwned>(endpoint: &str, bytes: &[u8]) -> Result<T, Error> {
    let value: serde_json::Value = serde_json::from_slice(bytes).map_err(|err| {
        tracing::warn!("{endpoint}: body is not JSON: {err}");
        Error::FormatChanged
    })?;
    if let Some(error) = value.get("error").and_then(serde_json::Value::as_str) {
        tracing::debug!("{endpoint}: site error {error}");
        return Err(Error::Unavailable);
    }
    serde_json::from_value(value).map_err(|err| {
        tracing::warn!("{endpoint}: unexpected JSON: {err}");
        Error::FormatChanged
    })
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct StopArrivalsRequest<'a> {
    stop_id: &'a StopId,
    spot: bool,
}

#[derive(Deserialize)]
struct StopArrivals {
    spot: Spot,
    stops: Vec<RawStop>,
}

#[derive(Deserialize)]
struct Spot {
    name: String,
}

#[derive(Deserialize)]
struct RawStop {
    stop_id: String,
    station_id: String,
    lat: f64,
    lon: f64,
    routes: Vec<RawRoute>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct RawRoute {
    route_id: String,
    route_no: String,
    dest: String,
    /// `[zh, en]`, such as `["5分", "5 min"]`.
    #[serde(default)]
    time: Option<Vec<String>>,
}

impl StopArrivals {
    fn into_station(self) -> Station {
        let mut poles: Vec<Pole> = Vec::new();
        let mut rows = Vec::new();
        for stop in self.stops {
            let i = poles
                .iter()
                .position(|p| p.id.0 == stop.station_id)
                .unwrap_or_else(|| {
                    let position = Position {
                        lat: stop.lat,
                        lon: stop.lon,
                    };
                    poles.push(Pole::new(PoleId(stop.station_id), position));
                    poles.len() - 1
                });
            let pole = &mut poles[i];
            pole.stop_ids.push(StopId(stop.stop_id));
            let id = &pole.id;
            rows.extend(stop.routes.into_iter().map(|r| r.into_row(id.clone())));
        }
        Station::new(self.spot.name, poles, rows)
    }
}

impl RawRoute {
    fn into_row(self, pole: PoleId) -> Row {
        let text = self.time.as_ref().and_then(|t| t.first());
        Row {
            route_id: RouteId(self.route_id),
            route_no: self.route_no,
            destination: self.dest,
            pole,
            eta: text.map_or(Eta::NoData, |t| Eta::parse(t)),
        }
    }
}
