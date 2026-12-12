<script lang="ts">
  import { untrack } from "svelte";
  import { station } from "./api";
  import type { Check, PoleId, Row, Station, StopId } from "./bindings/ipc";
  import { freshnessOf, TIMES_HIDDEN } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { OpenRow } from "./openRow.svelte";
  import type { RouteMap } from "./routeMap";
  import SkeletonRows from "./SkeletonRows.svelte";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { LiveAnswer, now } from "./liveAnswer.svelte";

  const REFRESH_MS = 20_000;
  const UNCHECKED: Check = { kind: "unchecked" };
  const HONESTY =
    "時間來自桃園市政府公車動態系統。標出 ⚠ 的是我們從車輛位置看出有疑慮的班次，其餘照原樣顯示。";

  let {
    stopId,
    onroute,
    shown = $bindable(null),
    updatedAt = $bindable(0),
    selected = $bindable(null),
    bus = $bindable(null),
    isStarred = () => false,
    onstar,
  }: {
    stopId: StopId;
    onroute: (row: RowData, stationName: string) => void;
    shown?: Station | null;
    updatedAt?: number;
    selected?: PoleId | null;
    bus?: RouteMap | null;
    isStarred?: (row: Row) => boolean;
    onstar?: (row: Row) => void;
  } = $props();

  type Known = { check: Check; atMs: number };
  type RowKey = Pick<Row, "routeId" | "stopId">;

  const kept = () => ({ answer: shown, answeredAtMs: updatedAt });
  let live = $state(new LiveAnswer<Station>(kept()));
  let known = $state<Record<string, Known>>({});
  const openRow = new OpenRow();

  $effect(() => {
    const id = stopId;
    openRow.close();
    known = {};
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

  $effect(() => {
    const opened = openRow.opened;
    const evidence = openRow.evidence;
    if (opened && evidence)
      known[keyOf(opened)] = { check: evidence.check, atMs: Date.now() };
  });

  function keyOf(row: RowKey): string {
    return `${row.routeId} ${row.stopId}`;
  }

  function checkOf(row: Row): Check {
    const fetched = openRow.isOpen(row) ? openRow.evidence?.check : undefined;
    if (fetched) return fetched;
    const remembered = known[keyOf(row)];
    const fresh =
      remembered && freshnessOf(now() - remembered.atMs) === "fresh";
    return fresh ? remembered.check : UNCHECKED;
  }

  const lettered = $derived(live.answer?.poles.filter((p) => p.letter) ?? []);
  const picked = $derived(lettered.find((p) => p.id === selected) ?? null);
  const rows: Row[] = $derived(
    live.answer?.rows.filter((r) => !picked || r.pole === picked.id) ?? [],
  );
  const label = $derived(live.answer ? `${live.answer.name} 到站` : "到站");
</script>

{#snippet stopRow(row: Row)}
  {@const open = openRow.isOpen(row)}
  <StopRow
    {row}
    ageS={live.elapsedS}
    onroute={(r) => {
      if (live.answer) onroute(r, live.answer.name);
    }}
    check={checkOf(row)}
    aging={open ? openRow.aging : null}
    {open}
    ontoggle={() => {
      if (live.answer) openRow.toggle(row, live.answer.position);
    }}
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
  {#if lettered.length > 1}
    <div class="tb-filter" role="group" aria-label="篩選站牌柱">
      <button
        class="tb-chip chip"
        type="button"
        aria-pressed={!picked}
        onclick={() => (selected = null)}
      >
        全部
      </button>
      {#each lettered as pole (pole.id)}
        <button
          class="tb-chip chip"
          type="button"
          aria-pressed={pole.id === picked?.id}
          onclick={() => (selected = pole.id)}
        >
          站牌 <b>{pole.letter}</b>
        </button>
      {/each}
    </div>
  {/if}
  <UpdateStatus
    updatedAt={live.answeredAtMs}
    now={now()}
    error={live.error}
    loading={live.loading}
    onretry={() => live.retry()}
  />
  {#if live.answer && live.freshness === "stale"}
    <div class="tb-section">{TIMES_HIDDEN}</div>
    <SkeletonRows />
  {:else if live.answer}
    {#each rows as row (row.routeId)}
      {@render stopRow(row)}
    {/each}
  {:else if !live.error}
    <SkeletonRows />
  {/if}
  {#if live.answer}
    <p class="tb-honesty honesty">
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
          d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
        ></path>
        <path d="M12 9v4"></path>
        <path d="M12 17h.01"></path>
      </svg>
      <span>{HONESTY}</span>
    </p>
  {/if}
</section>

<style>
  .chip {
    position: relative;
  }
  .chip::before {
    position: absolute;
    inset: calc((var(--target-min) - 100%) / -2) 0;
    content: "";
  }
  .honesty {
    margin: 0;
  }
</style>
