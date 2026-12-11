# Nearby

On open the app lists Stations near the rider in the 附近 tab, one row
per Station with distance, route count and next bus, nearest first, and a
marker for each on the map. With no Station within 300 m it lists those
within 1000 m under a label. 搜尋這個區域 appears after a pan of more than
300 m. Failures show in the list's status line like any other list.

## Sub-features

- `nearby-list` rows sorted by distance, each opening its Station.
- `nearby-widened` 300 公尺內沒有站牌，改列 1000 公尺內的站牌.
- `nearby-area` 搜尋這個區域 after a pan reruns the search there.
- `nearby-location` 開啟定位 and 只有大約位置，附近站牌可能不準 (phone
  only).

## How to get to it (user POV)

- Open the app with no Favorite saved; it opens on 附近. Otherwise tap the
  附近 tab.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`; a fresh run dir, so 附近 is the first tab.

Not yet run: the handles below come from the markup.

- **List.** `$H wait $RUN '//button[@role="tab" and @aria-selected="true" and normalize-space(.)="附近"]'`,
  then `$H wait $RUN '//*[contains(.,"條路線")]'`; shot `nearby-list.png`
  for the 首頁．最愛／附近 board with `favorites` off.
- **Open.** Click the first row's name and `$H wait $RUN '//h1'`; the
  Station view opens.

## Gotchas

- The desktop has no location and no locate button: the list is around
  the fallback centre (the last map centre kept, else 桃園火車站), so
  `nearby-location` can only be checked on a phone.
- A pan needs a drag on the map canvas; taoba-verify has no drag command
  yet, so `nearby-area` is unreachable here. Report it as skipped.
