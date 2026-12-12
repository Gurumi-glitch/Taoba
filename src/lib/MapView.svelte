<script lang="ts" module>
  import { setWorkerUrl } from "maplibre-gl";
  import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

  import type { RouteStop, Station } from "./bindings/ipc";

  export type Layout = "phone" | "desktop";
  export type Theme = "light" | "dark";
  export type Opened =
    | { kind: "none" }
    | { kind: "station"; station: Pick<Station, "name" | "position"> | null }
    | { kind: "route" };
  export type PickedStop = Pick<RouteStop, "stopId" | "position">;

  setWorkerUrl(workerUrl);
</script>

<script lang="ts">
  import {
    GPUInitializationError,
    Map,
    Marker,
    type GeoJSONSource,
    type LngLatLike,
    type RasterLayerSpecification,
  } from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import type { Feature, FeatureCollection } from "geojson";
  import { tick, untrack } from "svelte";
  import type {
    ListedStation,
    Point,
    Pole,
    PoleId,
    StopId,
  } from "./bindings/ipc";
  import type { Rider } from "./location";
  import {
    MAP_MAX_ZOOM,
    NLSC_CREDIT,
    NLSC_DETAIL_LAYER_MIN_ZOOM,
    nlscDetailSource,
    nlscSource,
  } from "./basemap";
  import {
    boundsOf,
    colourRoute,
    showRoute,
    token,
    type RouteMap,
  } from "./routeMap";
  import MapBuses from "./MapBuses.svelte";
  import MapStations from "./MapStations.svelte";
  import MapStopNames from "./MapStopNames.svelte";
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
    starred = false,
    rider,
    onopen,
    onmove,
    onlocate,
    onsearch,
    route,
    open,
    picked,
  }: {
    layout: Layout;
    theme: Theme;
    coveredBottomPx: number;
    poles: Pole[];
    selected: PoleId | null;
    onpick: (pole: PoleId) => void;
    focus: Point;
    stations: ListedStation[];
    starred?: boolean;
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onmove: (centre: Point) => void;
    onlocate: () => Promise<void>;
    onsearch?: () => void;
    route: RouteMap | null;
    open: Opened;
    picked: PickedStop | null;
  } = $props();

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
  const BASEMAP_LAYERS = ["nlsc", "nlsc-detail"];
  const MAX_PIXEL_RATIO = 2;
  const NEARBY_RADIUS_ZOOM = 16;
  const DEFAULT_FRAME_ZOOM = 16;
  const POLE_SPREAD_ZOOM = 18;
  const ACCURACY_CIRCLE_POINTS = 64;
  const METRES_PER_DEGREE_LATITUDE = 111_320;
  const POLE_MARKER_PX = 28;
  const POLE_MARKER_GAP_PX = 20;
  const FRAME_PADDING_PX: Record<Layout, number> = {
    phone: POLE_MARKER_PX,
    desktop: 2 * (POLE_MARKER_PX + POLE_MARKER_GAP_PX),
  };
  const SEARCH_BOX_BOTTOM_PX: Record<Layout, number> = {
    phone: 64,
    desktop: 0,
  };
  const LOCATE_BUTTON_PX = 44;
  const LOCATE_GAP_PX = 12;

  let container: HTMLDivElement;
  let map: Map | undefined = $state();
  let loaded = $state(false);
  let failed = $state(false);
  let padded: { top: number; bottom: number } | null = null;
  type Camera = { center: LngLatLike; zoom: number };
  let framed: { key: string; coveredBottomPx: number | null } | null = null;
  let beforeFrame: Camera | null = null;
  let leftFrames: { key: string; camera: Camera }[] = [];
  let riderMovedRow: string | null = null;
  let locating = false;
  let movedTo: {
    stop: PickedStop;
    coveredBottomPx: number;
    frame: string;
  } | null = null;

  $effect(() => {
    try {
      const start = untrack(() => focus);
      const paint = {
        ...BASEMAP_PAINT[untrack(() => theme)],
        "raster-fade-duration": 0,
      };
      const created = new Map({
        container,
        pixelRatio: Math.min(devicePixelRatio, MAX_PIXEL_RATIO),
        center: [start.lon, start.lat],
        zoom: NEARBY_RADIUS_ZOOM,
        maxZoom: MAP_MAX_ZOOM,
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            nlsc: nlscSource(),
            "nlsc-detail": nlscDetailSource(),
          },
          layers: [
            {
              id: "nlsc",
              type: "raster",
              source: "nlsc",
              maxzoom: NLSC_DETAIL_LAYER_MIN_ZOOM,
              paint,
            },
            {
              id: "nlsc-detail",
              type: "raster",
              source: "nlsc-detail",
              minzoom: NLSC_DETAIL_LAYER_MIN_ZOOM,
              paint,
            },
          ],
        },
      });
      created.on("load", () => (loaded = true));
      created.on("movestart", ({ originalEvent }) => {
        if (originalEvent && framesRow) riderMovedRow = route?.row ?? null;
      });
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
    for (const layer of BASEMAP_LAYERS) {
      map.setPaintProperty(layer, min, paint[min]);
      map.setPaintProperty(layer, max, paint[max]);
    }
    colourRoute(map);
    if (map.getLayer("accuracy")) {
      map.setPaintProperty("accuracy", "fill-color", token(map, "--accuracy"));
    }
  });

  const routeLines = $derived(route?.lines);
  const routeStops = $derived(route?.stops);

  $effect(() => {
    if (map && loaded) {
      showRoute(map, { lines: routeLines, stops: routeStops });
    }
  });

  const lettered = $derived(poles.filter((p) => p.letter));
  const framesPoles = $derived(!route?.bounds && lettered.length > 1);
  const frameBox = $derived.by((): RouteMap["bounds"] => {
    if (route?.bounds) return route.bounds;
    if (lettered.length > 0) return boundsOf(lettered.map((p) => p.position));
    if (open.kind === "station" && open.station) {
      return boundsOf([open.station.position]);
    }
    return null;
  });
  const frameKey = $derived(JSON.stringify(frameBox));
  const framesRow = $derived(open.kind !== "route" && !!route?.bounds);

  $effect(() => {
    if (riderMovedRow !== route?.row) riderMovedRow = null;
    if (!map || !hasRoomForMark()) return;
    const top = SEARCH_BOX_BOTTOM_PX[layout];
    if (padded?.top !== top || padded.bottom !== coveredBottomPx) {
      padded = { top, bottom: coveredBottomPx };
      map.setPadding({ top, right: 0, bottom: coveredBottomPx, left: 0 });
    }
    if (riderMovedRow) return;
    if (!frameBox) {
      if (open.kind === "route") return;
      if (beforeFrame) map.jumpTo(beforeFrame);
      beforeFrame = null;
      framed = null;
      leftFrames = [];
      return;
    }
    if (framed?.key === frameKey) {
      const pinned = framed.coveredBottomPx === null;
      if (pinned || framed.coveredBottomPx === coveredBottomPx) return;
    } else if (returnToLeftFrame(map)) {
      return;
    }
    const options = {
      padding: FRAME_PADDING_PX[layout],
      maxZoom: framesPoles ? POLE_SPREAD_ZOOM : DEFAULT_FRAME_ZOOM,
      animate: false,
    };
    if (!map.cameraForBounds(frameBox, options)) return;
    beforeFrame ??= cameraOf(map);
    if (framed && framed.key !== frameKey) {
      leftFrames.push({ key: framed.key, camera: cameraOf(map) });
    }
    framed = { key: frameKey, coveredBottomPx };
    map.fitBounds(frameBox, options);
  });

  function cameraOf(at: Map): Camera {
    return { center: at.getCenter(), zoom: at.getZoom() };
  }

  function returnToLeftFrame(at: Map): boolean {
    const i = leftFrames.map((f) => f.key).lastIndexOf(frameKey);
    const left = leftFrames[i];
    if (!left) return false;
    leftFrames = leftFrames.slice(0, i);
    framed = { key: frameKey, coveredBottomPx: null };
    at.jumpTo(left.camera);
    return true;
  }

  $effect(() => {
    if (!map || !picked || !hasRoomForMark()) return;
    const same = movedTo?.stop === picked;
    if (same && movedTo?.frame !== frameKey) return;
    if (same && movedTo?.coveredBottomPx === coveredBottomPx) return;
    movedTo = { stop: picked, coveredBottomPx, frame: frameKey };
    const { lon, lat } = picked.position;
    map.jumpTo({
      center: [lon, lat],
      zoom: Math.max(map.getZoom(), DEFAULT_FRAME_ZOOM),
    });
  });

  $effect(() => {
    const camera = {
      center: [focus.lon, focus.lat] satisfies LngLatLike,
      zoom: NEARBY_RADIUS_ZOOM,
    };
    if (beforeFrame && !locating) {
      beforeFrame = camera;
      return;
    }
    map?.jumpTo(camera);
    if (!locating) return;
    beforeFrame = null;
    if (untrack(() => framesRow))
      riderMovedRow = untrack(() => route?.row) ?? null;
  });

  async function locateRider(): Promise<void> {
    locating = true;
    await onlocate();
    await tick();
    locating = false;
  }

  let innerHeight = $state(window.innerHeight);
  const locateFits = $derived(
    innerHeight - SEARCH_BOX_BOTTOM_PX[layout] - coveredBottomPx >=
      LOCATE_BUTTON_PX + LOCATE_GAP_PX,
  );

  function hasRoomForMark(): boolean {
    const top = SEARCH_BOX_BOTTOM_PX[layout];
    return container.clientHeight - top - coveredBottomPx >= POLE_MARKER_PX;
  }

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

  type Pinned = { at: Point; besideLetters?: boolean };

  function pin(node: HTMLElement, { at, besideLetters = false }: Pinned) {
    if (!map) return;
    const marker = new Marker({
      element: node,
      anchor: besideLetters ? "right" : "center",
      offset: [besideLetters ? -POLE_MARKER_PX : 0, 0],
    })
      .setLngLat([at.lon, at.lat])
      .addTo(map);
    return {
      update: (next: Pinned) => marker.setLngLat([next.at.lon, next.at.lat]),
      destroy: () => marker.remove(),
    };
  }

  let letterMarkers: Marker[] = [];
  let letterKey = "";

  function removeLetters(): void {
    letterMarkers.forEach((m) => m.remove());
    letterMarkers = [];
  }

  $effect(() => {
    const onMap = map;
    if (!onMap) return;
    const selectedLast = [
      ...lettered.filter((p) => p.id !== selected),
      ...lettered.filter((p) => p.id === selected),
    ];
    const key = JSON.stringify(
      selectedLast.map((p) => [p.id, p.letter, p.position, p.id === selected]),
    );
    if (key === letterKey) return;
    letterKey = key;
    removeLetters();
    letterMarkers = selectedLast.map((p) =>
      new Marker({ element: poleButton(p) })
        .setLngLat([p.position.lon, p.position.lat])
        .addTo(onMap),
    );
  });

  $effect(() => removeLetters);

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

<svelte:window bind:innerHeight />

<div class="map" bind:this={container}>
  {#if failed}
    <p class="fallback body">地圖無法顯示：這台裝置不支援 WebGL2</p>
  {/if}
  {#if map}
    {#if open.kind === "station" && open.station}
      <div
        class="tb-station station"
        role="img"
        aria-label={open.station.name}
        use:pin={{
          at: open.station.position,
          besideLetters: lettered.length > 0,
        }}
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
          <path
            d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
          ></path>
          <circle cx="12" cy="10" r="3"></circle>
        </svg>
        {open.station.name}
      </div>
    {/if}
    <MapStations
      {map}
      stations={open.kind === "none" ? stations : []}
      {focus}
      {starred}
      {onopen}
    />
    {#if rider.kind === "found"}
      <div
        class="tb-userdot"
        role="img"
        aria-label="你的位置"
        use:pin={{ at: rider.at }}
      ></div>
    {/if}
  {/if}
</div>
{#if map && loaded && route}
  <MapStopNames {map} stops={route.stops} picked={picked?.stopId ?? null} />
  <MapBuses {map} buses={route.buses} />
{/if}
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
      onclick={(e) => map?.zoomIn(undefined, { originalEvent: e })}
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
      onclick={(e) => map?.zoomOut(undefined, { originalEvent: e })}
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
  <span class="tb-attrib attrib at-corner">{NLSC_CREDIT}</span>
{:else}
  {#if rider.kind === "found" && locateFits}
    <button
      class="tb-mapbtn locate"
      type="button"
      aria-label="回到我的位置"
      style:bottom="calc({coveredBottomPx}px + var(--space-3))"
      onclick={locateRider}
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
    {NLSC_CREDIT}
  </span>
{/if}

<style>
  .map :global(.tb-polemark::before) {
    position: absolute;
    inset: calc((var(--target-min) - 100%) / -2);
    content: "";
  }
  .map {
    position: absolute;
    inset: 0;
    isolation: isolate;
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
    font-family: var(--font-sans);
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
    top: calc(
      env(safe-area-inset-top) + var(--space-2) + var(--search-box-height) +
        var(--space-2)
    );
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
