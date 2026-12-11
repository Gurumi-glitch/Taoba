桃園公車 is a personal Android and Linux desktop app that answers three questions about a Taoyuan city bus: has it left, where is it, and when will it reach my stop. It reads the city's bus website (桃園市政府公車動態系統) and nothing else. The look comes from one rule the owner set after being misled by other apps: **no noise, and never a made-up number**. The map is the home screen; a sheet of plain rows sits over it; every colour on a row stands for a fact the data actually shows.

## Content fundamentals

- **Language.** Traditional Chinese (zh-TW), full-width punctuation (，。「」), half-width digits with a space either side when they are not glued to a unit: 「已延後 3 次，共 +7 分」, 「車輛 4 分鐘沒有移動」. Minutes read `12 分`; clock times `16:03`.
- **Facts, not guesses.** Say what the data shows and stop. 「沒有車在路上」 is a fact; 「可能會誤點」 is a guess and is never written. A doubt line names the number behind it (how many delays, how many minutes stalled).
- **The source is always on screen.** Every list ends with the caption 「資料來源：桃園市政府公車動態系統」 and every map shows 「© 內政部國土測繪中心」.
- **Data age is one line per list**, not per row: 「8 秒前更新」. When the last good fetch is over 60 s old it becomes the orange bar 「更新失敗，顯示 72 秒前的資料」 with 立即更新.
- **Words the website uses, kept as is**: 即將進站, 進站中, 末班已過, 今日停駛. The app adds only 班表．尚未發車 (a scheduled time with no vehicle yet) and its own doubt lines.
- **No emoji, no exclamation marks.** Buttons are short verbs: 立即更新, 看附近站牌, 加入最愛.

## Visual foundations

### Colour: one colour, one fact

| Row shows | Token | Example |
| --- | --- | --- |
| A vehicle is on the road and the ETA comes from it | `live` | `12 分`, badge 即將進站 on `live-tint` |
| Only the timetable, no vehicle yet | `ink` in a dashed `line-strong` box | `16:03` · 班表．尚未發車 |
| A fact that makes the ETA doubtful | `doubt` on `doubt-tint` | 沒有車在路上 / 已延後 3 次，共 +7 分 / 車輛 4 分鐘沒有移動 |
| The trip is cancelled | `cancel`, time struck through, reason on `cancel-tint` | ~~17:08~~ 停駛：車輛故障 · 下一班 17:38 |
| No service | `idle` | 末班已過, 今日停駛, 無資料 |

- `brand` (deep blue) is the app's only accent: the selected route's line, the active tab, links, the primary button. It never marks a state, so a blue thing is always "this is what you picked".
- Green and orange also differ in lightness and always carry words; red rows are struck through. Nothing is told apart by hue alone.
- The basemap is NLSC EMAP drawn in grayscale (`raster-saturation: -1`), reading as `map-ground` with `map-road` streets, so only route lines, stops and buses have colour. In dark the same tiles are inverted with `raster-brightness-min` above `raster-brightness-max` (how it looks on real tiles is not yet checked).
- A bus marker is `live` while its position is under 60 s old, `idle` from 60 s to 5 min, and hidden after 5 min. A row whose vehicle position is over 60 s old shows its ETA in `idle` with 「位置 75 秒前」 under it (no opacity fades: text must stay 4.5:1).
- Bus markers that would overlap merge into one bus icon (`.tb-bus.is-merged`, `idle` only when every merged bus is) with a `.tb-busbubble` to its right (to its left when the right has no room) that lists each merged bus as its own chip, in route order and in as many columns as the free map height needs. A bubble that would cover another bus marker takes that bus in too. They merge again as the map zooms, the bubble stays inside the part of the map the search box and sheet leave free, and no bus is ever hidden.
- Every text pair passes WCAG AA on `surface` and `surface-sunken` in both themes; the usage note on each token gives the ratio.

### Type

- One family, **Noto Sans TC** (`sans`), tabular figures everywhere so minutes line up.
- `eta` (22/26 bold) for the minutes, one per row; `title` for the stop or route at the top of the sheet; `heading` for direction headers; `body` and `body-sm` for row text; `label` for buttons, tabs and pills; `caption` for source, data age and attribution.
- Headings are one colour. No bold inside sentences.

### Surfaces and depth

- Everything over the map is `surface` and casts `shadow-float` (search, round buttons, bus markers) or `shadow-sheet` (the sheet, the desktop panel). Nothing else has a shadow.
- Corners: `radius-sm` pills and badges, `radius-md` fields, buttons and the evidence panel, `radius-sheet` the top of the phone sheet, `radius-round` only for real circles.
- Rows are flat, divided by `line`. No cards in the list.

### Layout

- **Phone (390 wide):** full-screen map, search field on top (`space-4` from the edges), round locate button bottom right above the sheet, bottom sheet at `sheet-half` by default (a stop opens it to `sheet-station`, or keeps `sheet-half` when the map shows its pole letters; a route opens at `sheet-half`), dragged down to `sheet-peek` or up to full. Tabs 附近 · 最愛 sit at the top of the sheet. Choosing a stop or route never leaves the map: the sheet changes, the map shows the route line and buses.
- **Desktop (1280+):** the sheet becomes a `panel-width` side panel on the left; the map fills the rest. Same rows, same order.
- Row order: live ETAs ascending, then scheduled, a cancelled trip at its scheduled place, 末班已過 and 今日停駛 at the bottom. Only the next trip per route and direction.
- 4px base: `space-1` … `space-8`.

### Motion

- The sheet slides (200 ms); bus markers glide to their new position on each fetch. Nothing else moves. `prefers-reduced-motion` turns the glide off.

### States

- Focus: 2px solid `focus` ring, 2px offset.
- Tapping a row opens the **evidence panel** under it: 車牌, which stop the bus is at and how many stops away, position age and speed, and the ETA history since the app opened (memory only). The map draws the row's route and its bus at once.
- Disabled: 50% opacity on controls only, never on data.

## What this system refuses

- Pink or magenta accents, pill-shaped route banners and busy tables copied from transit websites.
- Gradients, glows, frosted glass, illustrated empty states, mascots.
- A colour that means "probably": every colour must trace to a field in the data.
- Per-row timestamps, spinners on every row, toast notifications.
- Cards with coloured left stripes; badges on everything; icons where a word fits.
- Opacity fades on stale data (they break contrast); use `idle` and say the age.

## Iconography

- 24px outline icons, stroke 2, round caps and joins, `currentColor`, in the style of Lucide: search, locate (crosshair), refresh, star, bus, map-pin, triangle-alert (doubt), circle-x (cancel), clock (scheduled). Icon-only buttons carry `aria-label`.
- Icons sit beside words in doubt and cancel lines; they never replace the words.
- There is no logo yet: the app name is set in `title` type.

## Components

Plain CSS in `components/bundle.css`, classes prefixed `tb-`; markup is written by the consumer, no script. Put `class="tb-app"` on the root. StopRow, RoutePill, MapMarks, UpdateStatus, EvidencePanel and Button each have a card with every state.

## Themes

`dark` (深色) is the primary theme: the owner uses the app in dark mode, so every screen is designed dark first and checked light second. `light` (淺色) is kept and passes the same ratios; whether the app offers a switch is still open. Themes switch on `data-theme` on the root. State colours keep their meaning in both.
