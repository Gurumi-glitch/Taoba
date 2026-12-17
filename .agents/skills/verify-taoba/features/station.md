# Station view

Opening a Station shows its name and a caption, then one row per route and
Direction. Each row has a route number, `往 …`, an ETA and a star, and no
Pole letter. Rows are ordered 進站中 and 即將進站 first, then minute
countdowns, then Scheduled and cancelled times, then First-stop departures,
then Headways (shortest first), then 無資料, then 末班已過 and 今日停駛. The
list refreshes every 20 s and shows one `N 秒前更新` line for
the whole list. A failed refresh turns that line into the failure button
once the data is over 60 s old, or at once when nothing has loaded (see
[failures.md](./failures.md)). Tapping a row's ETA, or its doubt tag, opens
its Evidence panel. Tapping the row anywhere but its buttons opens the route
view.

## Sub-features

- `station-rows` one row per route and Direction: route number, 往 …, ETA.
- `station-caption` `N 條路線` for one Pole; with several,
  `N 條路線 · N 支站牌柱`. A known rider location adds the distance first.
- `station-states` live minutes, 即將進站, 進站中, a Scheduled time with
  班表．尚未發車, a First-stop departure with 首站發車 in amber, a Headway
  as `每 N 分` with 網站只給班距, 末班已過, 今日停駛, 無資料. A cancelled Trip shows its
  struck-through time with 取消．首站發車 and
  `原因：…．下一班 HH:MM（班表）` (see [trip-changes.md](./trip-changes.md)).
  今日停駛 may show a reason under it.
- `station-live-notes` a row not yet checked carries no mark (see
  [evidence.md](./evidence.md)). A checked live ETA with no Backing vehicle
  reads 網站預估 with a 沒有車在路上 tag. Data over 60 s old turns live ETAs
  grey with `N 秒前的資料`, or `位置 N 秒前` on an open row whose bus
  position is old. Past 5 min the list shows only
  超過 5 分鐘沒更新的不顯示時間 and skeleton rows (see
  [failures.md](./failures.md)).
- `station-refresh` the `N 秒前更新` line counts up and drops after each
  20 s refresh.
- `station-poles` with several Poles, chips 全部, 站牌 A, 站牌 B… sit
  above the rows, 全部 picked, and the map marks each Pole with its letter.
  A chip, or the Pole's map letter, shows only that Pole's rows, still in
  time order. 全部, or a second tap on the same map letter, shows every
  row again.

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
- **Poles.** Run `$H text $RUN '//div[@aria-label="篩選站牌柱"]/button'`;
  it gives 全部, then 站牌 A, 站牌 B…. Click
  `//div[@aria-label="篩選站牌柱"]/button[normalize-space(.)="站牌 B"]` and
  wait for
  `//div[@aria-label="篩選站牌柱"]/button[normalize-space(.)="站牌 B" and @aria-pressed="true"]`.
  `$H text $RUN '//div[@role="button"]/span[contains(@class,"tb-pill")]'`
  lists only Pole B's routes; compare it with the list under 全部. Shot `station-poles.png`. Click
  `//div[@aria-label="篩選站牌柱"]/button[normalize-space(.)="全部"]` and wait
  for it with `@aria-pressed="true"`. Then
  `$H click $RUN '//button[@aria-label="只看站牌柱 B 的車"]'` and wait for
  the 站牌 B chip pressed again; click the letter once more and wait for 全部
  pressed. A Station with one Pole has no chips and no map letters; pick
  another Station or report the step as skipped.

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
