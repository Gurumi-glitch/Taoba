<script lang="ts" module>
  import type { TimetableDay } from "./bindings/ipc";

  export type OpenedTimetable = {
    days: TimetableDay[];
    origin: string;
    destination: string;
  };
</script>

<script lang="ts">
  import { twoDigits } from "./EtaCell.svelte";
  import { now } from "./liveAnswer.svelte";
  import {
    byHour,
    nextDeparture,
    noDepartures,
    taipeiMinuteOfDay,
  } from "./timetable";

  const DAY_NAMES = ["今天", "明天"];
  const WEEKDAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];

  let { days, origin }: Pick<OpenedTimetable, "days" | "origin"> = $props();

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
      : `${noDepartures(DAY_NAMES[shown] ?? "")}。`,
  );

  function isGone(index: number): boolean {
    return next !== null && (next === -1 || index < next);
  }
</script>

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
  <div class="hour body">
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
