<script lang="ts">
  import {
    answeredAt,
    evidence as evidenceOf,
    isCommandError,
    station,
  } from "./api";
  import type {
    Check,
    CommandError,
    Evidence,
    Point,
    PoleId,
    Row,
    Station,
    StopId,
  } from "./bindings/ipc";
  import { poll, type Poller } from "./poll";
  import { ago, freshnessOf } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { busMap, FRESH_S, type RouteMap } from "./routeMap";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;
  /** How often the open row's route is checked again. */
  const CHECK_MS = 60_000;
  const UNCHECKED: Check = { kind: "unchecked" };

  /** The row whose Evidence panel is open. */
  type Opened = Pick<Row, "routeGroup" | "routeId" | "stopId">;

  let {
    stopId,
    onback,
    backTo = "附近",
    onroute,
    onshow = () => {},
    shown = $bindable(null),
    selected = $bindable(null),
    bus = $bindable(null),
    isStarred = () => false,
    onstar,
  }: {
    stopId: StopId;
    /** When given, adds the 回到 button, named after `backTo`. */
    onback?: () => void;
    backTo?: string;
    onroute: (row: RowData, stationName: string) => void;
    /** Centres the map on a bus. */
    onshow?: (at: Point) => void;
    /** The Station on screen, for the map's Pole markers. */
    shown?: Station | null;
    /** The Pole picked on the map, whose rows go to the top. */
    selected?: PoleId | null;
    /** The open row's Backing vehicle, for the map. */
    bus?: RouteMap | null;
    /** Whether a row's route is a Favorite at this Station. */
    isStarred?: (row: Row) => boolean;
    /** When given, each row ends with a star that calls it. */
    onstar?: (row: Row) => void;
  } = $props();

  let error = $state<CommandError | null>(null);
  let updatedAt = $state(0);
  let now = $state(Date.now());
  let poller: Poller | undefined;
  let opened = $state<Opened | null>(null);
  let evidence = $state<Evidence | null>(null);
  let evidenceError = $state<CommandError | null>(null);
  let checkedAt = $state(0);

  $effect(() => {
    const id = stopId;
    let current = true;
    opened = null;
    poller = poll(async () => {
      try {
        const result = await station(id);
        if (current) {
          shown = result;
          updatedAt = answeredAt(result);
          now = Date.now();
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

  $effect(() => {
    const target = opened;
    evidence = null;
    evidenceError = null;
    if (!target) return;
    let current = true;
    const checker = poll(async () => {
      try {
        const result = await evidenceOf({
          group: target.routeGroup,
          routeId: target.routeId,
          stopId: target.stopId,
        });
        if (current) {
          evidence = result;
          checkedAt = answeredAt(result);
          evidenceError = null;
        }
        return null;
      } catch (err) {
        if (!isCommandError(err)) {
          throw err;
        }
        if (current) {
          evidenceError = err;
        }
        return err.kind;
      }
    }, CHECK_MS);
    return () => {
      current = false;
      checker.stop();
    };
  });

  function toggle(row: Row): void {
    opened =
      opened?.routeId === row.routeId
        ? null
        : {
            routeGroup: row.routeGroup,
            routeId: row.routeId,
            stopId: row.stopId,
          };
  }

  const checkedS = $derived(Math.max(0, Math.floor((now - checkedAt) / 1000)));
  const busAgeS = $derived(
    evidence?.vehicle ? evidence.vehicle.positionAgeS + checkedS : null,
  );

  $effect(() => {
    const vehicle = evidence?.vehicle;
    bus =
      vehicle && busAgeS !== null
        ? busMap({
            plate: vehicle.plate,
            position: vehicle.position,
            ageS: busAgeS,
          })
        : null;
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

  const freshness = $derived(freshnessOf(Math.max(0, now - updatedAt)));
</script>

{#snippet stopRow(row: Row)}
  {@const open = row.routeId === opened?.routeId}
  <StopRow
    {row}
    {freshness}
    onroute={(r) => {
      if (shown) onroute(r, shown.name);
    }}
    check={open ? (evidence?.check ?? UNCHECKED) : UNCHECKED}
    aging={open && busAgeS !== null && busAgeS > FRESH_S
      ? `位置 ${ago(busAgeS)}`
      : null}
    {open}
    ontoggle={() => toggle(row)}
    letter={letters.get(row.pole) ?? null}
    selected={row.pole === picked?.id}
    starred={isStarred(row)}
    onstar={onstar && (() => onstar(row))}
  />
  {#if open}
    <EvidencePanel
      {evidence}
      error={evidenceError}
      elapsedS={checkedS}
      {onshow}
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
