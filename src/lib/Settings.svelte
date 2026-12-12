<script lang="ts">
  import About from "./About.svelte";
  import type { Appearance } from "./appearance";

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
  ] as const satisfies { id: Appearance; name: string }[];
</script>

<h2 class="tb-section">外觀</h2>
<div class="appearance">
  <div class="tb-seg" role="radiogroup" aria-label="外觀">
    {#each CHOICES as { id, name } (id)}
      <button
        class="tb-seg-opt"
        type="button"
        role="radio"
        aria-checked={appearance === id}
        onclick={() => onchoose(id)}
      >
        {name}
      </button>
    {/each}
  </div>
  <p class="tb-hint">系統：跟著手機的深色模式切換。</p>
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
