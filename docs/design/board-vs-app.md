# Board versus app

Every UI ticket puts a screenshot of the app beside the canvas board it
builds, both at 390×844 and in the same theme, so the owner can judge the
screen by looking at it. This file says how to make that pair. The agent that
runs the `verify-taoba` skill at the end of a ticket follows it.

## 1. Fetch the board

The boards live in the canvas artifact named in `SOURCE.md`. Each board is a
`project/<Name>.dc.html` file, and `project/canvas.json` maps each file to the
title the owner sees on the canvas (`boards.<file>.title`). Phone boards are
390 wide and 844 high.

With the claude-artifacts MCP tools, call `read_file` on the canvas with
`paths` set to:

- `project/<Name>.dc.html`, for each board to compare;
- `project/ds/taoyuanbus/tokens.css` and
  `project/ds/taoyuanbus/components/bundle.css`;
- `artifact-type/dc-runtime.js`.

The tool saves the files on disk. Copy them into a new, empty scratch folder
`$BOARD` in this layout, because each board loads `./support.js` and
`ds/taoyuanbus/...` relative to itself:

```text
$BOARD/<Name>.dc.html
$BOARD/support.js                         # artifact-type/dc-runtime.js
$BOARD/ds/taoyuanbus/tokens.css
$BOARD/ds/taoyuanbus/components/bundle.css
```

The two CSS files must have the same sha256 as `docs/design/tokens.css` and
`docs/design/components/bundle.css`. When they differ, the canvas uses a newer
design system than the app: copy it first as `SOURCE.md` says.

Most boards come as a `-dark` and a `-light` file. A board with switches
lists them in its `<script type="text/x-dc" data-props='...'>` tag. To render
another state, change that prop's `"default"` in the scratch copy, never in
the artifact.

## 2. Shoot the board

```sh
node scripts/board-shot.mjs $BOARD/<Name>.dc.html $RUN/evidence/<feature>-board.png
```

The script opens the board in headless Chromium at 390×844 from `file://`,
waits for fonts, and writes the PNG. The console then reports that the
runtime cannot fetch a `file:` URL; the board still renders.

## 3. Shoot the app in the same state

Use the `verify-taoba` skill (`.agents/skills/verify-taoba/SKILL.md`):

```sh
$H launch $RUN dark        # or light, to match the board
$H size $RUN 390x844       # phone layout
```

Then drive the app to the state the board shows, as the feature's recipe in
`.agents/skills/verify-taoba/features/` says: same tab, same sheet height,
same view, same theme. Shoot with
`$H shot $RUN $RUN/evidence/<feature>-app.png`.

The app reads the live site, so stop names, distances and minutes differ from
the board's sample rows. Drive it to the closest live state: the same kind of
row (live, scheduled, doubt, cancelled) and the same parts on screen. The pair
compares paint, type, spacing and layout, not the data.

## 4. Put them side by side

```sh
magick $RUN/evidence/<feature>-board.png $RUN/evidence/<feature>-app.png \
  +append $RUN/evidence/<feature>-board-vs-app.png
```

Board on the left, app on the right. In the report, name each difference
that is not data: a colour, size, gap or part that does not match. A
difference the code cannot match stays a named gap; the board is not changed
to fit the code.

## Example: Nearby

The board is `Nearby-Peek-dark.dc.html` (附近 · 收合（peek） · 深色), with
`Nearby-Peek-light.dc.html` for light. A fresh app opens on 附近 at half
height, centred on 桃園火車站.

```sh
H=.agents/skills/verify-taoba/taoba-verify
$H launch $RUN dark
$H size $RUN 390x844
$H wait $RUN '//span[contains(.,"秒前更新")]'
$H click $RUN '//button[@aria-label="展開面板"]'
$H click $RUN '//button[@aria-label="收起面板"]'
$H shot $RUN $RUN/evidence/nearby-app.png
node scripts/board-shot.mjs $BOARD/Nearby-Peek-dark.dc.html \
  $RUN/evidence/nearby-board.png
magick $RUN/evidence/nearby-board.png $RUN/evidence/nearby-app.png \
  +append $RUN/evidence/nearby-board-vs-app.png
$H stop $RUN
```

The handle goes half, full, peek, so two taps reach the board's peek height.
