<script lang="ts">
  import { untrack } from "svelte";
  import { station } from "./api";
  import type { Check, PoleId, Row, Station, StopId } from "./bindings/ipc";
  import { TIMES_HIDDEN } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { OpenRow } from "./openRow.svelte";
  import type { RouteMap } from "./routeMap";
  import SkeletonRows from "./SkeletonRows.svelte";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { LiveAnswer, now } from "./liveAnswer.svelte";

  const REFRESH_MS = 20_000;
  const UNCHECKED: Check = { kind: "unchecked" };

  let {
    stopId,
    onback,
    backTo = "附近",
    onroute,
    shown = $bindable(null),
    updatedAt = $bindable(0),
    selected = $bindable(null),
    bus = $bindable(null),
    isStarred = () => false,
    onstar,
  }: {
    stopId: StopId;
    onback?: () => void;
    backTo?: string;
    onroute: (row: RowData, stationName: string) => void;
    shown?: Station | null;
    updatedAt?: number;
    selected?: PoleId | null;
    bus?: RouteMap | null;
    isStarred?: (row: Row) => boolean;
    onstar?: (row: Row) => void;
  } = $props();

  const kept = () => ({ answer: shown, answeredAtMs: updatedAt });
  let live = $state(new LiveAnswer<Station>(kept()));
  const openRow = new OpenRow();

  $effect(() => {
    const id = stopId;
    openRow.close();
    const next = new LiveAnswer<Station>(untrack(kept));
    live = next;
    return next.start((priority) => station(id, priority), REFRESH_MS);
  });

  $effect(() => {
    shown = live.answer;
    updatedAt = live.answeredAtMs;
  });

  $effect(() => {
    if (live.answer) openRow.closeUnlisted(live.answer.rows);
  });

  $effect(() => {
    bus = openRow.map;
  });

  const letters = $derived(
    new Map(live.answer?.poles.map((p) => [p.id, p.letter]) ?? []),
  );
  const picked = $derived(
    live.answer?.poles.find((p) => p.id === selected && p.letter) ?? null,
  );
  const pickedLetter = $derived(picked?.letter ?? null);
  let pickedHeading = $state<HTMLElement>();

  $effect(() => {
    if (pickedLetter) pickedHeading?.scrollIntoView({ block: "nearest" });
  });

  const top: Row[] = $derived(
    live.answer?.rows.filter((r) => picked && r.pole === picked.id) ?? [],
  );
  const rest: Row[] = $derived(
    live.answer?.rows.filter((r) => !picked || r.pole !== picked.id) ?? [],
  );
  const label = $derived(live.answer ? `${live.answer.name} 到站` : "到站");
  const caption = $derived.by(() => {
    if (!live.answer) return "";
    if (picked)
      return `站牌 ${picked.letter} 的車排在前面 · 再點一次地圖字母取消`;
    if (live.answer.poles.length > 1) {
      const stops = live.answer.poles.reduce((n, p) => n + p.stopIds.length, 0);
      return `${live.answer.poles.length} 支站牌柱 · ${stops} 個站牌 · 點地圖上的字母，那支的車移到最上面`;
    }
    return `${new Set(live.answer.rows.map((r) => r.routeNo)).size} 條路線`;
  });
</script>

{#snippet stopRow(row: Row)}
  {@const open = openRow.isOpen(row)}
  <StopRow
    {row}
    ageS={live.elapsedS}
    onroute={(r) => {
      if (live.answer) onroute(r, live.answer.name);
    }}
    check={open ? (openRow.evidence?.check ?? UNCHECKED) : UNCHECKED}
    aging={open ? openRow.aging : null}
    {open}
    ontoggle={() => {
      if (live.answer) openRow.toggle(row, live.answer.position);
    }}
    letter={letters.get(row.pole) ?? null}
    selected={row.pole === picked?.id}
    starred={isStarred(row)}
    onstar={onstar && (() => onstar(row))}
  />
  {#if open}
    <EvidencePanel
      evidence={openRow.evidence}
      error={openRow.error}
      elapsedS={openRow.elapsedS}
      tripChangesKnown={row.tripChangesKnown}
    />
  {/if}
{/snippet}

<section class="station" aria-label={label}>
  <header class="head" class:with-back={onback}>
    {#if onback}
      <button
        class="tb-mapbtn back"
        type="button"
        aria-label="回到{backTo}"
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
    {#if live.answer}
      <div>
        <h1 class="title">{live.answer.name}</h1>
        <div class="caption muted">{caption}</div>
      </div>
    {/if}
  </header>
  <div class="top-line">
    <UpdateStatus
      updatedAt={live.answeredAtMs}
      now={now()}
      error={live.error}
      loading={live.loading}
      onretry={() => live.retry()}
    />
  </div>
  {#if live.answer && live.freshness === "stale"}
    <div class="tb-section">{TIMES_HIDDEN}</div>
    <SkeletonRows />
  {:else if live.answer}
    {#if picked}
      <div class="tb-section picked" bind:this={pickedHeading}>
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
  {:else if !live.error}
    <SkeletonRows />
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
</style>
