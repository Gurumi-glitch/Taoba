# Favorites

A star at the end of each Station view row and each route view Stop saves
that Route at that Station as a Favorite. A Favorite covers every Direction
of the Route that stops there. Tapping the star again removes the Favorite.
The 最愛 tab lists a header per Station with Favorites, then that Station's
rows in time order with Pole letters. The list refreshes every 20 s and
checks each Route against its Vehicle positions every 60 s. Tapping a row
opens it in place, as on a Station view. Its Evidence panel shows under it,
the map draws its Route line and bus, and the tab stays 最愛. Tapping the row
again closes it. Tapping a header opens the Station, and tapping a route
number opens the route view. The app opens on 最愛 when a Favorite is saved,
else on 附近. The app keeps Favorites in `favorites.json` in its app data
folder.

## Sub-features

- `fav-star-station` a Station view row's star saves and removes its Route.
- `fav-star-route` a route view Stop's star does the same.
- `fav-list` the 最愛 tab shows a header per Station and its rows.
- `fav-open-row` tapping a 最愛 row opens it in place with its Evidence
  panel, Route line and bus; the tab stays 最愛.
- `fav-open-station` tapping a Station header opens the Station.
- `fav-missing` a Favorite the site no longer finds shows
  這站找不到 N，可能已改線 with 移除.
- `fav-empty` with no Favorite, the 最愛 tab shows 還沒有最愛 and
  看附近站牌.
- `fav-open` a relaunch with Favorites opens on 最愛.

## How to get to it (user POV)

- Open a Station from 附近 or search; each row ends with a star. Tap it,
  then go back to the list and tap the 最愛 tab.
- On the phone the tabs hide while a Station or search is open; go back
  first.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`. The run dir is fresh, so its app data holds
  no `favorites.json`.

Run live on 2026-12-11, desktop layout: every step passed. The missing row
with a made-up `routeId` showed 這站找不到 129，可能已改線, and 移除 emptied
`favorites.json`. **Open a row** passed again after the row began to open in
place. The tab stayed 最愛, no h1 showed, and the map drew the 129 line.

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
- **Star from the route.** On 最愛, click the row's route number:
  `$H click $RUN '(//div[@role="button"]/span[contains(@class,"tb-pill")])[1]'`.
  In the route view, click
  `(//button[starts-with(@aria-label,"把 ")])[1]` and wait for that Stop's
  `aria-pressed="true"`. Click it again to remove it.
- **Open on relaunch.** Carry `favorites.json` into a fresh run dir, as
  below, then launch it and
  `$H wait $RUN2 '//button[@role="tab" and normalize-space(.)="最愛" and @aria-selected="true"]'`.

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

- `fav-missing` needs a Favorite the site does not find. Before launching
  `$RUN2`, edit a `routeId` under `directions` in its `favorites.json`. One
  lost Direction is enough, even when the Route's other Directions still
  show rows. Only 移除 removes it; the app never does.
- The desktop has no location, so the Station headers show no distance and
  keep the order the Favorites were added. The board's distances are the
  phone's.
- 最愛 rows have no star; unstar from the Station or route view.
- The 回到最愛 back button shows only on the phone layout
  (`$H size $RUN 390x844`).
- No board shows the route view star; judge it against the Station view
  star on the 站牌．東山里 board.
