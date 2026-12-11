<script lang="ts">
  import type { Map } from "maplibre-gl";
  import type { StopId } from "./bindings/ipc";
  import {
    clearOfEarlier,
    STOP_DOT_ACROSS_PX,
    type RouteMap,
  } from "./routeMap";

  let {
    map,
    stops,
    first,
  }: { map: Map; stops: RouteMap["stops"]; first: StopId | null } = $props();

  type Placed = { x: number; y: number; shown: boolean };

  const names: HTMLElement[] = $state([]);
  let placed = $state<Placed[]>([]);

  type Stop = RouteMap["stops"]["features"][number];

  function place(stop: Stop, i: number, picked: StopId | null) {
    const [lon = 0, lat = 0] = stop.geometry.coordinates;
    const { x: dot, y } = map.project([lon, lat]);
    const x = dot + STOP_DOT_ACROSS_PX / 2;
    const width = names[i]?.offsetWidth ?? 0;
    const half = (names[i]?.offsetHeight ?? 0) / 2;
    const box = { left: x, top: y - half, right: x + width, bottom: y + half };
    return { i, x, y, box, picked: stop.properties.stopId === picked };
  }

  function layout(shown: Stop[], picked: StopId | null): void {
    const all = shown.map((stop, i) => place(stop, i, picked));
    const order = [...all].sort((a, b) => Number(b.picked) - Number(a.picked));
    const kept = clearOfEarlier(order.map((p) => p.box));
    const clear = new Set(order.filter((_, k) => kept[k]).map((p) => p.i));
    placed = all.map(({ i, x, y }) => ({ x, y, shown: clear.has(i) }));
  }

  $effect(() => {
    const shown = stops.features;
    const picked = first;
    const relayout = () => layout(shown, picked);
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
      style:left="{placed[i]?.x ?? 0}px"
      style:top="{placed[i]?.y ?? 0}px"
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
    translate: var(--space-1) -50%;
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--surface);
    color: var(--ink);
    white-space: nowrap;
  }
  .hidden {
    visibility: hidden;
  }
</style>
