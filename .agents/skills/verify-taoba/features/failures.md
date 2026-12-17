# Failures and stale data

When a list's update fails, its status line becomes one button: a warning
icon, one line of text, and 立即更新 at the end; a tap anywhere on it
fetches at once. If nothing has loaded yet, the button shows at once and
its text is the reason: 沒有網路連線, 公車網站暫時沒有回應, or
公車網站改版了，這個 app 需要更新. If data has loaded, the button shows once
that data is over 60 s old, and its text is `更新失敗，顯示 N 秒前的資料`
(`N 分鐘前` from 120 s), or the format change reason after a format change.
Until then the normal `N 秒前更新` line stays. From 60 s, live countdowns
turn grey with `N 秒前的資料` under them. Past 5 min, 附近 and the Station
view show only 超過 5 分鐘沒更新的不顯示時間 and skeleton rows. On a route
view and on 最愛, live countdowns become skeletons and Scheduled times,
cancelled rows and 末班已過 stay. Retries wait 20 s, 40 s and 80 s, then
5 min each. After a format change the app stops retrying until 立即更新 is
tapped; the button does not say that it stopped. 立即更新 always fetches at
once.

## Sub-features

- `fail-offline` 沒有網路連線 with 立即更新.
- `fail-cold` a failure before anything loaded shows the reason and
  立即更新, with no 的資料.
- `fail-aging` `更新失敗，顯示 N 秒前的資料` and grey countdowns after 60 s.
- `fail-stale` 超過 5 分鐘沒更新的不顯示時間 and skeleton rows after 5 min.
- `fail-halted` after a format change, 公車網站改版了，這個 app 需要更新 in
  place of the data age, and no more retries.
- `fail-retry` 立即更新 fetches at once.

## How to get to it (user POV)

- Open any list (附近, 最愛, a Station, a route) and lose the network.

## Driving it with taoba-verify

taoba-verify has no network switch. Only the cold start is reachable: run
the whole session in a network namespace with no outside link.

Run live on 2026-12-11: the cold start passed inside `unshare -rn`, and
`launch` built offline. The mid-run cut was not run.

- **Cold start offline.** From the repo root, with `H` and a fresh `RUN`:

  ```sh
  cat > "$RUN.offline.sh" <<'EOF'
  H=$1 RUN=$2
  ip link set lo up
  $H launch "$RUN"
  $H wait "$RUN" '//*[.="沒有網路連線"]' 30
  $H wait "$RUN" '//button[span[.="立即更新"]]'
  $H snapshot "$RUN" "$RUN/evidence/fail-cold.txt"
  $H shot "$RUN" "$RUN/evidence/fail-cold.png"
  $H click "$RUN" '//button[span[.="立即更新"]]'
  $H wait "$RUN" '//*[.="沒有網路連線"]'
  $H stop "$RUN"
  EOF
  unshare -rn bash "$RUN.offline.sh" "$H" "$RUN"
  ```

  This proves `fail-offline`, `fail-cold` and a manual retry on 附近. The
  snapshot holds no 的資料. The reason and 立即更新 are two spans in one
  button, so match 立即更新 as a span.
- **Mid-run cut.** `fail-aging`, `fail-stale` and the retry that recovers
  need the link cut after the data loads. Cutting it needs root, a veth and
  NAT; report these as skipped unless that is set up. With that setup, open
  a Station, wait for `//span[contains(.,"秒前更新")]` and cut the link.
  Wait up to 90 s for `//span[starts-with(.,"更新失敗，顯示")]` and shot
  `fail-aging.png` for the 站牌．更新失敗的四種狀態 board. Wait up to 330 s
  for `//div[.="超過 5 分鐘沒更新的不顯示時間"]` and shot `fail-stale.png`.
  Restore the link, click `//button[span[.="立即更新"]]` and wait for
  `//span[contains(.,"秒前更新")]`.

## Gotchas

- 公車網站改版了 needs the site to send a body the app cannot read, which
  nothing outside the site can force. The Rust tests cover it with the fake
  site, and `StationView.test.ts` pins the button's text.
- 附近 refreshes every 60 s, not 20 s, so its first failed refresh after a
  load already shows the failure button.
- Cause a failure by cutting the app's own network. Never block or hammer
  ebus.tycg.gov.tw.
