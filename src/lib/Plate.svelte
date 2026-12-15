<script lang="ts">
  import type { Vehicle } from "./bindings/ipc";

  let { bus }: { bus: Pick<Vehicle, "plate" | "accessible"> } = $props();
</script>

{bus.plate}{#if bus.accessible}<span
    class="tb-acc"
    role="img"
    aria-label="無障礙車"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="0.6"
        y="0.6"
        width="22.8"
        height="22.8"
        rx="4"
        stroke="currentColor"
        stroke-width="1.2"
      ></rect>
      <circle cx="11" cy="4.9" r="1.9" fill="currentColor"></circle>
      <path
        d="M11 8.4v5.4h5.2l2 4.6M11 10.8h4.4M8.4 11.6a4.6 4.6 0 1 0 6.4 5.6"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      ></path>
    </svg>
  </span>{/if}
