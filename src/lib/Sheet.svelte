<script lang="ts" module>
  export type Stop = "peek" | "half" | "station" | "full";
</script>

<script lang="ts">
  import type { Snippet } from "svelte";

  let {
    label,
    stop = $bindable("half"),
    height = $bindable(0),
    scroller = $bindable(),
    head,
    children,
  }: {
    label: string;
    stop?: Stop;
    height?: number;
    scroller?: HTMLElement;
    head?: Snippet;
    children?: Snippet;
  } = $props();

  const SWIPE_MIN_PX = 16;
  const STOPS: Record<Stop, { action: string; next: Stop }> = {
    peek: { action: "拉高面板", next: "half" },
    half: { action: "展開面板", next: "full" },
    station: { action: "展開面板", next: "full" },
    full: { action: "收起面板", next: "peek" },
  };
  const ORDER: Stop[] = ["peek", "half", "station", "full"];

  type Drag = {
    pointerId: number;
    startY: number;
    dy: number;
    maxLift: number; // px the drag may raise the sheet
  };
  type Press = PointerEvent & { currentTarget: HTMLElement };

  const at = $derived(`var(--sheet-${stop})`);
  let px = $state<Record<Stop, number>>({
    peek: 0,
    half: 0,
    station: 0,
    full: 0,
  });
  let drag = $state<Drag | null>(null);
  const bodyHeight = $derived(drag ? `calc(${at} - var(--drag-dy))` : at);
  let listAtTop = $state(true);
  let swiped = false;

  const listScrollsUp = $derived(stop === "station" || stop === "full");
  const listTouch = $derived.by(() => {
    if (!listAtTop) return "pan-x pan-y";
    return listScrollsUp ? "pan-x pan-down" : "pan-x";
  });

  $effect.pre(() => {
    height = px[stop];
  });

  function nearest(stops: Stop[], visible: number): Stop {
    return stops.reduce((a, b) =>
      Math.abs(px[b] - visible) < Math.abs(px[a] - visible) ? b : a,
    );
  }

  function snapAfter(dy: number): Stop {
    if (Math.abs(dy) < SWIPE_MIN_PX) return stop;
    const from = px[stop];
    const ahead = ORDER.filter((s) => (dy < 0 ? px[s] > from : px[s] < from));
    return ahead.length === 0 ? stop : nearest(ahead, from - dy);
  }

  function begin(e: Press, maxLift: number): void {
    drag = { pointerId: e.pointerId, startY: e.clientY, dy: 0, maxLift };
  }

  function beginInZone(e: Press): void {
    begin(e, px.full - px[stop]);
  }

  function beginInList(e: Press): void {
    if (e.currentTarget.scrollTop !== 0) return;
    begin(e, listScrollsUp ? 0 : px.full - px[stop]);
  }

  function follow(e: Press): void {
    if (e.pointerId !== drag?.pointerId) return;
    const dy = e.clientY - drag.startY;
    drag.dy = Math.min(px[stop] - px.peek, Math.max(-drag.maxLift, dy));
    if (swiped || Math.abs(dy) < SWIPE_MIN_PX) return;
    swiped = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function release(e: PointerEvent): void {
    if (e.pointerId !== drag?.pointerId) return;
    stop = snapAfter(drag.dy);
    drag = null;
  }

  function swallowSwipeClick(e: MouseEvent): void {
    if (!swiped) return;
    swiped = false;
    e.stopPropagation();
    e.preventDefault();
  }
</script>

<div
  class="tb-sheet sheet"
  role="presentation"
  class:is-dragging={drag !== null}
  style:--sheet-at={at}
  style:--drag-dy={`${drag?.dy ?? 0}px`}
  onpointerdowncapture={() => (swiped = false)}
  onpointermove={follow}
  onpointerup={release}
  onpointercancel={() => (drag = null)}
  onclickcapture={swallowSwipeClick}
>
  {#each ORDER as s (s)}
    <div
      class="probe"
      style:height={`var(--sheet-${s})`}
      bind:offsetHeight={px[s]}
    ></div>
  {/each}
  <section class="body" aria-label={label} style:height={bodyHeight}>
    <div class="tb-dragzone" role="presentation" onpointerdown={beginInZone}>
      <button
        class="tb-grip"
        type="button"
        aria-label={STOPS[stop].action}
        onclick={() => (stop = STOPS[stop].next)}
      >
        <span class="tb-handle"></span>
      </button>
      {@render head?.()}
    </div>
    <div
      class="content"
      role="presentation"
      bind:this={scroller}
      style:touch-action={listTouch}
      onpointerdown={beginInList}
      onscroll={(e) => (listAtTop = e.currentTarget.scrollTop === 0)}
    >
      {@render children?.()}
    </div>
  </section>
</div>

<style>
  .sheet {
    position: absolute;
    inset: 0;
    transform: translateY(calc(100% - var(--sheet-at) + var(--drag-dy)));
  }
  .probe {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
  }
  .body {
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
</style>
