# Trip changes

A cancelled next Trip shows on its row as a struck-through red time with
取消．首站發車 and 原因：…．下一班 HH:MM（班表）. The time is the Trip's
departure from the first Stop, as the site gives it, and the row shows
until that departure passes. 今日停駛 shows the reason. Changes show on
the Station view, the 最愛 rows and the route view. When the site refuses
a route's changes, the Evidence panel says 這條路線查不到班次異動.

## Sub-features

- `trip-cancelled` a cancelled row with 取消．首站發車 and its reason.
- `trip-suspended` 今日停駛 with the reason, unless a bus is on the road.
- `trip-unknown` 這條路線查不到班次異動 in the Evidence panel.

## How to get to it (user POV)

- Open a Station, or the 最愛 tab, on a day the operator cancelled Trips.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)).

Not yet run: the handles below come from the markup.

- **Cancelled.** `$H wait $RUN '//*[contains(.,"取消．首站發車")]'`, then
  `$H text $RUN '//*[starts-with(.,"原因：") or starts-with(.,"下一班")]'`;
  shot `trip-cancelled.png` for the 桌面．站牌與地圖 board (the 301 row).
- **Suspended.** `$H wait $RUN '//*[.="今日停駛"]'`; shot
  `trip-suspended.png`.

## Gotchas

- Cancellations depend on the day; most days none show. Report
  `trip-cancelled` as not seen, with the Station and time, rather than
  failed.
- Trip changes wait for request slots the 20 s refreshes leave free, so
  they can show a refresh or two after the rows.
