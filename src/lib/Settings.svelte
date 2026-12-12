<script lang="ts">
  import About from "./About.svelte";
  import type { Appearance } from "./appearance";
  import { isAndroid } from "./platform";
  import Segmented from "./Segmented.svelte";

  let {
    appearance,
    onchoose,
  }: {
    appearance: Appearance;
    onchoose: (choice: Appearance) => void;
  } = $props();

  const CHOICES = [
    { id: "system", name: "系統" },
    { id: "light", name: "淺色" },
    { id: "dark", name: "深色" },
  ] satisfies { id: Appearance; name: string }[];
  const hint = `系統：跟著${isAndroid() ? "手機" : "電腦"}的深色模式切換。`;
</script>

<h2 class="tb-section">外觀</h2>
<div class="appearance">
  <Segmented label="外觀" options={CHOICES} chosen={appearance} {onchoose} />
  <p class="tb-hint">{hint}</p>
</div>
<About />

<style>
  h2 {
    margin: 0;
  }
  .appearance {
    padding: var(--space-3) var(--space-4);
  }
</style>
