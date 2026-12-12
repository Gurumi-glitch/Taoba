<script lang="ts">
  import type { Map } from "maplibre-gl";
  import BusIcon from "./BusIcon.svelte";
  import {
    mergeChips,
    overlaps,
    showsPlates,
    type Box,
    type Bubble,
    type MapBus,
    type PlacedChip,
    type RouteMap,
  } from "./routeMap";

  let {
    map,
    buses,
    whole,
    padding,
  }: {
    map: Map;
    buses: MapBus[];
    whole: RouteMap["whole"];
    padding: number;
  } = $props();

  type Placed = PlacedChip & { bus: MapBus; at: number };

  const chips: HTMLElement[] = $state([]);
  let probe: HTMLElement;
  let placed = $state<Placed[]>([]);
  let bubbles = $state<Bubble<Placed>[]>([]);
  let plates = $state(true);

  type Size = { width: number; height: number };

  let sizes: Size[] = [];
  let spacing = { gap: 0, padding: 0 };

  function measure(): void {
    sizes = chips.map((c) => ({
      width: c?.offsetWidth ?? 0,
      height: c?.offsetHeight ?? 0,
    }));
    const style = getComputedStyle(probe);
    spacing = {
      gap: parseFloat(style.rowGap) || 0,
      padding: parseFloat(style.paddingTop) || 0,
    };
  }

  function place(bus: MapBus, at: number): Placed {
    const { x, y } = map.project([bus.at.lon, bus.at.lat]);
    const { width = 0, height = 0 } = sizes[at] ?? {};
    const left = bus.anchor === "left" ? x : x - width;
    const top = y - height / 2;
    const box = { left, top, right: left + width, bottom: top + height };
    return { bus, at, x, y, box };
  }

  function freeArea(): Box {
    const { top = 0, right = 0, bottom = 0, left = 0 } = map.getPadding();
    const { clientWidth, clientHeight } = map.getContainer();
    return {
      left,
      top,
      right: clientWidth - right,
      bottom: clientHeight - bottom,
    };
  }

  function zoomFitting(extent: RouteMap["whole"]): number | undefined {
    return extent ? map.cameraForBounds(extent, { padding })?.zoom : undefined;
  }

  function layout(shown: MapBus[], extent: RouteMap["whole"]): void {
    const area = freeArea();
    const chipsNow = shown.map(place);
    const inView = chipsNow.filter((c) => overlaps(c.box, area));
    placed = chipsNow;
    const wholeZoom = zoomFitting(extent);
    plates = showsPlates({ zoom: map.getZoom(), wholeZoom });
    bubbles = plates ? mergeChips({ chips: inView, area, spacing }) : [];
  }

  const inRouteOrder = $derived(
    bubbles.map((b) => ({
      ...b,
      chips: [...b.chips].sort((p, q) => p.at - q.at),
    })),
  );
  const hidden = $derived(
    new Set(bubbles.flatMap((b) => b.chips.map((p) => p.at))),
  );

  $effect(() => {
    const shown = buses;
    const extent = whole;
    const relayout = () => layout(shown, extent);
    const remeasure = () => {
      measure();
      relayout();
    };
    remeasure();
    map.on("move", relayout);
    map.on("resize", remeasure);
    return () => {
      map.off("move", relayout);
      map.off("resize", remeasure);
    };
  });
</script>

<div class="buses">
  <div class="tb-busbubble probe" bind:this={probe}></div>
  {#each buses as bus, i (i)}
    <span
      bind:this={chips[i]}
      class={["tb-bus chip", bus.colour]}
      class:is-old={bus.old}
      class:hang-right={bus.anchor === "right"}
      class:merged={hidden.has(i) || !plates}
      style:transform="translate({placed[i]?.x ?? 0}px, {placed[i]?.y ?? 0}px)"
    >
      <BusIcon />{bus.chip}
    </span>
  {/each}
  {#if !plates}
    {#each buses as bus, i (i)}
      <span
        class={["tb-bus is-merged at icon", bus.colour]}
        class:is-old={bus.old}
        style:transform="translate({placed[i]?.x ?? 0}px, {placed[i]?.y ??
          0}px)"
      >
        <BusIcon />
      </span>
    {/each}
  {/if}
  {#each inRouteOrder as bubble, i (i)}
    <div
      class="tb-busbubble bubble at"
      style:transform="translate({bubble.box.left}px, {bubble.box.top}px)"
      style:grid-template-rows="repeat({bubble.rows}, auto)"
    >
      {#each bubble.chips as { bus }, j (j)}
        <span class={["tb-bus", bus.colour]} class:is-old={bus.old}>
          <BusIcon />{bus.chip}
        </span>
      {/each}
    </div>
  {/each}
  {#each inRouteOrder as bubble, i (i)}
    <span
      class="tb-bus is-merged at"
      class:is-old={bubble.chips.every((p) => p.bus.old)}
      style:transform="translate({bubble.icon.left}px, {bubble.icon.top}px)"
    >
      <BusIcon />
    </span>
  {/each}
</div>

<style>
  .buses {
    position: absolute;
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .chip,
  .at,
  .probe {
    position: absolute;
    top: 0;
    left: 0;
  }
  .chip {
    translate: 0 -50%;
  }
  .icon {
    translate: -50% -50%;
  }
  .chip.hang-right {
    translate: -100% -50%;
  }
  .chip.merged,
  .probe {
    visibility: hidden;
  }
</style>
