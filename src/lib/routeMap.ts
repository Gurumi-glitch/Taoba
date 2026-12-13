import type {
  Feature,
  FeatureCollection,
  LineString,
  Point as GeoJSONPoint,
} from "geojson";
import type { GeoJSONSource, Map } from "maplibre-gl";
import type {
  Direction,
  DirectionKey,
  Point,
  RouteGroup,
  RouteLine,
  Row,
  RouteStop,
  StopId,
  Vehicle,
} from "./bindings/ipc";
import { directionKey, isLineOf } from "./direction";
import { freshnessOf, type Freshness } from "./EtaCell.svelte";
import { MS_PER_SECOND } from "./units";

type ChipAnchor = "left" | "right";

const ROUTE_COLOURS = ["is-r1", "is-r2", "is-r3", "is-r4", "is-r5"] as const;
export type RouteColour = (typeof ROUTE_COLOURS)[number];

export type MapBus = {
  chip: string;
  old: boolean;
  at: Point;
  anchor: ChipAnchor;
  colour: RouteColour | null;
};

export type Box = { left: number; top: number; right: number; bottom: number };

export type StopName = Pick<RouteStop, "stopId" | "name"> & { here: boolean };

export type Bounds = [southWest: [number, number], northEast: [number, number]];

export type RouteMap = {
  lines: FeatureCollection<LineString, { selected: boolean }>;
  stops: FeatureCollection<GeoJSONPoint, StopName>;
  buses: MapBus[];
  bounds: Bounds | null;
  closer: Bounds[];
  whole: Bounds | null;
  row: string | null;
};

function point(p: Point): [number, number] {
  return [p.lon, p.lat];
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

function mapBus({
  chip,
  position,
  freshness,
  bounds,
}: {
  chip: string;
  position: Point;
  freshness: Freshness;
  bounds: RouteMap["bounds"];
}): MapBus | null {
  if (freshness === "stale") return null;
  return {
    chip,
    old: freshness !== "fresh",
    at: position,
    anchor: chipAnchor(position, bounds),
    colour: null,
  };
}

export function routeColours(
  groups: RouteGroup[],
): Partial<Record<RouteGroup, RouteColour>> {
  const distinct = [...new Set(groups)];
  return Object.fromEntries(
    distinct.map((group, i) => [
      group,
      ROUTE_COLOURS[i % ROUTE_COLOURS.length],
    ]),
  );
}

const APPROACHING_SHOWN = 2;

function freshnessAfter(vehicle: Vehicle, elapsedS: number): Freshness {
  return freshnessOf((vehicle.positionAgeS + elapsedS) * MS_PER_SECOND);
}

function approaching({
  direction,
  stopId,
  elapsedS,
}: {
  direction: Direction;
  stopId: StopId;
  elapsedS: number;
}): Vehicle[] {
  const here = direction.stops.findIndex((s) => s.stopId === stopId);
  const before = direction.vehicles.filter(
    (v) =>
      v.afterStop !== null &&
      v.afterStop < here &&
      freshnessAfter(v, elapsedS) !== "stale",
  );
  before.sort((a, b) => (b.afterStop ?? 0) - (a.afterStop ?? 0));
  return before.slice(0, APPROACHING_SHOWN);
}

export function approachingBuses({
  direction,
  stopId,
  routeNo,
  colour,
  elapsedS,
}: {
  direction: Direction;
  stopId: StopId;
  routeNo: string;
  colour: RouteColour;
  elapsedS: number;
}): MapBus[] {
  return approaching({ direction, stopId, elapsedS }).flatMap((v) => {
    const bus = mapBus({
      chip: routeNo,
      position: v.position,
      freshness: freshnessAfter(v, elapsedS),
      bounds: null,
    });
    return bus ? [{ ...bus, colour: bus.old ? null : colour }] : [];
  });
}

export function rowMap({
  lines,
  direction,
  stopId,
  routeNo,
  here,
  bus,
}: {
  lines: RouteLine[];
  direction: DirectionKey;
  stopId: StopId;
  routeNo: string;
  here: Point;
  bus: { plate: string; position: Point; freshness: Freshness } | null;
}): RouteMap {
  const bounds = bus ? boundsOf([here, bus.position]) : null;
  const shown =
    bus &&
    mapBus({
      chip: `${routeNo} · ${bus.plate}`,
      position: bus.position,
      freshness: bus.freshness,
      bounds,
    });
  return {
    lines: {
      type: "FeatureCollection",
      features: lines
        .filter((l) => isLineOf(l, direction))
        .map((l) => ({
          type: "Feature",
          geometry: { type: "LineString", coordinates: l.points.map(point) },
          properties: { selected: true },
        })),
    },
    stops: { type: "FeatureCollection", features: [] },
    buses: shown ? [shown] : [],
    bounds,
    closer: [],
    whole: null,
    row: rowKey({ ...direction, stopId }),
  };
}

export function rowKey(row: Pick<Row, "routeId" | "leg" | "stopId">): string {
  return `${directionKey(row)} ${row.stopId}`;
}

type RouteShape = Omit<RouteMap, "buses">;

export function routeShape({
  direction,
  lines,
  here,
}: {
  direction: Direction;
  lines: RouteLine[];
  here?: StopId;
}): RouteShape {
  const selected = lines.filter((l) => isLineOf(l, direction));
  const whole = boundsOf(selected.flatMap((l) => l.points));
  const [nearStop, ...closer] = here ? stopFrames({ direction, here }) : [];
  return {
    lines: {
      type: "FeatureCollection",
      features: lines.map((l) => ({
        type: "Feature",
        geometry: { type: "LineString", coordinates: l.points.map(point) },
        properties: { selected: isLineOf(l, direction) },
      })),
    },
    stops: {
      type: "FeatureCollection",
      features: direction.stops.map((s): Feature<GeoJSONPoint, StopName> => ({
        type: "Feature",
        geometry: { type: "Point", coordinates: point(s.position) },
        properties: { stopId: s.stopId, name: s.name, here: s.stopId === here },
      })),
    },
    bounds: nearStop ?? whole,
    closer,
    whole,
    row: null,
  };
}

function stopFrames({
  direction,
  here,
}: {
  direction: Direction;
  here: StopId;
}): Bounds[] {
  const stop = direction.stops.find((s) => s.stopId === here);
  if (!stop) return [];
  const centre = stop.position;
  const buses = approaching({ direction, stopId: here, elapsedS: 0 });
  const shown = buses.map((_, i) =>
    buses.slice(0, buses.length - i).map((v) => v.position),
  );
  const framed = shown.map((near) => [
    centre,
    ...near,
    ...near.map((p) => mirrored({ p, centre })),
  ]);
  return [...framed, [centre]].flatMap((points) => {
    const frame = boundsOf(points);
    return frame ? [frame] : [];
  });
}

function mirrored({ p, centre }: { p: Point; centre: Point }): Point {
  return { lon: 2 * centre.lon - p.lon, lat: 2 * centre.lat - p.lat };
}

export function routeBuses({
  vehicles,
  elapsedS,
  bounds,
}: {
  vehicles: Vehicle[];
  elapsedS: number;
  bounds: RouteMap["bounds"];
}): MapBus[] {
  return vehicles.flatMap(
    (v) =>
      mapBus({
        chip: v.plate,
        position: v.position,
        freshness: freshnessAfter(v, elapsedS),
        bounds,
      }) ?? [],
  );
}

const PLATES_ABOVE_WHOLE_ZOOM = 2;

export function plateZoomFor(wholeZoom: number | undefined): number {
  return wholeZoom === undefined ? 0 : wholeZoom + PLATES_ABOVE_WHOLE_ZOOM;
}

export const EMPTY: FeatureCollection<never, never> = {
  type: "FeatureCollection",
  features: [],
};

const ROUTE_LINE_PX = 3;
const SELECTED_ROUTE_LINE_PX = 9;
const ARROW_SPACING_PX = 55;
const ARROW_IMAGE = "route-arrow";
const ARROW_BOX_PX = 12;
const ARROW_PIXEL_RATIO = 2;
const ARROW_STROKE_PX = 2.25;
const ARROW_TIP = { x: 1.5, y: 0 };
const ARROW_ARMS = [
  { x: -3.5, y: -3 },
  { x: -3.5, y: 3 },
];
const SDF_EDGE = 192;
const RGBA_BYTES = 4;
const ALPHA_BYTE = 3;
const PIXEL_MIDDLE = 0.5;
const SDF_STEP_PER_PX = 32;
export const STOP_DOT_ACROSS_PX = 14;
export const ROUTE_DOT_ACROSS_PX = 12;
const ROUTE_DOT_RING_PX = 3;
export const HERE_DOT_ACROSS_PX = 22;
const HERE_DOT_RING_PX = 5;

export function token(map: Map, name: string): string {
  return getComputedStyle(map.getContainer()).getPropertyValue(name).trim();
}

const COLOURS = [
  ["route-line-other", "line-color", "--line-strong"],
  ["route-line-selected", "line-color", "--brand"],
  ["route-arrows", "icon-color", "--on-brand"],
  ["route-stops", "circle-color", "--surface"],
  ["route-stops", "circle-stroke-color", "--brand"],
] as const;

type Px = { x: number; y: number };

function distanceToSegment(p: Px, a: Px, b: Px): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const along = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
  const t = Math.max(0, Math.min(1, along));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}

function chevronDistanceField(): {
  width: number;
  height: number;
  data: Uint8ClampedArray;
} {
  const size = ARROW_BOX_PX * ARROW_PIXEL_RATIO;
  const data = new Uint8ClampedArray(size * size * RGBA_BYTES);
  const centre = ARROW_BOX_PX / 2;
  for (let i = 0; i < size * size; i++) {
    const p = {
      x: ((i % size) + PIXEL_MIDDLE) / ARROW_PIXEL_RATIO - centre,
      y: (Math.floor(i / size) + PIXEL_MIDDLE) / ARROW_PIXEL_RATIO - centre,
    };
    const near = Math.min(
      ...ARROW_ARMS.map((arm) => distanceToSegment(p, arm, ARROW_TIP)),
    );
    const outside = (near - ARROW_STROKE_PX / 2) * ARROW_PIXEL_RATIO;
    data[i * RGBA_BYTES + ALPHA_BYTE] = SDF_EDGE - outside * SDF_STEP_PER_PX;
  }
  return { width: size, height: size, data };
}

function addLayers(map: Map): void {
  map.addImage(ARROW_IMAGE, chevronDistanceField(), {
    pixelRatio: ARROW_PIXEL_RATIO,
    sdf: true,
  });
  for (const id of ["route-lines", "route-stops"]) {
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
    id: "route-arrows",
    type: "symbol",
    source: "route-lines",
    filter: ["get", "selected"],
    layout: {
      "symbol-placement": "line",
      "symbol-spacing": ARROW_SPACING_PX,
      "icon-image": ARROW_IMAGE,
    },
  });
  map.addLayer({
    id: "route-stops",
    type: "circle",
    source: "route-stops",
    layout: { "circle-sort-key": ["case", ["get", "here"], 1, 0] },
    paint: {
      "circle-radius": [
        "case",
        ["get", "here"],
        HERE_DOT_ACROSS_PX / 2 - HERE_DOT_RING_PX,
        ROUTE_DOT_ACROSS_PX / 2 - ROUTE_DOT_RING_PX,
      ],
      "circle-stroke-width": [
        "case",
        ["get", "here"],
        HERE_DOT_RING_PX,
        ROUTE_DOT_RING_PX,
      ],
    },
  });
}

function setData(map: Map, id: string, data: FeatureCollection): void {
  map.getSource<GeoJSONSource>(id)?.setData(data);
}

export function colourRoute(map: Map): void {
  if (!map.getLayer("route-stops")) addLayers(map);
  for (const [layer, property, name] of COLOURS) {
    map.setPaintProperty(layer, property, token(map, name));
  }
}

export function showRoute(
  map: Map,
  { lines, stops }: Partial<Pick<RouteMap, "lines" | "stops">>,
): void {
  if (!map.getLayer("route-stops")) addLayers(map);
  setData(map, "route-lines", lines ?? EMPTY);
  setData(map, "route-stops", stops ?? EMPTY);
}

export function overlaps(a: Box, b: Box): boolean {
  return (
    a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
  );
}

export function clearOfEarlier({
  boxes,
  blocked,
}: {
  boxes: Box[];
  blocked: Box[];
}): boolean[] {
  const kept: Box[] = [...blocked];
  return boxes.map((box) => {
    if (kept.some((k) => overlaps(k, box))) return false;
    kept.push(box);
    return true;
  });
}

export function overlapGroups<T extends { box: Box }>(chips: T[]): T[][] {
  let groups: T[][] = [];
  for (const chip of chips) {
    const touching = groups.filter((g) =>
      g.some((other) => overlaps(other.box, chip.box)),
    );
    groups = [
      ...groups.filter((g) => !touching.includes(g)),
      [...touching.flat(), chip],
    ];
  }
  return groups;
}

export function shiftInside(box: Box, area: Box): { x: number; y: number } {
  return {
    x: Math.max(area.left - box.left, Math.min(0, area.right - box.right)),
    y: Math.max(area.top - box.top, Math.min(0, area.bottom - box.bottom)),
  };
}

export function bubbleRows({
  room,
  chip,
  gap,
  padding,
}: {
  room: number;
  chip: number;
  gap: number;
  padding: number;
}): number {
  return Math.max(1, Math.floor((room - 2 * padding + gap) / (chip + gap)));
}

type Spacing = { gap: number; padding: number };
export type PlacedChip = { box: Box; x: number; y: number };
export type Bubble<T> = {
  chips: T[];
  icon: Box;
  box: Box;
  rows: number;
  cut: boolean;
};
type Mark = { across: number; gap: number };
type Fit<T> = {
  area: Box;
  spacing: Spacing;
  listed: (chips: T[]) => Box[];
  oneRow: boolean;
  mark: Mark | null;
};

function widthOf(box: Box): number {
  return box.right - box.left;
}

function heightOf(box: Box): number {
  return box.bottom - box.top;
}

function mean(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function bubbleSize(
  chips: Box[],
  rows: number,
  { gap, padding }: Spacing,
): { across: number; down: number } {
  const columns = Array.from(
    { length: Math.ceil(chips.length / rows) },
    (_, c) => chips.slice(c * rows, (c + 1) * rows),
  );
  const widths = columns.map((col) => Math.max(...col.map(widthOf)));
  const shown = Math.min(rows, chips.length);
  const chip = Math.max(...chips.map(heightOf));
  return {
    across:
      widths.reduce((sum, w) => sum + w, 0) +
      (widths.length - 1) * gap +
      2 * padding,
    down: shown * chip + (shown - 1) * gap + 2 * padding,
  };
}

function squareAround(x: number, y: number, side: number): Box {
  const half = side / 2;
  return { left: x - half, top: y - half, right: x + half, bottom: y + half };
}

function keptInside(box: Box, area: Box): Box {
  const { x, y } = shiftInside(box, area);
  return {
    left: box.left + x,
    top: box.top + y,
    right: box.right + x,
    bottom: box.bottom + y,
  };
}

function placeBubble<T extends PlacedChip>(
  chips: T[],
  { area, spacing, listed, oneRow, mark }: Fit<T>,
): Bubble<T> {
  const { padding } = spacing;
  const shown = listed(chips);
  const chip = Math.max(...shown.map(heightOf));
  const y = mean(chips.map((c) => c.y));
  const x = mean(chips.map((c) => c.x));
  const icon = squareAround(x, y, mark?.across ?? chip);
  const gap = mark?.gap ?? spacing.gap;
  const room = bubbleRows({
    room: heightOf(area),
    chip,
    gap: spacing.gap,
    padding,
  });
  const rows = oneRow ? 1 : Math.min(shown.length, room);
  const { across, down } = bubbleSize(shown, rows, spacing);
  const side = sideOf({ icon, gap, across, area });
  const width = oneRow ? Math.min(across, side.room) : across;
  const left = side.right ? icon.right + gap : icon.left - gap - width;
  const top = y - down / 2;
  const box = { left, top, right: left + width, bottom: top + down };
  const cut = width < across;
  return { chips, icon, box: keptInside(box, area), rows, cut };
}

function sideOf({
  icon,
  gap,
  across,
  area,
}: {
  icon: Box;
  gap: number;
  across: number;
  area: Box;
}): { right: boolean; room: number } {
  const toRight = area.right - icon.right - gap;
  const toLeft = icon.left - gap - area.left;
  const right = across <= toRight || (across > toLeft && toRight >= toLeft);
  return { right, room: right ? toRight : toLeft };
}

function footprint<T extends PlacedChip>(
  chips: T[],
  fit: Fit<T>,
): { chips: T[]; box: Box; bubble: Bubble<T> | null } {
  const bubble = chips.length > 1 ? placeBubble(chips, fit) : null;
  const all = bubble ? [bubble.icon] : chips.map((c) => c.box);
  const box = {
    left: Math.min(...all.map((b) => b.left)),
    top: Math.min(...all.map((b) => b.top)),
    right: Math.max(...all.map((b) => b.right)),
    bottom: Math.max(...all.map((b) => b.bottom)),
  };
  return { chips, box, bubble };
}

export function mergeChips<T extends PlacedChip>({
  chips,
  area,
  spacing,
  listed = (all) => all.map((c) => c.box),
  oneRow = false,
  mark = null,
}: {
  chips: T[];
  area: Box;
  spacing: Spacing;
  listed?: (chips: T[]) => Box[];
  oneRow?: boolean;
  mark?: Mark | null;
}): Bubble<T>[] {
  const fit = { area, spacing, listed, oneRow, mark };
  let marks = chips.map((c) => footprint([c], fit));
  for (;;) {
    const joined = overlapGroups(marks);
    if (joined.length === marks.length) {
      return marks.flatMap((m) => (m.bubble ? [m.bubble] : []));
    }
    marks = joined.map((j) =>
      footprint(
        j.flatMap((m) => m.chips),
        fit,
      ),
    );
  }
}

function spreadBy(chips: PlacedChip[], scale: number): Box[] {
  const x = mean(chips.map((c) => c.x));
  const y = mean(chips.map((c) => c.y));
  return chips.map(({ box, ...c }) => {
    const dx = (c.x - x) * (scale - 1);
    const dy = (c.y - y) * (scale - 1);
    return {
      left: box.left + dx,
      top: box.top + dy,
      right: box.right + dx,
      bottom: box.bottom + dy,
    };
  });
}

export function separatingZoom({
  chips,
  zoom,
  maxZoom,
}: {
  chips: PlacedChip[];
  zoom: number;
  maxZoom: number;
}): number {
  for (let next = Math.floor(zoom) + 1; next < maxZoom; next++) {
    const boxes = spreadBy(chips, 2 ** (next - zoom));
    if (clearOfEarlier({ boxes, blocked: [] }).every(Boolean)) return next;
  }
  return maxZoom;
}
