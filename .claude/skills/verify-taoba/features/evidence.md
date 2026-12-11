# Evidence panel

On a Station view, live ETAs show a grey 未核對 until their row is opened.
Opening a row shows the Evidence panel. The app compares the row's ETA with
the Route's Vehicle positions at once, then every 60 s while the row stays
open. The panel lists 車牌, 位置 (the Stop the bus passed and how many Stops
away), 更新 (position age and speed) and 預估紀錄 (the ETAs read while the
app runs). With no Backing vehicle, 車牌 shows `—` and 位置 shows
沒有車在路上. A live ETA then turns orange, with 網站預估 and a 沒有車在路上
note. An ETA slip or a Stalled vehicle adds a note. When the app could not
read the Route's Trip changes, the panel says 這條路線查不到班次異動. The map
draws the row's Route line once it loads, and a chip
`<route number> · <plate>` once the evidence arrives. Closing the row turns
it back to 未核對. A 最愛 row opens in place the same way, with the same
panel, line and chip, and the tab stays 最愛.

## Sub-features

- `evidence-unchecked` live Station rows show 未核對 until opened.
- `evidence-open` tapping a row opens its panel with 車牌, 位置, 更新 and
  預估紀錄; `…` or an error shows until the first answer.
- `evidence-novehicle` 網站預估 and 沒有車在路上.
- `evidence-notes` `已延後 N 次，共 +N 分` and `車輛 N 分鐘沒有移動`.
- `evidence-trip-unknown` 這條路線查不到班次異動.
- `evidence-map` an open row's Route line and bus chip are on the map.
- `evidence-favorites` a 最愛 row opens in place with its panel, line and
  chip.

## How to get to it (user POV)

- Open a Station and tap a row anywhere but its route number or star.
- On 最愛, tap a row anywhere but its route number.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)), for example 東山里.
- **Favorites** also needs a saved Favorite; star one first (see
  [favorites.md](./favorites.md)).

Run live on 2026-12-11, desktop layout: unchecked, open, map, close and
Favorites passed. **No vehicle** was not seen, because every row had a
Backing vehicle. The Favorites step passed again after the row began to open
in place. The tab stayed 最愛 and no h1 showed.

- **Unchecked.** `$H wait $RUN '//button[@aria-expanded="false"]'` and
  `$H text $RUN '//button[@aria-expanded="false"]'`; live rows read 未核對.
  Shot `evidence-unchecked.png`.
- **Open.** `$H click $RUN '(//button[@aria-expanded="false"])[1]'`, then
  `$H wait $RUN '//button[@aria-expanded="true"]'`,
  `$H wait $RUN '//dt[.="車牌"]' 30` and `$H text $RUN '//dl[dt="車牌"]'`;
  shot `evidence-open.png` for the 站牌．東山里 board.
- **No vehicle.** The same text reads 沒有車在路上 when the row has no
  Backing vehicle. If every row has one, report it as not seen.
- **Map.** After **Open**, shot `evidence-map.png` and snapshot
  `evidence-map.txt`. The line is in the brand colour. The chip text
  `<route number> · <plate>` shows when the row has a Backing vehicle.
- **Close.** `$H click $RUN '//button[@aria-expanded="true"]'`; the row
  reads 未核對 again.
- **Favorites.** On the 最愛 tab, run **Open a row** in
  [favorites.md](./favorites.md), but shot `evidence-favorites.png`.

## Gotchas

- ETA slips and Stalled vehicles need the same Vehicle watched for minutes,
  and the real site cannot be made to produce them. Report them as not seen,
  not failed.
- 這條路線查不到班次異動 is the same state as `trip-unknown`; drive and
  report it as in [trip-changes.md](./trip-changes.md).
- 網站預估 and the row note show only on live ETAs. A row with a Scheduled
  time and no Backing vehicle shows 沒有車在路上 only in the panel.
- Once the 60 s background check answers, 最愛 rows show its result instead
  of 未核對. A closed 最愛 row goes back to that result.
- The map does not draw a Vehicle position older than 5 min.
- The ETA history is kept only while the app runs; a relaunch clears it.
