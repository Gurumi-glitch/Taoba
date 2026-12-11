# Evidence panel

On a Station view, live ETAs show a grey 未核對 until their row is opened.
Opening a row compares its ETA with the route's Vehicle positions at once,
then every 60 s while it stays open, and shows the Evidence panel. The
panel lists 車牌, 位置 (the Stop the bus passed and how many Stops away),
更新 (position age and speed) and 預估紀錄 (the ETAs read while the app
runs). With no bus, 車牌 shows `—` and 位置 shows 沒有車在路上; a live ETA
then turns orange with 網站預估 and a 沒有車在路上 note. A slip or a
stalled bus adds a note. When the app could not read the route's trip
changes, the panel says 這條路線查不到班次異動. The map draws the row's
route line once it loads, and a chip `<route number> · <plate>` once the
evidence arrives. Closing the row sends it back to 未核對. A 最愛 row
opens in place the same way, with the same panel, line and chip; the tab
stays 最愛.

## Sub-features

- `evidence-unchecked` live Station rows show 未核對 until opened.
- `evidence-open` tapping a row opens its panel with 車牌, 位置, 更新 and
  預估紀錄; `…` or an error shows until the first answer.
- `evidence-novehicle` 網站預估 and 沒有車在路上.
- `evidence-notes` `已延後 N 次，共 +N 分` and `車輛 N 分鐘沒有移動`.
- `evidence-trip-unknown` 這條路線查不到班次異動.
- `evidence-map` an open row's route line and bus chip are on the map.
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

Run live on 2026-12-11, desktop layout: unchecked, open, map, close and Favorites passed. No vehicle
was not seen: every row had a bus. The Favorites step passed again after
the row began to open in place: the tab stayed 最愛 and no h1 showed.

- **Unchecked.** `$H wait $RUN '//button[@aria-expanded="false"]'` and
  `$H text $RUN '//button[@aria-expanded="false"]'`; live rows read 未核對.
  Shot `evidence-unchecked.png`.
- **Open.** `$H click $RUN '(//button[@aria-expanded="false"])[1]'`, then
  `$H wait $RUN '//button[@aria-expanded="true"]'`,
  `$H wait $RUN '//dt[.="車牌"]' 30` and `$H text $RUN '//dl[dt="車牌"]'`;
  shot `evidence-open.png` for the 站牌．東山里 board.
- **No vehicle.** The same text reads 沒有車在路上 when no bus backs the row.
  If every row has a bus, report it as not seen.
- **Map.** After **Open**, shot `evidence-map.png` and snapshot
  `evidence-map.txt`: the line is in the brand colour, and the chip text
  `<route number> · <plate>` shows when a bus exists.
- **Close.** `$H click $RUN '//button[@aria-expanded="true"]'`; the row
  reads 未核對 again.
- **Favorites.** On the 最愛 tab,
  `$H click $RUN '(//button[@aria-expanded="false"])[1]'`, then
  `$H wait $RUN '//button[@aria-expanded="true"]'` and
  `$H wait $RUN '//dt[.="車牌"]' 30`; no `h1` shows and the 最愛 tab stays
  selected. Shot `evidence-favorites.png`.

## Gotchas

- Slip and stall need the same bus watched for minutes; they cannot be
  forced on the real site. Report them as not seen rather than failed.
- 這條路線查不到班次異動 needs the site to refuse the route's trip
  changes; it cannot be forced. Report it as not seen.
- 網站預估 and the row note show only on live ETAs. A Scheduled row with
  no bus shows 沒有車在路上 only in the panel.
- 最愛 rows show the 60 s background check instead of 未核對 once it
  answers, and a closed 最愛 row goes back to it.
- A bus position older than 5 min is not drawn on the map.
- The ETA history is kept only while the app runs; a relaunch clears it.
