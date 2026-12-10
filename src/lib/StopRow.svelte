<script lang="ts">
  import type { Row } from "./bindings/ipc";
  import EtaCell, { type Freshness } from "./EtaCell.svelte";

  let {
    row,
    freshness,
    onroute,
    letter = null,
    selected = false,
  }: {
    row: Row;
    freshness: Freshness;
    onroute: (row: Row) => void;
    /** The row's Pole letter; `null` at a Station with one Pole. */
    letter?: string | null;
    /** Whether the row's Pole is the one picked on the map. */
    selected?: boolean;
  } = $props();

  const destination = $derived(`往 ${row.destination}`);
</script>

<div class="tb-row" class:with-pole={letter}>
  <button class="tb-pill pill" type="button" onclick={() => onroute(row)}>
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
  <div class="tb-row-main">
    <span class="tb-dest">{destination}</span>
  </div>
  <EtaCell eta={row.eta} {freshness} />
</div>

<style>
  .with-pole {
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    column-gap: var(--space-2);
  }
  .pill {
    border: 0;
    font-family: inherit;
    cursor: pointer;
  }
</style>
