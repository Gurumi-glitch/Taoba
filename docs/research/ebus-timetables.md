# Does ebus publish timetables or first and last bus times? (issue #83)

Researched 2026-12-12. Sources: the site's own frontend
(`/ibusWeb/` scripts `v2_api.js` and `p_pages_route_sheets.js`, saved
2026-12-10) and 4 live requests to `https://ebus.tycg.gov.tw/ibusWeb/`
(1 GET for the `csrftoken` cookie, 3 POSTs, 7 s apart). Same CSRF flow as the
other endpoints (`docs/architecture.md`, `ebus` row).

## Answer

**Yes: full 7-day timetables, per Direction.** POST
`ibus_gis/getRouteWeekTimeTable/` with `{"routeIds": "<RouteID>[,<RouteID>...]"}`
returns every scheduled departure for today and the next 6 days. The site
publishes no separate "first bus / last bus" field: first and last bus are the
first and last entries of `Departures` for a date. The route page's 時刻 tab
("查看七日時刻表") is built from this endpoint.

A RouteID is one Direction (route 1 = `LHY30101` and `LHY30102`), so the
answer is per Direction. Several RouteIDs in one request work (3 tested).

## `getRouteWeekTimeTable`

Request: `POST /ibusWeb/ibus_gis/getRouteWeekTimeTable/`, body
`{"routeIds":"LHY30101,LHY30102,LHY30301"}`. Verified live: 200, 17 KB.
Frontend: `routeWeekTimeTable:function(t){return c("getRouteWeekTimeTable",{routeIds:String(t)})}`
(`v2_api.js`; `c()` POSTs JSON to `/ibusWeb/ibus_gis/<name>/`).

Response (sample: `samples/routeWeekTimeTable_route1.json`, trimmed to 2 days):

```json
{"routes": [{"RouteID": "LHY30101", "Days": [
  {"Date": "2026-12-12", "Weekday": 6, "IsHoliday": true, "Source": "own",
   "Departures": ["05:25", "05:40", "...", "22:30"]}, ...]}],
 "today": "2026-12-12"}
```

- `Days`: 7 entries, `Date` from `today` onwards. Weekdays and holidays differ
  (route 1: 75 trips on Sat 2026-12-12, first 05:25 last 22:30; 114 trips on
  Mon 2026-12-14, first 05:25 last 23:00).
- `Departures`: `"HH:MM"` strings, sorted. The frontend still normalises them
  (`dt()`: first 5 chars, keeps `^\d{2}:\d{2}$`, dedupes, sorts), so it does not
  trust the shape fully.
- `IsHoliday`: true on Saturday and Sunday in this sample; whether it also
  marks national holidays is unverified.
- `Source`: `"own"` for all 3 routes tested. The frontend sets
  `Source: "own"` for RouteIDs starting with a `localPrefixes` entry (default
  `["LHY"]`) and `"tdx"` otherwise. Non-`LHY` routes were not tested.
- Route 102 (circular, `LHY30301`) also answered: one RouteID, 22-33
  departures a day.

## Times are departures from the first Stop

`Departures` are departures from the Direction's first Stop, not times at each
Stop:

- `POST ibus_gis/getRouteTimeTable/` with `{"routeIds":"LHY30101","stopId":""}`
  returns `{"routes":[{"RouteID","Stops":[{"StopID","Sequence","Count"}]}]}`:
  50 Stops, each `Count: 75` (today's trips).
- The same with `"stopId":"4157"` (Sequence 2) returns that Stop with
  `Timetables: [{"DepartureTime":"05:25"}, ..., {"DepartureTime":"22:30"}]`,
  the same 75 times as the first Stop. Sample:
  `samples/routeTimeTable_route1_stop4157.json`.
- So the site has no per-Stop passing times, at least for this Stop. Other
  Stops and routes were not checked (unverified).

The frontend uses `getRouteTimeTable` only as a fallback for today's date:
when the week table lacks today or the route is not `own`, it asks for the
Stop list, takes the lowest `Sequence`, and fetches that Stop's `Timetables`
(`p_pages_route_sheets.js`, function `q`).

## Other schedule endpoints in the bundle (not called)

All POST to `ibus_gis/` or `api/` with a RouteID list. Shapes below come from
how `p_pages_route_sheets.js` reads them; none was requested (unverified).

| Endpoint | Body | Read as |
|---|---|---|
| `ibus_gis/getRoutePastTimeTable/` | `{routeIds, date}` | `routes[].Days[0]`, one past day, same `Departures` |
| `ibus_gis/getRouteWeekHeadway/` | `{routeIds}` | `routes[].Days[].Bands[]`; called only for RouteIDs starting `NWT` |
| `api/pubHeadway/` | `{routeIds}` | `routes[].Days[]`, headway bands `{StartTime, EndTime, MinHeadwayMins, MaxHeadwayMins}`, peak and off-peak rows |
| `api/ttChange/`, `ibus_gis/getSchChange/` | `{routeIds}` | Trip changes, already used (`samples/ttChange.json`, `schChange.json`) |

Routes run by headway ("every 10-15 min") may have empty `Departures` and only
`Bands`; the frontend treats a day as filled when either is non-empty
(function `E`). Which routes do this is unverified.

## Caveats

- Rate limit: one request covers all Directions of a route for 7 days, so
  fetching once per route per day is enough.
- Departures are planned times; cancellations come from `ttChange` and
  `getSchChange`.
- The frontend bundle was saved on 2026-12-10; the live answers on 2026-12-12
  matched it.

## Sources

- `https://ebus.tycg.gov.tw/ibusWeb/` frontend: `v2_api.js` (endpoint list),
  `p_pages_route_sheets.js` (時刻 tab: functions `N`, `M`, `q`, `C`, `G`, `dt`, `ut`).
- Live: `POST /ibusWeb/ibus_gis/getRouteWeekTimeTable/`,
  `POST /ibusWeb/ibus_gis/getRouteTimeTable/` (twice), 2026-12-12.
