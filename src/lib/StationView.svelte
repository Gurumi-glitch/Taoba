<script lang="ts">
  import { answeredAtMs, routeLine, station } from "./api";
  import type {
    Check,
    CommandError,
    PoleId,
    Row,
    RouteLine,
    Station,
    StopId,
  } from "./bindings/ipc";
  import { pollCommand, type Poller } from "./poll";
  import { freshnessOf, positionAge } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { OpenRow, type Target } from "./openRow.svelte";
  import { rowMap, type RouteMap } from "./routeMap";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";

  const REFRESH_MS = 20_000;
  const UNCHECKED: Check = { kind: "unchecked" };

  let {
    stopId,
    onback,
    backTo = "附近",
    onroute,
    openedRow = null,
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
    openedRow?: Target | null;
    shown?: Station | null;
    updatedAt?: number;
    selected?: PoleId | null;
    bus?: RouteMap | null;
    isStarred?: (row: Row) => boolean;
    onstar?: (row: Row) => void;
  } = $props();

  let error = $state<CommandError | null>(null);
  let now = $state(Date.now());
  let poller: Poller | undefined;
  const openRow = new OpenRow();

  $effect(() => {
    const id = stopId;
    openRow.opened = openedRow;
    poller = pollCommand((priority) => station(id, priority), REFRESH_MS, {
      answer: (result) => {
        shown = result;
        updatedAt = answeredAtMs(result);
        now = Date.now();
        error = null;
      },
      error: (err) => (error = err),
    });
    return () => poller?.stop();
  });

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), MS_PER_SECOND);
    return () => clearInterval(tick);
  });

  const checkedS = $derived(
    Math.max(0, Math.floor((now - openRow.checkedAtMs) / MS_PER_SECOND)),
  );
  const busAgeS = $derived(
    openRow.evidence?.vehicle
      ? openRow.evidence.vehicle.positionAgeS + checkedS
      : null,
  );
  const busAging = $derived(
    busAgeS !== null && freshnessOf(busAgeS * MS_PER_SECOND) !== "fresh"
      ? positionAge(busAgeS)
      : null,
  );

  let lines = $state<RouteLine[]>([]);
  const showRowWithoutLine = () => {};

  $effect(() => {
    const group = openRow.opened?.routeGroup;
    lines = [];
    if (!group) return;
    let current = true;
    routeLine(group).then((result) => {
      if (current) lines = result;
    }, showRowWithoutLine);
    return () => {
      current = false;
    };
  });

  $effect(() => {
    const opened = openRow.opened;
    const vehicle = openRow.evidence?.vehicle;
    bus =
      opened && shown
        ? rowMap({
            lines,
            routeId: opened.routeId,
            routeNo: opened.routeNo,
            here: shown.position,
            bus:
              vehicle && busAgeS !== null
                ? {
                    plate: vehicle.plate,
                    position: vehicle.position,
                    ageS: busAgeS,
                  }
                : null,
          })
        : null;
  });

  const letters = $derived(
    new Map(shown?.poles.map((p) => [p.id, p.letter]) ?? []),
  );
  const picked = $derived(
    shown?.poles.find((p) => p.id === selected && p.letter) ?? null,
  );
  const pickedLetter = $derived(picked?.letter ?? null);
  let pickedHeading = $state<HTMLElement>();

  $effect(() => {
    if (pickedLetter) pickedHeading?.scrollIntoView({ block: "nearest" });
  });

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

  const freshness = $derived(freshnessOf(Math.max(0, now - updatedAt)));
</script>

{#snippet stopRow(row: Row)}
  {@const open = openRow.isOpen(row)}
  <StopRow
    {row}
    {freshness}
    onroute={(r) => {
      if (shown) onroute(r, shown.name);
    }}
    check={open ? (openRow.evidence?.check ?? UNCHECKED) : UNCHECKED}
    aging={open ? busAging : null}
    {open}
    ontoggle={() => openRow.toggle(row)}
    letter={letters.get(row.pole) ?? null}
    selected={row.pole === picked?.id}
    starred={isStarred(row)}
    onstar={onstar && (() => onstar(row))}
  />
  {#if open}
    <EvidencePanel
      evidence={openRow.evidence}
      error={openRow.error}
      elapsedS={checkedS}
      tripChangesKnown={row.tripChangesKnown}
    />
  {/if}
{/snippet}

<section class="station" aria-label={shown ? `${shown.name} 到站` : "到站"}>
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
    {#if shown}
      <div>
        <h1 class="title">{shown.name}</h1>
        <div class="caption muted">{caption}</div>
      </div>
    {/if}
  </header>
  {#if shown || error}
    <div class="top-line">
      <UpdateStatus {updatedAt} {now} {error} onretry={() => poller?.now()} />
    </div>
  {/if}
  {#if shown}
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
  {:else if !error}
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
