use serde::{
    Deserialize,
    Serialize, //
};
use std::time::Duration;
use ts_rs::TS;

use crate::ebus;

pub const REPORT_URL: &str = "https://report.snugglykit.com/api/report";

pub const TEXT_MAX_CHARS: u16 = 4000;

pub const SCREEN_MAX_CHARS: u16 = 64;

pub const MODEL_MAX_CHARS: u16 = 64;

const TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Clone, Copy, PartialEq, Eq, thiserror::Error)]
#[cfg_attr(test, derive(strum::EnumIter))]
pub enum Error {
    #[error("回報內容是空的")]
    Blank,
    #[error("回報內容超過 {TEXT_MAX_CHARS} 字")]
    TooLong,
    #[error("手機型號超過 {MODEL_MAX_CHARS} 字")]
    ModelTooLong,
    #[error("沒有網路連線")]
    Offline,
    #[error("回報沒有送出")]
    NotSent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[cfg_attr(test, derive(strum::EnumIter))]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "ipc.ts")]
pub enum ReportKind {
    Problem,
    Suggestion,
}

#[derive(Debug, Serialize)]
pub struct Report {
    text: String,
    version: String,
    screen: String,
    kind: ReportKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    model: Option<String>,
}

impl Report {
    pub fn new(
        kind: ReportKind,
        text: String,
        model: &str,
        version: String,
        screen: &str,
    ) -> Result<Self, Error> {
        if text.trim().is_empty() {
            return Err(Error::Blank);
        }
        if text.chars().count() > usize::from(TEXT_MAX_CHARS) {
            return Err(Error::TooLong);
        }
        Ok(Report {
            text,
            version,
            screen: screen.chars().take(usize::from(SCREEN_MAX_CHARS)).collect(),
            kind,
            model: typed_model(model)?,
        })
    }
}

fn typed_model(model: &str) -> Result<Option<String>, Error> {
    let model = model.trim();
    if model.is_empty() {
        return Ok(None);
    }
    if model.chars().count() > usize::from(MODEL_MAX_CHARS) {
        return Err(Error::ModelTooLong);
    }
    Ok(Some(model.to_owned()))
}

pub struct Reporter {
    http: reqwest::Client,
    url: reqwest::Url,
}

impl Reporter {
    pub fn new(url: reqwest::Url) -> Result<Self, reqwest::Error> {
        let http = ebus::https_client()?.timeout(TIMEOUT).build()?;
        Ok(Reporter { http, url })
    }

    pub async fn send(&self, report: &Report) -> Result<(), Error> {
        let response = self
            .http
            .post(self.url.clone())
            .json(report)
            .send()
            .await
            .map_err(|err| transport_error(&err))?;
        if !response.status().is_success() {
            tracing::debug!("report relay answered {}", response.status());
            return Err(Error::NotSent);
        }
        Ok(())
    }
}

fn transport_error(err: &reqwest::Error) -> Error {
    tracing::debug!("report failed: {err}");
    if err.is_connect() {
        Error::Offline
    } else {
        Error::NotSent
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn report_of(text: &str) -> Result<Report, Error> {
        Report::new(
            ReportKind::Problem,
            text.to_owned(),
            "",
            "1.2.3".to_owned(),
            "附近",
        )
    }

    fn with_model(model: &str) -> Result<Report, Error> {
        Report::new(
            ReportKind::Suggestion,
            "字太小".to_owned(),
            model,
            "1.2.3".to_owned(),
            "附近",
        )
    }

    #[test]
    fn blank_text_is_refused() {
        for text in ["", "   ", "\n\t "] {
            assert_eq!(report_of(text).unwrap_err(), Error::Blank, "{text:?}");
        }
    }

    #[test]
    fn text_is_limited_in_characters_not_bytes() {
        let longest = "站".repeat(usize::from(TEXT_MAX_CHARS));
        assert!(report_of(&longest).is_ok());

        let over = format!("{longest}站");
        assert_eq!(report_of(&over).unwrap_err(), Error::TooLong);
    }

    #[test]
    fn a_long_screen_name_is_cut_to_the_relay_limit() {
        let name = "復興中正路口(桃園火車站)".repeat(5);
        let report = Report::new(
            ReportKind::Problem,
            "站名不對".to_owned(),
            "",
            "1.2.3".to_owned(),
            &name,
        )
        .unwrap();
        let sent = serde_json::to_value(&report).unwrap();
        let expected: String = name.chars().take(usize::from(SCREEN_MAX_CHARS)).collect();
        assert_eq!(sent["screen"], expected.as_str());
        assert_eq!(expected.chars().count(), 64);
    }

    #[test]
    fn the_limit_message_names_the_limit() {
        assert_eq!(Error::TooLong.to_string(), "回報內容超過 4000 字");
    }

    #[test]
    fn a_report_serializes_as_the_relay_reads_it() {
        let report = report_of("1 路的時間不對").unwrap();
        assert_eq!(
            serde_json::to_value(&report).unwrap(),
            serde_json::json!({
                "text": "1 路的時間不對",
                "version": "1.2.3",
                "screen": "附近",
                "kind": "problem",
            })
        );
    }

    #[test]
    fn a_typed_model_is_sent_trimmed() {
        let report = with_model("  範例手機 X1 \n").unwrap();
        assert_eq!(
            serde_json::to_value(&report).unwrap(),
            serde_json::json!({
                "text": "字太小",
                "version": "1.2.3",
                "screen": "附近",
                "kind": "suggestion",
                "model": "範例手機 X1",
            })
        );
    }

    #[test]
    fn a_blank_model_is_left_out() {
        let sent = serde_json::to_value(with_model(" \t ").unwrap()).unwrap();
        assert!(sent.get("model").is_none(), "{sent}");
    }

    #[test]
    fn a_model_is_limited_in_characters_not_bytes() {
        let longest = "機".repeat(usize::from(MODEL_MAX_CHARS));
        assert!(with_model(&longest).is_ok());

        let over = format!("{longest}機");
        assert_eq!(with_model(&over).unwrap_err(), Error::ModelTooLong);
        assert_eq!(MODEL_MAX_CHARS, 64);
    }

    #[test]
    fn the_model_limit_message_names_the_limit() {
        assert_eq!(Error::ModelTooLong.to_string(), "手機型號超過 64 字");
    }
}
