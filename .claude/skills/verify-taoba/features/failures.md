# Failures and stale data

When updates fail the list's status line says why: 沒有網路連線, 公車網站
暫時沒有回應, or 公車網站改版了，這個 app 需要更新. After 60 s without a
successful fetch it turns orange with 顯示 N 分鐘前的資料 and 立即更新, and
the rows fade; after 5 min countdowns become a grey — with 資料過舊 while
Scheduled times, cancelled rows and 末班已過 stay. Retries come at 20 s,
40 s, 80 s, then at most every 5 min, none after a format change.

## Sub-features

- `fail-offline` 沒有網路連線.
- `fail-aging` 顯示 N 分鐘前的資料 and faded rows after 60 s.
- `fail-stale` — and 資料過舊 after 5 min.
- `fail-retry` 立即更新 fetches at once.

## How to get to it (user POV)

- Open any list (附近, 最愛, a Station, a route) and lose the network.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)).

Not yet run: the handles below come from the markup.

- **Offline.** Cut the network of the app only (unverified: taoba-verify
  has no network switch; a network namespace around `$H launch` is one
  way). Then `$H wait $RUN '//*[contains(.,"沒有網路連線")]'`.
- **Aging.** After 60 s more, `$H wait $RUN '//*[starts-with(.,"顯示") and contains(.,"分鐘前的資料")]'`;
  shot `fail-aging.png` for the 站牌．更新失敗的四種狀態 board.
- **Stale.** After 5 min, `$H wait $RUN '//*[.="資料過舊"]'`; shot
  `fail-stale.png`.
- **Retry.** Restore the network,
  `$H click $RUN '//button[normalize-space(.)="立即更新"]'` and
  `$H wait $RUN '//*[contains(.,"秒前更新")]'`.

## Gotchas

- 公車網站改版了 needs the site to send a body the app cannot read; it
  cannot be forced from outside. The Rust tests cover it with the fake
  site.
- Never block or hammer ebus.tycg.gov.tw to cause a failure; cut the
  app's own network instead.
