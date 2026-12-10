<!--
  The routes whose number starts with `query` and the Stations whose name
  holds it, filtered on the device from the lists kept there.
-->
<script lang="ts">
  import { isCommandError, routes, stations } from "./api";
  import type { ListedRoute, ListedStation, StopId } from "./bindings/ipc";

  let {
    query,
    onroute,
    onstation,
  }: {
    query: string;
    onroute: (route: ListedRoute) => void;
    onstation: (stopId: StopId) => void;
  } = $props();

  let allRoutes = $state<ListedRoute[] | null>(null);
  let allStations = $state<ListedStation[] | null>(null);
  let error = $state<string | null>(null);

  function failed(err: unknown): void {
    if (!isCommandError(err)) throw err;
    error = err.message;
  }

  $effect(() => {
    routes().then((r) => (allRoutes = r), failed);
    stations().then((s) => (allStations = s), failed);
  });

  const typed = $derived(query.trim().toUpperCase());

  const foundRoutes = $derived(
    (allRoutes ?? [])
      .filter((r) => r.routeNo.toUpperCase().startsWith(typed))
      .sort((a, b) =>
        a.routeNo.localeCompare(b.routeNo, "zh-Hant", { numeric: true }),
      ),
  );

  /* Names that start with the query first, else the site's order. */
  const foundStations = $derived(
    (allStations ?? [])
      .filter((s) => s.name.toUpperCase().includes(typed))
      .sort(
        (a, b) =>
          Number(!a.name.toUpperCase().startsWith(typed)) -
          Number(!b.name.toUpperCase().startsWith(typed)),
      ),
  );

  const loaded = $derived(allRoutes !== null && allStations !== null);
  const empty = $derived(
    loaded && foundRoutes.length === 0 && foundStations.length === 0,
  );
</script>

{#if foundRoutes.length > 0 || foundStations.length > 0}
  <ul class="results" aria-label="搜尋結果">
    {#if foundRoutes.length > 0}
      <li class="tb-section">路線</li>
    {/if}
    {#each foundRoutes as route (route.routeGroup)}
      <li>
        <a
          class="tb-row row"
          href="#{route.routeGroup}"
          onclick={(e) => {
            e.preventDefault();
            onroute(route);
          }}
        >
          <span class="tb-pill">{route.routeNo}</span>
          <span class="body name">{route.name}</span>
        </a>
      </li>
    {/each}
    {#if foundStations.length > 0}
      <li class="tb-section">站牌</li>
    {/if}
    {#each foundStations as station (station.stopId)}
      <li>
        <a
          class="tb-row row"
          href="#{station.stopId}"
          onclick={(e) => {
            e.preventDefault();
            onstation(station.stopId);
          }}
        >
          <span class="body name">{station.name}</span>
        </a>
      </li>
    {/each}
  </ul>
{:else if empty}
  <p class="body-sm muted message">找不到「{query.trim()}」</p>
{:else if error}
  <p class="body-sm muted message">{error}</p>
{:else if !loaded}
  <p class="body-sm muted message">…</p>
{/if}

<style>
  .results {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    text-decoration: none;
    color: inherit;
  }
  .name {
    color: var(--ink);
    font-weight: 500;
  }
  .muted {
    color: var(--ink-muted);
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
