<script lang="ts">
  import { station } from "./api";
  import type { Row, Station, StopId } from "./bindings/ipc";
  import { poll } from "./poll";
  import StopRow from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;

  let {
    stopId,
    onroute,
  }: {
    stopId: StopId;
    onroute: (row: Row, stationName: string) => void;
  } = $props();

  let shown = $state<Station | null>(null);
  let error = $state<string | null>(null);
  let updatedAt = $state(0);
  let now = $state(Date.now());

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

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const routeCount = $derived(
    shown ? `${new Set(shown.rows.map((r) => r.routeNo)).size} 條路線` : "",
  );
</script>

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
  {#if shown}
    {@const name = shown.name}
    <header class="head">
      <h1 class="title">{shown.name}</h1>
      <div class="caption muted">{routeCount}</div>
    </header>
    <UpdateStatus {updatedAt} {now} />
    {#each shown.rows as row (row.routeId)}
      <StopRow {row} onroute={(r) => onroute(r, name)} />
    {/each}
  {:else if error}
    <p class="body-sm muted message">{error}</p>
  {:else}
    <p class="body-sm muted message">…</p>
  {/if}
</section>

<style>
  .head {
    padding: var(--space-2) var(--space-4);
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
