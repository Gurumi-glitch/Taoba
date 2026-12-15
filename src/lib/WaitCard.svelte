<script lang="ts">
  import type { Eta, Route, Vehicle } from "./bindings/ipc";
  import { ago, etaView } from "./EtaCell.svelte";
  import { now, type LiveAnswer } from "./liveAnswer.svelte";
  import Plate from "./Plate.svelte";
  import PlateLine from "./PlateLine.svelte";
  import UpdateStatus from "./UpdateStatus.svelte";
  import {
    busAgeS,
    freshBus,
    nextBehind,
    passedLine,
    progressOf,
    stopsLeft,
    stopsLeftTo,
    type Boarding,
    type Following,
    type Wait,
  } from "./wait";
  import WaitEta from "./WaitEta.svelte";
  import WaitTrack, { type Track } from "./WaitTrack.svelte";

  let {
    wait,
    live,
    boarding,
    following,
    onstops,
    onend,
  }: {
    wait: Wait;
    live: LiveAnswer<Route>;
    boarding: Boarding | null;
    following: Following;
    onstops: () => void;
    onend: () => void;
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

  const stop = $derived(boarding?.stop);
  const bus = $derived(
    freshBus({ bus: following.bus, freshness: live.freshness }),
  );
  const departedLine = $derived(
    following.departed &&
      `${following.departed.plate} 剛離開 ${wait.stopName}・`,
  );
  const old = $derived(live.freshness !== "fresh");
  const backed = $derived(boarding && bus ? { boarding, bus } : null);
  const announcement = $derived(
    stop && ANNOUNCED.includes(stop.eta.kind) ? etaView(stop.eta).big : "",
  );
  const arrived = $derived(stop?.eta.kind === "atStop");
  const passed = $derived(backed && passedLine(backed));
  const next = $derived(backed && nextBehind(backed));
  const nextLeft = $derived(next && stopsLeft(next.left));
  const track: Track | null = $derived.by(() => {
    if (!backed) return null;
    const { boarding, bus } = backed;
    const name = boarding.stop.name;
    if (arrived) {
      const dots = Math.min(boarding.index, PASSED_SHOWN_ON_ARRIVAL);
      return { dots, arrived, old, label: aged(bus, `車正在進${name}`) };
    }
    const progress = progressOf(backed);
    if (!progress || progress.left > TRACK_MAX_STOPS) return null;
    const { left } = progress;
    const label = `車在${progress.passed}之後，${stopsLeftTo({ left, name })}`;
    return { dots: left, arrived, old, label: aged(bus, label) };
  });

  function aged(bus: Vehicle, label: string): string {
    return old ? `${ago(busAgeS(bus, live.elapsedS))}，${label}` : label;
  }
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
      {#if bus}
        <span class="body-sm plate" class:old>
          <PlateLine {bus} elapsedS={live.elapsedS} />
        </span>
      {/if}
      {#if passed}
        <span class="body-sm muted">{passed}</span>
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
  <div class="follow">
    {#if departedLine}
      <span class="body-sm muted">{departedLine}</span>
    {/if}
    <button class="tb-btn is-text stops" type="button" onclick={onstops}>
      查看沿途站牌 ›
    </button>
  </div>
  {#if next}
    <div class="next">
      <span class="label muted">下一班</span>
      <span class="label plate"><Plate bus={next.vehicle} />・{nextLeft}</span>
    </div>
  {/if}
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
