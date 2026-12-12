<script lang="ts" module>
  export type Stop = "peek" | "half" | "station" | "full";
</script>

<script lang="ts">
  import { untrack, type Snippet } from "svelte";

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

  type Drag = { pointerId: number; startY: number; dy: number };
  type Press = PointerEvent & { currentTarget: HTMLElement };

  const at = $derived(`var(--sheet-${stop})`);
  let px = $state<Record<Stop, number>>({
    peek: 0,
    half: 0,
    station: 0,
    full: 0,
  });
  let drag = $state<Drag | null>(null);
  let listAtTop = $state(true);
  let surface: HTMLElement;
  let section: HTMLElement;
  let swiped = false;
  let resting = stop;
  let sliding = false;

  const listTouch = $derived.by(() => {
    if (!listAtTop) return "pan-x pan-y";
    return stop === "full" ? "pan-x pan-down" : "pan-x";
  });

  function isMotionless(): boolean {
    return parseFloat(getComputedStyle(surface).transitionDuration) === 0;
  }

  $effect.pre(() => {
    const next = stop;
    untrack(() => {
      if (next === resting) return;
      sliding = px[next] !== px[resting] && !isMotionless();
      resting = next;
    });
  });

  function settle(e: TransitionEvent): void {
    if (e.target !== surface || e.propertyName !== "transform") return;
    sliding = false;
    height = section.offsetHeight;
  }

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

  function begin(e: Press): void {
    drag = { pointerId: e.pointerId, startY: e.clientY, dy: 0 };
  }

  function beginInList(e: Press): void {
    if (e.currentTarget.scrollTop === 0) begin(e);
  }

  function follow(e: Press): void {
    if (e.pointerId !== drag?.pointerId) return;
    const dy = e.clientY - drag.startY;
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
  bind:this={surface}
  onpointerdowncapture={() => (swiped = false)}
  onpointermove={follow}
  onpointerup={release}
  onpointercancel={() => (drag = null)}
  onclickcapture={swallowSwipeClick}
  ontransitionend={settle}
  ontransitioncancel={settle}
>
  {#each ORDER as s (s)}
    <div
      class="probe"
      style:height={`var(--sheet-${s})`}
      bind:offsetHeight={px[s]}
    ></div>
  {/each}
  <section
    class="tb-bottom-safe body"
    aria-label={label}
    style:height={at}
    bind:this={section}
    bind:offsetHeight={
      null,
      (h) => {
        if (!sliding && typeof h === "number") height = h;
      }
    }
  >
    <div class="tb-dragzone" role="presentation" onpointerdown={begin}>
      <button
        class="grip"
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
  .grip {
    display: block;
    width: 100%;
    min-height: var(--target-min);
    padding: 0;
    border: 0;
    background: none;
    cursor: inherit;
  }
  .grip .tb-handle {
    display: block;
  }
  .content {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
  }
</style>
