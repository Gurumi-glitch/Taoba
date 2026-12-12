<script lang="ts">
  import type { Route } from "./bindings/ipc";
  import EtaCell from "./EtaCell.svelte";
  import { now, type LiveAnswer } from "./liveAnswer.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import type { Wait } from "./wait";

  let {
    wait,
    live,
    onstops,
    onend,
  }: {
    wait: Wait;
    live: LiveAnswer<Route>;
    onstops: () => void;
    onend: () => void;
  } = $props();

  const stop = $derived(
    live.answer?.directions
      .find((d) => d.routeId === wait.routeId)
      ?.stops.find((s) => s.stopId === wait.stopId),
  );
</script>

{#if live.answer || live.error}
  <UpdateStatus
    updatedAt={live.answeredAtMs}
    now={now()}
    error={live.error}
    loading={live.loading}
    onretry={() => live.retry()}
  />
{/if}
<div class="card">
  {#if stop}
    <div class="big">
      <EtaCell eta={stop.eta} ageS={live.elapsedS} check={stop.check} />
    </div>
  {:else if !live.answer && !live.error}
    <div aria-busy="true" aria-label="載入中">
      <span class="tb-skel skel" aria-hidden="true"></span>
    </div>
  {/if}
  <button class="tb-btn is-text stops" type="button" onclick={onstops}>
    查看沿途站牌 ›
  </button>
  <button class="tb-btn end" type="button" onclick={onend}>停止等候</button>
</div>

<style>
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4) var(--space-4);
  }
  .big :global(.tb-eta) {
    align-items: flex-start;
    margin: 0;
    padding: 0;
    min-height: 0;
  }
  .big :global(.tb-eta .tb-eta-big) {
    font-size: 56px;
    line-height: 60px;
  }
  .skel {
    width: calc(4 * var(--space-8));
    height: 60px;
  }
  .stops {
    align-self: flex-start;
    padding: 0;
  }
  .end {
    width: 100%;
  }
</style>
