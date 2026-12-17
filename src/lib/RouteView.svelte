<script lang="ts" module>
  import type { Row, StopId } from "./bindings/ipc";

  export type RouteTarget = Pick<
    Row,
    "routeGroup" | "routeId" | "leg" | "routeNo"
  > & {
    backTo: string;
    fromStop?: StopId;
  };

  export const ROUTE_REFRESH_MS = 20_000;

  export function toward(destination: string): string {
    return `往 ${destination}`;
  }
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { route, timetable } from "./api";
  import type { Route, RouteStop, Timetable, Vehicle } from "./bindings/ipc";
  import BusIcon from "./BusIcon.svelte";
  import CheckNotes from "./CheckNotes.svelte";
  import { directionOf, routeVehicles } from "./direction";
  import EtaCell, { freshnessOf, positionAge } from "./EtaCell.svelte";
  import { LiveAnswer, now, type Kept } from "./liveAnswer.svelte";
  import { liveRouteMap } from "./liveRouteMap.svelte";
  import Plate from "./Plate.svelte";
  import PlateLine from "./PlateLine.svelte";
  import { pollCommand, type Poller } from "./poll";
  import type { RouteMap } from "./routeMap";
  import SkeletonRows from "./SkeletonRows.svelte";
  import { taipeiDate } from "./timetable";
  import type { OpenedTimetable } from "./TimetableView.svelte";
  import TimesRow, { type Times } from "./TimesRow.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { MS_PER_SECOND } from "./units";
  import {
    backingBus,
    boardingOf,
    freshBus,
    isWaitingAt,
    passedLine,
    type Wait,
  } from "./wait";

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
    onwait?: (next: Wait, shown: Kept<Route>) => void;
  } = $props();

  const live = new LiveAnswer<Route>();
  const group = $derived(target.routeGroup);

  $effect(() =>
    live.start((priority) => route(group, priority), ROUTE_REFRESH_MS),
  );

  $effect(() => {
    shown = live.answer;
  });

  let week = $state<
    { kind: "found"; timetable: Timetable } | Exclude<Times, { kind: "found" }>
  >({ kind: "loading" });

  let timetablePoller: Poller | undefined;

  $effect(() => {
    const asked = group;
    week = { kind: "loading" };
    let kept: { date: string; timetable: Timetable } | null = null;
    const ofToday = async () => {
      const date = taipeiDate(Date.now());
      if (kept?.date === date) return kept;
      return { date, timetable: await timetable({ group: asked, date }) };
    };
    const poller = untrack(() =>
      pollCommand(ofToday, ROUTE_REFRESH_MS, {
        answer: (found) => {
          if (found === kept) return;
          kept = found;
          week = { kind: "found", timetable: found.timetable };
        },
        error: (err) => (week = { kind: "failed", message: err.message }),
      }),
    );
    timetablePoller = poller;
    return poller.stop;
  });

  function refresh(): void {
    live.retry();
    timetablePoller?.now();
  }

  const direction = $derived(live.answer && directionOf(live.answer, target));

  const times: Times = $derived.by(() => {
    if (week.kind !== "found") return week;
    const id = direction?.routeId;
    const found = week.timetable.directions.find((d) => d.routeId === id);
    return { kind: "found", days: found?.days ?? [] };
  });
  const origin = $derived(
    live.answer?.directions.find((d) => d.routeId === direction?.routeId)
      ?.stops[0]?.name ?? "",
  );

  function openTimetable(): void {
    if (times.kind !== "found" || !direction) return;
    const { destination } = direction;
    ontimetable({ days: times.days, origin, destination });
  }

  const drawn = liveRouteMap(() => ({
    group,
    direction: direction ?? null,
    here: target.fromStop,
    vehicles: direction?.vehicles ?? [],
    elapsedS: live.elapsedS,
  }));

  $effect(() => {
    map = drawn.current;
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
    if (!direction || !live.answer) return [];
    const ages = new Map(
      routeVehicles(live.answer).map((v) => [
        v.plate,
        v.positionAgeS + live.elapsedS,
      ]),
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
          leg: direction.leg,
          routeNo: target.routeNo,
          stopId: mine.stop.stopId,
          stopName: mine.stop.name,
          destination: direction.destination,
        }
      : null,
  );
  const backed = $derived.by(() => {
    const boarding = live.answer && next && boardingOf(live.answer, next);
    if (!boarding) return null;
    const { freshness } = live;
    const bus = freshBus({ bus: backingBus(boarding), freshness });
    return bus && { boarding, bus };
  });
  const minePassed = $derived(backed && passedLine(backed));
  const waitButton = $derived.by(() => {
    if (next && isWaitingAt(wait, next)) {
      return { label: "等候中 ›", primary: false };
    }
    return { label: next && wait ? "改等這站" : "在這等車", primary: true };
  });

  function startWait(): void {
    if (!next) return;
    const { answer, answeredAtMs } = live;
    onwait({ ...next, date: taipeiDate(Date.now()) }, { answer, answeredAtMs });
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
      onretry={refresh}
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
            aging={backed ? null : mine.aging}
          />
          {#if backed}
            <div class="mine-bus">
              <span
                class="body-sm plate"
                class:old={live.freshness !== "fresh"}
              >
                <PlateLine bus={backed.bus} elapsedS={live.elapsedS} />
              </span>
              {#if minePassed}
                <span class="body-sm muted">{minePassed}</span>
              {/if}
            </div>
          {/if}
        </div>
      {/if}
    </section>
    <div class="wait-bar">
      <button
        class="tb-btn"
        class:is-primary={waitButton.primary}
        type="button"
        disabled={!next}
        onclick={startWait}
      >
        {waitButton.label}
      </button>
    </div>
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
            <BusIcon /><Plate bus={item.vehicle} /> · {positionAge(item.ageS)}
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
    padding: var(--space-3) var(--space-4) 0;
    background: var(--surface-sunken);
  }
  .wait-bar {
    position: sticky;
    top: 0;
    z-index: 1;
    display: flex;
    flex-direction: column;
    padding: var(--space-2) var(--space-4) var(--space-3);
    background: var(--surface-sunken);
    border-bottom: 1px solid var(--line);
  }
  .mine-name {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
  }
  .mine-eta {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .mine-bus {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }
  .plate {
    color: var(--ink);
  }
  .plate.old {
    color: var(--idle);
  }
  .muted {
    color: var(--ink-muted);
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
