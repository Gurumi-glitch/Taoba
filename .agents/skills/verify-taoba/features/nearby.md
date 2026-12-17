# Nearby

The 附近 tab lists Stations within 300 m of the search point. Each row
shows the Station name, its distance (`N 公尺` or `N.N 公里`) and, when
known, the next bus's route number and ETA. Rows keep the order the site
sends; the app does not sort them. With no Station within 300 m, the list
shows those within 1000 m under a label. A status line shows `N 秒前更新`
and the data source. The list refreshes every 60 s. The map shows one
marker per Station, labelled with its name. Markers hide while a Station or
Route is open. 搜尋這個區域 appears on 附近 once the map centre is more
than 300 m from the last search point. It never shows on 最愛, on search
results, in a route view or while a Station is open.

## Sub-features

- `nearby-list` rows with name, distance and next bus; a row opens its
  Station.
- `nearby-status` `N 秒前更新` with 資料來源：桃園市政府公車動態系統.
- `nearby-widened` 300 公尺內沒有站牌，改列 1000 公尺內的站牌, or
  1000 公尺內沒有站牌 when that is empty too.
- `nearby-markers` one map marker per row; tapping it opens the Station.
- `nearby-area` 搜尋這個區域 after a pan reruns the search at the map
  centre.
- `nearby-location` 開啟定位 and 只有大約位置，附近站牌可能不準 with
  開啟精確位置, on the phone only.
- `nearby-locate` on the phone, 回到我的位置 stays on the map whatever the
  location state. With location on and allowed it moves the map to the
  rider. Otherwise it opens a centred dialog, never at startup:
  開啟定位，看你附近的站牌 when the device's location is off (開啟定位
  opens Android's location switch page) or the app may still ask (開啟定位
  shows Android's permission prompt); 開啟精確位置 once a visit with only
  an approximate location; 手機設定關掉了位置權限 with 開啟設定 once
  Android will not ask again. Location allowed again in Android's settings
  moves the map with no dialog. 取消, Esc, back and a tap outside close it.
  On iOS it shows only once the rider is found, with no dialog.

## How to get to it (user POV)

- Open the app with no Favorite saved; it opens on 附近. Otherwise tap the
  附近 tab.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`. The run dir is fresh, so 附近 is the first
  tab.

Run live on 2026-12-11, desktop layout: list, status and open passed. Rows
came nearest first.

- **List.**
  `$H wait $RUN '//button[@role="tab" and @aria-selected="true" and normalize-space(.)="附近"]'`,
  then `$H wait $RUN '//a[contains(@href,"#")]//span[contains(.,"公尺")]'`
  and `$H text $RUN '//a[contains(@href,"#")]//span[contains(.,"公尺")]'`
  for the distances. Snapshot `nearby-list.txt` (row and marker names) and
  shot `nearby-list.png` for the 首頁．最愛／附近 board with `favorites` off.
- **Status.** `$H wait $RUN '//span[contains(.,"秒前更新")]'`.
- **Open.** `$H click $RUN '(//a[contains(@href,"#")])[1]'`, then
  `$H wait $RUN '//h1'`; the Station view opens and the markers hide.
  Shot `nearby-open.png`. Tap the 附近 tab to return to the list.
- **Area.** Pan with the keyboard: `$H click $RUN '//canvas'`, then run
  `$H type $RUN '//canvas' $'\uE014'` once per arrow press. Six presses at
  the default zoom pass 300 m. Then
  `$H wait $RUN '//button[normalize-space(.)="搜尋這個區域"]'`, snapshot
  the row names, click the button and check that the names change and the
  button hides. Shot `nearby-area.png`. Tap 最愛: the button is absent.
  Tap 附近 after another pan: it shows again.

## Gotchas

- The desktop has no location, no locate button and no location dialog,
  also in a phone-sized window. The list centres on the last kept map
  centre, else 桃園火車站, so `nearby-location` and `nearby-locate` can only
  be checked on a phone.
- A fresh run has empty app data, so it starts at 桃園火車站, which has
  Stations within 300 m. `nearby-widened` is then unreachable; report it as
  skipped.
- taoba-verify has no drag command, so pan with the arrow keys as in
  **Area**. Several keys in one `type` move the map only once; send one
  key per `type`.
- A location fix that lands after 附近 opened moves the search point to the
  rider and asks 附近 again. The desktop has no location, so this can only
  be checked on a phone.
