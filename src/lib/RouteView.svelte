<script lang="ts" module>
  import type { Direction, Route, RouteId, Row, StopId } from "./bindings/ipc";

  export type RouteTarget = Pick<Row, "routeGroup" | "routeId" | "routeNo"> & {
    backTo: string;
    fromStop?: StopId;
  };

  export function directionOf(
    route: Route,
    id: RouteId,
  ): Direction | undefined {
    return (
      route.directions.find((d) => d.routeId === id) ?? route.directions[0]
    );
  }

  export function toward(destination: string): string {
    return `往 ${destination}`;
  }
</script>

<script lang="ts">
  import { commandErrorOf, route, routeLine, timetable } from "./api";
  import type {
    RouteLine,
    RouteStop,
    Timetable,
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
  import SkeletonRows from "./SkeletonRows.svelte";
  import { taipeiDate } from "./timetable";
  import type { OpenedTimetable } from "./TimetableView.svelte";
  import TimesRow, { type Times } from "./TimesRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";

  const REFRESH_MS = 20_000;

  let {
    target,
    shown = $bindable(null),
    map = $bindable(null),
    isStarred = () => false,
    onstar,
    onstop = () => {},
    ontimetable = () => {},
  }: {
    target: Omit<RouteTarget, "backTo">;
    shown?: Route | null;
    map?: RouteMap | null;
    isStarred?: (stop: StarTarget) => boolean;
    onstar?: (stop: StarTarget) => void;
    onstop?: (stop: RouteStop) => void;
    ontimetable?: (opened: OpenedTimetable) => void;
  } = $props();

  const live = new LiveAnswer<Route>();
  let lines = $state<RouteLine[]>([]);
  const showListWithoutLine = () => {};
  const group = $derived(target.routeGroup);

  $effect(() => {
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

  $effect(() => {
    shown = live.answer;
  });

  let week = $state<
    { kind: "found"; timetable: Timetable } | Exclude<Times, { kind: "found" }>
  >({ kind: "loading" });

  $effect(() => {
    let current = true;
    week = { kind: "loading" };
    timetable({ group, date: taipeiDate(Date.now()) }).then(
      (found) => {
        if (current) week = { kind: "found", timetable: found };
      },
      (err: unknown) => {
        if (current)
          week = { kind: "failed", message: commandErrorOf(err).message };
      },
    );
    return () => {
      current = false;
    };
  });

  const direction = $derived(
    live.answer && directionOf(live.answer, target.routeId),
  );

  const times: Times = $derived.by(() => {
    if (week.kind !== "found") return week;
    const id = direction?.routeId;
    const found = week.timetable.directions.find((d) => d.routeId === id);
    return { kind: "found", days: found?.days ?? [] };
  });
  const origin = $derived(direction?.stops[0]?.name ?? "");

  function openTimetable(): void {
    if (times.kind !== "found" || !direction) return;
    const { destination } = direction;
    ontimetable({ days: times.days, origin, destination });
  }

  const shape = $derived(
    direction ? routeShape({ direction, lines, here: target.fromStop }) : null,
  );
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
</script>

<div class="route">
  {#if direction}
    <TimesRow {times} {origin} onopen={openTimetable} />
  {/if}
  {#if live.answer || live.error}
    <UpdateStatus
      updatedAt={live.answeredAtMs}
      now={now()}
      error={live.error}
      loading={live.loading}
      onretry={() => live.retry()}
    />
  {/if}
  {#if live.answer && direction}
    {#each items as item (item.key)}
      {#if item.kind === "stop"}
        {@const here = item.stop.stopId === target.fromStop}
        <div class="tb-row stop" class:with-star={onstar} class:is-here={here}>
          <button class="pick" type="button" onclick={() => onstop(item.stop)}>
            <span class="dot">
              <span
                class="tb-stopdot"
                class:is-route={!here}
                class:is-here={here}
              ></span>
            </span>
            <span class="tb-row-main">
              <span class="body name">{item.stop.name}</span>
              {#if here}
                <span class="tb-dest">你點進來的站</span>
              {/if}
              <CheckNotes eta={item.stop.eta} check={item.stop.check} />
            </span>
            <EtaCell
              eta={item.stop.eta}
              ageS={live.elapsedS}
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
        <div class="tb-busline busline">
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
    <SkeletonRows />
  {/if}
</div>

<style>
  .stop {
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
  }
  .with-star {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .route {
    --dot-col: 24px;
  }
  .stop.is-here {
    background: var(--surface-sunken);
  }
  .stop.is-here .name {
    font-weight: 700;
  }
  .name {
    color: var(--ink);
  }
  .dot {
    display: flex;
    justify-content: center;
  }
  .busline {
    padding-left: calc(var(--space-4) + var(--dot-col) + var(--space-3));
  }
  .pick {
    display: grid;
    grid-template-columns: var(--dot-col) minmax(0, 1fr) auto;
    column-gap: inherit;
    align-items: center;
    margin: calc(-1 * var(--space-3)) 0;
    padding: var(--space-3) 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
</style>
