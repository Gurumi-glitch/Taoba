# Favorites

A Favorite is one of two kinds. The star at the end of each Station view
row saves that Route's Direction at that Station as a Station Favorite; each
Direction takes its own star tap. The star in the route view's head, beside
the route number, saves the whole Route as a Route Favorite. Tapping a
pressed star removes the Favorite. The 最愛 tab lists Route Favorites first,
under 路線: each row shows the route number, `往 <destination>` for each
Direction joined by ` · `, and 點開看全線到站時間, with no ETA. Tapping a
Route Favorite row opens the route view. Then comes a header per Station with
Station Favorites, followed by that Station's rows in time order with Pole
letters. Every 最愛 row but a lost one ends with a pressed star that removes
it. The list refreshes every 20 s and checks each Route against its Vehicle
positions every 60 s. Tapping a row's ETA, or its doubt tag, opens the row in
place, as on a Station view. Its Evidence panel shows under it, the map draws
its Route line and bus, and the tab stays 最愛. Tapping the ETA again closes
it. Tapping a Station row anywhere but its buttons opens the route view, and
tapping a header opens the Station. The app opens on 最愛 when a Favorite of
either kind is saved, else on 附近. The app keeps Favorites in
`favorites.json` in its app data folder.

## Sub-features

- `fav-star-station` a Station view row's star saves and removes that
  Direction.
- `fav-star-route` the route view's head star saves and removes the whole
  Route.
- `fav-list` the 最愛 tab shows a header per Station and its rows.
- `fav-route-list` the 路線 section above the Station headers, with a row
  per Route Favorite and 點開看全線到站時間.
- `fav-open-row` tapping a 最愛 row's ETA opens the row in place with its
  Evidence panel, Route line and bus; the tab stays 最愛.
- `fav-open-route` tapping a Route Favorite row opens its route view, whose
  head star is pressed.
- `fav-unstar` the star on a 最愛 row removes that Favorite.
- `fav-open-station` tapping a Station header opens the Station.
- `fav-missing` a Station Favorite the site no longer finds shows
  這站找不到 N，可能已改線 with 移除.
- `fav-route-missing` a Route Favorite whose Route the site no longer lists
  shows 找不到 N，可能已改線 with 移除.
- `fav-empty` with no Favorite, the 最愛 tab shows 還沒有最愛,
  在車站的路線旁按星號，只存那個方向；在路線頁上方按星號，存整條路線。 and
  看附近站牌.
- `fav-open` a relaunch with Favorites opens on 最愛.

## How to get to it (user POV)

- Open a Station from 附近 or search; each row ends with a star. Tap it,
  then go back to the list and tap the 最愛 tab.
- Open a route from search or from a row; the star sits in the head beside
  the route number.
- On the phone the tabs hide while a Station or search is open; go back
  first.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`. The run dir is fresh, so its app data holds
  no `favorites.json`.

Run live on 2026-12-11, desktop layout: every step then in this file
passed. The missing row with a made-up `routeId` showed
這站找不到 129，可能已改線, and 移除 emptied `favorites.json`. **Open a
row** passed again after the row began to open in place. The tab stayed
最愛, no h1 showed, and the map drew the 129 line. **Route star**, **Route
list**, **Open a Route Favorite**, **Unstar** and the lost Route Favorite
have not been run yet.

- **Empty.** `$H click $RUN '//button[@role="tab" and normalize-space(.)="最愛"]'`
  and `$H wait $RUN '//h2[.="還沒有最愛"]'`; shot `fav-empty.png`.
- **Star.** Return with `$H click $RUN '//button[normalize-space(.)="看附近站牌"]'`,
  open a Station from the list, then
  `$H click $RUN '(//button[contains(@aria-label,"加入最愛")])[1]'` and
  `$H wait $RUN '//button[@aria-pressed="true" and starts-with(@aria-label,"從最愛移除")]'`;
  shot `fav-star-station.png`.
- **List.** Click the 最愛 tab and wait for a header:
  `$H wait $RUN '//a[contains(@href,"#")]'`, then
  `$H wait $RUN '//button[@aria-expanded="false"]'`. Shot `fav-list.png`
  for the dark theme comparison with the 首頁．最愛 board.
- **Open a row.** `$H click $RUN '(//button[@aria-expanded="false"])[1]'`,
  then `$H wait $RUN '//button[@aria-expanded="true"]'` and
  `$H wait $RUN '//dt[.="車牌"]' 30`. No `h1` shows, and
  `//button[@role="tab" and normalize-space(.)="最愛" and @aria-selected="true"]`
  still matches. Shot `fav-open-row.png`. The map has the Route line and,
  when the row has a Backing vehicle, its chip.
- **Route star.** Search `1` as [search.md](./search.md) **Route** does,
  then click
  `//ul[@aria-label="搜尋結果"]//button[span[normalize-space(.)="1"]]` and
  wait for `//h1[starts-with(.,"往 ")]`. The head star takes taps once the
  route has loaded:
  `$H wait $RUN '//button[@aria-label="把 1 加入最愛" and not(@disabled)]' 30`.
  Click it and
  `$H wait $RUN '//button[@aria-label="從最愛移除 1" and @aria-pressed="true"]'`;
  shot `fav-star-route.png`.
- **Route list.** Click the 最愛 tab, then
  `$H wait $RUN '//div[span[.="路線"]]'` and
  `$H text $RUN '//a[.//span[.="點開看全線到站時間"]]'`. It reads `1`, one `往 …`
  per Direction joined by ` · `, and 點開看全線到站時間. The 路線 section sits
  above the Station header. Shot `fav-route-list.png`.
- **Open a Route Favorite.** Click
  `//a[.//span[.="點開看全線到站時間"]]` and wait for
  `//h1[starts-with(.,"往 ")]` and
  `//button[@aria-label="從最愛移除 1" and @aria-pressed="true"]`. Shot
  `fav-open-route.png`. Return with `//button[@aria-label="返回"]` (回到最愛
  on the phone) and wait for `//div[span[.="路線"]]`.
- **Open on relaunch.** Carry `favorites.json` into a fresh run dir, as
  below, then launch it and
  `$H wait $RUN2 '//button[@role="tab" and normalize-space(.)="最愛" and @aria-selected="true"]'`.
- **Unstar.** Between the `cp` and the `stop` below, on 最愛 in `$RUN`:
  click the Station row's star,
  `$H click $RUN '(//div[@role="button"]/button[@aria-pressed="true"])[1]'`,
  then the Route Favorite's star,
  `$H click $RUN '//a[.//span[.="點開看全線到站時間"]]/following-sibling::button[@aria-pressed="true"]'`,
  and `$H wait $RUN '//h2[.="還沒有最愛"]'`. Shot `fav-unstar.png`. The 還沒有最愛
  state shows only once both are gone.

`stop` deletes `$RUN/home/`, and `launch` refuses a dir that still has
`state.json`. So Favorites do not survive `stop` then `launch` on the same
dir. Copy them into a fresh run dir:

```sh
DATA=home/xdg_data_home/io.github.gurumiglitch.taoba
RUN2=<scratch dir>/verify-<ticket>-2
mkdir -p "$RUN2/$DATA"
cp "$RUN/$DATA/favorites.json" "$RUN2/$DATA/"
$H stop $RUN
$H launch $RUN2
```

## Gotchas

- `fav-missing` needs a Station Favorite the site does not find. Before
  launching `$RUN2`, edit a `routeId` under `directions` in its
  `favorites.json`. One lost Direction is enough, even when the Route's
  other Directions still show rows. Only 移除 removes it; the app never
  does.
- `fav-route-missing` needs a Route Favorite whose Route the site does not
  list. Before launching `$RUN2`, set the `routeGroup` of the entry that has
  `destinations` to a group no route has, for example `TYB99999`. Then wait
  up to 30 s for `//span[.="找不到 1，可能已改線"]`; the app first fetches the
  route list. The row has 移除 and no star. If the route list cannot be read,
  the row stays as it was.
- The desktop has no location, so the Station headers show no distance and
  keep the order the Favorites were added. The board's distances are the
  phone's.
- Route view Stop rows have no star; the head star is the route view's only
  star.
- The 回到最愛 back button shows only on the phone layout
  (`$H size $RUN 390x844`).
- Judge the route view's head star against the `Proto148-Flow-dark` board
  that ADR 0005 names.
