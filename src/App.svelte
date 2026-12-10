<script lang="ts">
  import About from "./lib/About.svelte";
  import StationView from "./lib/StationView.svelte";
  import MapView, { type Layout } from "./lib/MapView.svelte";
  import RouteView, { type RouteTarget } from "./lib/RouteView.svelte";
  import type { RouteMap } from "./lib/routeMap";
  import Sheet from "./lib/Sheet.svelte";

  // 復興中正路口(桃園火車站), until the map and search open Stations.
  const STATION_STOP_ID = "13209";

  /* The desktop board's panel and map flex bases: 400px + 560px. */
  const DESKTOP_MIN_WIDTH = 960;

  let innerWidth = $state(window.innerWidth);
  let sheetHeight = $state(0);
  let route = $state<RouteTarget | null>(null);
  let routeMap = $state<RouteMap | null>(null);

  function closeRoute(): void {
    route = null;
    routeMap = null;
  }
  const layout: Layout = $derived(
    innerWidth >= DESKTOP_MIN_WIDTH ? "desktop" : "phone",
  );
</script>

<svelte:window bind:innerWidth />

{#snippet content()}
  {#if route}
    <RouteView target={route} onback={closeRoute} bind:map={routeMap} />
  {:else}
    <StationView
      stopId={STATION_STOP_ID}
      onroute={({ routeGroup, routeId, routeNo }, stationName) =>
        (route = { routeGroup, routeId, routeNo, stationName })}
    />
    <About />
  {/if}
{/snippet}

<main class="tb-app frame">
  {#if layout === "desktop"}
    <aside class="tb-panel panel" aria-label="站牌與路線">
      {@render content()}
    </aside>
  {/if}
  <div class="mapbox">
    <MapView
      {layout}
      inset={layout === "phone" ? sheetHeight : 0}
      route={routeMap}
    />
  </div>
  {#if layout === "phone"}
    <Sheet
      label={route ? `路線 ${route.routeNo}` : "附近與最愛"}
      bind:height={sheetHeight}
    >
      {@render content()}
    </Sheet>
  {/if}
</main>

<style>
  .frame {
    position: relative;
    display: flex;
    height: 100vh;
    overflow: hidden;
  }
  .panel {
    position: relative;
    z-index: 1;
    flex: none;
    width: var(--panel-width);
    overflow-y: auto;
  }
  .mapbox {
    position: relative;
    flex: 1;
  }
</style>
