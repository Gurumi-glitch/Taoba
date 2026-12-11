import type { RasterSourceSpecification } from "maplibre-gl";

// NLSC WMTS REST order is TileMatrix/TileRow/TileCol, so y comes before x.
const NLSC_TILES =
  "https://wmts.nlsc.gov.tw/wmts/EMAP6_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}";
const NLSC_TILE_PX = 256;
const NLSC_MAX_ZOOM = 15;

export const NLSC_SOURCE: RasterSourceSpecification = {
  type: "raster",
  tiles: [NLSC_TILES],
  tileSize: NLSC_TILE_PX,
  maxzoom: NLSC_MAX_ZOOM,
};
