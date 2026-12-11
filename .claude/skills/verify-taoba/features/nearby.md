# Nearby

The 附近 tab lists Stations within 300 m of the search point. Each row
shows the Station name, its distance (`N 公尺` or `N.N 公里`) and, when
known, the next bus's route number and ETA. Rows keep the order the site
sends; the app does not sort them. With no Station within 300 m the list
shows those within 1000 m under a label. A status line shows `N 秒前更新`
and the data source, and the list refreshes every 60 s. The map shows one
marker per Station, labelled with its name. Markers hide while a Station
or route is open. 搜尋這個區域 appears once the map centre is more than
300 m from the last search point.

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
  開啟精確位置 (phone only).

## How to get to it (user POV)

- Open the app with no Favorite saved; it opens on 附近. Otherwise tap the
  附近 tab.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`; a fresh run dir, so 附近 is the first tab.

Run live on 2026-12-11, desktop layout: list, status and open passed. Rows came nearest first.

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

## Gotchas

- The desktop has no location and no locate button: the list is around
  the fallback centre (the last map centre kept, else 桃園火車站), so
  `nearby-location` can only be checked on a phone.
- A fresh run has empty app data, so it starts at 桃園火車站, which has
  Stations within 300 m. `nearby-widened` is then unreachable; report it as
  skipped.
- A pan needs a drag on the map canvas; taoba-verify has no drag command
  yet, so `nearby-area` is unreachable here. Report it as skipped.
- 搜尋這個區域 is not tied to the 附近 tab: it also shows on 最愛 after a
  pan, and hides while a Station is open.
