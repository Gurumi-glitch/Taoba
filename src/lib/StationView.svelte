<script lang="ts">
  import { isCommandError, station } from "./api";
  import type {
    CommandError,
    PoleId,
    Row,
    Station,
    StopId,
  } from "./bindings/ipc";
  import { poll, type Poller } from "./poll";
  import StopRow, { freshnessOf } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;

  let {
    stopId,
    onback,
    shown = $bindable(null),
    selected = $bindable(null),
  }: {
    stopId: StopId;
    /** When given, adds the 回到附近 button. */
    onback?: () => void;
    /** The Station on screen, for the map's Pole markers. */
    shown?: Station | null;
    /** The Pole picked on the map, whose rows go to the top. */
    selected?: PoleId | null;
  } = $props();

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

  const letters = $derived(
    new Map(shown?.poles.map((p) => [p.id, p.letter]) ?? []),
  );
  const picked = $derived(
    shown?.poles.find((p) => p.id === selected && p.letter) ?? null,
  );
  const top: Row[] = $derived(
    shown?.rows.filter((r) => picked && r.pole === picked.id) ?? [],
  );
  const rest: Row[] = $derived(
    shown?.rows.filter((r) => !picked || r.pole !== picked.id) ?? [],
  );
  const caption = $derived.by(() => {
    if (!shown) return "";
    if (picked)
      return `站牌 ${picked.letter} 的車排在前面 · 再點一次地圖字母取消`;
    if (shown.poles.length > 1) {
      const stops = shown.poles.reduce((n, p) => n + p.stopIds.length, 0);
      return `${shown.poles.length} 支站牌柱 · ${stops} 個站牌 · 點地圖上的字母，那支的車移到最上面`;
    }
    return `${new Set(shown.rows.map((r) => r.routeNo)).size} 條路線`;
  });

  const ageMs = $derived(Math.max(0, now - updatedAt));
  const freshness = $derived(freshnessOf(ageMs));
  const failed = $derived(
    error !== null && (shown === null || freshness !== "fresh"),
  );
  const shownAge = $derived(
    shown === null
      ? null
      : `顯示 ${Math.floor(ageMs / 60_000)} 分鐘前的資料` +
          (error?.kind === "formatChanged" ? " · 不會自動重試" : ""),
  );
</script>

{#snippet stopRow(row: Row)}
  <StopRow
    {row}
    {freshness}
    letter={letters.get(row.pole) ?? null}
    selected={row.pole === picked?.id}
  />
{/snippet}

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
        <div class="caption muted">{caption}</div>
      </div>
    {/if}
  </header>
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
    <div class="top-line">
      <UpdateStatus {updatedAt} />
    </div>
  {/if}
  {#if shown}
    {#if picked}
      <div class="tb-section picked">
        <span class="ink">站牌 {picked.letter} 的車</span>
        <button
          class="show-all"
          type="button"
          onclick={() => (selected = null)}
        >
          顯示全部
        </button>
      </div>
    {/if}
    {#each top as row (row.routeId)}
      {@render stopRow(row)}
    {/each}
    {#if picked}
      <div class="tb-section">其他站牌柱</div>
    {/if}
    {#each rest as row (row.routeId)}
      {@render stopRow(row)}
    {/each}
  {:else if !failed}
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
  .cause {
    display: flex;
    flex-direction: column;
  }
  .picked {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .ink {
    color: var(--ink);
  }
  .show-all {
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: var(--brand);
    cursor: pointer;
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
