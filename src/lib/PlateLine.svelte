<script lang="ts">
  import type { Vehicle } from "./bindings/ipc";
  import { positionAge } from "./EtaCell.svelte";
  import Plate from "./Plate.svelte";
  import { busAgeS } from "./wait";

  let { bus, elapsedS }: { bus: Vehicle; elapsedS: number } = $props();

  const age = $derived(positionAge(busAgeS(bus, elapsedS)));
</script>

車牌 <Plate {bus} /> · {age}
