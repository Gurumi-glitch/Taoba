<script lang="ts" module>
  import type { Eta, Row } from "./bindings/ipc";

  /** How old the list's data is, against the 60 s and 5 min limits. */
  export type Freshness = "fresh" | "aging" | "stale";

  /** Data older than this fades its countdowns. */
  const AGING_MS = 60_000;
  /** Data older than this replaces its countdowns with 資料過舊. */
  const STALE_MS = 300_000;

  /** The [`Freshness`] of data last fetched `ageMs` ago. */
  export function freshnessOf(ageMs: number): Freshness {
    if (ageMs > STALE_MS) {
      return "stale";
    }
    return ageMs > AGING_MS ? "aging" : "fresh";
  }

  type EtaView = {
    state: "is-live" | "is-aging" | "is-sched" | "is-idle";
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
    freshness,
    letter = null,
    selected = false,
  }: {
    row: Row;
    freshness: Freshness;
    /** The row's Pole letter; `null` at a Station with one Pole. */
    letter?: string | null;
    /** Whether the row's Pole is the one picked on the map. */
    selected?: boolean;
  } = $props();

  /** Greys a countdown on old data, and hides it on stale data. */
  function aged(view: EtaView, freshness: Freshness): EtaView {
    if (view.state !== "is-live" || freshness === "fresh") {
      return view;
    }
    if (freshness === "stale") {
      return { state: "is-aging", big: "—", badge: false, sub: "資料過舊" };
    }
    return { ...view, state: "is-aging", badge: false };
  }

  const view = $derived(aged(etaView(row.eta), freshness));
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
