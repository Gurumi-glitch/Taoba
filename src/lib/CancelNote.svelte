<script lang="ts">
  import type { Eta } from "./bindings/ipc";
  import { clockText, FIRST_STOP } from "./EtaCell.svelte";

  let { eta }: { eta: Eta } = $props();

  const note = $derived.by(() => {
    if (eta.kind !== "cancelled") return null;
    const clock = clockText(eta.next);
    const next = eta.nextIsFirstStop
      ? `下一班 ${clock}（${FIRST_STOP}）`
      : `下一班 ${clock}（班表）`;
    return eta.reason ? `原因：${eta.reason}．${next}` : next;
  });
</script>

{#if note}
  <span class="tb-note is-cancel note">
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="10"></circle>
      <path d="m15 9-6 6"></path>
      <path d="m9 9 6 6"></path>
    </svg>
    {note}
  </span>
{/if}

<style>
  .note {
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
</style>
