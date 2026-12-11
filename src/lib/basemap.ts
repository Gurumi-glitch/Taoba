import type { RasterSourceSpecification } from "maplibre-gl";

// NLSC WMTS REST order is TileMatrix/TileRow/TileCol, so y comes before x.
const nlscTiles = (layer: string) =>
  `https://wmts.nlsc.gov.tw/wmts/${layer}/default/GoogleMapsCompatible/{z}/{y}/{x}`;
const NLSC_TILE_PX = 256;
// EMAP6_OPENDATA past z15 is z15 upscaled.
export const NLSC_OPEN_MAX_ZOOM = 15;
// EMAP16 has real tiles at z16 to z19; its z15 tile equals EMAP6_OPENDATA's.
// EMAP16 is EMAP6 without house numbers, which EMAP6 draws at z19.
export const NLSC_DETAIL_MIN_ZOOM = NLSC_OPEN_MAX_ZOOM + 1;
export const NLSC_DETAIL_MAX_ZOOM = 19;
// MapLibre picks raster tiles by the rounded zoom, so z16 tiles serve from 15.5.
const RASTER_ROUNDING_ZOOM = 0.5;
export const NLSC_DETAIL_LAYER_MIN_ZOOM =
  NLSC_DETAIL_MIN_ZOOM - RASTER_ROUNDING_ZOOM;

export const NLSC_SOURCE: RasterSourceSpecification = {
  type: "raster",
  tiles: [nlscTiles("EMAP6_OPENDATA")],
  tileSize: NLSC_TILE_PX,
  maxzoom: NLSC_OPEN_MAX_ZOOM,
};

export const NLSC_DETAIL_SOURCE: RasterSourceSpecification = {
  type: "raster",
  tiles: [nlscTiles("EMAP16")],
  tileSize: NLSC_TILE_PX,
  minzoom: NLSC_DETAIL_MIN_ZOOM,
  maxzoom: NLSC_DETAIL_MAX_ZOOM,
};
