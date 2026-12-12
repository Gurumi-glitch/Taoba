<script lang="ts">
  import type { TimetableDay } from "./bindings/ipc";
  import { twoDigits } from "./EtaCell.svelte";
  import { now } from "./liveAnswer.svelte";
  import { byHour, nextDeparture, taipeiMinuteOfDay } from "./timetable";

  const DAY_NAMES = ["今天", "明天"];
  const WEEKDAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];

  let {
    routeNo,
    destination,
    origin,
    days,
    onback,
  }: {
    routeNo: string;
    destination: string;
    origin: string;
    days: TimetableDay[];
    onback: () => void;
  } = $props();

  let shown = $state(0);

  const labels = $derived(
    days.map(
      (d, i) => `${DAY_NAMES[i]}（週${WEEKDAY_NAMES[d.weekday - 1] ?? ""}）`,
    ),
  );
  const departures = $derived(days[shown]?.departures ?? []);
  const hours = $derived(byHour(departures));
  const next = $derived(
    shown === 0 ? nextDeparture(departures, taipeiMinuteOfDay(now())) : null,
  );
  const hint = $derived(
    departures.length > 0
      ? `這是起站${origin}的發車時間，不是你這站的到站時間。共 ${departures.length} 班。`
      : `${DAY_NAMES[shown]}沒有班次。`,
  );

  function isGone(index: number): boolean {
    return next !== null && (next === -1 || index < next);
  }
</script>

<div class="tb-viewhead">
  <button
    class="tb-iconbtn"
    type="button"
    aria-label="回到路線 {routeNo}"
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
  <span class="tb-pill is-selected">{routeNo}</span>
  <div class="text">
    <h1 class="title">時刻表</h1>
    <div class="caption muted">往 {destination} · 起站{origin}</div>
  </div>
</div>
<div class="intro">
  <div class="tb-seg" role="radiogroup" aria-label="日期">
    {#each labels as label, i (label)}
      <button
        class="tb-seg-opt"
        type="button"
        role="radio"
        aria-checked={i === shown}
        onclick={() => (shown = i)}
      >
        {label}
      </button>
    {/each}
  </div>
  <p class="tb-hint">{hint}</p>
</div>
{#each hours as row (row.hour)}
  <div class="hour">
    <span class="hour-label">{twoDigits(row.hour)}</span>
    <span class="minutes">
      {#each row.departures as d (d.index)}
        <span
          class:past={isGone(d.index)}
          class:next={d.index === next}
          aria-current={d.index === next ? "time" : undefined}
        >
          {twoDigits(d.minute)}
        </span>
      {/each}
    </span>
  </div>
{/each}

<style>
  .text {
    flex: 1;
    min-width: 0;
    padding-left: var(--space-1);
  }
  h1 {
    margin: 0;
  }
  .muted {
    color: var(--ink-muted);
  }
  .intro {
    padding: var(--space-3) var(--space-4) 0;
  }
  .hour {
    display: grid;
    grid-template-columns: 40px 1fr;
    align-items: center;
    min-height: var(--target-min);
    padding: 0 var(--space-4);
    border-bottom: 1px solid var(--line);
    font-size: 17px;
    line-height: 24px;
    font-variant-numeric: tabular-nums;
  }
  .hour-label {
    color: var(--ink-muted);
    font-size: 15px;
  }
  .minutes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-3);
  }
  .past {
    color: var(--idle);
  }
  .next {
    padding: 0 var(--space-1);
    border-radius: var(--radius-sm);
    background: var(--tint);
    color: var(--on-tint);
    font-weight: 700;
  }
</style>
