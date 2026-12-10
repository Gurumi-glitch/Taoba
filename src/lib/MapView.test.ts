import { render } from "@testing-library/svelte";
import type { MapOptions } from "maplibre-gl";
import { expect, test, vi } from "vitest";
import MapView, { type Theme } from "./MapView.svelte";

/**
 * Stands in for MapLibre's Map, which needs WebGL. Each one keeps the
 * basemap's paint as MapLibre would draw it and ignores the other calls.
 */
const { FakeMap, maps } = vi.hoisted(() => {
  const maps: InstanceType<typeof FakeMap>[] = [];

  class FakeMap {
    paint: Record<string, unknown> = {};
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

    setPaintProperty(layer: string, name: string, value: unknown) {
      if (layer === "nlsc") this.paint[name] = value;
    }
  }

  return { FakeMap, maps };
});

vi.mock("maplibre-gl", async (original) => ({
  ...(await original<typeof import("maplibre-gl")>()),
  Map: FakeMap,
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

function showMap(theme: Theme) {
  return render(MapView, {
    layout: "phone",
    theme,
    inset: 0,
    poles: [],
    selected: null,
    onpick: () => {},
    focus: { lat: 24.99, lon: 121.31 },
    stations: [],
    rider: { kind: "none" },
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
