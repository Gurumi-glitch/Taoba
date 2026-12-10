<!--
  One route's next Trip at a Station. The route number opens the route;
  the rest of the row opens and closes its Evidence panel.
-->
<script lang="ts">
  import type { Check, Row } from "./bindings/ipc";
  import CheckNotes from "./CheckNotes.svelte";
  import EtaCell, { clockText, type Freshness } from "./EtaCell.svelte";

  let {
    row,
    freshness,
    onroute,
    check = { kind: "unchecked" },
    aging = null,
    open = false,
    ontoggle = () => {},
    letter = null,
    selected = false,
  }: {
    row: Row;
    freshness: Freshness;
    onroute: (row: Row) => void;
    check?: Check;
    /** The Backing vehicle's position age, once over 60 s. */
    aging?: string | null;
    /** Whether the row's Evidence panel is open. */
    open?: boolean;
    ontoggle?: () => void;
    /** The row's Pole letter; `null` at a Station with one Pole. */
    letter?: string | null;
    /** Whether the row's Pole is the one picked on the map. */
    selected?: boolean;
  } = $props();

  const destination = $derived(`往 ${row.destination}`);
  const cancelNote = $derived.by(() => {
    if (row.eta.kind !== "cancelled") return null;
    const next = `下一班 ${clockText(row.eta.next)}（班表）`;
    return row.eta.reason ? `原因：${row.eta.reason}．${next}` : next;
  });
</script>

<div class="tb-row row" class:with-pole={letter} class:open>
  <button
    class="tb-pill pill"
    class:is-selected={open}
    type="button"
    onclick={() => onroute(row)}
  >
    {row.routeNo}
  </button>
  {#if letter}
    <span
      class="tb-pole"
      class:is-selected={selected}
      aria-label="站牌柱 {letter}"
    >
      {letter}
    </span>
  {/if}
  <button class="opener" type="button" aria-expanded={open} onclick={ontoggle}>
    <span class="tb-row-main">
      <span class="tb-dest">{destination}</span>
      <CheckNotes eta={row.eta} {check} />
      {#if cancelNote}
        <span class="tb-note is-cancel">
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
          {cancelNote}
        </span>
      {/if}
    </span>
    <EtaCell eta={row.eta} {freshness} {check} {aging} />
  </button>
</div>

<style>
  .row {
    grid-template-columns: auto minmax(0, 1fr);
  }
  .with-pole {
    grid-template-columns: auto auto minmax(0, 1fr);
    column-gap: var(--space-2);
  }
  .open {
    border-bottom: 0;
  }
  .pill {
    border: 0;
    font-family: inherit;
    cursor: pointer;
  }
  .opener {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: inherit;
    align-items: start;
    padding: 0;
    border: 0;
    background: none;
    font: inherit;
    color: inherit;
    text-align: left;
    cursor: pointer;
  }
</style>
