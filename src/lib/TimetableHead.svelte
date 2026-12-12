<script lang="ts">
  import { toward } from "./RouteView.svelte";
  import type { OpenedTimetable } from "./TimetableView.svelte";

  let {
    routeNo,
    timetable,
    onback,
  }: {
    routeNo: string;
    timetable: OpenedTimetable;
    onback?: () => void;
  } = $props();

  const caption = $derived(
    `${toward(timetable.destination)} · 起站${timetable.origin}`,
  );
</script>

<div class="tb-viewhead" class:no-back={!onback}>
  {#if onback}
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
  {/if}
  <span class="tb-pill is-selected">{routeNo}</span>
  <div class="text">
    <h1 class="title">時刻表</h1>
    <div class="caption muted">{caption}</div>
  </div>
</div>

<style>
  .no-back {
    padding: var(--space-2) var(--space-4);
  }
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
</style>
