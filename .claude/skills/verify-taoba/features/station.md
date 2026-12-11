# Station view

Opening a Station lists every route and Direction that stops there, one
row each with its next ETA and a source word, ordered countdowns first,
then Scheduled times, then 末班已過 and 今日停駛, then 無資料. The list
refreshes every 20 s while it shows, with one N 秒前更新 for the list. A
Station with several Poles letters them A, B, C… on the rows and the map.

## Sub-features

- `station-rows` one row per route and Direction: route pill, 往 …, ETA.
- `station-states` live minutes, 即將進站, 進站中, a Scheduled time with
  班表．尚未發車, 末班已過, 今日停駛, 無資料.
- `station-refresh` the N 秒前更新 line counts up and resets every 20 s.
- `station-poles` a tap on a map letter moves that Pole's rows to the top
  under 站牌 X 的車; a second tap clears it.

## How to get to it (user POV)

- Tap a Station in 附近, on the map, or in the search results.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`. Open a Station through search as
  [search.md](./search.md) does; 13209 (the 桃園火車站 sample) has 4 Poles.

Not yet run: the handles below come from the markup.

- **Rows.** `$H wait $RUN '//h1'`, then
  `$H text $RUN '//button[@aria-expanded]'`; each line holds 往 and an ETA.
  Shot `station-rows.png`.
- **Refresh.** `$H text $RUN '//*[contains(.,"秒前更新")]'` twice, 25 s
  apart; the second count is below 25.
- **Poles.** Click a map letter `$H click $RUN '//button[.="A"]'`, then
  `$H wait $RUN '//*[starts-with(.,"站牌 A 的車")]'`; shot
  `station-poles.png`.

## Gotchas

- Which states show depends on the hour: late at night most rows are
  末班已過 or Scheduled times. Note the time with the evidence.
- The 20 s refresh shares the 12 requests a minute with every screen;
  a slower refresh while other screens run is the scheduler, not a bug.
