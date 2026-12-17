import type { LayerSpecification, MapOptions } from "maplibre-gl";

export const PHONE_HEIGHT_PX = 844;
export const PHONE_WIDTH_PX = 390;

export const maps: FakeMap[] = [];

export const fakeGpu = { missing: false };
let actual: typeof import("maplibre-gl") | undefined;

export class FakeMap {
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
    if (fakeGpu.missing && actual) {
      throw new actual.GPUInitializationError({}, null);
    }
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

  fitBounds(bounds: unknown, options: { maxZoom?: number; padding?: unknown }) {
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

export class FakeMarker {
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

export async function fakeMaplibre(original: <T>() => Promise<T>) {
  actual = await original<typeof import("maplibre-gl")>();
  return { ...actual, Map: FakeMap, Marker: FakeMarker };
}
