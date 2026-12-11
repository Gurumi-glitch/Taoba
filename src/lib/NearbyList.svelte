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
  import { MS_PER_SECOND } from "./units";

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
    error: CommandError | null;
    updatedAt: number;
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onlocate: () => void;
    onretry: () => void;
  } = $props();

  let now = $state(Date.now());

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), MS_PER_SECOND);
    return () => clearInterval(tick);
  });

  function detail(station: NearbyStation): string {
    return `${distanceText(station.distanceM)} · ${station.routeCount} 條路線`;
  }

  const widened = $derived(
    found?.widenedFromM
      ? `${found.widenedFromM} 公尺內沒有站牌，改列 ${found.radiusM} 公尺內的站牌`
      : null,
  );
  const empty = $derived(found ? `${found.radiusM} 公尺內沒有站牌` : "");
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
