<script lang="ts">
  import { station } from "./api";
  import type { PoleId, Row, Station, StopId } from "./bindings/ipc";
  import { poll } from "./poll";
  import StopRow from "./StopRow.svelte";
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
</script>

{#snippet stopRow(row: Row)}
  <StopRow
    {row}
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
  {#if shown}
    <div class="top-line">
      <UpdateStatus {updatedAt} />
    </div>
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
