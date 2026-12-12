<script lang="ts">
  import type { Layout } from "./MapView.svelte";
  import { toward } from "./RouteView.svelte";
  import type { OpenedTimetable } from "./TimetableView.svelte";
  import ViewHead from "./ViewHead.svelte";

  let {
    routeNo,
    timetable,
    layout,
    onback,
  }: {
    routeNo: string;
    timetable: OpenedTimetable;
    layout?: Layout;
    onback?: () => void;
  } = $props();

  const backLabel = $derived(`回到路線 ${routeNo}`);
  const caption = $derived(
    `${toward(timetable.destination)} · 起站${timetable.origin}`,
  );
</script>

<ViewHead {backLabel} {layout} {onback} title="時刻表" {caption}>
  {#snippet lead()}
    <span class="tb-pill is-selected">{routeNo}</span>
  {/snippet}
</ViewHead>
