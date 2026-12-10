<!--
  The NLSC basemap in grayscale, with a lettered marker per Pole of the open
  Station. Without WebGL2 it shows a message instead.
  `inset` is the height in px of the sheet covering the map's bottom edge.
-->
<script lang="ts" module>
  import { setWorkerUrl } from "maplibre-gl";
  import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";

  export type Layout = "phone" | "desktop";

  /* MapLibre builds its worker URL at run time, which Vite cannot see. */
  setWorkerUrl(workerUrl);
</script>

<script lang="ts">
  import {
    GPUInitializationError,
    LngLatBounds,
    Map,
    Marker,
  } from "maplibre-gl";
  import "maplibre-gl/dist/maplibre-gl.css";
  import type { Pole, PoleId } from "./bindings/ipc";

  let {
    layout,
    inset,
    poles,
    selected,
    onpick,
  }: {
    layout: Layout;
    inset: number;
    /** The open Station's Poles; only lettered ones get a marker. */
    poles: Pole[];
    selected: PoleId | null;
    onpick: (pole: PoleId) => void;
  } = $props();

  const NLSC_TILES =
    "https://wmts.nlsc.gov.tw/wmts/EMAP6_OPENDATA/default/GoogleMapsCompatible/{z}/{y}/{x}";
  /* 復興中正路口(桃園火車站), from samples/stopArrivals_spot_13209.json */
  const TAOYUAN_STATION: [number, number] = [121.313636, 24.990577];
  /* Room around the Pole markers when the map fits them: 28px marker + gap. */
  const MARKER_ROOM = 48;

  let container: HTMLDivElement;
  let map: Map | undefined = $state();
  let failed = $state(false);

  $effect(() => {
    try {
      map = new Map({
        container,
        center: TAOYUAN_STATION,
        zoom: 15,
        attributionControl: false,
        style: {
          version: 8,
          sources: {
            nlsc: {
              type: "raster",
              tiles: [NLSC_TILES],
              tileSize: 256,
              maxzoom: 15,
            },
          },
          layers: [
            {
              id: "nlsc",
              type: "raster",
              source: "nlsc",
              /* Grey, and inverted for the dark theme (min above max). */
              paint: {
                "raster-saturation": -1,
                "raster-brightness-min": 0.85,
                "raster-brightness-max": 0.1,
              },
            },
          ],
        },
      });
    } catch (e) {
      if (!(e instanceof GPUInitializationError)) throw e;
      failed = true;
    }
    return () => map?.remove();
  });

  $effect(() => {
    map?.setPadding({ top: 0, right: 0, bottom: inset, left: 0 });
  });

  const lettered = $derived(poles.filter((p) => p.letter));
  /* Changes only when another Station opens, not on every refresh. */
  const poleKey = $derived(lettered.map((p) => p.id).join(" "));

  $effect(() => {
    if (!map || !poleKey) return;
    const bounds = new LngLatBounds();
    for (const p of lettered) bounds.extend([p.position.lon, p.position.lat]);
    map.fitBounds(bounds, { padding: MARKER_ROOM, animate: false });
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
</div>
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
  <span class="tb-attrib attrib" style:bottom="{inset}px">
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
  .fallback {
    margin: 0;
    padding: var(--space-4);
    color: var(--ink-muted);
  }
</style>
