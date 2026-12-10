<script lang="ts">
  import { station } from "./api";
  import type { Station, StopId } from "./bindings/ipc";
  import { poll } from "./poll";
  import StopRow from "./StopRow.svelte";

  const REFRESH_MS = 20_000;
  const SOURCE = "資料來源：桃園市政府公車動態系統";

  let { stopId }: { stopId: StopId } = $props();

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
  const age = $derived(
    `${Math.max(0, Math.floor((now - updatedAt) / 1000))} 秒前更新`,
  );
</script>

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
  {#if shown}
    <header class="head">
      <h1 class="title">{shown.name}</h1>
      <div class="caption muted">{routeCount}</div>
    </header>
    <div class="tb-status top-line">
      <span>{age}</span><span>{SOURCE}</span>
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
    padding: var(--space-2) var(--space-4);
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
