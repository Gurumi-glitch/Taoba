<!--
  A Route's Stops with their ETAs and the buses between them, one Direction
  per tab. `map` is what the map should draw for the shown Direction.
-->
<script lang="ts" module>
  import type { Row } from "./bindings/ipc";

  /** The route a rider picked, and where 回到 returns, such as a Station. */
  export type RouteTarget = Pick<Row, "routeGroup" | "routeId" | "routeNo"> & {
    backTo: string;
  };
</script>

<script lang="ts">
  import { answeredAt, isCommandError, route, routeLine } from "./api";
  import type {
    CommandError,
    Route,
    RouteLine,
    RouteStop,
    RouteId,
    Vehicle,
  } from "./bindings/ipc";
  import CheckNotes from "./CheckNotes.svelte";
  import EtaCell, { ago, freshnessOf } from "./EtaCell.svelte";
  import { poll, type Poller } from "./poll";
  import { FRESH_S, routeMap, type RouteMap } from "./routeMap";
  import Star, { type StarTarget } from "./Star.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";

  const REFRESH_MS = 20_000;

  let {
    target,
    onback,
    map = $bindable(null),
    isStarred = () => false,
    onstar,
  }: {
    target: RouteTarget;
    onback: () => void;
    map?: RouteMap | null;
    /** Whether the route is a Favorite at a Stop's Station. */
    isStarred?: (stop: StarTarget) => boolean;
    /** When given, each Stop ends with a star that calls it. */
    onstar?: (stop: StarTarget) => void;
  } = $props();

  let shown = $state<Route | null>(null);
  let lines = $state<RouteLine[]>([]);
  let error = $state<CommandError | null>(null);
  let updatedAt = $state(0);
  let now = $state(Date.now());
  let chosen = $state<RouteId | null>(null);
  let poller: Poller | undefined;

  $effect(() => {
    const group = target.routeGroup;
    let current = true;
    poller = poll(async () => {
      try {
        const result = await route(group);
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
    routeLine(group).then(
      (result) => {
        if (current) lines = result;
      },
      () => {
        /* The list still works without the line; the poll shows errors. */
      },
    );
    return () => {
      current = false;
      poller?.stop();
    };
  });

  $effect(() => {
    const tick = setInterval(() => (now = Date.now()), 1000);
    return () => clearInterval(tick);
  });

  const selectedId = $derived(chosen ?? target.routeId);
  const direction = $derived(
    shown?.directions.find((d) => d.routeId === selectedId) ??
      shown?.directions[0],
  );
  const elapsedS = $derived(Math.max(0, Math.floor((now - updatedAt) / 1000)));
  const freshness = $derived(freshnessOf(Math.max(0, now - updatedAt)));

  $effect(() => {
    map = direction ? routeMap({ direction, lines, elapsedS }) : null;
  });

  function ageText(seconds: number): string {
    return `位置 ${ago(seconds)}`;
  }

  type Item =
    | {
        kind: "stop";
        key: string;
        stop: RouteStop;
        aging: string | null;
        star: StarTarget;
      }
    | { kind: "bus"; key: string; vehicle: Vehicle; ageS: number };

  /** The Stops in order, each followed by the buses that last passed it. */
  const items: Item[] = $derived.by(() => {
    if (!direction) return [];
    const ages = new Map(
      direction.vehicles.map((v) => [v.plate, v.positionAgeS + elapsedS]),
    );
    return direction.stops.flatMap((stop, i): Item[] => {
      const ageS = stop.vehiclePlate ? ages.get(stop.vehiclePlate) : undefined;
      const aging = ageS !== undefined && ageS > FRESH_S ? ageText(ageS) : null;
      const buses = direction.vehicles
        .filter((v) => v.afterStop === i)
        .map((vehicle): Item => {
          const ageS = vehicle.positionAgeS + elapsedS;
          return { kind: "bus", key: `bus:${vehicle.plate}`, vehicle, ageS };
        });
      const star = {
        routeGroup: target.routeGroup,
        routeId: direction.routeId,
        stopId: stop.stopId,
      };
      const item: Item = { kind: "stop", key: `stop:${i}`, stop, aging, star };
      return [item, ...buses];
    });
  });

  const caption = $derived(
    shown && direction
      ? `${shown.name} · ${direction.stops.length} 站 · 路上 ${direction.vehicles.length} 輛`
      : "",
  );
</script>

{#snippet busIcon()}
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path d="M8 6v6"></path><path d="M15 6v6"></path><path d="M2 12h19.6"
    ></path><path
      d="M18 18h3s.5-1.7.8-2.8c.1-.4.2-.8.2-1.2 0-.4-.1-.8-.2-1.2l-1.4-5C20.1 6.8 19.1 6 18 6H4a2 2 0 0 0-2 2v10h3"
    ></path><circle cx="7" cy="18" r="2"></circle><path d="M9 18h5"
    ></path><circle cx="16" cy="18" r="2"></circle>
  </svg>
{/snippet}

<div>
  <header class="head">
    <button
      class="tb-mapbtn back"
      type="button"
      aria-label="回到{target.backTo}"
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
    <span class="tb-pill is-selected">{target.routeNo}</span>
    {#if direction}
      <div class="name">
        <h1 class="title">往 {direction.destination}</h1>
        <div class="caption muted">{caption}</div>
      </div>
    {/if}
  </header>
  {#if shown && direction}
    <div class="tb-tabs tabs" role="tablist">
      {#each shown.directions as d (d.routeId)}
        <button
          class="tb-tab"
          class:is-active={d.routeId === direction.routeId}
          type="button"
          role="tab"
          aria-selected={d.routeId === direction.routeId}
          onclick={() => (chosen = d.routeId)}
        >
          往 {d.destination}
        </button>
      {/each}
    </div>
  {/if}
  {#if shown || error}
    <div class="top-line">
      <UpdateStatus {updatedAt} {now} {error} onretry={() => poller?.now()} />
    </div>
  {/if}
  {#if shown && direction}
    {#each items as item (item.key)}
      {#if item.kind === "stop"}
        <div class="tb-row stop" class:with-star={onstar}>
          <span class="tb-stopcol"><span class="tb-stopdot"></span></span>
          <span class="tb-row-main">
            <span class="body">{item.stop.name}</span>
            <CheckNotes eta={item.stop.eta} check={item.stop.check} />
          </span>
          <EtaCell
            eta={item.stop.eta}
            {freshness}
            check={item.stop.check}
            aging={item.aging}
          />
          {#if onstar}
            <Star
              routeNo={target.routeNo}
              starred={isStarred(item.star)}
              onclick={() => onstar(item.star)}
            />
          {/if}
        </div>
      {:else}
        <div class="tb-busline">
          <span class="tb-bus" class:is-old={item.ageS > FRESH_S}>
            {@render busIcon()}{item.vehicle.plate} · {ageText(item.ageS)}
          </span>
        </div>
      {/if}
    {/each}
  {:else if !error}
    <p class="body-sm muted message">…</p>
  {/if}
</div>

<style>
  .head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-4) var(--space-2) var(--space-2);
  }
  .back {
    box-shadow: none;
  }
  .name {
    flex: 1;
    min-width: 0;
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
  .tabs {
    padding-left: var(--space-2);
  }
  .stop {
    align-items: center;
  }
  .with-star {
    grid-template-columns: auto minmax(0, 1fr) auto auto;
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
