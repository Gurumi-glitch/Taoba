# Route view

Tapping a route pill shows the route view without leaving the map: the
route's line and buses on the map, a tab per Direction named by its
destination, and the Stops with ETAs in the sheet. Buses sit between the
Stops they passed with plate and position age; on the map a bus is drawn
normal up to 60 s of position age, grey up to 5 min, hidden after.

## Sub-features

- `route-tabs` one tab per Direction, 往 destination.
- `route-stops` Stops in order with ETAs and the Station view's checks.
- `route-buses` a bus line `plate · 位置 N 秒前` between Stops.
- `route-map` the line and bus icons on the map.

## How to get to it (user POV)

- Open a Station, then tap a route number at the start of a row.

## Driving it with taoba-verify

Preconditions:

- `$H doctor $RUN` prints `ok` and a Station is open (see
  [station.md](./station.md)).

Not yet run: the handles below come from the markup.

- **Open.** Click a route number by its text, such as
  `$H click $RUN '//button[normalize-space(.)="1"]'`. Then
  `$H wait $RUN '//*[@role="tablist"]/button[starts-with(normalize-space(.),"往")]'`.
- **Tabs.** Click the second tab and wait for its `aria-selected="true"`;
  shot `route-tabs.png` for the 路線．1 往桃園巨蛋 board.
- **Back.** `$H click $RUN '//button[starts-with(@aria-label,"回到")]'`
  returns to the Station.

## Gotchas

- At night a route may have no bus on the road: `route-buses` and the bus
  icons then cannot be shown. Note the time with the evidence.
- The map is WebGL; a shot of it under Xvfb may come out blank. Judge the
  map on the phone if so.
