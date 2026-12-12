# Route view

Tapping a route number shows the route view without leaving the map. The
header has a back button, the route number, `往 <destination>` and the
caption `<name> · N 站 · 路上 N 輛`. Below the header are one tab per
Direction, with the tapped row's Direction selected, and then the Stops in
order, each with an ETA and a star. A bus line `<plate> · 位置 N 秒前` sits
after the Stop the bus passed. The list refreshes every 20 s with
`N 秒前更新`. The map draws every line of the route with Stop dots and
frames the route. Each Stop of the selected Direction has its name beside
its dot; a name that would cover another name or a dot hides until the
rider zooms in. Tapping a Stop row, anywhere but its star, centres the map
on that Stop at z16 or closer, and that Stop's name shows. On the phone a
full sheet drops to half first. The selected Direction is in the brand colour and the
others are grey. Bus chips show the plate. A chip is normal up to 60 s of
position age, grey up to 5 min, and hidden after that. Chips that overlap
merge into one bus icon with a bubble that lists their plates in route
order. Going back returns the map to where it was.

## Sub-features

- `route-header` 往 destination as the heading, and the caption with Stop
  and bus counts.
- `route-tabs` one tab per Direction, 往 destination; the tapped row's
  Direction starts selected.
- `route-stops` Stops in order with ETAs, the Station view's checks and a
  star (see [favorites.md](./favorites.md)).
- `route-buses` a bus line `plate · 位置 N 秒前` after a Stop; from 120 s it
  reads `位置 N 分鐘前`. The list keeps old buses in grey.
- `route-map` the route's lines, Stop dots and bus chips on the map.
- `route-names` Stop names beside the selected Direction's dots, in the
  caption style of nearby Stations; switching Direction swaps them.
- `route-pick` tapping a Stop row centres the map on that Stop, clear of
  the search box and the sheet; a full phone sheet drops to half. The star
  only stars.
- `route-merged` overlapping chips become one bus icon with a bubble of
  plates. The bubble sits right of the icon, or left when there is no
  room, and follows pan and zoom.
- `route-back` the back button reads `回到<Station name>` from a Station,
  回到搜尋結果 from search, or 回到最愛 from 最愛.

## How to get to it (user POV)

- Tap a Station row or a 最愛 row anywhere but its ETA or star, or a route
  in the search results.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)), for example 東山里.

Run live on 2026-12-11, desktop layout: open, tabs, buses, map and back
passed at 東山里 (route NL). No merged icon was seen. Names and pick ran
live on 2026-12-11 on route 1 from search, desktop and phone, light and
dark.

- **Open.** Click the first row's route number:
  `$H click $RUN '(//div[@role="button"]/span[contains(@class,"tb-pill")])[1]'`.
  A row is a `div[@role="button"]`; for one route, match the pill's text:
  `//div[@role="button"]/span[normalize-space(.)="1"]`.
  Then run
  `$H wait $RUN '//*[@role="tablist"]/button[starts-with(normalize-space(.),"往")]'`
  and `$H text $RUN '//h1/following-sibling::div'` for the caption.
  Snapshot `route-open.txt`.
- **Tabs.** Run
  `$H click $RUN '//*[@role="tablist"]/button[@aria-selected="false"]'`,
  then `$H text $RUN '//*[@role="tablist"]/button[@aria-selected="true"]'`
  and `$H text $RUN '//h1'`. Both name the other destination. Shot
  `route-tabs.png` to compare with the 路線．1 往桃園巨蛋 board.
- **Buses.** Run `$H wait $RUN '//span[contains(.,"· 位置")]' 30` and
  `$H text $RUN '//span[contains(.,"· 位置")]'`. Skip when no bus is on the
  road.
- **Map.** Shot `route-map.png` and snapshot `route-map.txt`. The chips are
  HTML, so their plates show in the snapshot and match the bus lines. A
  merged icon has no text; judge it from the shot. Buses merge only when
  close together, and the phone size, `$H size $RUN 390x844`, makes that
  likelier.
- **Names.** The names are HTML, so `$H snapshot` lists the shown ones,
  but hidden names are in it too; judge which show from the shot
  `route-names.png`.
- **Pick.** On route 1 (search `1`, as [search.md](./search.md) does), run
  `$H click $RUN '//button[.//span[normalize-space(.)="中原"]]'`, wait 1 s
  and shot `route-pick.png`: 中原 sits in the middle of the free map. Then
  click its star,
  `$H click $RUN '//div[button[.//span[normalize-space(.)="中原"]]]/button[@aria-pressed]'`,
  and shot again: the map has not moved. Click the star once more to undo.
  On the phone (`$H size $RUN 390x844`), first click
  `//button[@aria-label="展開面板"]`; after the pick,
  `//button[@aria-label="展開面板"]` matches again because the sheet is at
  half.
- **Back.** Run `$H click $RUN '//button[starts-with(@aria-label,"回到")]'`
  and `$H wait $RUN '//h1[.="東山里"]'`.

## Gotchas

- At night a route may have no bus on the road. Then `route-buses` and the
  bus chips cannot be shown. Note the time with the evidence.
- The map basemap, lines and Stop dots are WebGL. A shot of them under Xvfb
  may come out blank. Bus chips, the merged icon and the bubble are HTML
  and show either way, and so do the Stop names.
- A bus chip draws over Stop names, except the picked Stop's name, which
  draws over the chips.
- The row's click scrolls the list in WebDriver; the first shot after a
  pick can show basemap tiles still loading.
- Ages tick each second between refreshes, so a chip can turn grey or
  vanish without a refresh.
