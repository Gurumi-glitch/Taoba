桃園公車 is a personal Android and Linux desktop app that answers three
questions about a Taoyuan city bus: has it left, where is it, and when will it
reach my stop. It reads the city's bus website (桃園市政府公車動態系統) and
nothing else. The look comes from one rule the owner set after being misled by
other apps: **no noise, and never a made-up number**. The map is the home
screen. A sheet of plain rows sits over it. Every colour on a row stands for a
fact the data shows.

## Content fundamentals

- Language is Traditional Chinese (zh-TW) with full-width punctuation
  (，。「」). Digits are half-width, with a space either side when they are not
  glued to a unit: 「已延後 3 次，共 +7 分」, 「車輛 4 分鐘沒有移動」. Minutes
  read `12 分`, clock times `16:03`.
- Write facts, not guesses. Say what the data shows and stop. 「沒有車在路上」
  is a fact. 「可能會誤點」 is a guess and is never written. A doubt line names
  the number behind it, such as how many delays or how many minutes stalled.
- The source is always on screen. Every list ends with the caption
  「資料來源：桃園市政府公車動態系統」, and every map shows 「© 內政部國土測繪中心」.
- Data age is one line per list, not per row: 「8 秒前更新」. When the last good
  fetch is over 60 s old, the line becomes the orange bar
  「更新失敗，顯示 72 秒前的資料」 with 立即更新.
- Words the website uses stay as they are: 即將進站, 進站中, 末班已過, 今日停駛.
  The app adds only 班表．尚未發車, for a scheduled time with no vehicle yet,
  and its own doubt lines.
- No emoji and no exclamation marks. Buttons are short verbs: 立即更新,
  看附近站牌, 加入最愛.

## Visual foundations

### Colour

| Row shows | Token | Example |
| --- | --- | --- |
| A vehicle is on the road and the ETA comes from it | `live` | `12 分`, badge 即將進站 on `live-tint` |
| Only the timetable, no vehicle yet | `ink` in a dashed `line-strong` box | `16:03` · 班表．尚未發車 |
| A fact that makes the ETA doubtful | `doubt` on `doubt-tint` | 沒有車在路上 / 已延後 3 次，共 +7 分 / 車輛 4 分鐘沒有移動 |
| The trip is cancelled | `cancel`, time struck through, reason on `cancel-tint` | ~~17:08~~ 停駛：車輛故障 · 下一班 17:38 |
| No service | `idle` | 末班已過, 今日停駛, 無資料 |

- `brand` (deep blue) is the app's only accent: the selected route's line, the
  active tab, links, the primary button. It never marks a state, so a blue
  thing always means "this is what you picked".
- Green and orange also differ in lightness and always carry words. Red rows
  are struck through. Hue alone never tells two states apart.
- The basemap is NLSC EMAP drawn in grayscale (`raster-saturation: -1`). It
  reads as `map-ground` with `map-road` streets, so only route lines, stops and
  buses have colour. In dark the same tiles are inverted with
  `raster-brightness-min` above `raster-brightness-max`. How that looks on real
  tiles is not yet checked.
- A bus marker is `live` while its position is under 60 s old, `idle` from 60 s
  to 5 min, and hidden after 5 min. A row whose vehicle position is over 60 s
  old shows its ETA in `idle` with 「位置 75 秒前」 under it.
- Bus markers that would overlap merge into one bus icon,
  `.tb-bus.is-merged`. The icon is `idle` only when every merged bus is. A
  `.tb-busbubble` sits to its right, or to its left when the right has no room.
  The bubble lists each merged bus as its own chip, in route order, in as many
  columns as the free map height needs. A bubble that would cover another bus
  marker takes that bus in too. Markers merge again as the map zooms. The
  bubble stays inside the part of the map the search box and sheet leave free.
  Merging never hides a bus.
- Every text pair passes WCAG AA on `surface` and `surface-sunken` in both
  themes. The usage note on each token gives the ratio.

### Type

- One family, Noto Sans TC (`sans`), with tabular figures everywhere so minutes
  line up.
- `eta` (22/26 bold) for the minutes, one per row; `title` for the stop or
  route at the top of the sheet; `heading` for direction headers; `body` and
  `body-sm` for row text; `label` for buttons, tabs and pills; `caption` for
  source, data age and attribution.
- Headings are one colour. Sentences carry no bold.

### Surfaces and depth

- Everything over the map is `surface` and casts `shadow-float` (search, round
  buttons, bus markers) or `shadow-sheet` (the sheet, the desktop panel).
  Nothing else has a shadow.
- Corners: `radius-sm` for pills and badges, `radius-md` for fields, buttons
  and the evidence panel, `radius-sheet` for the top of the phone sheet,
  `radius-round` only for real circles.
- Rows are flat and divided by `line`. The list has no cards.

### Layout

- Phone, 390 wide: a full-screen map with the search field on top, `space-4`
  from the edges. A round locate button sits bottom right, above the sheet.
  The bottom sheet sits at `sheet-half` by default. A stop opens it to
  `sheet-station`, with its pole letters in the map strip above it. A route
  opens at `sheet-half`. The rider drags the sheet down to `sheet-peek`
  or up to full. A bottom nav with 附近, 候車 and 最愛 stays on every
  screen, and the active item sits in a pill tinted with `brand`. While a
  Wait runs, the 候車 item carries a 6px `brand` dot on the other tabs.
  Choosing a stop or route never leaves the map. The sheet changes, and the
  map shows the route line and buses.
- Desktop, 1280+: the sheet becomes a `panel-width` side panel on the left,
  and the map fills the rest. The rows and their order stay the same. The
  three tabs sit at the top of the panel. Every stacked screen shows a ‹ back
  button at the top left, titled 返回（Esc）, that does what Esc does.
- The selected Direction's line carries `on-brand` chevrons that point the
  way the bus runs. The other Direction's line has none.
- Row order: live ETAs ascending, then scheduled, a cancelled trip at its
  scheduled place, 末班已過 and 今日停駛 at the bottom. Each route and
  direction shows only its next trip.
- Spacing uses a 4px base: `space-1` … `space-8`.

### Motion

- The sheet slides in 200 ms. Bus markers glide to their new position on each
  fetch. New basemap tiles fade in over `--motion-fade`. Nothing else moves.
  `prefers-reduced-motion` turns the glide and the fade off.

### States

- Focus: 2px solid `focus` ring, 2px offset.
- Tapping a row opens the evidence panel under it. The panel shows 車牌
  with the accessible sign when the Vehicle has one, which stop the bus is at
  and how many stops away it is, the position age and speed, and the ETA
  history since the app opened, kept in memory only. The map draws the row's
  route and its bus at once.
- Disabled: 50% opacity on controls only, never on data.

## What this system refuses

- Pink or magenta accents, pill-shaped route banners and busy tables copied
  from transit websites.
- Gradients, glows, frosted glass, illustrated empty states, mascots.
- A colour that means "probably". Every colour traces to a field in the data.
- Per-row timestamps, spinners on every row, toast notifications.
- Cards with coloured left stripes, badges on everything, icons where a word
  fits.
- Opacity fades on stale data. They break the 4.5:1 text contrast, so use
  `idle` and say the age.

## Iconography

- Icons are 24px outlines in the style of Lucide: stroke 2, round caps and
  joins, `currentColor`. The set is search, locate (crosshair), refresh, star,
  bus, map-pin, triangle-alert (doubt), circle-x (cancel), x (closes a
  Notice) and clock (scheduled). Icon-only buttons carry `aria-label`.
- The accessible sign (`tb-acc`) is the one filled, coloured mark: riders know
  it by its blue, so it looks the same in both themes.
- Icons sit beside words in doubt and cancel lines and never replace the words.
- There is no logo yet. The app name is set in `title` type.

## Components

The components are plain CSS in `components/bundle.css`, with classes prefixed
`tb-`. The consumer writes the markup, and there is no script. Put
`class="tb-app"` on the root. StopRow, RoutePill, MapMarks, UpdateStatus,
EvidencePanel, Notice and Button each have a card with every state.

A Notice (`tb-notice`) is a `doubt` line on `doubt-tint` that says one of the
rider's own actions failed, such as 最愛沒有存成功, with an × (`關閉訊息`) that
closes it without retrying. 讀不到最愛的檔案 has a 再試一次 text button
(`tb-btn is-text`) instead, disabled while it reads, because hiding it would
leave 最愛 looking empty and every star off; it stays until the Favorites
load. It is never used for site data, which has UpdateStatus and doubt
lines.

## Themes

`dark` (深色) is the primary theme. The owner uses the app in dark mode, so
every screen is designed dark first and checked in light second. `light`
(淺色) is kept and passes the same ratios. Whether the app offers a theme
switch is still open. Themes switch on `data-theme` on the root. State colours
keep their meaning in both.
