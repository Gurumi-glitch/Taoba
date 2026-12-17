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
  type StopTraits = {
    action: string;
    next: Stop;
    listScrollsFirst: boolean; // a long list scrolls up before the sheet lifts
  };
  const STOPS: Record<Stop, StopTraits> = {
    peek: { action: "拉高面板", next: "half", listScrollsFirst: false },
    half: { action: "展開面板", next: "full", listScrollsFirst: false },
    station: { action: "展開面板", next: "full", listScrollsFirst: true },
    full: { action: "收起面板", next: "peek", listScrollsFirst: true },
  };
  const ORDER: Stop[] = ["peek", "half", "station", "full"];

  type Drag = {
    pointerId: number;
    startY: number;
    dy: number;
    upToList: boolean; // upward movement scrolls the list, not the sheet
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
  let listPx = $state(0);
  let rowsPx = $state(0);
  let swiped = false;

  const listTakesSwipeUp = $derived(
    STOPS[stop].listScrollsFirst && rowsPx > listPx,
  );
  const listTouch = $derived.by(() => {
    if (!listAtTop) return "pan-x pan-y";
    return listTakesSwipeUp ? "pan-x pan-down" : "pan-x";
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

  function begin(e: Press, upToList: boolean): void {
    drag = { pointerId: e.pointerId, startY: e.clientY, dy: 0, upToList };
  }

  function beginInList(e: Press): void {
    if (e.currentTarget.scrollTop !== 0) return;
    begin(e, listTakesSwipeUp);
  }

  function follow(e: Press): void {
    if (e.pointerId !== drag?.pointerId) return;
    const moved = e.clientY - drag.startY;
    const dy = drag.upToList ? Math.max(0, moved) : moved;
    drag.dy = Math.min(px[stop] - px.peek, Math.max(px[stop] - px.full, dy));
    if (swiped || Math.abs(dy) < SWIPE_MIN_PX) return;
    swiped = true;
    e.currentTarget.setPointerCapture(e.pointerId);
  }

  function release(e: PointerEvent): void {
    if (e.pointerId !== drag?.pointerId) return;
    stop = snapAfter(drag.dy);
    drag = null;
  }

  function cancel(e: PointerEvent): void {
    if (e.pointerId === drag?.pointerId) drag = null;
  }

  function swallowSwipeClick(e: MouseEvent): void {
    const fromPointer = e.detail > 0;
    if (!swiped || !fromPointer) return;
    swiped = false;
    e.stopPropagation();
    e.preventDefault();
  }
</script>

<svelte:window onpointerup={release} onpointercancel={cancel} />

<div
  class="tb-sheet sheet"
  role="presentation"
  class:is-dragging={drag !== null}
  style:--sheet-at={at}
  style:--drag-dy={`${drag?.dy ?? 0}px`}
  onpointerdowncapture={() => (swiped = false)}
  onpointermove={follow}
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
    <div
      class="tb-dragzone"
      role="presentation"
      onpointerdown={(e) => begin(e, false)}
    >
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
      bind:offsetHeight={listPx}
      style:touch-action={listTouch}
      onpointerdown={beginInList}
      onscroll={(e) => (listAtTop = e.currentTarget.scrollTop === 0)}
    >
      <div class="rows" bind:offsetHeight={rowsPx}>
        {@render children?.()}
      </div>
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
  .rows {
    display: flow-root;
  }
</style>
