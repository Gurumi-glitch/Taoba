<script lang="ts">
  import type { Map } from "maplibre-gl";
  import type { StopId } from "./bindings/ipc";
  import {
    clearOfEarlier,
    HERE_DOT_ACROSS_PX,
    ROUTE_DOT_ACROSS_PX,
    type RouteMap,
  } from "./routeMap";

  let {
    map,
    stops,
    picked,
  }: { map: Map; stops: RouteMap["stops"]; picked: StopId | null } = $props();

  type Stop = RouteMap["stops"]["features"][number];
  type Placed = { x: number; y: number; shown: boolean };

  const names: HTMLElement[] = $state([]);
  let placed = $state<Placed[]>([]);

  function place(stop: Stop, i: number, gap: number) {
    const [lon = 0, lat = 0] = stop.geometry.coordinates;
    const { x: dot, y } = map.project([lon, lat]);
    const across = stop.properties.here
      ? HERE_DOT_ACROSS_PX
      : ROUTE_DOT_ACROSS_PX;
    const radius = across / 2;
    const x = dot + radius;
    const left = x + gap;
    const width = names[i]?.offsetWidth ?? 0;
    const half = (names[i]?.offsetHeight ?? 0) / 2;
    const box = { left, top: y - half, right: left + width, bottom: y + half };
    const ring = {
      left: dot - radius,
      top: y - radius,
      right: x,
      bottom: y + radius,
    };
    return { i, x, y, box, ring, stopId: stop.properties.stopId };
  }

  function layout(shown: Stop[], first: StopId | null): void {
    const gap = parseFloat(
      names[0] ? getComputedStyle(names[0]).marginLeft : "",
    );
    const all = shown.map((stop, i) => place(stop, i, gap || 0));
    const isFirst = (p: (typeof all)[number]) => Number(p.stopId === first);
    const order = [...all].sort((a, b) => isFirst(b) - isFirst(a));
    const kept = clearOfEarlier({
      boxes: order.map((p) => p.box),
      blocked: all.map((p) => p.ring),
    });
    const clear = new Set(order.filter((_, k) => kept[k]).map((p) => p.i));
    placed = all.map(({ i, x, y }) => ({ x, y, shown: clear.has(i) }));
  }

  $effect(() => {
    const shown = stops.features;
    const first = picked;
    const relayout = () => layout(shown, first);
    relayout();
    map.on("move", relayout);
    map.on("resize", relayout);
    return () => {
      map.off("move", relayout);
      map.off("resize", relayout);
    };
  });
</script>

<div class="names">
  {#each stops.features as stop, i (i)}
    <span
      bind:this={names[i]}
      class="caption name"
      class:hidden={!placed[i]?.shown}
      class:picked={stop.properties.stopId === picked}
      style:transform="translate({placed[i]?.x ?? 0}px, {placed[i]?.y ?? 0}px)"
    >
      {stop.properties.name}
    </span>
  {/each}
</div>

<style>
  .names {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .name {
    position: absolute;
    top: 0;
    left: 0;
    margin-left: var(--space-1);
    translate: 0 -50%;
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    white-space: nowrap;
  }
  .hidden {
    visibility: hidden;
  }
  .picked {
    z-index: 1;
  }
</style>
