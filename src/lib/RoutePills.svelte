<script lang="ts">
  import { isCommandError, routes } from "./api";
  import type { Favorite, ListedRoute } from "./bindings/ipc";
  import { recentRoutes } from "./recent";
  import { byNumber, folded } from "./routeNumbers";
  import SkeletonRows from "./SkeletonRows.svelte";

  let {
    favorites,
    onroute,
  }: {
    favorites: Favorite[];
    onroute: (route: ListedRoute) => void;
  } = $props();

  const HINT = "還沒有在等的車：選一條路線，再選站牌。";

  const recent = recentRoutes();
  let allRoutes = $state<ListedRoute[] | null>(null);
  let error = $state<string | null>(null);
  let query = $state("");

  $effect(() => {
    routes("tap").then(
      (r) => (allRoutes = r),
      (err: unknown) => {
        if (!isCommandError(err)) throw err;
        error = err.message;
      },
    );
  });

  const typed = $derived(folded(query.trim()));
  const matching = $derived(
    (allRoutes ?? [])
      .filter((r) => folded(r.routeNo).startsWith(typed))
      .sort(byNumber),
  );
  const usual = $derived.by(() => {
    const groups = new Set([...recent, ...favorites.map((f) => f.routeGroup)]);
    return [...groups].flatMap((g) =>
      matching.filter((r) => r.routeGroup === g),
    );
  });
</script>

{#snippet section(title: string, list: ListedRoute[], grid: boolean)}
  {#if list.length > 0}
    <div class="tb-section">{title}</div>
    <div class="pills" class:grid role="group" aria-label={title}>
      {#each list as route (route.routeGroup)}
        <button class="tb-pill" type="button" onclick={() => onroute(route)}>
          {route.routeNo}
        </button>
      {/each}
    </div>
  {/if}
{/snippet}

<div class="start">
  <p class="body-sm muted">{HINT}</p>
  <div class="tb-search field">
    <svg
      viewBox="0 0 24 24"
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
      aria-label="路線號碼"
      placeholder="輸入路線號碼"
      enterkeyhint="search"
      bind:value={query}
    />
  </div>
</div>
{#if error}
  <p class="body-sm muted message">{error}</p>
{:else if !allRoutes}
  <SkeletonRows />
{/if}
{@render section("最近與最愛", usual, false)}
{@render section("全部路線", matching, true)}

<style>
  .start {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
  }
  .muted {
    margin: 0;
    color: var(--ink-muted);
  }
  .tb-search.field {
    box-shadow: none;
    background: var(--surface-sunken);
    border: 1px solid var(--line-strong);
  }
  .message {
    padding: var(--space-3) var(--space-4);
  }
  .pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
  }
  .pills.grid {
    padding-bottom: var(--space-6);
  }
  .pills .tb-pill {
    height: var(--target-min);
    min-width: 56px;
    border: 1px solid var(--line-strong);
    font-family: inherit;
    cursor: pointer;
  }
  .grid .tb-pill {
    min-width: round(down, calc((100% - 4 * var(--space-2)) / 5), 1px);
  }
</style>
