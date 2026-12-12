<script lang="ts" module>
  export type Track = {
    dots: number;
    arrived: boolean;
    old: boolean;
    label: string;
  };
</script>

<script lang="ts">
  import BusIcon from "./BusIcon.svelte";

  let { track }: { track: Track } = $props();
</script>

{#snippet bus()}
  <span class="bus" class:arrived={track.arrived}><BusIcon /></span>
{/snippet}

<div
  class="track"
  class:arrived={track.arrived}
  class:old={track.old}
  role="img"
  aria-label={track.label}
>
  <span class="rail"></span>
  <span class="marks">
    {#if track.arrived}
      {#each { length: track.dots }, i (i)}
        <span class="tb-stopdot is-route passed"></span>
      {/each}
      {@render bus()}
    {:else}
      {@render bus()}
      {#each { length: track.dots - 1 }, i (i)}
        <span class="tb-stopdot is-route"></span>
      {/each}
      <span class="tb-stopdot is-here"></span>
    {/if}
  </span>
</div>

<style>
  .track {
    position: relative;
    height: var(--space-6);
  }
  .rail {
    position: absolute;
    left: var(--space-3);
    right: var(--space-3);
    top: calc(50% - var(--space-1) / 2);
    height: var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--brand);
  }
  .arrived .rail,
  .old .rail {
    background: var(--line-strong);
  }
  .marks {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .tb-stopdot.is-route.passed,
  .old .tb-stopdot.is-route {
    border-color: var(--line-strong);
  }
  .old .tb-stopdot.is-here {
    border-color: var(--idle);
  }
  .bus {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: var(--space-6);
    height: var(--space-6);
    border-radius: var(--radius-round);
    background: var(--live);
    color: var(--surface);
  }
  .old .bus {
    background: var(--idle);
  }
  .bus.arrived {
    box-shadow: 0 0 0 3px var(--brand);
  }
  .bus :global(svg) {
    width: var(--space-4);
    height: var(--space-4);
  }
</style>
