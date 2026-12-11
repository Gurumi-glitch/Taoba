<!--
  The 附近 tab: one row per Station, nearest first, under a notice when the
  rider's location is off or too rough. Next-bus countdowns fade and hide
  as the list ages, as Station rows do.
-->
<script lang="ts">
  import type {
    CommandError,
    Nearby,
    NearbyStation,
    StopId,
  } from "./bindings/ipc";
  import { distanceText, type Rider } from "./location";
  import { agedView, etaView, freshnessOf } from "./EtaCell.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  let {
    found,
    error,
    updatedAt,
    rider,
    onopen,
    onlocate,
    onretry,
  }: {
    found: Nearby | null;
    /** Why the last update failed; `null` after a success. */
    error: CommandError | null;
    updatedAt: number;
    rider: Rider;
    onopen: (stopId: StopId) => void;
    /** Asks for location again, on the rider's tap. */
    onlocate: () => void;
    /** Searches again at once, on 立即更新. */
    onretry: () => void;
  } = $props();

  let now = $state(Date.now());

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  function detail(station: NearbyStation): string {
    return `${distanceText(station.distance)} · ${station.routeCount} 條路線`;
  }

  const widened = $derived(
    found?.widenedFrom
      ? `${found.widenedFrom} 公尺內沒有站牌，改列 ${found.radius} 公尺內的站牌`
      : null,
  );
  const empty = $derived(found ? `${found.radius} 公尺內沒有站牌` : "");
  const freshness = $derived(freshnessOf(Math.max(0, now - updatedAt)));
</script>

{#if rider.kind === "off"}
  <div class="notice">
    <button class="tb-btn" type="button" onclick={onlocate}>開啟定位</button>
  </div>
{:else if rider.kind === "coarse"}
  <div class="notice">
    <p class="body-sm">只有大約位置，附近站牌可能不準</p>
    <button class="tb-btn" type="button" onclick={onlocate}>
      開啟精確位置
    </button>
  </div>
{/if}
{#if found}
  <UpdateStatus {updatedAt} {now} {error} {onretry} />
  {#if widened}
    <div class="tb-section">{widened}</div>
  {/if}
  {#each found.stations as station (station.stopId)}
    <a
      class="tb-row row"
      href="#{station.stopId}"
      onclick={(e) => {
        e.preventDefault();
        onopen(station.stopId);
      }}
    >
      <div class="tb-row-main">
        <span class="body name">{station.name}</span>
        <span class="tb-dest">{detail(station)}</span>
      </div>
      {#if station.next}
        {@const eta = agedView(etaView(station.next.eta), freshness, null)}
        <span class="tb-pill">{station.next.routeNo}</span>
        <div class="tb-eta {eta.state}">
          <span class={eta.badge ? "tb-badge" : "tb-eta-big"}>{eta.big}</span>
        </div>
      {/if}
    </a>
  {:else}
    <p class="body-sm muted message">{empty}</p>
  {/each}
{:else if error}
  <UpdateStatus {updatedAt} {now} {error} {onretry} />
{:else}
  <p class="body-sm muted message">…</p>
{/if}

<style>
  .notice {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-bottom: 1px solid var(--line);
  }
  .notice p {
    margin: 0;
  }
  .row {
    grid-template-columns: minmax(0, 1fr) auto auto;
    align-items: center;
    text-decoration: none;
    color: inherit;
  }
  .name {
    color: var(--ink);
    font-weight: 500;
  }
  .muted {
    color: var(--ink-muted);
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
