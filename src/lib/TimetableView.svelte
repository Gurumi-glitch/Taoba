<script lang="ts" module>
  import type { RouteGroup, RouteId } from "./bindings/ipc";

  export type OpenedTimetable = {
    routeId: RouteId;
    origin: string;
    destination: string;
  };
</script>

<script lang="ts">
  import { untrack } from "svelte";
  import { twoDigits } from "./EtaCell.svelte";
  import { now } from "./liveAnswer.svelte";
  import type { LiveTimetable } from "./liveTimetable.svelte";
  import Segmented from "./Segmented.svelte";
  import TimesRow, { type Times } from "./TimesRow.svelte";
  import {
    byHour,
    daysBetween,
    nextDeparture,
    noDepartures,
    taipeiDate,
    taipeiMinuteOfDay,
  } from "./timetable";

  const DAY_NAMES = ["今天", "明天"];
  const WEEKDAY_NAMES = ["一", "二", "三", "四", "五", "六", "日"];

  let {
    week,
    group,
    routeId,
    origin,
  }: Pick<OpenedTimetable, "routeId" | "origin"> & {
    week: LiveTimetable;
    group: RouteGroup;
  } = $props();

  $effect(() => week.start(group));

  const today = $derived(taipeiDate(now()));
  const loaded = $derived(week.daysFrom({ routeId, today }));
  const days = $derived(loaded ?? []);

  let chosen = $state({ index: 0, on: untrack(() => today) });
  const shown = $derived(
    Math.max(0, chosen.index - daysBetween({ from: chosen.on, to: today })),
  );

  const options = $derived(
    days.map((d, i) => ({
      id: i,
      name: `${DAY_NAMES[i]}（週${WEEKDAY_NAMES[d.weekday - 1] ?? ""}）`,
    })),
  );
  const departures = $derived(days[shown]?.departures ?? []);
  const hours = $derived(byHour(departures));
  const next = $derived(
    shown === 0 ? nextDeparture(departures, taipeiMinuteOfDay(now())) : null,
  );
  const failed: Times | null = $derived(
    week.error && { kind: "failed", message: week.error.message },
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

{#if failed}
  <TimesRow
    times={failed}
    {origin}
    onopen={() => {}}
    retrying={week.loading}
    onretry={() => week.retry()}
  />
{/if}
{#if loaded}
  <div class="intro">
    <Segmented
      label="日期"
      {options}
      chosen={shown}
      onchoose={(index) => (chosen = { index, on: today })}
    />
    <p class="tb-hint">{hint}</p>
  </div>
{/if}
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
