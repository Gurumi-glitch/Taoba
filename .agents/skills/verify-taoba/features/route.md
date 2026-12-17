# Route view

Tapping a route number shows the route view without leaving the map. The
header has a back button, the route number, `往 <destination>`, the
caption `N 站 · 路上 N 輛` and a star that saves the whole Route (see
[favorites.md](./favorites.md)). Below the header are one tab per
Direction, with the tapped row's Direction selected. Under the tabs sit a
times row, the 我這站 card and a wait button, and then the Stops in
order, each with an ETA and no star. The times row reads
`今天 首班 HH:MM · 末班 HH:MM` with `<first Stop>發車時間` and 時刻表, and a
tap opens the timetable; it reads 今天沒有班次,
網站沒有提供這條路線的時刻表 or `時刻表沒有載入：…` instead when there is
none. A failed timetable has 再試一次, which asks for the timetable alone
and is disabled until that answer comes back. 我這站 names the Stop the rider came from, marked 你點進來的站 in the
list, with its ETA and its bus. Opened from search or 候車, it says
點下方站牌，選你上車的站 until a Stop row is tapped. The wait button reads
在這等車, 改等這站 while the rider waits at another Stop, or 等候中 › at the
Stop waited at. It is disabled until 我這站 names a Stop, and a tap starts
the wait and opens the 候車 tab. A bus line `<plate> · 位置 N 秒前` sits
after the Stop the bus passed. The list refreshes every 20 s with
`N 秒前更新`. The map draws every line of the route with Stop dots and
frames the route. Each Stop of the selected Direction has its name beside
its dot; a name that would cover another name or a dot hides until the
rider zooms in. Tapping a Stop row makes it 我這站 and centres the map on
that Stop at z16 or closer, and that Stop's name shows. On the phone a full
sheet drops to half first. The selected Direction is in the brand colour
and the others are grey. Bus chips show the plate. A chip is normal up to 60 s of
position age, grey up to 5 min, and hidden after that. Chips that overlap
merge into one bus icon with a bubble that lists their plates in route
order. Going back returns the map to where it was.

## Sub-features

- `route-header` 往 destination as the heading, the caption with Stop
  and bus counts, and the head star.
- `route-tabs` one tab per Direction, 往 destination; the tapped row's
  Direction starts selected.
- `route-times` today's first and last bus with 時刻表, which opens the
  timetable; 再試一次 on a timetable that failed to load.
- `route-mine` the 我這站 card: the Stop the rider came from, or
  點下方站牌，選你上車的站 until a Stop row is tapped.
- `route-wait` 在這等車, 改等這站 or 等候中 ›; disabled until 我這站 names a
  Stop.
- `route-stops` Stops in order with ETAs and the Station view's checks.
- `route-buses` a bus line `plate · 位置 N 秒前` after a Stop; from 120 s it
  reads `位置 N 分鐘前`. The list keeps old buses in grey.
- `route-map` the route's lines, Stop dots and bus chips on the map.
- `route-names` Stop names beside the selected Direction's dots, in the
  caption style of nearby Stations; switching Direction swaps them.
- `route-pick` tapping a Stop row makes it 我這站 and centres the map on
  that Stop, clear of the search box and the sheet; a full phone sheet
  drops to half.
- `route-merged` overlapping chips become one bus icon with a bubble of
  plates. The bubble sits right of the icon, or left when there is no
  room, and follows pan and zoom.
- `route-back` on the phone the back button reads `回到<Station name>` from
  a Station, 回到搜尋結果 from search, 回到最愛 from 最愛, or 回到候車 from
  候車. On the desktop every back button reads 返回.

## How to get to it (user POV)

- Tap a Station row or a 最愛 row anywhere but its ETA or star, or a route
  in the search results.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)), for example 東山里.

Run live on 2026-12-11, desktop layout: open, tabs, buses, map and back
passed at 東山里 (route NL). No merged icon was seen. **Times and 我這站**
and the **Back** XPaths have not been run yet. Names and pick ran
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
  and shot `route-pick.png`: 中原 sits in the middle of the free map.
  On the phone (`$H size $RUN 390x844`), first click
  `//button[@aria-label="展開面板"]`; after the pick,
  `//button[@aria-label="展開面板"]` matches again because the sheet is at
  half.
- **Times and 我這站.** After **Open** from 東山里, run
  `$H text $RUN '//button[span[normalize-space(.)="時刻表"]]'` for the times
  row and `$H text $RUN '//section[@aria-label="我這站"]'`; it names the
  Stop the row was at. `//button[normalize-space(.)="在這等車" and not(@disabled)]`
  matches. Do not tap it unless the run checks 候車: it starts a Wait.
- **Back.** On the desktop run `$H click $RUN '//button[@aria-label="返回"]'`;
  on the phone, `$H click $RUN '//button[@aria-label="回到東山里"]'`. Then
  `$H wait $RUN '//h1[.="東山里"]'`.

## Gotchas

- At night a route may have no bus on the road. Then `route-buses` and the
  bus chips cannot be shown. Note the time with the evidence.
- The map basemap, lines and Stop dots are WebGL. A shot of them under Xvfb
  may come out blank. Bus chips, the merged icon and the bubble are HTML
  and show either way, and so do the Stop names.
- A bus chip draws over Stop names, except the picked Stop's name, which
  draws over the chips. The picked name still draws under every map button
  (放大, 縮小, 回到我的位置, 回報問題) and under the map credit: a long
  name runs behind a button (#201). To see it, pick a Stop near the
  right edge on the phone, or pan its name under 回到我的位置.
- The row's click scrolls the list in WebDriver; the first shot after a
  pick can show basemap tiles still loading.
- Ages tick each second between refreshes, so a chip can turn grey or
  vanish without a refresh.
