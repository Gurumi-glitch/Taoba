# Station view

Opening a Station shows its name and a caption, then one row per route and
Direction. Each row has a route number, a Pole letter when the Station has
several Poles, `往 …`, an ETA and a star. Rows are ordered 進站中 and
即將進站 first, then minute countdowns, then Scheduled and cancelled times,
then 末班已過 and 今日停駛, then 無資料. The list refreshes every 20 s and
shows one `N 秒前更新` line for the whole list. A failed refresh shows the
error text and 立即更新 instead. Tapping a row opens its Evidence panel.
Tapping the route number opens the route view.

## Sub-features

- `station-rows` one row per route and Direction: route number, 往 …, ETA.
- `station-caption` `N 條路線` for one Pole; with several,
  `N 支站牌柱 · M 個站牌 · 點地圖上的字母，那支的車移到最上面`.
- `station-states` live minutes, 即將進站, 進站中, a Scheduled time with
  班表．尚未發車, 末班已過, 今日停駛, 無資料. A cancelled Trip shows its
  struck-through time with 取消．首站發車 and
  `原因：…．下一班 HH:MM（班表）` (see [trip-changes.md](./trip-changes.md)).
  今日停駛 may show a reason under it.
- `station-live-notes` live ETAs read 未核對 until the row is opened. With
  no Backing vehicle they read 網站預估 and 沒有車在路上. Old data shows
  `位置 N 秒前` or 資料過舊 (see [failures.md](./failures.md)).
- `station-refresh` the `N 秒前更新` line counts up and drops after each
  20 s refresh.
- `station-poles` Poles are lettered A, B, C… on the rows and the map. A
  tap on a map letter moves that Pole's rows to the top under 站牌 X 的車
  with 顯示全部, and the rest under 其他站牌柱. The caption reads
  `站牌 X 的車排在前面 · 再點一次地圖字母取消`. A second tap on the letter,
  or 顯示全部, clears it.

## How to get to it (user POV)

- Tap a Station in 附近, on the map, in the search results, or a header
  on 最愛.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`. Open a Station through search as
  [search.md](./search.md) does, for example 東山里. 桃園火車站 has 2
  Poles. Unverified: whether 桃園火車站 has several Poles on the live site,
  and whether the search lists it once.

Run live on 2026-12-11, desktop layout: rows, caption, refresh and Poles
passed at 東山里 (3 Poles). The refresh drop took over 25 s while the route
list loaded; allow 90 s.

- **Rows.** Run `$H wait $RUN '//h1'`, then
  `$H wait $RUN '//button[@aria-expanded]'` and
  `$H text $RUN '//button[@aria-expanded]'`. Each line holds 往 and an ETA.
  Shot `station-rows.png`.
- **Caption.** Run `$H text $RUN '//h1/following-sibling::div'`.
- **Refresh.** Wait for the count to climb, then for it to drop. Run
  `$H wait $RUN '//span[contains(.,"秒前更新")][number(substring-before(normalize-space(.)," 秒前更新"))>=15]' 25`,
  then
  `$H wait $RUN '//span[contains(.,"秒前更新")][number(substring-before(normalize-space(.)," 秒前更新"))<5]' 90`.
- **Poles.** Run `$H click $RUN '//button[@aria-label="只看站牌柱 B 的車"]'`,
  then `$H wait $RUN '//span[.="站牌 B 的車"]'` and
  `$H wait $RUN '//div[.="其他站牌柱"]'`. Shot `station-poles.png`. Click
  the same letter again and check that 站牌 B 的車 and 顯示全部 are gone.
  A Station with one Pole has no map letters; pick another Station or
  report the step as skipped.

## Gotchas

- Which states show depends on the hour. Late at night most rows are
  末班已過 or Scheduled times. Note the time with the evidence.
- Rows are sorted before Trip changes apply. A row that a Trip change turns
  into 今日停駛 keeps the place of its Scheduled time.
- `N 秒前更新` counts from the age of the site's answer, so a cached answer
  may not restart it at 0.
- The 20 s refresh shares the 12 requests a minute with every screen, and
  refreshes get fewer of them than taps. A slower refresh while other
  screens run comes from the scheduler and is not a bug.
