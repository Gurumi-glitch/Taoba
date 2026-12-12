<script lang="ts">
  const ROWS = 5;
</script>

<div aria-busy="true" aria-label="載入中">
  {#each { length: ROWS }, i (i)}
    <div class="tb-skel-row" aria-hidden="true">
      <span class="tb-skel is-pill"></span>
      <span class="lines">
        <span class="tb-skel name"></span>
        <span class="tb-skel dest"></span>
      </span>
      <span class="tb-skel is-eta"></span>
    </div>
  {/each}
</div>

<style>
  .lines {
    display: grid;
    gap: var(--space-1);
  }
  .name {
    width: 60%;
  }
  .dest {
    width: 35%;
  }
</style>
