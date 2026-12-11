<script lang="ts" module>
  import { setWorkerUrl } from "maplibre-gl";
  import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

  export type Layout = "phone" | "desktop";
  export type Theme = "light" | "dark";

  setWorkerUrl(workerUrl);
</script>

<script lang="ts">
  import {
    GPUInitializationError,
    LngLatBounds,
    Map,
    Marker,
    type GeoJSONSource,
    type RasterLayerSpecification,
  } from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import type { Feature, FeatureCollection } from "geojson";
  import { untrack } from "svelte";
  import type {
    ListedStation,
    Point,
    Pole,
    PoleId,
    StopId,
  } from "./bindings/ipc";
  import type { Rider } from "./location";
  import { NLSC_SOURCE } from "./basemap";
  import { colourRoute, showRoute, token, type RouteMap } from "./routeMap";
  import { RADIANS_PER_DEGREE } from "./units";

  let {
    layout,
    theme,
    coveredBottomPx,
    poles,
    selected,
    onpick,
    focus,
    stations,
    rider,
    onopen,
    onmove,
    onlocate,
    onsearch,
    route,
  }: {
    layout: Layout;
    theme: Theme;
    coveredBottomPx: number;
    poles: Pole[];
    selected: PoleId | null;
    onpick: (pole: PoleId) => void;
    focus: Point;
    stations: ListedStation[];
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onmove: (centre: Point) => void;
    onlocate: () => void;
    onsearch?: () => void;
    route: RouteMap | null;
  } = $props();

  const ROUTE_FIT_PADDING_PX = 64;
  const BASEMAP_PAINT = {
    light: {
      "raster-saturation": -1,
      "raster-brightness-min": 0,
      "raster-brightness-max": 1,
    },
    dark: {
      "raster-saturation": -1,
      "raster-brightness-min": 0.85,
      "raster-brightness-max": 0.1,
    },
  } satisfies Record<Theme, RasterLayerSpecification["paint"]>;
  const NEARBY_RADIUS_ZOOM = 16;
  const ACCURACY_CIRCLE_POINTS = 64;
  const METRES_PER_DEGREE_LATITUDE = 111_320;
  const POLE_MARKER_PX = 28;
  const POLE_MARKER_GAP_PX = 20;
  const POLE_FIT_PADDING_PX = POLE_MARKER_PX + POLE_MARKER_GAP_PX;

  let container: HTMLDivElement;
  let map: Map | undefined = $state();
  let loaded = $state(false);
  let failed = $state(false);
  let fittedBoundsKey: string | null = null;

  $effect(() => {
    try {
      const start = untrack(() => focus);
      const created = new Map({
        container,
        center: [start.lon, start.lat],
        zoom: NEARBY_RADIUS_ZOOM,
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            nlsc: NLSC_SOURCE,
          },
          layers: [
            {
              id: "nlsc",
              type: "raster",
              source: "nlsc",
              paint: BASEMAP_PAINT[untrack(() => theme)],
            },
          ],
        },
      });
      created.on("load", () => (loaded = true));
      created.on("moveend", ({ target }) => {
        const { lat, lng } = target.getCenter();
        onmove({ lat, lon: lng });
      });
      map = created;
    } catch (e) {
      if (!(e instanceof GPUInitializationError)) throw e;
      failed = true;
    }
    return () => map?.remove();
  });

  $effect(() => {
    if (!map || !loaded) return;
    const paint = BASEMAP_PAINT[theme];
    const min = "raster-brightness-min";
    const max = "raster-brightness-max";
    map.setPaintProperty("nlsc", min, paint[min]);
    map.setPaintProperty("nlsc", max, paint[max]);
    colourRoute(map, theme);
    if (map.getLayer("accuracy")) {
      map.setPaintProperty("accuracy", "fill-color", token(map, "--accuracy"));
    }
  });

  $effect(() => {
    if (map && loaded) showRoute(map, route);
  });

  $effect(() => {
    const bounds = route?.bounds;
    const key = JSON.stringify(bounds ?? null);
    if (!map || !loaded || !bounds || key === fittedBoundsKey) return;
    fittedBoundsKey = key;
    map.fitBounds(bounds, { padding: ROUTE_FIT_PADDING_PX });
  });

  $effect(() => {
    map?.setPadding({ top: 0, right: 0, bottom: coveredBottomPx, left: 0 });
  });

  $effect(() => {
    map?.jumpTo({ center: [focus.lon, focus.lat], zoom: NEARBY_RADIUS_ZOOM });
  });

  $effect(() => {
    if (!map || !loaded) return;
    const fix = rider.kind === "found" ? rider : null;
    const data: FeatureCollection = {
      type: "FeatureCollection",
      features: fix ? [circle(fix.at, fix.accuracy)] : [],
    };
    const source = map.getSource<GeoJSONSource>("accuracy");
    if (source) {
      source.setData(data);
      return;
    }
    map.addSource("accuracy", { type: "geojson", data });
    map.addLayer({
      id: "accuracy",
      type: "fill",
      source: "accuracy",
      paint: { "fill-color": token(map, "--accuracy") },
    });
  });

  function circle(at: Point, radius: number): Feature {
    const dLat = radius / METRES_PER_DEGREE_LATITUDE;
    const dLon = dLat / Math.cos(at.lat * RADIANS_PER_DEGREE);
    const ring = Array.from({ length: ACCURACY_CIRCLE_POINTS + 1 }, (_, i) => {
      const a = (2 * Math.PI * i) / ACCURACY_CIRCLE_POINTS;
      return [at.lon + dLon * Math.cos(a), at.lat + dLat * Math.sin(a)];
    });
    return {
      type: "Feature",
      properties: {},
      geometry: { type: "Polygon", coordinates: [ring] },
    };
  }

  function pin(node: HTMLElement, at: Point) {
    if (!map) return;
    const marker = new Marker({ element: node })
      .setLngLat([at.lon, at.lat])
      .addTo(map);
    return {
      update: (next: Point) => marker.setLngLat([next.lon, next.lat]),
      destroy: () => marker.remove(),
    };
  }

  const lettered = $derived(poles.filter((p) => p.letter));
  const openStationPoleIds = $derived(lettered.map((p) => p.id).join(" "));

  $effect(() => {
    if (!map || !openStationPoleIds) return;
    const bounds = new LngLatBounds();
    for (const p of lettered) bounds.extend([p.position.lon, p.position.lat]);
    map.fitBounds(bounds, { padding: POLE_FIT_PADDING_PX, animate: false });
  });

  $effect(() => {
    const onMap = map;
    if (!onMap) return;
    const markers = lettered.map((p) =>
      new Marker({ element: poleButton(p) })
        .setLngLat([p.position.lon, p.position.lat])
        .addTo(onMap),
    );
    return () => markers.forEach((m) => m.remove());
  });

  function poleButton(pole: Pole): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "tb-polemark";
    button.textContent = pole.letter;
    button.ariaLabel = `只看站牌柱 ${pole.letter} 的車`;
    button.ariaPressed = String(pole.id === selected);
    button.addEventListener("click", () => onpick(pole.id));
    return button;
  }
</script>

<div class="map" bind:this={container}>
  {#if failed}
    <p class="fallback body">地圖無法顯示：這台裝置不支援 WebGL2</p>
  {/if}
  {#if map}
    {#each stations as station (station.stopId)}
      <button
        class="tb-stopdot station"
        type="button"
        aria-label={station.name}
        use:pin={station.at}
        onclick={() => onopen(station.stopId)}
      >
        <span class="caption name">{station.name}</span>
      </button>
    {/each}
    {#if rider.kind === "found"}
      <div
        class="tb-userdot"
        role="img"
        aria-label="你的位置"
        use:pin={rider.at}
      ></div>
    {/if}
  {/if}
</div>
{#if onsearch}
  <button
    class="tb-btn search-area"
    class:below-search={layout === "phone"}
    type="button"
    onclick={onsearch}
  >
    搜尋這個區域
  </button>
{/if}
{#if layout === "desktop"}
  <div class="zoom">
    <button
      class="tb-mapbtn"
      type="button"
      aria-label="放大"
      onclick={() => map?.zoomIn()}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14"></path><path d="M12 5v14"></path>
      </svg>
    </button>
    <button
      class="tb-mapbtn"
      type="button"
      aria-label="縮小"
      onclick={() => map?.zoomOut()}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14"></path>
      </svg>
    </button>
  </div>
  <span class="tb-attrib attrib at-corner">© 內政部國土測繪中心</span>
{:else}
  {#if rider.kind === "found"}
    <button
      class="tb-mapbtn locate"
      type="button"
      aria-label="回到我的位置"
      style:bottom="calc({coveredBottomPx}px + var(--space-3))"
      onclick={onlocate}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <line x1="2" x2="5" y1="12" y2="12"></line>
        <line x1="19" x2="22" y1="12" y2="12"></line>
        <line x1="12" x2="12" y1="2" y2="5"></line>
        <line x1="12" x2="12" y1="19" y2="22"></line>
        <circle cx="12" cy="12" r="7"></circle>
      </svg>
    </button>
  {/if}
  <span class="tb-attrib attrib" style:bottom="{coveredBottomPx}px">
    © 內政部國土測繪中心
  </span>
{/if}

<style>
  .map {
    position: absolute;
    inset: 0;
    background: var(--map-ground);
  }
  .zoom {
    position: absolute;
    top: var(--space-4);
    right: var(--space-4);
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
  }
  .attrib {
    position: absolute;
    left: 0;
  }
  .attrib.at-corner {
    left: auto;
    right: 0;
    bottom: 0;
  }
  .station {
    position: relative;
    padding: 0;
    cursor: pointer;
  }
  .name {
    position: absolute;
    top: 50%;
    left: calc(100% + var(--space-1));
    transform: translateY(-50%);
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    white-space: nowrap;
  }
  .search-area {
    position: absolute;
    top: var(--space-4);
    left: 50%;
    transform: translateX(-50%);
    box-shadow: var(--shadow-float);
  }
  .search-area.below-search {
    --search-box-height: 48px;
    top: calc(var(--space-4) + var(--search-box-height) + var(--space-2));
  }
  .locate {
    position: absolute;
    right: var(--space-4);
  }
  .fallback {
    margin: 0;
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
