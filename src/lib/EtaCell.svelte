<script lang="ts" module>
  import type { Check, Clock, Eta } from "./bindings/ipc";
  import { MS_PER_MINUTE, MS_PER_SECOND, SECONDS_PER_MINUTE } from "./units";

  export type Freshness = "fresh" | "aging" | "stale";

  const AGING_MS = 60_000;
  const STALE_MS = 300_000;
  const AGO_IN_SECONDS_UNDER_S = 2 * SECONDS_PER_MINUTE;

  export function ago(seconds: number): string {
    return seconds < AGO_IN_SECONDS_UNDER_S
      ? `${seconds} 秒前`
      : `${Math.floor(seconds / SECONDS_PER_MINUTE)} 分鐘前`;
  }

  export function dataAge(ageS: number): string {
    return `${ago(ageS)}的資料`;
  }

  export const TIMES_HIDDEN = `超過 ${STALE_MS / MS_PER_MINUTE} 分鐘沒更新的不顯示時間`;

  export function positionAge(ageS: number): string {
    return `位置 ${ago(ageS)}`;
  }

  export function freshnessOf(ageMs: number): Freshness {
    if (ageMs > STALE_MS) {
      return "stale";
    }
    return ageMs > AGING_MS ? "aging" : "fresh";
  }

  export type EtaView = {
    state:
      | "is-live"
      | "is-doubt"
      | "is-stale"
      | "is-sched"
      | "is-firststop"
      | "is-headway"
      | "is-cancel"
      | "is-idle";
    big: string;
    badge: boolean;
    sub: string | null;
  };

  export const FIRST_STOP = "首站發車";

  export function twoDigits(n: number): string {
    return String(n).padStart(2, "0");
  }

  export function clockText(clock: Clock): string {
    return `${twoDigits(clock.hour)}:${twoDigits(clock.minute)}`;
  }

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
      case "firstStop":
        return {
          state: "is-firststop",
          big: clockText(eta),
          badge: false,
          sub: FIRST_STOP,
        };
      case "headway":
        return {
          state: "is-headway",
          big: `每 ${eta.minutes} 分`,
          badge: false,
          sub: "網站只給班距",
        };
      case "cancelled":
        return {
          state: "is-cancel",
          big: clockText(eta.at),
          badge: false,
          sub: `取消．${FIRST_STOP}`,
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

  export function checkedView(view: EtaView, check: Check): EtaView {
    if (view.state !== "is-live") {
      return view;
    }
    switch (check.kind) {
      case "unchecked":
      case "backed":
        return view;
      case "noVehicle":
        return { ...view, state: "is-doubt", badge: false, sub: "網站預估" };
      default: {
        const _exhaustive: never = check;
        return _exhaustive;
      }
    }
  }

  export function agedView(
    view: EtaView,
    ageS: number,
    aging: string | null,
  ): EtaView | null {
    if (view.state !== "is-live" && view.state !== "is-doubt") {
      return view;
    }
    const freshness = freshnessOf(ageS * MS_PER_SECOND);
    if (freshness === "stale") {
      return null;
    }
    if (freshness === "aging" || aging) {
      return { ...view, state: "is-stale", sub: aging ?? dataAge(ageS) };
    }
    return view;
  }
</script>

<script lang="ts">
  let {
    eta,
    ageS,
    check,
    aging = null,
    open = false,
    ontoggle,
  }: {
    eta: Eta;
    ageS: number;
    check: Check;
    aging?: string | null;
    open?: boolean;
    ontoggle?: () => void;
  } = $props();

  const view = $derived(
    agedView(checkedView(etaView(eta), check), ageS, aging),
  );
  const label = $derived(
    view && [view.big, view.sub].filter(Boolean).join(" ") + "，看證據",
  );
</script>

{#snippet cell(view: EtaView)}
  {#if view.badge}
    <span class="tb-badge">{view.big}</span>
  {:else}
    <span class="tb-eta-big">{view.big}</span>
  {/if}
  {#if view.sub || ontoggle}
    <span class="tb-eta-sub">
      {view.sub ?? ""}
      {#if ontoggle}
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="2"
          stroke-linecap="round"
          stroke-linejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6"></path>
        </svg>
      {/if}
    </span>
  {/if}
{/snippet}

{#if view && ontoggle}
  <button
    class="tb-eta {view.state}"
    type="button"
    aria-expanded={open}
    aria-label={label}
    onclick={ontoggle}
  >
    {@render cell(view)}
  </button>
{:else if view}
  <span class="tb-eta {view.state}">{@render cell(view)}</span>
{:else}
  <span class="tb-skel is-eta skel-eta" aria-hidden="true"></span>
{/if}

<style>
  .skel-eta {
    width: calc(2 * var(--space-8));
  }
  .is-doubt .tb-eta-big {
    color: var(--doubt);
  }
  .is-cancel .tb-eta-sub {
    width: min-content;
    margin-left: auto;
    white-space: normal;
    word-break: keep-all;
  }
</style>
