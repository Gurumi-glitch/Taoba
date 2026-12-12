<script lang="ts">
  import type { Layout } from "./MapView.svelte";
  import { toward } from "./RouteView.svelte";
  import type { Wait } from "./wait";

  let { wait, layout }: { wait: Wait; layout: Layout } = $props();
</script>

<div class="head" class:desktop={layout === "desktop"}>
  <span class="tb-pill">{wait.routeNo}</span>
  <div class="text">
    <h1 class="heading title">{toward(wait.destination)}</h1>
    <div class="body-sm">
      <span class="muted">上車站</span>
      <span class="stop">{wait.stopName}</span>
    </div>
  </div>
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4) var(--space-2);
  }
  .desktop {
    padding-top: var(--space-3);
  }
  .text {
    flex: 1;
    min-width: 0;
  }
  .title {
    margin: 0;
    color: var(--ink);
  }
  .muted {
    color: var(--ink-muted);
  }
  .stop {
    color: var(--ink);
    font-weight: 500;
  }
</style>
