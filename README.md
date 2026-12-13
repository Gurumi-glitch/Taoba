# 桃吧！ (Taoba)

桃吧！ tells a bus rider in Taoyuan when the next bus will reach their stop.

It is a personal project. The Taoyuan City Government did not make it and
has no part in it. The arrival times come from the city's bus website,
桃園市政府公車動態系統 at `ebus.tycg.gov.tw`, and the app shows them as the
site sends them.

![The 附近 tab lists the Stations near the rider with their next bus](docs/screenshot.png)

## What it does

- 附近 lists the Stations within 300 m of you, each with its next bus.
- A Station shows every route that stops there with its ETA.
- The route view draws a route's line, its Stops and its buses on the map,
  and shows today's first and last bus. Its timetable lists today's and
  tomorrow's departures from the first Stop.
- 最愛 keeps the routes you save at a Station, and the app opens on them.
- 候車 watches one Stop: pick a route, pick your Stop on its route view and
  tap 在這等車. The Wait outlasts a restart on the same Taipei date, and the
  app then opens on 候車.
- The 候車 card follows whichever bus backs the Stop's ETA at each read: its
  plate, the age of its position and the Stops it has left, with a dot track
  at 8 Stops or fewer. 下一班 names the bus behind it by plate and Stop count,
  never minutes.
- Once the followed bus reaches or passes the Stop, the card says
  「EAL-2518 剛離開 桃園市政府」 and its 沿途站牌 follows that plate, while the
  card moves on to the next bus. The plate is kept in memory only: the line
  goes when that bus leaves the answer or reaches the terminus, when the Wait
  ends, or when the app restarts.
- 查看沿途站牌 › on the 候車 card lists the Direction down to the
  terminus, from two Stops behind the bus that backs your Stop's ETA (or
  behind your Stop when no bus does), with an ETA only where the site ties
  it to that bus.
- Search finds routes by number or name and Stations by name, treats 台 and
  臺 as the same character, and keeps the searches a rider opened.
- The app compares each ETA with the bus positions the site reports. A row
  says when no bus on the road backs its ETA, when the ETA moved 2 minutes or
  more later, or when the bus moved less than 50 m in 3 minutes. The Evidence
  panel under the row shows the bus, its position and the age of the data.
- A cancelled trip and 今日停駛 show on the row with the operator's reason.
- 設定 > 外觀 follows the system's dark mode or stays light or dark.
- 回報問題 on the map sends a note to the developer with the app version and
  the name of the screen it was opened from, never the phone model, the
  system version or your position. The send goes through a relay that keeps
  nothing (`relay/`, ADR-0004). A failed send keeps the text for another try.
- The app keeps every map tile it draws, so an area you viewed once draws
  again without a network.

## How it uses the bus website

The app sends at most 12 requests to the site in any 60 seconds, session
loads included. Screens that ask for the same live answer within 20 seconds
share one request. A screen's refresh waits once 8 requests went out in the
last 60 seconds, so a tap still gets an answer.

## Install

Download the files from the
[latest Release](https://github.com/Gurumi-glitch/Taoba/releases/latest).
In the commands below, `<version>` is the Release's version without the `v`,
such as `0.1.0`.

### Android

Download `Taoba_<version>_arm64.apk` on the phone and open it. Allow the
browser or the GitHub app to install apps when Android asks. A newer APK
installs over the old one and keeps your Favorites. Uninstalling erases them.

### Arch Linux

Download `PKGBUILD` and `Taoba_<version>_x86_64.tar.gz` into one empty
folder, then run in that folder:

```sh
makepkg -si
```

### Debian and Ubuntu

```sh
sudo apt install ./Taoba_<version>_amd64.deb
```

### Fedora

```sh
sudo dnf install ./Taoba-<version>-1.x86_64.rpm
```

The `.rpm` is not signed. If Fedora refuses it for that reason, install it
with `rpm` and skip the signature check:

```sh
sudo rpm -U --nosignature ./Taoba-<version>-1.x86_64.rpm
```

## Build from source

You need Node.js 22.22.2, 24.15.0 or 26 and up, Rust, and the system
packages that the Tauri
[prerequisites](https://v2.tauri.app/start/prerequisites/) list for your
platform. Then run:

```sh
npm ci              # installs the packages and the git hooks
npm run tauri dev   # starts the app
npm run gate        # runs what the CI workflow (ci.yml) runs
```

## Contributing

The project does not take pull requests from outside contributors for now.

## Docs

- [`docs/architecture.md`](docs/architecture.md) shows how data goes from the
  website to the screen.
- [`GLOSSARY.md`](GLOSSARY.md) defines the terms that the code and the issues
  use.
- [`docs/adr/`](docs/adr/) records each decision and the reason for it.

## License

The code is under the MIT License, in [`LICENSE`](LICENSE). The license does
not cover the following data, which belongs to its sources:

- `samples/` holds answers from the Taoyuan bus website. `src-tauri/golden/`
  holds the app's output built from such answers. Both are test fixtures.
- The map tiles come from the National Land Surveying and Mapping Center
  (NLSC). At zoom 15 and below, the app draws the open-data layer
  `EMAP6_OPENDATA` under the
  [Open Government Data License](https://data.gov.tw/license). Above zoom 15
  it draws `EMAP16`, which has no open-data license that the owner could
  find. See [ADR 0003](docs/adr/0003-non-open-emap16-above-z15.md).
