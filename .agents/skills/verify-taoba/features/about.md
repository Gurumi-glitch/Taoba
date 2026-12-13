# About screen

The About screen tells the user which version is running, where the bus data
comes from, 桃園市政府公車動態系統, and the licence of the base map. The
version comes from the Rust `app_info` command, so a correct version also
proves the UI reaches the Rust side.

## Sub-features

- `about-version` shows the version from `package.json`, read through IPC.
- `about-source` shows the data source line.
- `about-map` shows the three NLSC map attribution lines.
- `about-title` the window title is `桃吧！`.

## How to get to it (user POV)

- Open the app on the 附近 tab. With saved Favorites the app opens on 最愛;
  tap the 附近 tab first. Scroll down below the 附近 list to About, headed
  關於, on both layouts. About shows only with no Station open and an empty
  search box. When a menu or settings entry leads to it, add that entry
  point here.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok`, and the 附近 tab is selected with no
  Station open. A fresh run dir starts there.

Run live on 2026-12-11: every step passed.

- **Version.** Wait for the value next to 版本, then read it. Run
  `$H wait $RUN '//dt[.="版本"]/following-sibling::dd[1][normalize-space(.)!="…"]'`
  and `$H text $RUN '//dt[.="版本"]/following-sibling::dd[1]'`. Output equals
  `node -p 'require("./package.json").version'`, `0.1.0` today.
- **Source.** Run `$H text $RUN '//p[starts-with(.,"資料來源")]'`. Output is
  `資料來源：桃園市政府公車動態系統`.
- **Map attribution.** Run `$H text $RUN '//h2[.="地圖"]/following-sibling::p'`.
  It prints three lines: the NLSC 2025 map name, the Open Government Data
  License sentence, and `政府資料開放授權條款：https://data.gov.tw/license`.
- **Title.** `$H doctor $RUN` already checks it; `snapshot` records it as
  `title: 桃吧！`.
- **Proof.** Run `$H snapshot $RUN $RUN/evidence/about-version.txt` and
  `$H shot $RUN $RUN/evidence/about-version.png`. The text file has the
  title, the version and all four attribution lines. The screenshot shows
  them on the dark theme.

## Gotchas

- Reading the version without the `wait` can return `…`, the placeholder
  shown before `app_info` answers. `無法讀取版本` means the IPC call failed.
  Report it as a failure instead of retrying until it passes.
- The token font Noto Sans TC is not bundled. Text renders with whatever
  the owner's fontconfig picks, Noto Sans CJK TC today. A font mismatch with
  the canvas boards is a known gap, not a driving error.
- For a whole container, WebKit's `text` collapses line breaks. Read
  individual elements when the exact lines matter.
