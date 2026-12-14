<script lang="ts">
  import type { DirectionKey, Route } from "./bindings/ipc";
  import { directionKey, directionOf, isSameDirection } from "./direction";
  import { toward, type RouteTarget } from "./RouteView.svelte";
  import type { Layout } from "./MapView.svelte";
  import Star from "./Star.svelte";
  import ViewHead from "./ViewHead.svelte";

  let {
    route,
    target,
    onselect,
    layout,
    onback,
    starred,
    onstar,
  }: {
    route: Route | null;
    target: RouteTarget;
    onselect: (key: DirectionKey) => void;
    layout?: Layout;
    onback?: () => void;
    starred: boolean;
    onstar: (shown: Route) => void;
  } = $props();

  const direction = $derived(route && directionOf(route, target));
  const caption = $derived(
    route && direction
      ? `${route.name} · ${direction.stops.length} 站 · 路上 ${direction.vehicles.length} 輛`
      : "",
  );
  function starShown(): void {
    if (route) onstar(route);
  }

  const backLabel = $derived(`回到${target.backTo}`);
  const title = $derived(direction ? toward(direction.destination) : "");
  const tabs = $derived(
    route?.directions.map((d) => ({
      key: { routeId: d.routeId, leg: d.leg },
      label: toward(d.destination),
    })) ?? [],
  );
</script>

<ViewHead {backLabel} {layout} {onback} {title} {caption}>
  {#snippet lead()}
    <span class="tb-pill is-selected">{target.routeNo}</span>
  {/snippet}
  {#snippet trail()}
    <Star
      routeNo={target.routeNo}
      {starred}
      disabled={route === null}
      onclick={starShown}
    />
  {/snippet}
</ViewHead>
{#if route && direction}
  <div class="tb-tabs tabs" role="tablist">
    {#each tabs as tab (directionKey(tab.key))}
      {@const active = isSameDirection(tab.key, direction)}
      <button
        class="tb-tab"
        class:is-active={active}
        type="button"
        role="tab"
        aria-selected={active}
        onclick={() => onselect(tab.key)}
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
