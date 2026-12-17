<script lang="ts">
  import type { CommandError, Nearby, StopId } from "./bindings/ipc";
  import { distanceText, type Rider } from "./location";
  import {
    agedView,
    etaView,
    freshnessOf,
    TIMES_HIDDEN,
    type EtaView,
  } from "./EtaCell.svelte";
  import SkeletonRows from "./SkeletonRows.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { secondsSince } from "./liveAnswer.svelte";
  import { MS_PER_SECOND } from "./units";

  let {
    found,
    error,
    updatedAt,
    loading,
    rider,
    onopen,
    onlocate,
    onretry,
  }: {
    found: Nearby | null;
    error: CommandError | null;
    updatedAt: number;
    loading: boolean;
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onlocate: () => void;
    onretry: () => void;
  } = $props();

  const UNLIKE_SCHEDULED_ONLY_BY_SUB: EtaView["state"][] = [
    "is-firststop",
    "is-headway",
  ];

  let now = $state(Date.now());

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), MS_PER_SECOND);
    return () => clearInterval(tick);
  });

  const widened = $derived(
    found?.widenedFromM
      ? `${found.widenedFromM} 公尺內沒有站牌，改列 ${found.radiusM} 公尺內的站牌`
      : null,
  );
  const empty = $derived(found ? `${found.radiusM} 公尺內沒有站牌` : "");
  const ageS = $derived(secondsSince({ at: updatedAt, now }));
  const stale = $derived(freshnessOf(ageS * MS_PER_SECOND) === "stale");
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
  <UpdateStatus {updatedAt} {now} {error} {loading} {onretry} />
  {#if stale}
    <div class="tb-section">{TIMES_HIDDEN}</div>
    <SkeletonRows />
  {:else}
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
          <span class="tb-dest">{distanceText(station.distanceM)}</span>
        </div>
        {#if station.next}
          {@const eta = agedView(etaView(station.next.eta), ageS, null)}
          <span class="tb-pill">{station.next.routeNo}</span>
          {#if eta}
            <div class="tb-eta {eta.state}">
              <span class={eta.badge ? "tb-badge" : "tb-eta-big"}>
                {eta.big}
              </span>
              {#if eta.sub && UNLIKE_SCHEDULED_ONLY_BY_SUB.includes(eta.state)}
                <span class="tb-eta-sub">{eta.sub}</span>
              {/if}
            </div>
          {/if}
        {/if}
      </a>
    {:else}
      <p class="body-sm muted message">{empty}</p>
    {/each}
  {/if}
{:else}
  <UpdateStatus {updatedAt} {now} {error} {loading} {onretry} />
  {#if !error}
    <SkeletonRows />
  {/if}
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
