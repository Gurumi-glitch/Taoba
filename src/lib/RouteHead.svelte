<script lang="ts">
  import type { Route, RouteId } from "./bindings/ipc";
  import { directionOf, toward, type RouteTarget } from "./RouteView.svelte";
  import type { Layout } from "./MapView.svelte";
  import ViewHead from "./ViewHead.svelte";

  let {
    route,
    target,
    onselect,
    layout,
    onback,
  }: {
    route: Route | null;
    target: RouteTarget;
    onselect: (id: RouteId) => void;
    layout?: Layout;
    onback?: () => void;
  } = $props();

  const direction = $derived(route && directionOf(route, target.routeId));
  const caption = $derived(
    route && direction
      ? `${route.name} · ${direction.stops.length} 站 · 路上 ${direction.vehicles.length} 輛`
      : "",
  );
  const backLabel = $derived(`回到${target.backTo}`);
  const title = $derived(direction ? toward(direction.destination) : "");
  const tabs = $derived(
    route?.directions.map((d) => ({
      id: d.routeId,
      label: toward(d.destination),
    })) ?? [],
  );
</script>

<ViewHead {backLabel} {layout} {onback} {title} {caption}>
  {#snippet lead()}
    <span class="tb-pill is-selected">{target.routeNo}</span>
  {/snippet}
</ViewHead>
{#if route && direction}
  <div class="tb-tabs tabs" role="tablist">
    {#each tabs as tab (tab.id)}
      <button
        class="tb-tab"
        class:is-active={tab.id === direction.routeId}
        type="button"
        role="tab"
        aria-selected={tab.id === direction.routeId}
        onclick={() => onselect(tab.id)}
      >
        {tab.label}
      </button>
    {/each}
  </div>
{/if}

<style>
  .tabs {
    padding-left: var(--space-2);
  }
</style>
