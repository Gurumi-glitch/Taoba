# Failures and stale data

When a list's update fails, its status line can show the reason:
沒有網路連線, 公車網站暫時沒有回應, or 公車網站改版了，這個 app 需要更新. If
nothing has loaded yet, the reason and 立即更新 show at once. If data has
loaded, they show once that data is over 60 s old, with 顯示 N 分鐘前的資料
under the reason. Until then the normal `N 秒前更新` line stays. From 60 s,
live countdowns turn grey. After 5 min they become `—` with 資料過舊.
Scheduled times, cancelled rows and 末班已過 stay. Retries wait 20 s, 40 s
and 80 s, then 5 min each. After a format change the app stops retrying and
adds `· 不會自動重試` to the status line. 立即更新 always fetches at once.

## Sub-features

- `fail-offline` 沒有網路連線 with 立即更新.
- `fail-cold` a failure before anything loaded shows the reason and
  立即更新, with no 顯示 N 分鐘前的資料.
- `fail-aging` 顯示 N 分鐘前的資料 and grey countdowns after 60 s.
- `fail-stale` `—` and 資料過舊 after 5 min.
- `fail-halted` `· 不會自動重試` after a format change.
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
  $H wait "$RUN" '//button[normalize-space(.)="立即更新"]'
  $H snapshot "$RUN" "$RUN/evidence/fail-cold.txt"
  $H shot "$RUN" "$RUN/evidence/fail-cold.png"
  $H click "$RUN" '//button[normalize-space(.)="立即更新"]'
  $H wait "$RUN" '//*[.="沒有網路連線"]'
  $H stop "$RUN"
  EOF
  unshare -rn bash "$RUN.offline.sh" "$H" "$RUN"
  ```

  This proves `fail-offline`, `fail-cold` and a manual retry on 附近. The
  snapshot holds no 分鐘前的資料.
- **Mid-run cut.** `fail-aging`, `fail-stale` and the retry that recovers
  need the link cut after the data loads. Cutting it needs root, a veth and
  NAT; report these as skipped unless that is set up. With that setup, open
  a Station, wait for `//span[contains(.,"秒前更新")]` and cut the link.
  Wait up to 90 s for
  `//*[starts-with(.,"顯示") and contains(.,"分鐘前的資料")]` and shot
  `fail-aging.png` for the 站牌．更新失敗的四種狀態 board. Wait up to 330 s
  for `//*[.="資料過舊"]` and shot `fail-stale.png`. Restore the link, click
  `//button[normalize-space(.)="立即更新"]` and wait for
  `//span[contains(.,"秒前更新")]`.

## Gotchas

- 公車網站改版了 and `· 不會自動重試` need the site to send a body the app
  cannot read, which nothing outside the site can force. The Rust tests
  cover them with the fake site.
- 附近 refreshes every 60 s, not 20 s, so its first failed refresh after a
  load already shows the reason.
- Cause a failure by cutting the app's own network. Never block or hammer
  ebus.tycg.gov.tw.
