<!--
  The phone's bottom sheet over the map. Its handle cycles three heights.
  `height` reports the sheet's rendered height in px.
-->
<script lang="ts">
  import type { Snippet } from "svelte";

  type Stop = "peek" | "half" | "full";

  let {
    label,
    height = $bindable(0),
    children,
  }: { label: string; height?: number; children?: Snippet } = $props();

  const STOPS: Record<Stop, { css: string; action: string; next: Stop }> = {
    peek: { css: "var(--sheet-peek)", action: "拉高面板", next: "half" },
    half: { css: "var(--sheet-half)", action: "展開面板", next: "full" },
    full: { css: "var(--sheet-full)", action: "收起面板", next: "peek" },
  };

  let stop: Stop = $state("half");
  const current = $derived(STOPS[stop]);
</script>

<section
  class="tb-sheet sheet"
  aria-label={label}
  style:height={current.css}
  bind:offsetHeight={height}
>
  <button
    class="grip"
    type="button"
    aria-label={current.action}
    onclick={() => (stop = current.next)}
  >
    <span class="tb-handle"></span>
  </button>
  <div class="content">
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
