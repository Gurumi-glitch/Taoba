# The basemap above z15 comes from the non-open NLSC EMAP16 layer

The Map draws NLSC's open-data layer `EMAP6_OPENDATA` at z15 and below, and
NLSC's `EMAP16` layer from z16 to z19. The Map cannot zoom past z19. The owner
decided this on 2026-12-11.

`EMAP6_OPENDATA` has real tiles only up to z15; above that the server returns
z15 upscaled, so street names blur. The app opens at z16 and frames a
multi-Pole Station at z18, so most of what a rider sees was upscaled. On
2026-12-11 `EMAP16` returned real tiles at z16, z17, z18 and z19 near Taoyuan
station, and its z15 tile was byte-identical to the open-data one, so the
switch shows no seam.

`EMAP16` is NLSC's `EMAP6` without house numbers. In the tiles checked near
Taoyuan station the two were byte-identical from z15 to z18; at z19 `EMAP6`
covers the streets with house numbers, which the owner found too cluttered.

## Licence

No open-data licence for `EMAP16` above z15 was found. The open-data entry,
data.gov.tw 25108, covers z15 and below only. The licence is unverified; the
owner accepted that risk for an app meant for personal, non-commercial use.
The About screen names `EMAP16` as the source above z15, beside the OGDL
statement for the open-data layer.

On 2026-12-12 the owner made the repo and its Releases public, so anyone can
download a build that draws `EMAP16`. The owner accepted the risk for public
builds too. If NLSC asks the app to stop drawing `EMAP16`, follow Rollback.
The README names `EMAP16` as data the MIT License does not cover.

## Considered options

- Keep `EMAP6_OPENDATA` at every zoom. Street names blur from z16 up.
- `EMAP6`, the same map with house numbers at z19. Too cluttered.
- `EMAP01`, which the ebus site itself uses. It is not open data either.
- OSM vector tiles. Out of scope for this change.

## Rollback

Drop the `nlsc-detail` source and layer, and cap the Map at z15 or z16. The
open layer stays drawn under `EMAP16` at every zoom, so the Map shows upscaled
z15 while `EMAP16` tiles load or if NLSC refuses them.
