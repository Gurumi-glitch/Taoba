<script lang="ts" module>
  import type { Row } from "./bindings/ipc";

  export type RowData = Pick<
    Row,
    | "routeGroup"
    | "routeId"
    | "leg"
    | "routeNo"
    | "destination"
    | "eta"
    | "stopId"
  >;
</script>

<script lang="ts">
  import type { Check } from "./bindings/ipc";
  import CancelNote from "./CancelNote.svelte";
  import CheckNotes from "./CheckNotes.svelte";
  import EtaCell from "./EtaCell.svelte";
  import type { RouteColour } from "./routeMap";
  import Star from "./Star.svelte";

  let {
    row,
    ageS,
    onroute,
    check = { kind: "unchecked" },
    aging = null,
    open = false,
    ontoggle = () => {},
    letter = null,
    starred = false,
    onstar,
    centered = false,
    colour = null,
  }: {
    row: RowData;
    ageS: number;
    onroute: (row: RowData) => void;
    check?: Check;
    aging?: string | null;
    open?: boolean;
    ontoggle?: () => void;
    letter?: string | null;
    starred?: boolean;
    onstar?: () => void;
    centered?: boolean;
    colour?: RouteColour | null;
  } = $props();

  const destination = $derived(`往 ${row.destination}`);

  function openRoute(e: MouseEvent): void {
    if (e.target instanceof Element && e.target.closest("button")) return;
    onroute(row);
  }

  function openRouteByKey(e: KeyboardEvent): void {
    if (e.target !== e.currentTarget) return;
    if (e.key !== "Enter" && e.key !== " ") return;
    e.preventDefault();
    onroute(row);
  }
</script>

<div
  class="tb-row row"
  class:with-pole={letter}
  class:with-star={onstar}
  class:open
  class:centered
  role="button"
  tabindex="0"
  onclick={openRoute}
  onkeydown={openRouteByKey}
>
  <span class={["tb-pill", colour]} class:is-selected={open}>
    {row.routeNo}
  </span>
  {#if letter}
    <span class="tb-pole" aria-label="站牌柱 {letter}">{letter}</span>
  {/if}
  <span class="tb-row-main">
    <span class="tb-dest">{destination}</span>
    <CheckNotes eta={row.eta} {check} {ontoggle} />
    <CancelNote eta={row.eta} />
  </span>
  <EtaCell eta={row.eta} {ageS} {check} {aging} {open} {ontoggle} />
  {#if onstar}
    <Star routeNo={row.routeNo} {starred} onclick={onstar} />
  {/if}
</div>

<style>
  .row {
    grid-template-columns: auto minmax(0, 1fr) auto;
  }
  .with-pole {
    grid-template-columns: auto auto minmax(0, 1fr) auto;
    column-gap: var(--space-2);
  }
  .with-star {
    grid-template-columns: auto minmax(0, 1fr) auto auto;
  }
  .with-pole.with-star {
    grid-template-columns: auto auto minmax(0, 1fr) auto auto;
  }
  .open {
    border-bottom: 0;
  }
  .centered {
    align-items: center;
  }
</style>
