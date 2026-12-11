// The route view's map data as GeoJSON, and the MapLibre layers that draw
// it: the route line, the Stops and the buses.
import type {
  Feature,
  FeatureCollection,
  LineString,
  Point as GeoJSONPoint,
} from "geojson";
import type { GeoJSONSource, Map } from "maplibre-gl";
import type { Direction, Point, RouteLine } from "./bindings/ipc";
import type { Theme } from "./MapView.svelte";

/** Position age in seconds up to which a bus is drawn as fresh. */
export const FRESH_S = 60;
/** Position age in seconds after which a bus is hidden from the map. */
export const SHOWN_S = 300;

type BusIcon = `bus:${"fresh" | "old"}:${string}`;

export type RouteMap = {
  lines: FeatureCollection<LineString, { selected: boolean }>;
  stops: FeatureCollection<GeoJSONPoint>;
  buses: FeatureCollection<GeoJSONPoint, { plate: string; icon: BusIcon }>;
  /** South-west and north-east corners of the selected Direction's line. */
  bounds: [[number, number], [number, number]] | null;
};

function point(p: Point): [number, number] {
  return [p.lon, p.lat];
}

function busIcon(plate: string, ageS: number): BusIcon | null {
  if (ageS > SHOWN_S) return null;
  return `bus:${ageS > FRESH_S ? "old" : "fresh"}:${plate}`;
}

function boundsOf(points: Point[]): RouteMap["bounds"] {
  if (points.length === 0) return null;
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

function busFeature(
  plate: string,
  position: Point,
  ageS: number,
): RouteMap["buses"]["features"][number] | null {
  const icon = busIcon(plate, ageS);
  if (!icon) return null;
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: point(position) },
    properties: { plate, icon },
  };
}

/** One bus alone, `ageS` seconds after it reported `position`. */
export function busMap(bus: {
  plate: string;
  position: Point;
  ageS: number;
}): RouteMap {
  const feature = busFeature(bus.plate, bus.position, bus.ageS);
  return {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: { type: "FeatureCollection", features: feature ? [feature] : [] },
    bounds: null,
  };
}

/**
 * The map data of `direction`. `elapsedS` is how long ago the data was
 * fetched; it adds to each bus's position age.
 */
export function routeMap({
  direction,
  lines,
  elapsedS,
}: {
  direction: Direction;
  lines: RouteLine[];
  elapsedS: number;
}): RouteMap {
  const buses = direction.vehicles.flatMap(
    (v) => busFeature(v.plate, v.position, v.positionAgeS + elapsedS) ?? [],
  );
  const selected = lines.filter((l) => l.routeId === direction.routeId);
  return {
    lines: {
      type: "FeatureCollection",
      features: lines.map((l) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: l.points.map(point) },
        properties: { selected: l.routeId === direction.routeId },
      })),
    },
    stops: {
      type: "FeatureCollection",
      features: direction.stops.map((s): Feature<GeoJSONPoint> => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: point(s.position) },
        properties: {},
      })),
    },
    buses: { type: "FeatureCollection", features: buses },
    bounds: boundsOf(selected.flatMap((l) => l.points)),
  };
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

const LUCIDE_BUS = [
  "M8 6v6",
  "M15 6v6",
  "M2 12h19.6",
  "M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3",
  "M9 18h5",
];

/** Reads a design token from the map's page. */
function token(map: Map, name: string): string {
  return getComputedStyle(map.getContainer()).getPropertyValue(name).trim();
}

/**
 * Draws the `.tb-bus` mark (bus icon and plate on a round chip) for an icon
 * id made by `busIcon`, with the theme `colourRoute` appends; null when the
 * canvas cannot draw.
 */
function drawBus(map: Map, icon: string): ImageData | null {
  const [, age, plate] = icon.split(":");
  const ratio = window.devicePixelRatio || 1;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || plate === undefined) return null;
  const font = `700 12px ${token(map, "--font-sans")}`;
  ctx.font = font;
  /* .tb-bus: 26 tall, padding 0 space-2 0 3px, 20 px icon, space-1 gap. */
  const gap = parseFloat(token(map, "--space-1"));
  const textX = 3 + 20 + gap;
  const w = Math.ceil(
    textX + ctx.measureText(plate).width + parseFloat(token(map, "--space-2")),
  );
  const h = 26;
  /* --shadow-float: "0 2px 8px rgba(...)". */
  const [, dy = "0", blur = "0", ...color] = token(map, "--shadow-float").split(
    " ",
  );
  const margin = parseFloat(blur) + parseFloat(dy);
  ctx.canvas.width = (w + 2 * margin) * ratio;
  ctx.canvas.height = (h + 2 * margin) * ratio;
  ctx.scale(ratio, ratio);
  ctx.translate(margin, margin);
  ctx.shadowColor = color.join(" ");
  ctx.shadowOffsetY = parseFloat(dy);
  ctx.shadowBlur = parseFloat(blur);
  ctx.fillStyle = token(map, age === "old" ? "--idle" : "--live");
  ctx.beginPath();
  ctx.roundRect(0, 0, w, h, h / 2);
  ctx.fill();
  ctx.shadowColor = "transparent";
  const ink = token(map, "--surface");
  ctx.save();
  ctx.translate(3, 3);
  ctx.scale(20 / 24, 20 / 24);
  ctx.strokeStyle = ink;
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of LUCIDE_BUS) ctx.stroke(new Path2D(d));
  ctx.beginPath();
  ctx.arc(7, 18, 2, 0, 2 * Math.PI);
  ctx.moveTo(18, 18);
  ctx.arc(16, 18, 2, 0, 2 * Math.PI);
  ctx.stroke();
  ctx.restore();
  ctx.fillStyle = ink;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.fillText(plate, textX, h / 2);
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}

/** Each route layer's colour property and the token it takes. */
const COLOURS = [
  ["route-line-other", "line-color", "--line-strong"],
  ["route-line-selected", "line-color", "--brand"],
  ["route-stops", "circle-color", "--surface"],
  ["route-stops", "circle-stroke-color", "--ink"],
] as const;

function addLayers(map: Map): void {
  for (const id of ["route-lines", "route-stops", "route-buses"]) {
    map.addSource(id, { type: "geojson", data: EMPTY });
  }
  map.addLayer({
    id: "route-line-other",
    type: "line",
    source: "route-lines",
    filter: ["!", ["get", "selected"]],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-width": 3 },
  });
  map.addLayer({
    id: "route-line-selected",
    type: "line",
    source: "route-lines",
    filter: ["get", "selected"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-width": 5 },
  });
  /* .tb-stopdot: 14 px across with a 3 px ring. */
  map.addLayer({
    id: "route-stops",
    type: "circle",
    source: "route-stops",
    paint: { "circle-radius": 4, "circle-stroke-width": 3 },
  });
  map.addLayer({
    id: "route-buses",
    type: "symbol",
    source: "route-buses",
    layout: { "icon-allow-overlap": true },
  });
  map.on("styleimagemissing", ({ id }) => {
    const image = id.startsWith("bus:") ? drawBus(map, id) : null;
    if (image) {
      map.addImage(id, image, { pixelRatio: window.devicePixelRatio || 1 });
    }
  });
}

function setData(map: Map, id: string, data: FeatureCollection): void {
  map.getSource<GeoJSONSource>(id)?.setData(data);
}

/**
 * Colours the route layers with the tokens of `theme`, which the page
 * shows. Bus icons are drawn per theme, so theirs are drawn anew.
 */
export function colourRoute(map: Map, theme: Theme): void {
  if (!map.getLayer("route-stops")) addLayers(map);
  for (const [layer, property, name] of COLOURS) {
    map.setPaintProperty(layer, property, token(map, name));
  }
  map.setLayoutProperty("route-buses", "icon-image", [
    "concat",
    ["get", "icon"],
    `:${theme}`,
  ]);
}

/** Draws `route` on `map`, or clears it when null. */
export function showRoute(map: Map, route: RouteMap | null): void {
  if (!map.getLayer("route-stops")) addLayers(map);
  setData(map, "route-lines", route?.lines ?? EMPTY);
  setData(map, "route-stops", route?.stops ?? EMPTY);
  setData(map, "route-buses", route?.buses ?? EMPTY);
}
