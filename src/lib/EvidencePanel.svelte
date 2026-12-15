<script lang="ts">
  import type { CommandError, Evidence } from "./bindings/ipc";
  import { ago, clockText, etaView } from "./EtaCell.svelte";
  import Plate from "./Plate.svelte";

  let {
    evidence,
    error,
    elapsedS,
    tripChangesKnown,
  }: {
    evidence: Evidence | null;
    error: CommandError | null;
    elapsedS: number;
    tripChangesKnown: boolean;
  } = $props();

  const vehicle = $derived(evidence?.vehicle ?? null);
  const place = $derived.by(() => {
    if (!vehicle) return "沒有車在路上";
    const passed = vehicle.passed;
    return passed ? `${passed.name}，還有 ${passed.stopsAway} 站` : "—";
  });
  const update = $derived(
    vehicle
      ? `${ago(vehicle.positionAgeS + elapsedS)} · 時速 ${Math.round(vehicle.speedKmh)} 公里`
      : "",
  );
  const history = $derived(
    evidence?.history.map(
      (read) => `${clockText(read)} ${etaView(read.eta).big}`,
    ) ?? [],
  );
</script>

<div class="tb-evidence panel">
  {#if evidence}
    <dl>
      <dt>車牌</dt>
      <dd>
        {#if vehicle}<Plate bus={vehicle} />{:else}—{/if}
      </dd>
      <dt>位置</dt>
      <dd>{place}</dd>
      {#if vehicle}
        <dt>更新</dt>
        <dd>{update}</dd>
      {/if}
      <dt>預估紀錄</dt>
      <dd class="tb-history">
        {#each history as read, i (i)}
          <span>{read}</span>
        {:else}
          —
        {/each}
      </dd>
    </dl>
  {:else}
    <p class="message">{error?.message ?? "…"}</p>
  {/if}
  {#if !tripChangesKnown}
    <p class="changes">這條路線查不到班次異動</p>
  {/if}
</div>

<style>
  .panel {
    border-bottom: 1px solid var(--line);
  }
  .message {
    margin: 0;
  }
  .changes {
    margin: var(--space-2) 0 0;
  }
</style>
