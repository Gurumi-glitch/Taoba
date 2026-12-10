<!-- The list's one data-age line and the data source. -->
<script lang="ts">
  let { updatedAt, now }: { updatedAt: number; now: number } = $props();

  const SOURCE = "資料來源：桃園市政府公車動態系統";

  const age = $derived(
    `${Math.max(0, Math.floor((now - updatedAt) / 1000))} 秒前更新`,
  );
</script>

<div class="tb-status top-line">
  <span>{age}</span><span>{SOURCE}</span>
</div>

<style>
  .top-line {
    border-top: 1px solid var(--line);
  }
</style>
