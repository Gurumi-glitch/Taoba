import { render } from "@testing-library/svelte";
import type { LayerSpecification, MapOptions } from "maplibre-gl";
import { tick } from "svelte";
import { expect, onTestFinished, test, vi } from "vitest";
import type { Rider } from "./location";
import MapView, { type Theme } from "./MapView.svelte";

/**
 * Stands in for MapLibre's Map, which needs WebGL. Each one keeps the
 * basemap's paint, the sources added, and the paint and layout of each
 * layer added, as MapLibre would draw them, and ignores the other calls.
 */
const { FakeMap, FakeMarker, maps } = vi.hoisted(() => {
  const maps: InstanceType<typeof FakeMap>[] = [];

  class FakeMap {
    paint: Record<string, unknown> = {};
    layers: Record<string, Record<string, unknown>> = {};
    sources: Record<string, { setData: () => void }> = {};
    container: HTMLElement | undefined;
    onLoad: (() => void) | undefined;

    constructor({ style, container }: MapOptions) {
      const layer =
        typeof style === "object" && style.layers.find((l) => l.id === "nlsc");
      if (layer && "paint" in layer) this.paint = { ...layer.paint };
      if (container instanceof HTMLElement) this.container = container;
      maps.push(this);
      return new Proxy(this, {
        get: (target, key) =>
          key in target ? Reflect.get(target, key) : () => undefined,
      });
    }

    on(event: string, listener: () => void) {
      if (event === "load") this.onLoad = listener;
    }

    load() {
      this.onLoad?.();
    }

    getContainer() {
      return this.container;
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
      this.layers[layer.id] = { ...paint, ...layout };
    }

    getLayer(id: string) {
      return this.layers[id];
    }

    setPaintProperty(layer: string, name: string, value: unknown) {
      if (layer === "nlsc") this.paint[name] = value;
      else this.setLayoutProperty(layer, name, value);
    }

    setLayoutProperty(layer: string, name: string, value: unknown) {
      const found = this.layers[layer];
      if (found) found[name] = value;
    }
  }

  /** Stands in for MapLibre's Marker, which needs a drawn map to place. */
  class FakeMarker {
    setLngLat() {
      return this;
    }

    addTo() {
      return this;
    }

    remove() {}
  }

  return { FakeMap, FakeMarker, maps };
});

vi.mock("maplibre-gl", async (original) => ({
  ...(await original<typeof import("maplibre-gl")>()),
  Map: FakeMap,
  Marker: FakeMarker,
}));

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

function showMap(theme: Theme, rider: Rider = { kind: "none" }) {
  return render(MapView, {
    layout: "phone",
    theme,
    inset: 0,
    poles: [],
    selected: null,
    onpick: () => {},
    focus: { lat: 24.99, lon: 121.31 },
    stations: [],
    rider,
    onopen: () => {},
    onmove: () => {},
    onlocate: () => {},
    route: null,
  });
}

test("the dark theme draws the grey basemap inverted", () => {
  showMap("dark");

  expect(maps.at(-1)?.paint).toEqual(DARK);
});

test("the light theme draws the basemap plain grey", () => {
  showMap("light");

  expect(maps.at(-1)?.paint).toEqual(LIGHT);
});

test("the basemap follows a theme change while the map is open", async () => {
  const view = showMap("dark");
  maps.at(-1)?.load();

  await view.rerender({ theme: "light" });
  expect(maps.at(-1)?.paint).toEqual(LIGHT);

  await view.rerender({ theme: "dark" });
  expect(maps.at(-1)?.paint).toEqual(DARK);
});

test("the map's own layers take the theme's colours when it changes", async () => {
  const tokens = document.createElement("style");
  tokens.textContent = `
    :root { --accuracy: rgb(1, 1, 1); --brand: rgb(2, 2, 2); }
    :root[data-theme="light"] { --accuracy: rgb(3, 3, 3); --brand: rgb(4, 4, 4); }
  `;
  document.head.append(tokens);
  onTestFinished(() => {
    tokens.remove();
    delete document.documentElement.dataset.theme;
  });
  document.documentElement.dataset.theme = "dark";
  const found: Rider = {
    kind: "found",
    at: { lat: 25, lon: 121 },
    accuracy: 9,
  };
  const view = showMap("dark", found);
  maps.at(-1)?.load();
  await tick();
  const layers = maps.at(-1)?.layers ?? {};
  expect(layers["accuracy"]?.["fill-color"]).toBe("rgb(1, 1, 1)");
  expect(layers["route-line-selected"]?.["line-color"]).toBe("rgb(2, 2, 2)");

  document.documentElement.dataset.theme = "light";
  await view.rerender({ theme: "light" });

  expect(layers["accuracy"]?.["fill-color"]).toBe("rgb(3, 3, 3)");
  expect(layers["route-line-selected"]?.["line-color"]).toBe("rgb(4, 4, 4)");
  expect(JSON.stringify(layers["route-buses"]?.["icon-image"])).toContain(
    "light",
  );
});
