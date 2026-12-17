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
    type FitBoundsOptions,
    type GeoJSONSource,
    type LngLatLike,
    type RasterLayerSpecification,
    type SourceSpecification,
    type Tile,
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
    plateZoomFor,
    showRoute,
    token,
    type Bounds,
    type RouteMap,
  } from "./routeMap";
  import MapBuses from "./MapBuses.svelte";
  import MapStations from "./MapStations.svelte";
  import MapStopNames from "./MapStopNames.svelte";
  import { MS_PER_SECOND, RADIANS_PER_DEGREE } from "./units";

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
    maylocate,
    onlocate,
    onsearch,
    onreport,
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
    maylocate?: (button: HTMLElement) => Promise<boolean>;
    onlocate?: () => Promise<void>;
    onsearch?: () => void;
    onreport?: () => void;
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
  const FADE_END_SET_ON_TILE_LOAD = 0;

  function motionFadeMs(node: Element): number {
    const fade = getComputedStyle(node).getPropertyValue("--motion-fade");
    const [, amount, unit] = /^\s*([\d.]+)(m?s)\b/.exec(fade) ?? [];
    return Number(amount ?? 0) * (unit === "s" ? MS_PER_SECOND : 1);
  }

  function fadeInNewTile(loading: {
    source: SourceSpecification;
    tile?: Tile;
  }): void {
    if (loading.source.type !== "raster") return;
    loading.tile?.setSelfFadeLogic(FADE_END_SET_ON_TILE_LOAD);
  }

  let container: HTMLDivElement;
  let map: Map | undefined = $state();
  let load = $state<"loading" | "ready" | "failed">("loading");
  type Camera = { center: LngLatLike; zoom: number; offset: [number, number] };
  let framed: string | null = null;
  let beforeFrame: Camera | null = null;
  let leftFrames: { key: string; camera: Camera }[] = [];
  let riderMovedRow: string | null = null;
  let locating = false;
  let movedTo: PickedStop | null = null;

  $effect(() => {
    try {
      const start = untrack(() => focus);
      const paint = {
        ...BASEMAP_PAINT[untrack(() => theme)],
        "raster-fade-duration": motionFadeMs(container),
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
      created.on("sourcedataloading", fadeInNewTile);
      created.on("style.load", () => (load = "ready"));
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
      load = "failed";
    }
    return () => map?.remove();
  });

  $effect(() => {
    if (!map || load !== "ready") return;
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
    if (map && load === "ready") {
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
  let nameReach = $state(0);
  const reach = $derived(open.kind === "none" ? nameReach : 0);
  const frameKey = $derived(JSON.stringify([frameBox, reach, layout]));
  const framesRow = $derived(open.kind !== "route" && !!route?.bounds);

  $effect(() => {
    map?.setPadding({
      top: SEARCH_BOX_BOTTOM_PX[layout],
      right: 0,
      bottom: 0,
      left: 0,
    });
  });

  $effect(() => {
    if (riderMovedRow !== route?.row) riderMovedRow = null;
    if (!map || riderMovedRow) return;
    if (!frameBox) {
      if (open.kind === "route") return;
      if (beforeFrame) moveTo(map, beforeFrame);
      beforeFrame = null;
      framed = null;
      leftFrames = [];
      return;
    }
    if (framed === frameKey || returnToLeftFrame(map)) return;
    frameOnce(map, frameBox);
  });

  function frameOnce(at: Map, box: Bounds): void {
    const left = framed;
    framed = frameKey;
    if (!hasRoomForMark()) return;
    const { chosen, options } = readableFrame({ at, box });
    if (!at.cameraForBounds(chosen, options)) return;
    beforeFrame ??= cameraOf(at);
    if (left) leftFrames.push({ key: left, camera: cameraOf(at) });
    at.fitBounds(chosen, options);
  }

  function frameOptions(at: Map): FitBoundsOptions {
    const frame = FRAME_PADDING_PX[layout];
    const bottom = frame + coveredNow();
    const right = frame + reach;
    const base = framesPoles ? POLE_SPREAD_ZOOM : DEFAULT_FRAME_ZOOM;
    return {
      padding: { top: frame, right, bottom, left: frame },
      maxZoom: Math.max(base, plateZoom(at)),
      animate: false,
    };
  }

  function plateZoom(at: Map): number {
    const whole = route?.whole;
    const padding = FRAME_PADDING_PX[layout];
    const fits = whole && at.cameraForBounds(whole, { padding });
    return plateZoomFor(fits ? fits.zoom : undefined);
  }

  function readableFrame({ at, box }: { at: Map; box: Bounds }): {
    chosen: Bounds;
    options: FitBoundsOptions;
  } {
    const options = frameOptions(at);
    const plates = plateZoom(at);
    const frames = [box, ...(route?.closer ?? [])];
    const readable = (f: Bounds) =>
      (at.cameraForBounds(f, options)?.zoom ?? 0) >= plates;
    const chosen = frames.find(readable) ?? frames.at(-1) ?? box;
    const stopAlone = chosen === route?.closer.at(-1);
    return {
      chosen,
      options: stopAlone ? { ...options, maxZoom: plates } : options,
    };
  }

  function coveredNow(): number {
    return untrack(() => coveredBottomPx);
  }

  function cameraOf(at: Map): Camera {
    return { center: at.getCenter(), zoom: at.getZoom(), offset: [0, 0] };
  }

  function aboveSheet(center: LngLatLike, zoom: number): Camera {
    return { center, zoom, offset: [0, -coveredNow() / 2] };
  }

  function moveTo(at: Map, camera: Camera): void {
    at.easeTo({ ...camera, duration: 0 });
  }

  function returnToLeftFrame(at: Map): boolean {
    const i = leftFrames.map((f) => f.key).lastIndexOf(frameKey);
    const left = leftFrames[i];
    if (!left) return false;
    leftFrames = leftFrames.slice(0, i);
    framed = frameKey;
    moveTo(at, left.camera);
    return true;
  }

  $effect(() => {
    if (!map || !picked || movedTo === picked) return;
    movedTo = picked;
    if (!hasRoomForMark()) return;
    const { lon, lat } = picked.position;
    const zoom = Math.max(map.getZoom(), DEFAULT_FRAME_ZOOM);
    moveTo(map, aboveSheet([lon, lat], zoom));
  });

  $effect(() => {
    const camera = aboveSheet([focus.lon, focus.lat], NEARBY_RADIUS_ZOOM);
    if (beforeFrame && !locating) {
      beforeFrame = camera;
      return;
    }
    if (map) moveTo(map, camera);
    if (!locating) return;
    beforeFrame = null;
    if (untrack(() => framesRow))
      riderMovedRow = untrack(() => route?.row) ?? null;
  });

  async function locateRider(
    locate: () => Promise<void>,
    button: HTMLElement,
  ): Promise<void> {
    if (maylocate && !(await maylocate(button))) return;
    locating = true;
    await locate();
    await tick();
    locating = false;
  }

  let innerHeight = $state(window.innerHeight);
  const freeMapPx = $derived(
    innerHeight - SEARCH_BOX_BOTTOM_PX[layout] - coveredBottomPx,
  );
  const locateShown = $derived(
    onlocate !== undefined &&
      freeMapPx >= LOCATE_BUTTON_PX + LOCATE_GAP_PX &&
      open.kind !== "station",
  );
  const reportFits = $derived(
    freeMapPx >= (locateShown ? 2 : 1) * (LOCATE_BUTTON_PX + LOCATE_GAP_PX),
  );
  const reportBottom = $derived(
    locateShown
      ? `calc(${coveredBottomPx}px + var(--space-3) + ${LOCATE_BUTTON_PX}px + var(--space-2))`
      : `calc(${coveredBottomPx}px + var(--space-3))`,
  );

  function hasRoomForMark(): boolean {
    const top = SEARCH_BOX_BOTTOM_PX[layout];
    return container.clientHeight - top - coveredNow() >= POLE_MARKER_PX;
  }

  $effect(() => {
    if (!map || load !== "ready") return;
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
</script>

<svelte:window bind:innerHeight />

{#snippet reportButton(report: () => void, bottom?: string)}
  <button
    class="tb-mapbtn report label"
    class:floating={bottom !== undefined}
    type="button"
    style:bottom
    onclick={report}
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
      <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"
      ></path>
      <path d="M12 7v2"></path>
      <path d="M12 13h.01"></path>
    </svg>
    回報問題
  </button>
{/snippet}

<div class="map" bind:this={container}>
  {#if load === "failed"}
    <p class="fallback body">地圖無法顯示：這台裝置不支援 WebGL2</p>
  {/if}
  {#if map}
    {#if open.kind === "station" && open.station}
      <div class="station-marks" use:pin={open.station.position}>
        <div
          class="tb-station station"
          role="img"
          aria-label={open.station.name}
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
          <span class="name">{open.station.name}</span>
        </div>
        {#each lettered as pole (pole.id)}
          <button
            class="tb-polemark"
            type="button"
            aria-label="只看站牌柱 {pole.letter} 的車"
            aria-pressed={pole.id === selected}
            onclick={() => onpick(pole.id)}
          >
            {pole.letter}
          </button>
        {/each}
      </div>
    {/if}
    <MapStations
      {map}
      stations={open.kind === "none" ? stations : []}
      {focus}
      {starred}
      {onopen}
      bind:reach={nameReach}
    />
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
{#if map && load === "ready" && route}
  <div class="marks">
    <MapStopNames {map} stops={route.stops} picked={picked?.stopId ?? null} />
    <MapBuses
      {map}
      buses={route.buses}
      whole={route.whole}
      padding={FRAME_PADDING_PX[layout]}
    />
  </div>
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
    {#if onreport}
      {@render reportButton(onreport)}
    {/if}
  </div>
  <span class="tb-attrib attrib at-corner">{NLSC_CREDIT}</span>
{:else}
  {#if onreport && reportFits}
    {@render reportButton(onreport, reportBottom)}
  {/if}
  {#if locateShown && onlocate}
    <button
      class="tb-mapbtn locate"
      type="button"
      aria-label="回到我的位置"
      style:bottom="calc({coveredBottomPx}px + var(--space-3))"
      onclick={(e) => locateRider(onlocate, e.currentTarget)}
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
    container-type: inline-size;
    background: var(--map-ground);
  }
  .marks {
    position: absolute;
    inset: 0;
    isolation: isolate;
    pointer-events: none;
  }
  .zoom {
    position: absolute;
    top: var(--space-4);
    right: var(--space-4);
    display: flex;
    flex-direction: column;
    align-items: flex-end;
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
  .station-marks {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    max-width: calc(100cqw - 2 * var(--space-4));
    font-family: var(--font-sans);
  }
  .station {
    min-width: 0;
    margin-right: var(--space-4);
  }
  .station svg,
  .tb-polemark {
    flex: none;
  }
  .station .name {
    overflow: hidden;
    text-overflow: ellipsis;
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
  .locate,
  .floating {
    position: absolute;
    right: var(--space-4);
  }
  .report {
    width: auto;
    gap: var(--space-1);
    padding: 0 var(--space-4) 0 var(--space-3);
    color: var(--brand);
  }
  .fallback {
    margin: 0;
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
