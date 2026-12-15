use crate::{
    basemap::Tiles,
    ebus::{
        Client,
        schedule::SystemClock, //
    }, //
};
use std::{
    io::{
        BufRead,
        BufReader,
        Write, //
    },
    net::{
        TcpListener,
        TcpStream, //
    },
    sync::{
        Arc,
        atomic::{
            AtomicUsize,
            Ordering, //
        }, //
    },
    time::Duration, //
};
use tempfile::TempDir;

const NO_STATIONS: &str = r#"{"items":[]}"#;
const NLSC_IDLE_THAT_FAILED: Duration = Duration::from_millis(59_500);
const EBUS_IDLE_THAT_FAILED: Duration = Duration::from_millis(9_850);

struct KeepAliveSite {
    url: String,
    connections: Arc<AtomicUsize>,
}

impl KeepAliveSite {
    fn start() -> Self {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/", listener.local_addr().unwrap());
        let connections = Arc::new(AtomicUsize::new(0));
        let accepted = Arc::clone(&connections);
        std::thread::spawn(move || {
            for stream in listener.incoming() {
                accepted.fetch_add(1, Ordering::SeqCst);
                std::thread::spawn(move || answer_each_request(&stream.unwrap()));
            }
        });
        KeepAliveSite { url, connections }
    }

    fn connections(&self) -> usize {
        self.connections.load(Ordering::SeqCst)
    }
}

fn answer_each_request(mut stream: &TcpStream) {
    let length = NO_STATIONS.len();
    let answer = format!("HTTP/1.1 200 OK\r\ncontent-length: {length}\r\n\r\n{NO_STATIONS}");
    for line in BufReader::new(stream).lines() {
        if line.unwrap().is_empty() {
            stream.write_all(answer.as_bytes()).unwrap();
        }
    }
}

async fn stay_idle(time: Duration) {
    tokio::time::pause();
    tokio::time::advance(time).await;
    tokio::time::resume();
}

#[tokio::test]
async fn a_tile_never_uses_a_connection_nlsc_may_be_closing() {
    let nlsc = KeepAliveSite::start();
    let dir = TempDir::new().unwrap();
    let tiles = Tiles::new(nlsc.url.clone(), dir.path()).unwrap();

    assert!(tiles.respond("/EMAP16/16/1/1").await.status().is_success());
    stay_idle(Duration::from_secs(50)).await;
    assert!(tiles.respond("/EMAP16/16/1/2").await.status().is_success());
    assert_eq!(nlsc.connections(), 1);

    stay_idle(NLSC_IDLE_THAT_FAILED).await;
    assert!(tiles.respond("/EMAP16/16/1/3").await.status().is_success());
    assert_eq!(nlsc.connections(), 2);
}

#[tokio::test]
async fn a_request_never_uses_a_connection_the_ebus_site_may_be_closing() {
    let site = KeepAliveSite::start();
    let home = reqwest::Url::parse(&site.url).unwrap();
    let ebus = Client::new(home, Arc::new(SystemClock)).unwrap();

    ebus.all_stations().await.unwrap();
    stay_idle(Duration::from_secs(3)).await;
    ebus.all_stations().await.unwrap();
    assert_eq!(site.connections(), 1);

    stay_idle(EBUS_IDLE_THAT_FAILED).await;
    ebus.all_stations().await.unwrap();
    assert_eq!(site.connections(), 2);
}
