<script lang="ts">
  import { station } from "./api";
  import type { PoleId, Row, Station, StopId } from "./bindings/ipc";
  import { poll } from "./poll";
  import StopRow from "./StopRow.svelte";

  const REFRESH_MS = 20_000;
  const SOURCE = "資料來源：桃園市政府公車動態系統";

  let {
    stopId,
    shown = $bindable(null),
    selected = $bindable(null),
  }: {
    stopId: StopId;
    /** The Station on screen, for the map's Pole markers. */
    shown?: Station | null;
    /** The Pole picked on the map, whose rows go to the top. */
    selected?: PoleId | null;
  } = $props();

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
  const age = $derived(
    `${Math.max(0, Math.floor((now - updatedAt) / 1000))} 秒前更新`,
  );
</script>

{#snippet stopRow(row: Row)}
  <StopRow
    {row}
    letter={letters.get(row.pole) ?? null}
    selected={row.pole === picked?.id}
  />
{/snippet}

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
  {#if shown}
    <header class="head">
      <h1 class="title">{shown.name}</h1>
      <div class="caption muted">{caption}</div>
    </header>
    <div class="tb-status top-line">
      <span>{age}</span><span>{SOURCE}</span>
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
