<!--
  The facts behind one row's ETA: its Backing vehicle's plate, the last
  Stop it passed, its position age and speed, the ETAs read while the app
  runs, and 在地圖上看. Says so when the site refused the route's trip
  changes, so no cancellation shown is not read as none.
-->
<script lang="ts">
  import type { CommandError, Evidence, Point } from "./bindings/ipc";
  import { ago, etaView } from "./EtaCell.svelte";

  let {
    evidence,
    error,
    elapsedS,
    onshow,
    tripChangesKnown,
  }: {
    /** `null` until the first check returns. */
    evidence: Evidence | null;
    /** Why the last check failed; `null` after a success. */
    error: CommandError | null;
    /** Seconds since `evidence` arrived. */
    elapsedS: number;
    onshow: (at: Point) => void;
    tripChangesKnown: boolean;
  } = $props();

  function twoDigits(n: number): string {
    return String(n).padStart(2, "0");
  }

  const vehicle = $derived(evidence?.vehicle ?? null);
  const place = $derived.by(() => {
    if (!vehicle) return "沒有車在路上";
    const passed = vehicle.passed;
    return passed ? `${passed.name}，還有 ${passed.stopsAway} 站` : "—";
  });
  const update = $derived(
    vehicle
      ? `${ago(vehicle.positionAgeS + elapsedS)} · 時速 ${Math.round(vehicle.speed)} 公里`
      : "",
  );
  const history = $derived(
    evidence?.history.map(
      (read) =>
        `${twoDigits(read.hour)}:${twoDigits(read.minute)} ${etaView(read.eta).big}`,
    ) ?? [],
  );
</script>

<div class="tb-evidence panel">
  {#if evidence}
    <dl>
      <dt>車牌</dt>
      <dd>{vehicle?.plate ?? "—"}</dd>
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
    {#if vehicle}
      <div class="actions">
        <button
          class="tb-btn"
          type="button"
          onclick={() => onshow(vehicle.position)}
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
            <path
              d="M20 10c0 4.993-5.539 10.193-7.399 11.799a1 1 0 0 1-1.202 0C9.539 20.193 4 14.993 4 10a8 8 0 0 1 16 0"
            ></path>
            <circle cx="12" cy="10" r="3"></circle>
          </svg>
          在地圖上看
        </button>
      </div>
    {/if}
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
  .actions {
    margin-top: var(--space-2);
  }
  .message {
    margin: 0;
  }
  .changes {
    margin: var(--space-2) 0 0;
  }
</style>
