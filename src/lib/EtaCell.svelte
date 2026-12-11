<!--
  The ETA of a row: big text or badge, colour and small word per state. A
  cancelled Trip shows its departure from the first Stop, the only time the
  site gives, struck through in red with 取消．首站發車; 今日停駛 carries its
  reason.
  A live ETA says 未核對 until checked and turns orange with 網站預估 when no
  vehicle backs it. Countdowns grey on `aging` data and turn into 資料過舊 on
  `stale` data.
  `aging` is the position age of the bus behind a live ETA once it is over
  60 s; the ETA then turns grey with that age under it.
-->
<script lang="ts" module>
  import type { Check, Clock, Eta } from "./bindings/ipc";

  /** How old the list's data is, against the 60 s and 5 min limits. */
  export type Freshness = "fresh" | "aging" | "stale";

  /** Data older than this fades its countdowns. */
  const AGING_MS = 60_000;
  /** Data older than this replaces its countdowns with 資料過舊. */
  const STALE_MS = 300_000;

  /** An age as riders read it: seconds under 2 minutes, then minutes. */
  export function ago(seconds: number): string {
    return seconds < 120
      ? `${seconds} 秒前`
      : `${Math.floor(seconds / 60)} 分鐘前`;
  }

  /** A bus position's age, as the rows and the route view show it. */
  export function positionAge(ageS: number): string {
    return `位置 ${ago(ageS)}`;
  }

  /** The [`Freshness`] of data last fetched `ageMs` ago. */
  export function freshnessOf(ageMs: number): Freshness {
    if (ageMs > STALE_MS) {
      return "stale";
    }
    return ageMs > AGING_MS ? "aging" : "fresh";
  }

  type EtaView = {
    state:
      | "is-live"
      | "is-doubt"
      | "is-aging"
      | "is-sched"
      | "is-cancel"
      | "is-idle";
    big: string;
    badge: boolean;
    sub: string | null;
  };

  function twoDigits(n: number): string {
    return String(n).padStart(2, "0");
  }

  /** A time of day as `HH:MM`. */
  export function clockText(clock: Clock): string {
    return `${twoDigits(clock.hour)}:${twoDigits(clock.minute)}`;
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
          big: clockText(eta),
          badge: false,
          sub: "班表．尚未發車",
        };
      case "cancelled":
        return {
          state: "is-cancel",
          big: clockText(eta.at),
          badge: false,
          sub: "取消．首站發車",
        };
      case "lastBusGone":
        return { state: "is-idle", big: "末班已過", badge: false, sub: null };
      case "suspended":
        return {
          state: "is-idle",
          big: "今日停駛",
          badge: false,
          sub: eta.reason,
        };
      case "noData":
        return { state: "is-idle", big: "無資料", badge: false, sub: null };
      default: {
        const _exhaustive: never = eta;
        return _exhaustive;
      }
    }
  }

  /**
   * Greys a countdown on `aging` data or with an `aging` position age, and
   * hides it on `stale` data.
   */
  export function agedView(
    view: EtaView,
    freshness: Freshness,
    aging: string | null,
  ): EtaView {
    if (view.state !== "is-live" && view.state !== "is-doubt") {
      return view;
    }
    if (freshness === "stale") {
      return { state: "is-aging", big: "—", badge: false, sub: "資料過舊" };
    }
    if (freshness === "aging" || aging) {
      return {
        ...view,
        state: "is-aging",
        badge: false,
        sub: aging ?? view.sub,
      };
    }
    return view;
  }
</script>

<script lang="ts">
  let {
    eta,
    freshness,
    check,
    aging = null,
  }: {
    eta: Eta;
    freshness: Freshness;
    check: Check;
    aging?: string | null;
  } = $props();

  /** Marks a live ETA with what checking it found. */
  function checked(view: EtaView): EtaView {
    if (view.state !== "is-live") {
      return view;
    }
    switch (check.kind) {
      case "unchecked":
        return { ...view, sub: "未核對" };
      case "noVehicle":
        return { ...view, state: "is-doubt", badge: false, sub: "網站預估" };
      case "backed":
        return view;
      default: {
        const _exhaustive: never = check;
        return _exhaustive;
      }
    }
  }

  const view = $derived(agedView(checked(etaView(eta)), freshness, aging));
</script>

<span class="tb-eta {view.state}">
  {#if view.badge}
    <span class="tb-badge">{view.big}</span>
  {:else}
    <span class="tb-eta-big">{view.big}</span>
  {/if}
  {#if view.sub}
    <span class="tb-eta-sub">{view.sub}</span>
  {/if}
</span>

<style>
  /* No vehicle backs the ETA: orange like the canvas's 網站預估 row. */
  .is-doubt .tb-eta-big {
    color: var(--doubt);
  }
</style>
