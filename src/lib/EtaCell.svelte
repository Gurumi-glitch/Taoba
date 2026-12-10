<!--
  The ETA of a row: big text or badge, colour and small word per state.
  `aging` is the position age of the bus behind a live ETA once it is over
  60 s; the ETA then turns grey with that age under it.
-->
<script lang="ts">
  import type { Eta } from "./bindings/ipc";

  let { eta, aging = null }: { eta: Eta; aging?: string | null } = $props();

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
  function etaView(eta: Eta): EtaView {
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

  const live = $derived(etaView(eta));
  const view = $derived(
    aging && live.state === "is-live"
      ? { state: "is-aging", big: live.big, badge: false, sub: aging }
      : live,
  );
</script>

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
