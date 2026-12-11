<!--
  The 最愛 tab: each Station with Favorites, nearest first when the rider's
  location is known, else in the order added, with its rows in time order.
  Every row is checked against the buses of its route; tapping a row opens
  its Evidence panel.
-->
<script lang="ts">
  import { answeredAt, checkRoute, favoriteTimes, isCommandError } from "./api";
  import type {
    Check,
    CommandError,
    Favorite,
    FavoriteRow,
    FavoriteStation,
    Point,
    Route,
    RouteGroup,
    StopId,
  } from "./bindings/ipc";
  import { ago, freshnessOf } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { distanceText, metresBetween, type Rider } from "./location";
  import { OpenRow } from "./openRow.svelte";
  import { poll, pollCommand, type Poller } from "./poll";
  import { FRESH_S } from "./routeMap";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;
  /** How often each route's buses are fetched to check the rows. */
  const CHECK_MS = 60_000;
  const UNCHECKED: Check = { kind: "unchecked" };

  let {
    favorites,
    rider,
    onopen,
    onroute,
    onremove,
    onnearby,
    onshow = () => {},
  }: {
    favorites: Favorite[];
    rider: Rider;
    /** Opens the Station view of a Station's representative Stop. */
    onopen: (stopId: StopId) => void;
    onroute: (row: RowData) => void;
    onremove: (favorite: Pick<Favorite, "station" | "routeGroup">) => void;
    /** Switches to the 附近 tab. */
    onnearby: () => void;
    /** Centres the map on a bus. */
    onshow?: (at: Point) => void;
  } = $props();

  /** A route's buses and when they were fetched, in ms since the epoch. */
  type Checked = { route: Route; at: number };

  let shown = $state<FavoriteStation[]>([]);
  let checked = $state<Record<RouteGroup, Checked>>({});
  let error = $state<CommandError | null>(null);
  let updatedAt = $state(0);
  let now = $state(Date.now());
  let poller: Poller | undefined;
  const openRow = new OpenRow();

  $effect(() => {
    if (favorites.length === 0) return;
    poller = pollCommand(favoriteTimes, REFRESH_MS, {
      answer: (result) => {
        shown = result.stations;
        updatedAt = answeredAt(result);
        now = Date.now();
        error = null;
      },
      error: (err) => (error = err),
    });
    return () => poller?.stop();
  });

  $effect(() => {
    const groups = [...new Set(favorites.map((f) => f.routeGroup))];
    if (groups.length === 0) return;
    let current = true;
    const checker = poll(async () => {
      for (const group of groups) {
        try {
          const result = await checkRoute(group);
          if (!current) return null;
          checked[group] = { route: result, at: answeredAt(result) };
        } catch (err) {
          if (!isCommandError(err)) throw err;
          return err.kind;
        }
      }
      return null;
    }, CHECK_MS);
    return () => {
      current = false;
      checker.stop();
    };
  });

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const freshness = $derived(freshnessOf(Math.max(0, now - updatedAt)));
  const checkedS = $derived(
    Math.max(0, Math.floor((now - openRow.checkedAt) / 1000)),
  );

  /** The Stations, each with its distance when the rider is found. */
  const stations = $derived.by(() => {
    const listed = shown.map((station) => ({
      station,
      metres:
        rider.kind === "found"
          ? metresBetween({ from: rider.at, to: station.at })
          : null,
    }));
    return listed.sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0));
  });

  /** What the last check of `row`'s route found, and its bus's age. */
  function checkOf(row: FavoriteRow): { check: Check; aging: string | null } {
    const found = checked[row.routeGroup];
    const direction = found?.route.directions.find(
      (d) => d.routeId === row.routeId,
    );
    const stop = direction?.stops.find((s) => s.stopId === row.stopId);
    if (!found || !direction || !stop) return { check: UNCHECKED, aging: null };
    const bus = direction.vehicles.find((v) => v.plate === stop.vehiclePlate);
    const ageS = bus
      ? bus.positionAgeS + Math.floor((now - found.at) / 1000)
      : 0;
    const aging = ageS > FRESH_S ? `位置 ${ago(ageS)}` : null;
    return { check: stop.check, aging };
  }
</script>

{#if favorites.length === 0}
  <div class="empty">
    <h2 class="heading">還沒有最愛</h2>
    <p class="body-sm muted">
      在站牌或路線上按
      加入最愛，下次打開就會在這裡。還沒加之前，附近分頁會列出你身邊的站牌。
    </p>
    <button class="tb-btn is-primary" type="button" onclick={onnearby}>
      看附近站牌
    </button>
  </div>
{:else}
  {#if updatedAt !== 0 || error}
    <UpdateStatus {updatedAt} {now} {error} onretry={() => poller?.now()} />
  {/if}
  {#each stations as { station, metres } (station.stopId)}
    <a
      class="tb-section header"
      href="#{station.stopId}"
      onclick={(e) => {
        e.preventDefault();
        onopen(station.stopId);
      }}
    >
      <span class="ink">{station.name}</span>
      {#if metres !== null}
        <span>{distanceText(metres)}</span>
      {/if}
    </a>
    {#each station.rows as row (row.routeId)}
      {@const found = checkOf(row)}
      {@const open = openRow.isOpen(row)}
      <StopRow
        {row}
        {freshness}
        {onroute}
        check={found.check}
        aging={found.aging}
        {open}
        ontoggle={() => openRow.toggle(row)}
        letter={row.letter}
        centered
      />
      {#if open}
        <EvidencePanel
          evidence={openRow.evidence}
          error={openRow.error}
          elapsedS={checkedS}
          {onshow}
          tripChangesKnown={row.tripChangesKnown}
        />
      {/if}
    {/each}
    {#each station.missing as lost (lost.routeGroup)}
      <div class="tb-row missing">
        <span class="tb-pill idle">{lost.routeNo}</span>
        <div class="tb-row-main">
          <span class="tb-dest">這站找不到 {lost.routeNo}，可能已改線</span>
        </div>
        <button
          class="tb-btn"
          type="button"
          onclick={() =>
            onremove({ station: station.stopId, routeGroup: lost.routeGroup })}
        >
          移除
        </button>
      </div>
    {/each}
  {/each}
{/if}

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-8) var(--space-6);
  }
  .empty h2,
  .empty p {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
  .header {
    display: flex;
    justify-content: space-between;
    text-decoration: none;
  }
  .ink {
    color: var(--ink);
  }
  .missing {
    align-items: center;
  }
  .idle {
    color: var(--idle);
  }
</style>
