# Architecture

## Data flow

```
Svelte screen ──invoke──> Tauri command ──> ebus client ──HTTPS──> ebus.tycg.gov.tw
     ^                         │                 │
     └──── typed result ───────┘          cookie store, csrftoken,
                                          rate limit, 20 s cache
```

1. A screen calls a Tauri command through `lib/api.ts`.
2. The command asks the ebus client. The client returns a live answer
   younger than 20 s if it has one, otherwise it calls the site.
3. The client parses the site's JSON into Rust domain types. The command
   adds checks and trip changes and serializes the result, with its data
   age in `ageS`.
4. The screen polls while it is visible. When its route or stop changes,
   or the screen closes, its teardown stops the poller, and the poller drops
   any answer that arrives after the stop. 附近 instead numbers each request
   and drops an answer that is not the latest.

Basemap tiles take their own path:

```
MapLibre ──basemap protocol──> basemap ──HTTPS on a miss──> wmts.nlsc.gov.tw
                                  │
                       tiles/ in the app cache folder
```

The Map asks for every tile through the app's `basemap` protocol. The Rust
side answers from `tiles/<layer>/<z>/<x>/<y>` in the app cache folder. On a
miss it fetches the tile from NLSC, keeps it, then answers, so an area seen
once draws again without the network. Kept tiles never expire and have no
size cap.

## Rust side (`src-tauri/src/`)

| Module | Job |
|---|---|
| `ebus` | The one client for the site: its endpoints, HTTP and JSON decoding. Loads `/ibusWeb/` for the `csrftoken` cookie, sends `X-CSRFToken` on every POST, and tells `ebus/gate` that the session expired when the site answers 400 or 403. Reads each answer once per send: a body that is not JSON, or a 200 with a string `error` field, fails every asker of that send; each asker then reads the JSON into its own type and checks it. Endpoints: `api/stopArrivals`, `api/favTimes`, `api/nearby`, `api/routeLive`, `api/ttChange`, `ibus_gis/getSchChange`, `ibus_gis/getAllStops`, `ibus_gis/getRouteGroup`, `ibus_gis/getRoutesByClass`, `ibus_gis/getRouteWeekTimeTable`. Raw `serde` structs live here and nowhere else. Every request goes through `ebus/gate`: the live answers (`stopArrivals`, `favTimes`, `nearby`, `routeLive` with and without its shape, so a route line is shared and kept like the route) and each group of the route catalogue (`getRoutesByClass`) are shared and kept; trip changes and the timetable are posts of their own; `getAllStops` and `getRouteGroup` are GETs, which need no session. |
| `ebus/gate` | The request gate: the one place that decides when a request goes out. `Gate::ask` shares and keeps answers, `Gate::post` sends a post of its own, `Gate::get` a GET; each goes through a `Sender`, the site or a fake one. Each rule below has a test of the same name in `ebus/gate/tests.rs`, run with a fake sender and a fake clock, except where noted. Budget: twelve requests in any 60 s, session loads included; a Tap may use all 12; a Refresh waits once 8 were sent; a CrossCheck waits once 6 were sent; a TripChange is Busy once 8 were sent, and sends while a CrossCheck waits. Sharing: askers of one request (endpoint and body) in flight share one send; a failed send reaches every asker; different requests are sent apart; an asker arriving as an answer lands shares it (run on the system clock with four threads, 20 rounds). Keeping: an answer is kept 20 s with its age; a failure is not kept; an answer in an unexpected format is not kept, nor one the asker's checks reject (a `server_time` it cannot parse, a `favTimes` item count that does not match, a Stop missing from `routeLive` for the Evidence panel); a kept answer the asker's checks reject is dropped and asked for again, so 立即更新 always sends; pinned by the `commands` tests named `…_is_asked_again_at_once`. Raising: a Tap raises a waiting send to its Purpose; a Tap joining a request raises the reload it waits for; a TripChange neither raises nor is raised, pinned by three tests: a TripChange does not raise a waiting reload, and two unit tests on the gate's private `Lead`: a TripChange does not take a CrossCheck's lead; a Tap does not take a TripChange's lead (no asker can reach this case through `ask`, `post` or `get`). Session: an expired session is reloaded and the post sent again; a session refused after its reload is unavailable; requests on one expired session share one reload; a shared reload waits at the highest Purpose among its askers; a reload done for another asker takes no slot; a TripChange is Busy while a waiting reload is not sent; a TripChange is Busy while a reload left by its cancelled leader waits; a TripChange joins a reload already sent; a waiting Purpose told Busy by a TripChange's reload loads again at its own Purpose. Cancellation: a send whose askers all left is dropped with its raised Purpose, and so is a reload whose askers all left; a waiting send left by a cancelled Tap keeps the Tap's Purpose. |
| `ebus/schedule` | The clock (`SystemClock` counts the time the device sleeps) and the Purposes with their limits, which `ebus/gate` applies. Which Purpose each request states: a rider's tap (opening a Station, a route and its line, a row's Evidence panel, the first load of a screen, 立即更新, a star) is a Tap; polls after the first answer and the station catalogue are a Refresh, so 4 slots stay free for a Station and a route opened in the same minute; trip changes are a TripChange, skipped until a later refresh when Busy; cross-checks (`check_route`, the Favorites' background check) are a CrossCheck. The UI sends `tap` or `poll` with `station`, `nearby`, `route`, `evidence`, `favorite_times` and `routes`; a search asks for the route catalogue (one `getRouteGroup` and one `getRoutesByClass` per group, 7 requests today) as a tap. |
| `domain` | The types the commands use: `Station`, `Route`, `Row`, `Eta`, `Check`, `Evidence`, `Favorite`, `Nearby`. `Eta` is minutes, arriving, at the stop, a scheduled time, a cancelled Trip, last bus gone, suspended or no data. |
| `checks` | Compares each ETA with the **Vehicle positions** of the same `routeLive` answer: **Backing vehicle**, **ETA slip** (≥ 2 min), **Stalled vehicle** (≥ 3 min, < 50 m). Keeps each **Trip**'s ETA reads in memory while the app runs; reads more than 5 min apart start over. |
| `trip_changes` | Shows a cancelled next **Trip** and 今日停駛 on the rows of a **Station**, the **Favorites** and the route view, with the operator's reason. Asks `getSchChange` (12 **Directions** a request, all requests at the same time) once per 5 min and `ttChange` (2 **Directions** a request; the site answers 400 to more) once per 30 min per **Direction**, or 5 min after it failed, only with slots the refreshes leave free; a **Direction** the site refuses is marked unknown. |
| `commands` | The Tauri commands the UI calls. Each returns `Result<T, CommandError>`. |
| `timetables` | Keeps one week timetable per route group in memory while the asked date stays the same, so a route opened again that day asks the site once (a refresh, which waits once 8 requests went out). The `timetable` command gives today and tomorrow, the departures from each **Direction**'s first **Stop**. A today missing from the site's week is an error and is not kept. The site's `api/pubHeadway` (first and last bus and headways) is not asked: on 2026-12-12 it answered nothing for the Directions the timetable lacks. |
| `favorites` | Keeps the rider's **Favorites**, both kinds, in `favorites.json` in the app data folder: one JSON array whose entries are **Station Favorites**, in the shape the app has always written, or **Route Favorites**. Never changes the file except on the rider's add or remove. Every Favorites answer carries a revision the store keeps in memory and stamps under its file lock, and the webview shows only the list with the newest revision. |
| `basemap` | Serves the `basemap` protocol: `basemap://localhost/<layer>/<z>/<x>/<y>` on desktop Linux and macOS, `http://basemap.localhost/...` on Android and Windows. Answers only the layers `EMAP6_OPENDATA` and `EMAP16` with integer tile numbers. Reads a kept tile from `tiles/` in the app cache folder; otherwise fetches it from NLSC's WMTS, writes it through a temporary file, then answers. A failed fetch answers 502 and keeps nothing, so the next request asks NLSC again. NLSC is not the ebus site, so the 12-a-minute budget does not apply. |
| `device_cache` | Keeps the station list, the route list and route lines as files for 7 days, and serves an older copy when the site fails. |
| `report` | Posts a rider's report (Report kind, text, the phone model when the rider typed one, screen name, app version from the package info) to the report relay, `relay/api/report.ts`, which mails it through Resend and keeps nothing (ADR-0004). Refuses blank text, text over 4000 characters and a phone model over 64 characters before any request, trims the model and leaves a blank one out, and cuts the screen name to 64 characters. `app_info` gives the text and model limits to the form. Not the ebus site, so the 12-a-minute budget does not apply. |

## TypeScript side (`src/`)

| Module | Job |
|---|---|
| `lib/api.ts` | Wraps each `invoke` call. Callers that ask for the Station list while a call for it is running share that call's answer, a failure included. Types come from ts-rs in `lib/bindings/`. |
| `lib/basemap.ts` | The Map's two NLSC raster sources and their zoom limits. Their tile URLs come from `convertFileSrc`, which picks the `basemap` protocol's URL form for the platform. |
| `lib/poll.ts` | Refresh loop for the visible screen. Backs off while the site fails, stops after a format change until 立即更新. Every answer, also one that lands while the page is hidden, ends or extends the failure streak; the next refresh is timed only while the page is visible. |
| `lib/liveAnswer.svelte.ts` | One polled answer of the Station view, 最愛, the route view, the Wait or an open row: keeps the answer, its answer time, the error and 立即更新, and gives the elapsed seconds and freshness from one once-a-second clock that every live answer shares. |
| `lib/favorites.svelte.ts` | The rider's **Favorites** as the webview shows them: loads them once at launch, shows only the list with the newest revision, adds and removes **Station Favorites** and **Route Favorites**, and shows a star's new state while its change is in flight. A failed change keeps the saved state it wanted: a **Direction** starred or not at a **Stop**, a **Route Favorite** saved or not, or a whole **Station Favorite** gone, as 移除 asks on a row whose **Route** the **Station** no longer lists. Its failure shows until a list shows that state, whichever change saved it; a failure whose state the shown list already holds is dropped, and the same star, **Route** or 移除 failing again replaces its earlier failure. The route view shows the failure of the **Route** it shows; 最愛 shows the change's failure set last among the others, and a failed first load's message only while no list shows and no change's failure is left there. Leaving a route clears nothing: its failure shows on 最愛 until the **Route Favorite** is saved as wanted. The × on a message removes, without retrying them, the failures that message was drawn for: on the route view that **Route**'s failure, on 最愛 every failure there with the words it showed. A failure with other words shows next, a failure set after it was drawn stays, and a later failure of the same star, **Route** or 移除 shows again. A failed first load's message has 再試一次 instead of a ×: it reads the Favorites again with the same load as at launch, is disabled while that read is out, and the message stays until a read or a change shows a list. |
| `lib/openRow.svelte.ts` | The opened row of the Station view and of 最愛: one at a time. Checks its evidence every 60 s, loads its route line, and gives the Evidence panel's data and the map's line and bus chip. |
| `lib/timetable.ts` | Today's date and minute in Taipei time, departures grouped by hour, and the next departure. |
| `lib/wait.ts` | The Wait record in `localStorage`: read once at launch, where a record from an earlier Taipei date is dropped, and written or removed when a Wait starts or ends. From each route answer it picks the followed bus (the Boarding stop's Backing vehicle, never stored), the bus followed before if it has since reached or passed the Boarding stop and not yet the terminus (剛離開), the Stops it has passed and still has to pass, and 下一班. |
| Screens | `App.svelte` holds the map, the sheet and the tabs 附近, 候車 and 最愛 (`MainNav`: a bottom nav on a phone, tabs atop the side panel on a desktop): 附近 (`NearbyList`), 候車 with no Wait (`RoutePills`: recent and saved routes, then every route), 候車 with a Wait (`WaitHead` and `WaitCard`, whose route answer `App.svelte` polls every 20 s while the card or its 沿途站牌 shows, and whose followed and 剛離開 buses `App.svelte` keeps in memory across answers; the card draws its big ETA in `WaitEta` and its dot track in `WaitTrack`, and gives the map the line, the Boarding stop and the followed bus; 沿途站牌 (`WaitStops`) reads the same answer as one timeline from the followed bus, or the 剛離開 bus while there is one, to the terminus), 最愛 (`FavoriteList`: a 路線 section of **Route Favorites** above the **Station Favorites** grouped by Station), search (`SearchResults`), the Station view (`StationView`), the route view (`RouteHead`, whose star saves the whole Route as a **Route Favorite**, and `RouteView`, with today's first and last bus in `TimesRow`, the 我這站 row and the 在這等車 bar under it that sticks to the top of the list as it scrolls and starts a Wait), the timetable view (`TimetableView`, today and tomorrow) 設定 (`Settings`, with 外觀 and 關於 from `About`) and 回報問題 (`Report`, opened from the map button, which names the screen it was opened from). |

## Open

- Whether the Android build finds the rider and runs smoothly on a phone.
- How the APK is signed.
