<script lang="ts" module>
  import type { ListedRoute } from "./bindings/ipc";

  export function folded(text: string): string {
    return text.toUpperCase().replaceAll("臺", "台");
  }

  export function byNumber(a: ListedRoute, b: ListedRoute): number {
    return a.routeNo.localeCompare(b.routeNo, "zh-Hant", { numeric: true });
  }
</script>

<script lang="ts">
  import { isCommandError, routes, stations } from "./api";
  import type { ListedStation, StopId } from "./bindings/ipc";
  import {
    forgetAllSearches,
    forgetSearch,
    recentSearches,
    rememberSearch,
  } from "./recent";

  let {
    query,
    onroute,
    onstation,
    onrecent,
  }: {
    query: string;
    onroute: (route: ListedRoute) => void;
    onstation: (stopId: StopId) => void;
    onrecent: (text: string) => void;
  } = $props();

  const SHOWN_PER_SECTION = 50;
  const HINT = "路線號碼、路線名和站名都會比對；「台」和「臺」視為同一字。";

  type Marked = { before: string; match: string; after: string };

  let allRoutes = $state<ListedRoute[] | null>(null);
  let allStations = $state<ListedStation[] | null>(null);
  let error = $state<string | null>(null);
  let recent = $state(recentSearches());

  function failed(err: unknown): void {
    if (!isCommandError(err)) throw err;
    error = err.message;
  }

  $effect(() => {
    routes("tap").then((r) => (allRoutes = r), failed);
    stations().then((s) => (allStations = s), failed);
  });

  function marked(text: string, typed: string): Marked {
    const at = folded(text).indexOf(typed);
    if (at < 0) return { before: text, match: "", after: "" };
    const end = at + typed.length;
    return {
      before: text.slice(0, at),
      match: text.slice(at, end),
      after: text.slice(end),
    };
  }

  const shown = $derived(query.trim());
  const typed = $derived(folded(shown));

  const foundRoutes = $derived(
    (allRoutes ?? [])
      .filter(
        (r) =>
          folded(r.routeNo).startsWith(typed) || folded(r.name).includes(typed),
      )
      .sort(byNumber),
  );

  const foundStations = $derived(
    (allStations ?? [])
      .filter((s) => folded(s.name).includes(typed))
      .sort(
        (a, b) =>
          Number(!folded(a.name).startsWith(typed)) -
          Number(!folded(b.name).startsWith(typed)),
      ),
  );

  const shownRoutes = $derived(
    foundRoutes
      .slice(0, SHOWN_PER_SECTION)
      .map((route) => ({ route, name: marked(route.name, typed) })),
  );
  const shownStations = $derived(
    foundStations
      .slice(0, SHOWN_PER_SECTION)
      .map((station) => ({ station, name: marked(station.name, typed) })),
  );
  const hiddenCount = $derived(
    foundRoutes.length -
      shownRoutes.length +
      foundStations.length -
      shownStations.length,
  );
  const moreText = $derived(`還有 ${hiddenCount} 筆，請輸入更多字`);
  const noneText = $derived(`找不到「${shown}」`);

  const loaded = $derived(allRoutes !== null && allStations !== null);
  const empty = $derived(
    loaded && foundRoutes.length === 0 && foundStations.length === 0,
  );

  function pick(open: () => void): void {
    recent = rememberSearch(shown);
    open();
  }
</script>

{#snippet name({ before, match, after }: Marked)}
  <span class="body name">
    {before}{#if match}<b>{match}</b>{/if}{after}
  </span>
{/snippet}

{#snippet hint()}
  <p class="tb-hint message">{HINT}</p>
{/snippet}

{#if typed === ""}
  {#if recent.length > 0}
    <div class="tb-section recent-head">
      <span>最近搜尋</span>
      <button
        class="tb-btn is-text clear"
        type="button"
        onclick={() => (recent = forgetAllSearches())}
      >
        全部清除
      </button>
    </div>
    <ul class="list" aria-label="最近搜尋">
      {#each recent as text (text)}
        <li class="tb-row recent">
          <button class="again" type="button" onclick={() => onrecent(text)}>
            <svg
              class="icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"
              ></path>
              <path d="M3 3v5h5"></path>
              <path d="M12 7v5l4 2"></path>
            </svg>
            <span class="body name">{text}</span>
          </button>
          <button
            class="tb-iconbtn forget"
            type="button"
            aria-label="刪除 {text}"
            onclick={() => (recent = forgetSearch(text))}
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
              <path d="M18 6 6 18"></path>
              <path d="m6 6 12 12"></path>
            </svg>
          </button>
        </li>
      {/each}
    </ul>
  {:else}
    {@render hint()}
  {/if}
{:else if foundRoutes.length > 0 || foundStations.length > 0}
  <ul class="list" aria-label="搜尋結果">
    {#if foundRoutes.length > 0}
      <li class="tb-section">路線</li>
    {/if}
    {#each shownRoutes as { route, name: parts } (route.routeGroup)}
      <li>
        <button
          class="tb-row row"
          type="button"
          onclick={() => pick(() => onroute(route))}
        >
          <span class="tb-pill">{route.routeNo}</span>
          {@render name(parts)}
        </button>
      </li>
    {/each}
    {#if foundStations.length > 0}
      <li class="tb-section">站牌</li>
    {/if}
    {#each shownStations as { station, name: parts } (station.stopId)}
      <li>
        <button
          class="tb-row row station"
          type="button"
          onclick={() => pick(() => onstation(station.stopId))}
        >
          <svg
            class="icon"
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
          {@render name(parts)}
        </button>
      </li>
    {/each}
  </ul>
  {#if hiddenCount > 0}
    <p class="body-sm muted message">{moreText}</p>
  {/if}
  {@render hint()}
{:else if empty}
  <p class="body-sm muted message">{noneText}</p>
  {@render hint()}
{:else if error}
  <p class="body-sm muted message">{error}</p>
{:else if !loaded}
  <p class="body-sm muted message">…</p>
{/if}

<style>
  .list {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .row {
    width: 100%;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: center;
    border: 0;
    border-bottom: 1px solid var(--line);
    font: inherit;
    color: inherit;
    text-align: left;
  }
  .station {
    grid-template-columns: 24px minmax(0, 1fr);
  }
  .icon {
    width: 20px;
    height: 20px;
    color: var(--ink-muted);
  }
  .name {
    color: var(--ink);
  }
  .recent-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
  .clear {
    margin: calc(-1 * var(--space-3)) calc(-1 * var(--space-2))
      calc(-1 * var(--space-3)) 0;
  }
  .recent {
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
    padding-block: 0;
    padding-left: 0;
    cursor: default;
  }
  .again {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    column-gap: var(--space-3);
    align-items: center;
    min-height: var(--target-min);
    padding: var(--space-3) 0 var(--space-3) var(--space-4);
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .forget {
    margin-right: -10px;
  }
  .muted {
    color: var(--ink-muted);
  }
  .message {
    margin: 0;
    padding: var(--space-3) var(--space-4);
  }
</style>
