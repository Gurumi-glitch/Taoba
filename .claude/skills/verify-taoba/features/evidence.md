# Evidence panel

Rows not yet compared show their green time with a grey 未核對. Opening a
row compares its ETA with the route's Vehicle positions every 60 s while
it is open and shows the Evidence panel: plate, the Stop the bus last
passed and how many Stops away, position age and speed, and the ETA history
recorded while the app runs. The map draws the row's route line and its
bus at once. A row with no bus turns orange with 網站預估 and 沒有車在路上;
a slip or a stalled bus adds its note. Tapping a 最愛 row opens its
Station view with that row open, the same screen as from 附近.

## Sub-features

- `evidence-unchecked` rows show 未核對 until opened.
- `evidence-open` tapping a row opens its panel with 車牌, 位置 and 預估紀錄.
- `evidence-novehicle` 網站預估 and 沒有車在路上.
- `evidence-map` an open row's route line and bus are on the map.
- `evidence-favorites` a 最愛 row opens its Station with that row open.

## How to get to it (user POV)

- Open a Station and tap a row anywhere but its route number or star.
- On 最愛, tap a row anywhere but its route number.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)).

Not yet run: the handles below come from the markup.

- **Unchecked.** `$H text $RUN '//button[@aria-expanded="false"]'`; live
  rows read 未核對.
- **Open.** `$H click $RUN '(//button[@aria-expanded="false"])[1]'`, then
  `$H wait $RUN '//button[@aria-expanded="true"]'` and
  `$H wait $RUN '//*[.="車牌" or .="沒有車在路上"]'`; shot
  `evidence-open.png` for the 站牌．東山里 board.
- **Map.** After **Open**, wait for the route line to load and shot
  `evidence-map.png`: the line is blue and the bus chip shows its plate.
- **Favorites.** On the 最愛 tab,
  `$H click $RUN '(//button[@aria-expanded="false"])[1]'`, then
  `$H wait $RUN '//h1'` and `$H wait $RUN '//button[@aria-expanded="true"]'`;
  shot `evidence-favorites.png`.

## Gotchas

- Slip and stall need the same bus watched for minutes; they cannot be
  forced on the real site. Report them as not seen rather than failed.
- The ETA history is kept only while the app runs; a relaunch clears it.
