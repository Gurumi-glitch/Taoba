# Can the app use the NLSC basemap? (issue #2)

Researched 2026-12-10. Sources are primary (wmts.nlsc.gov.tw, data.gov.tw API, ebus JS, nlsc.gov.tw via archive.org) unless marked.

## Answer

**Yes, with conditions.** Use the layers NLSC publishes as open data (OGDL v1, free, no key), up to zoom 15 (1:18,000), with attribution. The exact layer ebus uses (`EMAP01`, grayscale, zoom up to 18) has **no open-data license I could find**. It answers anonymously, but using it is not clearly licensed (unverified either way).

## What ebus uses

`https://ebus.tycg.gov.tw/static/v2/js/route_map.js?v=20261125a` (Leaflet 1.9.4):

```js
e="https://wmts.nlsc.gov.tw/wmts/EMAP01/default/GoogleMapsCompatible/{z}/{y}/{x}"
L.tileLayer(e,{maxZoom:18,attribution:"內政部國土測繪中心"})
```

`EMAP01` = 「臺灣通用電子地圖(灰階)」 (from `https://api.nlsc.gov.tw/other/MapLayerInfo/EMAP01`). Note the order is `{z}/{y}/{x}` (row before col).

## Tile endpoints

From `https://wmts.nlsc.gov.tw/wmts` (GetCapabilities, "Taiwan MAP Service", OGC WMTS 1.0.0). All layers use TileMatrixSet `GoogleMapsCompatible` (EPSG:3857, 256px). REST template: `https://wmts.nlsc.gov.tw/wmts/{Layer}/{Style}/{TileMatrixSet}/{TileMatrix}/{TileRow}/{TileCol}`. Style is `default`.

XYZ form for Leaflet and MapLibre (raster source):

| Layer | Title (capabilities) | Format | Open-data dataset |
|---|---|---|---|
| `EMAP6_OPENDATA` | 臺灣通用電子地圖(不含等高線)OpenData, 最大比例尺一萬八千分之一 | jpeg | data.gov.tw 25108 |
| `EMAP5_OPENDATA` | 臺灣通用電子地圖(套疊等高線)OpenData, 最大比例尺一萬八千分之一 | jpeg | data.gov.tw 17214 |
| `EMAP01` | 臺灣通用電子地圖(灰階) (ebus uses this) | jpeg | none found |
| `EMAP`, `EMAP6`, `EMAP16`, `EMAP8`(EN), `EMAP2`/`EMAP12` (transparent png), `PHOTO2` … | other variants | | none found as separate datasets |

```
https://wmts.nlsc.gov.tw/wmts/EMAP6_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}
https://wmts.nlsc.gov.tw/wmts/EMAP5_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}
https://wmts.nlsc.gov.tw/wmts/EMAP01/default/GoogleMapsCompatible/{z}/{y}/{x}
```

The resource CSV for dataset 25108 lists the WMTS endpoint as `https://wmts.nlsc.gov.tw/wmts/` with layer `EMAP6` and the example `.../EMAP6/default/GoogleMapsCompatible/15/14127/27366`. So the dataset may cover `EMAP6` up to z15 too, but the capabilities document labels only the `_OPENDATA` layers as OpenData. A WMS endpoint `https://wms.nlsc.gov.tw/wms` is also listed.

Curl checks (one tile each, 2026-12-10): `EMAP01/.../15/14033/27425` returned 200, 15 KB, JPEG 256x256. `EMAP6_OPENDATA/.../18/...` also returned 200 with content, so the server does not block z>15 on that layer. Whether those z16+ tiles are real detail or upscaled is unverified.

## License and attribution

- Datasets 25108 (EMAP6 open data) and 17214 (EMAP5 open data, 「圖層名稱為EMAP5_OPENDATA」): `license: 1` (= 政府資料開放授權條款-第1版), `cost: free`. Description: 「此為『開放資料網路地圖服務』係小於比例尺一萬八千分之一圖磚(即圖磚比例尺第15等級)」. Source: `https://data.gov.tw/api/v2/rest/dataset/25108`, `.../17214`.
- The offline MBTiles (dataset 33384, z1-15, 「APP離線地圖用」) are also OGDL v1: `https://maps.nlsc.gov.tw/download/TaiwanEMap6.mbtiles` (no contours) and `TaiwanEMap.mbtiles` (contours).
- What OGDL v1 grants (https://data.gov.tw/license): 「不限目的、時間及地域、非專屬、不可撤回、免授權金進行利用」, covering 重製、散布、公開傳輸…編輯、改作, including derivative products and services. It is compatible with CC BY 4.0. If you don't attribute: 「未盡顯名標示義務者，視為自始未取得開放資料之授權。」
- OGDL 顯名聲明 template (verbatim from the license annex):
  1. 「提供機關／單位 [年份] [開放資料釋出名稱與版本號]」
  2. 「此開放資料依政府資料開放授權條款 (Open Government Data License) 進行公眾釋出，使用者於遵守本條款各項規定之前提下，得利用之。」
  3. 「政府資料開放授權條款：https://data.gov.tw/license」
- Suggested attribution: put `© 內政部國土測繪中心` in the map control, linking to an About screen that carries the full 顯名聲明, e.g. 「內政部國土測繪中心 2025 臺灣通用電子地圖(不含等高線，比例尺小於一萬八千分之一)」 plus lines 2 and 3. The year comes from the dataset's modifiedDate of 2025-12-07. Ebus shows only 「內政部國土測繪中心」.
- The NLSC site declaration (www.nlsc.gov.tw/cp.aspx?n=1632, updated 111-12-19; read via archive.org because the live site returned 503) also uses OGDL v1, but only for content on www.nlsc.gov.tw: 「(但本中心網站可連結之網站除外)」. It does not clearly cover wmts.nlsc.gov.tw. It requires 「使用時，應註明出處」.

## Limits / API key

- No API key, no registration, no Referer needed: the tile requests above succeeded with plain curl. The response sets a `JSESSIONID` cookie, which is not needed.
- CORS: `access-control-allow-origin: *`, so tiles load from a Tauri WebView origin. I tested with `Origin: tauri://localhost`.
- **No published rate or usage limit found** (unverified: NLSC's map-service terms page on maps.nlsc.gov.tw is a JS SPA and I found no terms text). Assume fair use and no bulk scraping.

## Caching on device

- OGDL allows 重製 (reproduction), so storing open-data tiles on the device is within the license. NLSC itself ships z1-15 MBTiles 「APP離線地圖用」, which is the endorsed way to get offline tiles.
- HTTP headers on tiles: `cache-control: private`, `expires` = +1 day. The WebView's HTTP cache will keep tiles for about a day by default.
- For `EMAP01` or other non-open-data layers, caching or redistribution rights are unknown.

## Recommendation for the app

1. Basemap: `EMAP6_OPENDATA` (or `EMAP5_OPENDATA`), maxNativeZoom 15. Let Leaflet or MapLibre overzoom past 15 for street-level views. Attribution `© 內政部國土測繪中心` plus the OGDL 顯名聲明 on an About screen.
2. If you want ebus's grayscale look (`EMAP01`) or real z16-18 detail, ask NLSC first (contact on the dataset pages: 吳嘉隆, 04-22522966#340, 55564@mail.nlsc.gov.tw). Without that, its use isn't covered by any license found. Alternatively, grey the open-data tiles client-side with a CSS filter or a MapLibre `raster-saturation: -1`.

## Open / unverified

- Whether NLSC tolerates non-government apps using `EMAP01`/z16-18. Its terms are unknown and no explicit prohibition was found.
- Whether z16+ on `_OPENDATA` layers is real data.
- Rate limits.

## Sources

- https://wmts.nlsc.gov.tw/wmts (capabilities; fetched)
- https://ebus.tycg.gov.tw/static/v2/js/route_map.js?v=20261125a
- https://api.nlsc.gov.tw/other/MapLayerInfo/EMAP01
- https://data.gov.tw/dataset/25108, https://data.gov.tw/dataset/17214, https://data.gov.tw/dataset/33384, https://data.gov.tw/dataset/24888 (via `https://data.gov.tw/api/v2/rest/dataset/{id}`)
- 25108 resource CSV: https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/75B4CCCB-0CDD-4104-A370-99CB2D3303BA/resource/C9CED408-C70A-4ABD-958C-85DBDFD67D8B/download
- https://data.gov.tw/license
- https://www.nlsc.gov.tw/cp.aspx?n=1632 (archived: https://web.archive.org/web/20260809052935/https://www.nlsc.gov.tw/cp.aspx?n=1632)
