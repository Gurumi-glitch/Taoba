# Search

The search box at the top of the panel finds a route by its number or a
Station by its name. Typing filters the route list and the Station list the
app keeps on the device (refetched after 7 days), so results appear without
a request per keystroke. Picking a route opens the route view; picking a
Station opens the Station view. Both then offer 回到搜尋結果.

## Sub-features

- `search-route` a number lists the routes whose number starts with it, in
  number order, under 路線.
- `search-station` a name lists the Stations whose name holds it, those
  starting with it first, under 站牌.
- `search-open-route` picking a route opens its route view.
- `search-open-station` picking a Station opens its Station view.
- `search-empty` a text with no match shows 找不到「<text>」.
- `search-clear` emptying the box returns to 附近.

## How to get to it (user POV)

- Open the app. The box labelled 搜尋路線或站名 sits above the 附近 tab on
  the desktop panel (over the map on a phone). Type into it.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`.
- The first search fetches the route and Stop lists from the site; allow
  the `wait` its 20 s.

- **Route.** Run
  `$H type $RUN '//input[@aria-label="搜尋路線或站名"]' '1'`, then
  `$H wait $RUN '//ul[@aria-label="搜尋結果"]//a'` and
  `$H text $RUN '//ul[@aria-label="搜尋結果"]//a'`. The first lines start
  with `1`, then `1` followed by more characters, such as `101`.
- **Open a route.** Run
  `$H click $RUN '//ul[@aria-label="搜尋結果"]//a[starts-with(normalize-space(.),"1 ")]'`
  and `$H wait $RUN '//h1[starts-with(.,"往 ")]'`. The route view shows; then
  `$H click $RUN '//button[@aria-label="回到搜尋結果"]'` returns to the list.
- **Station.** In a fresh launch (`type` appends, see Gotchas), type a
  name, such as `東山里`, into the box, then click
  `//ul[@aria-label="搜尋結果"]//a[normalize-space(.)="東山里"]` and wait for
  `//h1[.="東山里"]`.
- **Proof.** `$H shot $RUN $RUN/evidence/search-route.png` with results
  showing, and `search-open-route.png`, `search-open-station.png` after each
  pick.

## Gotchas

- `type` appends to the box and the tool has no clear command: start a
  fresh launch for each search text.
- The canvas has no board for the results list (only the box on 首頁 and
  桌面). Compare the box with the boards; judge the list against the
  `tb-row`, `tb-pill` and `tb-section` rows elsewhere.
- Same-name Stations far apart (王厝 has six) list as separate rows with
  the same text.
