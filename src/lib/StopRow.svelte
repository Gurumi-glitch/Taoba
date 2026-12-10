<script lang="ts">
  import type { Row } from "./bindings/ipc";
  import EtaCell from "./EtaCell.svelte";

  let { row, onroute }: { row: Row; onroute: (row: Row) => void } = $props();

  const destination = $derived(`往 ${row.destination}`);
</script>

<div class="tb-row">
  <button class="tb-pill pill" type="button" onclick={() => onroute(row)}>
    {row.routeNo}
  </button>
  <div class="tb-row-main">
    <span class="tb-dest">{destination}</span>
  </div>
  <EtaCell eta={row.eta} />
</div>

<style>
  .pill {
    border: 0;
    font-family: inherit;
    cursor: pointer;
  }
</style>
