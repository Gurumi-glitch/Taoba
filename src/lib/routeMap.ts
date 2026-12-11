import type {
  Feature,
  FeatureCollection,
  LineString,
  Point as GeoJSONPoint,
} from "geojson";
import type { GeoJSONSource, Map } from "maplibre-gl";
import type { Direction, Point, RouteId, RouteLine } from "./bindings/ipc";
import { freshnessOf } from "./EtaCell.svelte";
import type { Theme } from "./MapView.svelte";
import { MS_PER_SECOND } from "./units";

type BusIcon = `bus:${"fresh" | "old"}:${string}`;
type ChipAnchor = "left" | "right";

export type RouteMap = {
  lines: FeatureCollection<LineString, { selected: boolean }>;
  stops: FeatureCollection<GeoJSONPoint>;
  buses: FeatureCollection<GeoJSONPoint, { icon: BusIcon; anchor: ChipAnchor }>;
  bounds: [southWest: [number, number], northEast: [number, number]] | null;
};

function point(p: Point): [number, number] {
  return [p.lon, p.lat];
}

function busIcon(chip: string, ageS: number): BusIcon | null {
  const freshness = freshnessOf(ageS * MS_PER_SECOND);
  if (freshness === "stale") return null;
  return `bus:${freshness === "fresh" ? "fresh" : "old"}:${chip}`;
}

export function boundsOf(points: Point[]): RouteMap["bounds"] {
  if (points.length === 0) return null;
  const lons = points.map((p) => p.lon);
  const lats = points.map((p) => p.lat);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

function chipAnchor(at: Point, bounds: RouteMap["bounds"]): ChipAnchor {
  if (!bounds) return "left";
  const [[west], [east]] = bounds;
  return at.lon > (west + east) / 2 ? "right" : "left";
}

function busFeature({
  chip,
  position,
  ageS,
  bounds,
}: {
  chip: string;
  position: Point;
  ageS: number;
  bounds: RouteMap["bounds"];
}): RouteMap["buses"]["features"][number] | null {
  const icon = busIcon(chip, ageS);
  if (!icon) return null;
  return {
    type: "Feature",
    geometry: { type: "Point", coordinates: point(position) },
    properties: { icon, anchor: chipAnchor(position, bounds) },
  };
}

export function rowMap({
  lines,
  routeId,
  routeNo,
  here,
  bus,
}: {
  lines: RouteLine[];
  routeId: RouteId;
  routeNo: string;
  here: Point;
  bus: { plate: string; position: Point; ageS: number } | null;
}): RouteMap {
  const bounds = bus ? boundsOf([here, bus.position]) : null;
  const feature =
    bus &&
    busFeature({
      chip: `${routeNo} · ${bus.plate}`,
      position: bus.position,
      ageS: bus.ageS,
      bounds,
    });
  return {
    lines: {
      type: "FeatureCollection",
      features: lines
        .filter((l) => l.routeId === routeId)
        .map((l) => ({
          type: "Feature",
          geometry: { type: "LineString", coordinates: l.points.map(point) },
          properties: { selected: true },
        })),
    },
    stops: { type: "FeatureCollection", features: [] },
    buses: { type: "FeatureCollection", features: feature ? [feature] : [] },
    bounds,
  };
}

export function routeMap({
  direction,
  lines,
  elapsedS,
}: {
  direction: Direction;
  lines: RouteLine[];
  elapsedS: number;
}): RouteMap {
  const selected = lines.filter((l) => l.routeId === direction.routeId);
  const bounds = boundsOf(selected.flatMap((l) => l.points));
  const buses = direction.vehicles.flatMap(
    (v) =>
      busFeature({
        chip: v.plate,
        position: v.position,
        ageS: v.positionAgeS + elapsedS,
        bounds,
      }) ?? [],
  );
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
    bounds,
  };
}

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

const LUCIDE_BUS = [
  "M8 6v6",
  "M15 6v6",
  "M2 12h19.6",
  "M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3",
  "M9 18h5",
  "M9 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
  "M18 18a2 2 0 1 1-4 0a2 2 0 1 1 4 0",
];
const LUCIDE_VIEWBOX = 24;
const LUCIDE_STROKE = 2;
const BUS_CHIP_HEIGHT_PX = 26;
const BUS_ICON_INSET_PX = 3;
const BUS_ICON_PX = 20;
const BUS_PLATE_FONT = "700 12px";
const ROUTE_LINE_PX = 3;
const SELECTED_ROUTE_LINE_PX = 5;
const STOP_DOT_ACROSS_PX = 14;
const STOP_DOT_RING_PX = 3;

export function token(map: Map, name: string): string {
  return getComputedStyle(map.getContainer()).getPropertyValue(name).trim();
}

function drawBus(map: Map, icon: string): ImageData | null {
  const [, age, chip] = icon.split(":");
  const ratio = window.devicePixelRatio || 1;
  const ctx = document.createElement("canvas").getContext("2d");
  if (!ctx || chip === undefined) return null;
  const font = `${BUS_PLATE_FONT} ${token(map, "--font-sans")}`;
  ctx.font = font;
  const gap = parseFloat(token(map, "--space-1"));
  const textX = BUS_ICON_INSET_PX + BUS_ICON_PX + gap;
  const w = Math.ceil(
    textX + ctx.measureText(chip).width + parseFloat(token(map, "--space-2")),
  );
  const h = BUS_CHIP_HEIGHT_PX;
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
  ctx.translate(BUS_ICON_INSET_PX, BUS_ICON_INSET_PX);
  ctx.scale(BUS_ICON_PX / LUCIDE_VIEWBOX, BUS_ICON_PX / LUCIDE_VIEWBOX);
  ctx.strokeStyle = ink;
  ctx.lineWidth = LUCIDE_STROKE;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const d of LUCIDE_BUS) ctx.stroke(new Path2D(d));
  ctx.restore();
  ctx.fillStyle = ink;
  ctx.font = font;
  ctx.textBaseline = "middle";
  ctx.fillText(chip, textX, h / 2);
  return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
}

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
    paint: { "line-width": ROUTE_LINE_PX },
  });
  map.addLayer({
    id: "route-line-selected",
    type: "line",
    source: "route-lines",
    filter: ["get", "selected"],
    layout: { "line-join": "round", "line-cap": "round" },
    paint: { "line-width": SELECTED_ROUTE_LINE_PX },
  });
  map.addLayer({
    id: "route-stops",
    type: "circle",
    source: "route-stops",
    paint: {
      "circle-radius": STOP_DOT_ACROSS_PX / 2 - STOP_DOT_RING_PX,
      "circle-stroke-width": STOP_DOT_RING_PX,
    },
  });
  map.addLayer({
    id: "route-buses",
    type: "symbol",
    source: "route-buses",
    layout: { "icon-anchor": ["get", "anchor"] },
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

export function showRoute(map: Map, route: RouteMap | null): void {
  if (!map.getLayer("route-stops")) addLayers(map);
  setData(map, "route-lines", route?.lines ?? EMPTY);
  setData(map, "route-stops", route?.stops ?? EMPTY);
  setData(map, "route-buses", route?.buses ?? EMPTY);
}
