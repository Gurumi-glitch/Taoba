# Trip changes

When the operator cancels the next Trip, its row shows the Trip's departure
from the first Stop, struck through in red, with 取消．首站發車. Station and
最愛 rows add a note `原因：…．下一班 HH:MM（班表）`, or only
`下一班 HH:MM（班表）` when the site gives no reason. When the next Trip's
time is a First-stop departure, the note says 首站發車 in place of 班表, and the
row sorts with First-stop departures. The route view shows the
struck-through time and 取消．首站發車 but no note. The row shows until that
departure passes. When the site says the whole day is off, the row shows
今日停駛, with the reason under it when the site gives one. A bus on the
road always wins, and live ETAs never change. When the site refuses a
Route's Trip changes, rows stay as they are and the open row's Evidence
panel says 這條路線查不到班次異動.

## Sub-features

- `trip-cancelled` a cancelled row with 取消．首站發車 and its note.
- `trip-suspended` 今日停駛 with an optional reason, unless a bus is on the
  road.
- `trip-unknown` 這條路線查不到班次異動 in the Evidence panel.

## How to get to it (user POV)

- Open a Station, the 最愛 tab or a Route on a day the operator cancelled
  Trips.
- For `trip-unknown`, open a Station row (see [evidence.md](./evidence.md)).

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)). A 301 row is the best chance; the board used
  one.

Run live on 2026-12-11, desktop layout: cancelled was seen on a 最愛 row
(129 at 復興中正路口, with 原因), suspended at 桃園火車站 (706B, no reason).
Unknown was not seen, because the site answered.

- **Cancelled.** `$H wait $RUN '//*[contains(.,"取消．首站發車")]' 40`, then
  `$H text $RUN '//span[starts-with(normalize-space(.),"原因：") or starts-with(normalize-space(.),"下一班")]'`;
  shot `trip-cancelled.png` for the 桌面．站牌與地圖 board (the 301 row).
  On a timeout, report `trip-cancelled` as not seen, with the Station and
  time, not as failed. Cancellations depend on the day, and most days none
  show.
- **Suspended.** `$H wait $RUN '//*[.="今日停駛"]' 10`; shot
  `trip-suspended.png`. On a timeout, report it as not seen.
- **Unknown.** `$H click $RUN '(//button[@aria-expanded="false"])[1]'`,
  then `$H wait $RUN '//button[@aria-expanded="true"]'` and
  `$H wait $RUN '//p[.="這條路線查不到班次異動"]' 5`. The state needs the
  site to refuse the Route's Trip changes, which cannot be forced on the
  live site. A timeout is the normal case, since the site answered. Report
  `trip-unknown` as not seen.

## Gotchas

- The app fetches Trip changes inside the same refresh as the rows, so they
  normally show with them. When the request slots are busy, it skips the
  fetch, and the changes show a refresh or more later. It asks again for a
  Route only after 5 min.
