# Search

The box labelled 搜尋路線或站名 finds a route by its number or its name,
or a Station by its name. Matching ignores letter case and takes 台 and 臺
as the same character; the matched part of a name is bold. Any text that is
not blank replaces the tab content with the results. The app filters the
route list and the Station list it keeps on the device and refetches after
7 days, so a keystroke sends no request. The app trims the text before
matching. Picking a route opens the route view, with a back button to the
results (回到搜尋結果 on the phone, 返回 on the desktop). Picking a Station
opens the Station view. Each section shows at most 50 rows. When more
match, a line under the list says 還有 N 筆，請輸入更多字, N counting both
sections.
Focusing the box opens search and raises the sheet to full. A Station left
open stays under search, and 取消 or back returns to it at the height it had.
Picking a result replaces that Station; back then walks to the results and
then to the tab. Emptying the box keeps search open. It shows 最近搜尋, the
texts whose result the rider picked, newest first, each with 刪除, and
全部清除. With none it shows the hint
路線號碼、路線名和站名都會比對；「台」和「臺」視為同一字。 取消 leaves search
and empties the box.

## Sub-features

- `search-route` a text lists the routes whose number starts with it or
  whose name holds it, in number order, under 路線. 台北 and 臺北 find the
  same routes.
- `search-station` a name lists the Stations whose name holds it, those
  starting with it first, under 站牌.
- `search-open-route` picking a route opens its route view; 回到搜尋結果,
  or 返回 on the desktop, returns to the results.
- `search-open-station` picking a Station opens its Station view. On the
  phone layout it has 回到搜尋結果. On the desktop it has no back button
  and the 附近 and 最愛 tabs stay.
- `search-empty` a text with no match shows 找不到「<text>」.
- `search-loading` `…` while the lists load, or the error text if they
  fail.
- `search-clear` emptying the box keeps search open with 最近搜尋 or the
  hint; 取消 leaves search.
- `search-cap` a short text such as 路 shows 50 rows per section and
  還有 N 筆，請輸入更多字.
- `search-report-back` 回報問題 opens over the results or over a route or
  Station picked from them, and keeps them: back walks the report, then the
  picked view, then the results with the text kept. 取消 leaves search and
  the report together. 設定 cannot open over search: 取消 takes the gear's
  place while search is open.

## How to get to it (user POV)

- Open the app. The box sits above the tabs on the desktop panel, and over
  the map on a phone. Type into it.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`.
- The app fetches the Station list at start. The first search fetches the
  route list, which takes several requests; allow the `wait` 30 s.

Run live on 2026-12-11, desktop layout: route, open a route, Station, empty
and clear passed once the route list had loaded. Station on the phone has
not been run yet. Report over a picked route passed on 2026-12-16 on the
desktop and phone layouts.

- **Route.** Run
  `$H type $RUN '//input[@aria-label="搜尋路線或站名"]' '1'`, then
  `$H wait $RUN '//li[.="路線"]' 30`. Wait for the 路線 heading, not for
  any result. Station matches show first, so a wait on any result can pass
  before the routes arrive. Then run
  `$H text $RUN '//li[.="路線" or .="站牌"]'` and
  `$H text $RUN '//ul[@aria-label="搜尋結果"]//button'`. The first lines start
  with `1`, then `1` followed by more characters, such as `101`. Shot
  `search-route.png`.
- **Open a route.** Run
  `$H click $RUN '(//ul[@aria-label="搜尋結果"]//button)[1]'` and
  `$H wait $RUN '//h1[starts-with(.,"往 ")]'`. Shot `search-open-route.png`.
  Then run `$H click $RUN '//button[@aria-label="返回"]'` (every back
  button on the desktop is 返回; on the phone it is 回到搜尋結果) and
  `$H wait $RUN '//ul[@aria-label="搜尋結果"]'`.
- **Report over a picked route.** After **Open a route**, click
  `(//ul[@aria-label="搜尋結果"]//button)[1]` again and wait for the h1. Click
  `//button[contains(.,"回報問題")]` and wait for `//h1[.="回報問題"]`;
  `//p[contains(.,"目前畫面")]` names the route. Click
  `//button[@aria-label="返回"]` and wait for `//h1[starts-with(.,"往 ")]`,
  then click `//button[@aria-label="返回"]` again and wait for
  `//ul[@aria-label="搜尋結果"]`. The box still holds `1`. Shot
  `search-report-back.png`.
- **Station.** Run `$H clear $RUN '//input[@aria-label="搜尋路線或站名"]'`,
  then type `東山里`. Wait for
  `//ul[@aria-label="搜尋結果"]//button[normalize-space(.)="東山里"]` and check
  that `//li[.="站牌"]` exists. Click the row and wait for
  `//h1[.="東山里"]`. On the desktop, the 附近 and 最愛 tabs show and
  `//button[@aria-label="回到搜尋結果"]` is absent. Shot
  `search-open-station.png`.
- **Station on the phone.** Run `$H size $RUN 390x844` before clicking the
  Station row. After the h1 shows, click
  `//button[@aria-label="回到搜尋結果"]` and wait for
  `//ul[@aria-label="搜尋結果"]`.
- **Empty.** Clear the box, type `火星`, then
  `$H wait $RUN '//p[.="找不到「火星」"]'`.
- **Cap.** Clear the box, type `路`, wait for `//li[.="站牌"]`, then
  `$H text $RUN '//ul[@aria-label="搜尋結果"]//button'` gives 50 rows and
  `$H text $RUN '//p[contains(.,"請輸入更多字")]'`
  gives the line. The line sits under the last row, and taoba-verify
  cannot scroll, so read its text rather than shoot it.
- **Clear.** Clear the box, then
  `$H wait $RUN '//ul[@aria-label="最近搜尋"]'`; the earlier steps picked
  results, so it lists 東山里 and 1. `//button[normalize-space(.)="取消"]`
  still matches. Shot `search-clear.png`. Then
  `$H click $RUN '//button[normalize-space(.)="取消"]'` and
  `$H wait $RUN '//button[@aria-label="設定"]'`; the gear takes 取消's place
  only once search has closed.

## Gotchas

- The canvas has boards for the search box, on 首頁 and 桌面, and none for
  the results list. Compare the box with those boards. Judge the list
  against the `tb-row`, `tb-pill` and `tb-section` rows elsewhere.
- Stations that share a name but stand far apart list as separate rows with
  the same text. 王厝 has six.
