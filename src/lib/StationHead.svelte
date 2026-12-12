<script lang="ts">
  import type { Station } from "./bindings/ipc";
  import { distanceText, metresBetween, type Rider } from "./location";

  let {
    station,
    rider,
    backTo,
    onback,
  }: {
    station: Station | null;
    rider: Rider;
    backTo: string;
    onback?: () => void;
  } = $props();

  const caption = $derived.by(() => {
    if (!station) return "";
    const routes = new Set(station.rows.map((r) => r.routeNo)).size;
    const poles = station.poles.length;
    return [
      rider.kind === "found"
        ? distanceText(metresBetween({ from: rider.at, to: station.position }))
        : null,
      `${routes} 條路線`,
      poles > 1 ? `${poles} 支站牌柱` : null,
    ]
      .filter(Boolean)
      .join(" · ");
  });
</script>

<div class="tb-viewhead" class:no-back={!onback}>
  {#if onback}
    <button
      class="tb-iconbtn"
      type="button"
      aria-label="回到{backTo}"
      onclick={onback}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path d="m15 18-6-6 6-6"></path>
      </svg>
    </button>
  {/if}
  {#if station}
    <div class="text">
      <h1 class="title">{station.name}</h1>
      <div class="caption muted">{caption}</div>
    </div>
  {/if}
</div>

<style>
  .no-back {
    padding: var(--space-2) var(--space-4);
  }
  .text {
    flex: 1;
    min-width: 0;
    padding-left: var(--space-1);
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
</style>
