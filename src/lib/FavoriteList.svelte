<script lang="ts">
  import { untrack } from "svelte";
  import {
    answeredAtMs,
    checkRoute,
    favoriteTimes,
    unlistedRoutes,
  } from "./api";
  import type {
    Check,
    FavoriteRow,
    Favorites,
    FavoriteTimes,
    Route,
    RouteFavorite,
    RouteGroup,
    StopId,
  } from "./bindings/ipc";
  import { directionKey, directionOf, routeVehicles } from "./direction";
  import { freshnessOf, positionAge } from "./EtaCell.svelte";
  import EvidencePanel from "./EvidencePanel.svelte";
  import type { LostFavorite } from "./favorites.svelte";
  import { distanceText, metresBetween, type Rider } from "./location";
  import { OpenRow } from "./openRow.svelte";
  import { LiveAnswer, now, secondsSince } from "./liveAnswer.svelte";
  import { fetchCommand, poll } from "./poll";
  import {
    approachingBuses,
    boundsOf,
    EMPTY,
    routeColours,
    type MapBus,
    type RouteMap,
  } from "./routeMap";
  import { toward } from "./RouteView.svelte";
  import Star, { type StarTarget } from "./Star.svelte";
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
    onopenroute,
    onremoveroute,
    isRouteStarred,
    onnearby,
    isStarred,
    onstar,
    bus = $bindable(null),
  }: {
    favorites: Omit<Favorites, "revision">;
    rider: Rider;
    onopen: (stopId: StopId) => void;
    onroute: (row: RowData) => void;
    onremove: (favorite: LostFavorite) => void;
    onopenroute: (favorite: RouteFavorite) => void;
    onremoveroute: (favorite: RouteFavorite) => void;
    isRouteStarred: (group: RouteGroup) => boolean;
    onnearby: () => void;
    isStarred: (target: StarTarget) => boolean;
    onstar: (target: StarTarget) => void;
    bus?: RouteMap | null;
  } = $props();

  type Checked = { route: Route; at: number };

  const live = new LiveAnswer<FavoriteTimes>();
  let checked = $state<Record<RouteGroup, Checked>>({});
  const openRow = new OpenRow();

  $effect(() => {
    if (favorites.stations.length === 0) return;
    return live.start(favoriteTimes, REFRESH_MS);
  });

  const savedStations = $derived(
    new Set(favorites.stations.map((f) => f.station)),
  );
  const answered = $derived(
    (live.answer?.stations ?? []).filter((s) => savedStations.has(s.stopId)),
  );

  $effect(() => {
    const groups = [...new Set(favorites.stations.map((f) => f.routeGroup))];
    if (groups.length === 0) return;
    const checker = poll(async (_priority, isLatest, failureOf, left) => {
      for (const group of groups) {
        try {
          const result = await checkRoute(group, left);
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
    openRow.closeUnlisted(answered.flatMap((station) => station.rows));
  });

  const colours = $derived(
    routeColours(favorites.stations.map((f) => f.routeGroup)),
  );

  function directionAt(route: Route, row: FavoriteRow) {
    return directionOf(route, { ...row, fromStop: row.stopId });
  }

  function busesOf(row: FavoriteRow): MapBus[] {
    const found = checked[row.routeGroup];
    const direction = found && directionAt(found.route, row);
    const colour = colours[row.routeGroup];
    if (!found || !direction || !colour) return [];
    const elapsedS = secondsSince({ at: found.at, now: now() });
    const { stopId, routeNo } = row;
    return approachingBuses({ direction, stopId, routeNo, colour, elapsedS });
  }

  const buses = $derived(
    answered.flatMap((station) => station.rows).flatMap(busesOf),
  );
  const drawnBuses = $derived(JSON.stringify(buses));
  const OVERVIEW = "favorites";

  $effect(() => {
    if (openRow.map || favorites.stations.length === 0) {
      bus = openRow.map;
      return;
    }
    void drawnBuses;
    const shown = untrack(() => buses);
    const framed = [
      ...favorites.stations.map((f) => f.at),
      ...shown.map((b) => b.at),
    ];
    const bounds = boundsOf(framed);
    bus = {
      lines: EMPTY,
      stops: EMPTY,
      buses: shown,
      bounds,
      closer: [],
      whole: null,
      row: OVERVIEW,
    };
  });

  function lostText(routeNo: string, where: "station" | "route"): string {
    const place = where === "station" ? "這站" : "";
    return `${place}找不到 ${routeNo}，可能已改線`;
  }

  const stations = $derived.by(() => {
    const listed = answered.map((station) => ({
      station,
      lost: station.missing.map((m) => ({
        ...m,
        text: lostText(m.routeNo, "station"),
      })),
      metres:
        rider.kind === "found"
          ? metresBetween({ from: rider.at, to: station.at })
          : null,
    }));
    return listed.sort((a, b) => (a.metres ?? 0) - (b.metres ?? 0));
  });

  const ROUTE_HINT = "點開看全線到站時間";

  let unlisted = $state<Set<RouteGroup>>(new Set());

  $effect(() => {
    const groups = favorites.routes.map((f) => f.routeGroup);
    if (groups.length === 0) return;
    const asking = fetchCommand(() => unlistedRoutes(groups), {
      answer: (gone) => (unlisted = new Set(gone)),
      error: () => {},
    });
    return () => asking.stop();
  });

  const savedRoutes = $derived(
    favorites.routes.map((favorite) => ({
      favorite,
      destinations: favorite.destinations.map(toward).join(" · "),
      lost: unlisted.has(favorite.routeGroup)
        ? lostText(favorite.routeNo, "route")
        : null,
    })),
  );

  function openSavedRoute(e: MouseEvent, favorite: RouteFavorite): void {
    e.preventDefault();
    onopenroute(favorite);
  }

  function checkOf(row: FavoriteRow): { check: Check; aging: string | null } {
    const found = checked[row.routeGroup];
    const direction = found && directionAt(found.route, row);
    const stop = direction?.stops.find((s) => s.stopId === row.stopId);
    if (!found || !direction || !stop) return { check: UNCHECKED, aging: null };
    const bus = routeVehicles(found.route).find(
      (v) => v.plate === stop.vehiclePlate,
    );
    const ageS = bus
      ? bus.positionAgeS + secondsSince({ at: found.at, now: now() })
      : 0;
    const aging =
      freshnessOf(ageS * MS_PER_SECOND) === "fresh" ? null : positionAge(ageS);
    return { check: stop.check, aging };
  }
</script>

{#snippet lostRow(routeNo: string, text: string, onlost: () => void)}
  <div class="tb-row missing">
    <span class="tb-pill idle">{routeNo}</span>
    <div class="tb-row-main">
      <span class="tb-dest">{text}</span>
    </div>
    <button class="tb-btn" type="button" onclick={onlost}>移除</button>
  </div>
{/snippet}

{#if favorites.stations.length === 0 && favorites.routes.length === 0}
  <div class="empty">
    <svg
      class="icon"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path
        d="M11.525 2.295a.53.53 0 0 1 .95 0l2.31 4.679a2.123 2.123 0 0 0 1.595 1.16l5.166.756a.53.53 0 0 1 .294.904l-3.736 3.638a2.123 2.123 0 0 0-.611 1.878l.882 5.14a.53.53 0 0 1-.771.56l-4.618-2.428a2.122 2.122 0 0 0-1.973 0L6.396 21.01a.53.53 0 0 1-.77-.56l.881-5.139a2.122 2.122 0 0 0-.611-1.879L2.16 9.795a.53.53 0 0 1 .294-.906l5.165-.755a2.122 2.122 0 0 0 1.597-1.16z"
      ></path>
    </svg>
    <h2 class="heading">還沒有最愛</h2>
    <p class="body-sm muted">
      在車站的路線旁按星號，只存那個方向；在路線頁上方按星號，存整條路線。
    </p>
    <button class="tb-btn is-primary" type="button" onclick={onnearby}>
      看附近站牌
    </button>
  </div>
{:else}
  {#if favorites.stations.length > 0 && (live.answeredAtMs !== 0 || live.error)}
    <UpdateStatus
      updatedAt={live.answeredAtMs}
      now={now()}
      error={live.error}
      loading={live.loading}
      onretry={() => live.retry()}
    />
  {/if}
  {#if savedRoutes.length > 0}
    <div class="tb-section"><span class="ink">路線</span></div>
  {/if}
  {#each savedRoutes as { favorite, destinations, lost } (favorite.routeGroup)}
    {#if lost}
      {@render lostRow(favorite.routeNo, lost, () => onremoveroute(favorite))}
    {:else}
      <div class="tb-row saved-route">
        <a
          class="open-route"
          href="#{favorite.routeGroup}"
          onclick={(e) => openSavedRoute(e, favorite)}
        >
          <span class="tb-pill">{favorite.routeNo}</span>
          <span class="tb-row-main">
            <span class="tb-dest">{destinations}</span>
            <span class="body-sm muted">{ROUTE_HINT}</span>
          </span>
        </a>
        <Star
          routeNo={favorite.routeNo}
          starred={isRouteStarred(favorite.routeGroup)}
          onclick={() => onremoveroute(favorite)}
        />
      </div>
    {/if}
  {/each}
  {#each stations as { station, lost, metres } (station.stopId)}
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
    {#each station.rows as row (directionKey(row))}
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
        colour={colours[row.routeGroup]}
        starred={isStarred(row)}
        onstar={() => onstar(row)}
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
    {#each lost as { routeGroup, routeNo, text } (routeGroup)}
      {@render lostRow(routeNo, text, () =>
        onremove({ station: station.stopId, routeGroup }),
      )}
    {/each}
  {/each}
{/if}

<style>
  .empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-3);
    padding: var(--space-6);
    text-align: center;
  }
  .icon {
    width: 48px;
    height: 48px;
    color: var(--ink-muted);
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
  .saved-route {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .open-route {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    min-width: 0;
    color: inherit;
    text-decoration: none;
  }
  .idle {
    color: var(--idle);
  }
</style>
