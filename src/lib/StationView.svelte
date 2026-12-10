<script lang="ts">
  import { isCommandError, station } from "./api";
  import type { CommandError, Station, StopId } from "./bindings/ipc";
  import { poll, type Poller } from "./poll";
  import StopRow, { freshnessOf } from "./StopRow.svelte";

  const REFRESH_MS = 20_000;
  const SOURCE = "資料來源：桃園市政府公車動態系統";

  let { stopId }: { stopId: StopId } = $props();

  let shown = $state<Station | null>(null);
  let error = $state<CommandError | null>(null);
  let updatedAt = $state(0);
  let now = $state(Date.now());
  let poller: Poller | undefined;

  $effect(() => {
    const id = stopId;
    let current = true;
    poller = poll(async () => {
      try {
        const result = await station(id);
        if (current) {
          shown = result;
          updatedAt = Date.now();
          now = updatedAt;
          error = null;
        }
        return null;
      } catch (err) {
        if (!isCommandError(err)) {
          throw err;
        }
        if (current) {
          error = err;
        }
        return err.kind;
      }
    }, REFRESH_MS);
    return () => {
      current = false;
      poller?.stop();
    };
  });

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const ageMs = $derived(Math.max(0, now - updatedAt));
  const freshness = $derived(freshnessOf(ageMs));
  const failed = $derived(
    error !== null && (shown === null || freshness !== "fresh"),
  );
  const routeCount = $derived(
    shown ? `${new Set(shown.rows.map((r) => r.routeNo)).size} 條路線` : "",
  );
  const age = $derived(`${Math.floor(ageMs / 1000)} 秒前更新`);
  const shownAge = $derived(
    shown === null
      ? null
      : `顯示 ${Math.floor(ageMs / 60_000)} 分鐘前的資料` +
          (error?.kind === "formatChanged" ? " · 不會自動重試" : ""),
  );
</script>

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
  {#if shown}
    <header class="head">
      <h1 class="title">{shown.name}</h1>
      <div class="caption muted">{routeCount}</div>
    </header>
  {/if}
  {#if failed}
    <div class="tb-status is-failed">
      <span class="cause">
        <span>{error?.message}</span>
        {#if shownAge}
          <span class="caption">{shownAge}</span>
        {/if}
      </span>
      <button
        class="tb-btn is-text"
        type="button"
        onclick={() => poller?.now()}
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
          <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path
            d="M21 3v5h-5"
          /><path
            d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"
          /><path d="M8 16H3v5" />
        </svg>立即更新
      </button>
    </div>
  {:else if shown}
    <div class="tb-status top-line">
      <span>{age}</span><span>{SOURCE}</span>
    </div>
  {/if}
  {#if shown}
    {#each shown.rows as row (row.routeId)}
      <StopRow {row} {freshness} />
    {/each}
  {:else if !failed}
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
  .cause {
    display: flex;
    flex-direction: column;
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
