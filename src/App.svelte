<script lang="ts">
  import About from "./lib/About.svelte";
  import StationView from "./lib/StationView.svelte";

  // 復興中正路口(桃園火車站), until the map and search open Stations.
  const STATION_STOP_ID = "13209";
</script>

<main class="tb-app">
  <StationView stopId={STATION_STOP_ID} />
  <About />
</main>
