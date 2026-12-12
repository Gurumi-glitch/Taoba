<script lang="ts">
  import type { Route, RouteId } from "./bindings/ipc";
  import { directionOf, type RouteTarget } from "./RouteView.svelte";

  let {
    route,
    target,
    onselect,
    onback,
  }: {
    route: Route | null;
    target: RouteTarget;
    onselect: (id: RouteId) => void;
    onback?: () => void;
  } = $props();

  const direction = $derived(route && directionOf(route, target.routeId));
  const caption = $derived(
    route && direction
      ? `${route.name} · ${direction.stops.length} 站 · 路上 ${direction.vehicles.length} 輛`
      : "",
  );
</script>

<div class="tb-viewhead" class:no-back={!onback}>
  {#if onback}
    <button
      class="tb-iconbtn"
      type="button"
      aria-label="回到{target.backTo}"
      onclick={onback}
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
        <path d="m15 18-6-6 6-6"></path>
      </svg>
    </button>
  {/if}
  <span class="tb-pill is-selected">{target.routeNo}</span>
  {#if direction}
    <div class="text">
      <h1 class="title">往 {direction.destination}</h1>
      <div class="caption muted">{caption}</div>
    </div>
  {/if}
</div>
{#if route && direction}
  <div class="tb-tabs tabs" role="tablist">
    {#each route.directions as d (d.routeId)}
      <button
        class="tb-tab"
        class:is-active={d.routeId === direction.routeId}
        type="button"
        role="tab"
        aria-selected={d.routeId === direction.routeId}
        onclick={() => onselect(d.routeId)}
      >
        往 {d.destination}
      </button>
    {/each}
  </div>
{/if}

<style>
  .no-back {
    padding: var(--space-2) var(--space-4);
  }
  .text {
    flex: 1;
    min-width: 0;
    padding-left: var(--space-1);
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
  .tabs {
    padding-left: var(--space-2);
  }
</style>
