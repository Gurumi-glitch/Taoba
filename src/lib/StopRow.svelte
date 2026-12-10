<script lang="ts" module>
  import type { Eta, Row } from "./bindings/ipc";

  type EtaView = {
    state: "is-live" | "is-sched" | "is-idle";
    big: string;
    badge: boolean;
    sub: string | null;
  };

  function twoDigits(n: number): string {
    return String(n).padStart(2, "0");
  }

  /** The big text, small word and colour of each ETA state. */
  export function etaView(eta: Eta): EtaView {
    switch (eta.kind) {
      case "minutes":
        return {
          state: "is-live",
          big: `${eta.value} 分`,
          badge: false,
          sub: null,
        };
      case "arriving":
        return { state: "is-live", big: "即將進站", badge: true, sub: null };
      case "atStop":
        return { state: "is-live", big: "進站中", badge: true, sub: null };
      case "scheduled":
        return {
          state: "is-sched",
          big: `${twoDigits(eta.hour)}:${twoDigits(eta.minute)}`,
          badge: false,
          sub: "班表．尚未發車",
        };
      case "lastBusGone":
        return { state: "is-idle", big: "末班已過", badge: false, sub: null };
      case "suspended":
        return { state: "is-idle", big: "今日停駛", badge: false, sub: null };
      case "noData":
        return { state: "is-idle", big: "無資料", badge: false, sub: null };
      default: {
        const _exhaustive: never = eta;
        return _exhaustive;
      }
    }
  }
</script>

<script lang="ts">
  let {
    row,
    letter = null,
    selected = false,
  }: {
    row: Row;
    /** The row's Pole letter; `null` at a Station with one Pole. */
    letter?: string | null;
    /** Whether the row's Pole is the one picked on the map. */
    selected?: boolean;
  } = $props();

  const view = $derived(etaView(row.eta));
  const destination = $derived(`往 ${row.destination}`);
</script>

<div class="tb-row" class:with-pole={letter}>
  <span class="tb-pill">{row.routeNo}</span>
  {#if letter}
    <span
      class="tb-pole"
      class:is-selected={selected}
      aria-label="站牌柱 {letter}"
    >
      {letter}
    </span>
  {/if}
  <div class="tb-row-main">
    <span class="tb-dest">{destination}</span>
  </div>
  <div class="tb-eta {view.state}">
    {#if view.badge}
      <span class="tb-badge">{view.big}</span>
    {:else}
      <span class="tb-eta-big">{view.big}</span>
    {/if}
    {#if view.sub}
      <span class="tb-eta-sub">{view.sub}</span>
    {/if}
  </div>
</div>

<style>
  .with-pole {
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    column-gap: var(--space-2);
  }
</style>
