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
    children,
  }: {
    label: string;
    stop?: Stop;
    height?: number;
    scroller?: HTMLElement;
    children?: Snippet;
  } = $props();

  const STOPS: Record<Stop, { css: string; action: string; next: Stop }> = {
    peek: { css: "var(--sheet-peek)", action: "拉高面板", next: "half" },
    half: { css: "var(--sheet-half)", action: "展開面板", next: "full" },
    station: { css: "var(--sheet-station)", action: "展開面板", next: "full" },
    full: { css: "var(--sheet-full)", action: "收起面板", next: "peek" },
  };

  const current = $derived(STOPS[stop]);
  let section: HTMLElement;
  let sliding = 0;

  function isOwnSlide(e: TransitionEvent): boolean {
    return e.target === section && e.propertyName === "height";
  }

  function settle(e: TransitionEvent): void {
    if (!isOwnSlide(e)) return;
    sliding -= 1;
    if (sliding === 0) height = section.offsetHeight;
  }
</script>

<section
  class="tb-sheet sheet"
  aria-label={label}
  style:height={current.css}
  bind:this={section}
  bind:offsetHeight={
    null,
    (h) => {
      if (sliding === 0 && typeof h === "number") height = h;
    }
  }
  ontransitionrun={(e) => {
    if (isOwnSlide(e)) sliding += 1;
  }}
  ontransitionend={settle}
  ontransitioncancel={settle}
>
  <button
    class="grip"
    type="button"
    aria-label={current.action}
    onclick={() => (stop = current.next)}
  >
    <span class="tb-handle"></span>
  </button>
  <div class="content" bind:this={scroller}>
    {@render children?.()}
  </div>
</section>

<style>
  .sheet {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    transition: height 200ms;
  }
  .grip {
    display: block;
    width: 100%;
    padding: 0;
    border: 0;
    background: none;
    cursor: pointer;
  }
  .grip .tb-handle {
    display: block;
  }
  .content {
    flex: 1;
    overflow-y: auto;
  }
</style>
