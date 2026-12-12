<script lang="ts">
  import { answeredAtMs, checkRoute, favoriteTimes } from "./api";
  import type {
    Check,
    Favorite,
    FavoriteRow,
    FavoriteTimes,
    Route,
    RouteGroup,
    StopId,
  } from "./bindings/ipc";
  import { freshnessOf, positionAge } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import { distanceText, metresBetween, type Rider } from "./location";
  import { OpenRow } from "./openRow.svelte";
  import { LiveAnswer, now } from "./liveAnswer.svelte";
  import { poll } from "./poll";
  import type { RouteMap } from "./routeMap";
  import StopRow, { type RowData } from "./StopRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";

  const REFRESH_MS = 20_000;
  const CHECK_MS = 60_000;
  const UNCHECKED: Check = { kind: "unchecked" };

  let {
    favorites,
    rider,
    onopen,
    onroute,
    onremove,
    onnearby,
    bus = $bindable(null),
  }: {
    favorites: Favorite[];
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onroute: (row: RowData) => void;
    onremove: (favorite: Pick<Favorite, "station" | "routeGroup">) => void;
    onnearby: () => void;
    bus?: RouteMap | null;
  } = $props();

  type Checked = { route: Route; at: number };

  const live = new LiveAnswer<FavoriteTimes>();
  let checked = $state<Record<RouteGroup, Checked>>({});
  const openRow = new OpenRow();

  $effect(() => {
    if (favorites.length === 0) return;
    return live.start(favoriteTimes, REFRESH_MS);
  });

  $effect(() => {
    const groups = [...new Set(favorites.map((f) => f.routeGroup))];
    if (groups.length === 0) return;
    const checker = poll(async (_priority, isLatest, failureOf) => {
      for (const group of groups) {
        try {
          const result = await checkRoute(group);
          if (!isLatest()) return null;
          checked[group] = { route: result, at: answeredAtMs(result) };
        } catch (err) {
          return failureOf(err).kind;
        }
      }
      return null;
    }, CHECK_MS);
    return checker.stop;
  });

  $effect(() => {
    const rows = live.answer?.stations.flatMap((station) => station.rows);
    if (rows) openRow.closeUnlisted(rows);
  });

  $effect(() => {
    bus = openRow.map;
  });

  const stations = $derived.by(() => {
    const listed = (live.answer?.stations ?? []).map((station) => ({
      station,
      metres:
        rider.kind === "found"
          ? metresBetween({ from: rider.at, to: station.at })
          : null,
    }));
    return listed.sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0));
  });

  function checkOf(row: FavoriteRow): { check: Check; aging: string | null } {
    const found = checked[row.routeGroup];
    const direction = found?.route.directions.find(
      (d) => d.routeId === row.routeId,
    );
    const stop = direction?.stops.find((s) => s.stopId === row.stopId);
    if (!found || !direction || !stop) return { check: UNCHECKED, aging: null };
    const bus = direction.vehicles.find((v) => v.plate === stop.vehiclePlate);
    const ageS = bus
      ? bus.positionAgeS + Math.floor((now() - found.at) / MS_PER_SECOND)
      : 0;
    const aging =
      freshnessOf(ageS * MS_PER_SECOND) === "fresh" ? null : positionAge(ageS);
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
  {#if live.answeredAtMs !== 0 || live.error}
    <UpdateStatus
      updatedAt={live.answeredAtMs}
      now={now()}
      error={live.error}
      loading={live.loading}
      onretry={() => live.retry()}
    />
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
      {@const open = openRow.isOpen(row)}
      {@const found =
        open && openRow.evidence
          ? { check: openRow.evidence.check, aging: openRow.aging }
          : checkOf(row)}
      <StopRow
        {row}
        ageS={live.elapsedS}
        {onroute}
        check={found.check}
        aging={found.aging}
        {open}
        ontoggle={() => openRow.toggle(row, station.at)}
        letter={row.letter}
        centered
      />
      {#if open}
        <EvidencePanel
          evidence={openRow.evidence}
          error={openRow.error}
          elapsedS={openRow.elapsedS}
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
