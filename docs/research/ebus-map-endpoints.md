# ebus endpoints for a map-first home screen (issue #4)

Date: 2026-12-10. Source: live calls to https://ebus.tycg.gov.tw/ibusWeb (9 requests total, 6 s apart; CSRF flow as in issue) + frontend bundle `scratchpad/tgz/taoyuan-bus/{v2_api.js,p_pages_stop.js,p_pages_route.js,p_pages_routes.js,v2_v2.js}`.
Coordinates everywhere: WGS84 decimal degrees, separate `lat`/`lon` numbers (GIS endpoints may send strings; frontend wraps with `Number()`, p_pages_stop.js `Et`).

## Summary

| Need | Endpoint | Body | Size seen |
|---|---|---|---|
| 1 stops near point | POST `api/nearby/` | `{"lon":121.3133,"lat":24.989,"range":300}` | 7 KB, 16 spots |
| 2 stop search by name | GET `ibus_gis/getAllStops/` (no params) + client-side filter | none | 445 KB, 4576 stops |
| 2b routes at a stop name | POST `ibus_gis/getRoutesByStopName/` | `{"name":"東山里"}` | 5.7 KB, 20 routes |
| 3 route line geometry | POST `ibus_gis/getRouteDetails/` or `api/routeLive/` with `withShape:true` | `{"routeIds":"LHY30101,LHY30102"}` | 102 KB (route 1), 37-41 KB (route 102) |
| 4 stop coordinates | in all of the above (`lat`,`lon`) | | |

## 1. Stops near a point: `api/nearby`

- `range` is **metres**. Evidence: frontend chips `c=[200,300,500,1e3]` labelled via `b(t)` = `t<1e3 ? t+" 公尺" : t/1e3+" 公里"`, and the Leaflet circle is drawn with `radius: C.range` (Leaflet radius = metres). Default center `{lat:24.989884, lon:121.315521}`. Stop page calls it with 200 or 300. (p_pages_stop.js)
- Response: `{server_time: "2026-12-10T16:59:45" (local, no TZ), spots: [...]}`.
- Each spot = a **stop group by name** (not a single pole): `name`, `name_en`, `lat`, `lon` (number), `distance_m` (int, metres, sorted ascending), `rep_stop_id` (string), `stop_count`, `standCount`, `route_count`, `nearest`.
- `nearest` = one soonest arrival only: `{routeNo, dest, dest_en, time: ["4分","4 min"] (zh/en display strings, not numbers), late_time, hold_mark, hold_min, parked}`.
- So: nearby gives stops + one headline ETA, **not** the route list or per-pole ETAs. Frontend gets those on expand via `api/stopArrivals {stopId: rep_stop_id, spot:true}` (p_pages_stop.js `Vt`; shape already in samples/sa.json).
- Observed: 16 spots, all 162-282 m at range 300 (nothing returned < 160 m at that point; not investigated).

## 2. Stop search by name

- Frontend has no server-side stop search. It calls `getAllStops` once with no `text` (`V2.api.allStops()` passes `undefined`, dropped from query), caches, and filters locally with a normalizer `P(name)` (p_pages_stop.js `Et`). Whether `?text=` filters server-side: **unverified**.
- Response: `{status: 1, items: [{name, lon, lat, stop_id}]}`; 4576 items, 4205 distinct names (same name = several poles, different `stop_id`). `lat`/`lon` numbers here. No English name, no routes.
- `getRoutesByStopName {name}` returns `{routes: [{RouteId, RouteName, RouteNameE, RouteNo, RouteIds, Accessibility, DisplayName, DisplayNameE}]}`: routes passing that stop name, no coordinates. Used by the routes page "stop" mode (p_pages_routes.js). Exact vs fuzzy match: **unverified**.

## 3. Route line geometry

- `getRouteDetails {routeIds}` returns `go`, `go_shape`, and for 2-direction routes `back`, `back_shape`, plus `taiwanbus_id`, `marquee`, `msg`, `status`. No vehicles. `routeLive {routeIds, withShape:true}` returns the same shape keys plus live `vehicles`, `congestion`, `stopTc` (existing samples routeLive*.json were taken without shape).
- `*_shape` = list of `{geometry, routeId, splitIndex}`. `geometry` is **WKT `LINESTRING(lon lat, lon lat, ...)`** (lon first; float strings like `121.31250399999999`). Frontend parses with `V2.geo.parseWkt` (v2_v2.js `q`): strips `(MULTI)?LINESTRING`, splits on commas, returns `[lon,lat]` pairs. Not GeoJSON, not encoded polyline.
- Route 102 (circular, `LHY30301`): one `go_shape`, 291 points, `splitIndex: 132` (index where the outbound half ends; frontend slices go = `[0..split]`, back = `[split..]`), `back_shape` absent.
- Route 1 (`LHY30101,LHY30102`): `go_shape` 388 pts (LHY30101), `back_shape` 381 pts (LHY30102), `splitIndex: null`.
- Frontend fetches shape only once (first `routeLive` with `withShape`, then caches; p_pages_route.js `z`).

## 4. Stop coordinates

- `getAllStops`: every stop `lat`/`lon` + `stop_id` (best for a whole-city stop layer, 445 KB one shot).
- `nearby`: spot centroid/rep `lat`/`lon`.
- `getRouteDetails` / `routeLive` `go[]`/`back[]`: per-stop `lat`, `lon`, `stop_id`, `name`, `name_en`, `address`, `idx`, `time`, plus route fields.

## Other endpoints checked

- `getRouteInfo {routeIds}`: metadata (`RouteID, RouteNo, DisplayName(En), IsCircular, Accessibility, LowFloor, IsNightRoute, PicUrl, StopAddrUrl, Operators[], Diagram`). No geometry.
- `getObuLls {RouteId:"LHY30301"}`: `{Status, Message, Version, Data:[{RouteID:"30301", PlateNumber, Longitude, Latitude, Azimuth (deg), Speed, GPSTime (UTC ISO "Z"), BusStatus, DutyStatus, Segment, ...}]}`: live bus GPS points. Note `RouteID` lacks the `LHY` prefix.
- Not called: `nearbyTransit` (stays under request cap).

## Samples saved (samples/)

nearby_taoyuanStation_300m.json, allStops_first30.json (trimmed, full = 4576), routesByStopName_dongshanli.json, routeLive_route102_withShape.json, routeDetails_route1.json, routeInfo_route102.json, obuLls_route102.json.
