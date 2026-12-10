<script lang="ts">
  import { station } from "./api";
  import type { Station, StopId } from "./bindings/ipc";
  import { poll } from "./poll";
  import StopRow from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;

  /** `onback`, when given, adds the 回到附近 button. */
  let { stopId, onback }: { stopId: StopId; onback?: () => void } = $props();

  let shown = $state<Station | null>(null);
  let error = $state<string | null>(null);
  let updatedAt = $state(0);

  $effect(() => {
    const id = stopId;
    let current = true;
    const stop = poll(async () => {
      try {
        const result = await station(id);
        if (current) {
          shown = result;
          updatedAt = Date.now();
          error = null;
        }
      } catch (err) {
        if (current) {
          error = String(err);
        }
      }
    }, REFRESH_MS);
    return () => {
      current = false;
      stop();
    };
  });

  const routeCount = $derived(
    shown ? `${new Set(shown.rows.map((r) => r.routeNo)).size} 條路線` : "",
  );
</script>

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
  <header class="head" class:with-back={onback}>
    {#if onback}
      <button
        class="tb-mapbtn back"
        type="button"
        aria-label="回到附近"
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
    {#if shown}
      <div>
        <h1 class="title">{shown.name}</h1>
        <div class="caption muted">{routeCount}</div>
      </div>
    {/if}
  </header>
  {#if shown}
    <div class="top-line">
      <UpdateStatus {updatedAt} />
    </div>
    {#each shown.rows as row (row.routeId)}
      <StopRow {row} />
    {/each}
  {:else if error}
    <p class="body-sm muted message">{error}</p>
  {:else}
    <p class="body-sm muted message">…</p>
  {/if}
</section>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-2) var(--space-4);
  }
  .head.with-back {
    padding: 0 var(--space-2) var(--space-2);
  }
  .back {
    flex: none;
    box-shadow: none;
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
  .top-line {
    border-top: 1px solid var(--line);
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
