# Architecture sketch

Draft. Lines marked "open" are undecided and belong to the wayfinder map.

## Data flow

```
Svelte screen ──invoke──> Tauri command ──> ebus client ──HTTPS──> ebus.tycg.gov.tw
     ^                         │                 │
     └──── typed result ───────┘          cookie store, csrftoken,
                                          rate limit, short cache
```

1. A screen calls a Tauri command with a route id or a stop id.
2. The command asks the ebus client. The client returns a cached result if
   it is younger than the cache age, otherwise it calls the site.
3. The client parses the site's JSON into Rust domain types and returns
   them. The command serializes them to the screen.
4. The screen polls while it is visible and drops a result whose route or
   stop id no longer matches the screen.

## Rust side (`src-tauri/src/`)

| Module | Job |
|---|---|
| `ebus/session` | Loads `/ibusWeb/` once to get the `csrftoken` cookie, sends `X-CSRFToken` on every POST, reloads the page when the site answers 403. |
| `ebus/api` | One function per endpoint used: `getRoutesByClass`, `routeLive`, `stopArrivals`, `ttChange`, `getSchChange`. Raw `serde` structs live here and nowhere else. |
| `ebus` live cache | Keeps each live answer (`stopArrivals`, `favTimes`, `nearby`, `routeLive`) by endpoint and body for 20 s, so screens that ask the same within 20 s share one request. |
| `ebus/schedule` | Sends at most 12 requests in any 60 s for the whole app, session loads included. Cross-checks (`check_route`, `evidence`) wait once 8 were sent, trip changes once 10 were, refreshes only at 12. |
| `domain` | `Route`, `Stop`, `Eta`, `TripChange`. `Eta` is an enum: minutes, arriving, scheduled time, last bus departed, no service. |
| `checks` | Compares each ETA with the **Vehicle positions** of the same `routeLive` answer: **Backing vehicle**, **ETA slip** (≥ 2 min), **Stalled vehicle** (≥ 3 min, < 50 m). Keeps each **Trip**'s ETA reads in memory while the app runs. |
| `trip_changes` | Shows a cancelled next **Trip** and 今日停駛 on a **Station**'s rows, with the operator's reason. Asks `getSchChange` (12 **Directions** a request) once per 5 min and `ttChange` once per 30 min per **Direction**; a **Direction** whose changes the site did not give is marked unknown. |
| `commands` | The Tauri commands the UI calls. Each returns `Result<T, CommandError>`. |
| `favorites` | Keeps the rider's **Favorites** in `favorites.json` in the app data folder, written to a temp file and renamed. Never changes the file except on the rider's add or remove. |

## TypeScript side (`src/`)

| Module | Job |
|---|---|
| `lib/api.ts` | Wraps each `invoke` call and parses the result into named types. |
| `lib/poll.ts` | Refresh loop for the visible screen. Pauses when the app is in the background, backs off while the site fails, stops after a format change until 立即更新. |
| Screens | Open: which screens the first version has. Candidates: route search, route view, stop view, favorites, nearby stops. |

## Open questions

- Which screens and features the first version has.
- The shape of `bus_here`, `vehicles` and `late_time` while buses run.
  The 2026-12-10 samples were taken when route 101 had no bus on the road.
- Whether `reqwest` with its TLS backend builds and runs on Android under
  Tauri 2.
- How Rust types reach TypeScript: written by hand, or generated.
- How the APK reaches the phone: sideload, signing key.
