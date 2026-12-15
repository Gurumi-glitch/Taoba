import { render, screen } from "@testing-library/svelte";
import { mockConvertFileSrc } from "@tauri-apps/api/mocks";
import type { LayerSpecification, MapOptions } from "maplibre-gl";
import { tick } from "svelte";
import { expect, onTestFinished, test, vi } from "vitest";
import type { ComponentProps } from "svelte";
import type { ListedStation, Vehicle } from "./bindings/ipc";
import { routeBuses, type MapBus, type RouteMap } from "./routeMap";
import type { Rider } from "./location";
import MapView, { type Theme } from "./MapView.svelte";

const PHONE_HEIGHT_PX = 844;
const PHONE_WIDTH_PX = 390;

const { FakeMap, FakeMarker, maps } = vi.hoisted(() => {
  const maps: InstanceType<typeof FakeMap>[] = [];

  class FakeMap {
    paint: Record<string, Record<string, unknown>> = {};
    layers: Record<string, Record<string, unknown>> = {};
    sources: Record<string, { setData: () => void }> = {};
    images: Record<
      string,
      { data: Uint8ClampedArray; width: number; sdf: boolean }
    > = {};
    tiles: Record<string, unknown> = {};
    zooms: Pick<LayerSpecification, "id" | "minzoom" | "maxzoom">[] = [];
    container: HTMLElement | undefined;
    listeners: Record<string, ((event: object) => void)[]> = {};
    pxPerDegree = 1;
    origin = { lon: 0, lat: 0 };
    framedMaxZoom: number | undefined;
    framedPadding: unknown;
    camera: { center: unknown; zoom: unknown };
    padding: unknown;
    maxZoom: number | null | undefined;

    constructor({ style, container, center, zoom, maxZoom }: MapOptions) {
      this.camera = { center, zoom };
      this.maxZoom = maxZoom;
      for (const layer of typeof style === "object" ? style.layers : []) {
        if ("paint" in layer) this.paint[layer.id] = { ...layer.paint };
        const { id, minzoom, maxzoom } = layer;
        this.zooms.push({ id, minzoom, maxzoom });
      }
      for (const [id, source] of Object.entries(
        typeof style === "object" ? style.sources : {},
      )) {
        if ("tiles" in source) this.tiles[id] = source.tiles;
      }
      if (container instanceof HTMLElement) {
        Object.defineProperty(container, "clientHeight", {
          value: PHONE_HEIGHT_PX,
        });
        Object.defineProperty(container, "clientWidth", {
          value: PHONE_WIDTH_PX,
        });
        this.container = container;
      }
      maps.push(this);
      return new Proxy(this, {
        get: (target, key) =>
          key in target ? Reflect.get(target, key) : () => undefined,
      });
    }

    on(event: string, listener: (event: object) => void) {
      this.listeners[event] = [...(this.listeners[event] ?? []), listener];
    }

    drawnAt(zoom: number) {
      return this.zooms
        .filter(({ minzoom = 0, maxzoom = Infinity }) => {
          return minzoom <= zoom && zoom < maxzoom;
        })
        .map(({ id }) => id);
    }

    fire(event: string, data: object = {}) {
      for (const listener of this.listeners[event] ?? []) listener(data);
    }

    loadStyle() {
      this.fire("style.load");
    }

    project([lon, lat]: [number, number]) {
      return {
        x: (lon - this.origin.lon) * this.pxPerDegree,
        y: (this.origin.lat - lat) * this.pxPerDegree,
      };
    }

    getPadding() {
      return { top: 0, right: 0, bottom: 0, left: 0 };
    }

    cameraForBounds() {
      return {};
    }

    fitBounds(
      bounds: unknown,
      options: { maxZoom?: number; padding?: unknown },
    ) {
      this.framedMaxZoom = options.maxZoom;
      this.framedPadding = options.padding;
      this.camera = { center: bounds, zoom: options.maxZoom };
    }

    jumpTo({ center, zoom }: { center: unknown; zoom: unknown }) {
      this.camera = { center, zoom };
    }

    zoomIn(_options: unknown, data: object) {
      this.fire("movestart", data);
    }

    setPadding(padding: unknown) {
      this.padding = padding;
    }

    getCenter() {
      return this.camera.center;
    }

    getZoom() {
      return this.camera.zoom;
    }

    getContainer() {
      return this.container;
    }

    getCanvasContainer() {
      return this.container;
    }

    getMaxZoom() {
      return this.maxZoom;
    }

    easeTo({ center, zoom }: { center: unknown; zoom: unknown }) {
      this.camera = { center, zoom };
    }

    addSource(id: string) {
      this.sources[id] = { setData: () => {} };
    }

    getSource(id: string) {
      return this.sources[id];
    }

    addLayer(layer: LayerSpecification) {
      const paint = "paint" in layer ? layer.paint : {};
      const layout = "layout" in layer ? layer.layout : {};
      const { source, filter } = { source: null, filter: null, ...layer };
      this.layers[layer.id] = { source, filter, ...paint, ...layout };
    }

    addImage(
      id: string,
      image: { width: number; data: Uint8ClampedArray },
      { sdf = false } = {},
    ) {
      this.images[id] = { data: image.data, width: image.width, sdf };
    }

    getLayer(id: string) {
      return this.layers[id];
    }

    setPaintProperty(layer: string, name: string, value: unknown) {
      const basemap = this.paint[layer];
      if (basemap) basemap[name] = value;
      else this.setLayoutProperty(layer, name, value);
    }

    setLayoutProperty(layer: string, name: string, value: unknown) {
      const found = this.layers[layer];
      if (found) found[name] = value;
    }
  }

  class FakeMarker {
    element: HTMLElement | undefined;

    constructor(options?: { element?: HTMLElement }) {
      this.element = options?.element;
    }

    setLngLat() {
      return this;
    }

    addTo(map: FakeMap) {
      if (this.element) map.container?.append(this.element);
      return this;
    }

    remove() {
      this.element?.remove();
    }
  }

  return { FakeMap, FakeMarker, maps };
});

vi.mock("maplibre-gl", async (original) => ({
  ...(await original<typeof import("maplibre-gl")>()),
  Map: FakeMap,
  Marker: FakeMarker,
}));

mockConvertFileSrc("linux");

const GREY = { "raster-saturation": -1 };
const LIGHT = {
  ...GREY,
  "raster-brightness-min": 0,
  "raster-brightness-max": 1,
};
const DARK = {
  ...GREY,
  "raster-brightness-min": 0.85,
  "raster-brightness-max": 0.1,
};

function mapProps(
  theme: Theme,
  rider: Rider = { kind: "none" },
  more: Partial<ComponentProps<typeof MapView>> = {},
): ComponentProps<typeof MapView> {
  return {
    layout: "phone",
    theme,
    coveredBottomPx: 0,
    poles: [],
    selected: null,
    onpick: () => {},
    focus: { lat: 24.99, lon: 121.31 },
    stations: [],
    rider,
    onopen: () => {},
    onmove: () => {},
    onlocate: async () => {},
    route: null,
    open: { kind: "none" },
    picked: null,
    ...more,
  };
}

function showMap(
  theme: Theme,
  rider: Rider = { kind: "none" },
  more: Partial<ComponentProps<typeof MapView>> = {},
) {
  return render(MapView, mapProps(theme, rider, more));
}

const NEAR: ListedStation[] = [
  { name: "東山里", stopId: "4856", at: { lat: 24.96, lon: 121.3 } },
  { name: "民生成功路口", stopId: "777", at: { lat: 24.97, lon: 121.3 } },
];

function stationMarkers(): string[] {
  return screen
    .queryAllByRole("button")
    .map((b) => b.textContent?.trim() ?? "")
    .filter((name) => NEAR.some((s) => s.name === name));
}

test("the home map shows every Station listed", () => {
  showMap("dark", { kind: "none" }, { stations: NEAR });

  expect(stationMarkers()).toEqual(["民生成功路口", "東山里"]);
});

test("Stations listed from 最愛 are marked as Favorites", () => {
  const { rerender } = showMap("dark", { kind: "none" }, { stations: NEAR });
  const dot = () =>
    screen.getByRole("button", { name: "東山里" }).querySelector(".tb-stopdot");
  expect(dot()?.classList.contains("is-fav")).toBe(false);

  rerender(
    mapProps("dark", { kind: "none" }, { stations: NEAR, starred: true }),
  );

  expect(dot()?.classList.contains("is-fav")).toBe(true);
});

test("an open Station hides the other Stations and marks its own place", () => {
  showMap(
    "dark",
    { kind: "none" },
    {
      stations: NEAR,
      open: {
        kind: "station",
        station: { name: "東山里", position: { lat: 24.96, lon: 121.3 } },
      },
    },
  );

  expect(stationMarkers()).toEqual([]);
  expect(screen.getByRole("img", { name: "東山里" })).toBeTruthy();
});

test("an open Station with lettered Poles draws its name pill beside them", () => {
  showMap(
    "light",
    { kind: "none" },
    {
      poles: POLES_25_M_APART,
      open: {
        kind: "station",
        station: { name: "東山里", position: { lat: 24.9893, lon: 121.3136 } },
      },
    },
  );

  const pill = screen.getByRole("img", { name: "東山里" });
  expect(pill.classList).toContain("tb-station");
  expect(pill.textContent?.trim()).toBe("東山里");
  expect(
    screen.getByRole("button", { name: "只看站牌柱 A 的車" }),
  ).toBeTruthy();
});

test("an open route hides the Stations", () => {
  showMap(
    "dark",
    { kind: "none" },
    { stations: NEAR, open: { kind: "route" } },
  );

  expect(stationMarkers()).toEqual([]);
});

function stationAt(name: string, lon: number): ListedStation {
  return { name, stopId: name, at: { lat: 24.99, lon } };
}

function showStations(stations: ListedStation[]) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
    CHIP_PX.width,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    CHIP_PX.height,
  );
  const onopen = vi.fn();
  const view = showMap("dark", { kind: "none" }, { stations, onopen });
  const map = maps.at(-1);
  if (map) {
    map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z13;
    map.origin = { lon: 121.299, lat: 24.995 };
  }
  map?.fire("move");
  return { view, map, onopen };
}

function singleStops(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".stop:not(.merged)")].map(
    (c) => c.textContent?.trim() ?? "",
  );
}

function stopBubbles(container: HTMLElement): string[][] {
  return [...container.querySelectorAll(".tb-stopbubble.bubble")].map((b) =>
    [...b.querySelectorAll("button")].map((c) => c.textContent?.trim() ?? ""),
  );
}

test("Stops whose names would overlap merge into one dot and a bubble naming the nearest", async () => {
  const { view } = showStations([
    stationAt("中壢公車站", 121.3),
    stationAt("中壢火車站", 121.3002),
    stationAt("中原大學", 121.4),
  ]);
  await tick();

  expect(singleStops(view.container)).toEqual(["中原大學"]);
  expect(stopBubbles(view.container)).toEqual([["中壢火車站", "另 1 站"]]);
  expect(view.container.querySelectorAll(".tb-stopdot.is-merged").length).toBe(
    1,
  );
});

const CROWD = ["A", "B", "C", "D", "E", "F"].map((name, i) =>
  stationAt(name, 121.3 - i * 0.0001),
);

test("a bubble names the nearest Stop and counts the rest", async () => {
  const { view } = showStations(CROWD);
  await tick();

  expect(stopBubbles(view.container)).toEqual([["A", "另 5 站"]]);
});

test("tapping 另 N 站 zooms in on the bubble until its Stops separate", async () => {
  const { view, map } = showStations(CROWD);
  if (map) map.camera.zoom = 13;
  await tick();

  screen.getByRole("button", { name: "另 5 站" }).click();
  const zoom = Number(map?.getZoom());
  if (map) {
    map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z13 * 2 ** (zoom - 13);
    map.origin = { lon: 121.2995, lat: 24.995 };
  }
  map?.fire("move");
  await tick();

  expect(zoom).toBe(17);
  const [lon, lat] = [map?.getCenter()].flat();
  expect(lon).toBeCloseTo(121.29975);
  expect(lat).toBe(24.99);
  expect(stopBubbles(view.container)).toEqual([]);
  expect(singleStops(view.container)).toEqual(["A", "B", "C", "D", "E", "F"]);
});

test("Stops off the map merge into no bubble on it", async () => {
  const { view, map } = showStations([
    stationAt("桃園總站", 121.29),
    stationAt("桃客總站", 121.29),
  ]);
  if (map) map.origin = { lon: 121.3, lat: 24.995 };
  map?.fire("move");
  await tick();

  expect(stopBubbles(view.container)).toEqual([]);
});

function bothLayers(paint: Record<string, unknown>, fadeMs = 0) {
  const drawn = { ...paint, "raster-fade-duration": fadeMs };
  return { nlsc: drawn, "nlsc-detail": drawn };
}

function addStyle(css: string) {
  const style = document.createElement("style");
  style.textContent = css;
  document.head.append(style);
  onTestFinished(() => style.remove());
}

test.each([
  { motionFade: "160ms ease-out", fadeMs: 160 },
  { motionFade: ".16s ease-out", fadeMs: 160 },
  { motionFade: "0ms", fadeMs: 0 },
  { motionFade: "0s", fadeMs: 0 },
])(
  "--motion-fade: $motionFade fades both basemap layers in over $fadeMs ms",
  ({ motionFade, fadeMs }) => {
    addStyle(`:root { --motion-fade: ${motionFade}; }`);

    showMap("dark");

    expect(maps.at(-1)?.paint).toEqual(bothLayers(DARK, fadeMs));
  },
);

test("the basemap draws without a fade when --motion-fade is missing", () => {
  showMap("dark");

  expect(maps.at(-1)?.paint).toEqual(bothLayers(DARK, 0));
});

test("every new basemap tile fades in, not only those at the edge", () => {
  const tile = { setSelfFadeLogic: vi.fn() };
  showMap("dark");

  maps.at(-1)?.fire("sourcedataloading", { source: { type: "raster" }, tile });

  expect(tile.setSelfFadeLogic).toHaveBeenCalledOnce();
});

test("a tile of the app's own layers gets no fade", () => {
  const tile = { setSelfFadeLogic: vi.fn() };
  showMap("dark");

  maps.at(-1)?.fire("sourcedataloading", { source: { type: "geojson" }, tile });

  expect(tile.setSelfFadeLogic).not.toHaveBeenCalled();
});

test("a basemap source that starts loading without a tile is ignored", () => {
  showMap("dark");
  const loading = { source: { type: "raster" } };

  expect(() => maps.at(-1)?.fire("sourcedataloading", loading)).not.toThrow();
});

test("a Route's line, Stops and buses show before the first tiles have arrived", async () => {
  const { view, map } = showRoute({
    stops: stopsAt([121.35]),
    buses: [busAt("EAL-0565", 121.3)],
  });

  await tick();

  expect(map?.getLayer("route-line-selected")).toBeDefined();
  expect(map?.getLayer("route-stops")).toBeDefined();
  expect(namesShown(view.container)).toEqual(["站0"]);
  expect(chipsShown(view.container)).toEqual(["EAL-0565"]);
});

test("the dark theme draws the grey basemap inverted", () => {
  showMap("dark");

  expect(maps.at(-1)?.paint).toEqual(bothLayers(DARK));
});

test("the light theme draws the basemap plain grey", () => {
  showMap("light");

  expect(maps.at(-1)?.paint).toEqual(bothLayers(LIGHT));
});

test("the basemap follows a theme change while the map is open", async () => {
  addStyle(":root { --motion-fade: 160ms ease-out; }");
  const view = showMap("dark");
  maps.at(-1)?.loadStyle();

  await view.rerender({ theme: "light" });
  expect(maps.at(-1)?.paint).toEqual(bothLayers(LIGHT, 160));

  await view.rerender({ theme: "dark" });
  expect(maps.at(-1)?.paint).toEqual(bothLayers(DARK, 160));
});

test("both basemap layers ask the app's basemap protocol for tiles", () => {
  showMap("light");

  expect(maps.at(-1)?.tiles).toEqual({
    nlsc: ["basemap://localhost/EMAP6_OPENDATA/{z}/{x}/{y}"],
    "nlsc-detail": ["basemap://localhost/EMAP16/{z}/{x}/{y}"],
  });
});

test("the map cannot zoom in past z18, where it draws EMAP16's z19 tiles", () => {
  showMap("light");

  expect(maps.at(-1)?.maxZoom).toBe(18);
});

test("the detail basemap takes over from the open one at map zoom 14.5", () => {
  showMap("light");

  expect(maps.at(-1)?.drawnAt(14.49)).toEqual(["nlsc"]);
  expect(maps.at(-1)?.drawnAt(14.5)).toEqual(["nlsc-detail"]);
});

test("the open basemap loads no tiles under the detail one at zoom 16", () => {
  showMap("light");

  expect(maps.at(-1)?.drawnAt(16)).toEqual(["nlsc-detail"]);
});

test("the map's own layers take the theme's colours when it changes", async () => {
  addStyle(`
    :root { --accuracy: rgb(1, 1, 1); --brand: rgb(2, 2, 2); --on-brand: rgb(5, 5, 5); }
    :root[data-theme="light"] { --accuracy: rgb(3, 3, 3); --brand: rgb(4, 4, 4); --on-brand: rgb(6, 6, 6); }
  `);
  onTestFinished(() => {
    delete document.documentElement.dataset.theme;
  });
  document.documentElement.dataset.theme = "dark";
  const found: Rider = {
    kind: "found",
    at: { lat: 25, lon: 121 },
    accuracy: 9,
  };
  const view = showMap("dark", found);
  maps.at(-1)?.loadStyle();
  await tick();
  const layers = maps.at(-1)?.layers ?? {};
  expect(layers["accuracy"]?.["fill-color"]).toBe("rgb(1, 1, 1)");
  expect(layers["route-line-selected"]?.["line-color"]).toBe("rgb(2, 2, 2)");
  expect(layers["route-arrows"]?.["icon-color"]).toBe("rgb(5, 5, 5)");

  document.documentElement.dataset.theme = "light";
  await view.rerender({ theme: "light" });

  expect(layers["accuracy"]?.["fill-color"]).toBe("rgb(3, 3, 3)");
  expect(layers["route-line-selected"]?.["line-color"]).toBe("rgb(4, 4, 4)");
  expect(layers["route-arrows"]?.["icon-color"]).toBe("rgb(6, 6, 6)");
});

test("the selected Direction's line widens and carries arrows every 55 px, the other has none", async () => {
  showMap("dark");
  maps.at(-1)?.loadStyle();
  await tick();

  const layers = maps.at(-1)?.layers ?? {};
  expect(layers["route-arrows"]).toMatchObject({
    source: "route-lines",
    filter: ["get", "selected"],
    "symbol-placement": "line",
    "symbol-spacing": 55,
  });
  expect(layers["route-line-selected"]?.["line-width"]).toBe(9);
  expect(Object.keys(layers).filter((id) => id.startsWith("route-"))).toEqual([
    "route-line-other",
    "route-line-selected",
    "route-arrows",
    "route-stops",
  ]);
});

const SDF_EDGE = 192;

function insideAt(
  { data, width }: { data: Uint8ClampedArray; width: number },
  row: number,
): number[] {
  const columns = Array.from({ length: width }, (_, x) => x);
  return columns.filter(
    (x) => (data[(row * width + x) * 4 + 3] ?? 0) >= SDF_EDGE,
  );
}

function meanOf(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

test("the arrow is a tintable chevron that points along the line", async () => {
  showMap("dark");
  maps.at(-1)?.loadStyle();
  await tick();

  const name = maps.at(-1)?.layers["route-arrows"]?.["icon-image"];
  const image = maps.at(-1)?.images[String(name)];
  expect(image?.sdf).toBe(true);
  if (!image) return;
  const middle = image.width / 2;
  const tip = insideAt(image, middle);
  const arm = insideAt(image, middle / 2);
  expect(tip.length).toBeGreaterThan(0);
  expect(arm.length).toBeGreaterThan(0);
  expect(meanOf(tip)).toBeGreaterThan(middle);
  expect(meanOf(arm)).toBeLessThan(middle);
  expect(insideAt(image, 0)).toEqual([]);
});

const POLES_25_M_APART = [
  { id: "1340", letter: "A", position: { lat: 24.9893, lon: 121.3136 } },
  { id: "1341", letter: "B", position: { lat: 24.9895, lon: 121.3138 } },
].map((p) => ({ ...p, stopIds: [] }));

test("a frame over listed Stations leaves room right of the dots for their names", async () => {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(80);
  const overview: RouteMap = {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: [],
    bounds: [
      [121.3, 24.96],
      [121.3, 24.97],
    ],
    closer: [],
    whole: null,
    row: "favorites",
  };
  showMap("light", { kind: "none" }, { stations: NEAR, route: overview });
  await tick();

  expect(maps.at(-1)?.framedPadding).toMatchObject({
    left: 28,
    right: 28 + 87,
  });
});

test("an open multi-Pole Station frames its Poles up to z18", () => {
  showMap("dark", { kind: "none" }, { poles: POLES_25_M_APART });

  expect(maps.at(-1)?.framedMaxZoom).toBe(18);
});

test("a single-Pole Station frames up to z16", () => {
  showMap(
    "dark",
    { kind: "none" },
    {
      open: {
        kind: "station",
        station: { name: "東山里", position: { lat: 24.96, lon: 121.3 } },
      },
    },
  );

  expect(maps.at(-1)?.framedMaxZoom).toBe(16);
});

test("an open Station draws its Pole letters in one row after its name pill", async () => {
  const view = showMap(
    "dark",
    { kind: "none" },
    { poles: POLES_25_M_APART, open: STATION_OPEN },
  );

  await view.rerender({ selected: "1341" });

  const row = screen.getByRole("img", { name: "東山里" }).parentElement;
  const marks = [...(row?.children ?? [])];
  expect(marks.map((m) => [m.textContent?.trim(), m.ariaPressed])).toEqual([
    ["東山里", null],
    ["A", "false"],
    ["B", "true"],
  ]);
});

test("a poll with the same Poles keeps the letters and a focused letter", async () => {
  const props = $state(
    mapProps("dark", { kind: "none" }, { poles: [], open: STATION_OPEN }),
  );
  render(MapView, props);
  props.poles = POLES_25_M_APART.map((p) => ({ ...p }));
  await tick();
  const before = screen.getAllByRole("button", { name: /只看站牌柱/ });
  before[0]?.focus();

  props.poles = POLES_25_M_APART.map((p) => ({ ...p }));
  await tick();

  const after = screen.getAllByRole("button", { name: /只看站牌柱/ });
  expect(after.map((b, i) => b === before[i])).toEqual([true, true]);
  expect(document.activeElement).toBe(before[0]);
});

test("closing a Station puts the map back where the list was", async () => {
  const props = $state(mapProps("dark"));
  render(MapView, props);
  await tick();
  const panned = { center: [121.32, 24.98], zoom: 15 };
  maps.at(-1)?.jumpTo(panned);

  props.poles = POLES_25_M_APART;
  await tick();
  expect(maps.at(-1)?.camera).not.toEqual(panned);

  props.poles = [];
  await tick();
  expect(maps.at(-1)?.camera).toEqual(panned);
});

test("a Station opened while the sheet leaves no room keeps the map, also once it lowers", async () => {
  const props = $state(
    mapProps("light", { kind: "none" }, { coveredBottomPx: 764 }),
  );
  render(MapView, props);
  await tick();
  const before = maps.at(-1)?.camera;
  props.open = {
    kind: "station",
    station: { name: "復興中正路口", position: { lat: 24.96, lon: 121.3 } },
  };
  await tick();

  props.coveredBottomPx = 422;
  await tick();

  expect(maps.at(-1)?.camera).toEqual(before);
});

const CHIP_PX = { width: 80, height: 26 };
const PX_PER_DEGREE_AT_ZOOM = { z13: 100_000, z17: 1_000_000 };

function busAt(chip: string, lon: number): MapBus {
  const at = { lat: 24.99, lon };
  return { chip, old: false, at, anchor: "left", colour: null };
}

function showRoute(
  parts: Partial<RouteMap>,
  more: Partial<ComponentProps<typeof MapView>> = {},
) {
  vi.spyOn(HTMLElement.prototype, "offsetWidth", "get").mockReturnValue(
    CHIP_PX.width,
  );
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(
    CHIP_PX.height,
  );
  const route: RouteMap = {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: [],
    bounds: null,
    closer: [],
    whole: null,
    row: null,
    ...parts,
  };
  const props = $state(
    mapProps(
      "dark",
      { kind: "none" },
      { route, open: { kind: "route" }, ...more },
    ),
  );
  const view = render(MapView, props);
  const map = maps.at(-1);
  if (map) {
    map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z13;
    map.origin = { lon: 121.299, lat: 24.995 };
  }
  map?.loadStyle();
  return { view, map, props };
}

function chipsShown(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".chip:not(.merged)")].map(
    (c) => c.textContent?.trim() ?? "",
  );
}

function bubbles(container: HTMLElement): string[][] {
  return [...container.querySelectorAll(".bubble")].map((b) =>
    [...b.querySelectorAll(".tb-bus")].map((c) => c.textContent?.trim() ?? ""),
  );
}

test("buses whose chips would overlap merge into one icon and a bubble", async () => {
  const { view } = showRoute({
    buses: [
      busAt("EAL-0565", 121.3),
      busAt("698-U7", 121.3002),
      busAt("KKA-3519", 121.4),
    ],
  });
  await tick();

  expect(chipsShown(view.container)).toEqual(["KKA-3519"]);
  expect(bubbles(view.container)).toEqual([["EAL-0565", "698-U7"]]);
});

test("an accessible Vehicle's chip has its plate and no sign", async () => {
  const vehicle: Vehicle = {
    plate: "EAL-0565",
    position: { lat: 24.99, lon: 121.3 },
    gpsTime: "2026-12-10T08:40:03Z",
    positionAgeS: 0,
    afterStop: 0,
    speedKmh: 0,
    accessible: true,
  };
  const { view } = showRoute({
    buses: routeBuses({ vehicles: [vehicle], elapsedS: 0, bounds: null }),
  });
  await tick();

  expect(chipsShown(view.container)).toEqual(["EAL-0565"]);
  expect(screen.queryByRole("img", { name: "無障礙車" })).toBeNull();
});

test("a route's buses show plates from two zooms above the whole-route zoom, icons below", async () => {
  const whole: RouteMap["bounds"] = [
    [121.2, 24.9],
    [121.4, 25],
  ];
  const { view, map } = showRoute({
    whole,
    buses: [busAt("EAL-0565", 121.3), busAt("698-U7", 121.31)],
  });
  if (!map) throw new Error("no map");
  const fits = vi.fn(() => ({ zoom: 13 }));
  map.cameraForBounds = fits;
  const drawnAt = async (zoom: number) => {
    map.camera = { ...map.camera, zoom };
    map.fire("move");
    await tick();
    const icons = view.container.querySelectorAll(".tb-bus.icon");
    return {
      plates: chipsShown(view.container),
      bubbles: bubbles(view.container).length,
      icons: icons.length,
    };
  };

  expect(await drawnAt(14.9)).toEqual({ plates: [], bubbles: 0, icons: 2 });
  expect(await drawnAt(15)).toMatchObject({
    plates: ["EAL-0565", "698-U7"],
    icons: 0,
  });
  expect(fits).toHaveBeenCalledWith(whole, expect.anything());
});

test("a route's frame drops the farthest buses until their plates show", async () => {
  const wide: RouteMap["bounds"] = [
    [121.2, 24.9],
    [121.4, 25],
  ];
  const near: RouteMap["bounds"] = [
    [121.3, 24.9],
    [121.31, 24.91],
  ];
  const zoomFitting = new Map([
    [JSON.stringify(wide), 13],
    [JSON.stringify(near), 15.5],
  ]);
  const props = $state(mapProps("dark", { kind: "none" }));
  render(MapView, props);
  const map = maps.at(-1);
  if (!map) throw new Error("no map");
  Object.assign(map, {
    cameraForBounds: (box: unknown) => ({
      zoom: zoomFitting.get(JSON.stringify(box)) ?? 14,
    }),
  });
  map.loadStyle();

  props.open = { kind: "route" };
  props.route = {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: [],
    bounds: [
      [121.25, 24.9],
      [121.35, 24.95],
    ],
    closer: [near],
    whole: wide,
    row: null,
  };
  await tick();

  expect(map.camera.center).toEqual(near);
});

test("a route's frame keeps the Stop alone at the plate zoom when no buses fit", async () => {
  const stop: RouteMap["bounds"] = [
    [121.3, 24.9],
    [121.3, 24.9],
  ];
  const props = $state(mapProps("dark", { kind: "none" }));
  render(MapView, props);
  const map = maps.at(-1);
  if (!map) throw new Error("no map");
  Object.assign(map, {
    cameraForBounds: (box: unknown) => ({ zoom: box === stop ? 22 : 13 }),
  });
  map.loadStyle();

  props.open = { kind: "route" };
  props.route = {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: [],
    bounds: [
      [121.25, 24.85],
      [121.35, 24.95],
    ],
    closer: [stop],
    whole: [
      [121.2, 24.9],
      [121.4, 25],
    ],
    row: null,
  };
  await tick();

  expect(map.camera).toEqual({ center: stop, zoom: 15 });
});

test("buses off the map merge into no bubble on it", async () => {
  const { view, map } = showRoute({
    buses: [busAt("EAL-0565", 121.29), busAt("698-U7", 121.2902)],
  });
  if (map) map.origin = { lon: 121.3, lat: 24.995 };
  map?.fire("move");
  await tick();

  expect(bubbles(view.container)).toEqual([]);
});

test("zooming in splits merged buses back into their own chips", async () => {
  const { view, map } = showRoute({
    buses: [busAt("EAL-0565", 121.3), busAt("698-U7", 121.3002)],
  });
  await tick();
  if (map) map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z17;
  map?.fire("move");
  await tick();

  expect(chipsShown(view.container)).toEqual(["EAL-0565", "698-U7"]);
  expect(bubbles(view.container)).toEqual([]);
});

test("panning with buses on the map measures no chip", async () => {
  const { map } = showRoute({
    buses: [busAt("EAL-0565", 121.3), busAt("KKA-3519", 121.4)],
  });
  await tick();
  const width = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get");
  const height = vi.spyOn(HTMLElement.prototype, "offsetHeight", "get");
  const style = vi.spyOn(window, "getComputedStyle");
  onTestFinished(() => style.mockRestore());
  width.mockClear();
  height.mockClear();

  for (let i = 0; i < 3; i++) {
    map?.fire("move");
    await tick();
  }

  expect([width, height, style].map((s) => s.mock.calls.length)).toEqual([
    0, 0, 0,
  ]);
});

function positions(container: HTMLElement, selector: string) {
  return [...container.querySelectorAll<HTMLElement>(selector)].map(
    ({ style }) => ({ box: [style.left, style.top], moved: style.transform }),
  );
}

test("panning a route with buses moves its chips and Stop names without changing their layout", async () => {
  const { view, map } = showRoute({
    stops: stopsAt([121.35]),
    buses: [
      busAt("EAL-0565", 121.3),
      busAt("698-U7", 121.3002),
      busAt("KKA-3519", 121.4),
    ],
  });
  await tick();
  const before = positions(view.container, ".chip, .at, .name");
  const followed = positions(view.container, ".chip, .name");

  if (map) map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z13 + 1;
  map?.fire("move");
  await tick();

  expect(bubbles(view.container)).toEqual([["EAL-0565", "698-U7"]]);
  expect(
    positions(view.container, ".chip, .at, .name").map((p) => p.box),
  ).toEqual(before.map((p) => p.box));
  expect(
    positions(view.container, ".chip, .name").filter(
      (p, i) => p.moved === followed[i]?.moved,
    ),
  ).toEqual([]);
});

test("buses that arrive later merge when their chips overlap", async () => {
  const { view, props } = showRoute({ buses: [busAt("EAL-0565", 121.3)] });
  await tick();

  if (props.route) {
    props.route = {
      ...props.route,
      buses: [busAt("EAL-0565", 121.3), busAt("698-U7", 121.3002)],
    };
  }
  await tick();

  expect(bubbles(view.container)).toEqual([["EAL-0565", "698-U7"]]);
});

test("a map move between closing a route and the next frame does not throw", async () => {
  const props = $state(
    mapProps(
      "dark",
      { kind: "none" },
      {
        route: {
          lines: { type: "FeatureCollection", features: [] },
          stops: { type: "FeatureCollection", features: [] },
          buses: [busAt("EAL-0565", 121.3)],
          bounds: null,
          closer: [],
          whole: null,
          row: null,
        },
        open: { kind: "route" },
      },
    ),
  );
  const view = render(MapView, props);
  maps.at(-1)?.loadStyle();
  await tick();

  props.route = null;
  maps.at(-1)?.fire("move");
  await tick();

  expect(chipsShown(view.container)).toEqual([]);
});

test("showing buses raises no Svelte warning", async () => {
  const warn = vi.spyOn(console, "warn");
  onTestFinished(() => warn.mockRestore());
  showRoute({ buses: [busAt("EAL-0565", 121.3)] });
  await tick();

  expect(warn).not.toHaveBeenCalled();
});

function stopsAt(lons: number[]): RouteMap["stops"] {
  return {
    type: "FeatureCollection",
    features: lons.map((lon, i) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [lon, 24.99] },
      properties: { stopId: `s${i}`, name: `站${i}`, here: false },
    })),
  };
}

function namesShown(container: HTMLElement): string[] {
  return [...container.querySelectorAll(".name:not(.hidden)")].map(
    (n) => n.textContent?.trim() ?? "",
  );
}

test("each Stop of the route has its name beside its dot", async () => {
  const { view } = showRoute({ stops: stopsAt([121.3, 121.31]) });
  await tick();

  expect(namesShown(view.container)).toEqual(["站0", "站1"]);
});

test("names that would overlap hide, and zooming in shows them", async () => {
  const { view, map } = showRoute({
    stops: stopsAt([121.3, 121.3002, 121.31]),
  });
  await tick();

  expect(namesShown(view.container)).toEqual(["站1", "站2"]);

  if (map) map.pxPerDegree = PX_PER_DEGREE_AT_ZOOM.z17;
  map?.fire("move");
  await tick();

  expect(namesShown(view.container)).toEqual(["站0", "站1", "站2"]);
});

test("switching Direction swaps the names", async () => {
  const { view, props } = showRoute({ stops: stopsAt([121.3]) });
  await tick();

  props.route = {
    lines: { type: "FeatureCollection", features: [] },
    stops: {
      type: "FeatureCollection",
      features: [
        {
          type: "Feature",
          geometry: { type: "Point", coordinates: [121.4, 24.99] },
          properties: { stopId: "x", name: "桃園巨蛋", here: false },
        },
      ],
    },
    buses: [],
    bounds: null,
    closer: [],
    whole: null,
    row: null,
  };
  await tick();

  expect(namesShown(view.container)).toEqual(["桃園巨蛋"]);
});

test("a picked Stop centres the map at z16 or closer, its name shows above the buses", async () => {
  const { view, map, props } = showRoute({ stops: stopsAt([121.3, 121.3002]) });
  await tick();

  props.picked = { stopId: "s1", position: { lat: 24.99, lon: 121.3002 } };
  await tick();

  expect(map?.camera).toEqual({ center: [121.3002, 24.99], zoom: 16 });
  expect(namesShown(view.container)).toEqual(["站1"]);
  const above = view.container.querySelectorAll(".name.picked");
  expect([...above].map((n) => n.textContent?.trim())).toEqual(["站1"]);
});

test("picking the same Stop again after a pan centres it again", async () => {
  const { map, props } = showRoute({ stops: stopsAt([121.3]) });
  const at = { lat: 24.99, lon: 121.3 };
  props.picked = { stopId: "s0", position: at };
  await tick();
  map?.jumpTo({ center: [121.5, 25], zoom: 18 });

  props.picked = { stopId: "s0", position: at };
  await tick();

  expect(map?.camera).toEqual({ center: [121.3, 24.99], zoom: 18 });
});

test("a Stop picked while the sheet leaves no room keeps the map, also once it lowers", async () => {
  const { map, props } = showRoute(
    { stops: stopsAt([121.3]) },
    { coveredBottomPx: PHONE_HEIGHT_PX - 20 },
  );
  props.picked = { stopId: "s0", position: { lat: 24.99, lon: 121.3 } };
  await tick();

  props.coveredBottomPx = 452;
  await tick();

  expect(map?.camera.center).not.toEqual([121.3, 24.99]);
});

test("a route left unframed under a full phone sheet frames once the desktop layout gives it room", async () => {
  const bounds: RouteMap["bounds"] = [
    [121.2, 24.9],
    [121.3, 25],
  ];
  const { map, props } = showRoute(
    { bounds },
    { coveredBottomPx: PHONE_HEIGHT_PX - 20 },
  );
  await tick();
  const before = map?.camera;

  props.layout = "desktop";
  props.coveredBottomPx = 0;
  await tick();

  expect(before?.center).not.toEqual(bounds);
  expect(map?.camera.center).toEqual(bounds);
});

test("a frame made as a screen opens keeps clear of the sheet at that moment", async () => {
  const { map } = showRoute(
    {
      bounds: [
        [121.2, 24.9],
        [121.3, 25],
      ],
    },
    { coveredBottomPx: 422 },
  );
  await tick();

  expect(map?.framedPadding).toMatchObject({ bottom: 422 + 28 });
});

test("dragging the sheet leaves the camera, its padding and the marks untouched", async () => {
  const { view, map, props } = showRoute(
    {
      stops: stopsAt([121.3, 121.31]),
      buses: [busAt("EAL-0565", 121.25)],
      bounds: [
        [121.2, 24.9],
        [121.3, 25],
      ],
    },
    { coveredBottomPx: 422 },
  );
  await tick();
  if (!map) throw new Error("no map");
  const moves = [
    vi.spyOn(map, "setPadding"),
    vi.spyOn(map, "fitBounds"),
    vi.spyOn(map, "jumpTo"),
    vi.spyOn(map, "easeTo"),
  ];
  const marks = () =>
    [".map", ".buses", ".names"].map(
      (part) => view.container.querySelector(part)?.innerHTML,
    );
  const before = { camera: map.camera, marks: marks() };

  for (const px of [764, 168, 422]) {
    props.coveredBottomPx = px;
    await tick();
  }

  expect({ camera: map.camera, marks: marks() }).toEqual(before);
  expect(moves.map((m) => m.mock.calls.length)).toEqual([0, 0, 0, 0]);
});

test("a Direction switch after a picked Stop frames the new Direction", async () => {
  const go: RouteMap["bounds"] = [
    [121.3, 24.9],
    [121.4, 25],
  ];
  const back: RouteMap["bounds"] = [
    [121.2, 24.8],
    [121.3, 24.9],
  ];
  const { map, props } = showRoute({ stops: stopsAt([121.3]), bounds: go });
  props.picked = { stopId: "s0", position: { lat: 24.99, lon: 121.3 } };
  await tick();

  props.route = props.route && { ...props.route, bounds: back };
  await tick();

  expect(map?.camera.center).toEqual(back);
});

test("new buses on the same route keep its sources and padding", async () => {
  const bounds = (): RouteMap["bounds"] => [
    [121.2, 24.9],
    [121.3, 25],
  ];
  const { view, map, props } = showRoute({
    stops: stopsAt([121.3]),
    bounds: bounds(),
  });
  await tick();
  if (!map) throw new Error("no map");
  const setPadding = vi.spyOn(map, "setPadding");
  const setData = vi.fn();
  for (const source of Object.values(map.sources)) source.setData = setData;

  props.route = props.route && {
    ...props.route,
    bounds: bounds(),
    buses: [busAt("EAL-0565", 121.25)],
  };
  await tick();

  expect(chipsShown(view.container)).toEqual(["EAL-0565"]);
  expect({
    setPadding: setPadding.mock.calls.length,
    setData: setData.mock.calls.length,
  }).toEqual({ setPadding: 0, setData: 0 });
});

const STATION_OPEN = {
  kind: "station",
  station: { name: "東山里", position: { lat: 24.96, lon: 121.3 } },
} as const;
const FIX = { lat: 24.9885, lon: 121.3121 };

test("a location fix keeps a framed Station, closing it goes to the fix", async () => {
  const props = $state(mapProps("dark"));
  render(MapView, props);
  await tick();
  props.open = STATION_OPEN;
  await tick();
  const framed = maps.at(-1)?.camera;

  props.focus = FIX;
  await tick();
  expect(maps.at(-1)?.camera).toEqual(framed);

  props.open = { kind: "none" };
  await tick();
  expect(maps.at(-1)?.camera).toEqual({
    center: [FIX.lon, FIX.lat],
    zoom: 16,
  });
});

test("a location fix keeps a framed route", async () => {
  const bounds: RouteMap["bounds"] = [
    [121.2, 24.9],
    [121.3, 25],
  ];
  const { map, props } = showRoute({ bounds });
  await tick();

  props.focus = FIX;
  await tick();

  expect(map?.camera.center).toEqual(bounds);
});

test("a route opened from a Station keeps the Station framed until it answers", async () => {
  const props = $state(mapProps("dark"));
  render(MapView, props);
  await tick();
  props.open = STATION_OPEN;
  await tick();
  const framed = maps.at(-1)?.camera;

  props.open = { kind: "route" };
  await tick();

  expect(maps.at(-1)?.camera).toEqual(framed);
});

test("回到我的位置 leaves the frame for the rider's position", async () => {
  const { props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" }, rider: { kind: "found", at: FIX, accuracy: 10 } },
  );
  props.onlocate = async () => {
    props.focus = FIX;
  };
  await tick();

  screen.getByRole("button", { name: "回到我的位置" }).click();
  await tick();

  expect(maps.at(-1)?.camera).toEqual({
    center: [FIX.lon, FIX.lat],
    zoom: 16,
  });
});

const ROW_FRAME: RouteMap["bounds"] = [
  [121.2, 24.9],
  [121.3, 25],
];
const BUS_MOVED_FRAME: RouteMap["bounds"] = [
  [121.2, 24.9],
  [121.35, 25],
];
const RIDER_CAMERA = { center: [121.5, 25], zoom: 18 };
const ROW = "LHY30101 4856";
const OTHER_ROW = "LHY30102 4856";

function riderPans(map: InstanceType<typeof FakeMap> | undefined): void {
  map?.fire("movestart", { originalEvent: new MouseEvent("mousedown") });
  map?.jumpTo(RIDER_CAMERA);
}

test("an open row refits to its moved bus while the rider has not moved the Map", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  await tick();

  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera.center).toEqual(BUS_MOVED_FRAME);
});

test("after the rider pans, an open row keeps the Map where the rider left it", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  await tick();
  riderPans(map);

  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera).toEqual(RIDER_CAMERA);
});

test("a row opened after the rider panned frames its Stop and bus again", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  await tick();
  riderPans(map);

  props.route = props.route && {
    ...props.route,
    row: OTHER_ROW,
    bounds: BUS_MOVED_FRAME,
  };
  await tick();

  expect(map?.camera.center).toEqual(BUS_MOVED_FRAME);
});

test("a row closed after the rider panned and opened again frames it again", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  await tick();
  riderPans(map);
  const opened = props.route;

  props.route = null;
  await tick();
  props.route = opened && { ...opened, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera.center).toEqual(BUS_MOVED_FRAME);
});

test("after the rider pans, a check without the bus keeps the rider's camera", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  await tick();
  riderPans(map);

  props.route = props.route && { ...props.route, bounds: null };
  await tick();
  expect(map?.camera).toEqual(RIDER_CAMERA);

  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();
  expect(map?.camera).toEqual(RIDER_CAMERA);
});

test("after 回到我的位置, an open row's moved bus keeps the rider's position", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" } },
  );
  props.rider = { kind: "found", at: FIX, accuracy: 10 };
  props.onlocate = async () => {
    props.focus = FIX;
  };
  await tick();

  screen.getByRole("button", { name: "回到我的位置" }).click();
  await vi.waitFor(() =>
    expect(map?.camera).toEqual({ center: [FIX.lon, FIX.lat], zoom: 16 }),
  );
  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera).toEqual({ center: [FIX.lon, FIX.lat], zoom: 16 });
});

test("回到我的位置 without a fix still returns to the camera before the frame", async () => {
  const props = $state(
    mapProps(
      "dark",
      { kind: "found", at: FIX, accuracy: 10 },
      { onlocate: async () => {} },
    ),
  );
  render(MapView, props);
  await tick();
  const before = maps.at(-1)?.camera;
  props.route = {
    lines: { type: "FeatureCollection", features: [] },
    stops: { type: "FeatureCollection", features: [] },
    buses: [],
    bounds: ROW_FRAME,
    closer: [],
    whole: null,
    row: ROW,
  };
  await tick();

  screen.getByRole("button", { name: "回到我的位置" }).click();
  await tick();
  await tick();
  props.route = null;
  await tick();

  expect(maps.at(-1)?.camera).toEqual(before);
});

test("after the rider pans a route, a Direction switch frames the new Direction", async () => {
  const { map, props } = showRoute({ bounds: ROW_FRAME });
  await tick();
  riderPans(map);

  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera.center).toEqual(BUS_MOVED_FRAME);
});

test("after the rider zooms with 放大, an open row keeps the Map where the rider left it", async () => {
  const { map, props } = showRoute(
    { bounds: ROW_FRAME, row: ROW },
    { open: { kind: "none" }, layout: "desktop" },
  );
  await tick();
  screen.getByRole("button", { name: "放大" }).click();
  map?.jumpTo(RIDER_CAMERA);

  props.route = props.route && { ...props.route, bounds: BUS_MOVED_FRAME };
  await tick();

  expect(map?.camera).toEqual(RIDER_CAMERA);
});

test("back from a route, the Station's map is where the rider panned it", async () => {
  const station = { poles: POLES_25_M_APART, open: STATION_OPEN };
  const { map, props } = showRoute({}, station);
  const shape = props.route;
  props.route = null;
  await tick();
  riderPans(map);

  Object.assign(props, {
    poles: [],
    open: { kind: "route" },
    route: shape && { ...shape, bounds: ROW_FRAME },
  });
  await tick();
  expect(map?.camera.center).toEqual(ROW_FRAME);

  Object.assign(props, { ...station, route: null });
  await tick();
  expect(map?.camera).toEqual(RIDER_CAMERA);

  props.coveredBottomPx = 422;
  await tick();
  expect(map?.camera).toEqual(RIDER_CAMERA);
});

test("回到我的位置 hides while the sheet leaves it no room below the search field", async () => {
  const rider: Rider = { kind: "found", at: FIX, accuracy: 10 };
  const props = $state(mapProps("light", rider, { coveredBottomPx: 764 }));
  render(MapView, props);
  await tick();
  expect(screen.queryByRole("button", { name: "回到我的位置" })).toBeNull();

  props.coveredBottomPx = 422;
  await tick();
  expect(screen.getByRole("button", { name: "回到我的位置" })).toBeTruthy();
});

test("an open Station shows no 回到我的位置", async () => {
  const rider: Rider = { kind: "found", at: FIX, accuracy: 10 };
  const props = $state(mapProps("light", rider, { coveredBottomPx: 422 }));
  render(MapView, props);
  await tick();

  props.open = STATION_OPEN;
  await tick();

  expect(screen.queryByRole("button", { name: "回到我的位置" })).toBeNull();
});

test("回報問題 stacks above 回到我的位置 when both fit, else takes its place", async () => {
  const rider: Rider = { kind: "found", at: FIX, accuracy: 10 };
  const props = $state(
    mapProps("light", rider, { coveredBottomPx: 422, onreport: () => {} }),
  );
  render(MapView, props);
  await tick();
  const report = () => screen.queryByRole("button", { name: "回報問題" });
  expect(report()?.style.bottom).toBe(
    "calc(422px + var(--space-3) + 44px + var(--space-2))",
  );

  props.coveredBottomPx = 604;
  await tick();
  expect(screen.getByRole("button", { name: "回到我的位置" })).toBeTruthy();
  expect(report()).toBeNull();

  props.rider = { kind: "none" };
  await tick();
  expect(report()?.style.bottom).toBe("calc(604px + var(--space-3))");

  props.onreport = undefined;
  await tick();
  expect(report()).toBeNull();
});
