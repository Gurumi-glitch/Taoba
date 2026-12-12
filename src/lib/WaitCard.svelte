<script lang="ts">
  import { routeLine } from "./api";
  import type { Eta, Route, RouteLine } from "./bindings/ipc";
  import { ago, etaView, positionAge } from "./EtaCell.svelte";
  import { now, type LiveAnswer } from "./liveAnswer.svelte";
  import {
    routeBuses,
    routeShape,
    type MapBus,
    type RouteMap,
  } from "./routeMap";
  import UpdateStatus from "./UpdateStatus.svelte";
  import { nextBehind, progressOf, type Following, type Wait } from "./wait";
  import WaitEta from "./WaitEta.svelte";
  import WaitTrack, { type Track } from "./WaitTrack.svelte";

  let {
    wait,
    live,
    following,
    onstops,
    onend,
    map = $bindable(null),
  }: {
    wait: Wait;
    live: LiveAnswer<Route>;
    following: Following;
    onstops: () => void;
    onend: () => void;
    map?: RouteMap | null;
  } = $props();

  const STOP_MISSING = "這條路線現在沒有這個站牌";
  const ANNOUNCED: Eta["kind"][] = [
    "arriving",
    "atStop",
    "lastBusGone",
    "suspended",
  ];
  const TRACK_MAX_STOPS = 8;
  const PASSED_SHOWN_ON_ARRIVAL = 4;

  const direction = $derived(
    live.answer?.directions.find((d) => d.routeId === wait.routeId),
  );
  const index = $derived(
    direction?.stops.findIndex((s) => s.stopId === wait.stopId) ?? -1,
  );
  const stop = $derived(direction?.stops[index]);
  const bus = $derived(following.bus);
  const departedLine = $derived(
    following.departed &&
      `${following.departed.plate} 剛離開 ${wait.stopName}・`,
  );
  const old = $derived(live.freshness !== "fresh");
  const busAgeS = $derived(bus ? bus.positionAgeS + live.elapsedS : 0);
  const plateLine = $derived(
    bus && `車牌 ${bus.plate} · ${positionAge(busAgeS)}`,
  );
  const progress = $derived(
    direction && bus ? progressOf({ direction, index, bus }) : null,
  );
  const announcement = $derived(
    stop && ANNOUNCED.includes(stop.eta.kind) ? etaView(stop.eta).big : "",
  );
  const arrived = $derived(stop?.eta.kind === "atStop");
  const passedLine = $derived(
    !arrived &&
      progress &&
      `已過 ${progress.passed} · 還有 ${progress.left} 站`,
  );
  const nextLine = $derived.by(() => {
    const next = direction && bus && nextBehind({ direction, index, bus });
    return next && `${next.plate}・還有 ${next.left} 站`;
  });
  const track: Track | null = $derived.by(() => {
    if (!stop || !bus) return null;
    if (arrived) {
      const dots = Math.min(index, PASSED_SHOWN_ON_ARRIVAL);
      return { dots, arrived, old, label: aged(`車正在進${stop.name}`) };
    }
    if (!progress || progress.left > TRACK_MAX_STOPS) return null;
    const { passed, left } = progress;
    const label = aged(`車在${passed}之後，還有 ${left} 站到${stop.name}`);
    return { dots: left, arrived, old, label };
  });

  function aged(label: string): string {
    return old ? `${ago(busAgeS)}，${label}` : label;
  }

  let lines = $state<RouteLine[]>([]);
  const showCardWithoutLine = () => {};

  $effect(() => {
    let current = true;
    routeLine(wait.routeGroup).then((result) => {
      if (current) lines = result;
    }, showCardWithoutLine);
    return () => {
      current = false;
    };
  });

  let firstFrame: Pick<RouteMap, "bounds" | "closer"> | null = null;
  const shape = $derived.by(() => {
    if (!direction) return null;
    const next = routeShape({ direction, lines, here: wait.stopId });
    if (!firstFrame && next.bounds) {
      firstFrame = { bounds: next.bounds, closer: next.closer };
    }
    return firstFrame ? { ...next, ...firstFrame } : next;
  });
  let drawnBuses: MapBus[] = [];
  const buses = $derived.by(() => {
    const next = routeBuses({
      vehicles: bus ? [bus] : [],
      elapsedS: live.elapsedS,
      bounds: shape?.bounds ?? null,
    });
    if (JSON.stringify(next) !== JSON.stringify(drawnBuses)) {
      drawnBuses = next;
    }
    return drawnBuses;
  });

  $effect(() => {
    map = shape ? { ...shape, buses } : null;
  });
</script>

{#if live.answer || live.error}
  <UpdateStatus
    updatedAt={live.answeredAtMs}
    now={now()}
    error={live.error}
    loading={live.loading}
    onretry={() => live.retry()}
  />
{/if}
<p class="announce" role="status">{announcement}</p>
<div class="card">
  {#if stop}
    <div class="big">
      <WaitEta {stop} ageS={live.elapsedS} />
      {#if plateLine}
        <span class="body-sm plate" class:old>{plateLine}</span>
      {/if}
      {#if passedLine}
        <span class="body-sm muted">{passedLine}</span>
      {/if}
    </div>
    {#if track}
      <WaitTrack {track} />
    {/if}
  {:else if live.answer}
    <p class="body missing">{STOP_MISSING}</p>
  {:else if !live.error}
    <div aria-busy="true" aria-label="載入中">
      <span class="tb-skel skel" aria-hidden="true"></span>
    </div>
  {/if}
  {#if nextLine}
    <div class="next">
      <span class="label muted">下一班</span>
      <span class="label plate">{nextLine}</span>
    </div>
  {/if}
  <div class="follow">
    {#if departedLine}
      <span class="body-sm muted">{departedLine}</span>
    {/if}
    <button class="tb-btn is-text stops" type="button" onclick={onstops}>
      查看沿途站牌 ›
    </button>
  </div>
  <button class="tb-btn end" type="button" onclick={onend}>停止等候</button>
</div>

<style>
  .announce {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .card {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4) var(--space-4);
  }
  .big {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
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
  .missing {
    margin: 0;
    color: var(--ink);
  }
  .next {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: var(--target-min);
    border-top: 1px solid var(--line);
  }
  .skel {
    width: calc(4 * var(--space-8));
    height: 60px;
  }
  .stops {
    padding: 0;
  }
  .follow {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 var(--space-1);
  }
  .end {
    width: 100%;
  }
</style>
