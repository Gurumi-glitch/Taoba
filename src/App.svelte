<script lang="ts">
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import About from "./lib/About.svelte";
  import { isCommandError, nearby, stations } from "./lib/api";
  import type {
    FailureKind,
    ListedStation,
    Nearby,
    Point,
    PoleId,
    Station,
    StopId,
  } from "./lib/bindings/ipc";
  import {
    fallbackCentre,
    locate,
    metresBetween,
    rememberCentre,
    type Ask,
    type Rider,
  } from "./lib/location";
  import MapView, { type Layout, type Theme } from "./lib/MapView.svelte";
  import NearbyList from "./lib/NearbyList.svelte";
  import { poll } from "./lib/poll";
  import RouteView, { type RouteTarget } from "./lib/RouteView.svelte";
  import type { RouteMap } from "./lib/routeMap";
  import SearchResults from "./lib/SearchResults.svelte";
  import Sheet from "./lib/Sheet.svelte";
  import StationView from "./lib/StationView.svelte";

  /* The desktop board's panel and map flex bases: 400px + 560px. */
  const DESKTOP_MIN_WIDTH = 960;
  /* How often the next buses of the 附近 list refresh. */
  const NEARBY_REFRESH_MS = 60_000;
  /* A pan farther than this, in metres, offers 搜尋這個區域. */
  const SEARCH_AREA_M = 300;
  /* The first radius the nearby command searches. */
  const NEARBY_M = 300;

  let innerWidth = $state(window.innerWidth);
  let sheetHeight = $state(0);
  let station = $state<Station | null>(null);
  let pole = $state<PoleId | null>(null);
  let route = $state<RouteTarget | null>(null);
  let routeMap = $state<RouteMap | null>(null);
  /** The Backing vehicle of the Station row whose Evidence panel is open. */
  let stationBus = $state<RouteMap | null>(null);
  const layout: Layout = $derived(
    innerWidth >= DESKTOP_MIN_WIDTH ? "desktop" : "phone",
  );
  /* Dark unless the OS asks for light. */
  const osLight = new MediaQuery("(prefers-color-scheme: light)");
  const theme: Theme = $derived(osLight.current ? "light" : "dark");

  $effect(() => {
    document.documentElement.dataset.theme = theme;
  });

  const start = fallbackCentre();
  let rider: Rider = $state({ kind: "none" });
  /** Where the 附近 list was searched. */
  let searched: Point = $state(start);
  let focus: Point = $state(start);
  let mapCentre: Point = $state(start);
  let found: Nearby | null = $state(null);
  let error: string | null = $state(null);
  let updatedAt = $state(0);
  let openStation: StopId | null = $state(null);
  /** Every Station kept on the device, for the map until 附近 answers. */
  let kept: ListedStation[] = $state([]);
  /** What the rider typed in the search box. */
  let query = $state("");
  const searching = $derived(query.trim() !== "");
  const backTo = $derived(searching ? "搜尋結果" : "附近");

  /** The location lookup the next refresh runs first, if any. */
  let pendingLocate: Ask | null = "ifNew";
  /** Bumped by each refresh, so an older answer is dropped. */
  let generation = 0;

  /**
   * Runs any pending location lookup, then searches around `searched`.
   * Resolves to the failure kind, or `null` on success.
   */
  async function refresh(): Promise<FailureKind | null> {
    const mine = ++generation;
    if (pendingLocate) {
      const ask = pendingLocate;
      pendingLocate = null;
      place(await locate(ask));
    }
    const at = untrack(() => searched);
    try {
      const result = await nearby(at);
      if (mine !== generation) return null;
      found = result;
      updatedAt = Date.now();
      error = null;
      return null;
    } catch (err) {
      if (!isCommandError(err)) throw err;
      if (mine === generation) error = err.message;
      return err.kind;
    }
  }

  /** Shows `next` on the map and searches around it when it is usable. */
  function place(next: Rider): void {
    rider = next;
    if (next.kind !== "found") return;
    searched = next.at;
    focus = next.at;
  }

  function locateAgain(): void {
    pendingLocate = "now";
    void refresh();
  }

  async function goToRider(): Promise<void> {
    rider = await locate("ifNew");
    if (rider.kind === "found") focus = rider.at;
  }

  function searchArea(): void {
    searched = mapCentre;
    void refresh();
  }

  /** Opens the Station view on `id`, dropping the last Station's Poles. */
  function openStationAt(id: StopId): void {
    openStation = id;
    station = null;
    pole = null;
    stationBus = null;
  }

  function closeStation(): void {
    openStation = null;
    station = null;
    pole = null;
    stationBus = null;
  }

  function closeRoute(): void {
    route = null;
    routeMap = null;
  }

  /** Shows the results for `typed` in place of any open route or Station. */
  function search(typed: string): void {
    query = typed;
    closeRoute();
    closeStation();
  }

  function onmove(centre: Point): void {
    mapCentre = centre;
    rememberCentre(centre);
  }

  $effect(() => {
    if (openStation !== null || searching) return;
    return poll(refresh, NEARBY_REFRESH_MS).stop;
  });

  $effect(() => {
    function onVisibilityChange(): void {
      if (document.visibilityState === "hidden") pendingLocate = "ifNew";
    }
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () =>
      document.removeEventListener("visibilitychange", onVisibilityChange);
  });

  $effect(() => {
    stations().then(
      (all) => (kept = all),
      () => {
        /* Nothing kept yet: the map waits for the nearby answer. */
      },
    );
  });

  const keptNearby = $derived(
    kept.filter((s) => metresBetween({ from: searched, to: s.at }) <= NEARBY_M),
  );

  const panned = $derived(
    openStation === null &&
      metresBetween({ from: searched, to: mapCentre }) > SEARCH_AREA_M,
  );
</script>

<svelte:window bind:innerWidth />

{#snippet searchBox()}
  <div class="tb-search" class:in-panel={layout === "desktop"}>
    <svg
      viewBox="0 0 24 24"
      width="22"
      height="22"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="11" cy="11" r="8"></circle><path d="m21 21-4.3-4.3"></path>
    </svg>
    <input
      type="search"
      aria-label="搜尋路線或站名"
      placeholder="搜尋路線或站名"
      value={query}
      oninput={(e) => search(e.currentTarget.value)}
    />
  </div>
{/snippet}

{#snippet content()}
  {#if route}
    <RouteView target={route} onback={closeRoute} bind:map={routeMap} />
  {:else if searching && openStation === null}
    <SearchResults
      {query}
      onroute={({ routeGroup, routeId, routeNo }) =>
        (route = { routeGroup, routeId, routeNo, backTo })}
      onstation={openStationAt}
    />
  {:else}
    {#if !searching && (layout === "desktop" || openStation === null)}
      <div class="tb-tabs" role="tablist">
        <button
          class="tb-tab is-active"
          type="button"
          role="tab"
          aria-selected="true"
          onclick={closeStation}
        >
          附近
        </button>
      </div>
    {/if}
    {#if openStation === null}
      <NearbyList
        {found}
        {error}
        {updatedAt}
        {rider}
        onopen={openStationAt}
        onlocate={locateAgain}
      />
      <About />
    {:else}
      <StationView
        stopId={openStation}
        onback={layout === "phone" || searching ? closeStation : undefined}
        {backTo}
        onroute={({ routeGroup, routeId, routeNo }, stationName) =>
          (route = { routeGroup, routeId, routeNo, backTo: stationName })}
        onshow={(at) => (focus = at)}
        bind:shown={station}
        bind:selected={pole}
        bind:bus={stationBus}
      />
    {/if}
  {/if}
{/snippet}

<main class="tb-app frame">
  {#if layout === "desktop"}
    <aside class="tb-panel panel" aria-label="站牌與路線">
      <div class="search-slot">{@render searchBox()}</div>
      {@render content()}
    </aside>
  {/if}
  <div class="mapbox">
    <MapView
      {layout}
      {theme}
      inset={layout === "phone" ? sheetHeight : 0}
      poles={route ? [] : (station?.poles ?? [])}
      selected={pole}
      onpick={(id) => (pole = pole === id ? null : id)}
      {focus}
      stations={found?.stations ?? keptNearby}
      {rider}
      onopen={openStationAt}
      {onmove}
      onlocate={goToRider}
      onsearch={panned ? searchArea : undefined}
      route={route ? routeMap : stationBus}
    />
  </div>
  {#if layout === "phone"}
    <div class="search-over-map">{@render searchBox()}</div>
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
  .search-slot {
    padding: var(--space-4);
  }
  .in-panel {
    box-shadow: none;
    border: 1px solid var(--line-strong);
  }
  .search-over-map {
    position: absolute;
    top: var(--space-4);
    left: var(--space-4);
    right: var(--space-4);
  }
</style>
