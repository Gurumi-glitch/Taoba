# Does NLSC serve vector tiles, or raster tiles sharper than EMAP6 zoom 15? (issue #80)

Researched 2026-12-12. Sources are primary: NLSC's own capabilities documents,
the JavaScript of NLSC's map site (maps.nlsc.gov.tw), tiles fetched with curl,
and the data.gov.tw catalogue. Follows `nlsc-basemap.md` (issue #2) and ADR 0003.

## Answer

**No: NLSC has no open-licensed source sharper than `EMAP6_OPENDATA` z15.**

- **Vector tiles exist, but not as an open basemap.** NLSC serves real Mapbox
  Vector Tiles (MVT) at `vt.nlsc.gov.tw`, but only for thematic overlays
  (boundaries, mailboxes, shelters). The "vector" e-map on maps.nlsc.gov.tw is
  a raster without text (`EMAPX99`) plus a GeoJSON label tile service. None of
  these appear in the data.gov.tw catalogue, so none carries the open licence
  (OGDL v1).
- **No 512 px or @2x tiles.** Every NLSC WMTS layer uses only the
  `GoogleMapsCompatible` set: 256 px tiles, z0-19. `@2x` and other tile matrix
  sets are not served. `EMAP96` (「高DPI字」) is still 256 px: it draws the
  labels about twice as large.
- **Nothing open above z15.** The open datasets (WMTS `EMAP5/6_OPENDATA`,
  MBTiles, ArcGIS cache) all stop at z15 (1:18,000). Asking WMS for
  `EMAP6_OPENDATA` at 512 px returns upscaled z15, the same as WMTS does above
  z15.

The app's current setup (`EMAP6_OPENDATA` to z15, non-open `EMAP16` for z16-19,
ADR 0003) is already the sharpest NLSC raster. An open vector basemap would
have to come from somewhere else, such as OSM.

## Vector services found

The layers below are defined in `https://maps.nlsc.gov.tw/js/map_layer.js`
(fetched 2026-12-12). It is loaded by
`https://maps.nlsc.gov.tw/T09/mapshow.action` through `qt_vttile.js`.

### 1. MVT overlays at `vt.nlsc.gov.tw`

URL template (note `{y}` before `{x}`, as with the WMTS):

```
https://vt.nlsc.gov.tw/pbf/{LAYER}/{z}/{y}/{x}.pbf
```

| Layer | Title in map_layer.js |
|---|---|
| `PBF_County` | 縣市界(向量圖磚) |
| `PBF_Town` | 鄉鎮市區界(向量圖磚) |
| `PBF_Village` | 村里界(向量圖磚) |
| `PBF_Mailbox` | 郵筒(向量圖磚) |
| `PBF_ShelterPoints` | 防空避難處所 |

- Format: MVT protobuf. `PBF_County/8/109/214.pbf` is 5,245 bytes, and its
  first layer is named `county`. The site reads it with OpenLayers
  `ol.format.MVT()`.
- Zoom: near Taoyuan station, `PBF_County` and `PBF_Village` return data at
  z10, z12, z14 and z15, and an empty 200 response at z16. So the data stops
  at z15 and clients overzoom. The site's fallback config allows source zoom
  up to 19 for boundaries and 13 for mailboxes.
- Access: no key needed, `access-control-allow-origin: *`,
  `cache-control: private`. `https://vt.nlsc.gov.tw/pbf/`,
  `PBF_County.json` and `PBF_County/metadata.json` return empty 200
  responses, so no TileJSON was found.
- No basemap layer (roads, buildings, water, labels) exists in this service.

### 2. GeoJSON label tiles (`T09Vet`)

```
https://wmts.nlsc.gov.tw/T09Vet/vt/V01/{z}/{y}/{x}      NLSCVET  「臺灣通用電子地圖(文字向量)」
https://wmts.nlsc.gov.tw/T09Vet/vt/EMAPV98/{z}/{y}/{x}  EMAPV98  「地標(向量)」
```

- Format: GeoJSON `FeatureCollection` in lon/lat (EPSG:4326 coordinates), one
  tile per XYZ cell, with no size limit stated. The site uses
  `ol.format.GeoJSON()` with `createXYZ({maxZoom: 20})`.
- Content: text only. The z16 tile near Taoyuan station has 34 point
  features, with `layer` set to `ROAD` (24), `MRT` (6) or `MARK` (4). Road and
  MRT names are split into **one point per character** (「桃」「園」「捷」「運」…),
  so a MapLibre `symbol` layer cannot use them as line labels. `MARK` points
  carry `name`, `id` and `type`. `EMAPV98` returns POI points with icon file
  names (`DefineImg: "9930101.png"`).
- A z19 tile returns 457 bytes, so the service answers up to z19.
- Same access as above: no key, CORS `*`.
- On maps.nlsc.gov.tw, 「臺灣通用電子地圖(向量)」 (`EMAP99_B`) is the raster
  `EMAPX99` (「臺灣通用電子地圖(無文字)」, 256 px PNG) with `NLSCVET` drawn on top
  (`chgVecMapView` in `/T09/js/qt_vttile.js`). It is not a vector basemap.
- An older, commented-out URL `https://wmts2.nlsc.gov.tw/T09Vet/vt/POSTBOX/...`
  in `/T09/js/qt_view.js` timed out from here. That host looks retired
  (unverified).

## Raster resolution checks

### WMTS capabilities

Source: `https://wmts.nlsc.gov.tw/wmts?SERVICE=WMTS&REQUEST=GetCapabilities`
(185 KB, fetched 2026-12-12).

- 225 layer links, all to the single TileMatrixSet `GoogleMapsCompatible`:
  TileMatrix 0-19, `TileWidth`/`TileHeight` 256 at every level. No layer
  declares `TileMatrixSetLimits`, so the document says nothing about native
  zoom per layer.
- No vector format (`pbf`/`mvt`) is listed; formats are only `image/jpeg`
  (40) and `image/png` (185).
- `EMAP6_OPENDATA` and `EMAP5_OPENDATA` remain the only EMAP layers titled
  OpenData (「最大比例尺一萬八千分之一」).

### Probes (tile at z16 col 54852 row 28068 unless noted)

| Request | Result |
|---|---|
| `EMAP6_OPENDATA/default/GoogleMapsCompatible512/16/...` | 200 `text/xml`: the capabilities document again, not a tile |
| `EMAP6_OPENDATA/default/GoogleMapsCompatible/16/28068/54852@2x` | 200 `image/gif`, 0 bytes |
| `EMAP6_OPENDATA/.../20/449072/877632` (z20) | 200 JPEG 256x256, 1.7 KB (upscaled) |
| `EMAP96`, `EMAP97`, `EMAP98` at z15/16/18/19 | 200 PNG **256x256** RGBA |
| `EMAP16` at z15/16/18/19 | 200 JPEG; z15 byte-identical to `EMAP6_OPENDATA` z15 (md5 `956adc80…`) |
| WMS `GetMap` `EMAP6_OPENDATA`, z15 tile bbox, 512x512 | 512 px PNG that looks the same as the z15 WMTS tile scaled 2x: no extra labels or streets |
| WMS `GetMap` `EMAP16`, same bbox, 512x512 | real z16-level detail (more street names), but not open data |

Viewed side by side (z16, z18): `EMAP96` shows the same map as `EMAP98`
(「臺灣通用電子地圖(新)」) with labels about twice as large. It is meant to be
shown on high-DPI screens at 256 CSS px. It is not a 512 px tile.
`EMAP97` is the English version of `EMAP98`.

### Open-data tile packages

From the data.gov.tw catalogue export (`https://data.gov.tw/datasets/export/csv`,
74,283 rows, 116 NLSC datasets, 2026-12-12) and
`https://data.gov.tw/api/v2/rest/dataset/{id}`:

| Dataset | What | Zoom | Tile |
|---|---|---|---|
| 25108 / 17214 | WMTS `EMAP6_OPENDATA` / `EMAP5_OPENDATA` | to 15 (「圖磚比例尺第15等級」) | 256 JPEG |
| 33384 | MBTiles `TaiwanEMap6.mbtiles` (680 MB), `TaiwanEMap.mbtiles` | `Layer_Level 1-15`, 1:18000 | raster |
| 24888 | ArcGIS exploded cache `CH_3857_Vect_OpenData.zip` (855 MB), `CH_3857_Contour_OpenData.zip` | see note | 256, `.jpg` files |

- All are 政府資料開放授權條款-第1版 (OGDL v1).
- "Vect" in the 24888 file name means the vector-drawn e-map, not vector
  tiles. The first 132 MB of the zip held `conf.xml` and `L00/R…/C….jpg` raster
  tiles. Its `conf.xml` lists LODs 0-19 at 256x256, but the part read only held
  L00-L13. Whether L16+ is in the package is **unverified**; the server ignores
  Range requests, so checking means downloading all 855 MB. The dataset
  description gives no zoom; its sibling datasets say z15.
- Searching the whole catalogue for `vt.nlsc`, `T09Vet` and 「向量圖磚」 finds
  **0** datasets. No vector-tile service is published as open data.
- The 25108 resource CSV lists the WMS and WMTS endpoints with layer `EMAP6`
  (not `_OPENDATA`), as noted in `nlsc-basemap.md`. That ambiguity is unchanged.

## Licence summary

| Source | Max useful zoom | Tile size | Licence |
|---|---|---|---|
| `EMAP6_OPENDATA` / `EMAP5_OPENDATA` (WMTS, WMS) | 15 | 256 | OGDL v1 |
| MBTiles 33384, ArcGIS cache 24888 | 15 (24888 above 15 unverified) | 256 | OGDL v1 |
| `EMAP6`, `EMAP16`, `EMAP96/97/98`, `EMAPX99`, `EMAP01` (WMTS, WMS) | 19 | 256 | none found (ADR 0003 risk) |
| `vt.nlsc.gov.tw/pbf/*` MVT | 15 (boundaries) | MVT | none found |
| `T09Vet/vt/V01`, `EMAPV98` GeoJSON | 19 | GeoJSON per XYZ | none found |

maps.nlsc.gov.tw itself carries `<meta name="Copyright" content="內政部國土測繪中心版權所有">`.
Its offline-map form says 「國土測繪中心版權所有，請勿公開散布」.
No terms of use for `vt.nlsc.gov.tw` or `T09Vet` were found (unverified).

## Open / unverified

- Whether the 24888 ArcGIS cache really holds tiles above L15.
- Terms of use for the `vt.nlsc.gov.tw` and `T09Vet` services. Like `EMAP16`,
  they answer anonymously with CORS `*`, but no licence covers them.
- Whether `wmts2.nlsc.gov.tw` is retired or only blocked from this network.
- Rate limits for any of these hosts (still none published).

## Sources

- https://wmts.nlsc.gov.tw/wmts?SERVICE=WMTS&REQUEST=GetCapabilities
- https://wms.nlsc.gov.tw/wms?SERVICE=WMS&REQUEST=GetCapabilities
- https://maps.nlsc.gov.tw/T09/mapshow.action
- https://maps.nlsc.gov.tw/js/map_layer.js (layer definitions: `NLSCVET`, `EMAPV98`, `PBF_*`, `EMAP99_B`, `EMAP96_B`)
- https://maps.nlsc.gov.tw/T09/js/qt_vttile.js (`chgVecMapView`)
- https://maps.nlsc.gov.tw/T09/js/qt_view.js (commented `wmts2` URL)
- https://maps.nlsc.gov.tw/js/vecTile_layer.js (label sizes per layer and zoom)
- https://vt.nlsc.gov.tw/pbf/PBF_County/8/109/214.pbf and the other probes above
- https://wmts.nlsc.gov.tw/T09Vet/vt/V01/16/28068/54852
- https://data.gov.tw/datasets/export/csv
- https://data.gov.tw/api/v2/rest/dataset/24888, /33384, /25108 and their resource CSVs
