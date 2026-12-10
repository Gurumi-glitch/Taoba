# Favorites

A star at the end of each Station view row and each route view Stop saves
that route at that Station as a Favorite, covering every Direction that
stops there; tapping it again removes it. The 最愛 tab lists each Station
with Favorites (in the order added on the desktop, which has no location)
and its rows in time order with Pole letters, refreshed every 20 s and
checked against the buses every 60 s. The app opens on 最愛 when a Favorite
is saved, else on 附近. Favorites live in `favorites.json` in the app data
folder.

## Sub-features

- `fav-star-station` a Station view row's star saves and removes its route.
- `fav-star-route` a route view Stop's star does the same.
- `fav-list` the 最愛 tab shows a header per Station and its rows.
- `fav-missing` a Favorite the site no longer finds shows
  這站找不到 N，可能已改線 with 移除.
- `fav-empty` with no Favorite, the 最愛 tab shows 還沒有最愛 and
  看附近站牌.
- `fav-open` a relaunch with Favorites opens on 最愛.

## How to get to it (user POV)

- Open a Station from 附近 or search; each row ends with a star. Tap it,
  then tap the 最愛 tab above the list.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`, and the run's app data holds no
  `favorites.json` (a fresh run dir).

- **Empty.** Run `$H click $RUN '//button[@role="tab" and normalize-space(.)="最愛"]'`
  and `$H wait $RUN '//h2[.="還沒有最愛"]'`; shot `fav-empty.png`.
- **Star.** Return with `$H click $RUN '//button[normalize-space(.)="看附近站牌"]'`,
  open a Station from the list, then
  `$H click $RUN '(//button[contains(@aria-label,"加入最愛")])[1]'` and
  `$H wait $RUN '//button[@aria-pressed="true" and starts-with(@aria-label,"從最愛移除")]'`;
  shot `fav-star-station.png`.
- **List.** Click the 最愛 tab and wait for a row:
  `$H wait $RUN '//a[contains(@href,"#")]'`; shot `fav-list.png` for the
  dark theme comparison with the 首頁．最愛 board.
- **Open.** Relaunch on the same app data (unverified: whether
  `$H launch` keeps the run's XDG data between launches) and check that the
  最愛 tab has `aria-selected="true"`.

## Gotchas

- `fav-missing` needs a Favorite the site does not find: edit a `routeId`
  in the run's `favorites.json` before relaunching. The app never removes it
  by itself; only 移除 does.
- The desktop has no location, so the Station headers show no distance and
  keep the order added; the board's distances are the phone's.
- No board shows the route view star; judge it against the Station view
  star on the 站牌．東山里 board.
