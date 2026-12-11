<script lang="ts" module>
  import type { Row } from "./bindings/ipc";

  export type RouteTarget = Pick<Row, "routeGroup" | "routeId" | "routeNo"> & {
    backTo: string;
  };
</script>

<script lang="ts">
  import { route, routeLine } from "./api";
  import type {
    Route,
    RouteLine,
    RouteStop,
    RouteId,
    Vehicle,
  } from "./bindings/ipc";
  import BusIcon from "./BusIcon.svelte";
  import CheckNotes from "./CheckNotes.svelte";
  import EtaCell, { freshnessOf, positionAge } from "./EtaCell.svelte";
  import { LiveAnswer, now } from "./liveAnswer.svelte";
  import {
    routeBuses,
    routeShape,
    type MapBus,
    type RouteMap,
  } from "./routeMap";
  import Star, { type StarTarget } from "./Star.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";

  const REFRESH_MS = 20_000;

  let {
    target,
    onback,
    map = $bindable(null),
    isStarred = () => false,
    onstar,
    onstop = () => {},
  }: {
    target: RouteTarget;
    onback: () => void;
    map?: RouteMap | null;
    isStarred?: (stop: StarTarget) => boolean;
    onstar?: (stop: StarTarget) => void;
    onstop?: (stop: RouteStop) => void;
  } = $props();

  const live = new LiveAnswer<Route>();
  let lines = $state<RouteLine[]>([]);
  const showListWithoutLine = () => {};
  let chosen = $state<RouteId | null>(null);

  $effect(() => {
    const group = target.routeGroup;
    let current = true;
    const stop = live.start((priority) => route(group, priority), REFRESH_MS);
    routeLine(group).then((result) => {
      if (current) lines = result;
    }, showListWithoutLine);
    return () => {
      current = false;
      stop();
    };
  });

  const selectedId = $derived(chosen ?? target.routeId);
  const direction = $derived(
    live.answer?.directions.find((d) => d.routeId === selectedId) ??
      live.answer?.directions[0],
  );

  const shape = $derived(direction ? routeShape({ direction, lines }) : null);
  let drawnBuses: MapBus[] = [];
  const buses = $derived.by(() => {
    const next =
      direction && shape
        ? routeBuses({
            vehicles: direction.vehicles,
            elapsedS: live.elapsedS,
            bounds: shape.bounds,
          })
        : [];
    if (JSON.stringify(next) !== JSON.stringify(drawnBuses)) {
      drawnBuses = next;
    }
    return drawnBuses;
  });

  $effect(() => {
    map = shape ? { ...shape, buses } : null;
  });

  type Item =
    | {
        kind: "stop";
        key: string;
        stop: RouteStop;
        aging: string | null;
        star: StarTarget;
      }
    | { kind: "bus"; key: string; vehicle: Vehicle; ageS: number };

  const items: Item[] = $derived.by(() => {
    if (!direction) return [];
    const ages = new Map(
      direction.vehicles.map((v) => [v.plate, v.positionAgeS + live.elapsedS]),
    );
    return direction.stops.flatMap((stop, i): Item[] => {
      const ageS = stop.vehiclePlate ? ages.get(stop.vehiclePlate) : undefined;
      const aging =
        ageS !== undefined && freshnessOf(ageS * MS_PER_SECOND) !== "fresh"
          ? positionAge(ageS)
          : null;
      const buses = direction.vehicles
        .filter((v) => v.afterStop === i)
        .map((vehicle): Item => {
          const ageS = vehicle.positionAgeS + live.elapsedS;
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
    live.answer && direction
      ? `${live.answer.name} · ${direction.stops.length} 站 · 路上 ${direction.vehicles.length} 輛`
      : "",
  );
</script>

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
  {#if live.answer && direction}
    <div class="tb-tabs tabs" role="tablist">
      {#each live.answer.directions as d (d.routeId)}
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
  {#if live.answer || live.error}
    <div class="top-line">
      <UpdateStatus
        updatedAt={live.answeredAtMs}
        now={now()}
        error={live.error}
        onretry={() => live.retry()}
      />
    </div>
  {/if}
  {#if live.answer && direction}
    {#each items as item (item.key)}
      {#if item.kind === "stop"}
        <div class="tb-row stop" class:with-star={onstar}>
          <button class="pick" type="button" onclick={() => onstop(item.stop)}>
            <span class="tb-stopcol"><span class="tb-stopdot"></span></span>
            <span class="tb-row-main">
              <span class="body">{item.stop.name}</span>
              <CheckNotes eta={item.stop.eta} check={item.stop.check} />
            </span>
            <EtaCell
              eta={item.stop.eta}
              freshness={live.freshness}
              check={item.stop.check}
              aging={item.aging}
            />
          </button>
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
          <span
            class="tb-bus"
            class:is-old={freshnessOf(item.ageS * MS_PER_SECOND) !== "fresh"}
          >
            <BusIcon />{item.vehicle.plate} · {positionAge(item.ageS)}
          </span>
        </div>
      {/if}
    {/each}
  {:else if !live.error}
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
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
  }
  .with-star {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .pick {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    column-gap: inherit;
    align-items: center;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
  .message {
    margin: 0;
    padding: var(--space-4);
  }
</style>
