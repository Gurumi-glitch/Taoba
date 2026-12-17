<script lang="ts">
  import type { RouteStop } from "./bindings/ipc";
  import CancelNote from "./CancelNote.svelte";
  import { agedView, checkedView, etaView } from "./EtaCell.svelte";

  let { stop, ageS }: { stop: RouteStop; ageS: number } = $props();

  const UNCHECKED = "網站預估，尚未核對車輛位置";
  const SCHEDULED = "依班表";

  const view = $derived(
    agedView(checkedView(etaView(stop.eta), stop.check), ageS, null),
  );
  const beside = $derived.by(() => {
    switch (view?.state) {
      case "is-sched":
        return { text: SCHEDULED, tone: "muted" };
      case "is-firststop":
        return { text: view.sub, tone: "doubt" };
      default:
        return null;
    }
  });
  const unchecked = $derived(
    stop.check.kind === "unchecked" && view?.state === "is-live",
  );
</script>

{#if view}
  <div class="line">
    <span class={["tb-eta", "hero", !unchecked && view.state]}>
      {#if view.badge}
        <span class="tb-badge scaled">{view.big}</span>
      {:else}
        <span class="tb-eta-big scaled">{view.big}</span>
      {/if}
      {#if view.sub && !beside}
        <span class="tb-eta-sub">{view.sub}</span>
      {/if}
    </span>
    {#if beside}
      <span class={["label", beside.tone]}>{beside.text}</span>
    {/if}
  </div>
  <CancelNote eta={stop.eta} />
  {#if unchecked}
    <span class="tb-note is-doubt" role="note">
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path
          d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
        ></path>
        <path d="M12 9v4"></path>
        <path d="M12 17h.01"></path>
      </svg>
      {UNCHECKED}
    </span>
  {/if}
{:else}
  <span class="tb-skel skel" aria-hidden="true"></span>
{/if}

<style>
  .hero {
    align-items: flex-start;
    margin: 0;
    padding: 0;
    min-height: 0;
    cursor: default;
  }
  .line {
    display: flex;
    align-items: center;
    gap: var(--space-3);
  }
  .tb-eta.hero .tb-eta-big.scaled {
    font-size: 56px;
    line-height: 60px;
  }
  .tb-eta.hero .tb-badge.scaled {
    padding: 0 var(--space-3);
    font-size: 40px;
    line-height: 56px;
  }
  .tb-eta.hero.is-idle .tb-eta-big.scaled,
  .tb-eta.hero.is-headway .tb-eta-big.scaled {
    font-size: 40px;
    line-height: 52px;
  }
  .tb-eta.hero.is-sched .tb-eta-big.scaled,
  .tb-eta.hero.is-firststop .tb-eta-big.scaled,
  .tb-eta.hero.is-cancel .tb-eta-big.scaled {
    padding: 0 var(--space-2);
    font-size: 40px;
    line-height: 48px;
  }
  .muted {
    color: var(--ink-muted);
  }
  .doubt {
    color: var(--doubt);
  }
  .skel {
    width: calc(4 * var(--space-8));
    height: 60px;
  }
</style>
