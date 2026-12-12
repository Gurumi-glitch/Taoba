<script lang="ts">
  import type { Map } from "maplibre-gl";
  import type { ListedStation, Point, StopId } from "./bindings/ipc";
  import {
    boundsOf,
    mergeChips,
    overlaps,
    separatingZoom,
    STOP_DOT_ACROSS_PX,
    type Box,
    type Bubble,
    type PlacedChip,
  } from "./routeMap";
  import { RADIANS_PER_DEGREE } from "./units";

  let {
    map,
    stations,
    starred,
    focus,
    onopen,
    reach = $bindable(0),
  }: {
    map: Map;
    stations: ListedStation[];
    starred: boolean;
    focus: Point;
    onopen: (stopId: StopId) => void;
    reach?: number;
  } = $props();

  type Placed = PlacedChip & { station: ListedStation; at: number; name: Box };
  type Size = { width: number; height: number };

  const LISTED_MAX = 1;

  const names: HTMLElement[] = $state([]);
  let probe: HTMLElement;
  let moreProbe: HTMLElement;
  let more: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  let placed = $state<Placed[]>([]);
  let bubbles = $state<Bubble<Placed>[]>([]);
  let sizes: Size[] = [];
  let spacing = { gap: 0, padding: 0 };
  let nameGap = 0;
  let markGap = 0;

  function nearestFirst(list: ListedStation[], from: Point): ListedStation[] {
    const across = Math.cos(from.lat * RADIANS_PER_DEGREE);
    const squared = ({ lat, lon }: Point) =>
      ((lon - from.lon) * across) ** 2 + (lat - from.lat) ** 2;
    return [...list].sort((a, b) => squared(a.at) - squared(b.at));
  }

  const shown = $derived(nearestFirst(stations, focus));

  function moreText(count: number): string {
    return `另 ${count} 站`;
  }

  const widestMore = $derived(moreText(shown.length));

  function measure(): void {
    sizes = names.map((n) => ({
      width: n?.offsetWidth ?? 0,
      height: n?.offsetHeight ?? 0,
    }));
    const style = getComputedStyle(probe);
    spacing = {
      gap: parseFloat(style.rowGap) || 0,
      padding: parseFloat(style.paddingTop) || 0,
    };
    more = {
      left: 0,
      top: 0,
      right: moreProbe.offsetWidth,
      bottom: moreProbe.offsetHeight,
    };
    markGap = parseFloat(style.getPropertyValue("--space-3")) || 0;
    const first = names[0]?.parentElement;
    nameGap = first ? parseFloat(getComputedStyle(first).columnGap) || 0 : 0;
    const widest = Math.max(0, ...sizes.map((size) => size.width));
    if (widest > 0) reach = STOP_DOT_ACROSS_PX / 2 + nameGap + widest;
  }

  function place(station: ListedStation, at: number): Placed {
    const { x, y } = map.project([station.at.lon, station.at.lat]);
    const radius = STOP_DOT_ACROSS_PX / 2;
    const { width = 0, height = 0 } = sizes[at] ?? {};
    const left = x + radius + nameGap;
    const top = y - height / 2;
    const name = { left, top, right: left + width, bottom: top + height };
    return { station, at, x, y, name, box: { ...name, left: x - radius } };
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

  function layout(list: ListedStation[]): void {
    const area = freeArea();
    const marks = list.map(place);
    const inView = marks.filter((m) => overlaps(m.box, area));
    placed = marks;
    bubbles = mergeChips({
      chips: inView,
      area,
      spacing,
      listed,
      oneRow: true,
      mark: { across: STOP_DOT_ACROSS_PX, gap: markGap },
    });
  }

  function byNearest(chips: Placed[]): Placed[] {
    return [...chips].sort((p, q) => p.at - q.at);
  }

  function listed(chips: Placed[]): Box[] {
    const boxes = byNearest(chips).map((c) => c.name);
    if (boxes.length <= LISTED_MAX) return boxes;
    return [...boxes.slice(0, LISTED_MAX), more];
  }

  const nearestInBubble = $derived(
    bubbles.map((b) => {
      const rest = b.chips.length - LISTED_MAX;
      return {
        ...b,
        named: byNearest(b.chips).slice(0, LISTED_MAX),
        more: rest > 0 ? moreText(rest) : null,
      };
    }),
  );
  const merged = $derived(
    new Set(bubbles.flatMap((b) => b.chips.map((p) => p.at))),
  );

  $effect(() => {
    const list = shown;
    const relayout = () => layout(list);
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

  function spread(chips: Placed[]): void {
    const bounds = boundsOf(chips.map((c) => c.station.at));
    if (!bounds) return;
    const [[west, south], [east, north]] = bounds;
    map.easeTo({
      center: [(west + east) / 2, (south + north) / 2],
      zoom: separatingZoom({
        chips,
        zoom: map.getZoom(),
        maxZoom: map.getMaxZoom(),
      }),
    });
  }

  function inside(node: HTMLElement, parent: HTMLElement) {
    parent.append(node);
    return { destroy: () => node.remove() };
  }
</script>

<div class="portal">
  <div class="stations" use:inside={map.getCanvasContainer()}>
    <div class="tb-stopbubble probe" bind:this={probe}>
      <span class="tb-stopname" bind:this={moreProbe}>{widestMore}</span>
    </div>
    {#each shown as station, i (i)}
      <button
        class="stop"
        class:merged={merged.has(i)}
        type="button"
        style:transform="translate({(placed[i]?.x ?? 0) -
          STOP_DOT_ACROSS_PX / 2}px, {placed[i]?.y ?? 0}px)"
        onclick={() => onopen(station.stopId)}
      >
        <span class="tb-stopdot" class:is-fav={starred}></span>
        <span class="tb-stopname" bind:this={names[i]}>{station.name}</span>
      </button>
    {/each}
    {#each nearestInBubble as bubble, i (i)}
      <div
        class="tb-stopbubble bubble at"
        style:transform="translate({bubble.box.left}px, {bubble.box.top}px)"
        style:max-width={bubble.cut
          ? `${bubble.box.right - bubble.box.left}px`
          : undefined}
      >
        {#each bubble.named as { station } (station.stopId)}
          <button
            class="tb-stopname hit named"
            type="button"
            onclick={() => onopen(station.stopId)}
          >
            <span class="cut">{station.name}</span>
          </button>
        {/each}
        {#if bubble.more}
          <button
            class="tb-stopname hit"
            type="button"
            onclick={() => spread(bubble.chips)}
          >
            {bubble.more}
          </button>
        {/if}
      </div>
      <span
        class="tb-stopdot is-merged at centred"
        style:transform="translate({(bubble.icon.left + bubble.icon.right) /
          2}px, {(bubble.icon.top + bubble.icon.bottom) / 2}px)"
      ></span>
    {/each}
  </div>
</div>

<style>
  .portal {
    display: contents;
  }
  .stations {
    position: absolute;
    z-index: 1;
    font-family: var(--font-sans);
    inset: 0;
    overflow: hidden;
    pointer-events: none;
  }
  .stop,
  .at,
  .probe {
    position: absolute;
    top: 0;
    left: 0;
  }
  .stop,
  .hit {
    pointer-events: auto;
    cursor: pointer;
  }
  .stop {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    translate: 0 -50%;
    padding: 0;
    border: 0;
    background: none;
    font-family: inherit;
  }
  .bubble {
    box-sizing: border-box;
  }
  .bubble .hit {
    position: relative;
    border: 0;
    font-family: inherit;
  }
  .bubble .named {
    min-width: 0;
  }
  .cut {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .stop::before,
  .hit::before {
    content: "";
    position: absolute;
    top: 50%;
    left: 50%;
    width: max(100%, var(--target-min));
    height: var(--target-min);
    translate: -50% -50%;
  }
  .centred {
    translate: -50% -50%;
  }
  .stop.merged,
  .probe {
    visibility: hidden;
  }
</style>
