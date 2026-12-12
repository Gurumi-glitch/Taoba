<script lang="ts">
  import type { Check, Eta } from "./bindings/ipc";
  import { etaView } from "./EtaCell.svelte";

  let {
    eta,
    check,
    ontoggle,
  }: { eta: Eta; check: Check; ontoggle?: () => void } = $props();

  function notesOf(): string[] {
    if (etaView(eta).state !== "is-live") return [];
    switch (check.kind) {
      case "unchecked":
        return [];
      case "noVehicle":
        return ["沒有車在路上"];
      case "backed": {
        const notes: string[] = [];
        if (check.slip)
          notes.push(
            `已延後 ${check.slip.times} 次，共 +${check.slip.minutes} 分`,
          );
        if (check.stalledMinutes !== null)
          notes.push(`車輛 ${check.stalledMinutes} 分鐘沒有移動`);
        return notes;
      }
      default: {
        const _exhaustive: never = check;
        return _exhaustive;
      }
    }
  }

  const notes = $derived(notesOf());
</script>

{#each notes as note (note)}
  <svelte:element
    this={ontoggle ? "button" : "span"}
    class="tb-note is-doubt"
    class:tag={ontoggle}
    type={ontoggle ? "button" : undefined}
    role={ontoggle ? undefined : "note"}
    onclick={ontoggle}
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
      <path
        d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"
      ></path>
      <path d="M12 9v4"></path>
      <path d="M12 17h.01"></path>
    </svg>
    {note}
  </svelte:element>
{/each}

<style>
  .tag {
    position: relative;
  }
  .tag::before {
    position: absolute;
    inset: calc((var(--target-min) - 100%) / -2) 0;
    content: "";
  }
</style>
