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

  export const ROUTE_REFRESH_MS = 20_000;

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
  import SkeletonRows from "./SkeletonRows.svelte";
  import { taipeiDate } from "./timetable";
  import type { OpenedTimetable } from "./TimetableView.svelte";
  import TimesRow, { type Times } from "./TimesRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";
  import { isWaitingAt, type Wait } from "./wait";

  const PICK_HINT = "點下方站牌，選你上車的站";

  let {
    target,
    shown = $bindable(null),
    map = $bindable(null),
    onstop = () => {},
    ontimetable = () => {},
    wait = null,
    onwait = () => {},
  }: {
    target: Omit<RouteTarget, "backTo">;
    shown?: Route | null;
    map?: RouteMap | null;
    onstop?: (stop: RouteStop) => void;
    ontimetable?: (opened: OpenedTimetable) => void;
    wait?: Wait | null;
    onwait?: (next: Wait) => void;
  } = $props();

  const live = new LiveAnswer<Route>();
  let lines = $state<RouteLine[]>([]);
  const showListWithoutLine = () => {};
  const group = $derived(target.routeGroup);

  $effect(() => {
    let current = true;
    const stop = live.start(
      (priority) => route(group, priority),
      ROUTE_REFRESH_MS,
    );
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

  type Frame = Pick<RouteMap, "bounds" | "closer"> & { routeId: RouteId };
  let firstFrame: Frame | null = null;
  const shape = $derived.by(() => {
    if (!direction) return null;
    const { routeId } = direction;
    const next = routeShape({ direction, lines, here: target.fromStop });
    if (firstFrame?.routeId !== routeId && next.bounds) {
      firstFrame = { routeId, bounds: next.bounds, closer: next.closer };
    }
    if (firstFrame?.routeId !== routeId) return next;
    return { ...next, bounds: firstFrame.bounds, closer: firstFrame.closer };
  });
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

  type StopItem = {
    kind: "stop";
    key: string;
    stop: RouteStop;
    aging: string | null;
  };
  type Item =
    StopItem | { kind: "bus"; key: string; vehicle: Vehicle; ageS: number };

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
      const item: Item = { kind: "stop", key: `stop:${i}`, stop, aging };
      return [item, ...buses];
    });
  });

  let picked = $state<StopId | null>(null);
  const mine = $derived(
    items.find(
      (i): i is StopItem =>
        i.kind === "stop" && i.stop.stopId === (picked ?? target.fromStop),
    ),
  );
  const next: Omit<Wait, "date"> | null = $derived(
    mine && direction
      ? {
          routeGroup: target.routeGroup,
          routeId: direction.routeId,
          routeNo: target.routeNo,
          stopId: mine.stop.stopId,
          stopName: mine.stop.name,
          destination: direction.destination,
        }
      : null,
  );
  const waitButton = $derived.by(() => {
    if (next && isWaitingAt(wait, next)) {
      return { label: "等候中 ›", primary: false };
    }
    return { label: next && wait ? "改等這站" : "在這等車", primary: true };
  });

  function startWait(): void {
    if (next) onwait({ ...next, date: taipeiDate(Date.now()) });
  }

  function pick(stop: RouteStop): void {
    picked = stop.stopId;
    onstop(stop);
  }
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
    <section class="mine" aria-label="我這站">
      <div class="mine-name">
        <span class="tb-dest">我這站</span>
        {#if mine}
          <span class="heading name">{mine.stop.name}</span>
        {:else}
          <span class="body name">{PICK_HINT}</span>
        {/if}
      </div>
      {#if mine}
        <div class="mine-eta">
          <EtaCell
            eta={mine.stop.eta}
            ageS={live.elapsedS}
            check={mine.stop.check}
            aging={mine.aging}
          />
        </div>
      {/if}
      <button
        class="tb-btn"
        class:is-primary={waitButton.primary}
        type="button"
        disabled={!next}
        onclick={startWait}
      >
        {waitButton.label}
      </button>
    </section>
    {#each items as item (item.key)}
      {#if item.kind === "stop"}
        {@const here = item.stop.stopId === target.fromStop}
        <div class="tb-row stop" class:is-here={here}>
          <button class="pick" type="button" onclick={() => pick(item.stop)}>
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
  .mine {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    background: var(--surface-sunken);
    border-bottom: 1px solid var(--line);
  }
  .mine-name {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }
  .mine-eta :global(.tb-eta) {
    align-items: flex-start;
    margin: 0;
    padding: 0;
    min-height: 0;
  }
  .mine-eta :global(.tb-eta .tb-eta-big) {
    font-size: 34px;
    line-height: 40px;
  }
  .stop {
    grid-template-columns: minmax(0, 1fr);
    align-items: center;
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
