import { convertFileSrc } from "@tauri-apps/api/core";
import type { RasterSourceSpecification } from "maplibre-gl";

const BASEMAP_SCHEME = "basemap";
const nlscTiles = (layer: string) =>
  `${convertFileSrc(layer, BASEMAP_SCHEME)}/{z}/{x}/{y}`;
const NLSC_TILE_PX = 256;
// EMAP6_OPENDATA past z15 is z15 upscaled.
export const NLSC_CREDIT = "© 內政部國土測繪中心";
export const NLSC_OPEN_MAX_ZOOM = 15;
// EMAP16 has real tiles at z16 to z19; its z15 tile equals EMAP6_OPENDATA's.
// EMAP16 is EMAP6 without house numbers, which EMAP6 draws at z19.
export const NLSC_DETAIL_MIN_ZOOM = NLSC_OPEN_MAX_ZOOM + 1;
const NLSC_DETAIL_MAX_ZOOM = 19;
// MapLibre's world is 512 px wide at map zoom 0, two 256 px tiles.
// So map zoom z loads tile zoom round(z + 1): z16 tiles serve from 14.5.
const TILE_ZOOM_ABOVE_MAP_ZOOM = 1;
const RASTER_ROUNDING_ZOOM = 0.5;
export const NLSC_DETAIL_LAYER_MIN_ZOOM =
  NLSC_DETAIL_MIN_ZOOM - TILE_ZOOM_ABOVE_MAP_ZOOM - RASTER_ROUNDING_ZOOM;
export const MAP_MAX_ZOOM = NLSC_DETAIL_MAX_ZOOM - TILE_ZOOM_ABOVE_MAP_ZOOM;

export const nlscSource = (): RasterSourceSpecification => ({
  type: "raster",
  tiles: [nlscTiles("EMAP6_OPENDATA")],
  tileSize: NLSC_TILE_PX,
  maxzoom: NLSC_OPEN_MAX_ZOOM,
});

export const nlscDetailSource = (): RasterSourceSpecification => ({
  type: "raster",
  tiles: [nlscTiles("EMAP16")],
  tileSize: NLSC_TILE_PX,
  minzoom: NLSC_DETAIL_MIN_ZOOM,
  maxzoom: NLSC_DETAIL_MAX_ZOOM,
});
